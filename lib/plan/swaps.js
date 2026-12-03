// Swaps picked from a meal's "Also good" list, waiting to go in. The planner can't change while it runs, so a swap
// waits here (per plan and slot) until check_week puts it in at the start of that week's review.
const { foodFill } = require('./month');

const weekOf = slotId => Number(/^w(\d+)-/.exec(slotId)?.[1]) - 1;

function makeSwaps() {
  const plans = new Map();
  const of = threadId => plans.get(threadId) ?? plans.set(threadId, new Map()).get(threadId);
  return {
    // pick: { recipeId } (a runner-up) or { foodId } (a typed swap food); fill: how the slot looks with it
    // (for the page until it goes in)
    add(threadId, slotId, pick, fill) { of(threadId).set(slotId, { ...pickOf(pick), fill }); },
    remove(threadId, slotId) { return of(threadId).delete(slotId); },
    all: threadId => Object.fromEntries(of(threadId)),
    has: (threadId, week) => [...of(threadId).keys()].some(id => weekOf(id) === week),
    // a week's swaps as [slotId, { recipeId?, foodId?, fill }], taken out of the store as they go into the plan
    take(threadId, week) {
      const out = [...of(threadId)].filter(([id]) => weekOf(id) === week);
      for (const [id] of out) of(threadId).delete(id);
      return out;
    }
  };
}

const swaps = makeSwaps();

const pickOf = pick => (pick?.foodId != null ? { foodId: pick.foodId } : { recipeId: pick?.recipeId });

// the person's typed food for a slot's "Also good": a swap food ticked for this kind of meal, or undefined
const swapFoodFor = (slot, foodId, profile) => (profile?.myFoods || []).find(f => f.id === foodId && f.use?.as === 'swap' && (f.use.kinds || []).includes(slot.kind));

// The swap for a slot: a runner-up recipe ({ recipeId }) or the person's swap food ({ foodId }, sized to the meal).
// The replaced recipe joins the list so it can be swapped back. null when the pick isn't on offer.
function swapFill(slot, pick, profile = {}) {
  const fill = slot?.fill;
  if (fill?.type !== 'recipe' && fill?.type !== 'food') return null;
  const { alsoGood = [], confidence, pickedBy, ...was } = fill;
  const back = fill.type === 'recipe' ? [{ ...was, p: confidence ?? null }] : [];
  if (pick?.foodId != null) {
    const food = swapFoodFor(slot, pick.foodId, profile);
    if (!food || (fill.type === 'food' && fill.foodId === food.id)) return null;
    return { ...foodFill(food, slot.budget?.kcal ?? food.kcal, profile), pickedBy: 'you', alsoGood: [...back, ...alsoGood] };
  }
  const alt = alsoGood.find(a => a.recipeId === pick?.recipeId);
  if (!alt) return null;
  const { p, ...chosen } = alt;
  return { ...chosen, confidence: p ?? null, pickedBy: 'you', alsoGood: [...back, ...alsoGood.filter(a => a !== alt)] };
}

module.exports = { makeSwaps, swaps, swapFill, swapFoodFor, pickOf, weekOf };
