const test = require('node:test');
const assert = require('node:assert/strict');
const { Command } = require('@langchain/langgraph');
const { setDeps } = require('../../lib/graph/deps');
const { graph } = require('../../lib/graph');
const { MAX_TRIES } = require('../../lib/graph/helpers');
const { fakeModel, call, says, text } = require('../helpers/fake-model');
const { intake, fakeDeps, fakeRetrieve } = require('../helpers/graph-fixtures');

const THEMES = ['thai', 'greek', 'mexican', 'italian'];
// anchors: 'mystery root' matches no food, so check_week can't miss it; 'zz peanuts' matches a food that no meal
// uses
const drafts = (anchors = ['zz spinach', 'zz chicken', 'mystery root']) => fakeModel({ set_week_plan: [says(call('set_week_plan', { themes: THEMES, anchors }))] });
const plate = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] });
const mixedBlock = says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), plate('dinner'));
const count = (out, node) => out.trace.filter(r => r.node === node).length;
const nonSnack = slots => slots.filter(s => s.kind !== 'snack');
const parts = w => [0, 1, 2, 3].map(p => w.slots.filter(s => s.part === p));
const dinnerOf = (out, w) => out.plan.weeks[w].slots.find(s => s.kind === 'dinner' && s.part === 0);
const lastNodes = (out, k) => out.trace.slice(-k).map(r => r.node);

const oneBlock = ['fill_block', 'retrieve', 'pick_recipes', 'build_plate'];
const buildWeek = ['draft_week', ...oneBlock, ...oneBlock, ...oneBlock, ...oneBlock, 'close_gaps', 'check_week'];
// after week 4: the review starts at week 1, re-checked, and the graph pauses at ask_review
const toReview = ['start_review', 'start_prep', 'check_week'];

// each run is its own plan (thread); the checkpointer needs the id
let n = 0;
const thread = () => ({ configurable: { thread_id: `plan-${++n}` } });
const reply = words => new Command({ resume: { text: words } });
const pausedAt = out => out.__interrupt__?.[0]?.value;

// A week that can't be fixed: dinner plates of a food that doesn't exist leave every dinner empty,
// and no dinner recipe is ever found, so each week's repicks of the Mon+Tue dinner can't fill it.
function stuckDinners() {
  const emptyDinners = says(call('search_recipes', { slot: 'lunch', query: 'noodles' }), plate('breakfast'), call('build_plate', { slot: 'dinner', foods: [{ name: 'zz mystery' }] }));
  const repicks = [1, 2, 3, 4].flatMap(w => Array(MAX_TRIES).fill(says(call('repick', { slot: `w${w}-dinner-1`, query: 'chicken stew' }))));
  const noDinners = fakeRetrieve({ empty: p => JSON.stringify(p[0].$vectorSearch.filter).includes('dinner-main') });
  return fakeDeps({ thinkingModel: drafts(), model: fakeModel({ search_recipes: [emptyDinners], repick: repicks }), retrieve: noDinners });
}

// The whole graph: setup_month -> draft_week -> 4 x (fill_block -> retrieve/pick_recipes -> build_plate) -> close_gaps ->
// check_week (+ fix_week) -> next weeks -> start_review -> start_prep -> ask_review -> read_review -> approve/change
test('graph: a month with no problems builds 4 weeks back to back, never fixes, then asks about week 1', async () => {
  setDeps(fakeDeps({ thinkingModel: drafts(), model: fakeModel({ search_recipes: [mixedBlock] }) }));
  const out = await graph.invoke({ profile: intake }, thread());

  assert.deepEqual(out.trace.map(r => r.node), ['setup_month', ...buildWeek, 'next_week', ...buildWeek, 'next_week', ...buildWeek, 'next_week', ...buildWeek, ...toReview]);
  assert.equal(count(out, 'fix_week'), 0);
  assert.deepEqual([out.phase, out.week], ['review', 0]);
  assert.deepEqual(pausedAt(out), { kind: 'review', week: 0, warnings: [] });
  for (const w of out.plan.weeks) {
    assert.deepEqual(w.themes, THEMES, w.id);
    assert.deepEqual(w.warnings, [], w.id);
    for (const [p, slots] of parts(w).entries()) {
      assert.deepEqual(nonSnack(slots).map(s => s.fill.type), ['plate', 'recipe', 'plate'], `${w.id} part ${p}`);
      assert.ok(slots.find(s => s.kind === 'snack').fill, `${w.id} part ${p} snack`);
    }
  }
});

