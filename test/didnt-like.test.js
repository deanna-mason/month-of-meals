// "Didn't like it": dish keys, the rules that keep a disliked dish out, and the button's paths (build, review,
// finished).
const test = require('node:test');
const assert = require('node:assert/strict');
const { Command } = require('@langchain/langgraph');
const { setDeps } = require('../lib/graph/deps');
const { graph } = require('../lib/graph');
const { makeRuns } = require('../lib/graph/runs');
const { createApp } = require('../lib/app');
const { buildPlateNode } = require('../lib/graph/nodes/build-plate');
const { closeGap } = require('../lib/plan/plate');
const { retrieveForSlots } = require('../lib/plan/retrieve');
const { dishKey, dislikeOf, withDislikes, makeDislikes } = require('../lib/plan/dislikes');
const { normalizeProfile } = require('../lib/plan/profile');
const { fakeModel, call, says } = require('./helpers/fake-model');
const { intake, FOODS, fakeDeps, fakeRetrieve, startState } = require('./helpers/graph-fixtures');

const THEMES = ['thai', 'greek', 'mexican', 'italian'];
const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
const block = says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), plate('dinner'));
const drafts = () => fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: THEMES, anchors: [] }))] });
const planModel = () => fakeModel({ search_recipes: [block], approve_week: [says(call('approve_week', {}))] });
const slotOf = (weeks, id) => weeks.flatMap(w => w.slots).find(s => s.id === id);
const lastNodes = (trace, k) => trace.slice(-k).map(r => r.node);
let n = 0;
const thread = () => `dislike-${++n}`;

test('dishKey: a recipe, a plate (its foods, in any order), a typed food; a meal out has none', () => {
  assert.equal(dishKey({ type: 'recipe', recipeId: 'r9' }), 'recipe:r9');
  assert.equal(dishKey({ type: 'plate', items: [{ fdcId: 171477 }, { fdcId: 168462 }] }), 'plate:168462+171477');
  assert.equal(dishKey({ type: 'plate', items: [{ fdcId: 168462 }, { fdcId: 171477 }] }), 'plate:168462+171477');
  assert.equal(dishKey({ type: 'food', foodId: 'f-oikos' }), 'food:f-oikos');
  assert.equal(dishKey({ type: 'out', label: 'Dinner out' }), null);
  assert.equal(dislikeOf({ type: 'out' }), null);
  assert.deepEqual(dislikeOf({ type: 'recipe', recipeId: 'r9', title: 'Pad thai' }, 'now'), { recipeId: 'r9', title: 'Pad thai', at: 'now' });
  assert.deepEqual(dislikeOf({ type: 'plate', items: [{ fdcId: 171477, name: 'Chicken breast, roasted' }] }, 'now'), { key: 'plate:171477', name: 'Chicken breast', at: 'now' });
});

test('profile: disliked dishes are kept (and default to none); withDislikes adds each dish once', () => {
  const p = normalizeProfile({ ...intake, dislikedRecipes: [{ recipeId: 'r1', title: 'One', at: 'x' }], dislikedFoods: [{ key: 'food:f', name: 'F', at: 'x' }] });
  assert.deepEqual(p.dislikedRecipes, [{ recipeId: 'r1', title: 'One', at: 'x' }]);
  assert.deepEqual(p.dislikedFoods, [{ key: 'food:f', name: 'F', at: 'x' }]);
  assert.deepEqual(normalizeProfile(intake).dislikedRecipes, []);
  const more = withDislikes(p, [{ recipeId: 'r1', title: 'One', at: 'y' }, { recipeId: 'r2', title: 'Two', at: 'y' }, { key: 'food:f', name: 'F', at: 'y' }]);
  assert.deepEqual(more.dislikedRecipes.map(r => r.recipeId), ['r1', 'r2']);
  assert.equal(more.dislikedFoods.length, 1);
});

