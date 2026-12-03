const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeUnit, WEIGHT_G, VOLUME_ML } = require('../lib/units');

test('weights, volumes and counts normalize, case and plural insensitive', () => {
  assert.deepEqual(normalizeUnit('Pounds'), { kind: 'weight', unit: 'lb' });
  assert.deepEqual(normalizeUnit('oz.'), { kind: 'weight', unit: 'oz' });
  assert.deepEqual(normalizeUnit('Tablespoons'), { kind: 'volume', unit: 'tbsp' });
  assert.deepEqual(normalizeUnit('T'), { kind: 'volume', unit: 'tbsp' });
  assert.deepEqual(normalizeUnit('t'), { kind: 'volume', unit: 'tsp' });
  assert.deepEqual(normalizeUnit('cloves'), { kind: 'count', unit: 'clove' });
  assert.deepEqual(normalizeUnit('cans'), { kind: 'count', unit: 'can' });
  assert.deepEqual(normalizeUnit('tbsps'), { kind: 'volume', unit: 'tbsp' });
  assert.deepEqual(normalizeUnit('fl. oz.'), { kind: 'volume', unit: 'fl oz' });
  assert.equal(normalizeUnit('onions'), null);
});

// "1 T. flour", "1 t. thyme"
test('T. and t. keep their case meaning with a trailing period', () => {
  assert.deepEqual(normalizeUnit('T.'), { kind: 'volume', unit: 'tbsp' });
  assert.deepEqual(normalizeUnit('t.'), { kind: 'volume', unit: 'tsp' });
});

test('conversion tables', () => {
  assert.equal(WEIGHT_G.lb, 453.592);
  assert.equal(VOLUME_ML.cup, 236.588);
});

test('inherited object keys are not units', () => {
  assert.equal(normalizeUnit('constructor'), null);
  assert.equal(normalizeUnit('toString'), null);
  assert.equal(normalizeUnit('__proto__'), null);
});
