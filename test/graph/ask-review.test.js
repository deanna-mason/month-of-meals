const test = require('node:test');
const assert = require('node:assert/strict');
const { StateGraph, MemorySaver, Command, START, END } = require('@langchain/langgraph');
const { PlannerState } = require('../../lib/graph/state');
const { askReviewNode } = require('../../lib/graph/nodes/ask-review');
const { startState } = require('../helpers/graph-fixtures');

const oneNode = () => new StateGraph(PlannerState).addNode('ask_review', askReviewNode)
  .addEdge(START, 'ask_review').addEdge('ask_review', END).compile({ checkpointer: new MemorySaver() });

test('ask_review: pauses with the week and its warnings, then keeps the reply', async () => {
  const graph = oneNode();
  const config = { configurable: { thread_id: 'r1' } };
  const state = startState({ phase: 'review', week: 1 });
  state.plan.weeks[1].warnings = ['Sun is 12 g short on protein'];

  const paused = await graph.invoke(state, config);
  assert.deepEqual(paused.__interrupt__[0].value, { kind: 'review', week: 1, warnings: ['Sun is 12 g short on protein'] });
  assert.equal(paused.reply, undefined);

  const out = await graph.invoke(new Command({ resume: { text: 'swap Tuesday dinner for fish' } }), config);
  assert.equal(out.reply, 'swap Tuesday dinner for fish');
  assert.equal(out.trace.at(-1).node, 'ask_review');
  assert.match(out.trace.at(-1).decision, /swap Tuesday dinner for fish/);
});

test('ask_review: a week with no warnings sends an empty list', async () => {
  const graph = oneNode();
  const paused = await graph.invoke(startState({ phase: 'review', week: 0 }), { configurable: { thread_id: 'r2' } });
  assert.deepEqual(paused.__interrupt__[0].value.warnings, []);
});
