// "Make a new plan" in store.js: settings carried forward (with disliked dishes), the banner flag, and a closed
// plan's late events kept off the new one.
const test = require('node:test');
const assert = require('node:assert/strict');

globalThis.window = globalThis;
window.intakeModel = require('../public/intake-model');
window.planView = require('../public/plan-view');
globalThis.location = { hash: '#print', search: '?plan=p1', pathname: '/' };
const replaced = [];
globalThis.history = { replaceState(_s, _t, url) { replaced.push(url); } };
globalThis.document = { hidden: true };

let routes = {};
globalThis.fetch = async (url, opts = {}) => {
  const key = `${opts.method || 'GET'} ${url}`;
  const answer = routes[key];
  if (!answer) throw new Error(`no route for ${key}`);
  return answer(opts);
};
const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const month = require('./fixtures/plan-month.json');
const model = window.intakeModel;
const clone = x => JSON.parse(JSON.stringify(x));
const DISLIKES = { recipes: [{ recipeId: 'r-new', title: 'Disliked during the run' }], foods: [] };

let mod;
test.before(async () => {
  const realInterval = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  try { mod = await import('../public/app/store.js'); } finally { globalThis.setInterval = realInterval; }
});

function finished() {
  const { store, emptyPlan } = mod;
  store.plan = { ...emptyPlan(), id: 'p1', count: 4, weeks: clone(month.plan.weeks), approved: [0, 1, 2, 3], done: true };
  store.step = 'print';
  store.settings = model.defaults();
  store.editing = null;
  store.unsavedEdit = { planId: 'p1', settings: {}, base: '{}' };
  store.oldPlan = null;
  store.fromLast = false;
  location.hash = '#print';
  replaced.length = 0;
  routes = {};
  return store;
}

test('newPlan: the settings come from the plan\'s profile with its dislikes; the plan closes; Targets with the banner', async () => {
  const store = finished();
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', done: true, profile: clone(month.profile), dislikes: DISLIKES });
  await store.newPlan();
  assert.deepEqual(store.settings, model.fromProfile(month.profile, DISLIKES));
  assert.ok(store.settings.dislikedRecipes.some(d => d.recipeId === 'r-new'));
  assert.equal(store.plan.id, null);
  assert.equal(store.plan.done, false);
  assert.equal(store.unsavedEdit, null);
  assert.equal(store.fromLast, true);
  assert.equal(location.hash, 'targets');
  assert.ok(replaced.some(u => !/plan=/.test(u)));
});

test('newPlan: the status can\'t be had: the plan\'s own copy of its profile is used', async () => {
  const store = finished();
  store.plan.profile = clone(month.profile);
  store.plan.dislikes = DISLIKES;
  routes['GET /api/plans/p1'] = json({ error: 'down' }, 503);
  await store.newPlan();
  assert.deepEqual(store.settings, model.fromProfile(month.profile, DISLIKES));
  assert.equal(store.fromLast, true);
});

test('newPlan: no profile anywhere: the settings in this tab stay, and there is no banner', async () => {
  const store = finished();
  store.settings.targets.kcal = '1900';
  routes['GET /api/plans/p1'] = json({ error: 'down' }, 503);
  await store.newPlan();
  assert.equal(store.settings.targets.kcal, '1900');
  assert.equal(store.fromLast, false);
  assert.equal(store.plan.id, null);
});

test('newPlanWith (an old plan\'s profile, from a 410): filled in, banner on, the old plan let go', () => {
  const store = finished();
  store.oldPlan = { error: 'old', profile: clone(month.profile) };
  store.flash = { step: 'targets', lines: ['old'] };
  store.newPlanWith(store.oldPlan.profile);
  assert.deepEqual(store.settings, model.fromProfile(month.profile));
  assert.equal(store.oldPlan, null);
  assert.equal(store.flash, null);
  assert.equal(store.fromLast, true);
});

test('startFromScratch: the defaults, and the banner goes', () => {
  const store = finished();
  store.newPlanWith(clone(month.profile));
  store.startFromScratch();
  assert.deepEqual(store.settings, model.defaults());
  assert.equal(store.fromLast, false);
});

test('a closed plan\'s stream goes on without touching the new one', async () => {
  const store = finished();
  store.plan.done = false;
  store.plan.approved = [0, 1];
  let release;
  const body = new ReadableStream({
    start(c) {
      release = () => {
        c.enqueue(new TextEncoder().encode(`event: week\ndata: ${JSON.stringify({ week: 2, plan: month.plan.weeks[2] })}\n\nevent: done\ndata: {"threadId":"p1","approved":[0,1,2,3]}\n\n`));
        c.close();
      };
    }
  });
  const reading = store.stream({ stream: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }) });
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', profile: clone(month.profile), dislikes: DISLIKES });
  await store.newPlan();
  const fresh = store.plan;
  release();
  await reading;
  assert.equal(store.plan, fresh);
  assert.deepEqual(fresh.weeks, []);
  assert.equal(fresh.done, false);
  assert.equal(fresh.running, false);
  assert.equal(location.hash, 'targets');
});

test('starting the plan ends the banner', async () => {
  const store = finished();
  store.newPlanWith(clone(month.profile));
  routes['POST /api/plans'] = json({ error: 'nope' }, 500);
  await store.startPlan();
  assert.equal(store.fromLast, false);
});

test('Back into the closed plan\'s steps lands on Ready (Build doesn\'t start a plan by itself)', async () => {
  const store = finished();
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', profile: clone(month.profile), dislikes: DISLIKES });
  await store.newPlan();
  // an older entry of this tab's history: its address still says ?plan=p1
  location.search = '?plan=p1';
  try {
    store.show('build');
    assert.equal(store.step, 'ready');
    assert.equal(store.plan.running, false);
    store.show('review-2');
    assert.equal(store.step, 'ready');
    location.search = '';
    store.show('build');
    assert.equal(store.step, 'build');
  } finally { location.search = '?plan=p1'; }
});

test('a ?plan that isn\'t the closed plan (a resume that failed) doesn\'t bounce Make my plan back to Ready', async () => {
  const store = finished();
  routes['GET /api/plans/p1'] = json({ threadId: 'p1', profile: clone(month.profile), dislikes: DISLIKES });
  await store.newPlan();
  location.search = '?plan=other-plan';
  try {
    store.show('build');
    assert.equal(store.step, 'build');
  } finally { location.search = '?plan=p1'; store.plan.running = false; }
});
