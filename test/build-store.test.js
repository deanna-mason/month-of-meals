// The shared plan handler (store.js) and event reader (api.js) in node with a stand-in browser (fake fetch, address,
// history).
const test = require('node:test');
const assert = require('node:assert/strict');

// the browser globals store.js reads when it loads (its 5-second poll timer is not started here)
globalThis.window = globalThis;
window.intakeModel = require('../public/intake-model');
window.planView = require('../public/plan-view');
globalThis.location = { hash: '#build', search: '', pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.document = { hidden: true };

// fetch answers by "METHOD path"; a function answer is called with the request
let routes = {};
globalThis.fetch = async (url, opts = {}) => {
  const key = `${opts.method || 'GET'} ${url}`;
  const answer = routes[key];
  if (!answer) throw new Error(`no route for ${key}`);
  return typeof answer === 'function' ? answer(opts) : answer();
};
const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sse = events => () => new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });

const month = require('./fixtures/plan-month.json');
const clone = x => JSON.parse(JSON.stringify(x));

let mod, api;
test.before(async () => {
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try {
    mod = await import('../public/app/store.js');
    api = await import('../public/app/api.js');
  } finally { globalThis.setInterval = realInterval; }
});

function fresh(extra = {}) {
  const { store, emptyPlan } = mod;
  store.plan = { ...emptyPlan(), id: 'p1', count: 2, weeks: clone(month.plan.weeks.slice(0, 2)), ...extra };
  store.step = 'build';
  routes = {};
  return store;
}

test('readEvents: a throwing handler skips that event, the stream goes on', async () => {
  const seen = [];
  const r = sse([['step', { node: 'a' }], ['step', { node: 'b' }]])();
  const realError = console.error;
  console.error = () => {};
  try {
    await api.readEvents(r, (e, d) => { seen.push(d.node); if (d.node === 'a') throw new Error('boom'); });
  } finally { console.error = realError; }
  assert.deepEqual(seen, ['a', 'b']);
});

test('emit: one throwing listener doesn\'t stop the others', () => {
  const store = fresh();
  const got = [];
  const off1 = store.on('x-test', () => { throw new Error('boom'); });
  const off2 = store.on('x-test', d => got.push(d));
  const realError = console.error;
  console.error = () => {};
  try { store.emit('x-test', 1); } finally { console.error = realError; off1(); off2(); }
  assert.deepEqual(got, [1]);
});

test('interrupt with plan null keeps the week it already has', () => {
  const store = fresh();
  const before = store.plan.weeks[1];
  mod.onEvent('interrupt', { threadId: 'p1', id: 'q', kind: 'sodium', week: 1, plan: null, days: [], options: [] });
  assert.equal(store.plan.weeks[1], before);
  assert.equal(store.plan.question.week, 1);
  assert.equal(store.plan.question.plan, before);
});

test('retry: running is set before the answer, so a poll in flight can\'t bring the failure back', async () => {
  const store = fresh({ failed: 'Stopped.' });
  let release;
  routes['POST /api/plans/p1/retry'] = () => new Promise(res => { release = () => res(sse([['done', { threadId: 'p1', approved: [0, 1] }]])()); });
  const going = store.retry();
  assert.equal(store.plan.running, true);
  assert.equal(store.plan.failed, null);
  // a poll now does nothing (it would have set failed again from the old status)
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', weeks: store.plan.weeks, approved: [], failed: true });
  await store.poll();
  assert.equal(store.plan.failed, null);
  release();
  await going;
  assert.equal(store.plan.running, false);
  assert.equal(store.plan.done, true);
});

test('retry: a JSON answer shows its error and stops running', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'Can\'t reach the model server.' }, 503);
  await store.retry();
  assert.equal(store.plan.running, false);
  assert.equal(store.plan.failed, 'Can\'t reach the model server.');
});

test('dislike answered with events: the note is written and the queued swaps are fetched after', async () => {
  const store = fresh();
  routes['POST /api/plans/p1/dislike'] = sse([['step', { node: 'read_review', decision: null }]]);
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', weeks: store.plan.weeks, approved: [], swaps: { 'w1-lunch-1': { recipeId: 'r9' } }, changes: { 'w1-dinner-1': { ask: 'x' } }, dislikes: { recipes: [{ recipeId: 'r1' }], foods: [] } });
  const was = require('../public/week-view').longName(store.plan.weeks[0].slots.find(x => x.id === 'w1-dinner-1').fill);
  const out = await store.dislike('w1-dinner-1');
  assert.equal(out.message, `Noted: ${was} won't be planned again.`);
  assert.equal(store.plan.notes['w1-dinner-1'], out.message);
  assert.deepEqual(Object.keys(store.plan.swaps), ['w1-lunch-1']);
  assert.deepEqual(store.plan.dislikes.recipes, [{ recipeId: 'r1' }]);
});

test('a rebuild\'s late GET doesn\'t erase a question that arrived meanwhile', async () => {
  const store = fresh({ approved: [0] });
  let release;
  routes['GET /api/plans/p1'] = () => new Promise(res => { release = () => res(json({ threadId: 'p1', weeks: clone(month.plan.weeks.slice(0, 2)), approved: [0], swaps: {}, changes: {} })()); });
  mod.onEvent('step', { node: 'rebuild_weeks', decision: null });
  await new Promise(r => setImmediate(r));
  mod.onEvent('interrupt', { threadId: 'p1', id: 'q2', kind: 'review', week: 1, plan: clone(month.plan.weeks[1]), warnings: [] });
  release();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(store.plan.question?.id, 'q2');
});

test('poll: a failure shows the server\'s words when the status has them', async () => {
  const store = fresh();
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', weeks: store.plan.weeks, approved: [], failed: true, error: 'Atlas didn\'t answer (500 kcal over).' });
  await store.poll();
  assert.equal(store.plan.failed, 'Atlas didn\'t answer (500 cal over).');
});
