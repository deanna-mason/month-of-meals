// fix_week (LLM): picks the fewest meals to change so the week passes its checks.
const { getDeps } = require('../deps');
const { weekSlots } = require('../../plan/days');
const { TOOLS } = require('../../plan/tools');
const { fixWeekPrompt } = require('../prompts');
const { checkFixCalls } = require('../../plan/slot-calls');
const { splitSlotCalls, keptSlots, traceRow } = require('../helpers');

async function fixWeekNode(state) {
  const { model } = getDeps();
  const prompt = fixWeekPrompt(state);
  const llmWithTools = model.bindTools(TOOLS.fix_week);
  const response = await llmWithTools.invoke(prompt);

  // the whole week's slots: a fix can change a meal on any day
  const slots = weekSlots(state.plan.weeks[state.week]);
  // in the review, the meals the reviewer asked for or picked stay as they are
  const { calls, notes } = checkFixCalls(response.tool_calls, slots, keptSlots(state));
  const { requests, plates } = splitSlotCalls(calls, state.plan);

  const decision = calls.map(c => `${c.args.slot} ${c.name}`).concat(notes).join(' | ') || 'no changes';
  return {
    requests,
    plates,
    // 'fix' keeps build_plate from moving part on; one more try so the fix loop always ends
    mode: 'fix',
    tries: state.tries + 1,
    messages: [...prompt, response],
    toolCalls: response.tool_calls ?? [],
    trace: [traceRow('fix_week', `try ${state.tries + 1}: ${decision}`)]
  };
}

module.exports = { fixWeekNode };
