const test = require('node:test');
const assert = require('node:assert/strict');
const { DAYS } = require('../lib/plan/profile');
const { mealsOn, partOf } = require('../lib/plan/days');
const { slotBudgets, makeMonth, findSlot, filledSlots, fillFdcIds, recipeFill, dayTotals } = require('../lib/plan/month');

const targets = { kcal: 1900, protein: 110 };
const ALL = ['breakfast', 'lunch', 'snack', 'dinner'];

test('budgets split the day 25/30/10/35 and sum exactly to the targets', () => {
  const b = slotBudgets(targets, ALL);
  assert.deepEqual(b.breakfast, { kcal: 475, protein: 28 });
  assert.deepEqual(b.lunch, { kcal: 570, protein: 33 });
  assert.deepEqual(b.snack, { kcal: 190, protein: 11 });
  assert.deepEqual(b.dinner, { kcal: 665, protein: 38 });
  const sum = k => Object.values(b).reduce((s, x) => s + x[k], 0);
  assert.equal(sum('kcal'), 1900);
  assert.equal(sum('protein'), 110);
});

test('budgets rescale when meals are switched off', () => {
  const b = slotBudgets(targets, ['lunch', 'dinner', 'breakfast']);
  assert.deepEqual(Object.keys(b), ['breakfast', 'lunch', 'dinner']);
  assert.equal(b.breakfast.kcal, Math.round(1900 * 0.25 / 0.9));
  assert.equal(b.breakfast.kcal + b.lunch.kcal + b.dinner.kcal, 1900);
  const two = slotBudgets(targets, ['lunch', 'dinner']);
  assert.deepEqual(two, { lunch: { kcal: 877, protein: 51 }, dinner: { kcal: 1023, protein: 59 } });
});

test('makeMonth: 4 weeks of 16 slots by default, ids, days, parts and empty fills', () => {
  const plan = makeMonth({ meals: ALL }, targets);
  assert.equal(plan.weeks.length, 4);
  const w2 = plan.weeks[1];
  assert.deepEqual([w2.index, w2.id, w2.anchors, w2.themes, w2.warnings], [1, 'w2', [], [], []]);
  assert.equal(w2.blocks, undefined);
  assert.equal(w2.slots.length, 16);
  assert.deepEqual(w2.slots.slice(0, 4).map(s => s.id), ['w2-breakfast-1', 'w2-lunch-1', 'w2-snack-1', 'w2-dinner-1']);
  assert.equal(w2.slots.at(-1).id, 'w2-dinner-4');
  const slot = w2.slots.find(s => s.id === 'w2-lunch-2');
  assert.deepEqual(slot, { id: 'w2-lunch-2', kind: 'lunch', days: ['Wed', 'Thu'], part: 1, theme: null, budget: { kcal: 570, protein: 33 }, fill: null });
});

test('makeMonth with two meals has two slots per pair of days', () => {
  const plan = makeMonth({ meals: ['lunch', 'dinner'] }, targets);
  assert.deepEqual(plan.weeks[0].slots.slice(0, 2).map(s => s.id), ['w1-lunch-1', 'w1-dinner-1']);
  assert.equal(plan.weeks[0].slots.length, 8);
});

const REPEAT = { breakfast: 'week', lunch: 'pairs', dinner: 'daily' };
const count = (week, kind) => week.slots.filter(s => s.kind === kind).length;

