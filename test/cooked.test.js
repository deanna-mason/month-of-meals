const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { cookedKind, cookedStorage, COOKED } = require('../lib/storage/cooked');

test('soups, stews and chili keep like soup', () => {
  assert.equal(cookedKind({ title: 'Turkey Chili' }), 'soup-stew');
  assert.equal(cookedKind({ title: 'Chickpea Farro', mealRole: ['soup', 'dinner-main'] }), 'soup-stew');
  assert.equal(cookedKind({ title: 'Beef Stew with Carrots' }), 'soup-stew');
});

test('salads and casseroles beat the protein in them', () => {
  assert.equal(cookedKind({ title: 'Curried Chicken Salad' }), 'chicken-salad');
  assert.equal(cookedKind({ title: 'Lemony Tuna and White Bean Salad' }), 'seafood-salad');
  assert.equal(cookedKind({ title: 'Greek Pasta Salad' }), 'pasta-salad');
  assert.equal(cookedKind({ title: 'Chicken Enchilada Casserole' }), 'casserole');
  assert.equal(cookedKind({ title: 'Spinach Lasagna' }), 'casserole');
});

test('the main protein decides, fish before shellfish before poultry before meat', () => {
  assert.equal(cookedKind({ title: 'Miso Glazed Salmon' }), 'fish');
  assert.equal(cookedKind({ title: 'Garlic Shrimp' }), 'shellfish');
  assert.equal(cookedKind({ title: 'Sheet-Pan Chicken Thighs' }), 'poultry');
  assert.equal(cookedKind({ title: 'Pork Carnitas' }), 'meat-dish');
  assert.equal(cookedKind({ title: 'Spinach Frittata' }), 'meat-dish');
});

test('starches without meat, and the vegetable default', () => {
  assert.equal(cookedKind({ title: 'Penne Arrabbiata' }), 'pasta');
  assert.equal(cookedKind({ title: 'Mushroom Risotto' }), 'rice');
  assert.equal(cookedKind({ title: 'Quinoa Tabbouleh' }), 'quinoa');
  assert.equal(cookedKind({ title: 'Roasted Root Vegetables' }), 'veg-dish');
  assert.equal(cookedKind({}), 'veg-dish');
});

test('names decide when the title names nothing, but sauces and broths do not count', () => {
  assert.equal(cookedKind({ title: 'Weeknight Tacos', names: ['ground beef', 'tortillas'] }), 'meat-dish');
  assert.equal(cookedKind({ title: 'Green Curry', names: ['fish sauce', 'chicken thighs'] }), 'poultry');
  assert.equal(cookedKind({ title: 'Herby Farro', names: ['farro', 'chicken broth'] }), 'veg-dish');
});

test('cookedStorage returns the kind and its FoodKeeper times', () => {
  assert.deepEqual(cookedStorage({ title: 'Cooked Rice Bowl' }), { kind: 'rice', ...COOKED.rice });
  assert.deepEqual(COOKED.poultry.fridge, { min: 3, max: 4 });
});

// cooked.json is hand-copied; when the raw file is here, check every row against it
const RAW = path.join(__dirname, '..', 'data', 'raw', 'foodkeeper', 'foodkeeper.json');
test('cooked.json matches the FoodKeeper file', { skip: !fs.existsSync(RAW) && 'no FoodKeeper file in data/raw' }, () => {
  const { readProducts, timesFor } = require('../lib/storage/foodkeeper');
  const products = readProducts(JSON.parse(fs.readFileSync(RAW, 'utf8')));
  for (const [kind, row] of Object.entries(COOKED)) {
    const p = products.find(x => x.ID === row.productId);
    assert.ok(p, `${kind}: product ${row.productId} missing`);
    const { fridge, freezer, pantry } = row;
    assert.deepEqual({ fridge, freezer, pantry }, timesFor(p), kind);
  }
});
