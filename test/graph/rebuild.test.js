// Undoable preferences: rebuild the weeks not approved yet with an edited profile.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Command } = require('@langchain/langgraph');
const { setDeps } = require('../../lib/graph/deps');
const { graph } = require('../../lib/graph');
const { makeRuns } = require('../../lib/graph/runs');
const { createApp } = require('../../lib/app');
const { retrieveNode } = require('../../lib/graph/nodes/retrieve');
const { startPrepNode } = require('../../lib/graph/nodes/start-prep');
const { routeAfterReview, routeAfterCheck } = require('../../lib/graph/routing');
const { normalizeProfile, makePendingProfiles } = require('../../lib/plan/profile');
const { makeWeek, makeMonth } = require('../../lib/plan/month');
const { makeTargets } = require('../../lib/plan/targets');
const { fakeModel, call, says } = require('../helpers/fake-model');
const { intake, fakeDeps, fakeRetrieve, startState } = require('../helpers/graph-fixtures');

const THEMES = ['thai', 'greek', 'mexican', 'italian'];
const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
const block = says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), plate('dinner'));
const drafts = () => fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: THEMES, anchors: [] }))] });
// fix_week makes no changes (its tries run out); read_review approves
const planModel = () => fakeModel({ search_recipes: [block], repick: [says()], approve_week: [says(call('approve_week', {}))] });
// every recipe is a pasta, so "less of: pasta" shows (and is scored) everywhere
const pastaDeps = (extra = {}) => fakeDeps({ thinkingModel: drafts(), model: planModel(), retrieve: fakeRetrieve({ names: ['pasta'] }), ...extra });
const EARLIER = 'approved with your earlier settings';
const lessWarnings = week => (week.warnings || []).filter(w => /you asked for less/.test(w));
let n = 0;
const thread = () => `rebuild-${++n}`;

// a plan built and its week 1 approved: the graph is asking about week 2
async function approvedWeek1(deps, profile = intake) {
  setDeps(deps);
  const config = { configurable: { thread_id: thread() } };
  await graph.invoke({ profile }, config);
  const asked = await graph.invoke(new Command({ resume: { text: 'ok' } }), config);
  assert.deepEqual([asked.approved, asked.__interrupt__[0].value.week], [[0], 1]);
  return { config, asked };
}

test('makeWeek(profile, targets, index): one empty week, the same as makeMonth\'s', () => {
  const profile = normalizeProfile(intake);
  const targets = makeTargets(profile);
  assert.deepEqual(makeWeek(profile, targets, 2), makeMonth(profile, targets).weeks[2]);
  assert.equal(makeWeek(profile, targets, 2).id, 'w3');
});

test('normalizeProfile is the same run twice (a rebuild normalizes a profile the API already did)', () => {
  const once = normalizeProfile({ ...intake, about: { ...intake.about, heightCm: undefined, heightIn: 65 }, myFoods: [{ name: 'Oikos', kcal: 100, protein: 15, use: { as: 'meal', kinds: ['breakfast'], days: ['Mon'] } }], fixedMeals: [{ kind: 'dinner', days: ['Sat'] }] });
  assert.deepEqual(normalizeProfile(once), once);
});

test('routing: a rebuild goes to rebuild_weeks; building goes on to the next week not approved', () => {
  assert.equal(routeAfterReview({ decision: 'rebuild' }), 'rebuild_weeks');
  const plan = { weeks: [{}, {}, {}, {}] };
  assert.equal(routeAfterCheck({ plan, phase: 'build', problems: [], tries: 0, week: 1, approved: [0] }), 'next_week');
  assert.equal(routeAfterCheck({ plan, phase: 'build', problems: [], tries: 0, week: 3, approved: [0] }), 'start_review');
  // weeks 3 and 4 approved: after week 2 the build is over
  assert.equal(routeAfterCheck({ plan, phase: 'build', problems: [], tries: 0, week: 1, approved: [0, 2, 3] }), 'start_review');
});

