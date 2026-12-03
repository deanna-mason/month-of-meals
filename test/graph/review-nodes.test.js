const test = require('node:test');
const assert = require('node:assert/strict');
const { Annotation, StateGraph, MemorySaver, Command, START, END } = require('@langchain/langgraph');
const { setDeps } = require('../../lib/graph/deps');
const { startReviewNode } = require('../../lib/graph/nodes/start-review');
const { approveNode } = require('../../lib/graph/nodes/approve');
const { confirmSodiumNode } = require('../../lib/graph/nodes/confirm-sodium');
const { checkWeekNode } = require('../../lib/graph/nodes/check-week');
const { routeAfterSodium } = require('../../lib/graph/routing');
const { changesToRequests, sodiumDays } = require('../../lib/graph/helpers');
const { reviewPrompt } = require('../../lib/graph/prompts');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

const TUE = { kind: 'sodium-day', day: 'Tue', message: 'Tue is 340 mg over the sodium limit' };
const WED = { kind: 'sodium-day', day: 'Wed', message: 'Wed is 90 mg over the sodium limit' };
const PROTEIN = { kind: 'protein-day', day: 'Mon', message: 'Mon is 20 g short on protein' };

test('start_review: review phase, week 1, fresh tries', async () => {
  const out = await startReviewNode(startState({ week: 3, part: 4, mode: 'fix', tries: 2 }));
  assert.deepEqual([out.phase, out.week, out.mode, out.tries, out.problems], ['review', 0, 'review', 0, []]);
  assert.equal(out.trace[0].node, 'start_review');
});

test('approve: marks the week, saves the plan under the thread id, moves on; the 4th approval ends', async () => {
  const saved = [];
  setDeps(fakeDeps({ savePlan: (id, plan) => saved.push({ id, plan }) }));
  const config = { configurable: { thread_id: 'abc-123' } };

  const out = await approveNode(startState({ phase: 'review', week: 1, approved: [0], tries: 1, problems: [PROTEIN], reviews: [] }), config);
  assert.deepEqual(out.approved, [0, 1]);
  assert.deepEqual([out.week, out.tries, out.problems], [2, 0, []]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].id, 'abc-123');
  assert.deepEqual(saved[0].plan.approved, [0, 1]);
  assert.equal(saved[0].plan.plan.weeks.length, 4);

  const last = await approveNode(startState({ phase: 'review', week: 3, approved: [0, 1, 2] }), config);
  assert.deepEqual(last.approved, [0, 1, 2, 3]);
  assert.equal(last.week, 3);
  assert.match(last.trace[0].decision, /plan is done/);

  await approveNode(startState({ week: 0 }), {});
  assert.equal(saved.length, 2);
});

