const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { startPrepNode } = require('../../lib/graph/nodes/start-prep');
const { collectPrepNode } = require('../../lib/graph/nodes/collect-prep');
const { fakeDeps, fakePrepJobs, startState } = require('../helpers/graph-fixtures');

const recipe = { type: 'recipe', recipeId: 'r1', title: 'Chicken Traybake', portion: 1, macros: { kcal: 500, protein: 40 }, names: ['chicken'], servings: 4, equipment: ['oven'], effort: '45 minutes, 15 hands-on', makeAhead: 'Keeps 4 days', lines: [{ name: 'chicken', fdcId: 171477, grams: 800 }] };
const config = thread => ({ configurable: { thread_id: thread } });

function reviewed(approved) {
  const reviews = approved.map(week => ({ week, decision: 'approve' }));
  const state = startState({ phase: 'review', approved, reviews, week: approved.length });
  for (const w of state.plan.weeks) w.slots.find(s => s.kind === 'dinner' && s.part === 0).fill = { ...recipe };
  return state;
}

test('start_prep: every week goes to the prep planner, without waiting; only a week whose meals changed starts again', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const out = await startPrepNode(reviewed([]), config('t1'));
  assert.match(out.trace[0].decision, /prep started for week 1, 2, 3, 4/);
  await new Promise(resolve => setImmediate(resolve));
  const [input] = deps.prepJobs.inputs;
  assert.equal(input.week, 0);
  assert.deepEqual(input.prepDays, [0, 3]);
  assert.equal(input.sessionMinutes, 120);
  assert.deepEqual(input.components.map(c => [c.id, c.method, c.rawGrams]), [['w1-dinner-1', 'oven', 400]]);

  // week 1 approved unchanged: nothing new, and only week 1's meals were looked at
  const lookups = deps.getFoodsCalls.length;
  const again = await startPrepNode(reviewed([0]), config('t1'));
  assert.match(again.trace[0].decision, /already started/);
  assert.ok(deps.getFoodsCalls.length - lookups <= 1);

  // week 2's dinner changed in its review: approving it plans week 2 again
  const changed = reviewed([0, 1]);
  changed.plan.weeks[1].slots.find(s => s.kind === 'dinner' && s.part === 0).fill = { ...recipe, recipeId: 'r2', title: 'Fish Tacos' };
  const next = await startPrepNode(changed, config('t1'));
  assert.match(next.trace[0].decision, /prep started for week 2$/);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(deps.prepJobs.inputs.map(i => i.week), [0, 1, 2, 3, 1]);
  assert.deepEqual(deps.prepJobs.status('t1'), { 0: 'ready', 1: 'ready', 2: 'ready', 3: 'ready' });
});

test('collect_prep: waits for all four sheets, starts any week never started, and a week that fails twice is cooked fresh', async () => {
  let week3Tries = 0;
  const prepJobs = fakePrepJobs(async input => {
    if (input.week === 2) { week3Tries++; throw new Error('model down'); }
    return { sheet: { week: input.week, sessions: [{ day: 0 }], cookFresh: [] }, trace: [], error: null };
  });
  setDeps(fakeDeps({ prepJobs }));
  const state = reviewed([0, 1, 2, 3]);
  // weeks 1 and 2 were started; 3 and 4 weren't (say, after a server restart)
  for (const w of [0, 1]) prepJobs.start('t2', w, { week: w });
  const out = await collectPrepNode(state, config('t2'));

  assert.deepEqual(Object.keys(out.prep), ['0', '1', '2', '3']);
  assert.deepEqual([0, 1, 3].map(w => out.prep[w].sessions.length), [1, 1, 1]);
  assert.deepEqual(out.prep[2], { week: 2, sessions: [], cookFresh: [], error: 'model down' });
  assert.equal(week3Tries, 2);
  assert.match(out.trace[0].decision, /prep failed for week 3/);
});

test('start_prep and collect_prep on a 1-week plan only touch week 1', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const state = startState({ intake: { weeks: 1 }, phase: 'review', approved: [], reviews: [] });
  state.plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill = { ...recipe };
  const out = await startPrepNode(state, config('one'));
  assert.match(out.trace[0].decision, /prep started for week 1$/);
  const done = await collectPrepNode({ ...state, approved: [0] }, config('one'));
  assert.deepEqual(Object.keys(done.prep), ['0']);
  assert.match(done.trace[0].decision, /all 1 prep sheet/);
});
