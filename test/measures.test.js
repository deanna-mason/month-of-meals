const test = require('node:test');
const assert = require('node:assert/strict');
const { kitchenMeasure } = require('../lib/pages/measures');
const { friendly, fractionText } = require('../lib/units');

const oil = { name: 'Oil, olive', portions: [{ amount: 1, unit: 'tbsp', label: 'tbsp', grams: 15 }] };
const flour = { name: 'Wheat flour, white', portions: [{ amount: 1, unit: 'cup', label: 'cup', grams: 125 }] };
const salt = { name: 'Salt, table', portions: [{ amount: 1, unit: 'tsp', label: 'tsp', grams: 6 }] };
const egg = { name: 'Egg, whole, raw', portions: [{ amount: 1, unit: 'large', label: 'large', grams: 50 }, { amount: 1, unit: 'cup', label: 'cup', grams: 243 }] };
const garlic = { name: 'Garlic, raw', portions: [{ amount: 1, unit: 'clove', label: 'clove', grams: 3 }] };
const cheese = { name: 'Cheese, cheddar', portions: [{ amount: 1, unit: 'oz', label: 'oz', grams: 28.35 }] };

test('kitchenMeasure: the friendliest unit from the food\'s USDA portions', () => {
  assert.equal(kitchenMeasure(15, oil), '1 Tbsp');
  assert.equal(kitchenMeasure(120, flour), '1 cup');
  assert.equal(kitchenMeasure(40, flour), '⅓ cup');
  assert.equal(kitchenMeasure(190, flour), '1 ½ cups');
  assert.equal(kitchenMeasure(3, salt), '½ tsp');
  assert.equal(kitchenMeasure(40, { portions: [] }), '40 g');
  assert.equal(kitchenMeasure(40, undefined), '40 g');
  assert.equal(kitchenMeasure(150, egg), '3 large');
  assert.equal(kitchenMeasure(9, garlic), '3 cloves');
  assert.equal(kitchenMeasure(85, cheese), '3 oz');
  // a tablespoon portion gives teaspoons too: 5 g of oil is a teaspoon
  assert.equal(kitchenMeasure(5, oil), '1 tsp');
  // more than ¼ cup of oil is in cups: 4 Tbsp = ¼ cup
  assert.equal(kitchenMeasure(60, oil), '¼ cup');
});

test('friendly / fractionText: the nearest of ¼ ⅓ ½ ⅔ ¾ and whole numbers', () => {
  assert.equal(friendly(0.32), 1 / 3);
  assert.equal(friendly(0.96), 1);
  assert.equal(fractionText(1.5), '1 ½');
  assert.equal(fractionText(2 / 3), '⅔');
  assert.equal(fractionText(3), '3');
  assert.equal(fractionText(1.25), '1 ¼');
});

const real = require('./fixtures/measure-foods.json');
const mint = real[173475], basil = real[172232], parsley = real[170416], enoki = real[169382];
const canned = real[170051], salmon = real[171998], eggs = real[171287], realGarlic = real[1104647], onion = real[170000];

test('kitchenMeasure: leafy herbs are cups or spoons, never leaves or sprigs', () => {
  for (const [food, g] of [[mint, 60], [mint, 120], [basil, 30], [basil, 3], [parsley, 20], [parsley, 2], [parsley, 60]]) {
    const m = kitchenMeasure(g, food);
    assert.doesNotMatch(m, /leaf|leaves|sprig/, m);
    assert.match(m, /(cup|cups|Tbsp|tsp)$/, m);
  }
  assert.match(kitchenMeasure(60, parsley), /cup$/);
  assert.equal(kitchenMeasure(3.8, parsley), '1 Tbsp');
  assert.doesNotMatch(kitchenMeasure(265 * 0.3, mint), /leaves/);
});

test('kitchenMeasure: counts stay between ½ and 12 and never use odd fractions', () => {
  assert.equal(kitchenMeasure(9, realGarlic), '3 cloves');
  assert.equal(kitchenMeasure(6.67 * 50, eggs), '7 large');
  assert.equal(kitchenMeasure(0.5 * 110, onion), '½ medium');
  assert.equal(kitchenMeasure(75, eggs), '1 ½ large');
  // enoki "large" is 5 g: no count; canned tomatoes are not counted by size
  assert.doesNotMatch(kitchenMeasure(3.75 * 5, enoki), /large|medium/);
  assert.doesNotMatch(kitchenMeasure(25, enoki), /large|medium/);
  assert.doesNotMatch(kitchenMeasure(2.25 * 164, canned), /large/);
  // too many to count: weight or volume instead
  assert.equal(kitchenMeasure(40 * 50, eggs), '40 large');
  assert.doesNotMatch(kitchenMeasure(20 * 9, realGarlic), /clove/);
  for (let g = 1; g < 2000; g += 7) for (const f of [eggs, onion, salmon, realGarlic, enoki, canned, mint, basil, parsley]) {
    const m = kitchenMeasure(g, f);
    assert.doesNotMatch(m, /[⅓⅔¼¾] (large|medium|small|whole|fillet|breast|thigh|clove|piece)|^[⅓⅔¼¾] (large|medium|small|fillet)/, `${g} ${f.name}: ${m}`);
    assert.doesNotMatch(m, /leaf|leaves|sprig/, m);
  }
});

