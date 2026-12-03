const test = require('node:test');
const assert = require('node:assert/strict');
const { loadFoodMatcher } = require('../lib/ingredients/food-matcher');

test('loadFoodMatcher maps a name to its food through the name map', () => {
  const foods = [{ fdcId: 1, name: 'Onions, raw' }, { fdcId: 2, name: 'Salt, table' }];
  const nameMap = { onion: { fdcId: 1, score: 0.8 }, frozen: { fdcId: null }, ghost: { fdcId: 99 } };
  const foodForName = loadFoodMatcher({ foods, nameMap });
  assert.equal(foodForName('onion').name, 'Onions, raw');
  assert.equal(foodForName('frozen'), null);
  assert.equal(foodForName('nothing'), null);
  assert.equal(foodForName('ghost'), null);
  assert.equal(foodForName('constructor'), null);
});
