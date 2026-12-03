const test = require('node:test');
const assert = require('node:assert/strict');
const { pickFood, MIN_SCORE } = require('../lib/ingredients/match');
const f = (fdcId, name, group = 'Vegetables and Vegetable Products') => ({ fdcId, name, group });

test('prefers raw when the name does not say cooked', () => {
  const got = pickFood('onions', [{ food: f(1, 'Onions, cooked, boiled, drained, without salt'), score: 0.80 }, { food: f(2, 'Onions, raw'), score: 0.79 }]);
  assert.equal(got.fdcId, 2);
});
test('keeps cooked when the name says cooked', () => {
  const got = pickFood('cooked rice', [{ food: f(1, 'Rice, white, long-grain, regular, cooked'), score: 0.80 }, { food: f(2, 'Rice, white, long-grain, regular, raw'), score: 0.79 }]);
  assert.equal(got.fdcId, 1);
});
test('penalizes fast food and baby food groups', () => {
  const got = pickFood('chicken', [{ food: f(1, 'Fast foods, chicken', 'Fast Foods'), score: 0.82 }, { food: f(2, 'Chicken, broilers or fryers, meat only, raw', 'Poultry Products'), score: 0.80 }]);
  assert.equal(got.fdcId, 2);
});
test('chicken skin on its own only when the name asks for skin', () => {
  const P = 'Poultry Products';
  const top = [{ food: f(1, 'Chicken, broilers or fryers, skin only, cooked, roasted', P), score: 0.884 }, { food: f(2, 'Chicken, broilers or fryers, meat only, cooked, roasted', P), score: 0.880 }];
  assert.equal(pickFood('roasted chicken', top).fdcId, 2);
  assert.equal(pickFood('roasted chicken skin', top).fdcId, 1);
});
test('skinless never picks meat and skin', () => {
  const P = 'Poultry Products';
  const top = [{ food: f(1, 'Chicken, broilers or fryers, thigh, meat and skin, raw', P), score: 0.859 }, { food: f(2, 'Chicken, broilers or fryers, thigh, meat only, cooked, roasted', P), score: 0.861 }];
  assert.equal(pickFood('skinless chicken thighs', top).fdcId, 2);
  // without "skinless", raw still wins
  assert.equal(pickFood('chicken thighs', top).fdcId, 1);
});
test('below the minimum score is no match', () => {
  assert.equal(pickFood('of sauce', [{ food: f(1, 'Sauce, pasta'), score: MIN_SCORE - 0.01 }]), null);
  assert.equal(pickFood('', []), null);
});

// pins are fdcIds or null; junk names the matcher got wrong are forced to no match
test('pins.json holds fdcIds or null, and junk names are null', () => {
  const PINS = require('../lib/ingredients/pins.json');
  for (const [n, id] of Object.entries(PINS)) assert.ok(id === null || Number.isInteger(id), n);
  for (const junk of ['or', 'low-salt']) assert.equal(PINS[junk], null, junk);
});
