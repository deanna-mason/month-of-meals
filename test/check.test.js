const test = require('node:test');
const assert = require('node:assert/strict');
const { checkWeek, saltNote } = require('../lib/plan/check');
const { makeMonth, findSlot, dayTotals } = require('../lib/plan/month');

// Made-up targets; two meals a day keeps the numbers easy: lunch + dinner = 1900 kcal, 110 g protein.
const targets = { kcal: 1900, protein: 110, sodiumMode: 'reasonable', sodiumMax: null };
const profile = { meals: ['lunch', 'dinner'], allergies: [], dislikes: [] };
const recipe = (id, kcal, protein, sodium = 500, extra = {}) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal, protein, carbs: 0, fat: 0, fiber: 0, sodium }, fdcIds: [], names: [], warnings: [], ...extra });

function goodMonth() {
  const plan = makeMonth(profile, targets);
  let n = 0;
  for (const week of plan.weeks) for (const slot of week.slots) slot.fill = recipe(`r${n++}`, 950, 55);
  return plan;
}
const at = (plan, id) => findSlot(plan, id).slot;
const kinds = problems => problems.map(p => p.kind);
const check = (plan, extra = {}) => checkWeek(plan, 0, { targets, profile, ...extra });

test('a breakfast eaten all week counts on every day', () => {
  const p = { meals: ['breakfast', 'lunch', 'dinner'], repeat: { breakfast: 'week' }, allergies: [], dislikes: [] };
  const plan = makeMonth(p, targets);
  let n = 0;
  for (const slot of plan.weeks[0].slots) slot.fill = slot.kind === 'breakfast' ? recipe('b', 400, 20) : recipe(`r${n++}`, 750, 45);
  const totals = dayTotals(plan, 0);
  for (const day of Object.keys(totals)) assert.equal(totals[day].kcal, 1900, day);
  assert.deepEqual(checkWeek(plan, 0, { targets, profile: p }), []);
  at(plan, 'w1-breakfast-1').fill.macros.kcal = 580;   // every day 180 over: still within 10 %
  assert.deepEqual(checkWeek(plan, 0, { targets, profile: p }), []);
  at(plan, 'w1-breakfast-1').fill.macros.kcal = 700;   // every day 300 over
  assert.equal(checkWeek(plan, 0, { targets, profile: p }).filter(x => x.kind === 'kcal-day').length, 7);
});

test('a good week has no problems', () => {
  assert.deepEqual(check(goodMonth()), []);
});

test('empty: a slot with no fill; its days skip the day checks', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-2').fill = null;
  assert.deepEqual(check(plan), [{ kind: 'empty', slotId: 'w1-lunch-2', message: 'Wed+Thu lunch is empty' }]);
});

test('portion: outside ½–2 servings', () => {
  const plan = goodMonth();
  at(plan, 'w1-dinner-1').fill.portion = 2.5;
  assert.deepEqual(check(plan), [{ kind: 'portion', slotId: 'w1-dinner-1', message: 'Mon+Tue dinner is 2.5 servings' }]);
});

test('kcal-day: a day more than 10 % off, on each day of the slot', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-1').fill.macros.kcal = 740;    // day 1690: 210 under
  at(plan, 'w1-dinner-4').fill.macros.kcal = 1200;   // Sun 2150: 250 over
  assert.deepEqual(check(plan).map(p => p.message), ['Mon is 210 kcal under', 'Tue is 210 kcal under', 'Sun is 250 kcal over']);
});

test('protein-day: more than 10 g under the target', () => {
  const plan = goodMonth();
  at(plan, 'w1-dinner-3').fill.macros.protein = 37;  // day 92 g: 18 short
  assert.deepEqual(check(plan).map(p => [p.kind, p.day, p.message]), [
    ['protein-day', 'Fri', 'Fri is 18 g short on protein'], ['protein-day', 'Sat', 'Sat is 18 g short on protein']
  ]);
  at(plan, 'w1-dinner-3').fill.macros.protein = 46;  // 9 short: fine
  assert.deepEqual(check(plan), []);
});

