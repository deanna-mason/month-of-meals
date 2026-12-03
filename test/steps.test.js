const test = require('node:test');
const assert = require('node:assert/strict');
const { stripStepNumber, looksCutOff, shortUrl } = require('../lib/pages/steps');

test('leading step numbers are stripped in each form', () => {
  assert.equal(stripStepNumber('1. Chop the onion.'), 'Chop the onion.');
  assert.equal(stripStepNumber('2) Chop the onion.'), 'Chop the onion.');
  assert.equal(stripStepNumber('Step 3: Chop the onion.'), 'Chop the onion.');
  assert.equal(stripStepNumber('step 3 - Chop the onion.'), 'Chop the onion.');
  assert.equal(stripStepNumber('4 - Chop the onion.'), 'Chop the onion.');
  assert.equal(stripStepNumber('  12. Chop the onion.'), 'Chop the onion.');
});

test('numbers that belong to the text are kept', () => {
  for (const t of ['350°F oven, then bake.', '2 cups of flour go in first.', '1.5 cups of milk.', '3 to 4 minutes.', '2 - 3 minutes in the pan.', '1', '1.', 'Step 2:']) {
    assert.equal(stripStepNumber(t), t);
  }
});

test('a last step that stops mid-word looks cut off', () => {
  assert.equal(looksCutOff('Remove from heat and allow syrup to cool slight'), true);
  assert.equal(looksCutOff('Simmer and stir, stirring occa'), true);
});

test('a last step that is whole is not flagged', () => {
  assert.equal(looksCutOff('drain on paper towel'), false);
  assert.equal(looksCutOff('Simmer for 20 minutes until thick.'), false);
  assert.equal(looksCutOff('Serve with "salsa"'), false);
  assert.equal(looksCutOff('Bake at 350 degrees for 35 minutes'), false);
  assert.equal(looksCutOff('Taste Tested Recipe from The Bertolli Kitchens'), false);
  assert.equal(looksCutOff(''), false);
});

test('shortUrl is host plus path', () => {
  assert.equal(shortUrl('https://www.epicurious.com/recipes/member/views/x-1?utm=a#b'), 'epicurious.com/recipes/member/views/x-1');
  assert.equal(shortUrl('nonsense'), 'nonsense');
});
