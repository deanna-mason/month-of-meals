// store.js with a stand-in browser: a restart mid-plan (read back or gone), a busy race isn't a failure, a dislike
// stream error says so, done takes the server's approved weeks.
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.window = globalThis;
window.intakeModel = require('../public/intake-model');
window.planView = require('../public/plan-view');
globalThis.location = { hash: '#review-2', search: '?plan=p1', pathname: '/' };
const replaced = [];
globalThis.history = { replaceState(_s, _t, url) { replaced.push(url); } };
globalThis.document = { hidden: true };

let routes = {};
const hits = [];
globalThis.fetch = async (url, opts = {}) => {
  const key = `${opts.method || 'GET'} ${url}`;
  hits.push(key);
  const answer = routes[key];
  if (!answer) throw new Error(`no route for ${key}`);
  return typeof answer === 'function' ? answer(opts) : answer();
};
const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sse = events => () => new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });

const month = require('./fixtures/plan-month.json');
const clone = x => JSON.parse(JSON.stringify(x));
const NO_PLAN = 'That plan isn\'t on this computer anymore.';

let mod;
test.before(async () => {
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try { mod = await import('../public/app/store.js'); } finally { globalThis.setInterval = realInterval; }
});

function fresh(extra = {}) {
  const { store, emptyPlan } = mod;
  store.plan = { ...emptyPlan(), id: 'p1', count: 4, weeks: clone(month.plan.weeks), approved: [0], ...extra };
  store.step = 'review-2';
  store.flash = null;
  store.editing = null;
  routes = {};
  hits.length = 0;
  return store;
}
const asking = () => ({ id: 'q1', kind: 'review', week: 1, warnings: [] });
const savedStatus = () => ({ threadId: 'p1', running: false, weeks: clone(month.plan.weeks), approved: [0], waitingFor: null, failed: false, done: false, saved: true });


test('2: poll: a status read back after a restart (saved) makes the plan read-only', async () => {
  const store = fresh({ question: asking(), failed: null });
  routes['GET /api/plans/p1'] = json(savedStatus());
  const seen = [];
  const off = store.on('plan', w => seen.push(w));
  await store.poll();
  off();
  assert.equal(store.plan.saved, true);
  assert.equal(store.plan.question, null);
  assert.equal(store.plan.failed, null);
  assert.ok(seen.length > 0, 'the screens are told');
  assert.equal(window.planView.reviewMode(store.plan, 1), 'saved');
});

test('2: poll: a failed plan that comes back saved is read-only too (no Try again)', async () => {
  const store = fresh({ failed: 'A step didn\'t finish.' });
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.poll();
  assert.equal(store.plan.saved, true);
  assert.equal(store.plan.failed, null);
});

test('2: poll: a 404 (gone, no saved file) closes the plan: Targets says it isn\'t on this computer anymore', async () => {
  const store = fresh({ question: asking() });
  routes['GET /api/plans/p1'] = json({ error: 'No plan with that id.' }, 404);
  await store.poll();
  assert.equal(store.plan.id, null);
  assert.deepEqual(store.flash, { step: 'targets', lines: [NO_PLAN] });
  assert.equal(location.hash, 'targets');
  assert.ok(!/plan=/.test(replaced.at(-1)), 'the address stops naming the plan');
});

test('2: retry answered 404 checks the plan: read back -> read-only, not "No plan with that id."', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'No plan with that id.' }, 404);
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.retry();
  assert.equal(store.plan.saved, true);
  assert.equal(store.plan.failed, null);
  assert.equal(store.plan.running, false);
});

test('2: lostPlan: a 404 or a saved status is dealt with (true); anything else is left to the caller (false)', async () => {
  const store = fresh();
  const p = store.plan;
  assert.equal(store.lostPlan(p, { ok: true, status: 200, data: { saved: false } }), false);
  assert.equal(store.lostPlan(p, { ok: false, status: 0, data: { error: 'x' } }), false);
  assert.equal(store.lostPlan(p, { ok: true, status: 200, data: { saved: true } }), true);
  assert.equal(p.saved, true);
});

test('2: a settings save answered 404 on a plan read back: back to the plan, no amber line', async () => {
  const store = fresh();
  store.settings = window.intakeModel.defaults();
  store.editing = { planId: 'p1', from: 'review-2', then: null, keep: window.intakeModel.defaults(), busy: false, base: '{}', start: JSON.stringify(store.settings) };
  store.step = 'avoid';
  routes['PUT /api/plans/p1/profile'] = json({ error: 'No plan with that id.' }, 404);
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.saveSettings();
  assert.equal(store.editing, null);
  assert.equal(store.plan.saved, true);
  assert.equal(store.flash, null);
  assert.equal(location.hash, 'review-2');
});


test('4: a busy error event isn\'t a failure: no Stopped, and the plan is read again', async () => {
  const store = fresh({ question: null });
  routes['POST /api/plans/p1/reply'] = sse([['start', { threadId: 'p1' }], ['error', { threadId: 'p1', error: 'This plan is still working.', busy: true }]]);
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', running: false, weeks: clone(month.plan.weeks), approved: [0], waitingFor: asking(), failed: false, done: false });
  const r = await (await import('../public/app/api.js')).reply('p1', { id: 'q1', text: 'hi' });
  await store.stream(r);
  assert.equal(store.plan.failed, null);
  assert.ok(hits.includes('GET /api/plans/p1'), 'a GET after the stream');
  assert.equal(store.plan.question?.id, 'q1', 'the question the plan is asking comes back');
});

test('4: a real failure still stops the plan', async () => {
  const store = fresh();
  mod.onEvent('error', { threadId: 'p1', error: 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?' });
  assert.equal(store.plan.failed, 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?');
});


test('5: a dislike whose stream ended in an error returns the error, not "Noted"', async () => {
  const store = fresh();
  routes['POST /api/plans/p1/dislike'] = sse([['start', { threadId: 'p1' }], ['error', { threadId: 'p1', error: 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?' }]]);
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', weeks: store.plan.weeks, approved: [0], failed: true, swaps: {}, changes: {}, dislikes: { recipes: [], foods: [] } });
  const out = await store.dislike('w2-dinner-1');
  assert.equal(out.error, 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?');
  assert.equal(out.message, undefined);
  assert.equal(store.plan.notes['w2-dinner-1'], undefined);
});


test('7: done takes the server\'s approved weeks (the count only when they\'re missing)', () => {
  const store = fresh({ count: 4 });
  mod.onEvent('done', { threadId: 'p1', approved: [0, 1] });
  assert.deepEqual(store.plan.approved, [0, 1]);
  const again = fresh({ count: 3 });
  mod.onEvent('done', { threadId: 'p1' });
  assert.deepEqual(again.plan.approved, [0, 1, 2]);
});


test('fix 1: preferences on a plan whose first step failed: press Try again first', async () => {
  const store = fresh({ failed: 'Something went wrong.', weeks: [], count: 4, approved: [] });
  store.step = 'build';
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', running: false, weeks: [], approved: [], failed: true, done: false, error: 'Something went wrong.' });
  await store.editPreferences('avoid');
  assert.equal(store.editing, null);
  assert.deepEqual(store.flash.lines, ['Press Try again first; your settings open once the plan\'s first step finishes.']);
});

test('fix 1: while the first step is still running, the old line stays', async () => {
  const store = fresh({ weeks: [], count: 4, approved: [] });
  store.step = 'build';
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', running: true, weeks: [], approved: [], failed: false, done: false });
  await store.editPreferences('avoid');
  assert.deepEqual(store.flash.lines, ['Your settings open once the plan\'s first step finishes, in a few seconds.']);
});
