const test = require('node:test');
const assert = require('node:assert/strict');
const { Annotation, StateGraph, MemorySaver, interrupt, START, END } = require('@langchain/langgraph');
const { createApp } = require('../lib/app');
const { makeRuns } = require('../lib/graph/runs');
const { intake } = require('./helpers/graph-fixtures');

// A stand-in for the planner with the same node names and pauses: build two weeks, review each, done.
// `gate` lets a test hold the build open to see a second request bounce.
function tinyPlanner({ gate = Promise.resolve(), failApproveOnce = false } = {}) {
  let failed = false;
  const S = Annotation.Root({
    profile: Annotation(), plan: Annotation(), week: Annotation(), phase: Annotation(), reply: Annotation(),
    approved: Annotation({ default: () => [], reducer: (a, b) => b }),
    trace: Annotation({ default: () => [], reducer: (a, b) => a.concat(b) })
  });
  const row = (node, decision) => [{ node, decision }];
  const g = new StateGraph(S)
    .addNode('build', async () => { await gate; return { plan: { weeks: [{ id: 'w1' }, { id: 'w2' }] }, week: 0, trace: row('build', 'week 1 built') }; })
    .addNode('next_week', async s => ({ week: s.week + 1, trace: [{ node: 'next_week', decision: 'week 2', why: 'thought about it' }] }))
    .addNode('start_review', async () => ({ phase: 'review', week: 0, trace: row('start_review', 'reviewing') }))
    .addNode('ask_review', async s => { const r = interrupt({ kind: 'review', week: s.week }); return { reply: r.text, trace: row('ask_review', r.text) }; })
    .addNode('approve', async s => {
      if (failApproveOnce && !failed) { failed = true; throw new Error('connect ECONNREFUSED model-server'); }
      return { approved: [...s.approved, s.week], week: s.week + 1, trace: row('approve', 'ok') };
    })
    .addEdge(START, 'build').addEdge('build', 'next_week').addEdge('next_week', 'start_review').addEdge('start_review', 'ask_review')
    .addEdge('ask_review', 'approve')
    .addConditionalEdges('approve', s => (s.approved.length === 2 ? END : 'ask_review'), ['ask_review', END])
    .compile({ checkpointer: new MemorySaver() });
  return makeRuns(g);
}

// "event: x\ndata: {...}\n\n" blocks -> [{ event, data }]
const parseEvents = text => text.trim().split('\n\n').filter(Boolean).map(block => {
  const [e, d] = block.split('\n');
  return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) };
});

