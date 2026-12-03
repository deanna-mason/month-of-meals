// store.js with a stand-in browser: a restart mid-build moves on from Build, a Retry 409 isn't a failure, the 400
// path (local checks first, Back not trapped), a shelf dislike 404 checks the plan.
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.window = globalThis;
window.intakeModel = require('../public/intake-model');
window.planView = require('../public/plan-view');
globalThis.location = { hash: '#build', search: '?plan=p1', pathname: '/' };
const replaced = [];
globalThis.history = { replaceState(_s, _t, url) { replaced.push(url); const h = /#(.*)$/.exec(url); if (h) location.hash = h[1]; } };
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

const month = require('./fixtures/plan-month.json');
const clone = x => JSON.parse(JSON.stringify(x));
const model = window.intakeModel;

let mod;
test.before(async () => {
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try { mod = await import('../public/app/store.js'); } finally { globalThis.setInterval = realInterval; }
});

function fresh(extra = {}, step = 'build') {
  const { store, emptyPlan } = mod;
  store.plan = { ...emptyPlan(), id: 'p1', count: 4, weeks: [clone(month.plan.weeks[0])], approved: [], ...extra };
  store.step = step;
  location.hash = step;
  store.flash = null;
  store.editing = null;
  routes = {};
  hits.length = 0;
  replaced.length = 0;
  return store;
}
const savedStatus = (extra = {}) => ({ threadId: 'p1', running: false, weeks: clone(month.plan.weeks.slice(0, 2)), approved: [0], waitingFor: null, failed: false, done: false, saved: true, prep: { 0: 'ready' }, ...extra });

test('a restart mid-build: the poll takes in the saved weeks and moves on from Build to week 1', async () => {
  const store = fresh();
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.poll();
  assert.equal(store.plan.saved, true);
  assert.equal(store.plan.weeks.length, 2, 'the saved file\'s weeks');
  assert.deepEqual(store.plan.approved, [0]);
  assert.equal(store.plan.count, 2);
  assert.equal(location.hash, 'review-1');
});

test('a restart mid-build of a finished file goes to Print', async () => {
  const store = fresh();
  routes['GET /api/plans/p1'] = json(savedStatus({ approved: [0, 1], done: true }));
  await store.poll();
  assert.equal(location.hash, 'print');
});

test('Retry answered 404 on a plan read back: the saved weeks, and Build moves on', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'No plan with that id.' }, 404);
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.retry();
  assert.equal(store.plan.saved, true);
  assert.equal(store.plan.failed, null);
  assert.equal(store.plan.weeks.length, 2);
  assert.equal(location.hash, 'review-1');
});

test('on Review the saved plan stays on the week shown', async () => {
  const store = fresh({}, 'review-2');
  routes['GET /api/plans/p1'] = json(savedStatus());
  await store.poll();
  assert.equal(store.plan.saved, true);
  assert.equal(location.hash, 'review-2');
});

test('Retry answered 409 (another tab retried) is not shown as Stopped: the plan is read again', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'Nothing to retry.' }, 409);
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', running: true, weeks: [clone(month.plan.weeks[0])], approved: [], failed: false, done: false });
  await store.retry();
  assert.equal(store.plan.failed, null);
  assert.ok(hits.includes('GET /api/plans/p1'));
});

test('Retry 409 while the status is still failed keeps the server\'s words', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'This plan is still working.' }, 409);
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', running: false, weeks: [clone(month.plan.weeks[0])], approved: [], failed: true, error: 'Can\'t reach the model server.', done: false });
  await store.retry();
  assert.equal(store.plan.failed, 'Can\'t reach the model server.');
});

