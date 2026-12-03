const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { setupMonthNode } = require('../../lib/graph/nodes/setup-month');
const { retrieveNode } = require('../../lib/graph/nodes/retrieve');
const { buildPlateNode } = require('../../lib/graph/nodes/build-plate');
const { closeGapsNode } = require('../../lib/graph/nodes/close-gaps');
const { checkWeekNode } = require('../../lib/graph/nodes/check-week');
const { nextWeekNode } = require('../../lib/graph/nodes/next-week');
const { findSlot } = require('../../lib/plan/month');
const { intake, fakeDeps, startState } = require('../helpers/graph-fixtures');

const fillAll = (plan, week, make) => plan.weeks[week].slots.forEach(s => { if (s.kind !== 'snack') s.fill = make(s); });
const snacksOf = week => week.slots.filter(s => s.kind === 'snack');
const recipe = (id, kcal, protein) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal, protein, carbs: 0, fat: 0, fiber: 0, sodium: 300 }, fdcIds: [], names: [], ingredients: [], warnings: [] });

test('setup_month: profile, targets, an empty month, week 1 part 1 in build mode', async () => {
  const out = await setupMonthNode({ profile: intake });
  assert.equal(out.profile.sodium.mode, 'reasonable');
  assert.ok(out.targets.kcal > 1000);
  assert.equal(out.plan.weeks.length, 4);
  assert.deepEqual([out.week, out.part, out.mode, out.tries], [0, 0, 'build', 0]);
  assert.equal(out.trace[0].node, 'setup_month');
  assert.deepEqual((await setupMonthNode({ profile: out.profile })).profile, out.profile);
});

test('retrieve: candidates per requested slot from the plan rules', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const state = startState({ requests: [{ slotId: 'w1-lunch-1', query: 'noodles', cuisine: 'thai' }, { slotId: 'w1-dinner-1', query: 'curry' }] });
  const out = await retrieveNode(state);
  assert.deepEqual(Object.keys(out.candidates), ['w1-lunch-1', 'w1-dinner-1']);
  assert.equal(out.candidates['w1-lunch-1'].length, 5);
  assert.equal(deps.retrieve.pipelines.length, 2);
  assert.match(out.trace[0].decision, /w1-lunch-1 5, w1-dinner-1 5/);
});

test('build_plate: plates sized to their slot, allergies left out, and the part moves on while building', async () => {
  setDeps(fakeDeps());
  const state = startState({ part: 2, plates: [
    { slotId: 'w1-breakfast-3', foods: [{ name: 'zz chicken', grams: null }, { name: 'zz spinach', grams: 80 }, { name: 'zz peanuts' }] },
    { slotId: 'w1-lunch-3', foods: [{ name: 'mystery food' }] }
  ] });
  const out = await buildPlateNode(state);
  const plate = findSlot(out.plan, 'w1-breakfast-3').slot.fill;
  assert.equal(plate.type, 'plate');
  assert.deepEqual(plate.items.map(i => i.fdcId), [171477, 168462]);
  assert.equal(plate.items[1].grams, 80);
  assert.ok(plate.warnings.some(w => /Peanuts, raw left out \(allergy/.test(w)));
  assert.equal(findSlot(out.plan, 'w1-lunch-3').slot.fill, null);
  assert.match(out.trace[0].decision, /w1-lunch-3: nothing usable/);
  assert.equal(out.part, 3);
  assert.deepEqual(out.plates, []);
  assert.equal(findSlot(state.plan, 'w1-breakfast-3').slot.fill, null, 'state.plan is not changed in place');
});

test('build_plate: no plates is fine; outside build mode the part stays', async () => {
  setDeps(fakeDeps());
  const out = await buildPlateNode(startState({ mode: 'fix', part: 4 }));
  assert.equal(out.part, undefined);
  assert.equal(out.trace[0].decision, 'no plates');
});

test("close_gaps: each snack closes its days' gap; meals off means no snacks", async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const state = startState();
  fillAll(state.plan, 0, s => recipe(s.id, 400, 25));
  const out = await closeGapsNode(state);
  assert.equal(snacksOf(out.plan.weeks[0]).length, 4);
  for (const s of snacksOf(out.plan.weeks[0])) {
    const snack = s.fill;
    assert.equal(snack.type, 'plate');
    const gap = state.targets.kcal - 3 * 400;
    assert.ok(Math.abs(snack.macros.kcal - Math.min(600, gap)) < 60, `${snack.macros.kcal} vs ${gap}`);
  }
  assert.equal(out.plan.weeks[1].slots.find(s => s.kind === 'snack' && s.part === 0).fill, null, 'only this week');
  const none = await closeGapsNode(startState({ intake: { meals: ['breakfast', 'lunch', 'dinner'] } }));
  assert.equal(none.plan, undefined);
  assert.match(none.trace[0].decision, /no snacks/);
});

