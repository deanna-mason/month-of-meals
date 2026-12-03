// next_week (code): a week is done; start the next one not approved (after a rebuild, approved weeks are skipped)
// from its first part with fresh tries.
const { traceRow, nextUnapproved } = require('../helpers');

async function nextWeekNode(state) {
  const week = nextUnapproved(state);
  return { week, part: 0, mode: 'build', tries: 0, problems: [], trace: [traceRow('next_week', `week ${week + 1}`)] };
}

module.exports = { nextWeekNode };