async function withApp(planner, fn) {
  const server = createApp({ searchFoods: async () => [], planner }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('runs: steps, the built week, then a pause for review', async () => {
  const runs = tinyPlanner();
  const events = [];
  await runs.run('t1', { profile: {} }, (event, data) => events.push({ event, data }));
  assert.deepEqual(events.map(e => e.event), ['step', 'step', 'week', 'step', 'week', 'interrupt']);
  assert.deepEqual(events[0].data, { node: 'build', decision: 'week 1 built' });
  assert.deepEqual(events[1].data, { node: 'next_week', decision: 'week 2', why: 'thought about it' });
  // next_week finished week 1 (index 0), start_review the last week
  assert.deepEqual(events[2].data, { week: 0, plan: { id: 'w1' } });
  assert.deepEqual(events[4].data, { week: 1, plan: { id: 'w2' } });
  const { id, ...pause } = events[5].data;
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.deepEqual(pause, { threadId: 't1', kind: 'review', week: 0, plan: { id: 'w1' } });
  const now = await runs.status('t1');
  assert.deepEqual(now.waitingFor, { id, kind: 'review', week: 0 });
  assert.deepEqual([now.failed, now.done], [false, false]);
  assert.equal(now.running, false);
  assert.equal(await runs.status('nope'), null);
});

test('POST /api/plans streams the build; replies approve week by week until done', async () => {
  await withApp(tinyPlanner(), async base => {
    const res = await post(`${base}/api/plans`, intake);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const events = parseEvents(await res.text());
    assert.equal(events[0].event, 'start');
    const pause = events.at(-1);
    assert.equal(pause.event, 'interrupt');
    const id = pause.data.threadId;
    assert.match(id, /^[0-9a-f-]{36}$/);

    const status = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.equal(status.phase, 'review');
    assert.deepEqual(status.waitingFor, { id: pause.data.id, kind: 'review', week: 0 });
    const q1 = pause.data.id;

    // an empty or non-text reply is refused before anything runs; so is one without the question's id
    assert.equal((await post(`${base}/api/plans/${id}/reply`, { id: q1, text: '  ' })).status, 400);
    assert.equal((await post(`${base}/api/plans/${id}/reply`, { id: q1, text: { a: 1 } })).status, 400);
    assert.equal((await post(`${base}/api/plans/${id}/reply`, { text: 'looks good' })).status, 409);

    const one = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: q1, text: 'looks good' })).text());
    assert.deepEqual(one.map(e => e.event), ['start', 'step', 'step', 'approved', 'interrupt']);
    assert.deepEqual(one[1].data, { node: 'ask_review', decision: 'looks good' });
    assert.deepEqual(one[3].data, { week: 0 });
    assert.equal(one[4].data.week, 1);

    const stale = await post(`${base}/api/plans/${id}/reply`, { id: q1, text: 'great' });
    assert.equal(stale.status, 409);
    assert.match((await stale.json()).error, /isn't asking now/);
    const two = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: one[4].data.id, text: 'great' })).text());
    assert.deepEqual(two.map(e => e.event), ['start', 'step', 'step', 'approved', 'done']);
    assert.deepEqual(two.at(-1).data, { threadId: id, approved: [0, 1] });

    const finished = await post(`${base}/api/plans/${id}/reply`, { id: q1, text: 'more?' });
    assert.equal(finished.status, 409);
    assert.match((await finished.json()).error, /finished/);
  });
});

test('prep route: a week past the plan\'s length is 404', async () => {
  await withApp(tinyPlanner(), async base => {
    const res = await post(`${base}/api/plans`, intake);
    const id = parseEvents(await res.text())[0].data.threadId;
    // the tiny plan has 2 weeks
    assert.equal((await fetch(`${base}/api/plans/${id}/prep/3`)).status, 404);
    assert.match((await (await fetch(`${base}/api/plans/${id}/prep/3`)).json()).error, /weeks are 1/);
    assert.notEqual((await fetch(`${base}/api/plans/${id}/prep/2`)).status, 400);
  });
});

test('plan routes: a weeks answer outside 1 to 4 is a 400', async () => {
  await withApp(tinyPlanner(), async base => {
    for (const weeks of [0, 5]) assert.equal((await post(`${base}/api/plans`, { ...intake, weeks })).status, 400);
  });
});