test('kitchenMeasure: a count is within 15% of the true grams, else a weight or volume', () => {
  const red = { name: 'Peppers, sweet, red, raw', portions: [{ amount: 1, unit: 'cup', label: 'cup, chopped', grams: 149 }, { amount: 1, unit: 'large', label: 'large', grams: 164 }, { amount: 1, unit: 'medium', label: 'medium', grams: 119 }, { amount: 1, unit: 'small', label: 'small', grams: 74 }] };
  const tomato = { name: 'Tomatoes, red, ripe, raw', portions: [{ amount: 1, unit: 'large', label: 'large', grams: 182 }, { amount: 1, unit: 'medium', label: 'medium', grams: 123 }, { amount: 1, unit: 'small', label: 'small', grams: 91 }] };
  // the size with the smallest error wins: 130 g is a medium tomato (123 g), not half a large one
  assert.equal(kitchenMeasure(130, tomato), '1 medium');
  assert.equal(kitchenMeasure(119, red), '1 medium');
  assert.equal(kitchenMeasure(75, red), '1 small');
  // 6 large eggs is 300 g; 12 is the most that is counted
  assert.equal(kitchenMeasure(300, eggs), '6 large');
  assert.equal(kitchenMeasure(14 * 50, eggs), '14 large');
  assert.equal(kitchenMeasure(12 * 50, eggs), '12 large');
  // 100 g of a pepper with only a large (164 g) is half a large (82 g) at best, 18% off: a volume instead
  assert.match(kitchenMeasure(100, { ...red, portions: [red.portions[0], red.portions[1]] }), /cup$/);
  assert.match(kitchenMeasure(180, salmon), /oz$/);
  const cooked = { name: 'Chicken, cooked, dry heat', portions: [{ amount: 1, unit: 'large', label: 'large', grams: 100 }] };
  assert.equal(kitchenMeasure(200, cooked), '2 large');
  // pounds from 16 oz, in quarters
  const cheddar = { name: 'Cheese', portions: [{ amount: 1, unit: 'oz', label: 'oz', grams: 28.35 }] };
  assert.equal(kitchenMeasure(24 * 28.3495, cheddar), '1 ½ lb');
  assert.equal(kitchenMeasure(15 * 28.3495, cheddar), '15 oz');
  assert.equal(kitchenMeasure(16 * 28.3495, cheddar), '1 lb');
});

test('kitchenMeasure: no slices for foods that come in sizes; eggs are always counted', () => {
  // 8 slices of onion or tomato is a size count or a weight
  assert.doesNotMatch(kitchenMeasure(114, onion), /slice/);
  assert.doesNotMatch(kitchenMeasure(149, real[170051]), /slice/);
  assert.doesNotMatch(kitchenMeasure(200, { name: 'Tomatoes, red, ripe, raw', portions: [{ amount: 1, unit: 'large', label: 'large', grams: 182 }, { amount: 1, unit: 'slice', label: 'slice', grams: 20 }] }), /slice/);
  const bread = { name: 'Bread, white', portions: [{ amount: 1, unit: 'slice', label: 'slice', grams: 25 }] };
  assert.equal(kitchenMeasure(75, bread), '3 slices');
  // eggs: any number, never a cup
  for (const g of [50, 300, 650, 1000, 2500]) assert.match(kitchenMeasure(g, eggs), /^\d+ large$/, String(g));
  assert.equal(kitchenMeasure(25, eggs), '½ large');
});