test('retrieve: a disliked recipe is dropped like one already used', async () => {
  const state = startState();
  const requests = [{ slotId: 'w1-lunch-1', query: 'noodles', cuisine: null }];
  const all = await retrieveForSlots(requests, { plan: state.plan, weekIndex: 0, profile: state.profile, targets: state.targets, deps: fakeRetrieve() });
  assert.equal(all['w1-lunch-1'][0].recipeId, 'r1');
  const profile = withDislikes(state.profile, [{ recipeId: 'r1', title: 'Recipe 1', at: 'x' }]);
  const out = await retrieveForSlots(requests, { plan: state.plan, weekIndex: 0, profile, targets: state.targets, deps: fakeRetrieve() });
  assert.ok(!out['w1-lunch-1'].some(c => c.recipeId === 'r1'));
});

test('retrieve node: reads this plan\'s dislikes from the side store at once', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const { retrieveNode } = require('../lib/graph/nodes/retrieve');
  deps.dislikes.add('t-r', { recipeId: 'r1', title: 'Recipe 1', at: 'x' });
  const state = startState({ requests: [{ slotId: 'w1-lunch-1', query: 'noodles', cuisine: null }] });
  const out = await retrieveNode(state, { configurable: { thread_id: 't-r' } });
  assert.ok(!out.candidates['w1-lunch-1'].some(c => c.recipeId === 'r1'));
});

test('build_plate: a plate that is a disliked dish is refused; the slot stays as it was', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  deps.dislikes.add('t-p', { key: 'plate:168462+171477', name: 'Chicken + Spinach', at: 'x' });
  const state = startState({ plates: [{ slotId: 'w1-dinner-1', foods: [{ name: 'zz chicken', grams: 150 }, { name: 'zz spinach', grams: 80 }] }] });
  const out = await buildPlateNode(state, { configurable: { thread_id: 't-p' } });
  assert.equal(slotOf(out.plan.weeks, 'w1-dinner-1').fill, null);
  assert.match(out.trace[0].decision, /didn't like/);
  const other = await buildPlateNode(state, { configurable: { thread_id: 't-other' } });
  assert.equal(slotOf(other.plan.weeks, 'w1-dinner-1').fill.type, 'plate');
});

test('closeGap: a disliked snack set or typed snack food is skipped', () => {
  const profile = normalizeProfile({ ...intake, myFoods: [{ name: 'Oikos', serving: '1 cup', kcal: 150, protein: 15, use: { as: 'snack' } }] });
  const gap = { kcal: 150, protein: 15 };
  const first = closeGap(gap, FOODS, { profile });
  assert.equal(dishKey(first), 'food:f-oikos');
  const noOikos = withDislikes(profile, [dislikeOf(first)]);
  const second = closeGap(gap, FOODS, { profile: noOikos });
  assert.equal(second.type, 'plate');
  const third = closeGap(gap, FOODS, { profile: withDislikes(noOikos, [dislikeOf(second)]) });
  assert.equal(third.type, 'plate');
  assert.notEqual(dishKey(third), dishKey(second));
});

test('graph: in the review, { change: [...] } repicks without the model and asks about the week again', async () => {
  const model = planModel();
  setDeps(fakeDeps({ thinkingModel: drafts(), model }));
  const config = { configurable: { thread_id: thread() } };
  const built = await graph.invoke({ profile: intake }, config);
  assert.equal(slotOf(built.plan.weeks, 'w1-dinner-1').fill.type, 'plate');
  const calls = model.seen.length;
  const out = await graph.invoke(new Command({ resume: { change: [{ slot: 'w1-dinner-1', ask: 'something different from Chicken + Spinach' }] } }), config);
  assert.equal(model.seen.length, calls, 'no model call');
  assert.deepEqual(lastNodes(out.trace, 7), ['ask_review', 'read_review', 'retrieve', 'pick_recipes', 'build_plate', 'close_gaps', 'check_week']);
  assert.equal(slotOf(out.plan.weeks, 'w1-dinner-1').fill.type, 'recipe');
  assert.match(out.trace.find(r => r.node === 'read_review' && /didn't like it/.test(r.decision)).decision, /w1-dinner-1/);
  assert.deepEqual([out.__interrupt__[0].value.week, out.approved], [0, []]);
  assert.deepEqual(out.reviews.at(-1).changes, [{ slot: 'w1-dinner-1', ask: 'something different from Chicken + Spinach' }]);
});

test('graph: in the review, { snack: true } redoes the week\'s snacks without the disliked one', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: planModel() });
  setDeps(deps);
  const id = thread();
  const config = { configurable: { thread_id: id } };
  const built = await graph.invoke({ profile: intake }, config);
  const was = slotOf(built.plan.weeks, 'w1-snack-1').fill;
  deps.dislikes.add(id, dislikeOf(was));
  const out = await graph.invoke(new Command({ resume: { snack: true } }), config);
  assert.deepEqual(lastNodes(out.trace, 4), ['ask_review', 'read_review', 'close_gaps', 'check_week']);
  assert.notEqual(dishKey(slotOf(out.plan.weeks, 'w1-snack-1').fill), dishKey(was));
  assert.equal(out.__interrupt__[0].value.week, 0);
});

