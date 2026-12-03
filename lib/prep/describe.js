// Words for the prep planner's prompts and trace.
const { dayWord } = require('./check');

const listUnplanned = (components, unplannedIds, method) => components.filter(c => unplannedIds.includes(c.id) && (!method || c.method === method));

// everything a batch decision needs, so the model rarely has to look anything up
const keeps = c => `keeps ${c.keepDays} days${c.freezes ? `, freezes ${c.freezerDays} days` : ", doesn't freeze"}`;
const line = c => `- ${c.id}: ${c.item} (${c.dish}), ${c.rawGrams} g raw, eaten ${c.eatDays.map(dayWord).join(' and ')}, ${c.method}, ${c.handsOn} min hands-on, ${keeps(c)}`;

function describeUnplanned(state) {
  const left = listUnplanned(state.components, state.unplanned);
  if (!left.length) return 'Nothing is left unplanned. Call NoMoreBatches.';
  return `Still unplanned (${left.length}):\n${left.map(line).join('\n')}`;
}

function describeAccepted(state) {
  if (!state.accepted.length) return 'No prep sessions are planned yet.';
  const rows = state.accepted.map(b => `- day ${b.day} (${dayWord(b.day)}), ${b.method}: ${b.componentIds.join(', ')}${b.frozenIds.length ? ` (freezing ${b.frozenIds.join(', ')})` : ''}`);
  return `Prep sessions planned so far:\n${rows.join('\n')}`;
}

const describeProblems = problems => problems.map(p => `- ${p.code}${p.advisory ? ' (a suggestion, not an error)' : ''}: ${p.message}`).join('\n');

function describeBatch(batch) {
  const frozen = batch.frozenIds.length ? `; freezing ${batch.frozenIds.join(', ')}` : '';
  return `day ${batch.day} (${dayWord(batch.day)}), ${batch.method}: ${batch.componentIds.join(', ')}${frozen}`;
}

module.exports = { listUnplanned, describeUnplanned, describeAccepted, describeProblems, describeBatch };
