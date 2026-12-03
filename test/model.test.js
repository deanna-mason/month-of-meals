const test = require('node:test');
const assert = require('node:assert/strict');
const { makeModel } = require('../lib/model');
const { CHAT_MODEL, LLM_BASE_URL } = require('../lib/config');
const { HumanMessage, AIMessage } = require('@langchain/core/messages');
const { fakeModel, call, says, text } = require('./helpers/fake-model');
const { TOOLS } = require('../lib/plan/tools');
const { messagesStateReducer } = require('@langchain/langgraph');

test('makeModel: the config model on the configured server, thinking off by default', () => {
  const m = makeModel();
  assert.equal(m.model, CHAT_MODEL);
  assert.equal(m.clientConfig.baseURL, LLM_BASE_URL);
  assert.deepEqual(m.invocationParams({}).chat_template_kwargs, { enable_thinking: false });
});

test('makeModel: a stalled call times out and is retried (longer with thinking)', () => {
  const { TIMEOUT_MS, THINKING_TIMEOUT_MS } = require('../lib/model');
  assert.equal(makeModel().timeout, TIMEOUT_MS);
  assert.equal(makeModel({ thinking: true }).timeout, THINKING_TIMEOUT_MS);
  assert.equal(makeModel().caller.maxRetries, 2);
});

test('makeModel({ thinking: true }) sends no thinking switch', () => {
  assert.equal(makeModel({ thinking: true }).invocationParams({}).chat_template_kwargs, undefined);
});

test('fakeModel in order: replies one by one and records what each call saw', async () => {
  const m = fakeModel([says(call('set_week_plan', { themes: ['a', 'b', 'c', 'd'], anchors: ['x', 'y', 'z'] }, 'c1')), text('done')]);
  const r1 = await m.bindTools(TOOLS.draft_week).invoke([new HumanMessage('plan week 1')]);
  assert.ok(r1 instanceof AIMessage);
  assert.equal(r1.tool_calls[0].name, 'set_week_plan');
  assert.equal((await m.invoke([new HumanMessage('hi')])).content, 'done');
  assert.deepEqual(m.seen.map(s => s.tools), [['set_week_plan'], []]);
  assert.equal(m.seen[0].messages[0].content, 'plan week 1');
  await assert.rejects(m.invoke([]), /no reply left/);
});

test('fakeModel by tool: answers by the first bound tool, the last reply repeats', async () => {
  const m = fakeModel({ repick: [says(call('repick', { slot: 's1', query: 'lighter' }))], approve_week: [says(call('approve_week', {})), text('again')] });
  const review = m.bindTools(TOOLS.read_review);
  assert.equal((await review.invoke([])).tool_calls[0].name, 'approve_week');
  assert.equal((await review.invoke([])).content, 'again');
  assert.equal((await review.invoke([])).content, 'again');
  const fix = m.bindTools(TOOLS.fix_week);
  assert.equal((await fix.invoke([])).tool_calls[0].args.query, 'lighter');
  assert.equal(m.seen.length, 4);
  await assert.rejects(m.bindTools(TOOLS.draft_week).invoke([]), /no reply scripted for set_week_plan/);
});

test('fakeModel: every reply is a new message, and a repeated reply gets fresh call ids', async () => {
  const reply = says(call('repick', { slot: 's1', query: 'lighter' }, 'p1'));
  const m = fakeModel({ repick: [reply] });
  const pick = m.bindTools(TOOLS.fix_week);
  const a = await pick.invoke([]);
  const b = await pick.invoke([]);
  assert.notEqual(a, reply);
  assert.notEqual(a, b);
  assert.equal(a.tool_calls[0].id, 'p1');
  assert.notEqual(b.tool_calls[0].id, a.tool_calls[0].id);
  // the reducer stamps ids on messages; that must not reach the script or the next reply
  a.id = 'set-by-reducer';
  assert.equal((await pick.invoke([])).id, undefined);
  assert.equal(reply.id, undefined);
  let state = messagesStateReducer([], [await pick.invoke([])]);
  state = messagesStateReducer(state, [await pick.invoke([])]);
  assert.equal(state.length, 2);
});