test('rebuild: approved week 1 stays (noted), weeks 2-4 are rebuilt with the new profile, and the review starts at week 2', async () => {
  const { config, asked } = await approvedWeek1(pastaDeps());
  const week1 = asked.plan.weeks[0];
  const out = await graph.invoke(new Command({ resume: { rebuild: { ...intake, lessOf: ['pasta'] } } }), config);

  const nodes = out.trace.map(r => r.node);
  const at = nodes.lastIndexOf('rebuild_weeks');
  assert.deepEqual(nodes.slice(at - 2, at + 2), ['ask_review', 'read_review', 'rebuild_weeks', 'draft_week']);
  assert.deepEqual(out.reviews.at(-1), { week: 1, reply: '', decision: 'rebuild', changes: [] });
  assert.deepEqual(out.profile.lessOf, ['pasta']);
  assert.equal(out.rebuildWith, null);
  // week 1: the same meals, with the note
  assert.deepEqual(out.plan.weeks[0].slots, week1.slots);
  assert.equal(out.plan.weeks[0].note, EARLIER);
  assert.deepEqual(out.plan.weeks[0].targets, asked.targets);
  // weeks 2-4 were drafted again (one draft_week each since the rebuild) and checked with the new profile
  assert.equal(nodes.slice(at).filter(x => x === 'draft_week').length, 3);
  assert.ok(out.plan.weeks.slice(1).every(w => !w.note && w.slots.every(s => s.fill)));
  assert.ok(out.plan.weeks.slice(1).some(w => lessWarnings(w).length), 'pasta is flagged now');
  // the review asks about week 2, then the plan goes on
  assert.deepEqual([out.__interrupt__[0].value.week, out.approved, out.phase], [1, [0], 'review']);
  const next = await graph.invoke(new Command({ resume: { text: 'ok' } }), config);
  assert.deepEqual([next.approved, next.__interrupt__[0].value.week], [[0, 1], 2]);
});

test('rebuild back without "less of": no less-of problems and no penalty in the retrieve scores', async () => {
  const deps = pastaDeps();
  const { config } = await approvedWeek1(deps);
  await graph.invoke(new Command({ resume: { rebuild: { ...intake, lessOf: ['pasta'] } } }), config);
  const out = await graph.invoke(new Command({ resume: { rebuild: intake } }), config);
  assert.deepEqual(out.profile.lessOf, []);
  assert.ok(out.plan.weeks.every(w => !lessWarnings(w).length), out.plan.weeks.flatMap(w => w.warnings).join(' | '));
  assert.equal(out.plan.weeks[0].note, EARLIER);
  // the same search scores the same as a plan that never had "less of"
  const requests = [{ slotId: 'w2-lunch-1', query: 'noodles', cuisine: null }];
  const score = async profile => {
    setDeps({ ...deps, retrieve: fakeRetrieve({ names: ['pasta'] }) });
    const c = await retrieveNode({ ...startState(), profile, requests }, {});
    return c.candidates['w2-lunch-1'].map(x => x.score);
  };
  const fresh = await score(normalizeProfile(intake));
  assert.deepEqual(await score(out.profile), fresh);
  assert.ok((await score(normalizeProfile({ ...intake, lessOf: ['pasta'] })))[0] < fresh[0], 'less-of is a penalty');
});

test('rebuild with fewer weeks drops the unapproved ones past the end; more weeks adds them after the last', async () => {
  const deps = pastaDeps();
  const { config } = await approvedWeek1(deps);
  const id = config.configurable.thread_id;
  assert.deepEqual(Object.keys(deps.prepJobs.status(id)), ['0', '1', '2', '3']);
  const two = await graph.invoke(new Command({ resume: { rebuild: { ...intake, weeks: 2 } } }), config);
  assert.equal(two.plan.weeks.length, 2);
  // the dropped weeks' prep is gone; week 2's is the rebuilt week's
  assert.deepEqual(Object.keys(deps.prepJobs.status(id)), ['0', '1']);
  assert.equal(deps.prepJobs.inputs.filter(i => i.week === 1).length, 2);
  assert.equal(two.profile.weeks, 2);
  assert.equal(two.__interrupt__[0].value.week, 1);
  const four = await graph.invoke(new Command({ resume: { rebuild: { ...intake, weeks: 4 } } }), config);
  assert.deepEqual(four.plan.weeks.map(w => w.id), ['w1', 'w2', 'w3', 'w4']);
  assert.ok(four.plan.weeks.slice(2).every(w => w.slots.every(s => s.fill)));
  assert.equal(four.__interrupt__[0].value.week, 1);
});

