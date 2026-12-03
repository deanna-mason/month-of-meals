// ask_review (interrupt): shows the person a finished week and waits for their reply.
// When the reply comes, LangGraph runs this node again from the top, and interrupt() returns the reply.
const { interrupt } = require('@langchain/langgraph');
const { traceRow, changesToRequests } = require('../helpers');
const { slotLabel } = require('../../plan/days');
const { dishKey } = require('../../plan/dislikes');

// A reply from the page, not words: no model reads it.
//   { swap: true }              a swap picked from "Also good": check_week puts it in
//   { change: [{ slot, ask, key? }] } "didn't like it" with no "Also good" pick: these meals are picked again
//                               (key: the dish it was then; a meal that changed since is left alone, and the week says so)
//   { snack: true }             "didn't like it" on a snack: close_gaps makes the week's snacks again without it
//   { rebuild: profile }        edited preferences: rebuild_weeks makes every week not approved again with them
function pageReply(answer, state) {
  if (answer.rebuild) return { decision: 'rebuild', said: 'changed your preferences', rebuildWith: answer.rebuild };
  if (answer.swap) return { decision: 'swap', said: 'swapped a meal' };
  if (answer.snack) return { decision: 'snack', said: 'didn\'t like a snack' };
  if (Array.isArray(answer.change)) {
    // only this week's meals, and never a fixed one (the page only sends those; this keeps it so)
    const mine = new Map(state.plan.weeks[state.week].slots.filter(s => !s.fixed).map(s => [s.id, s]));
    const asked = answer.change.filter(c => mine.has(c?.slot) && typeof c.ask === 'string');
    const stale = asked.filter(c => c.key && dishKey(mine.get(c.slot).fill) !== c.key);
    const changes = asked.filter(c => !stale.includes(c)).map(c => ({ slot: c.slot, ask: c.ask }));
    const notes = stale.map(c => `The change for ${slotLabel(mine.get(c.slot))} didn't go in: that meal changed since you marked it`);
    return { decision: 'page-change', said: `didn't like ${asked.map(c => c.slot).join(', ') || 'a meal'}`, requests: changesToRequests(changes, state.plan), changes, notes };
  }
  return null;
}

async function askReviewNode(state) {
  const warnings = state.plan.weeks[state.week].warnings || [];
  const answer = interrupt({ kind: 'review', week: state.week, warnings });

  const page = pageReply(answer, state);
  const update = {
    reply: answer.text ?? '',
    decision: page?.decision ?? null,
    trace: [traceRow('ask_review', page ? `week ${state.week + 1}: ${page.said}` : `week ${state.week + 1}: "${answer.text}"`)]
  };
  // the meals to pick again go straight to retrieve (read_review passes them on)
  if (page?.requests) update.requests = page.requests;
  // the new preferences go to rebuild_weeks (read_review passes them on)
  if (page?.rebuildWith) update.rebuildWith = page.rebuildWith;
  if (page?.notes?.length) update.notes = [...(state.notes || []), ...page.notes];
  return update;
}

module.exports = { askReviewNode };
