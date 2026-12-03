// retrieve (code): one recipe search per requested slot, run side by side, with the plan's rules applied.
const { retrieveForSlots } = require('../../plan/retrieve');
const { profileFor } = require('../../plan/dislikes');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

async function retrieveNode(state, config) {
  const { retrieve, dislikes } = getDeps();
  const { requests, plan, week, targets } = state;
  // the person's dislikes so far, the ones made while this plan runs too (the weeks still building skip them at once)
  const profile = profileFor(state.profile, dislikes, config?.configurable?.thread_id);
  const candidates = await retrieveForSlots(requests, { plan, weekIndex: week, profile, targets, deps: retrieve });
  const found = requests.map(r => `${r.slotId} ${candidates[r.slotId]?.length ?? 0}${candidates[r.slotId]?.[0]?.anyCuisine ? ' (any cuisine)' : ''}`).join(', ');
  return { candidates, trace: [traceRow('retrieve', `candidates: ${found}`)] };
}

module.exports = { retrieveNode };