test('makeMonth: each meal gets its own day groups; the snack follows the finest of them', () => {
  const week = makeMonth({ meals: ALL, repeat: REPEAT }, targets).weeks[0];
  assert.deepEqual(['breakfast', 'lunch', 'dinner', 'snack'].map(k => count(week, k)), [1, 4, 7, 7]);
  assert.deepEqual(week.slots.find(s => s.kind === 'breakfast').days, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.deepEqual(week.slots.filter(s => s.kind === 'dinner').map(s => s.id), ['w1-dinner-1', 'w1-dinner-2', 'w1-dinner-3', 'w1-dinner-4', 'w1-dinner-5', 'w1-dinner-6', 'w1-dinner-7']);
  assert.deepEqual(week.slots.slice(0, 5).map(s => s.id), ['w1-breakfast-1', 'w1-lunch-1', 'w1-snack-1', 'w1-dinner-1', 'w1-snack-2']);
  for (const day of DAYS) assert.deepEqual(mealsOn(week, day).map(s => s.kind).sort(), [...ALL].sort(), day);
  for (const s of week.slots) assert.equal(s.part, partOf(s.days[0]), s.id);
  assert.equal(week.slots.find(s => s.id === 'w1-dinner-3').part, 1);
});

test('makeMonth: the snack splits wherever any meal changes', () => {
  const week = makeMonth({ meals: ALL, repeat: { breakfast: 'halves', lunch: 'week', dinner: 'week' } }, targets).weeks[0];
  assert.deepEqual(week.slots.filter(s => s.kind === 'snack').map(s => s.days), [['Mon', 'Tue', 'Wed', 'Thu'], ['Fri', 'Sat', 'Sun']]);
  const all = makeMonth({ meals: ALL, repeat: { breakfast: 'week', lunch: 'week', dinner: 'week' } }, targets).weeks[0];
  assert.equal(all.slots.length, 4);
  assert.equal(count(makeMonth({ meals: ['lunch', 'dinner'], repeat: REPEAT }, targets).weeks[0], 'snack'), 0);
});

test('slots do not share objects (filling one leaves the others empty)', () => {
  const plan = makeMonth({ meals: ALL }, targets);
  plan.weeks[0].slots[0].budget.kcal = 1;
  plan.weeks[0].slots[0].days.push('X');
  assert.equal(plan.weeks[1].slots[0].budget.kcal, 475);
  assert.deepEqual(plan.weeks[1].slots[0].days, ['Mon', 'Tue']);
});

const fillWith = (kcal, protein, sodium = 0) => ({ type: 'plate', items: [{ fdcId: 1, name: 'x', grams: 100 }], macros: { kcal, protein, carbs: 0, fat: 0, fiber: 0, sodium }, warnings: [] });

test('dayTotals: a two-day slot counts on both days, Sun only on Sun', () => {
  const plan = makeMonth({ meals: ['lunch', 'dinner'] }, targets);
  const slot = id => findSlot(plan, id).slot;
  slot('w1-lunch-1').fill = fillWith(600, 40, 500);
  slot('w1-dinner-1').fill = fillWith(700, 45, 600);
  slot('w1-dinner-4').fill = fillWith(650, 50, 300);
  const t = dayTotals(plan, 0);
  assert.deepEqual(t.Mon, { kcal: 1300, protein: 85, carbs: 0, fat: 0, sodium: 1100 });
  assert.deepEqual(t.Tue, t.Mon);
  assert.equal(t.Wed.kcal, 0);
  assert.equal(t.Sun.kcal, 650);
  assert.deepEqual(Object.keys(t), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
});

test('findSlot, filledSlots and fillFdcIds', () => {
  const plan = makeMonth({ meals: ALL }, targets);
  const found = findSlot(plan, 'w3-dinner-2');
  assert.equal(found.weekIndex, 2);
  assert.equal(found.week, plan.weeks[2]);
  assert.equal(findSlot(plan, 'w9-lunch-9'), null);
  const lunch = findSlot(plan, 'w2-lunch-3');
  assert.deepEqual([lunch.weekIndex, lunch.slot.days], [1, ['Fri', 'Sat']]);
  found.slot.fill = recipeFill({ recipeId: 'r1', title: 'T', portion: 1, macros: { kcal: 600 }, perServing: { kcal: 600 }, macroSource: 'usda', fdcIds: [5, 6], names: ['kale'] });
  assert.deepEqual(filledSlots(plan).map(f => f.slot.id), ['w3-dinner-2']);
  assert.deepEqual(fillFdcIds(found.slot.fill), [5, 6]);
  assert.deepEqual(fillFdcIds(fillWith(1, 1)), [1]);
  assert.deepEqual(fillFdcIds(null), []);
});

test('recipeFill keeps the candidate numbers and prep facts, not the search extras', () => {
  const f = recipeFill({ recipeId: 'r1', title: 'Tikka', portion: 1.25, macros: { kcal: 600 }, perServing: { kcal: 480 }, macroSource: 'estimate', fdcIds: [], names: [], warnings: ['Go light on the salt'], score: 0.9, line: 'x' });
  assert.deepEqual(f, { type: 'recipe', recipeId: 'r1', title: 'Tikka', portion: 1.25, macros: { kcal: 600 }, perServing: { kcal: 480 }, macroSource: 'estimate', fdcIds: [], names: [], ingredients: [], servings: null, equipment: [], effort: '', makeAhead: '', lines: [], warnings: ['Go light on the salt'] });
  const prep = recipeFill({ recipeId: 'r2', servings: 4, equipment: ['oven'], effort: '1 hour, 20 minutes hands-on', makeAhead: 'Keeps 4 days', lines: [{ name: 'chicken', fdcId: 1, grams: 600 }] });
  assert.deepEqual([prep.servings, prep.equipment, prep.effort, prep.makeAhead, prep.lines.length], [4, ['oven'], '1 hour, 20 minutes hands-on', 'Keeps 4 days', 1]);
});

test('makeMonth builds as many weeks as the profile asks for', () => {
  const { startState } = require('./helpers/graph-fixtures');
  for (const n of [1, 2, 3, 4]) assert.equal(startState({ intake: { weeks: n } }).plan.weeks.length, n);
  assert.equal(startState().plan.weeks.length, 4);
});
