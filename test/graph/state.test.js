const test = require('node:test');
const assert = require('node:assert/strict');
const { StateGraph, START, END } = require('@langchain/langgraph');
const { PlannerState } = require('../../lib/graph/state');

test('state has every field the nodes use', () => {
  assert.deepEqual(Object.keys(PlannerState.spec).sort(), [
    'allowOverSodium', 'approved', 'candidates', 'decision', 'messages', 'mode', 'notes', 'part', 'phase', 'plan', 'plates', 'prep', 'problems', 'profile', 'rebuildWith',
    'reply', 'requests', 'reviews', 'shoppingList', 'targets', 'toolCalls', 'trace', 'tries', 'week'
  ]);
});

test('history adds on (starting empty); everything else is replaced by the latest value', async () => {
  const graph = new StateGraph(PlannerState)
    .addNode('a', () => ({ trace: ['a'], toolCalls: [{ name: 't' }], week: 1, plan: { id: 'new' }, requests: [] }))
    .addNode('b', () => ({ trace: ['b'], week: 2 }))
    .addEdge(START, 'a').addEdge('a', 'b').addEdge('b', END)
    .compile();
  const out = await graph.invoke({ week: 0, plan: { id: 'old' }, requests: [{ slotId: 'x' }] });
  assert.deepEqual(out.trace, ['a', 'b']);
  assert.deepEqual(out.toolCalls, [{ name: 't' }]);
  assert.equal(out.messages.length, 0);
  assert.equal(out.week, 2);
  assert.deepEqual(out.plan, { id: 'new' });
  assert.deepEqual(out.requests, []);
});

test('review fields: reviews add on; approved and allowOverSodium start empty and are replaced', async () => {
  const graph = new StateGraph(PlannerState)
    .addNode('a', s => ({ reviews: [{ week: 0, decision: 'change' }], approved: [...s.approved, 0], allowOverSodium: { ...s.allowOverSodium, 0: ['Tue'] }, phase: 'review', decision: 'change', reply: 'swap it' }))
    .addNode('b', s => ({ reviews: [{ week: 0, decision: 'approve' }], approved: [...s.approved, 1], decision: 'approve' }))
    .addEdge(START, 'a').addEdge('a', 'b').addEdge('b', END)
    .compile();
  const out = await graph.invoke({});
  assert.deepEqual(out.reviews.map(r => r.decision), ['change', 'approve']);
  assert.deepEqual(out.approved, [0, 1]);
  assert.deepEqual(out.allowOverSodium, { 0: ['Tue'] });
  assert.deepEqual([out.phase, out.decision, out.reply], ['review', 'approve', 'swap it']);
});
