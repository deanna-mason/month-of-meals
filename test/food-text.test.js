const test = require('node:test');
const assert = require('node:assert/strict');
const { foodText } = require('../lib/usda/food-text');
test('adds synonyms for known parts', () => {
  assert.match(foodText({ name: 'Coriander (cilantro) leaves, raw' }), /also:/);
  assert.equal(foodText({ name: 'Onions, raw' }), 'Onions, raw');
});