test('run: queued swaps, then changes, then snacks for the week go in before its question is sent', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: planModel() });
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: intake }, () => {});
  const weeks = (await runs.status(id)).weeks;
  const lunch = slotOf(weeks, 'w1-lunch-1').fill;
  const snack = slotOf(weeks, 'w1-snack-1').fill;
  deps.swaps.add(id, 'w1-lunch-1', { recipeId: lunch.alsoGood[0].recipeId }, null);
  deps.changes.add(id, 'w1-dinner-1', { ask: 'something different' });
  deps.dislikes.add(id, dislikeOf(snack));
  deps.changes.add(id, 'w1-snack-1', { snack: true });
  const events = [];
  await runs.run(id, new Command({ resume: { swap: true } }), (event, data) => events.push({ event, data }));
  assert.equal(events.filter(e => e.event === 'interrupt').length, 1);
  const reads = events.filter(e => e.event === 'step' && e.data.node === 'read_review').map(e => e.data.decision);
  assert.equal(reads.length, 3);
  assert.match(reads[0], /swap/);
  assert.match(reads[1], /didn't like it/);
  assert.match(reads[2], /snack/);
  const now = await runs.status(id);
  assert.equal(slotOf(now.weeks, 'w1-dinner-1').fill.type, 'recipe');
  assert.notEqual(dishKey(slotOf(now.weeks, 'w1-snack-1').fill), dishKey(snack));
  assert.deepEqual(now.changes, {});
  assert.ok(now.dislikes.foods.some(f => f.key === dishKey(snack)));
});

// ---------- the route ----------