test('graph: a problem no fix solves uses every try each week, then the review shows it as a warning', async () => {
  setDeps(stuckDinners());
  const out = await graph.invoke({ profile: intake }, thread());

  const fixRound = ['fix_week', 'retrieve', 'pick_recipes', 'build_plate', 'close_gaps', 'check_week'];
  const week = [...buildWeek, ...fixRound, ...fixRound, ...fixRound];
  assert.deepEqual(out.trace.map(r => r.node), ['setup_month', ...week, 'next_week', ...week, 'next_week', ...week, 'next_week', ...week, ...toReview]);
  // the longest build a month can take, well under the recursionLimit of 200
  assert.equal(out.trace.length, 155);
  assert.equal(count(out, 'fix_week'), 4 * MAX_TRIES);
  for (const w of [0, 1, 2, 3]) {
    assert.match(out.plan.weeks[w].warnings.join(), /Mon\+Tue dinner is empty/);
    assert.equal(dinnerOf(out, w).fill, null);
  }
  assert.match(pausedAt(out).warnings.join(), /Mon\+Tue dinner is empty/);
});

test('graph: an unused anchor is a warning, not a reason to fix', async () => {
  setDeps(fakeDeps({ thinkingModel: drafts(['zz spinach', 'zz chicken', 'zz peanuts']), model: fakeModel({ search_recipes: [mixedBlock] }) }));
  const out = await graph.invoke({ profile: intake }, thread());
  assert.equal(count(out, 'fix_week'), 0);
  for (const w of out.plan.weeks) assert.match(w.warnings.join(), /zz peanuts isn't used/, w.id);
});

test('graph: a month of plates only never calls retrieve or JEV', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: fakeModel({ search_recipes: [says(plate('breakfast'), plate('lunch'), plate('dinner'))] }) });
  setDeps(deps);
  const out = await graph.invoke({ profile: intake }, thread());

  assert.equal(count(out, 'draft_week'), 4);
  assert.equal(count(out, 'retrieve'), 0);
  assert.equal(deps.jev.requests.length, 0);
  assert.equal(deps.retrieve.pipelines.length, 0);
  for (const w of out.plan.weeks) assert.ok(nonSnack(w.slots).every(s => s.fill.type === 'plate'), w.id);
});

test('graph: meals that repeat build their own day groups; a part with nothing to fill makes no model call', async () => {
  // breakfast and lunch all week, dinner twice a week: parts 2 (Wed+Thu) and 4 (Sun) start no meal
  const repeat = { breakfast: 'week', lunch: 'week', dinner: 'halves' };
  const model = fakeModel({ search_recipes: [mixedBlock] });
  setDeps(fakeDeps({ thinkingModel: drafts(), model }));
  const out = await graph.invoke({ profile: { ...intake, repeat } }, thread());

  const fills = out.trace.filter(r => r.node === 'fill_block').map(r => r.decision);
  assert.equal(fills.length, 16);
  assert.deepEqual(fills.slice(0, 4).map(d => /nothing to fill/.test(d)), [false, true, false, true]);
  assert.equal(fills[1], 'part 2: nothing to fill');
  // 2 parts a week with meals in them: 8 fill_block model calls in the month, not 16
  assert.equal(model.seen.filter(x => x.tools[0] === 'search_recipes').length, 8);
  for (const w of out.plan.weeks) {
    assert.deepEqual(w.slots.map(s => s.id), [`${w.id}-breakfast-1`, `${w.id}-lunch-1`, `${w.id}-snack-1`, `${w.id}-dinner-1`, `${w.id}-snack-2`, `${w.id}-dinner-2`]);
    assert.ok(w.slots.every(s => s.fill), w.id);
    assert.deepEqual(w.slots.map(s => s.theme), ['thai', 'thai', 'thai', 'thai', 'mexican', 'mexican'], w.id);
  }
  assert.deepEqual([out.phase, out.week], ['review', 0]);
});

