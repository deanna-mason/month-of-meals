// confirm_sodium (interrupt, doctor's limit only): days still over the limit get an "OK" or "find lower-salt".
// The node re-runs from its first line when resumed, so nothing before interrupt() may have side effects.
const { interrupt } = require('@langchain/langgraph');
const { sodiumDays, traceRow } = require('../helpers');

async function confirmSodiumNode(state) {
  const days = sodiumDays(state.problems);
  // one lower-salt try per week (fix_week adds 1 to tries); after that only OK is offered
  const options = state.tries === 0 ? ['ok', 'lower'] : ['ok'];
  const answer = interrupt({ kind: 'sodium', week: state.week, days: days.map(({ day, message }) => ({ day, message })), options });

  if (answer?.answer === 'lower' && options.includes('lower')) {
    // fix_week sees only the sodium problems
    return { decision: 'lower', problems: days, trace: [traceRow('confirm_sodium', `find lower-salt for ${days.map(d => d.day).join(', ')}`)] };
  }
  const week = state.week;
  const okDays = [...new Set([...(state.allowOverSodium?.[week] || []), ...days.map(d => d.day)])];
  return {
    decision: 'ok',
    allowOverSodium: { ...(state.allowOverSodium || {}), [week]: okDays },
    trace: [traceRow('confirm_sodium', `OK over the limit: ${okDays.join(', ')}`)]
  };
}

module.exports = { confirmSodiumNode };
