// start_prep (code): hands the weeks to the prep planner (my earlier prep-planner graph, ported) to run in the background.
// It runs when the plan is built (every week not approved starts: all of them, or the rebuilt ones after a rebuild)
// and after each approval (a week the review changed starts again).
// It doesn't wait for it - the review goes on while the prep runs.
const { getDeps } = require('../deps');
const { prepInput, lastApproved, traceRow, weekCount } = require('../helpers');

async function startPrepNode(state, config) {
  const { prepJobs, getFoods } = getDeps();
  const threadId = config.configurable.thread_id;
  const started = [];
  // right after an approval (the last review row says so): only that week (the others can't have changed since).
  // When the plan is built or rebuilt: every week not approved (a rebuilt week's new meals replace its old run)
  const justApproved = state.reviews?.at(-1)?.decision === 'approve';
  const weeks = justApproved ? [lastApproved(state) ?? state.week] : Array.from({ length: weekCount(state) }, (_, w) => w).filter(w => !(state.approved || []).includes(w));
  for (const week of weeks) {
    // a week whose meals are the same as last time starts nothing new
    const input = await prepInput(state, week, getFoods);
    // an approved week's new run goes ahead of weeks still in review
    if (prepJobs.start(threadId, week, input, { first: justApproved }).started) started.push(week + 1);
  }

  const decision = started.length ? `prep started for week ${started.join(', ')}` : 'prep already started';
  return {
    trace: [traceRow('start_prep', decision)]
  };
}

module.exports = { startPrepNode };