test('plan routes: bad intake 400, unknown plan 404, a reply while it is still working 409', async () => {
  let open;
  const gate = new Promise(resolve => { open = resolve; });
  await withApp(tinyPlanner({ gate }), async base => {
    const bad = await post(`${base}/api/plans`, { about: { age: 'old' } });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).details);

    assert.equal((await fetch(`${base}/api/plans/no-such-plan`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/00000000-0000-0000-0000-000000000000/shopping`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/__proto__`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/00000000-0000-0000-0000-000000000000`)).status, 404);
    assert.equal((await post(`${base}/api/plans/no-such-plan/reply`, { text: 'hi' })).status, 404);

    const res = await post(`${base}/api/plans`, intake);
    const reader = res.body.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    const id = parseEvents(first)[0].data.threadId;
    const early = await post(`${base}/api/plans/${id}/reply`, { text: 'typed early' });
    assert.equal(early.status, 409);
    assert.match((await early.json()).error, /still working/);
    const during = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual([during.running, during.waitingFor], [true, null]);
    open();
    let rest = first;
    for (;;) { const { value, done } = await reader.read(); if (done) break; rest += new TextDecoder().decode(value); }
    const q = parseEvents(rest).at(-1).data.id;
    // now it's waiting; a reply that arrives while the reply before it is still running bounces two replies to the
    // same question: one goes in; the other bounces (still working, or no longer the question)
    const a = post(`${base}/api/plans/${id}/reply`, { id: q, text: 'ok' });
    const b = post(`${base}/api/plans/${id}/reply`, { id: q, text: 'ok again' });
    const replies = await Promise.all([a, b]);
    await Promise.all(replies.map(r => r.text()));
    const statuses = replies.map(r => r.status).sort();
    assert.deepEqual(statuses, [200, 409]);
    const now = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual(now.approved, [0]);
  });
});

test('a step that fails can be retried; the reply already given is kept', async () => {
  await withApp(tinyPlanner({ failApproveOnce: true }), async base => {
    const start = parseEvents(await (await post(`${base}/api/plans`, intake)).text());
    const { threadId: id, id: q } = start.at(-1).data;
    const broke = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: q, text: 'love it' })).text());
    assert.equal(broke.at(-1).event, 'error');
    assert.match(broke.at(-1).data.error, /LLM_BASE_URL/);

    const now = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual([now.failed, now.waitingFor, now.done], [true, null, false]);
    const reply = await post(`${base}/api/plans/${id}/reply`, { id: q, text: 'again' });
    assert.equal(reply.status, 409);
    assert.match((await reply.json()).error, /Try again/);

    const again = parseEvents(await (await post(`${base}/api/plans/${id}/retry`, {})).text());
    assert.deepEqual(again.map(e => e.event), ['start', 'step', 'approved', 'interrupt']);
    const after = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.deepEqual(after.approved, [0]);
    assert.equal(after.failed, false);
    assert.equal((await post(`${base}/api/plans/${id}/retry`, {})).status, 409);
  });
});

test('prep sheets and the shopping list over the API: a week\'s sheet mid-review, the list at the end', async () => {
  const { setDeps } = require('../lib/graph/deps');
  const { graph } = require('../lib/graph');
  const { fakeModel, call, says } = require('./helpers/fake-model');
  const { fakeDeps, fakePrepJobs } = require('./helpers/graph-fixtures');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  // week 2's prep is held until the test lets it go, to see "still planning"
  const prepJobs = fakePrepJobs(async input => {
    if (input.week === 1) await held;
    return { sheet: { week: input.week, sessions: [{ day: 0, label: 'Sunday' }], cookFresh: [] }, trace: [], error: null };
  });
  const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
  setDeps(fakeDeps({
    prepJobs,
    thinkingModel: fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: ['thai', 'greek', 'mexican', 'italian'], anchors: ['zz spinach'] }))] }),
    model: fakeModel({ search_recipes: [says(plate('breakfast'), plate('lunch'), plate('dinner'))], approve_week: [says(call('approve_week', {}))] })
  }));
  await withApp(makeRuns(graph), async base => {
    const lastOf = async res => parseEvents(await res.text()).at(-1).data;
    let q = await lastOf(await post(`${base}/api/plans`, intake));
    const id = q.threadId;
    assert.equal((await fetch(`${base}/api/plans/${id}/prep/1`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/${id}/shopping`)).status, 409);

    q = await lastOf(await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' }));
    q = await lastOf(await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' }));
    // asking about week 3 now: week 1's sheet is ready, week 2's is still being planned
    await new Promise(resolve => setImmediate(resolve));
    const one = await fetch(`${base}/api/plans/${id}/prep/1`);
    assert.equal(one.status, 200);
    assert.equal((await one.json()).week, 0);
    const two = await fetch(`${base}/api/plans/${id}/prep/2`);
    assert.equal(two.status, 202);
    assert.deepEqual((await (await fetch(`${base}/api/plans/${id}`)).json()).prep, { 0: 'ready', 1: 'running' });
    assert.equal((await fetch(`${base}/api/plans/${id}/prep/5`)).status, 404);

    release();
    q = await lastOf(await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' }));
    const end = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' })).text());
    assert.equal(end.at(-1).event, 'done');
    for (const w of [1, 2, 3, 4]) assert.equal((await fetch(`${base}/api/plans/${id}/prep/${w}`)).status, 200);
    const list = await (await fetch(`${base}/api/plans/${id}/shopping`)).json();
    assert.equal(list.weeks.length, 4);
    const page = await (await fetch(`${base}/plans/${id}/print`)).text();
    assert.equal((page.match(/<article class="page fridge" id="week\d" data-week="\d">/g) || []).length, 4);
    assert.equal((page.match(/<footer class="prep"><b class="tw">This week<\/b><div><p class="prepline"><b>Sun:<\/b>/g) || []).length, 4);
    assert.doesNotMatch(page, /comes once every week is approved/);
    assert.ok(list.weeks[0].fresh.length + list.monthly.length > 0);
  });
});

test('swaps over the API: queued for a later week, put in at once for the week being asked about; recipes for the card', async () => {
  const { setDeps } = require('../lib/graph/deps');
  const { graph } = require('../lib/graph');
  const { fakeModel, call, says } = require('./helpers/fake-model');
  const { fakeDeps } = require('./helpers/graph-fixtures');
  const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
  setDeps(fakeDeps({
    thinkingModel: fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: ['thai', 'greek', 'mexican', 'italian'], anchors: [] }))] }),
    model: fakeModel({ search_recipes: [says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), plate('dinner'))], approve_week: [says(call('approve_week', {}))] })
  }));
  const recipes = { 'rnlg-1': { _id: 'rnlg-1', title: 'Noodles', ingredients: ['200 g noodles'], directions: ['Boil.'] } };
  const server = createApp({ searchFoods: async () => [], planner: makeRuns(graph), getRecipes: async ids => Object.fromEntries(ids.filter(i => recipes[i]).map(i => [i, recipes[i]])) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const del = url => fetch(url, { method: 'DELETE' });
  try {
    const lastOf = async res => parseEvents(await res.text()).at(-1).data;
    let q = await lastOf(await post(`${base}/api/plans`, intake));
    const id = q.threadId;
    const plan = await (await fetch(`${base}/api/plans/${id}`)).json();
    const lunch = w => plan.weeks[w].slots.find(s => s.kind === 'lunch' && s.part === 0).fill;

    // week 2 isn't being asked about: the swap is queued, and the plan shows it
    const later = lunch(1).alsoGood[0].recipeId;
    let res = await post(`${base}/api/plans/${id}/swaps`, { slotId: 'w2-lunch-1', recipeId: later });
    assert.equal(res.status, 202);
    assert.equal((await res.json()).fill.recipeId, later);
    assert.deepEqual(Object.keys((await (await fetch(`${base}/api/plans/${id}`)).json()).swaps), ['w2-lunch-1']);
    assert.equal((await del(`${base}/api/plans/${id}/swaps/w2-lunch-1`)).status, 200);
    assert.equal((await del(`${base}/api/plans/${id}/swaps/w2-lunch-1`)).status, 404);
    assert.equal((await post(`${base}/api/plans/${id}/swaps`, { slotId: 'w2-lunch-1', recipeId: 'not-on-the-list' })).status, 400);
    assert.equal((await post(`${base}/api/plans/${id}/swaps`, { slotId: 'w9-lunch-1', recipeId: later })).status, 400);
    assert.equal((await post(`${base}/api/plans/${id}/swaps`, {})).status, 400);

    // week 1 is being asked about: the swap goes in now and the week is asked about again
    const now = lunch(0).alsoGood[0].recipeId;
    res = await post(`${base}/api/plans/${id}/swaps`, { slotId: 'w1-lunch-1', recipeId: now });
    assert.match(res.headers.get('content-type'), /event-stream/);
    q = await lastOf(res);
    assert.equal(q.kind, 'review');
    assert.equal(q.week, 0);
    assert.equal(q.plan.slots.find(s => s.kind === 'lunch' && s.part === 0).fill.recipeId, now);

    await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' }).then(r => r.text());
    res = await post(`${base}/api/plans/${id}/swaps`, { slotId: 'w1-lunch-1', recipeId: lunch(0).recipeId });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /approved/);

    assert.deepEqual(await (await fetch(`${base}/api/recipes/rnlg-1`)).json(), recipes['rnlg-1']);
    assert.equal((await fetch(`${base}/api/recipes/rnlg-2`)).status, 404);
    assert.equal((await fetch(`${base}/api/recipes/${encodeURIComponent('a b/c')}`)).status, 404);
  } finally {
    server.close();
  }
});