test('graph: the step limit is built in, so a caller passes only the thread', async () => {
  setDeps(stuckDinners());
  // the longest build (155 steps) with no recursionLimit passed
  const out = await graph.invoke({ profile: intake }, thread());
  assert.equal(out.trace.length, 155);
});

test('graph: four approvals finish the month; each approved week is saved', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: fakeModel({ search_recipes: [mixedBlock], approve_week: [says(call('approve_week', {}))] }) });
  setDeps(deps);
  const config = thread();
  let out = await graph.invoke({ profile: intake }, config);
  for (const w of [0, 1, 2]) {
    out = await graph.invoke(reply('looks good'), config);
    assert.deepEqual(lastNodes(out, 5), ['ask_review', 'read_review', 'approve', 'start_prep', 'check_week']);
    assert.deepEqual(pausedAt(out), { kind: 'review', week: w + 1, warnings: [] });
  }
  out = await graph.invoke(reply('perfect'), config);

  assert.equal(out.__interrupt__, undefined);
  assert.deepEqual(out.approved, [0, 1, 2, 3]);
  assert.deepEqual(out.reviews.map(r => [r.week, r.decision]), [[0, 'approve'], [1, 'approve'], [2, 'approve'], [3, 'approve']]);
  assert.deepEqual(lastNodes(out, 6), ['ask_review', 'read_review', 'approve', 'start_prep', 'collect_prep', 'shopping']);
  assert.match(out.trace.at(-4).decision, /plan is done/);
  // all four weeks' prep started when the month was built; approvals of unchanged weeks start nothing new
  assert.deepEqual(out.trace.filter(r => r.node === 'start_prep').map(r => r.decision), ['prep started for week 1, 2, 3, 4', ...Array(4).fill('prep already started')]);
  assert.deepEqual(deps.prepJobs.inputs.map(i => i.week), [0, 1, 2, 3]);
  assert.deepEqual(Object.keys(out.prep), ['0', '1', '2', '3']);
  assert.equal(out.shoppingList.weeks.length, 4);
  assert.deepEqual(deps.saved.map(s => s.plan.approved.length), [1, 2, 3, 4, 4]);
  assert.ok(deps.saved.at(-1).plan.shoppingList);
  assert.equal(deps.saved[0].id, config.configurable.thread_id);
  assert.deepEqual((await graph.getState(config)).next, []);
});

test('graph: a change re-picks those meals and asks about the same week again; an unclear reply asks again', async () => {
  const model = fakeModel({
    search_recipes: [mixedBlock],
    approve_week: [
      says(call('change_meals', { changes: [{ slot: 'w1-dinner-1', ask: 'chicken curry instead' }] })),
      text('Sorry, which meal?'),
      says(call('approve_week', {}))
    ]
  });
  const deps = fakeDeps({ thinkingModel: drafts(), model });
  setDeps(deps);
  const config = thread();
  const built = await graph.invoke({ profile: intake }, config);
  assert.equal(dinnerOf(built, 0).fill.type, 'plate');
  const firstPrep = deps.prepJobs.inputs.length;

  const changed = await graph.invoke(reply('swap Monday dinner for a chicken curry'), config);
  assert.deepEqual(lastNodes(changed, 7), ['ask_review', 'read_review', 'retrieve', 'pick_recipes', 'build_plate', 'close_gaps', 'check_week']);
  assert.equal(dinnerOf(changed, 0).fill.type, 'recipe');
  // still week 1, nothing approved, and the change's build_plate left part alone
  assert.deepEqual([pausedAt(changed).week, changed.approved, changed.part], [0, [], 4]);

  const unclear = await graph.invoke(reply('hmm'), config);
  assert.deepEqual(lastNodes(unclear, 2), ['ask_review', 'read_review']);
  assert.equal(pausedAt(unclear).week, 0);

  const ok = await graph.invoke(reply('ok that works'), config);
  assert.equal(pausedAt(ok).week, 1);
  assert.deepEqual(ok.reviews.map(r => r.decision), ['change', 'unclear', 'approve']);
  // the change made week 1's early prep stale: approving it planned week 1 again, from the new dinner
  assert.equal(ok.trace.filter(r => r.node === 'start_prep').at(-1).decision, 'prep started for week 1');
  await new Promise(resolve => setTimeout(resolve, 20));
  const again = deps.prepJobs.inputs.slice(firstPrep).find(i => i.week === 0);
  assert.ok(again.components.some(c => c.id === 'w1-dinner-1' && c.kind === 'recipe'), JSON.stringify(again.components.map(c => c.id)));
});

