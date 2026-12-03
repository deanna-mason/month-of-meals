// draft_week (LLM, thinking on): picks the week's four themes (one per part) and its anchor ingredients.
const { getDeps } = require('../deps');
const { TOOLS, setWeekPlanTool } = require('../../plan/tools');
const { draftWeekPrompt } = require('../prompts');
const { applyWeekPlan, fallbackWeekPlan, traceRow } = require('../helpers');

async function draftWeekNode(state) {
  const { thinkingModel, searchFoods } = getDeps(); // this way the tests can swap in a fake
  const prompt = draftWeekPrompt(state);
  const llmWithTools = thinkingModel.bindTools(TOOLS.draft_week);
  const response = await llmWithTools.invoke(prompt);
  const toolCalls = response.tool_calls ?? [];

  // the set_week_plan call's args, checked against the tool's own schema like the other nodes' calls;
  // no call, or args in the wrong shape -> the person's cuisines in turn and no anchors
  const weekCall = toolCalls.find(c => c.name === 'set_week_plan');
  const checked = setWeekPlanTool.schema.safeParse(weekCall?.args ?? {});
  const args = checked.success ? checked.data : fallbackWeekPlan(state.profile, state.week);
  const plan = await applyWeekPlan(state.plan, state.week, args, searchFoods, state.profile);

  const why = !weekCall ? 'no set_week_plan call' : checked.success ? '' : 'set_week_plan args in the wrong shape';
  const themes = args.themes.join(', ') || 'no themes';
  return {
    plan,
    messages: [...prompt, response],
    toolCalls,
    // the thinking model's reasoning (why these cuisines) goes in the trace too
    trace: [traceRow('draft_week', `week ${state.week + 1}: ${themes}${why ? ` (${why}, used the profile's cuisines)` : ''}`, response.additional_kwargs?.reasoning_content)]
  };
}

module.exports = { draftWeekNode };
