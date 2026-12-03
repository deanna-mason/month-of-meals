// check_week (code): every rule the week must pass. What's left after the last fix stays on the week as warnings.
const { checkWeek } = require('../../plan/check');
const { findSlot } = require('../../plan/month');
const { slotLabel } = require('../../plan/days');
const { swapFill } = require('../../plan/swaps');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

// Warnings only, never sent to fix_week:
// - an empty snack: close_gaps owns the snacks and fix_week can't touch them (no snack set fits the allergies)
// - an unused anchor: nothing is bought that no meal uses, so nothing goes to waste; the live run showed
//   repicks rarely land it, and each try spent on it is one less for protein or sodium
// - a day over the sodium limit that the person OK'd
// - a day over on kcal with a fixed meal (no meal change can undo a dinner out), and a fixed meal's unknown sodium
const WARN_ONLY = ['anchor-unused', 'sodium-ok', 'kcal-fixed', 'sodium-unknown'];
const fixable = p => !(p.kind === 'empty' && /-snack-\d+$/.test(p.slotId || '')) && !WARN_ONLY.includes(p.kind);

async function checkWeekNode(state, config) {
  const { week, targets, profile } = state;
  const plan = structuredClone(state.plan);
  // in the review, meals the person swapped in ("Also good") go into the week first, then it's checked with them
  const swapped = [];
  const missed = [];
  const threadId = config?.configurable?.thread_id;
  if (state.phase === 'review' && threadId) {
    for (const [slotId, { recipeId, foodId }] of getDeps().swaps.take(threadId, week)) {
      const { slot } = findSlot(plan, slotId);
      // made from the slot as it is now; a meal changed since then keeps its new pick
      const fill = swapFill(slot, foodId != null ? { foodId } : { recipeId }, profile);
      if (fill) { slot.fill = fill; swapped.push(`${slotId} -> ${fill.title ?? fill.name}`); } else missed.push(slot ? slotLabel(slot) : slotId);
    }
  }
  // days the person OK'd over the sodium limit, kept per week ({ 1: ['Tue'] })
  const allowOverSodium = state.allowOverSodium?.[week] || [];
  const all = checkWeek(plan, week, { targets, profile, allowOverSodium });
  // a swap whose meal was changed since it was picked can't go in; the person is told on the week
  const notSwapped = missed.map(m => `The swap for ${m} didn't go in: that meal changed since you picked it`);
  // and anything a step before left for the week to say (a "didn't like it" change that couldn't go in)
  const notes = state.notes || [];
  plan.weeks[week].warnings = [...all.map(p => p.message), ...notSwapped, ...notes];
  const problems = all.filter(fixable);
  const found = all.length ? all.map(p => p.message).join('; ') : 'all good';
  const said = [swapped.length ? `swapped in ${swapped.join(', ')}` : '', ...notSwapped, ...notes, found].filter(Boolean).join('; ');
  return { plan, problems, notes: [], trace: [traceRow('check_week', said)] };
}

module.exports = { checkWeekNode };