test("close_gaps: a snack eaten on days with different meals is sized to the average gap", async () => {
  setDeps(fakeDeps());
  const state = startState({ intake: { meals: ['lunch', 'snack', 'dinner'] } });
  const w = state.plan.weeks[0];
  // split the Mon+Tue dinner into two by hand, so snack 1 (Mon+Tue) sees two different days
  const d1 = w.slots.find(s => s.id === 'w1-dinner-1');
  d1.days = ['Mon'];
  w.slots.push({ ...structuredClone(d1), id: 'w1-dinner-x', days: ['Tue'] });
  fillAll(state.plan, 0, s => recipe(s.id, 600, 25));
  d1.fill = recipe(d1.id, 400, 25);
  const out = await closeGapsNode(state);
  const snack = id => out.plan.weeks[0].slots.find(s => s.id === id).fill.macros.kcal;
  // Mon's gap is 200 kcal more than Tue's: the average sits halfway, so snack 1 is about 100 more than snack 2
  // (Wed+Thu)
  assert.ok(Math.abs(snack('w1-snack-1') - snack('w1-snack-2') - 100) < 40, `${snack('w1-snack-1')} vs ${snack('w1-snack-2')}`);
  assert.match(out.trace[0].decision, /^Mon\+Tue: \d+ kcal/);
});

test('check_week: problems out, and they stay on the week as warnings', async () => {
  const state = startState();
  const out = await checkWeekNode(state);
  assert.ok(out.problems.some(p => p.kind === 'empty'));
  for (const p of out.problems) assert.ok(out.plan.weeks[0].warnings.includes(p.message), p.message);
  assert.deepEqual(state.plan.weeks[0].warnings, []);
});

test('next_week: next week, first part, fresh tries', async () => {
  const out = await nextWeekNode(startState({ week: 1, part: 4, mode: 'fix', tries: 2, problems: [{}] }));
  assert.deepEqual([out.week, out.part, out.mode, out.tries, out.problems], [2, 0, 'build', 0, []]);
});

test('check_week: an empty snack is a warning, not a problem for the fix loop', async () => {
  const state = startState();
  fillAll(state.plan, 0, s => recipe(s.id, 400, 25));
  const out = await checkWeekNode(state);
  assert.ok(out.problems.every(p => !/-snack-\d+$/.test(p.slotId || '')));
  assert.ok(out.problems.some(p => p.kind === 'empty') === false);
  assert.ok(out.plan.weeks[0].warnings.some(w => /snack is empty/.test(w)));
});

test('close_gaps: someone allergic to egg, tree nuts and dairy still gets a snack', async () => {
  setDeps(fakeDeps());
  const state = startState({ intake: { allergies: ['egg', 'tree nuts', 'dairy'] } });
  fillAll(state.plan, 0, s => recipe(s.id, 400, 25));
  const out = await closeGapsNode(state);
  for (const s of snacksOf(out.plan.weeks[0])) {
    const snack = s.fill;
    assert.ok(snack, s.id);
    assert.ok(snack.items.every(i => !/egg|almond|walnut|cheese|yogurt/i.test(i.name)), snack.items.map(i => i.name).join(', '));
  }
});

test('check_week: an unused anchor is a warning, not a problem for the fix loop', async () => {
  const state = startState();
  state.plan.weeks[0].anchors = [{ name: 'zz peanuts', fdcId: 171265 }];
  fillAll(state.plan, 0, s => recipe(s.id, 400, 25));
  const out = await checkWeekNode(state);
  assert.ok(out.problems.every(p => p.kind !== 'anchor-unused'));
  assert.ok(out.plan.weeks[0].warnings.some(w => /zz peanuts isn't used/.test(w)));
});