test('check_week: sodium days OK\'d for a week are left out for that week only', async () => {
  // the lowest limit intake allows, and 500 mg in every meal: every day is over
  const intake = { sodium: { mode: 'doctor', mg: 500 } };
  const state = startState({ intake, week: 1, allowOverSodium: { 1: ['Mon', 'Tue'] } });
  for (const w of [0, 1]) state.plan.weeks[w].slots.forEach(s => {
    s.fill = { type: 'plate', items: [{ fdcId: 1, name: 'x', grams: 100 }], macros: { kcal: s.budget.kcal, protein: s.budget.protein, carbs: 0, fat: 0, fiber: 0, sodium: 500 }, warnings: [] };
  });
  const w2 = sodiumDays((await checkWeekNode(state)).problems).map(p => p.day);
  assert.deepEqual(w2, ['Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  const w1 = sodiumDays((await checkWeekNode({ ...state, week: 0 })).problems).map(p => p.day);
  assert.deepEqual(w1, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
});

function sodiumGraph() {
  const S = Annotation.Root({
    week: Annotation(), tries: Annotation(), problems: Annotation(), decision: Annotation(), allowOverSodium: Annotation(),
    trace: Annotation({ default: () => [], reducer: (a, b) => a.concat(b) })
  });
  return new StateGraph(S).addNode('confirm_sodium', confirmSodiumNode).addEdge(START, 'confirm_sodium').addEdge('confirm_sodium', END).compile({ checkpointer: new MemorySaver() });
}

test('confirm_sodium: pauses with the days over; OK records them for that week', async () => {
  const g = sodiumGraph();
  const config = { configurable: { thread_id: 's1' } };
  const paused = await g.invoke({ week: 2, tries: 0, problems: [TUE, PROTEIN, WED], allowOverSodium: { 0: ['Sat'], 2: ['Mon'] } }, config);
  assert.deepEqual(paused.__interrupt__[0].value, {
    kind: 'sodium', week: 2, options: ['ok', 'lower'],
    days: [{ day: 'Tue', message: TUE.message }, { day: 'Wed', message: WED.message }]
  });

  const out = await g.invoke(new Command({ resume: { answer: 'ok' } }), config);
  assert.equal(out.decision, 'ok');
  assert.deepEqual(out.allowOverSodium, { 0: ['Sat'], 2: ['Mon', 'Tue', 'Wed'] });
  assert.equal(routeAfterSodium(out), 'check_week');
});

test('confirm_sodium: "lower" sends only the sodium problems to fix_week, once', async () => {
  const g = sodiumGraph();
  const config = { configurable: { thread_id: 's2' } };
  await g.invoke({ week: 0, tries: 0, problems: [TUE, PROTEIN], allowOverSodium: {} }, config);
  const out = await g.invoke(new Command({ resume: { answer: 'lower' } }), config);
  assert.equal(out.decision, 'lower');
  assert.deepEqual(out.problems, [TUE]);
  assert.equal(routeAfterSodium(out), 'fix_week');

  // after the one try (fix_week added 1), only OK is offered, and "lower" counts as OK
  const g2 = sodiumGraph();
  const c2 = { configurable: { thread_id: 's3' } };
  const paused = await g2.invoke({ week: 0, tries: 1, problems: [TUE], allowOverSodium: {} }, c2);
  assert.deepEqual(paused.__interrupt__[0].value.options, ['ok']);
  const again = await g2.invoke(new Command({ resume: { answer: 'lower' } }), c2);
  assert.equal(again.decision, 'ok');
  assert.deepEqual(again.allowOverSodium, { 0: ['Tue'] });
});

test('changesToRequests: the person\'s words as the query, in the cuisine they asked for or the slot\'s theme', () => {
  const { plan } = startState();
  plan.weeks[1].slots.filter(s => s.part === 2).forEach(s => { s.theme = 'mexican'; });
  assert.deepEqual(changesToRequests([{ slot: 'w2-dinner-3', ask: 'something with fish', cuisine: null }, { slot: 'w2-lunch-3', ask: 'pasta', cuisine: 'italian' }], plan), [
    { slotId: 'w2-dinner-3', query: 'something with fish', cuisine: 'mexican', diet: null },
    { slotId: 'w2-lunch-3', query: 'pasta', cuisine: 'italian', diet: null }
  ]);
});

test('reviewPrompt: the week by slot id (no snacks), its warnings and the reply', () => {
  const state = startState({ week: 1, reply: 'swap Tuesday dinner for fish' });
  state.plan.weeks[1].warnings = ['Sun is 12 g short on protein'];
  const [system, human] = reviewPrompt(state);
  assert.match(system.content, /approve_week/);
  assert.match(human.content, /w2-dinner-1 \(Mon\+Tue dinner\): empty/);
  assert.doesNotMatch(human.content, /snack/);
  assert.match(human.content, /Sun is 12 g short on protein/);
  assert.match(human.content, /"swap Tuesday dinner for fish"/);
});

test('shopping: the list from the approved plan, and the finished month saved with its prep sheets', async () => {
  const { shoppingNode } = require('../../lib/graph/nodes/shopping');
  const deps = fakeDeps();
  setDeps(deps);
  const state = startState({ approved: [0, 1, 2, 3], reviews: [], allowOverSodium: {}, prep: { 0: { week: 0, sessions: [], cookFresh: [] } } });
  state.plan.weeks[0].slots.find(s => s.kind === 'lunch' && s.part === 0).fill = { type: 'plate', items: [{ fdcId: 171477, name: 'zz chicken', grams: 150 }], macros: {} };
  const out = await shoppingNode(state, { configurable: { thread_id: 'done-1' } });
  const rows = [...out.shoppingList.monthly, ...out.shoppingList.weeks.flatMap(w => w.fresh)];
  assert.deepEqual(rows.map(r => [r.fdcId, r.grams]), [[171477, 300]]);
  assert.match(out.trace[0].decision, /monthly buys/);
  assert.equal(deps.saved.at(-1).id, 'done-1');
  assert.deepEqual(Object.keys(deps.saved.at(-1).plan).sort(), ['allowOverSodium', 'approved', 'plan', 'prep', 'profile', 'reviews', 'shoppingList', 'targets']);
});