// a spoon or cup amount is within 15% of the true grams when a kitchen measure can say it
test('kitchenMeasure: volumes too are within 15% of the true grams, else a smaller spoon', () => {
  const feta = { name: 'Cheese, feta', portions: [{ amount: 1, unit: 'cup', label: 'cup, crumbled', grams: 150 }, { amount: 1, unit: 'oz', label: 'oz', grams: 28.35 }] };
  const pepper = { name: 'Spices, pepper, black', portions: [{ amount: 1, unit: 'tsp', label: 'tsp, ground', grams: 2.3 }] };
  // 62.5 g feta is 0.42 cup: ⅓ cup is 20% low and ½ cup 20% high; 6 ½ Tbsp is 2.5% off
  assert.equal(kitchenMeasure(62.5, feta), '6 ½ Tbsp');
  // ⅛ tsp is a real spoon: 0.3 g of pepper is not "¼ tsp" (+53%)
  assert.equal(kitchenMeasure(0.3, pepper), '⅛ tsp');
  assert.equal(kitchenMeasure(0.1, pepper), 'a pinch');
  assert.equal(kitchenMeasure(150, feta), '1 cup');
  assert.equal(kitchenMeasure(50, feta), '⅓ cup');
  assert.equal(kitchenMeasure(1.15, pepper), '½ tsp');
  // a sweep: from a teaspoon up, every volume is within 15%
  const oilT = { name: 'Oil, olive', portions: [{ amount: 1, unit: 'tbsp', label: 'tbsp', grams: 13.5 }] };
  const ml = { tsp: 4.92892, Tbsp: 14.7868, cup: 236.588, cups: 236.588 };
  const FR = { '¼': 0.25, '⅓': 1 / 3, '½': 0.5, '⅔': 2 / 3, '¾': 0.75, '⅛': 0.125 };
  const valueOf = t => t.split(' ').slice(0, -1).reduce((a, x) => a + (FR[x] ?? Number(x)), 0) * ml[t.split(' ').at(-1)];
  for (let g = 13.5 / 3; g < 1200; g *= 1.03) {
    const m = kitchenMeasure(g, oilT);
    const shown = valueOf(m) * 13.5 / ml.Tbsp;
    assert.ok(Math.abs(shown - g) / g <= 0.15, `${g.toFixed(2)} g -> ${m}`);
  }
});

// MINOR1: fish and seafood with no oz portion read in ounces or pounds, like other card meats
test('kitchenMeasure: fish and seafood without an oz portion read in ounces, then pounds', () => {
  const pollock = { name: 'Fish, pollock, raw', portions: [{ amount: 1, unit: 'fillet', kind: 'count', label: 'fillet', grams: 177 }] };
  const shrimp = { name: 'Crustaceans, shrimp, raw', portions: [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 7 }] };
  assert.equal(kitchenMeasure(425, pollock), '15 oz');
  assert.equal(kitchenMeasure(900, pollock), '2 lb');
  assert.equal(kitchenMeasure(340, { ...pollock, portions: [] }), '12 oz');
  assert.equal(kitchenMeasure(454, shrimp), '1 lb');
  // Alaska Native entries are named for the fish alone
  assert.equal(kitchenMeasure(170, { name: 'Salmon, red (sockeye), filets with skin, smoked (Alaska Native)', portions: [{ amount: 1, unit: 'fillet', kind: 'count', label: 'fillet', grams: 200 }] }), '6 oz');
  // other foods with no oz portion still go by grams
  assert.equal(kitchenMeasure(425, { name: 'Tofu, raw', portions: [{ amount: 1, unit: 'piece', kind: 'count', label: 'piece', grams: 81 }] }), '425 g');
});

// MINOR1: canned tomatoes matched to a fresh tomato use a canned cup (about 240 g), not the fresh cherry-tomato cup
test('kitchenMeasure: canned tomatoes read in cups at 240 g, fresh tomatoes keep their own cup', () => {
  const fresh = { name: 'Tomatoes, red, ripe, raw, year round average', portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup cherry tomatoes', grams: 149 }, { amount: 1, unit: 'medium', kind: 'count', label: 'medium', grams: 123 }] };
  assert.equal(kitchenMeasure(240, fresh, '1 15-ounce can crushed tomatoes'), '1 cup');
  assert.equal(kitchenMeasure(120, fresh, '1 cup canned diced tomatoes'), '½ cup');
  assert.equal(kitchenMeasure(149, fresh, '1 cup cherry tomatoes'), '1 cup');
  assert.equal(kitchenMeasure(120, fresh, '4 large tomatoes, chopped; canned are also fine'), '1 medium');
});

// MINOR1 fix round: the USDA food group tells fish from other foods, whatever the name starts with
test('kitchenMeasure: a Finfish and Shellfish food reads in ounces by its group', () => {
  const part = [{ amount: 1, unit: 'fillet', kind: 'count', label: 'fillet', grams: 150 }];
  for (const name of ['Tuna, light, canned in water', 'Mackerel, Atlantic, raw', 'Cod, Atlantic, raw', 'Shrimp, raw', 'Scallop, raw', 'Crab, blue, raw'])
    assert.equal(kitchenMeasure(340, { name, group: 'Finfish and Shellfish Products', portions: part }), '12 oz', name);
  // the same name in another group, and no group, are grams
  assert.equal(kitchenMeasure(340, { name: 'Soup, clam chowder', group: 'Soups, Sauces, and Gravies', portions: part }), '340 g');
  // no group on the line: the name decides
  for (const name of ['Tuna, raw', 'Mackerel, raw', 'Trout, raw', 'Cod, raw', 'Halibut, raw', 'Tilapia, raw', 'Snapper, raw', 'Sardines, raw', 'Anchovy, raw', 'Shrimp, raw', 'Scallop, raw', 'Crab, raw'])
    assert.equal(kitchenMeasure(340, { name, portions: part }), '12 oz', name);
});
