const test = require('node:test');
const assert = require('node:assert/strict');
const { recipeMacros, nameForLine } = require('../lib/usda/recipe-macros');

const foods = {
  chicken: { fdcId: 1, per100: { kcal: 120, protein: 22, carbs: 0, fat: 3, fiber: 0, sodium: 80 }, portions: [] },
  'olive oil': { fdcId: 2, per100: { kcal: 884, protein: 0, carbs: 0, fat: 100, fiber: 0, sodium: 2 }, portions: [{ amount: 1, unit: 'tbsp', kind: 'volume', label: 'tbsp', grams: 13.5 }] },
  salt: { fdcId: 3, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 38758 }, portions: [{ amount: 1, unit: 'tsp', kind: 'volume', label: 'tsp', grams: 6 }] }
};
const foodForName = n => foods[n] || null;

test('nameForLine picks the longest name inside the line', () => {
  assert.equal(nameForLine('2 tbsp extra virgin olive oil', ['oil', 'olive oil']), 'olive oil');
  assert.equal(nameForLine('Chicken:', ['salt']), null);
  assert.equal(nameForLine('1 cup rice', ['ice']), null);
});

test('per-serving macros, coverage, measured salt counts', () => {
  const r = recipeMacros({
    ingredients: ['Chicken:', '2 pounds chicken', '2 tablespoons olive oil', '1 teaspoon salt', 'pepper to taste'],
    names: ['chicken', 'olive oil', 'salt', 'pepper'], servings: 4
  }, { foodForName });
  assert.equal(r.coverage, 1);
  assert.equal(r.perServing.kcal, Math.round((907.184 * 1.2 + 27 * 8.84) / 4));
  assert.equal(r.perServing.sodium, Math.round((907.184 * 0.8 + 6 * 387.58 + 27 * 0.02) / 4));
  assert.equal(r.saltToTaste, false);
});

test('salt to taste counts 0 and sets the flag', () => {
  const r = recipeMacros({ ingredients: ['1 pound chicken', 'Salt to taste'], names: ['chicken', 'salt'], servings: 2 }, { foodForName });
  assert.equal(r.saltToTaste, true);
  assert.equal(r.coverage, 1);
});

test('low coverage gives perServing null, never wrong numbers', () => {
  const r = recipeMacros({ ingredients: ['1 pound chicken', '2 cups mystery', '3 handfuls stuff', '1 cup of sauce'], names: ['chicken', 'mystery', 'stuff', 'of sauce'], servings: 2 }, { foodForName });
  assert.equal(r.coverage, 0.25);
  assert.equal(r.perServing, null);
});

test('missing servings counts as 1; empty recipe does not crash', () => {
  assert.equal(recipeMacros({ ingredients: ['1 pound chicken'], names: ['chicken'] }, { foodForName }).perServing.kcal, 544);
  const e = recipeMacros({ ingredients: [], names: [], servings: 2 }, { foodForName });
  assert.equal(e.coverage, 1);
});

// a junk name ("skinless", "t") must not hide the real food in the same line
test('nameForLine prefers the longest name that has a food', () => {
  const has = n => n === 'chicken';
  assert.equal(nameForLine('4 skinless, boneless chicken breasts', ['skinless', 'chicken'], has), 'chicken');
  assert.equal(nameForLine('4 skinless, boneless chicken breasts', ['skinless', 'chicken']), 'skinless');
  assert.equal(nameForLine('1 skinless thing', ['skinless'], has), 'skinless');
  const r = recipeMacros({ ingredients: ['1 pound skinless, boneless chicken'], names: ['skinless', 'chicken'], servings: 1 }, { foodForName });
  assert.equal(r.coverage, 1);
  assert.equal(r.lines[0].name, 'chicken');
  // only a junk name matches: fall back to the parser's name
  const t = recipeMacros({ ingredients: ['2 T olive oil'], names: ['t'], servings: 1 }, { foodForName });
  assert.equal(t.lines[0].name, 'olive oil');
  assert.equal(t.coverage, 1);
});

// "fresh lemon juice" is not a known name, but "lemon juice" is
test('falls back to the longest known tail of the parsed name', () => {
  const r = recipeMacros({ ingredients: ['2 T good fresh olive oil'], names: ['t'], servings: 1 }, { foodForName });
  assert.equal(r.lines[0].name, 'olive oil');
  assert.equal(r.coverage, 1);
});

// a shorter name only stands in for the longest one when it is its head noun, or the longest is a junk pin
test('nameForLine does not swap a longer unknown name for an unrelated shorter one', () => {
  const has = n => n === 'chili';
  assert.equal(nameForLine('1 tbsp chili oil', ['chili oil', 'chili'], has, () => false), 'chili oil');
  const r = recipeMacros({ ingredients: ['1 tbsp chili oil'], names: ['chili oil', 'chili'], servings: 1 }, { foodForName: n => (n === 'chili' ? foods.chicken : null) });
  assert.notEqual(r.lines[0].name, 'chili');
  assert.equal(r.coverage, 0);
});
test('nameForLine falls back to the head noun of the longest name', () => {
  assert.equal(nameForLine('2 cups smoked chicken', ['smoked chicken', 'chicken', 'smoked'], n => n === 'chicken' || n === 'smoked', () => false), 'chicken');
  // a forced-null pin ("skinless") may give way to any name with a food
  assert.equal(nameForLine('1 lb skinless, boneless chicken', ['skinless', 'chicken'], n => n === 'chicken'), 'chicken');
});

// a cut word ("filets", "fillets", "steaks") gives way to the food word before it
test('nameForLine falls back from "tilapia filets" to "tilapia"', () => {
  assert.equal(nameForLine('4 tilapia filets', ['tilapia filets', 'tilapia'], n => n === 'tilapia', () => false), 'tilapia');
  assert.equal(nameForLine('2 salmon steaks', ['salmon steaks', 'salmon'], n => n === 'salmon', () => false), 'salmon');
});
test('the tail fallback strips a cut word and never stops at the bare cut word', () => {
  const fish = { fdcId: 9, per100: { kcal: 100, protein: 20, carbs: 0, fat: 2, fiber: 0, sodium: 50 }, portions: [] };
  const scup = { fdcId: 10, per100: { kcal: 135, protein: 24, carbs: 0, fat: 3, fiber: 0, sodium: 54 }, portions: [] };
  const known = { tilapia: fish, filets: scup };
  const r = recipeMacros({ ingredients: ['4 tilapia filets'], names: [], servings: 4 }, { foodForName: n => known[n] || null });
  assert.equal(r.lines[0].name, 'tilapia');
  assert.equal(r.lines[0].grams, 600);
});
test('pins: "frozen", "leafs" and a bare "filets" are not foods', () => {
  const pins = require('../lib/ingredients/pins.json');
  assert.equal(pins.frozen, null);
  assert.equal(pins.leafs, null);
  assert.equal(pins.filets, null);
});
