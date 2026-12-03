// Swaps through the planner: the run loop, the checks, and the route's timing rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Command } = require('@langchain/langgraph');
const { setDeps } = require('../lib/graph/deps');
const { graph } = require('../lib/graph');
const { makeRuns } = require('../lib/graph/runs');
const { createApp } = require('../lib/app');
const { checkWeekNode } = require('../lib/graph/nodes/check-week');
const { approveNode } = require('../lib/graph/nodes/approve');
const { fakeModel, call, says, text } = require('./helpers/fake-model');
const { intake, fakeDeps, startState } = require('./helpers/graph-fixtures');

const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
const block = says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), plate('dinner'));
const draft = fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: ['thai', 'greek', 'mexican', 'italian'], anchors: [] }))] });
const lunchOf = (plan, w) => plan.weeks[w].slots.find(s => s.kind === 'lunch' && s.part === 0);
const thread = () => `t-${Math.random().toString(36).slice(2)}`;

test('run: a swap that arrives for the week the run stops on goes in before the question is sent', async () => {
  const deps = fakeDeps({ thinkingModel: draft, model: fakeModel({ search_recipes: [block], approve_week: [text('Which meal do you mean?')] }) });
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  let events = [];
  await runs.run(id, { profile: intake }, (event, data) => events.push({ event, data }));
  const plan = (await runs.status(id)).weeks;
  const alt = lunchOf({ weeks: plan }, 0).fill.alsoGood[0];
  deps.swaps.add(id, 'w1-lunch-1', { recipeId: alt.recipeId }, null);
  events = [];
  await runs.run(id, new Command({ resume: { text: 'hmm' } }), (event, data) => events.push({ event, data }));
  // the unclear reply's question was held back; only the one after the swap went out
  const asked = events.filter(e => e.event === 'interrupt');
  assert.equal(asked.length, 1);
  assert.equal(lunchOf({ weeks: [asked[0].data.plan] }, 0).fill.recipeId, alt.recipeId);
  assert.ok(events.some(e => e.event === 'step' && /swapped in w1-lunch-1/.test(e.data.decision)));
  assert.equal(deps.swaps.has(id, 0), false);
});

test('checkSwap: only a meal\'s own runner-up, never a recipe already in the month', async () => {
  setDeps(fakeDeps({ thinkingModel: draft, model: fakeModel({ search_recipes: [block] }) }));
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: intake }, () => {});
  const config = { configurable: { thread_id: id } };
  const { plan } = (await graph.getState(config)).values;
  // make week 1's runner-up the recipe week 2 already eats
  lunchOf(plan, 0).fill.alsoGood[0] = { ...lunchOf(plan, 0).fill.alsoGood[0], recipeId: lunchOf(plan, 1).fill.recipeId };
  await graph.updateState(config, { plan });
  assert.match((await runs.checkSwap(id, 'w1-lunch-1', { recipeId: lunchOf(plan, 1).fill.recipeId })).error, /already in your plan/);
  const ok = await runs.checkSwap(id, 'w1-lunch-1', { recipeId: lunchOf(plan, 0).fill.alsoGood[1].recipeId });
  assert.equal(ok.week, 0);
  assert.match((await runs.checkSwap(id, 'w1-breakfast-1', { recipeId: 'x' })).error, /Also good/);
});

test('check_week: a swap whose meal changed since it was picked says so; approve drops leftovers', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const state = startState({ phase: 'review' });
  lunchOf(state.plan, 0).fill = { type: 'recipe', recipeId: 'now', title: 'Now', macros: { kcal: 400, protein: 30 }, alsoGood: [] };
  deps.swaps.add('t', 'w1-lunch-1', { recipeId: 'gone' }, null);
  const out = await checkWeekNode(state, { configurable: { thread_id: 't' } });
  assert.equal(lunchOf(out.plan, 0).fill.recipeId, 'now');
  assert.ok(out.plan.weeks[0].warnings.includes('The swap for Mon+Tue lunch didn\'t go in: that meal changed since you picked it'));
  assert.match(out.trace[0].decision, /didn't go in/);
  // a swap still waiting when its week is approved is dropped
  deps.swaps.add('t', 'w1-lunch-2', { recipeId: 'late' }, null);
  await approveNode({ ...state, week: 0, approved: [] }, { configurable: { thread_id: 't' } });
  assert.equal(deps.swaps.has('t', 0), false);
});

test('POST swaps: refused while the week under review is being updated; queued for other weeks', async () => {
  const kept = [];
  let running = true;
  const planner = {
    status: async () => ({ threadId: 'x', running, phase: 'review', week: 0, waitingFor: null, done: false }),
    checkSwap: async (id, slotId) => ({ week: Number(slotId[1]) - 1, fill: { recipeId: 'b' } }),
    keepSwap: (...args) => kept.push(args),
    isRunning: () => running
  };
  const server = createApp({ searchFoods: async () => [], planner }).listen(0);
  const url = `http://localhost:${server.address().port}/api/plans/11111111-1111-1111-1111-111111111111/swaps`;
  const post = body => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    // week 1's reply is running (it could approve or change the week): no swap for it now
    const res = await post({ slotId: 'w1-lunch-1', recipeId: 'b' });
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /being updated/);
    assert.equal(kept.length, 0);
    // week 2 isn't being touched: queued
    assert.equal((await post({ slotId: 'w2-lunch-1', recipeId: 'b' })).status, 202);
    assert.equal(kept.length, 1);
  } finally {
    server.close();
  }
});