test('graph: doctor\'s limit — days still over are asked about; one lower-salt try, then OK marks them', async () => {
  const salty = slot => call('build_plate', { slot, foods: [{ name: 'zz chicken' }, { name: 'zz pickles', grams: 150 }] });
  const saltyBlock = says(salty('breakfast'), salty('lunch'), salty('dinner'));
  const model = fakeModel({ search_recipes: [saltyBlock], repick: [says()], approve_week: [says(call('approve_week', {}))] });
  setDeps(fakeDeps({ thinkingModel: drafts(), model }));
  const config = thread();
  const built = await graph.invoke({ profile: { ...intake, sodium: { mode: 'doctor', mg: 500 } } }, config);

  const ask = pausedAt(built);
  assert.equal(ask.kind, 'sodium');
  assert.equal(ask.week, 0);
  assert.deepEqual(ask.options, ['ok', 'lower']);
  assert.equal(ask.days.length, 7);

  // "find lower-salt": one fix, then the question again with only OK
  const lower = await graph.invoke(new Command({ resume: { answer: 'lower' } }), config);
  assert.deepEqual(lastNodes(lower, 5), ['confirm_sodium', 'fix_week', 'build_plate', 'close_gaps', 'check_week']);
  assert.deepEqual(pausedAt(lower).options, ['ok']);

  const okd = await graph.invoke(new Command({ resume: { answer: 'ok' } }), config);
  assert.deepEqual(lastNodes(okd, 2), ['confirm_sodium', 'check_week']);
  const review = pausedAt(okd);
  assert.equal(review.kind, 'review');
  assert.equal(review.warnings.filter(w => /\(OK'd\)/.test(w)).length, 7);
  assert.deepEqual(okd.allowOverSodium, { 0: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] });

  // approving week 1 moves to week 2, which asks its own sodium question
  const next = await graph.invoke(reply('fine'), config);
  assert.deepEqual([pausedAt(next).kind, pausedAt(next).week], ['sodium', 1]);
});

test('graph: a swap from "Also good" goes in without a model call; one for a later week waits for that week\'s review', async () => {
  const model = fakeModel({ search_recipes: [mixedBlock], approve_week: [says(call('approve_week', {}))] });
  const deps = fakeDeps({ thinkingModel: drafts(), model });
  setDeps(deps);
  const config = thread();
  const id = config.configurable.thread_id;
  const lunch = (out, w) => out.plan.weeks[w].slots.find(s => s.kind === 'lunch' && s.part === 0);
  const built = await graph.invoke({ profile: intake }, config);
  const was = lunch(built, 0).fill;
  const alt = was.alsoGood[0];
  assert.ok(alt, 'the lunch has an "Also good" pick');

  // week 1 is being reviewed: its swap goes in now, the week is checked again and asked about again
  deps.swaps.add(id, 'w1-lunch-1', { recipeId: alt.recipeId }, null);
  // week 2's waits
  const later = lunch(built, 1).fill.alsoGood[0];
  deps.swaps.add(id, 'w2-lunch-1', { recipeId: later.recipeId }, null);
  const calls = model.seen.length;
  const swapped = await graph.invoke(new Command({ resume: { swap: true } }), config);
  assert.equal(model.seen.length, calls, 'no model call for a swap');
  assert.deepEqual(lastNodes(swapped, 3), ['ask_review', 'read_review', 'check_week']);
  assert.match(swapped.trace.at(-1).decision, /swapped in w1-lunch-1/);
  assert.equal(lunch(swapped, 0).fill.recipeId, alt.recipeId);
  assert.equal(lunch(swapped, 0).fill.alsoGood[0].recipeId, was.recipeId);
  assert.deepEqual([pausedAt(swapped).week, swapped.approved], [0, []]);
  assert.equal(lunch(swapped, 1).fill.recipeId, lunch(built, 1).fill.recipeId);
  assert.equal(deps.swaps.has(id, 1), true);

  // approving week 1 moves on to week 2, whose check puts its swap in before asking
  const next = await graph.invoke(reply('looks good'), config);
  assert.equal(pausedAt(next).week, 1);
  assert.equal(lunch(next, 1).fill.recipeId, later.recipeId);
  assert.equal(deps.swaps.has(id, 1), false);
});

test('graph: a 1-week plan builds one week, reviews it, and finishes after one approval', async () => {
  const deps = fakeDeps({ thinkingModel: drafts(), model: fakeModel({ search_recipes: [mixedBlock], approve_week: [says(call('approve_week', {}))] }) });
  setDeps(deps);
  const config = thread();
  let out = await graph.invoke({ profile: { ...intake, weeks: 1 } }, config);
  assert.deepEqual(out.trace.map(r => r.node), ['setup_month', ...buildWeek, ...toReview]);
  assert.equal(out.plan.weeks.length, 1);
  assert.deepEqual(pausedAt(out), { kind: 'review', week: 0, warnings: [] });
  out = await graph.invoke(reply('perfect'), config);
  assert.equal(out.__interrupt__, undefined);
  assert.deepEqual(out.approved, [0]);
  assert.deepEqual(lastNodes(out, 6), ['ask_review', 'read_review', 'approve', 'start_prep', 'collect_prep', 'shopping']);
  assert.deepEqual(deps.prepJobs.inputs.map(i => i.week), [0]);
  assert.deepEqual(Object.keys(out.prep), ['0']);
  assert.equal(out.shoppingList.weeks.length, 1);
  assert.deepEqual((await graph.getState(config)).next, []);
});

test('graph: a review change that leaves a day short gets a fix round, then the review asks again', async () => {
  const model = fakeModel({
    search_recipes: [mixedBlock],
    approve_week: [says(call('change_meals', { changes: [{ slot: 'w1-lunch-1', ask: 'a fish lunch' }, { slot: 'w1-dinner-1', ask: 'a fish dinner' }] }))],
    // the fix tries to undo the reviewer's fish dinner (dropped) and makes the breakfast on the same days a high-protein plate
    repick: [says(call('repick', { slot: 'w1-dinner-1', query: 'high-protein chicken' }), call('build_plate', { slot: 'w1-breakfast-1', foods: [{ name: 'zz chicken', grams: 300 }, { name: 'zz spinach' }] }))]
  });
  const retrieve = fakeRetrieve();
  const deps = fakeDeps({ thinkingModel: drafts(), model, retrieve });
  setDeps(deps);
  const config = thread();
  await graph.invoke({ profile: intake }, config);

  // the change finds only low-protein fish dishes, so Mon and Tue fall short
  const aggregate = retrieve.recipes.aggregate;
  let low = 2;
  retrieve.recipes.aggregate = p => {
    const res = aggregate(p);
    if (low-- <= 0) return res;
    return { toArray: async () => (await res.toArray()).map(r => ({ ...r, title: `Fish ${r.title}`, macros: { ...r.macros, protein: 3 } })) };
  };
  const out = await graph.invoke(reply('more fish'), config);

  const fixRound = ['fix_week', 'build_plate', 'close_gaps', 'check_week'];
  assert.deepEqual(lastNodes(out, 11), ['ask_review', 'read_review', 'retrieve', 'pick_recipes', 'build_plate', 'close_gaps', 'check_week', ...fixRound]);
  assert.match(out.trace.filter(r => r.node === 'check_week').at(-2).decision, /Mon is \d+ g short on protein/);
  assert.match(out.trace.find(r => r.node === 'fix_week').decision, /kept Mon\+Tue dinner: you asked for it/);
  // the reviewer's fish dinner stayed; the week is asked about again with no protein warning
  assert.match(dinnerOf(out, 0).fill.title, /^Fish /);
  assert.equal(pausedAt(out).kind, 'review');
  assert.equal(pausedAt(out).week, 0);
  assert.doesNotMatch(pausedAt(out).warnings.join(), /short on protein/);
  assert.equal(out.trace.at(-1).decision, 'all good');
});
