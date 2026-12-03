// approve (code): the person approved this week. It's saved (with the thread id as the plan id) and the review moves on.
const { withDislikes } = require('../../plan/dislikes');
const { getDeps } = require('../deps');
const { traceRow, weekCount, nextUnapproved } = require('../helpers');

async function approveNode(state, config) {
  const approved = [...new Set([...(state.approved || []), state.week])].sort((a, b) => a - b);
  const id = config?.configurable?.thread_id;
  // dislikes from this run ("didn't like it") go into the profile, and so into the saved plan
  const { dislikes, changes } = getDeps();
  const profile = id && dislikes ? withDislikes(state.profile, dislikes.take(id)) : state.profile;
  if (id) getDeps().savePlan(id, { profile, targets: state.targets, plan: state.plan, approved, reviews: state.reviews || [], allowOverSodium: state.allowOverSodium || {} });
  const done = approved.length === weekCount(state);
  // a swap for this week that never went in is dropped: the week is set now
  if (id) getDeps().swaps?.take(id, state.week);
  // so is a change still waiting for it (its dislike is kept)
  if (id) changes?.drop(id, state.week);
  return {
    profile,
    approved,
    // the next week not approved (the review goes in order); the last week stays put and routeAfterApprove ends the graph
    week: done ? state.week : nextUnapproved({ ...state, approved }) ?? state.week,
    mode: 'review', tries: 0, problems: [],
    trace: [traceRow('approve', `week ${state.week + 1} approved${done ? '; the plan is done' : ''}`)]
  };
}

module.exports = { approveNode };
