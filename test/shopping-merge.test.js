// One food = one line, in a shopper's words: the cases from the live run (plan f23bf062), with the real USDA foods.
const test = require('node:test');
const assert = require('node:assert/strict');
const { shoppingList, countUnit, storeUnit } = require('../lib/plan/shopping');
const { shopName } = require('../lib/plan/shop-names');
const { startState } = require('./helpers/graph-fixtures');

const F = (name, group, portions) => ({ name, group, portions });
const FOODS = {
  171287: F('Egg, whole, raw, fresh', 'Dairy and Egg Products', [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 50 }, { amount: 1, unit: 'medium', kind: 'count', label: 'medium', grams: 44 }]),
  747997: F('Eggs, Grade A, Large, egg white', 'Dairy and Egg Products', [{ amount: 1, unit: null, kind: null, label: 'white', grams: 34 }]),
  173424: F('Egg, whole, cooked, hard-boiled', 'Dairy and Egg Products', [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 50 }]),
  2258587: F('Carrots, baby, raw', 'Vegetables and Vegetable Products', [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 15 }, { amount: 1, unit: 'medium', kind: 'count', label: 'medium', grams: 10 }]),
  169302: F('Water convolvulus, cooked, boiled, drained, without salt', 'Vegetables and Vegetable Products', [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup, chopped', grams: 98 }]),
  167723: F('Alcoholic beverage, rice (sake)', 'Beverages', []),
  173201: F('Alcoholic beverage, wine, table, white, Sauvignon Blanc', 'Beverages', []),
  168277: F('Pork, cured, bacon, unprepared', 'Pork Products', [{ amount: 1, unit: 'package', kind: 'count', label: 'package', grams: 442 }]),
  168877: F('Rice, white, long-grain, regular, raw, enriched', 'Cereal Grains and Pasta', [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup', grams: 185 }]),
  169756: F('Rice, white, long-grain, regular, raw, unenriched', 'Cereal Grains and Pasta', [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup', grams: 185 }]),
  171052: F('Chicken, broilers or fryers, meat only, raw', 'Poultry Products', []),
  171054: F('Chicken, broilers or fryers, meat only, cooked, roasted', 'Poultry Products', [])
};
const STORAGE = {
  171287: { fridge: { min: 21, max: 35 }, freezer: null, pantry: null },
  747997: { fridge: { min: 2, max: 4 }, freezer: { min: 360, max: 360 }, pantry: null },
  173424: { fridge: { min: 7, max: 7 }, freezer: null, pantry: null },
  2258587: { fridge: { min: 28, max: 28 }, freezer: null, pantry: { min: 4, max: 4 } },
  168277: { fridge: { min: 3, max: 5 }, freezer: { min: 120, max: 360 }, pantry: null },
  168877: { fridge: null, freezer: null, pantry: { min: 730, max: 730 } },
  169756: { fridge: null, freezer: null, pantry: { min: 730, max: 730 } },
  171052: { fridge: { min: 1, max: 2 }, freezer: { min: 360, max: 360 }, pantry: null },
  171054: { fridge: { min: 3, max: 4 }, freezer: { min: 120, max: 120 }, pantry: null }
};

// lines are for a whole recipe of 1 serving eaten 1 portion on 1 day (scale 1), so grams go to the list as they are
function plan() {
  const { plan: p } = startState();
  const slots = p.weeks[0].slots;
  const recipe = (kind, part, lines) => { slots.find(s => s.kind === kind && s.part === part).fill = { type: 'recipe', title: `${kind} ${part}`, portion: 1 / 2, servings: 1, macros: {}, lines }; };
  // week 1: egg whites (fresh, keeps 4 days) and whole eggs (keeps 35) were two lines: "Eggs 6 oz" and "Egg, whole… 27 medium"
  recipe('breakfast', 0, [{ name: 'egg whites', fdcId: 747997, grams: 150 }, { name: 'eggs', fdcId: 171287, grams: 300 }]);
  recipe('lunch', 0, [{ name: 'boil', fdcId: 169302, grams: 150 }, { name: 'asian rice wine', fdcId: 167723, grams: 5 }, { name: 'bacon', fdcId: 168277, grams: 40 }]);
  recipe('dinner', 0, [{ name: 'white rice', fdcId: 168877, grams: 200 }, { name: 'long-grain white rice', fdcId: 169756, grams: 175 }, { name: 'chicken', fdcId: 171052, grams: 500 }, { name: 'leftover roast chicken meat', fdcId: 171054, grams: 142 }]);
  // a plate: USDA names are its line names
  slots.find(s => s.kind === 'snack' && s.part === 0).fill = { type: 'plate', macros: {}, items: [{ fdcId: 2258587, name: 'Carrots, baby, raw', grams: 412.5 }, { fdcId: 173424, name: 'Egg, whole, cooked, hard-boiled', grams: 50 }] };
  return p;
}
const rows = list => [...list.monthly, ...list.staples, ...list.weeks.flatMap(w => w.fresh)];

test('shopping: eggs, egg whites and hard-boiled eggs are one "Eggs" line, bought once (whole eggs keep 35 days)', () => {
  const list = shoppingList(plan(), { foods: FOODS, storage: STORAGE });
  const eggs = rows(list).filter(r => /egg/i.test(r.shopName));
  assert.equal(eggs.length, 1, JSON.stringify(eggs.map(r => [r.shopName, r.store])));
  assert.equal(eggs[0].shopName, 'Eggs');
  assert.equal(eggs[0].fdcId, 171287);
  assert.ok(list.monthly.includes(eggs[0]));
  // 300 g whole + 150 g of whites (34 g from a 50 g egg) + 100 g hard-boiled (2 days) = 300 + 221 + 100 = 621 g
  assert.equal(eggs[0].grams, 625);
});

test('shopping: the same food under two USDA ids is one line; cooked and raw chicken are one raw buy', () => {
  const list = shoppingList(plan(), { foods: FOODS, storage: STORAGE });
  const rice = rows(list).filter(r => /rice/i.test(r.name) && !/wine/i.test(r.shopName));
  assert.equal(rice.length, 1);
  assert.equal(rice[0].grams, 375);
  const chicken = rows(list).filter(r => /^Chicken/.test(r.name));
  assert.equal(chicken.length, 1);
  // 142 g roasted at yield 0.71 is 200 g raw, plus 500 g raw
  assert.equal(chicken[0].grams, 700);
  assert.equal(chicken[0].fdcId, 171052);
  assert.match(chicken[0].note, /cooked/);
});

test('shopping: plain names, from the recipe\'s own words or a cleaned USDA name; "boil" is no name', () => {
  const list = shoppingList(plan(), { foods: FOODS, storage: STORAGE });
  const names = rows(list).map(r => r.shopName);
  assert.ok(names.includes('Water spinach'), names.join(' | '));
  assert.ok(names.includes('Asian rice wine'), names.join(' | '));
  assert.ok(names.includes('Bacon'), names.join(' | '));
  assert.ok(names.includes('Carrots, baby'), names.join(' | '));
  assert.ok(!names.some(n => /convolvulus|Alcoholic beverage|Pork, cured/i.test(n)), names.join(' | '));
});

test('shopName: leftovers the recipe words can\'t name', () => {
  assert.equal(shopName(FOODS[169302], ['boil']), 'Water spinach');
  assert.equal(shopName(FOODS[173201], []), 'White wine');
  assert.equal(shopName(FOODS[167723], []), 'Sake');
  assert.equal(shopName({ name: 'Alcoholic beverage, beer, light' }, []), 'Beer');
  assert.equal(shopName({ name: 'Alcoholic beverage, distilled, all (gin, rum, vodka, whiskey) 80 proof' }, []), 'Wine or spirits: check the recipe');
  assert.equal(shopName(FOODS[168277], []), 'Bacon');
  assert.equal(shopName({ name: 'Pork, cured, ham, boneless, regular, roasted' }, []), 'Ham');
  assert.equal(shopName({ name: 'Pork, cured, salt pork, raw' }, []), 'Cured pork');
  // the recipe's own words when they agree ("cilantro" and "fresh cilantro"), else the USDA name cleaned
  assert.equal(shopName({ name: 'Coriander (cilantro) leaves, raw' }, ['cilantro', 'fresh cilantro']), 'Cilantro');
  assert.equal(shopName({ name: 'Onions, raw' }, ['red onion', 'white onion']), 'Onions');
  // the plural when the recipes write it both ways; USDA's "made from…" is not part of a name
  assert.equal(shopName({ name: 'Carrots, raw' }, ['carrot', 'carrot', 'carrots']), 'Carrots');
  assert.equal(shopName({ name: 'Soy sauce made from soy and wheat (shoyu)' }, ['soy sauce', 'shaoxing wine']), 'Soy sauce');
  assert.equal(shopName({ name: 'Sugars, granulated' }, []), 'Sugar');
  // half-parsed words are no name: "fresh squeezed juice from", "tablepsoons juice from"
  assert.equal(shopName({ name: 'Orange juice, raw (Includes foods for USDA\'s Food Distribution Program)' }, ['fresh squeezed juice from', 'tablepsoons juice from']), 'Orange juice');
});

test('shopping: small items needed by the dozen go by weight: 55 baby carrots are 2 lb, not "55 large"', () => {
  const list = shoppingList(plan(), { foods: FOODS, storage: STORAGE });
  const carrots = rows(list).find(r => r.fdcId === 2258587);
  assert.equal(carrots.store, '2 lb');
  assert.equal(countUnit(FOODS[2258587], 825), null);
  // a few small ones are still counted
  assert.equal(countUnit(FOODS[2258587], 100), '7 large');
});

test('print: the list prints the plain names; a list saved before them is cleaned the same way', () => {
  const { shoppingSheets } = require('../lib/pages/shop-pages');
  const fresh = shoppingList(plan(), { foods: FOODS, storage: STORAGE });
  const html = shoppingSheets(fresh, FOODS).flatMap(s => s.cols.flat()).join('');
  assert.match(html, /Water spinach/);
  assert.match(html, /<span class="n">Eggs<\/span>/);
  assert.doesNotMatch(html, /convolvulus|Alcoholic|Pork, cured/);
  // the live run's saved rows, with no shopName
  const old = { monthly: [], staples: [], check: [], have: [], typed: [], counts: [3], weeks: [{ week: 0, fresh: [
    { fdcId: 169302, name: 'Water convolvulus, cooked, boiled, drained, without salt', grams: 150, store: '6 oz' },
    { fdcId: 167723, name: 'Alcoholic beverage, rice (sake)', grams: 5, store: '1 oz' },
    { fdcId: 168277, name: 'Pork, cured, bacon, unprepared', grams: 40, store: '1 package' }
  ] }] };
  const oldHtml = shoppingSheets(old, FOODS).flatMap(s => s.cols.flat()).join('');
  for (const n of ['Water spinach', 'Sake', 'Bacon']) assert.match(oldHtml, new RegExp(`<span class="n">${n}</span>`));
});

test('shopping: a pantry food is never bought as a part (egg whites with eggs on hand, lemon juice with lemons)', () => {
  const foods = { ...FOODS, 167746: F('Lemons, raw, without peel', 'Fruits and Fruit Juices', []), 167747: F('Lemon juice, raw', 'Fruits and Fruit Juices', []) };
  const p = plan();
  p.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill.lines.push({ name: 'lemon juice', fdcId: 167747, grams: 40 });
  const profile = { pantry: [{ text: 'eggs', fdcId: 171287 }, { text: 'lemons', fdcId: 167746 }, { text: 'rice', fdcId: 168877 }] };
  const list = shoppingList(p, { foods, storage: STORAGE, profile });
  const bought = rows(list).map(r => r.shopName);
  assert.ok(!bought.some(n => /egg|lemon/i.test(n)), bought.join(' | '));
  // the same buy under another id (unenriched rice) is on hand too
  assert.ok(!rows(list).some(r => /rice/i.test(r.name) && !/wine/i.test(r.shopName)), bought.join(' | '));
  assert.deepEqual(list.have.map(h => h.name).sort(), ['eggs', 'lemons', 'rice']);
});

test('shopping: eggs are counted in large, the size recipes weigh', () => {
  assert.equal(storeUnit(FOODS[171287], 1175), '24 large');
});

test('planShoppingList: the pantry\'s own foods are looked up, so pantry rice covers the plan\'s other rice id', async () => {
  const { planShoppingList } = require('../lib/plan/shopping');
  // a fake food service that returns only the ids asked for, like the real one
  const getFoods = async ids => Object.fromEntries(ids.filter(id => FOODS[id]).map(id => [id, FOODS[id]]));
  const p = plan();
  const dinner = p.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill;
  dinner.lines = dinner.lines.filter(l => l.fdcId !== 168877);
  const list = await planShoppingList(p, { pantry: [{ text: 'rice', fdcId: 168877 }] }, getFoods);
  assert.ok(!rows(list).some(r => r.fdcId === 169756), rows(list).map(r => r.shopName).join(' | '));
  assert.deepEqual(list.have.map(h => h.name), ['rice']);
});
