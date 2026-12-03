const test = require('node:test');
const assert = require('node:assert/strict');
const { shoppingList, countUnit, storeUnit } = require('../lib/plan/shopping');
const { startState } = require('./helpers/graph-fixtures');

const FOODS = {
  1: { name: 'Chicken, raw', group: 'Poultry Products', portions: [{ amount: 1, unit: 'breast', kind: 'count', label: 'breast', grams: 200 }] },
  2: { name: 'Rice, white, raw', group: 'Cereal Grains and Pasta', portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup', grams: 185 }] },
  3: { name: 'Spinach, raw', group: 'Vegetables and Vegetable Products', portions: [{ amount: 1, unit: 'bunch', kind: 'count', label: 'bunch', grams: 340 }] },
  4: { name: 'Oil, olive', group: 'Fats and Oils', portions: [] },
  5: { name: 'Basil, fresh', group: 'Spices and Herbs', portions: [] }
};
const STORAGE = {
  1: { fridge: { min: 1, max: 2 }, freezer: { min: 270, max: 270 }, pantry: null },
  2: { fridge: null, freezer: null, pantry: { min: 730, max: 730 } },
  3: { fridge: { min: 3, max: 7 }, freezer: null, pantry: null },
  4: { fridge: null, freezer: null, pantry: { min: 365, max: 365 } },
  5: { fridge: { min: 7, max: 10 }, freezer: null, pantry: null }
};

function month() {
  const { plan } = startState();
  // week 1 Mon+Tue dinner: a recipe for 4, eaten 1.5 servings a day for 2 days = 3 servings (3/4 of it)
  plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill = {
    type: 'recipe', title: 'Chicken And Rice', portion: 1.5, servings: 4, macros: {},
    lines: [{ name: 'chicken', fdcId: 1, grams: 800 }, { name: 'rice', fdcId: 2, grams: 400 }, { name: 'olive oil', fdcId: 4, grams: 20 }, { name: 'basil', fdcId: 5, grams: 10 }, { name: 'water', fdcId: null, grams: 500 }, { name: 'mystery spice', fdcId: null, grams: 8 }]
  };
  // week 2 Wed+Thu lunch: a plate with spinach, 2 days
  plan.weeks[1].slots.find(s => s.kind === 'lunch' && s.part === 1).fill = { type: 'plate', items: [{ fdcId: 3, name: 'Spinach, raw', grams: 100 }, { fdcId: 1, name: 'Chicken, raw', grams: 150 }], macros: {} };
  return plan;
}

test('shopping: amounts scale to the servings eaten; long keepers are monthly, short ones weekly, oils and dried herbs are staples', () => {
  const list = shoppingList(month(), { foods: FOODS, storage: STORAGE });
  // basil keeps 10 days and is only used in week 1, so it's bought with the first shop
  assert.deepEqual(list.monthly.map(r => [r.name, r.grams]), [['Basil, fresh', 10], ['Rice, white, raw', 300]]);
  assert.deepEqual(list.staples.map(r => r.name), ['Oil, olive']);
  // chicken: 800 x 3/4 = 600 g in week 1; 150 x 2 = 300 g in week 2
  assert.deepEqual(list.weeks.map(w => w.fresh.map(r => [r.name, r.grams])), [
    [['Chicken, raw', 600]],
    [['Chicken, raw', 300], ['Spinach, raw', 200]],
    [], []
  ]);
  const chicken = list.weeks[0].fresh.find(r => r.fdcId === 1);
  assert.equal(chicken.count, '3 breasts');
  assert.equal(chicken.lb, 1.3);
  assert.match(chicken.note, /Keeps 2 days: buy it for the day it's cooked, or freeze it on arrival/i);
  assert.deepEqual(chicken.uses, ['Chicken And Rice (Mon+Tue dinner)']);
  // water is left out; a line with no USDA match is listed to check
  assert.deepEqual(list.check, [{ name: 'mystery spice', grams: 10, uses: ['Chicken And Rice (Mon+Tue dinner)'] }]);
});

test('countUnit: a USDA count portion when there is one, rounded up to whole items, the unit plural past one', () => {
  assert.equal(countUnit(FOODS[3], 150), '1 bunch');
  assert.equal(countUnit(FOODS[3], 400), '2 bunches');
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'fillet', label: 'fillet', grams: 170 }] }, 255), '2 fillets');
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'head', label: 'head', grams: 900 }] }, 450), '1 head');
  // "medium whole (2-3/4\" dia)" is just "medium"
  assert.equal(countUnit({ portions: [{ amount: 1, unit: null, label: 'medium whole (2-3/4" dia)', grams: 182 }] }, 455), '3 medium');
  assert.equal(countUnit(FOODS[3], 200), '1 bunch');
  // 23 small things (15 g each) go by weight, not counted out
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 15 }] }, 335), null);
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'leaf', kind: 'count', label: 'leaf', grams: 10 }] }, 335), null);
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'package', kind: 'count', label: 'package (10 oz)', grams: 284 }] }, 450), '2 packages (10 oz)');
  assert.equal(countUnit(FOODS[2], 300), null);
  // cups, slices and pieces aren't shopping units; long USDA labels are trimmed
  assert.equal(countUnit({ portions: [{ amount: 1, unit: 'cup', kind: 'count', label: 'cup, whole', grams: 143 }] }, 200), null);
  assert.equal(countUnit({ portions: [{ amount: 1, unit: null, kind: null, label: 'medium (approx 2-3/4" long, 2-1/2" dia)', grams: 119 }] }, 300), '3 medium');
  assert.equal(countUnit(undefined, 300), null);
});

