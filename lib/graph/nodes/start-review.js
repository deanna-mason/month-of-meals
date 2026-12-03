// start_review (code): every week is built; the review starts at the first week not approved (week 1, unless
// a rebuild kept some approved weeks). check_week runs again first.
const { traceRow, weekCount, firstUnapproved } = require('../helpers');

async function startReviewNode(state) {
  const week = firstUnapproved(state) ?? 0;
  const built = (state.approved || []).length ? 'the weeks not approved are' : weekCount(state) === 1 ? 'the week is' : `all ${weekCount(state)} weeks are`;
  return { phase: 'review', week, mode: 'review', tries: 0, problems: [], trace: [traceRow('start_review', `${built} built; reviewing week ${week + 1}`)] };
}

module.exports = { startReviewNode };
