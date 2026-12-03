// "Didn't like it" or a swap on a finished plan. The graph has ended, so this is plain code using the nodes' functions:
// pick, redo snacks, check, restart that week's prep, rebuild the list, save. No review: the new meal shows at once.
const { findSlot } = require('./month');
const { swapFill } = require('./swaps');
const { retrieveForSlots } = require('./retrieve');
const { snackFoodIds, fillSnacks } = require('./plate');
const { checkWeek } = require('./check');
const { planShoppingList } = require('./shopping');
const { allSlots } = require('./days');
const { dishKey, dishName, dislikeOf, dislikedKeys, withDislikes } = require('./dislikes');
const { pickRecipes } = require('../jev');
const { changesToRequests, slotsToPick, fillFromPick, prepInput } = require('../graph/helpers');

const STALE_NOTE = 'Being planned again after your change';
// the same old sheet with no prep job behind it (read from the saved file after a restart): nothing is replanning it
const OLD_SHEET_NOTE = 'This prep sheet is from before your last change';

// A meal swapped from its "Also good" list on a finished plan, checked as checkSwap checks one mid-plan
// -> the new fill, or { error }
function pickedFill(plan, slot, pick, profile, disliked) {
  const fill = swapFill(slot, pick, profile);
  if (!fill) return { error: pick?.foodId != null ? 'That food isn\'t one of your swap foods for this meal.' : 'That recipe isn\'t one of this meal\'s "Also good" picks.' };
  if (disliked.has(dishKey(fill))) return { error: 'You marked that one as didn\'t like.' };
  if (fill.type === 'recipe' && allSlots(plan).some(x => x.slot.id !== slot.id && x.slot.fill?.recipeId === fill.recipeId)) return { error: 'That recipe is already in your plan.' };
  return { fill };
}

// state: the finished plan's values; deps: jev, retrieve, getFoods, prepJobs, savePlan, dislikes. pick: a swap from
// "Also good" (records no dislike); without one the meal is disliked. -> { week, fill, message, plan, … } or { error }
async function changeFinishedSlot({ state, slotId, threadId, deps, pick = null }) {
  const plan = structuredClone(state.plan);
  const found = findSlot(plan, slotId);
  if (!found?.slot.fill || found.slot.fixed) return { error: 'No meal of yours to change there.' };
  const { slot, weekIndex: week } = found;
  const was = slot.fill;
  // a week kept through a preferences edit keeps the settings it was approved with
  const targets = plan.weeks[week].targets ?? state.targets;
  // the dish (not for a swap), plus any dislikes still in the side store, go into the profile; the side store is
  // only emptied once the change goes through
  const profile = withDislikes(state.profile, [pick ? null : dislikeOf(was), ...(deps.dislikes?.all(threadId) || [])].filter(Boolean));
  const disliked = dislikedKeys(profile);
  const name = dishName(was);
  let message;

  if (pick) {
    const out = pickedFill(plan, slot, pick, profile, disliked);
    if (out.error) return out;
    slot.fill = out.fill;
    const foods = await deps.getFoods(snackFoodIds(profile));
    if (profile.meals.includes('snack')) fillSnacks(plan.weeks[week], { targets, profile, foods, days: slot.days });
    message = `Swapped in ${dishName(out.fill)}.`;
  } else if (slot.kind === 'snack') {
    const foods = await deps.getFoods(snackFoodIds(profile));
    fillSnacks(plan.weeks[week], { targets, profile, foods, days: slot.days });
    message = slot.fill ? `Swapped in ${dishName(slot.fill)}.` : 'Noted: no other snack fits those days.';
  } else {
    const used = new Set(allSlots(plan).filter(x => x.slot.id !== slotId).map(x => x.slot.fill?.recipeId).filter(Boolean));
    const alt = (was.alsoGood || []).find(a => !disliked.has(`recipe:${a.recipeId}`) && !used.has(a.recipeId));
    let fill = alt ? swapFill(slot, { recipeId: alt.recipeId }, profile) : null;
    // the dish it replaces joins "Also good", but not one the person didn't like
    if (fill) fill.alsoGood = fill.alsoGood.filter(a => !disliked.has(`recipe:${a.recipeId}`));
    if (!fill) {
      // no runner-up left: search the slot again ("something different from …") and let JEV pick
      const requests = changesToRequests([{ slot: slotId, ask: `something different from ${name}` }], plan);
      const candidates = await retrieveForSlots(requests, { plan, weekIndex: week, profile, targets, deps: deps.retrieve });
      const { picks } = await pickRecipes(slotsToPick(plan, requests, candidates), { profile, send: deps.jev });
      fill = fillFromPick(picks[slotId]);
    }
    if (!fill || dishKey(fill) === dishKey(was)) {
      message = 'Noted: it won\'t be planned again, but nothing else fits this meal right now, so it stays.';
    } else {
      slot.fill = fill;
      const foods = await deps.getFoods(snackFoodIds(profile));
      if (profile.meals.includes('snack')) fillSnacks(plan.weeks[week], { targets, profile, foods, days: slot.days });
      message = `Swapped in ${dishName(fill)}.`;
    }
  }
  deps.dislikes?.take(threadId);

  // a sodium OK was for the meals the person saw: the changed days' OKs go (their meals and snacks are new)
  const changed = dishKey(slot.fill) !== dishKey(was) || slot.kind === 'snack';
  const allowOverSodium = { ...(state.allowOverSodium || {}) };
  if (changed && allowOverSodium[week]) allowOverSodium[week] = allowOverSodium[week].filter(d => !slot.days.includes(d));

  // checked again; whatever's left shows on the week as warnings (no fix rounds: the person sees it at once)
  plan.weeks[week].warnings = checkWeek(plan, week, { targets, profile, allowOverSodium: allowOverSodium[week] || [] }).map(p => p.message);

  // that week's prep runs again from the new meals (ahead of anything waiting). Until it's ready the old sheet
  // stays, marked stale, so a restart still has one. Unchanged meals keep their sheet.
  const next = { ...state, plan, profile };
  const { started } = deps.prepJobs.start(threadId, week, await prepInput(next, week, deps.getFoods), { first: true });
  const prep = { ...(state.prep || {}) };
  if (started && prep[week]) prep[week] = { ...prep[week], stale: true };

  const shoppingList = await planShoppingList(plan, profile, deps.getFoods);
  const { approved, reviews } = state;
  deps.savePlan(threadId, { profile, targets: state.targets, plan, approved, reviews, allowOverSodium, prep, shoppingList });
  return { week, fill: slot.fill, message, plan, profile, prep, shoppingList, allowOverSodium, prepStarted: started };
}

module.exports = { changeFinishedSlot, STALE_NOTE, OLD_SHEET_NOTE };