test('shopping: lines with no amount are listed to check; cooked entries are bought raw; monthly only if it keeps to its last use', () => {
  const plan = month();
  const dinner = plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill;
  dinner.lines.push({ name: 'salmon fillets', fdcId: 6, grams: null });
  // week 4: a cooked-chicken plate, and lemons that keep 3 weeks (bought before week 1, they'd be 4 weeks old)
  plan.weeks[3].slots.find(s => s.kind === 'lunch' && s.part === 0).fill = { type: 'plate', items: [{ fdcId: 7, name: 'chicken', grams: 142 }, { fdcId: 8, name: 'lemons', grams: 50 }], macros: {} };
  const foods = { ...FOODS, 6: { name: 'Fish, salmon, raw', group: 'Finfish and Shellfish Products', portions: [] }, 7: { name: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', group: 'Poultry Products', portions: [] }, 8: { name: 'Lemons, raw', group: 'Fruits and Fruit Juices', portions: [] } };
  const storage = { ...STORAGE, 7: { fridge: { min: 1, max: 2 }, freezer: null, pantry: null }, 8: { fridge: { min: 21, max: 21 }, freezer: null, pantry: null } };
  const list = shoppingList(plan, { foods, storage });
  assert.ok(list.check.some(c => c.name === 'salmon fillets' && c.grams === null));
  const week4 = list.weeks[3].fresh;
  // 142 g cooked x 2 days = 284 g cooked = 400 g raw (yield 0.71)
  const chicken = week4.find(r => r.fdcId === 7);
  assert.equal(chicken.grams, 400);
  // the cooked weight in store units too: 300 g is 11 oz
  assert.match(chicken.note, /^11 oz cooked/);
  assert.equal(chicken.store, '15 oz');
  assert.ok(week4.some(r => r.fdcId === 8), 'lemons go on week 4\'s list');
  assert.ok(!list.monthly.some(r => r.fdcId === 8));
});

test('shopping: a 2-week plan has 2 weekly lists', () => {
  const { plan } = startState({ intake: { weeks: 2 } });
  plan.weeks[1].slots.find(s => s.kind === 'lunch' && s.part === 1).fill = { type: 'plate', items: [{ fdcId: 3, name: 'Spinach, raw', grams: 100 }], macros: {} };
  const list = shoppingList(plan, { foods: FOODS, storage: STORAGE });
  assert.equal(list.weeks.length, 2);
  assert.ok(list.weeks[1].fresh.length + list.monthly.length > 0);
});

test('storeUnit: a count portion, else oz under a pound, else pounds to the quarter; produce counts are whole', () => {
  assert.equal(storeUnit(FOODS[1], 600), '3 breasts');
  assert.equal(storeUnit(FOODS[1], 250), '2 breasts');
  // no float overshoot: exactly 1 ¼ lb is 1 ¼ lb
  assert.equal(storeUnit(undefined, 453.592 * 1.25), '1 ¼ lb');
  assert.equal(storeUnit(FOODS[2], 300), '11 oz');
  assert.equal(storeUnit(FOODS[2], 450), '1 lb');
  assert.equal(storeUnit(FOODS[2], 520), '1 ¼ lb');
  assert.equal(storeUnit(FOODS[2], 1000), '2 ¼ lb');
  assert.equal(storeUnit(undefined, 40), '2 oz');
  assert.equal(storeUnit(FOODS[3], 150), '1 bunch');
  assert.equal(storeUnit({ group: 'Fruits and Fruit Juices', portions: [{ amount: 1, unit: 'medium', label: 'medium', grams: 180 }] }, 400), '3 medium');
});

test('shopping: every row carries its store unit', () => {
  const list = shoppingList(month(), { foods: FOODS, storage: STORAGE });
  for (const r of [...list.monthly, ...list.staples, ...list.weeks.flatMap(w => w.fresh)]) assert.ok(r.store && !/\bg\b/.test(r.store), JSON.stringify(r));
});