test('rebuild down to the weeks already approved: nothing to build, the plan finishes', async () => {
  const deps = pastaDeps();
  const { config } = await approvedWeek1(deps);
  const out = await graph.invoke(new Command({ resume: { rebuild: { ...intake, weeks: 1 } } }), config);
  assert.equal(out.__interrupt__, undefined);
  assert.equal(out.plan.weeks.length, 1);
  assert.deepEqual(out.approved, [0]);
  assert.ok(out.shoppingList);
  assert.deepEqual(out.trace.slice(-4).map(r => r.node), ['rebuild_weeks', 'start_prep', 'collect_prep', 'shopping']);
  // week 2 was being asked about; that week is gone, so week points at the last one left
  assert.equal(out.week, 0);
});

test('rebuild: this plan\'s side-store dislikes, swaps and changes are dropped; only the new profile counts', async () => {
  const deps = pastaDeps();
  const { config, asked } = await approvedWeek1(deps);
  const id = config.configurable.thread_id;
  const lunch = asked.plan.weeks[1].slots.find(s => s.id === 'w2-lunch-1').fill;
  deps.dislikes.add(id, { recipeId: 'r-gone', title: 'Gone', at: 'x' });
  deps.swaps.add(id, 'w3-lunch-1', { recipeId: 'whatever' }, null);
  deps.changes.add(id, 'w4-dinner-1', { ask: 'something different' });
  const out = await graph.invoke(new Command({ resume: { rebuild: { ...intake, dislikedRecipes: [{ recipeId: lunch.recipeId, title: lunch.title }] } } }), config);
  assert.deepEqual(deps.dislikes.all(id), []);
  assert.deepEqual(deps.swaps.all(id), {});
  assert.deepEqual(deps.changes.all(id), {});
  assert.deepEqual(out.profile.dislikedRecipes.map(r => r.recipeId), [lunch.recipeId]);
});

test('start_prep after a rebuild starts every week not approved; after an approval only that week', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const cfg = { configurable: { thread_id: 'prep-rebuild' } };
  const state = startState({ phase: 'review', approved: [0], reviews: [{ week: 0, decision: 'approve' }, { week: 1, decision: 'rebuild' }], week: 1 });
  for (const w of state.plan.weeks) w.slots.find(s => s.kind === 'dinner').fill = { type: 'recipe', recipeId: `r${w.index}`, title: 'Traybake', portion: 1, macros: { kcal: 500, protein: 40 }, names: ['chicken'], servings: 4, equipment: ['oven'], effort: '45 minutes', makeAhead: '', lines: [{ name: 'chicken', fdcId: 171477, grams: 800 }] };
  const out = await startPrepNode(state, cfg);
  assert.match(out.trace[0].decision, /prep started for week 2, 3, 4$/);
  const after = await startPrepNode({ ...state, reviews: [...state.reviews, { week: 1, decision: 'approve' }], approved: [0, 1] }, cfg);
  assert.match(after.trace[0].decision, /already started/);
});

test('makePendingProfiles: one per plan, a newer one replaces it, take empties it', () => {
  const s = makePendingProfiles();
  assert.equal(s.has('a'), false);
  s.set('a', { weeks: 2 });
  s.set('a', { weeks: 3 });
  assert.equal(s.has('a'), true);
  assert.deepEqual(s.take('a'), { weeks: 3 });
  assert.equal(s.has('a'), false);
  assert.equal(s.take('a'), null);
});

// ---------- the route ----------

