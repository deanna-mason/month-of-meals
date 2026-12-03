// The prep planner for one approved week: propose a batch (LLM) -> check (code) -> revise (LLM, up to 3 times) ->
// give up on one component (cook it fresh) -> … -> build the sheet.
const { HumanMessage, ToolMessage } = require('@langchain/core/messages');
const { Annotation, StateGraph, START, END } = require('@langchain/langgraph');
const { getDeps } = require('../graph/deps');
const { batchFromProposal, checkBatch, applyRevision, whichToCookFresh, dayWord } = require('./check');
const { buildSheet } = require('./sheet');
const { proposeTools, reviseTools, LOOKUPS } = require('./tools');
const { listUnplanned, describeUnplanned, describeAccepted, describeProblems, describeBatch } = require('./describe');

const MAX_TRIES = 3;
const MAX_LOOKUPS = 4;

const traceRow = (node, { decision = null, reason = null, problems = [] } = {}) => ({ node, decision, reason, problems, at: new Date().toISOString() });
const concat = () => Annotation({ default: () => [], reducer: (a, b) => a.concat(b) });
const replace = initial => Annotation({ default: initial, reducer: (a, b) => b });

const PrepState = Annotation.Root({
  toolCalls: concat(),
  accepted: concat(),
  cookFresh: concat(),
  trace: concat(),
  week: Annotation(),
  components: Annotation(),
  prepDays: Annotation(),
  sessionMinutes: Annotation(),
  sheet: Annotation(),
  error: Annotation(),
  unplanned: replace(() => []),
  problems: replace(() => []),
  tries: replace(() => 0),
  lookups: replace(() => 0),
  currentBatch: replace(() => null),
  // null resets the conversation (a new batch starts clean); anything else is added on
  messages: Annotation({ default: () => [], reducer: (a, b) => (b === null ? [] : a.concat(b)) })
});

// Routing reads state.toolCalls.at(-1); with no tool call it would still see the PREVIOUS one, so record 'none'.
const callsOrNone = response => (response.tool_calls?.length ? response.tool_calls : [{ name: 'none', args: {} }]);

// load_plan: what can't be made ahead ("best fresh") goes straight on the cook-fresh list,
// and with no prep days chosen at intake, everything does
async function loadPlanNode(state) {
  if (!state.prepDays?.length) {
    return {
      unplanned: [],
      cookFresh: state.components.map(c => ({ componentId: c.id, reason: 'No prep days were chosen, so everything is cooked on the day.' })),
      trace: [traceRow('load_plan', { decision: 'no prep days: everything cooked fresh' })]
    };
  }
  const fresh = state.components.filter(c => c.fresh);
  return {
    unplanned: state.components.filter(c => !c.fresh).map(c => c.id),
    cookFresh: fresh.map(c => ({ componentId: c.id, reason: 'Best made fresh: it doesn\'t keep.' })),
    trace: [traceRow('load_plan', { decision: `${state.components.length} components, ${fresh.length} best fresh` })]
  };
}

async function proposeBatchNode(state, config) {
  // a new batch starts with an empty conversation, so ask the question; after a lookup, the model carries on
  let newMessages = [];
  if (state.messages.length === 0) {
    const days = state.prepDays.map(d => `day ${d} (${dayWord(d)})`).join(' and ');
    newMessages = [new HumanMessage(`You are planning prep sessions for one week of a meal plan. The cook preps on ${days}, up to ${state.sessionMinutes} minutes hands-on per session. Batch components that make sense (things that share the oven, the grill or the stove). Food eaten early in the week is cooked on the first prep day; later food on the next one, or frozen if it would be too old by then. The method 'counter' is no-heat prep: chopping, mixing and assembling. Propose the next batch, or look something up first. Always answer with a tool call.\n\n${describeAccepted(state)}\n\n${describeUnplanned(state)}`)];
  }
  const response = await getDeps().model.bindTools(proposeTools).invoke([...state.messages, ...newMessages], { signal: config?.signal });
  const toolCall = response.tool_calls?.[0];
  return {
    messages: [...newMessages, response],
    toolCalls: callsOrNone(response),
    trace: [traceRow('propose_batch', { decision: toolCall ? toolCall.name : 'no tool call', reason: toolCall?.args?.reason ?? null })]
  };
}