const parseEvents = text => text.trim().split('\n\n').filter(Boolean).map(b => {
  const [e, d] = b.split('\n');
  return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) };
});
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function withPlan(fn, extra = {}) {
  const deps = fakeDeps({ thinkingModel: drafts(), model: planModel(), ...extra });
  setDeps(deps);
  const server = createApp({ searchFoods: async () => [], planner: makeRuns(graph) }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const lastOf = async res => parseEvents(await res.text()).at(-1).data;
  try {
    const q = await lastOf(await post(`${base}/api/plans`, intake));
    await fn({ base, id: q.threadId, q, deps, lastOf, get: async () => (await fetch(`${base}/api/plans/${q.threadId}`)).json(), dislike: slotId => post(`${base}/api/plans/${q.threadId}/dislike`, { slotId }) });
  } finally {
    server.close();
  }
}

test('POST dislike: a later week\'s meal with "Also good" queues the swap; the dish is listed', async () => {
  await withPlan(async ({ get, dislike }) => {
    const before = await get();
    const lunch = slotOf(before.weeks, 'w2-lunch-1').fill;
    const res = await dislike('w2-lunch-1');
    assert.equal(res.status, 202);
    const out = await res.json();
    assert.equal(out.fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.match(out.message, /week 2 is reviewed/);
    const now = await get();
    assert.deepEqual(Object.keys(now.swaps), ['w2-lunch-1']);
    assert.deepEqual(now.dislikes.recipes.map(r => r.recipeId), [lunch.recipeId]);
  });
});

test('POST dislike: with no "Also good", a change waits for that week\'s review and goes in then', async () => {
  await withPlan(async ({ base, id, q, get, dislike, lastOf }) => {
    const res = await dislike('w2-dinner-1');
    assert.equal(res.status, 202);
    assert.match((await res.json()).message, /week 2 is reviewed/);
    assert.deepEqual((await get()).changes, { 'w2-dinner-1': { ask: 'something different from Chicken breast + Spinach', key: 'plate:168462+171477' } });
    const next = await lastOf(await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' }));
    assert.equal(next.week, 1);
    assert.equal(slotOf([next.plan], 'w2-dinner-1').fill.type, 'recipe');
    assert.deepEqual((await get()).changes, {});
  });
});

test('POST dislike: the week being asked about changes at once; a fixed or empty meal is refused', async () => {
  await withPlan(async ({ dislike, get }) => {
    const res = await dislike('w1-dinner-1');
    assert.match(res.headers.get('content-type'), /event-stream/);
    const events = parseEvents(await res.text());
    const q = events.at(-1).data;
    assert.equal(q.kind, 'review');
    assert.equal(q.week, 0);
    assert.equal(slotOf([q.plan], 'w1-dinner-1').fill.type, 'recipe');
    assert.equal((await get()).dislikes.foods[0].key, 'plate:168462+171477');
    assert.equal((await dislike('w9-dinner-1')).status, 400);
  });
});

test('POST dislike: an approved week of an unfinished plan keeps the meal; the dislike is noted', async () => {
  await withPlan(async ({ base, id, q, get, dislike }) => {
    await (await post(`${base}/api/plans/${id}/reply`, { id: q.id, text: 'ok' })).text();
    const was = slotOf((await get()).weeks, 'w1-lunch-1').fill;
    const res = await dislike('w1-lunch-1');
    assert.equal(res.status, 202);
    assert.deepEqual(await res.json(), { noted: true, message: 'Noted: it won\'t be planned again. Week 1 is approved, so this meal stays.' });
    const now = await get();
    assert.equal(slotOf(now.weeks, 'w1-lunch-1').fill.recipeId, was.recipeId);
    assert.deepEqual(now.swaps, {});
    assert.deepEqual(now.dislikes.recipes.map(r => r.recipeId), [was.recipeId]);
  });
});

test('POST dislike on a finished plan: the slot changes, its week\'s prep restarts, shopping is rebuilt and saved', async () => {
  await withPlan(async ({ base, id, q, get, dislike, deps }) => {
    let ask = q;
    for (let w = 0; w < 4; w++) {
      const events = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: ask.id, text: 'ok' })).text());
      ask = events.at(-1).data;
    }
    assert.equal((await get()).done, true);
    const before = await get();
    const lunch = slotOf(before.weeks, 'w2-lunch-1').fill;
    const preps = deps.prepJobs.inputs.length;
    const saves = deps.saved.length;

    // a meal with "Also good": its first pick goes in
    let res = await dislike('w2-lunch-1');
    assert.equal(res.status, 200);
    let out = await res.json();
    assert.equal(out.fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.match(out.message, /Swapped in/);
    const now = await get();
    assert.equal(now.done, true);
    assert.equal(slotOf(now.weeks, 'w2-lunch-1').fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.deepEqual(now.dislikes.recipes.map(r => r.recipeId), [lunch.recipeId]);
    // week 2's prep runs again from the new meals; the others aren't touched
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(deps.prepJobs.inputs.slice(preps).map(i => i.week), [1]);
    assert.ok(deps.prepJobs.inputs.at(-1).components.some(c => c.id === 'w2-lunch-1'));
    assert.equal((await fetch(`${base}/api/plans/${id}/prep/2`)).status, 200);
    // saved with the new plan, the dislike in the profile, and a shopping list from the new meals
    // the save the change made (the new prep sheet is saved again when it's ready)
    const file = deps.saved[saves];
    assert.equal(file.id, id);
    assert.equal(slotOf(file.plan.plan.weeks, 'w2-lunch-1').fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.deepEqual(file.plan.profile.dislikedRecipes.map(r => r.recipeId), [lunch.recipeId]);
    assert.ok(file.plan.shoppingList.weeks.length === 4);
    assert.equal(file.plan.prep[1].stale, true);
    const state = (await graph.getState({ configurable: { thread_id: id } })).values;
    assert.deepEqual(state.shoppingList, file.plan.shoppingList);
    assert.deepEqual(state.profile.dislikedRecipes, file.plan.profile.dislikedRecipes);

    // a plate (no "Also good"): searched and picked again
    res = await dislike('w3-dinner-1');
    assert.equal(res.status, 200);
    out = await res.json();
    assert.equal(out.fill.type, 'recipe');
    assert.equal(slotOf((await get()).weeks, 'w3-dinner-1').fill.type, 'recipe');

    // a snack: the snacks on its days are made again without it
    const snack = slotOf((await get()).weeks, 'w1-snack-1').fill;
    res = await dislike('w1-snack-1');
    assert.equal(res.status, 200);
    assert.notEqual(dishKey(slotOf((await get()).weeks, 'w1-snack-1').fill), dishKey(snack));
  });
});

test('makeDislikes: kept per plan; take empties it', () => {
  const s = makeDislikes();
  s.add('a', { recipeId: 'r1' });
  s.add('b', { recipeId: 'r2' });
  assert.deepEqual(s.all('a'), [{ recipeId: 'r1' }]);
  assert.deepEqual(s.take('a'), [{ recipeId: 'r1' }]);
  assert.deepEqual(s.all('a'), []);
  assert.deepEqual(s.all('b'), [{ recipeId: 'r2' }]);
});


test('checkSwap: a recipe the person didn\'t like is refused', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: planModel() });
  setDeps(deps);
  const runs = makeRuns(graph);
  const id = thread();
  await runs.run(id, { profile: intake }, () => {});
  const alt = slotOf((await runs.status(id)).weeks, 'w2-lunch-1').fill.alsoGood[0];
  deps.dislikes.add(id, { recipeId: alt.recipeId, title: alt.title, at: 'x' });
  assert.equal((await runs.checkSwap(id, 'w2-lunch-1', { recipeId: alt.recipeId })).error, 'You marked that one as didn\'t like.');
});