const parseEvents = text => text.trim().split('\n\n').filter(Boolean).map(b => {
  const [e, d] = b.split('\n');
  return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) };
});
const send = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function withServer(fn, deps = pastaDeps(), planner = null) {
  setDeps(deps);
  const server = createApp({ searchFoods: async () => [], planner: planner || makeRuns(graph) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    await fn({ base, deps });
  } finally {
    server.close();
  }
}

test('PUT profile in the review: rebuilds at once and streams to the next question; the status has the profile', async () => {
  await withServer(async ({ base }) => {
    let q = parseEvents(await (await send('POST', `${base}/api/plans`, intake)).text()).at(-1).data;
    const id = q.threadId;
    q = parseEvents(await (await send('POST', `${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' })).text()).at(-1).data;
    const status = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual(status.profile.likes, ['chicken']);
    const short = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { ...intake, weeks: 0 } });
    assert.equal(short.status, 400);
    const bad = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { about: {} } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, 'Some answers need a fix.');
    const res = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { ...intake, likes: ['tofu'] } });
    assert.match(res.headers.get('content-type'), /event-stream/);
    const events = parseEvents(await res.text());
    assert.ok(events.some(e => e.event === 'step' && e.data.node === 'rebuild_weeks'));
    assert.deepEqual([events.at(-1).event, events.at(-1).data.week], ['interrupt', 1]);
    const now = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual(now.profile.likes, ['tofu']);
    assert.equal(now.weeks[0].note, EARLIER);
  });
});

test('PUT profile: below the approved weeks says how many are approved', async () => {
  await withServer(async ({ base }) => {
    let q = parseEvents(await (await send('POST', `${base}/api/plans`, intake)).text()).at(-1).data;
    const id = q.threadId;
    q = parseEvents(await (await send('POST', `${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' })).text()).at(-1).data;
    q = parseEvents(await (await send('POST', `${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' })).text()).at(-1).data;
    const res = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { ...intake, weeks: 1 } });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'You\'ve approved 2 weeks, so the plan can\'t be shorter than that.');
  });
});

// draft_week takes a while, so the PUT surely comes while the weeks build
const slow = model => ({ bindTools: tools => ({ invoke: async m => { await new Promise(r => setTimeout(r, 40)); return model.bindTools(tools).invoke(m); } }) });

test('PUT profile while the weeks build: kept (202) and applied at the first review pause, before anything else', async () => {
  await withServer(async ({ base, deps }) => {
    const started = await send('POST', `${base}/api/plans`, intake);
    const first = (await started.body.getReader().read()).value;
    const id = /"threadId":"([^"]+)"/.exec(new TextDecoder().decode(first))[1];
    deps.changes.add(id, 'w1-dinner-1', { ask: 'something different' });
    const older = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { ...intake, likes: ['beef'] } });
    assert.equal(older.status, 202);
    const res = await send('PUT', `${base}/api/plans/${id}/profile`, { profile: { ...intake, likes: ['tofu'] } });
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { message: 'Applies when your weeks are ready' });
    for (;;) { const s = await (await fetch(`${base}/api/plans/${id}`)).json(); if (!s.running) break; await new Promise(r => setTimeout(r, 10)); }
    const now = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual(now.profile.likes, ['tofu']);
    assert.equal(deps.pendingProfiles.has(id), false);
    // the queued change belonged to the old weeks: dropped, never asked about
    assert.deepEqual(now.changes, {});
    const state = (await graph.getState({ configurable: { thread_id: id } })).values;
    assert.deepEqual(state.reviews.map(r => r.decision), ['rebuild']);
    assert.equal(now.waitingFor.week, 0);
  }, pastaDeps({ thinkingModel: slow(drafts()) }));
});

test('PUT profile: a sodium question first (409), a finished plan (409), an unknown plan (404)', async () => {
  const waiting = { threadId: 'x', running: false, done: false, approved: [], weeks: [{}], waitingFor: { id: 'q', kind: 'sodium', week: 0 } };
  let now = waiting;
  const planner = { status: async () => now, isRunning: () => false };
  await withServer(async ({ base }) => {
    const url = `${base}/api/plans/11111111-1111-1111-1111-111111111111/profile`;
    let res = await send('PUT', url, { profile: intake });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'Answer the sodium question first.');
    now = { ...waiting, done: true, waitingFor: null };
    res = await send('PUT', url, { profile: intake });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'This plan is finished. Start a new plan with these preferences.');
    assert.equal((await send('PUT', `${base}/api/plans/nope/profile`, { profile: intake })).status, 404);
  }, fakeDeps(), planner);
});


test('PUT profile once every week is approved (collecting the prep): finished, 409', async () => {
  const planner = { status: async () => ({ threadId: 'x', running: true, done: false, failed: false, approved: [0, 1], weeks: [{}, {}], waitingFor: null }), isRunning: () => true };
  await withServer(async ({ base }) => {
    const res = await send('PUT', `${base}/api/plans/11111111-1111-1111-1111-111111111111/profile`, { profile: intake });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'This plan is finished. Start a new plan with these preferences.');
  }, fakeDeps(), planner);
});

test('PUT profile on a failed plan: kept, and the message says to retry first', async () => {
  const kept = [];
  const planner = { status: async () => ({ threadId: 'x', running: false, done: false, failed: true, approved: [], weeks: [{}, {}], waitingFor: null }), isRunning: () => false, keepProfile: (id, p) => kept.push(p) };
  await withServer(async ({ base }) => {
    const res = await send('PUT', `${base}/api/plans/11111111-1111-1111-1111-111111111111/profile`, { profile: intake });
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { message: 'Applies when your weeks are ready (press Try again first)' });
    assert.equal(kept.length, 1);
  }, fakeDeps(), planner);
});

test('run: a pending profile left when the plan ends is cleared', async () => {
  const deps = pastaDeps();
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: { ...intake, weeks: 1 } }, () => {});
  deps.pendingProfiles.set(id, normalizeProfile(intake));
  const events = [];
  await runs.run(id, new Command({ resume: { text: 'ok' } }), (e, d) => events.push(e));
  assert.equal(events.at(-1), 'done');
  assert.equal(deps.pendingProfiles.has(id), false);
});

test('run: a dish disliked while an edit waits stays disliked after the rebuild', async () => {
  const deps = pastaDeps();
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: intake }, () => {});
  runs.keepProfile(id, normalizeProfile({ ...intake, likes: ['tofu'] }));
  const entry = { recipeId: 'r-meh', title: 'Meh', at: 'x' };
  runs.keepDislike(id, entry);
  await runs.run(id, new Command({ resume: { text: 'ok' } }), () => {});
  const now = await runs.status(id);
  assert.deepEqual(now.profile.likes, ['tofu']);
  assert.ok(now.profile.dislikedRecipes.some(r => r.recipeId === 'r-meh'));
  assert.ok(now.dislikes.recipes.some(r => r.recipeId === 'r-meh'));
});


test('status while an edit waits: the profile is the waiting edit (so a second save builds on it), with its dislikes', async () => {
  const deps = pastaDeps();
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: { ...intake, lessOf: ['pasta'] } }, () => {});
  // the edit takes "less of: pasta" away and adds a dish the person didn't like
  const edited = normalizeProfile({ ...intake, lessOf: [], dislikedRecipes: [{ recipeId: 'r-old', title: 'Old' }] });
  runs.keepProfile(id, edited);
  const now = await runs.status(id);
  assert.equal(now.pendingProfile, true);
  assert.deepEqual(now.profile.lessOf, []);
  assert.ok(now.dislikes.recipes.some(r => r.recipeId === 'r-old'));
  // the edit is only looked at, never taken
  assert.equal(deps.pendingProfiles.has(id), true);
});

test('makePendingProfiles: peek reads the waiting edit without taking it', () => {
  const s = makePendingProfiles();
  assert.equal(s.peek('a'), null);
  s.set('a', { weeks: 2 });
  assert.deepEqual(s.peek('a'), { weeks: 2 });
  assert.equal(s.has('a'), true);
});

test('PUT profile while the last week\'s reply runs (or failed): the plan may finish, so 409, never kept to be dropped', async () => {
  const kept = [];
  let now = { threadId: 'x', running: true, failed: false, done: false, phase: 'review', week: 1, approved: [0], weeks: [{}, {}], waitingFor: null };
  const planner = { status: async () => now, isRunning: () => now.running, keepProfile: (id, p) => kept.push(p) };
  await withServer(async ({ base }) => {
    const url = `${base}/api/plans/11111111-1111-1111-1111-111111111111/profile`;
    let res = await send('PUT', url, { profile: intake });
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error, 'This plan is finishing. Start a new plan with these preferences.');
    now = { ...now, running: false, failed: true };
    res = await send('PUT', url, { profile: intake });
    assert.equal(res.status, 409);
    // week 1 of 2 under review while it runs: week 2 is still to come, so the edit is kept for its question
    now = { ...now, running: true, failed: false, week: 0, approved: [] };
    res = await send('PUT', url, { profile: intake });
    assert.equal(res.status, 202);
    assert.equal(kept.length, 1);
  }, fakeDeps(), planner);
});
