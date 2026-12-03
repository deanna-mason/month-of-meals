const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkFood } = require('../lib/plan/known-foods');

const known = ['broccoli', 'baby spinach', 'cilantro', 'mushrooms', 'mushroom'];

test('a near miss gets the known word as a suggestion', () => {
  assert.deepEqual(checkFood('brocoli', known), { known: false, suggestion: 'broccoli' });
  assert.deepEqual(checkFood('brocolli', known), { known: false, suggestion: 'broccoli' });
});
test('a word inside a known phrase is known', () => {
  assert.deepEqual(checkFood('spinach', known), { known: true, suggestion: null });
});
test('case, stray spaces and plurals do not matter', () => {
  assert.deepEqual(checkFood('Mushrooms ', known), { known: true, suggestion: null });
  assert.deepEqual(checkFood('  CILANTROS', known), { known: true, suggestion: null });
  assert.deepEqual(checkFood('broccolis', known), { known: true, suggestion: null });
});
test('nothing close gives no suggestion', () => {
  assert.deepEqual(checkFood('zzzz', known), { known: false, suggestion: null });
  assert.deepEqual(checkFood('', known), { known: false, suggestion: null });
});
test('the built list knows the everyday words', () => {
  const file = path.join(__dirname, '../public/known-foods.json');
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const w of ['cilantro', 'broccoli', 'chicken', 'salmon']) assert.ok(list.known.includes(w), w);
  assert.ok(fs.statSync(file).size < 250000);
  assert.equal(checkFood('chickens', list).known, true);
  assert.equal(checkFood('brocoli', list).suggestion, 'broccoli');
});

test('accents are folded', () => {
  assert.equal(checkFood('jalapeños', ['jalapeno']).known, true);
  assert.equal(checkFood('jalapeno', ['jalapeño']).known, true);
});
test('suggestions can be a single word inside a phrase', () => {
  assert.deepEqual(checkFood('kael', ['baby kale', 'broccoli']), { known: false, suggestion: 'kale' });
});
test('fuzzy matching is bounded by length', () => {
  assert.deepEqual(checkFood('a', known), { known: false, suggestion: null });
  assert.deepEqual(checkFood('oat', ['oats', 'eat']), { known: true, suggestion: null });
  assert.deepEqual(checkFood('zat', ['oat', 'eat']), { known: false, suggestion: null });
  assert.deepEqual(checkFood('chikcen', ['chicken']), { known: false, suggestion: 'chicken' });
  assert.deepEqual(checkFood('brocoli', known), { known: false, suggestion: 'broccoli' });
  assert.deepEqual(checkFood('pork', ['park', 'pork chop']).known, true);
  assert.deepEqual(checkFood('porc', ['pork']), { known: false, suggestion: 'pork' });
  assert.deepEqual(checkFood('cumin', ['cuban']), { known: false, suggestion: null });
});
test('plurals: bell peppers is known, odd plural forms are not invented', () => {
  assert.equal(checkFood('bell peppers', ['bell pepper']).known, true);
  assert.equal(checkFood('tomatoes', ['tomato']).known, true);
});
test('the built list has no noise words or fragments', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/known-foods.json'), 'utf8'));
  for (const list of [data.known, data.suggest]) {
    for (const w of ['adjust', 'additions', 'attached', 'total', 'grated', 'juice from', 'tbl', 'foil pan', 'mandoline', 'gram', 'bunch es', 's p', 'jalape os'])
      assert.ok(!list.includes(w), w);
    assert.ok(!list.some(w => /\b(from|of|es)$/.test(w) || /(^| )[a-z]{1,2}( |$)/.test(w)), 'dangling/fragment entries');
  }
  for (const w of ['cilantro', 'broccoli', 'chicken', 'salmon', 'jalapeno', 'kale', 'bell pepper', 'olive oil', 'garlic', 'onion', 'butter'])
    assert.ok(checkFood(w, data).known, w);
});
test('known means seen in any recipe: rare foods and combinations of known words', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/known-foods.json'), 'utf8'));
  assert.equal(checkFood('tempeh', data).known, true);
  assert.equal(checkFood('oat milk', data).known, true);
  assert.equal(checkFood('Tempeh ', data).known, true);
  assert.equal(checkFood('zorblax', data).known, false);
  assert.equal(checkFood('oat zorblax', data).known, false);
});
test('suggestions are real foods, never misspellings or adjectives', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/known-foods.json'), 'utf8'));
  for (const w of ['avacado', 'cooked', 'cold', 'angel', 'bone', 'containers', 'hearts']) assert.ok(!data.suggest.includes(w), w);
  assert.ok(data.suggest.includes('avocado'));
  assert.deepEqual(checkFood('brocoli', data), { known: false, suggestion: 'broccoli' });
  assert.deepEqual(checkFood('kael', data), { known: false, suggestion: 'kale' });
});
test('check takes { known, suggest } and a plain array', () => {
  const d = { known: ['tempeh', 'oat', 'milk'], suggest: ['broccoli'] };
  assert.equal(checkFood('oat milk', d).known, true);
  assert.deepEqual(checkFood('brocoli', d), { known: false, suggestion: 'broccoli' });
  assert.deepEqual(checkFood('tempe', d), { known: false, suggestion: null });
});
test('misspellings are not known: they are nudged to the common word', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/known-foods.json'), 'utf8'));
  assert.deepEqual(checkFood('avacado', data), { known: false, suggestion: 'avocado' });
  assert.deepEqual(checkFood('tumeric', data), { known: false, suggestion: 'turmeric' });
  for (const w of ['brocoli', 'avacado', 'tumeric', 'parsely']) assert.ok(!data.known.includes(w), w);
  for (const w of ['kale', 'almond', 'sage', 'tempeh']) assert.equal(checkFood(w, data).known, true, w);
  assert.equal(checkFood('oat milk', data).known, true);
});
test('common misspellings found in the recipes are still nudged (POLISH2)', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/known-foods.json'), 'utf8'));
  assert.deepEqual(checkFood('jalepeno', data), { known: false, suggestion: 'jalapeño' });
  assert.deepEqual(checkFood('Jalepenos', data), { known: false, suggestion: 'jalapeños' });
  assert.deepEqual(checkFood('brussel sprouts', data), { known: false, suggestion: 'brussels sprouts' });
  assert.deepEqual(checkFood('tomatoe', data), { known: false, suggestion: 'tomato' });
  assert.deepEqual(checkFood('potatoe', data), { known: false, suggestion: 'potato' });
  assert.deepEqual(checkFood('cherry tomatoe', data), { known: false, suggestion: 'cherry tomato' });
  for (const w of ['jalepeno', 'jalepeno pepper', 'brussel sprouts', 'tomatoe', 'potatoe']) {
    assert.ok(!data.suggest.includes(w), w);
    assert.ok(!data.known.includes(w), w);
  }
  for (const w of ['tempeh', 'oat milk', 'kale', 'almond', 'sage', 'jalapeno', 'jalapeño', 'brussels sprouts', 'tomato', 'tomatoes', 'potato', 'potatoes', 'cherry tomatoes', 'sweet potato', 'chickpeas'])
    assert.deepEqual(checkFood(w, data), { known: true, suggestion: null }, w);
});
test('respell works from a small data object and leaves plain arrays alone', () => {
  const d = { known: ['tomato'], suggest: ['tomato'], respell: { tomatoe: 'tomato' } };
  assert.deepEqual(checkFood('tomatoe', d), { known: false, suggestion: 'tomato' });
  assert.equal(checkFood('tomato', d).known, true);
  assert.equal(checkFood('tomatoes', d).known, true);
});
