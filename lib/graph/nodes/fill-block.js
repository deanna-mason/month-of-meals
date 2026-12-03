// fill_block (LLM): one tool call per slot in this part of the week, a recipe search or a plate of whole foods.
const { getDeps } = require('../deps');
const { TOOLS } = require('../../plan/tools');
const { weekSlots } = require('../../plan/days');
const { fillBlockPrompt } = require('../prompts');
const { checkSlotCalls } = require('../../plan/slot-calls');
const { splitSlotCalls, traceRow } = require('../helpers');

async function fillBlockNode(state) {
  // the slots that start in this part (a breakfast eaten all week lives only in part 1)
  const slots = weekSlots(state.plan.weeks[state.week]).filter(s => s.part === state.part);
  // nothing the model could fill (only a snack, or no slots at all): no model call; build_plate moves on
  if (!slots.some(s => s.kind !== 'snack' && !s.fixed)) {
    return { requests: [], plates: [], trace: [traceRow('fill_block', `part ${state.part + 1}: nothing to fill`)] };
  }
  const { model } = getDeps();
  const prompt = fillBlockPrompt(state);
  const llmWithTools = model.bindTools(TOOLS.fill_block);
  const response = await llmWithTools.invoke(prompt);

  // exactly one usable call per slot; a slot the model skipped gets a search in its theme
  const { calls, notes } = checkSlotCalls(response.tool_calls, slots);
  const { requests, plates } = splitSlotCalls(calls, state.plan);

  const decision = calls.map(c => `${c.args.slot} ${c.name}`).concat(notes).join(' | ');
  return {
    requests,
    plates,
    messages: [...prompt, response],
    toolCalls: response.tool_calls ?? [],
    trace: [traceRow('fill_block', decision)]
  };
}

module.exports = { fillBlockNode };