// A lookup, a tool that isn't offered here, or no tool call at all goes to run_lookup, which answers (or says what
// to use instead) and hands back to propose_batch; MAX_LOOKUPS keeps that from looping.
function routeAfterPropose(state) {
  if (state.unplanned.length === 0) return 'build_sheet';
  const name = state.toolCalls.at(-1)?.name;
  if (name === 'ProposeBatch') return 'check_batch';
  // "finished" only counts when nothing is left (or the nudges ran out)
  if (name === 'NoMoreBatches' && (state.unplanned.length === 0 || state.lookups >= MAX_LOOKUPS)) return 'build_sheet';
  return state.lookups >= MAX_LOOKUPS ? 'failure' : 'run_lookup';
}

const OFFERED = proposeTools.map(t => t.name).join(', ');

// run_lookup: no model call; answer the lookup from this run's own components, hand it back
async function runLookupNode(state) {
  const toolCall = state.toolCalls.at(-1);
  const pick = ({ id, item, dish, rawGrams, eatDays, method, handsOn }) => ({ id, item, dish, rawGrams, eatDays, method, handsOn });
  if (!LOOKUPS.includes(toolCall.name)) {
    // not a lookup: tell the model what it can do, as a reply to its call (or as a nudge when it made none)
    const why = toolCall.name === 'none' ? 'No tool was called.'
      : toolCall.name === 'NoMoreBatches' ? `Not finished: ${state.unplanned.length} still unplanned (${state.unplanned.join(', ')}).`
        : `${toolCall.name} isn't available here.`;
    const nudge = `${why} Answer with one of: ${OFFERED}.`;
    return {
      messages: [toolCall.id ? new ToolMessage({ content: nudge, tool_call_id: toolCall.id, name: toolCall.name }) : new HumanMessage(nudge)],
      lookups: state.lookups + 1,
      trace: [traceRow('run_lookup', { decision: 'nudged', reason: nudge })]
    };
  }
  let result;
  if (toolCall.name === 'list_unplanned') {
    result = listUnplanned(state.components, state.unplanned, toolCall.args?.method || undefined).map(pick);
  } else {
    const byId = Object.fromEntries(state.components.map(c => [c.id, c]));
    result = (toolCall.args?.ids || []).map(id => (byId[id] ? { id, keepsDays: byId[id].keepDays, freezes: byId[id].freezes, frozenKeepsDays: byId[id].freezerDays, handsOn: byId[id].handsOn } : { id, error: 'not a component in this week' }));
  }
  return {
    messages: [new ToolMessage({ content: JSON.stringify(result), tool_call_id: toolCall.id, name: toolCall.name })],
    lookups: state.lookups + 1,
    trace: [traceRow('run_lookup', { decision: toolCall.name, reason: JSON.stringify(toolCall.args) })]
  };
}

async function failureNode(state) {
  const toolCall = state.toolCalls.at(-1);
  let error;
  if (!toolCall || toolCall.name === 'none') error = 'The model did not make a tool call.';
  else if (state.lookups >= MAX_LOOKUPS) error = `The model kept looking things up (${state.lookups} lookups) without proposing a batch.`;
  else error = `The model asked for ${toolCall.name}, which is not an option here.`;
  return { error, trace: [traceRow('failure', { decision: error })] };
}

async function buildSheetNode(state) {
  const sheet = buildSheet({ week: state.week, accepted: state.accepted, cookFresh: state.cookFresh, unplanned: state.unplanned, components: state.components });
  return { sheet, trace: [traceRow('build_sheet', { decision: `${sheet.sessions.length} sessions, ${sheet.cookFresh.length} cook fresh` })] };
}

// check_batch: no model call; plain code decides whether the batch works
async function checkBatchNode(state) {
  const batch = state.currentBatch === null ? batchFromProposal(state.toolCalls.at(-1).args) : state.currentBatch;
  const problems = checkBatch(batch, {
    components: state.components, unplanned: state.unplanned, accepted: state.accepted, tries: state.tries,
    prepDays: state.prepDays, sessionMinutes: state.sessionMinutes
  });
  if (problems.length === 0) {
    // accepted: everything resets so the next batch starts clean
    return {
      accepted: [batch],
      unplanned: state.unplanned.filter(id => !batch.componentIds.includes(id)),
      currentBatch: null, problems: [], tries: 0, lookups: 0, messages: null,
      trace: [traceRow('check_batch', { decision: 'accepted', reason: describeBatch(batch) })]
    };
  }
  return { currentBatch: batch, problems, trace: [traceRow('check_batch', { decision: 'problems found', reason: describeBatch(batch), problems })] };
}