test('a 400 from Make my plan replaces the address (Back doesn\'t land on Build and post again)', async () => {
  const { store, emptyPlan } = mod;
  store.plan = emptyPlan();
  store.step = 'build';
  location.hash = 'build';
  location.search = '';
  replaced.length = 0;
  store.settings = model.defaults();
  routes = { 'POST /api/plans': json({ error: 'Some answers need a fix.', details: ['prepMinutes: Too big'] }, 400) };
  await store.startPlan();
  assert.equal(store.step, 'cooking');
  assert.match(replaced.at(-1), /#cooking$/);
  location.search = '?plan=p1';
});

test('edit-mode Save with a typed food missing its sodium goes to Foods you have, with no PUT', async () => {
  const store = fresh({}, 'health');
  const s = model.defaults();
  s.sodium = { mode: 'doctor', mg: '1500' };
  s.myFoods = [{ id: 'yog', name: 'Yogurt cup', kcal: 90, protein: 15, use: { as: 'snack' } }];
  store.settings = s;
  store.editing = { planId: 'p1', from: 'build', then: null, keep: model.defaults(), busy: false, base: '{}', start: '{}' };
  await store.saveSettings();
  assert.ok(!hits.some(h => h.startsWith('PUT')), 'nothing sent');
  assert.equal(store.flash.step, 'have');
  assert.match(store.flash.lines[0], /Yogurt cup/);
  assert.equal(location.hash, 'have');
});

test('edit-mode Save with a food used as a meal that isn\'t planned goes to Foods you have', async () => {
  const store = fresh({}, 'week');
  const s = model.defaults();
  s.meals = ['breakfast', 'dinner', 'snack'];
  s.myFoods = [{ id: 'soup', name: 'Soup', kcal: 300, protein: 20, use: { as: 'meal', kinds: ['lunch'], days: ['Mon'] } }];
  store.settings = s;
  store.editing = { planId: 'p1', from: 'build', then: null, keep: model.defaults(), busy: false, base: '{}', start: '{}' };
  await store.saveSettings();
  assert.ok(!hits.some(h => h.startsWith('PUT')));
  assert.equal(store.flash.step, 'have');
  assert.match(store.flash.lines[0], /Soup: Lunch isn't planned/);
});

test('a shelf "Didn\'t like it" answered 404 checks the plan (read back: read-only, no amber line)', async () => {
  const store = fresh();
  routes['POST /api/plans/p1/dislike'] = json({ error: 'No plan with that id.' }, 404);
  routes['GET /api/plans/p1'] = json(savedStatus());
  const out = await store.dislike('w1-dinner-1');
  assert.equal(out.lost, true);
  assert.equal(out.error, undefined);
  assert.equal(store.plan.saved, true);
});

test('a dislike that queues a swap: one note, display titles, and it won\'t be planned again', async () => {
  const store = fresh({}, 'review-1');
  const slot = store.plan.weeks[0].slots.find(s => s.fill?.type === 'recipe');
  const fill = { type: 'recipe', recipeId: 'r-new', title: 'Grilled Chicken Tacos With Pumpkin Seed Sauce', macros: { kcal: 600, protein: 40 } };
  routes['POST /api/plans/p1/dislike'] = json({ slotId: slot.id, fill, message: 'Grilled Chicken Tacos With Pumpkin Seed Sauce will be swapped in when week 1 is reviewed.', dislikes: { recipes: [], foods: [] } }, 202);
  routes['GET /api/plans/p1'] = json({ swaps: { [slot.id]: { recipeId: 'r-new', fill } }, changes: {}, dislikes: { recipes: [], foods: [] } });
  const out = await store.dislike(slot.id);
  assert.match(out.message, /won't be planned again/);
  assert.match(out.message, /Grilled Chicken Tacos with Pumpkin Seed Sauce goes in when week 1 is reviewed\./);
  assert.ok(!/With Pumpkin/.test(out.message));
});

test('Retry 404 whose GET fails for another reason keeps that reason, not "No plan with that id."', async () => {
  const store = fresh({ failed: 'Stopped.' });
  routes['POST /api/plans/p1/retry'] = json({ error: 'No plan with that id.' }, 404);
  routes['GET /api/plans/p1'] = json({ error: 'The server is busy. Try again in a moment.' }, 503);
  await store.retry();
  assert.equal(store.plan.failed, 'The server is busy. Try again in a moment.');
  assert.equal(store.plan.id, 'p1');
});

test('a dislike on a finished plan (200) says what was swapped in, with display titles', async () => {
  const store = fresh({ done: true }, 'review-1');
  const slot = store.plan.weeks[0].slots.find(s => s.fill?.type === 'recipe');
  const fill = { type: 'recipe', recipeId: 'r-new', title: 'Tacos With Pumpkin Seed Sauce', macros: { kcal: 600, protein: 40 } };
  routes['POST /api/plans/p1/dislike'] = json({ slotId: slot.id, week: 0, fill, plan: store.plan.weeks[0], message: 'Swapped in Tacos With Pumpkin Seed Sauce.', dislikes: { recipes: [], foods: [] } });
  routes['GET /api/plans/p1'] = json({ swaps: {}, changes: {}, dislikes: { recipes: [], foods: [] } });
  const out = await store.dislike(slot.id);
  assert.match(out.message, /won't be planned again\. Swapped in Tacos with Pumpkin Seed Sauce\.$/);
  assert.doesNotMatch(out.message, /reviewed/);
});

test('a dislike answered with events: the note names the dish', async () => {
  const store = fresh({}, 'review-1');
  const slot = store.plan.weeks[0].slots.find(s => s.fill?.type === 'recipe');
  routes['POST /api/plans/p1/dislike'] = () => new Response('event: step\ndata: {"node":"read_review"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  routes['GET /api/plans/p1'] = json({ swaps: {}, changes: {}, dislikes: { recipes: [], foods: [] } });
  const out = await store.dislike(slot.id);
  assert.equal(out.message, `Noted: ${require('../public/week-view').longName(slot.fill)} won't be planned again.`);
});
