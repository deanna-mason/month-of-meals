// collect_prep (code): every week is approved; wait for their prep sheets and put them in state.
// A week whose prep fails twice gets an empty sheet with the error: everything in it is cooked fresh.
const { getDeps } = require('../deps');
const { prepInput, traceRow, weekCount } = require('../helpers');

async function collectPrepNode(state, config) {
  const { prepJobs, getFoods } = getDeps();
  const threadId = config.configurable.thread_id;
  const prep = {};
  const failed = [];
  for (let week = 0; week < weekCount(state); week++) {
    // ensure: waits for a week that's running, starts one that never started, retries a failure once
    const result = await prepJobs.ensure(threadId, week, () => prepInput(state, week, getFoods));
    if (result.ok) {
      prep[week] = result.sheet;
    } else {
      prep[week] = { week, sessions: [], cookFresh: [], error: result.error };
      failed.push(week + 1);
    }
  }

  const decision = failed.length ? `prep failed for week ${failed.join(', ')}: cook fresh` : `all ${weekCount(state)} prep sheet${weekCount(state) === 1 ? '' : 's'} ready`;
  return {
    prep,
    trace: [traceRow('collect_prep', decision)]
  };
}

module.exports = { collectPrepNode };
