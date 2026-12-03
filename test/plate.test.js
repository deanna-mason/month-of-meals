const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildPlate, closeGap, snackSets, snackFoodIds, resolveFoods, toFoodsToInclude, getFoodsByIds, defaultGrams } = require('../lib/plan/plate');
const SNACKS = require('../lib/plan/snacks.json');

// per-100 g numbers copied from data/foods.json
const food = (fdcId, name, per100, portions = []) => ({ fdcId, name, per100: { fiber: 0, sodium: 0, ...per100 }, portions });
const foods = {
  328841: food(328841, 'Cheese, cottage, lowfat, 2% milkfat', { kcal: 84, protein: 11, carbs: 4.3, fat: 2.3, sodium: 321 }, [{ amount: 1, unit: 'cup', grams: 220 }]),
  2346409: food(2346409, 'Strawberries, raw', { kcal: 32.7, protein: 0.6, carbs: 8, fat: 0.2, fiber: 2 }, [{ amount: 1, unit: 'cup', grams: 152 }]),
  170567: food(170567, 'Nuts, almonds', { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9, fiber: 12.5, sodium: 1 }),
  330137: food(330137, 'Yogurt, Greek, plain, nonfat', { kcal: 61, protein: 10.3, carbs: 3.6, fat: 0.4, sodium: 36 }, [{ amount: 1, unit: null, grams: 156 }]),
  2346411: food(2346411, 'Blueberries, raw', { kcal: 57.4, protein: 0.7, carbs: 14.6, fat: 0.3, fiber: 2.4 }),
  170187: food(170187, 'Nuts, walnuts, english', { kcal: 654, protein: 15.2, carbs: 13.7, fat: 65.2, fiber: 6.7, sodium: 2 }),
  173424: food(173424, 'Egg, whole, cooked, hard-boiled', { kcal: 155, protein: 12.6, carbs: 1.1, fat: 10.6, sodium: 124 }),
  171688: food(171688, 'Apples, raw, with skin', { kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2, fiber: 2.4, sodium: 1 }),
  171477: food(171477, 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', { kcal: 165, protein: 31, carbs: 0, fat: 3.6, sodium: 74 })
};

test('defaultGrams: the first portion per one unit, else 100 g', () => {
  assert.equal(defaultGrams({ portions: [{ amount: 2, grams: 33.9 }] }), 16.95);
  assert.equal(defaultGrams({ portions: [] }), 100);
  assert.equal(defaultGrams({}), 100);
});

test('given grams are kept and macros add up', () => {
  const p = buildPlate([{ fdcId: 171477, grams: 120 }, { fdcId: 2346409, grams: 150 }], { kcal: 300, protein: 30 }, foods);
  assert.equal(p.type, 'plate');
  assert.deepEqual(p.items, [{ fdcId: 171477, name: foods[171477].name, grams: 120 }, { fdcId: 2346409, name: 'Strawberries, raw', grams: 150 }]);
  assert.equal(p.macros.kcal, Math.round(1.2 * 165 + 1.5 * 32.7));  // 247
  assert.equal(p.macros.protein, 38.1);
  assert.deepEqual(p.warnings, []);
});

test('missing grams scale together so kcal lands near the budget, rounded to 5 g', () => {
  const p = buildPlate([{ fdcId: 328841 }, { fdcId: 2346409 }], { kcal: 250, protein: 20 }, foods);
  // defaults 220 g + 152 g = 234.5 kcal -> scale 1.066
  assert.deepEqual(p.items.map(i => i.grams), [235, 160]);
  assert.ok(Math.abs(p.macros.kcal - 250) <= 10);
});

test('fixed grams use up part of the budget; the rest scale into what is left', () => {
  const p = buildPlate([{ fdcId: 171477, grams: 100 }, { fdcId: 2346409 }], { kcal: 250, protein: 30 }, foods);
  assert.equal(p.items[0].grams, 100);
  assert.equal(p.items[1].grams, 260);   // (250 - 165) / 32.7 x 100 = 260
});

test('low protein gets a warning; unknown foods are left out with a warning', () => {
  const p = buildPlate([{ fdcId: 2346409 }, { fdcId: 999 }], { kcal: 200, protein: 20 }, foods);
  assert.deepEqual(p.items.map(i => i.fdcId), [2346409]);
  assert.deepEqual(p.warnings, ['Unknown food 999 left out', 'Low on protein']);
  const empty = buildPlate([{ fdcId: 999 }], { kcal: 200, protein: 0 }, foods);
  assert.deepEqual(empty.items, []);
  assert.equal(empty.macros.kcal, 0);
});

test('buildPlate drops a food the person must avoid, with a plain warning', () => {
  const hits = names => names.filter(n => /almond/i.test(n)).map(() => 'almond');
  const p = buildPlate([{ fdcId: 328841 }, { fdcId: 170567, grams: 30 }], { kcal: 250, protein: 20 }, foods, { hits });
  assert.deepEqual(p.items.map(i => i.fdcId), [328841]);
  assert.ok(p.warnings.includes('Nuts, almonds left out (allergy or dislike: almond)'));
});

test('closeGap uses the profile\'s own allergies when no hits are given', () => {
  const p = closeGap({ kcal: 250, protein: 20 }, foods, { profile: { allergies: ['tree nuts', 'dairy'] } });
  assert.deepEqual(p.items.map(i => i.fdcId), [173424, 171688]);
});

test('closeGap sizes the best default set to the remaining kcal and protein', () => {
  const p = closeGap({ kcal: 250, protein: 20 }, foods);
  assert.ok(Math.abs(p.macros.kcal - 250) <= 15);
  assert.ok(Math.abs(p.macros.protein - 20) <= 3);
  assert.equal(p.items.length, 3);
});

test('closeGap skips sets that hit an allergy', () => {
  const hits = names => names.filter(n => /almond|walnut/i.test(n));
  const p = closeGap({ kcal: 250, protein: 20 }, foods, { hits });
  assert.deepEqual(p.items.map(i => i.fdcId), [173424, 171688]);
});

test('closeGap tries the person\'s own foods first', () => {
  const p = closeGap({ kcal: 200, protein: 35 }, foods, { profile: { foodsToInclude: [{ text: 'rotisserie chicken', fdcId: 171477 }] } });
  assert.deepEqual(p.items.map(i => i.fdcId), [171477]);
  assert.equal(snackSets({ foodsToInclude: [{ text: 'x' }] }).length, SNACKS.sets.length);
});

test('closeGap: a full day still gets a small snack; missing foods mean no plate', () => {
  assert.ok(closeGap({ kcal: -80, protein: -5 }, foods).macros.kcal >= 90);
  assert.equal(closeGap({ kcal: 200, protein: 10 }, {}), null);
});

test('snackFoodIds lists the default foods and the person\'s own', () => {
  const ids = snackFoodIds({ foodsToInclude: [{ text: 'chicken', fdcId: 171477 }] });
  assert.equal(ids[0], 171477);
  assert.ok(ids.includes(328841));
  assert.equal(new Set(ids).size, ids.length);
});

test('resolveFoods: the top 5 re-ranked like Part 1, or null when none reach the score floor', async () => {
  const searchFoods = async (q, { limit }) => {
    assert.equal(limit, 5);
    if (q === 'kale') return [{ fdcId: 1, name: 'Kale, frozen, unprepared', group: 'Vegetables and Vegetable Products', score: 0.86 }, { fdcId: 323505, name: 'Kale, raw', group: 'Vegetables and Vegetable Products', score: 0.85 }];
    if (q === 'protein shake') return [{ fdcId: 1, name: 'Beverages, something', score: 0.71 }];
    return [];
  };
  assert.deepEqual(await resolveFoods(['kale', 'protein shake', 'zzz'], searchFoods, { pins: {}, nameMap: {} }), [
    { name: 'kale', fdcId: 323505, food: 'Kale, raw', score: 0.85 },
    { name: 'protein shake', fdcId: null, score: 0.71 },
    { name: 'zzz', fdcId: null, score: null }
  ]);
});

test('resolveFoods uses the pins and the recipe name map first, so anchors match recipe lines', async () => {
  const searchFoods = async () => { throw new Error('should not search'); };
  const pins = { spinach: 168462, skinless: null };
  const nameMap = { lime: { fdcId: 168155, score: 0.668, count: 505 }, junk: { fdcId: null } };
  assert.deepEqual(await resolveFoods(['Spinach', 'limes', 'junk', 'skinless'], searchFoods, { pins, nameMap }), [
    { name: 'Spinach', fdcId: 168462, food: null, score: 1 },
    { name: 'limes', fdcId: 168155, food: null, score: 0.834 },
    { name: 'junk', fdcId: null, food: null, score: null },
    { name: 'skinless', fdcId: null, food: null, score: null }
  ]);
});

test('toFoodsToInclude: resolved names -> profile entries', () => {
  assert.deepEqual(toFoodsToInclude([{ name: 'kale', fdcId: 323505, food: 'Kale, raw', score: 0.85 }, { name: 'zzz', fdcId: null, score: null }]), [
    { text: 'kale', fdcId: 323505, name: 'Kale, raw' },
    { text: 'zzz', fdcId: null, name: null }
  ]);
});

test('buildPlate: an unmatched name is named in the warning; the same food twice stays two items', () => {
  const p = buildPlate([{ fdcId: null, name: 'protein shake' }, { fdcId: 2346409, grams: 100 }, { fdcId: 2346409 }], { kcal: 200, protein: 0 }, foods);
  assert.deepEqual(p.warnings, ['protein shake left out (no matching food)']);
  assert.equal(p.items.length, 2);
  assert.equal(p.items[0].grams, 100);
  assert.ok(p.items[1].grams > 100);   // the flexible one fills the rest of the budget
});

test('getFoodsByIds asks once, without vectors, and keys by fdcId', async () => {
  let query, options;
  const collection = { find: (q, o) => { query = q; options = o; return { toArray: async () => [{ fdcId: 5, name: 'A' }] }; } };
  assert.deepEqual(await getFoodsByIds([5, 5, 6], collection), { 5: { fdcId: 5, name: 'A' } });
  assert.deepEqual(query, { fdcId: { $in: [5, 6] } });
  assert.equal(options.projection.embedding, undefined);
  assert.equal(options.projection.per100, 1);
});

// snacks.json pins ids by hand; when data/foods.json is here, check each id still has that name
const FOODS = path.join(__dirname, '..', 'data', 'foods.json');
test('snacks.json ids match data/foods.json names', { skip: !fs.existsSync(FOODS) && 'data/foods.json not built' }, () => {
  const byId = new Map(JSON.parse(fs.readFileSync(FOODS, 'utf8')).map(f => [f.fdcId, f.name]));
  for (const set of SNACKS.sets) for (const item of set.items) assert.equal(byId.get(item.fdcId), item.name, `${set.name}: ${item.fdcId}`);
});

const NAME_MAP = path.join(__dirname, '..', 'data', 'name-map.json');
test('real data: "spinach" and "lime" resolve to the foods the recipes use', { skip: !fs.existsSync(NAME_MAP) && 'data/name-map.json not built' }, async () => {
  const searchFoods = async () => { throw new Error('should not search'); };
  const ids = (await resolveFoods(['spinach', 'lime'], searchFoods)).map(r => r.fdcId);
  assert.deepEqual(ids, [168462, 168155]);
});

test('closeGap: a typed snack or snack set with a "less of" word is skipped while another fits; used when nothing else does', () => {
  const yogurt = { id: 'f-cup', name: 'Greek yogurt cup', serving: '1 cup', kcal: 200, protein: 20, use: { as: 'snack' } };
  const gap = { kcal: 200, protein: 20 };
  // the typed yogurt matches the gap exactly, so it wins with no "less of"
  assert.equal(closeGap(gap, foods, { profile: { myFoods: [yogurt] } }).foodId, 'f-cup');
  const less = closeGap(gap, foods, { profile: { myFoods: [yogurt], lessOf: ['yogurt'] } });
  assert.equal(less.type, 'plate');
  assert.ok(less.items.every(i => !/yogurt/i.test(i.name)), JSON.stringify(less.items));
  const onlyYogurt = Object.fromEntries([330137, 2346411, 170187].map(id => [id, foods[id]]));
  assert.equal(closeGap(gap, onlyYogurt, { profile: { myFoods: [yogurt], lessOf: ['yogurt'] } }).foodId, 'f-cup');
  assert.ok(closeGap(gap, onlyYogurt, { profile: { lessOf: ['yogurt'] } }).items.some(i => /Yogurt/.test(i.name)));
});

// snack variety: a week mixes its snacks instead of repeating the closest fit
const { fillSnacks } = require('../lib/plan/plate');
const { dishKey } = require('../lib/plan/dislikes');

test('closeGap: a snack the week already has gives way to another that fits nearly as well', () => {
  const gap = { kcal: 250, protein: 20 };
  const first = closeGap(gap, foods);
  const next = closeGap(gap, foods, { used: new Map([[dishKey(first), 1]]) });
  assert.notEqual(dishKey(next), dishKey(first));
  assert.ok(Math.abs(next.macros.protein - 20) <= Math.abs(first.macros.protein - 20) + 8);
});

test('closeGap: variety never picks a snack far from the protein needed', () => {
  // little protein needed: chicken and apple (about 26 g at 250 kcal) is far off, so used counts don't bring it in
  const gap = { kcal: 250, protein: 0 };
  const chicken = 'plate:171477+171688';
  const used = new Map(SNACKS.sets.map(s => [`plate:${[...new Set(s.items.map(i => i.fdcId))].sort((a, b) => a - b).join('+')}`, 5]));
  used.set(chicken, 0);
  assert.notEqual(dishKey(closeGap(gap, foods, { used })), chicken);
});

test('fillSnacks: a week of daily snacks with the same gap mixes several snacks; a refill counts the kept ones', () => {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const week = { slots: [
    { id: 'w1-dinner-1', kind: 'dinner', days, fill: { macros: { kcal: 1550, protein: 100 } } },
    ...days.map(d => ({ id: `w1-snack-${d}`, kind: 'snack', days: [d], fill: null }))] };
  fillSnacks(week, { targets: { kcal: 1800, protein: 120 }, profile: {}, foods });
  const keys = week.slots.filter(s => s.kind === 'snack').map(s => dishKey(s.fill));
  assert.ok(keys.every(Boolean));
  assert.ok(new Set(keys).size >= 3, `only ${new Set(keys).size} different snacks: ${keys.join(', ')}`);
  // redoing Monday alone doesn't land on a snack the rest of the week has more of than it needs
  fillSnacks(week, { targets: { kcal: 1800, protein: 120 }, profile: {}, foods, days: ['Mon'] });
  assert.ok(week.slots.find(s => s.id === 'w1-snack-Mon').fill);
});