test('a plan saved by an older version (weeks with blocks): 410 with its profile on every saved-plan route', async () => {
  const fs = require('fs');
  const path = require('path');
  const { randomUUID } = require('crypto');
  const { savePlanFile, PLANS_DIR, isOldPlan } = require('../lib/plan/saved-plans');
  const id = randomUUID();
  const profile = { about: { age: 40 }, meals: ['lunch', 'dinner'] };
  savePlanFile(id, { profile, plan: { weeks: [{ id: 'w1', blocks: [{ id: 'w1b1', slots: [] }] }] }, prep: { 0: { sessions: [] } }, shoppingList: { monthly: [] } });
  try {
    assert.equal(isOldPlan({ plan: { weeks: [{ slots: [] }] } }), false);
    await withApp(tinyPlanner(), async base => {
      for (const url of [`/api/plans/${id}`, `/plans/${id}/print`, `/api/plans/${id}/prep/1`, `/api/plans/${id}/shopping`]) {
        const res = await fetch(`${base}${url}`);
        assert.equal(res.status, 410, url);
        const body = await res.json();
        assert.match(body.error, /older version of the app\. Start a new plan with the same preferences\./, url);
        assert.deepEqual(body.profile, profile, url);
      }
      // an unknown plan is still a 404
      assert.equal((await fetch(`${base}/api/plans/${randomUUID()}`)).status, 404);
    });
  } finally {
    fs.rmSync(path.join(PLANS_DIR, `${id}.json`), { force: true });
  }
});