test('graph: a queued change whose meal changed since it was marked is dropped, and the week says so', async () => {
  const model = planModel();
  setDeps(fakeDeps({ thinkingModel: drafts(), model }));
  const config = { configurable: { thread_id: thread() } };
  const built = await graph.invoke({ profile: intake }, config);
  const was = slotOf(built.plan.weeks, 'w1-dinner-1').fill;
  // the route keeps the dish that was in the slot (test above); this one was something else
  const out = await graph.invoke(new Command({ resume: { change: [{ slot: 'w1-dinner-1', ask: 'something different', key: 'recipe:long-gone' }] } }), config);
  assert.deepEqual(lastNodes(out.trace, 3), ['ask_review', 'read_review', 'check_week']);
  assert.deepEqual(slotOf(out.plan.weeks, 'w1-dinner-1').fill, was);
  const warning = 'The change for Mon+Tue dinner didn\'t go in: that meal changed since you marked it';
  assert.ok(out.__interrupt__[0].value.warnings.includes(warning), out.plan.weeks[0].warnings.join(' | '));
  assert.deepEqual(out.notes, []);
  const ok = await graph.invoke(new Command({ resume: { change: [{ slot: 'w1-dinner-1', ask: 'something different', key: dishKey(was) }] } }), config);
  assert.equal(slotOf(ok.plan.weeks, 'w1-dinner-1').fill.type, 'recipe');
  assert.ok(!ok.plan.weeks[0].warnings.includes(warning));
});

test('graph: a { change } repick that finds nothing keeps the meal and says so on the week', async () => {
  const noDinners = fakeRetrieve({ empty: p => JSON.stringify(p[0].$vectorSearch.filter).includes('dinner-main') });
  setDeps(fakeDeps({ thinkingModel: drafts(), model: planModel(), retrieve: noDinners }));
  const config = { configurable: { thread_id: thread() } };
  const built = await graph.invoke({ profile: intake }, config);
  const was = slotOf(built.plan.weeks, 'w1-dinner-1').fill;
  const out = await graph.invoke(new Command({ resume: { change: [{ slot: 'w1-dinner-1', ask: 'something different' }] } }), config);
  assert.deepEqual(slotOf(out.plan.weeks, 'w1-dinner-1').fill, was);
  assert.ok(out.plan.weeks[0].warnings.includes('Nothing else fit for Mon+Tue dinner; it stays as it was'), out.plan.weeks[0].warnings.join(' | '));
  assert.ok(out.__interrupt__[0].value.warnings.includes('Nothing else fit for Mon+Tue dinner; it stays as it was'));
});