test('sodium-day: only in doctor mode, and not on days the person said OK to', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-1').fill.macros.sodium = 1340;  // day 1840
  assert.deepEqual(check(plan), []);
  const doctor = { ...targets, sodiumMode: 'doctor', sodiumMax: 1500 };
  assert.deepEqual(check(plan, { targets: doctor }).map(p => p.message), ['Mon is 340 mg over the sodium limit', 'Tue is 340 mg over the sodium limit']);
  assert.deepEqual(check(plan, { targets: doctor, allowOverSodium: ['Mon'] }).map(p => [p.kind, p.day]), [['sodium-ok', 'Mon'], ['sodium-day', 'Tue']]);
  assert.match(check(plan, { targets: doctor, allowOverSodium: ['Mon'] })[0].message, /340 mg over the sodium limit \(OK'd\)/);
});

test('repeat: the same recipe in two slots of the month, not the two days of one slot', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-3').fill = recipe('r0', 950, 55);   // r0 is w1 Mon+Tue lunch
  const p = check(plan);
  assert.deepEqual(kinds(p), ['repeat']);
  assert.equal(p[0].slotId, 'w1-lunch-3');
  assert.equal(p[0].message, 'Fri+Sat lunch repeats "Recipe r0" (also week 1 Mon+Tue lunch)');
});

test('repeat across weeks is reported on the later week only', () => {
  const plan = goodMonth();
  at(plan, 'w2-lunch-1').fill = recipe('r0', 950, 55);
  assert.deepEqual(check(plan), []);
  assert.deepEqual(kinds(checkWeek(plan, 1, { targets, profile })), ['repeat']);
});

test('anchor-unused: a week anchor in no meal; unmatched anchors are skipped', () => {
  const plan = goodMonth();
  plan.weeks[0].anchors = [{ name: 'kale', fdcId: 50 }, { name: 'leeks', fdcId: 60 }, { name: 'mystery', fdcId: null }];
  at(plan, 'w1-lunch-1').fill.fdcIds = [50];
  at(plan, 'w1-lunch-2').fill = { type: 'plate', items: [{ fdcId: 7, name: 'Onions, raw', grams: 100 }], macros: { kcal: 950, protein: 55, sodium: 0 }, warnings: [] };
  assert.deepEqual(check(plan), [{ kind: 'anchor-unused', message: "leeks isn't used this week" }]);
});

test('anchor used by name: a recipe line that matched a different USDA entry still counts', () => {
  const plan = goodMonth();
  plan.weeks[0].anchors = [{ name: 'spinach', fdcId: 168462 }, { name: 'limes', fdcId: 168155 }, { name: 'leeks', fdcId: 60 }];
  at(plan, 'w1-lunch-1').fill.names = ['frozen spinach'];
  at(plan, 'w1-lunch-2').fill.ingredients = ['juice of 2 limes'];
  assert.deepEqual(check(plan), [{ kind: 'anchor-unused', message: "leeks isn't used this week" }]);
});

test('allergy: hits on recipe names and plate food names', () => {
  const plan = goodMonth();
  at(plan, 'w1-dinner-1').fill.names = ['chicken', 'peanut butter'];
  at(plan, 'w1-dinner-2').fill = { type: 'plate', items: [{ fdcId: 1, name: 'Nuts, almonds', grams: 30 }], macros: { kcal: 950, protein: 55, sodium: 0 }, warnings: [] };
  const p = check(plan, { profile: { ...profile, allergies: ['peanuts', 'tree nuts'] } });
  assert.deepEqual(p.map(x => [x.kind, x.slotId, x.message]), [
    ['allergy', 'w1-dinner-1', 'Mon+Tue dinner has peanut'],
    ['allergy', 'w1-dinner-2', 'Wed+Thu dinner has almond']
  ]);
});

test('allergy: the raw ingredient lines of a picked recipe are checked too', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-1').fill.ingredients = ['1/3 cup of peanut butter'];
  const p = check(plan, { profile: { ...profile, allergies: ['peanuts'] } });
  assert.deepEqual(p.map(x => [x.kind, x.slotId]), [['allergy', 'w1-lunch-1']]);
});

test('an estimate-based recipe is checked like any other', () => {
  const plan = goodMonth();
  at(plan, 'w1-lunch-1').fill.macroSource = 'estimate';
  assert.deepEqual(check(plan), []);
});

test('saltNote over 800 mg in the scaled serving', () => {
  assert.equal(saltNote(recipe('a', 500, 30, 801)), 'Go light on the salt');
  assert.equal(saltNote(recipe('a', 500, 30, 800)), null);
  assert.equal(saltNote(null), null);
});
