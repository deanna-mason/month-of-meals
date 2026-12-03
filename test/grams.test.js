const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLine } = require('../lib/ingredients/parse-line');
const { lineGrams, COUNT_DEFAULTS } = require('../lib/ingredients/grams');

const onion = { portions: [
  { amount: 1, unit: 'cup', kind: 'volume', label: 'cup, chopped', grams: 160 },
  { amount: 1, unit: 'tbsp', kind: 'volume', label: 'tbsp chopped', grams: 10 },
  { amount: 1, unit: 'medium', kind: 'count', label: 'medium (2-1/2" dia)', grams: 110 }
] };
const oil = { portions: [{ amount: 1, unit: 'tbsp', kind: 'volume', label: 'tbsp', grams: 13.5 }] };
const g = (line, food) => lineGrams(parseLine(line), food);

test('weights', () => { assert.equal(Math.round(g('2 pounds chicken thighs', null).grams), 907); });
test('alt weight wins over cups', () => { assert.equal(g('3 cups finely chopped onions, about 1-1/4 pounds', onion).how, 'alt-weight'); });
test('volume with same-unit portion', () => { assert.deepEqual(g('2 cups chopped onion', onion), { grams: 320, how: 'portion' }); });
test('volume converted from another volume portion', () => {
  const r = g('1/2 cup olive oil', oil);
  assert.equal(r.how, 'volume-from-portion');
  assert.ok(Math.abs(r.grams - 108) < 1);
});
test('count with size word', () => { assert.deepEqual(g('2 medium onions', onion), { grams: 220, how: 'count-portion' }); });
test('bare count uses first count portion', () => { assert.deepEqual(g('1 onion', onion), { grams: 110, how: 'count-portion' }); });
test('bare count prefers a medium portion over a large one listed first', () => {
  const big = { portions: [{ amount: 1, unit: 'large', kind: 'count', label: 'large', grams: 150 }, { amount: 1, unit: 'medium', kind: 'count', label: 'medium (2-1/2" dia)', grams: 110 }] };
  assert.deepEqual(g('1 onion', big), { grams: 110, how: 'count-portion' });
});
test('containers weigh the container, not one item', () => {
  assert.deepEqual(g('1 can diced tomatoes', { portions: [] }), { grams: 400, how: 'count-default' });
  assert.deepEqual(g('1 head garlic', { portions: [] }), { grams: 40, how: 'count-default' });
});
test('count default when the food has no usable portion', () => { assert.deepEqual(g('3 cloves garlic', { portions: [] }), { grams: 9, how: 'count-default' }); });
test('paren can weight', () => { assert.equal(g('2 (14.5-ounce) cans tomatoes', null).grams, 822); });
test('to taste is zero', () => { assert.deepEqual(g('salt to taste', null), { grams: 0, how: 'to-taste' }); });
test('unresolvable is null, never NaN', () => {
  assert.deepEqual(g('1 cup mystery', null), { grams: null, how: null });
  assert.deepEqual(g('some parsley', null), { grams: null, how: null });
});

test('bay leaves count as leaves', () => {
  const bay = { portions: [{ amount: 1, unit: 'tsp', kind: 'volume', label: 'tsp, crumbled', grams: 0.6 }] };
  assert.deepEqual(g('2 bay leaves', bay), { grams: 0.4, how: 'count-default' });
});
test('egg yolks, egg whites and cinnamon sticks have count defaults', () => {
  assert.deepEqual(g('2 large egg yolks', { portions: [] }), { grams: 34, how: 'count-default' });
  assert.deepEqual(g('3 egg whites', { portions: [] }), { grams: 99, how: 'count-default' });
  assert.deepEqual(g('1 cinnamon stick', { portions: [] }), { grams: 3, how: 'count-default' });
});
test('a size word with no matching portion falls back to the first count portion', () => {
  const eggplant = { portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup, cubes', grams: 82 }, { amount: 1, unit: null, kind: null, label: 'eggplant, unpeeled (approx 1-1/4 lb)', grams: 548 }] };
  assert.deepEqual(g('1 medium eggplant', eggplant), { grams: 548, how: 'count-portion' });
});
test('a cup portion whose label matches the line wins over the first cup portion', () => {
  const almonds = { portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup, whole', grams: 143 }, { amount: 1, unit: 'cup', kind: 'volume', label: 'cup, sliced', grams: 92 }] };
  assert.deepEqual(g('1 cup sliced almonds', almonds), { grams: 92, how: 'portion' });
  assert.deepEqual(g('1 cup almonds', almonds), { grams: 143, how: 'portion' });
});

test('"N ounces each" after the name is qty x per-item weight', () => {
  assert.deepEqual(g('4 skinless striped bass fillets (6 ounces each)', { portions: [] }), { grams: 680, how: 'paren' });
  assert.deepEqual(g('4 boneless, skinless chicken breasts (6 to 8 ounces each)', { portions: [] }), { grams: 792, how: 'paren' });
});
test('filet has a count default', () => {
  assert.equal(COUNT_DEFAULTS.filet, 150);
  assert.deepEqual(g('4 Tilapia filets', { portions: [] }), { grams: 600, how: 'count-default' });
});

test('MINOR1: a cup of canned tomatoes matched to a fresh tomato weighs 240 g, not the fresh cup', () => {
  const tomato = { name: 'Tomatoes, red, ripe, raw', portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup cherry tomatoes', grams: 149 }] };
  assert.equal(g('2 cups crushed tomatoes', tomato).grams, 480);
  assert.equal(g('1 cup canned diced tomatoes', tomato).grams, 240);
  assert.equal(g('1 cup cherry tomatoes', tomato).grams, 149);
});
