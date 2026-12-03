const test = require('node:test');
const assert = require('node:assert/strict');
const { toNewRecipeDoc } = require('../lib/recipe-doc');

const old = { _id: 'rnlg-1', title: 'T', ingredients: ['1 lb chicken'], estPerServing: { kcal: 500, protein: 30, carbs: 10, fat: 20, fiber: 1, sodium: 700 }, embedding: 'x', embedText: 'y', servings: 4 };

test('usda macros win when coverage is good', () => {
  const d = toNewRecipeDoc(old, ['chicken'], { perServing: { kcal: 450, protein: 35, carbs: 9, fat: 18, fiber: 1, sodium: 650 }, coverage: 0.9, saltToTaste: true });
  assert.equal(d.macroSource, 'usda');
  assert.equal(d.macros.kcal, 450);
  assert.equal(d.usda.saltToTaste, true);
  assert.equal(d.embedding, undefined);
  assert.equal(d.embedText, undefined);
  assert.deepEqual(d.names, ['chicken']);
});

test('estimate is kept when usda is null', () => {
  const d = toNewRecipeDoc(old, [], { perServing: null, coverage: 0.4, saltToTaste: false });
  assert.equal(d.macroSource, 'estimate');
  assert.equal(d.usda, null);
  assert.equal(d.macros.kcal, 500);
  assert.equal(d.coverage, 0.4);
});

const { kcalOutlier } = require('../lib/recipe-doc');
test('kcalOutlier triggers', () => {
  assert.equal(kcalOutlier(2600, 2000), true);
  assert.equal(kcalOutlier(1600, 500), true);
  assert.equal(kcalOutlier(1400, 400), false);
  assert.equal(kcalOutlier(90, 300), true);
  assert.equal(kcalOutlier(450, 500), false);
  assert.equal(kcalOutlier(50, 0), false);
  assert.equal(kcalOutlier(50, undefined), false);
  assert.equal(kcalOutlier(2600, undefined), true);
});
test('an outlier keeps the estimate and marks usda rejected', () => {
  const d = toNewRecipeDoc(old, ['chicken'], { perServing: { kcal: 3000, protein: 200, carbs: 9, fat: 18, fiber: 1, sodium: 650 }, coverage: 0.9, saltToTaste: false });
  assert.equal(d.macroSource, 'estimate');
  assert.equal(d.macros.kcal, 500);
  assert.equal(d.usda.rejected, 'kcal-outlier');
  assert.equal(d.usda.perServing.kcal, 3000);
});
test('a normal recipe has no rejected field', () => {
  const d = toNewRecipeDoc(old, [], { perServing: { kcal: 450, protein: 35, carbs: 9, fat: 18, fiber: 1, sodium: 650 }, coverage: 0.9, saltToTaste: false });
  assert.equal(d.usda.rejected, undefined);
});

// low side reaches small estimates; a dinner main under 100 kcal is a misread
test('kcalOutlier low side: usda under a third of an estimate of 150 or more', () => {
  assert.equal(kcalOutlier(0, 220), true);
  assert.equal(kcalOutlier(38, 220), true);
  assert.equal(kcalOutlier(49, 150), true);
  assert.equal(kcalOutlier(50, 150), false);
  assert.equal(kcalOutlier(40, 149), false);
});
test('kcalOutlier: a dinner main under 100 kcal is rejected', () => {
  assert.equal(kcalOutlier(99, 120, ['dinner-main']), true);
  assert.equal(kcalOutlier(99, undefined, ['dinner-main', 'lunch']), true);
  assert.equal(kcalOutlier(100, 120, ['dinner-main']), false);
  assert.equal(kcalOutlier(99, 120, ['side']), false);
  assert.equal(kcalOutlier(99, 120), false);
});
test('toNewRecipeDoc passes mealRole to the outlier check', () => {
  const d = toNewRecipeDoc({ ...old, mealRole: ['dinner-main'], estPerServing: { ...old.estPerServing, kcal: 120 } }, [], { perServing: { kcal: 90, protein: 5, carbs: 9, fat: 2, fiber: 1, sodium: 100 }, coverage: 0.9, saltToTaste: false });
  assert.equal(d.usda.rejected, 'kcal-outlier');
  assert.equal(d.macroSource, 'estimate');
});

test('docs keep compact per-line results without the raw text', () => {
  const lines = [
    { line: '1 lb chicken', name: 'chicken', fdcId: 171052, grams: 454, how: 'weight' },
    { line: '1 cup mystery', name: 'mystery', fdcId: null, grams: null, how: null }
  ];
  const d = toNewRecipeDoc(old, ['chicken'], { perServing: null, coverage: 0.5, saltToTaste: false, lines });
  assert.deepEqual(d.lines, [{ name: 'chicken', fdcId: 171052, grams: 454 }, { name: 'mystery', fdcId: null, grams: null }]);
  assert.deepEqual(toNewRecipeDoc(old, [], { perServing: null, coverage: 1, saltToTaste: false }).lines, []);
});
