// Recipe-card amounts from the live run (plan f23bf062): the real lines, foods and scales.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cardFor } = require('../lib/pages/cards');
const { kitchenMeasure } = require('../lib/pages/measures');

const TOMATOES = { name: 'Tomatoes, red, ripe, raw, year round average', portions: [
  { amount: 1, unit: 'cup', kind: 'volume', label: 'cup cherry tomatoes', grams: 149 }, { amount: 1, unit: 'cup', kind: 'volume', label: 'cup, chopped or sliced', grams: 180 },
  { amount: 1, unit: 'large', kind: 'count', label: 'large whole (3" dia)', grams: 182 }, { amount: 1, unit: 'medium', kind: 'count', label: 'medium whole (2-3/5" dia)', grams: 123 },
  { amount: 1, unit: 'small', kind: 'count', label: 'small whole (2-2/5" dia)', grams: 91 }] };
const CHICKPEAS = { name: 'Chickpeas (garbanzo beans, bengal gram), mature seeds, canned, drained solids', portions: [{ amount: 1, unit: 'can', kind: 'count', label: 'can drained', grams: 253 }] };
const ORANGE_JUICE = { name: 'Orange juice, raw (Includes foods for USDA\'s Food Distribution Program)', portions: [{ amount: 1, unit: 'cup', kind: 'volume', label: 'cup', grams: 248 }, { amount: 1, unit: null, kind: null, label: 'fruit yields', grams: 86 }] };
const FOODS = { 170457: TOMATOES, 173800: CHICKPEAS, 169098: ORANGE_JUICE };

const card = (fill, days = ['Mon', 'Tue']) => cardFor({ id: 's', kind: 'dinner', days }, 0, { type: 'recipe', recipeId: 'r', title: 'T', ...fill }, 'R1', {}, FOODS);

// Braised Chicken with Kale, Chickpeas, Cauliflower and Tomatoes (rnlg-1392522): 6 servings, 0.75 x 2 meals = x0.25
const braised = { servings: 6, portion: 0.75,
  ingredients: ['2 tablespoons concentrated tomato paste', '1 15-ounce can crushed tomatoes with basil', '1 15-ounce can chickpeas, drained and rinsed'],
  lines: [{ name: 'tomatoes', fdcId: 170457, grams: 425 }, { name: 'chickpeas', fdcId: 173800, grams: 425 }] };

test('card: a can of crushed tomatoes matched to fresh tomatoes is not counted in "large" tomatoes', () => {
  const line = card(braised).ingredients.find(i => /crushed tomatoes/.test(i.name));
  assert.doesNotMatch(line.amount, /large|medium|small/);
  // 425 g x 0.25 = 106 g: no tomato sizes for a canned food, a canned cup (240 g) instead
  assert.equal(line.amount, '½ cup');
  assert.equal(line.name, 'crushed tomatoes with basil');
});

test('card: canned chickpeas (USDA gives only "can drained") read in cups, not "106 g"', () => {
  const line = card(braised).ingredients.find(i => /chickpeas/.test(i.name));
  assert.equal(line.amount, '⅔ cup');
  assert.equal(kitchenMeasure(106, CHICKPEAS), '⅔ cup');
});

test('card: a misspelled unit ("tablepsoons") is the recipe\'s own measure, said once', () => {
  // Pan-Seared Fish with Buttery Herbs (rnlg-1482822): 172 g was weighed off "2" oranges, not 2 tablespoons
  const fill = { servings: 4, portion: 1.5, ingredients: ['2 tablepsoons juice from 1 lemon'], lines: [{ name: 'tablepsoons juice from', fdcId: 169098, grams: 172 }] };
  const [line] = card(fill).ingredients;
  assert.equal(line.name, 'juice from 1 lemon');
  // 2 Tbsp x 0.75 = 1 ½ Tbsp
  assert.equal(line.amount, '1 ½ Tbsp');
});

test('kitchenMeasure: fresh tomatoes are still counted', () => {
  assert.equal(kitchenMeasure(250, TOMATOES), '2 medium');
  assert.equal(kitchenMeasure(250, TOMATOES, '2 medium tomatoes, diced'), '2 medium');
  // canned only as the alternative
  assert.equal(kitchenMeasure(250, TOMATOES, '4 large very ripe tomatoes, chopped; canned are also fine'), '2 medium');
});
