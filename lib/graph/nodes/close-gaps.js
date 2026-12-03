// close_gaps (code): each snack slot, sized to close its days' kcal and protein gap.
// Runs after the week's parts are built and again after every fix, so the snacks always match the meals;
// in the review it also runs after a snack the person didn't like ({ snack: true }), to make the week's snacks without it.
const { snackFoodIds, fillSnacks } = require('../../plan/plate');
const { profileFor } = require('../../plan/dislikes');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

async function closeGapsNode(state, config) {
  const { targets, week } = state;
  // the person's dislikes so far, the ones made while this plan runs too
  const profile = profileFor(state.profile, getDeps().dislikes, config?.configurable?.thread_id);
  if (!profile.meals.includes('snack')) return { trace: [traceRow('close_gaps', 'no snacks in this plan')] };
  const foods = await getDeps().getFoods(snackFoodIds(profile));
  const plan = structuredClone(state.plan);
  const made = fillSnacks(plan.weeks[week], { targets, profile, foods });
  return { plan, trace: [traceRow('close_gaps', made.join(' | '))] };
}

module.exports = { closeGapsNode };
