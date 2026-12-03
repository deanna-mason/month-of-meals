const test = require('node:test');
const assert = require('node:assert/strict');
const { makeSwaps, swapFill, weekOf } = require('../lib/plan/swaps');

const recipe = (id, extra) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal: 500 }, ...extra });
const slot = () => ({ id: 'w2-dinner-1', fill: recipe('a', { confidence: 0.7, pickedBy: 'jev', alsoGood: [recipe('b', { p: 0.2 }), recipe('c', { p: 0.1 })] }) });

test('swapFill: the runner-up goes in, and the meal it replaces joins "Also good" so it can come back', () => {
  const out = swapFill(slot(), { recipeId: 'c' });
  assert.equal(out.recipeId, 'c');
  assert.equal(out.pickedBy, 'you');
  assert.equal(out.confidence, 0.1);
  assert.equal('p' in out, false);
  assert.deepEqual(out.alsoGood.map(a => [a.recipeId, a.p]), [['a', 0.7], ['b', 0.2]]);
  // and back again
  assert.equal(swapFill({ fill: out }, { recipeId: 'a' }).recipeId, 'a');
  assert.equal(swapFill(slot(), { recipeId: 'zzz' }), null);
  assert.equal(swapFill({ fill: { type: 'plate', items: [] } }, { recipeId: 'b' }), null);
  assert.equal(swapFill({ fill: null }, { recipeId: 'b' }), null);
});

test('swaps: kept per plan and slot; a week\'s are taken out together, the others stay', () => {
  const swaps = makeSwaps();
  assert.equal(weekOf('w2-dinner-1'), 1);
  swaps.add('p', 'w2-dinner-1', { recipeId: 'b' }, { title: 'B' });
  swaps.add('p', 'w2-lunch-3', { recipeId: 'c' }, { title: 'C' });
  swaps.add('p', 'w3-lunch-1', { recipeId: 'd' }, { title: 'D' });
  swaps.add('q', 'w2-dinner-1', { recipeId: 'e' }, { title: 'E' });
  swaps.add('p', 'w2-dinner-1', { recipeId: 'c' }, { title: 'C' });
  assert.equal(swaps.has('p', 1), true);
  assert.equal(swaps.has('p', 3), false);
  assert.deepEqual(swaps.take('p', 1).map(([id, s]) => [id, s.recipeId]), [['w2-dinner-1', 'c'], ['w2-lunch-3', 'c']]);
  assert.equal(swaps.has('p', 1), false);
  assert.deepEqual(Object.keys(swaps.all('p')), ['w3-lunch-1']);
  assert.equal(swaps.remove('p', 'w3-lunch-1'), true);
  assert.equal(swaps.remove('p', 'w3-lunch-1'), false);
  assert.deepEqual(Object.keys(swaps.all('q')), ['w2-dinner-1']);
});
