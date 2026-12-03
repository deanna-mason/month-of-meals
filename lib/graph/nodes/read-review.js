// read_review (LLM): reads the person's reply and either approves the week or changes some meals.
// A reply from the page (a swap, a meal or snack the person didn't like) needs no reading: it passes straight on.
const { getDeps } = require('../deps');
const { weekSlots } = require('../../plan/days');
const { TOOLS } = require('../../plan/tools');
const { reviewPrompt } = require('../prompts');
const { checkReviewCalls } = require('../../plan/slot-calls');
const { changesToRequests, traceRow } = require('../helpers');

async function readReviewNode(state) {
  // a swap from the page needs no reading: check_week puts it in
  if (state.decision === 'swap') {
    return { reviews: [{ week: state.week, reply: state.reply, decision: 'swap', changes: [] }], trace: [traceRow('read_review', 'swap: putting in the meal you picked')] };
  }
  // "didn't like it" on a snack: close_gaps makes the week's snacks again without it
  if (state.decision === 'snack') {
    return { reviews: [{ week: state.week, reply: state.reply, decision: 'snack', changes: [] }], trace: [traceRow('read_review', 'snack: making the week\'s snacks again without the one you didn\'t like')] };
  }
  // edited preferences: rebuild_weeks makes the weeks not approved again with them
  if (state.decision === 'rebuild') {
    return { reviews: [{ week: state.week, reply: state.reply, decision: 'rebuild', changes: [] }], trace: [traceRow('read_review', 'rebuild: your preferences changed, so the weeks not approved are made again')] };
  }
  // "didn't like it" on a meal: ask_review made the searches; the same path as a change the model read
  if (state.decision === 'page-change') {
    const changes = (state.requests || []).map(r => ({ slot: r.slotId, ask: r.query }));
    // every change was for a meal that changed since: check the week again, so it says so
    if (!changes.length && state.notes?.length) return { decision: 'recheck', reviews: [{ week: state.week, reply: state.reply, decision: 'recheck', changes }], trace: [traceRow('read_review', `didn't like it: ${state.notes.join(' | ')}`)] };
    // nothing of this week's to change (a stale reply): ask again
    if (!changes.length) return { decision: 'unclear', reviews: [{ week: state.week, reply: state.reply, decision: 'unclear', changes }], trace: [traceRow('read_review', 'didn\'t like it: no meal of this week to change')] };
    return {
      decision: 'change',
      plates: [],
      mode: 'change',
      tries: 0,
      reviews: [{ week: state.week, reply: state.reply, decision: 'change', changes }],
      trace: [traceRow('read_review', `didn't like it: ${changes.map(c => `${c.slot}: ${c.ask}`).join(' | ')}`)]
    };
  }
  const { model } = getDeps();
  const prompt = reviewPrompt(state);
  const llmWithTools = model.bindTools(TOOLS.read_review);
  const response = await llmWithTools.invoke(prompt);
  const toolCalls = response.tool_calls ?? [];

  // 'approve', 'change' or 'unclear', and the meals to change (only this week's, never the snacks)
  const slots = weekSlots(state.plan.weeks[state.week]);
  const { decision, changes, notes } = checkReviewCalls(toolCalls, slots, state.reply);
  const requests = changesToRequests(changes, state.plan);

  const said = decision === 'change' ? changes.map(c => `${c.slot}: ${c.ask}`).join(' | ') : decision;
  return {
    decision,
    requests,
    plates: [],
    // not 'build', so build_plate doesn't move part on; a change gets fresh tries
    mode: 'change',
    tries: 0,
    reviews: [{ week: state.week, reply: state.reply, decision, changes }],
    messages: [...prompt, response],
    toolCalls,
    trace: [traceRow('read_review', [said, ...notes].join(' | '))]
  };
}

module.exports = { readReviewNode };