async function finishPlan({ base, id, q }) {
  let ask = q;
  for (let w = 0; w < 4; w++) ask = parseEvents(await (await post(`${base}/api/plans/${id}/reply`, { id: ask.id, text: 'ok' })).text()).at(-1).data;
}
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

test('finished plan: the week\'s new prep sheet is written into the state and the saved plan when it\'s ready', async () => {
  await withPlan(async ctx => {
    await finishPlan(ctx);
    assert.equal((await ctx.dislike('w2-lunch-1')).status, 200);
    await settle();
    const state = (await graph.getState({ configurable: { thread_id: ctx.id } })).values;
    assert.equal(state.prep[1].week, 1);
    assert.equal(ctx.deps.saved.at(-1).plan.prep[1].week, 1);
    assert.equal(slotOf(ctx.deps.saved.at(-1).plan.plan.weeks, 'w2-lunch-1').fill.recipeId, slotOf(state.plan.weeks, 'w2-lunch-1').fill.recipeId);
  });
});

test('finished plan: a prep run that fails is tried once more, then the week gets an empty sheet with the error', async () => {
  const { fakePrepJobs } = require('./helpers/graph-fixtures');
  let failing = false;
  const prepJobs = fakePrepJobs(async input => {
    if (failing) throw new Error('model down');
    return { sheet: { week: input.week, sessions: [], cookFresh: [] }, trace: [], error: null };
  });
  await withPlan(async ctx => {
    await finishPlan(ctx);
    failing = true;
    const before = prepJobs.inputs.length;
    assert.equal((await ctx.dislike('w2-lunch-1')).status, 200);
    await settle();
    assert.equal(prepJobs.inputs.length - before, 2);
    const state = (await graph.getState({ configurable: { thread_id: ctx.id } })).values;
    assert.deepEqual(state.prep[1], { week: 1, sessions: [], cookFresh: [], error: 'model down' });
    assert.deepEqual(ctx.deps.saved.at(-1).plan.prep[1], state.prep[1]);
  }, { prepJobs });
});