function routeAfterCheck(state) {
  if (state.currentBatch === null) return 'propose_batch';
  // a batch of already-planned ids can't be fixed, and give_up would have nothing to take off the list
  if (state.unplanned.length === 0) return 'build_sheet';
  if (state.tries >= MAX_TRIES) return 'give_up';
  return 'revise_batch';
}

async function reviseBatchNode(state, config) {
  const newMessage = new HumanMessage(`The batch was checked by code: ${describeBatch(state.currentBatch)}\n\nThe check found:\n${describeProblems(state.problems)}\n\nDecide how to fix this batch. Always answer with a tool call.`);
  const response = await getDeps().model.bindTools(reviseTools).invoke([...state.messages, newMessage], { signal: config?.signal });
  const toolCall = response.tool_calls?.[0];
  return {
    messages: [newMessage, response],
    toolCalls: callsOrNone(response),
    currentBatch: toolCall ? applyRevision(state.currentBatch, toolCall) : state.currentBatch,
    tries: state.tries + 1,
    trace: [traceRow('revise_batch', { decision: toolCall ? toolCall.name : 'no tool call', reason: toolCall?.args?.reason ?? null })]
  };
}

// Any answer goes back to be checked: a fix changed the batch; anything else left it as it was and used up a try, so
// give_up still ends the loop.
const routeAfterRevise = () => 'check_batch';

// give_up: 3 fixes didn't work; one component is cooked fresh instead, and planning moves on
async function giveUpNode(state) {
  const { componentId, reason } = whichToCookFresh(state);
  return {
    cookFresh: [{ componentId, reason }],
    unplanned: state.unplanned.filter(id => id !== componentId),
    currentBatch: null, problems: [], tries: 0, lookups: 0, messages: null,
    trace: [traceRow('give_up', { decision: `cook fresh: ${componentId}`, reason })]
  };
}

const workflow = new StateGraph(PrepState)
  .addNode('load_plan', loadPlanNode)
  .addNode('propose_batch', proposeBatchNode)
  .addNode('run_lookup', runLookupNode)
  .addNode('failure', failureNode)
  .addNode('build_sheet', buildSheetNode)
  .addNode('check_batch', checkBatchNode)
  .addNode('revise_batch', reviseBatchNode)
  .addNode('give_up', giveUpNode)
  .addEdge(START, 'load_plan')
  .addConditionalEdges('load_plan', state => (state.unplanned.length ? 'propose_batch' : 'build_sheet'), ['propose_batch', 'build_sheet'])
  .addConditionalEdges('propose_batch', routeAfterPropose, ['run_lookup', 'check_batch', 'build_sheet', 'failure'])
  .addEdge('run_lookup', 'propose_batch')
  .addConditionalEdges('check_batch', routeAfterCheck, ['propose_batch', 'revise_batch', 'give_up', 'build_sheet'])
  .addConditionalEdges('revise_batch', routeAfterRevise, ['check_batch'])
  .addEdge('give_up', 'propose_batch')
  .addEdge('failure', 'build_sheet')
  .addEdge('build_sheet', END);

// no checkpointer: a prep run is one invoke, and must never write into the planner's saved thread
const prepGraph = workflow.compile({ checkpointer: false });

// a component can take about 17 steps at worst (nudges, 3 revisions, give-up), so the limit grows with the week
const stepLimit = components => 60 + 20 * components.length;

// one week's prep: { week, components, prepDays, sessionMinutes } -> { sheet, trace, error }
// signal: stops the run (between steps, and in the middle of a model call)
async function runPrep(input, signal) {
  const out = await prepGraph.invoke(input, { recursionLimit: stepLimit(input.components), signal });
  // the sheet says when the planner stopped early, so the page can too
  const error = out.error ?? null;
  return { sheet: { ...out.sheet, error }, trace: out.trace, error };
}

module.exports = { prepGraph, runPrep, routeAfterPropose, routeAfterCheck, routeAfterRevise, MAX_TRIES };