// after a restart the graph has forgotten the plan; the file saved on approval is all that's left
function appWithSaved(files) {
  return createApp({ searchFoods: async () => [], planner: tinyPlanner(), loadPlanFile: id => files[id] ?? null }).listen(0);
}

test('a saved finished plan answers GET after a restart', async () => {
  const id = '33333333-3333-4333-8333-333333333333';
  const profile = { dislikedRecipes: ['r9'], myFoods: [{ id: 'f1', name: 'Jerky', use: { as: 'swap', kinds: ['snack'] } }] };
  const saved = { profile, targets: { kcal: 2000 }, plan: { weeks: [{ id: 'w1' }, { id: 'w2' }] }, approved: [0, 1], prep: { 0: { sessions: [] } } };
  const server = appWithSaved({ [id]: saved });
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/plans/${id}`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.saved, true);
    assert.equal(body.done, true);
    assert.equal(body.running, false);
    assert.equal(body.waitingFor, null);
    assert.deepEqual(body.weeks, saved.plan.weeks);
    assert.deepEqual(body.prep, { 0: 'ready' });
    assert.deepEqual(body.swapFoods.map(f => f.id), ['f1']);
    assert.deepEqual(body.dislikes, { recipes: ['r9'], foods: [] });
  } finally { server.close(); }
});

test('an old-format file still 410s', async () => {
  const id = '44444444-4444-4444-8444-444444444444';
  const server = appWithSaved({ [id]: { profile: { a: 1 }, plan: { weeks: [{ blocks: [] }] } } });
  try {
    assert.equal((await fetch(`http://localhost:${server.address().port}/api/plans/${id}`)).status, 410);
  } finally { server.close(); }
});

test('unknown id still 404s', async () => {
  const server = appWithSaved({});
  try {
    assert.equal((await fetch(`http://localhost:${server.address().port}/api/plans/55555555-5555-4555-8555-555555555555`)).status, 404);
  } finally { server.close(); }
});

test('an unfinished saved plan answers GET: 200, saved, not done', async () => {
  const id = '66666666-6666-4666-8666-666666666666';
  const server = appWithSaved({ [id]: { profile: {}, plan: { weeks: [{ id: 'w1' }, { id: 'w2' }] }, approved: [0] } });
  try {
    const body = await (await fetch(`http://localhost:${server.address().port}/api/plans/${id}`)).json();
    assert.deepEqual([body.saved, body.done, body.approved], [true, false, [0]]);
  } finally { server.close(); }
});