test('prep route: a failed sheet on a finished plan doesn\'t say it runs again at the end of the review', async () => {
  const planner = { status: async () => ({ done: true, weeks: [{}, {}] }), prepSheet: async () => ({ status: 'failed', error: 'model down' }) };
  const server = createApp({ searchFoods: async () => [], planner }).listen(0);
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/plans/11111111-1111-1111-1111-111111111111/prep/2`);
    assert.equal(res.status, 503);
    const { error } = await res.json();
    assert.match(error, /Try changing the meal again, or cook it fresh\./);
    assert.doesNotMatch(error, /end of the review/);
  } finally {
    server.close();
  }
});


const configOf = id => ({ configurable: { thread_id: id } });

test('finished plan: a kept week changes with the settings it was approved with, and its changed days lose their sodium OKs', async () => {
  await withPlan(async ctx => {
    await finishPlan(ctx);
    const config = configOf(ctx.id);
    const v = (await graph.getState(config)).values;
    const plan = structuredClone(v.plan);
    // week 2 was kept through an edit: approved with a much smaller day
    plan.weeks[1].targets = { ...v.targets, kcal: 1000 };
    const lunch = slotOf(plan.weeks, 'w2-lunch-1');
    const other = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].find(d => !lunch.days.includes(d));
    await graph.updateState(config, { plan, allowOverSodium: { 1: [lunch.days[0], other], 2: ['Mon'] } }, 'shopping');
    assert.equal((await ctx.dislike('w2-lunch-1')).status, 200);
    const now = (await graph.getState(config)).values;
    // the snack on those days is sized to the week's own 1,000 kcal (so it's the smallest one), and the check uses
    // it
    const snack = now.plan.weeks[1].slots.find(s => s.kind === 'snack' && s.days.includes(lunch.days[0]));
    assert.ok(snack.fill.macros.kcal <= 110, `snack ${snack.fill.macros.kcal} kcal`);
    assert.ok(now.plan.weeks[1].warnings.some(w => /kcal over/.test(w)), JSON.stringify(now.plan.weeks[1].warnings));
    // the OK for the changed day goes (its meals are new); other days and weeks keep theirs
    assert.deepEqual(now.allowOverSodium, { 1: [other], 2: ['Mon'] });
    assert.deepEqual(ctx.deps.saved.at(-1).plan.allowOverSodium, { 1: [other], 2: ['Mon'] });
  });
});

test('finished plan: the old prep sheet stays (marked stale) until the new one is ready; the route says it\'s being planned again', async () => {
  const { fakePrepJobs } = require('./helpers/graph-fixtures');
  let hold = null;
  const prepJobs = fakePrepJobs(async input => {
    if (hold) await hold.promise;
    return { sheet: { week: input.week, sessions: [], cookFresh: [], fresh: true }, trace: [], error: null };
  });
  await withPlan(async ctx => {
    await finishPlan(ctx);
    const old = (await graph.getState(configOf(ctx.id))).values.prep[1];
    let release;
    hold = { promise: new Promise(r => { release = r; }) };
    assert.equal((await ctx.dislike('w2-lunch-1')).status, 200);
    // saved (a restart now still has a sheet), marked stale
    const file = ctx.deps.saved.at(-1).plan;
    assert.deepEqual(file.prep[1], { ...old, stale: true });
    let res = await fetch(`${ctx.base}/api/plans/${ctx.id}/prep/2`);
    assert.equal(res.status, 200);
    const shown = await res.json();
    assert.equal(shown.stale, true);
    assert.equal(shown.note, 'Being planned again after your change');
    const html = await (await fetch(`${ctx.base}/plans/${ctx.id}/print`)).text();
    assert.match(html, /Being planned again after your change/);
    release();
    await settle();
    res = await fetch(`${ctx.base}/api/plans/${ctx.id}/prep/2`);
    const fresh = await res.json();
    assert.equal(fresh.fresh, true);
    assert.equal(fresh.stale, undefined);
    assert.equal(ctx.deps.saved.at(-1).plan.prep[1].stale, undefined);
  }, { prepJobs });
});

test('prep sheet after a restart: a stale saved sheet is shown, said to be from before the change, not "isn\'t approved yet"', async () => {
  setDeps(fakeDeps());
  const runs = makeRuns(graph);
  const out = await runs.prepSheet('never-ran-here', 1, () => ({ prep: { 1: { week: 1, sessions: [], cookFresh: [], stale: true } } }));
  assert.equal(out.status, 'ready');
  assert.equal(out.sheet.note, 'This prep sheet is from before your last change');
});

test('POST swaps on a finished plan: changed at once like a dislike, with no dislike recorded', async () => {
  await withPlan(async ctx => {
    await finishPlan(ctx);
    const before = await ctx.get();
    const lunch = slotOf(before.weeks, 'w2-lunch-1').fill;
    const preps = ctx.deps.prepJobs.inputs.length;
    let res = await post(`${ctx.base}/api/plans/${ctx.id}/swaps`, { slotId: 'w2-lunch-1', recipeId: 'nope' });
    assert.equal(res.status, 400);
    res = await post(`${ctx.base}/api/plans/${ctx.id}/swaps`, { slotId: 'w2-lunch-1', recipeId: lunch.alsoGood[0].recipeId });
    assert.equal(res.status, 200);
    const out = await res.json();
    assert.equal(out.fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.equal(out.plan.slots.find(s => s.id === 'w2-lunch-1').fill.recipeId, lunch.alsoGood[0].recipeId);
    const now = await ctx.get();
    assert.equal(now.done, true);
    assert.equal(slotOf(now.weeks, 'w2-lunch-1').fill.recipeId, lunch.alsoGood[0].recipeId);
    assert.deepEqual(now.dislikes.recipes, []);
    assert.ok(slotOf(now.weeks, 'w2-lunch-1').fill.alsoGood.some(a => a.recipeId === lunch.recipeId));
    await settle();
    assert.deepEqual(ctx.deps.prepJobs.inputs.slice(preps).map(i => i.week), [1]);
  });
});
