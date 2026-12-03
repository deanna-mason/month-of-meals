const test = require('node:test');
const assert = require('node:assert/strict');
const { readProducts, toDays, timesFor, FOREVER_DAYS } = require('../lib/storage/foodkeeper');

const row = obj => Object.entries(obj).map(([k, v]) => ({ [k]: v }));

test('readProducts flattens the Product sheet rows', () => {
  const workbook = { fileName: 'x.xlsx', sheets: [
    { name: 'Category', data: [row({ ID: 1, Category_Name: 'Baby Food' })] },
    { name: 'Product', data: [row({ ID: 9, Category_ID: 7, Name: 'Cottage cheese' })] }
  ] };
  assert.deepEqual(readProducts(workbook), [{ ID: 9, Category_ID: 7, Name: 'Cottage cheese' }]);
});

test('readProducts without a Product sheet throws a plain message', () => {
  assert.throws(() => readProducts({ sheets: [] }), /No Product sheet/);
});

test('toDays converts each unit to days', () => {
  assert.deepEqual(toDays(3, 4, 'Days'), { min: 3, max: 4 });
  assert.deepEqual(toDays(1, 2, 'Weeks'), { min: 7, max: 14 });
  assert.deepEqual(toDays(4, 6, 'Months'), { min: 120, max: 180 });
  assert.deepEqual(toDays(1, 2, 'Years'), { min: 365, max: 730 });
  assert.deepEqual(toDays(1, 1, 'Year'), { min: 365, max: 365 });
  assert.deepEqual(toDays(2, 2, 'Hours'), { min: 0.08, max: 0.08 });
  assert.deepEqual(toDays(null, null, 'Indefinitely'), { min: FOREVER_DAYS, max: FOREVER_DAYS });
});

test('toDays: no number of days is null, one missing end copies the other', () => {
  assert.equal(toDays(null, null, 'Not Recommended'), null);
  assert.equal(toDays(null, null, 'When Ripe'), null);
  assert.equal(toDays(1, 2, null), null);
  assert.equal(toDays(null, null, 'Days'), null);
  assert.equal(toDays('Or until best-by date.', null, 'Days'), null);
  assert.deepEqual(toDays(null, 5, 'Days'), { min: 5, max: 5 });
  assert.deepEqual(toDays(2, null, 'Weeks'), { min: 14, max: 14 });
});

// Shapes copied from the real file: cooked poultry (135), strawberries (481), rice (338), hard boiled eggs (23).
const cookedPoultry = { ID: 135, Refrigerate_Min: 3, Refrigerate_Max: 4, Refrigerate_Metric: 'Days', Freeze_Min: 4, Freeze_Max: 6, Freeze_Metric: 'Months' };
const strawberries = { ID: 481, Refrigerate_Min: null, Refrigerate_Max: null, Refrigerate_Metric: null, DOP_Refrigerate_Min: 2, DOP_Refrigerate_Max: 3, DOP_Refrigerate_Metric: 'Days', Freeze_Min: null, Freeze_Max: 12, Freeze_Metric: 'Months' };
const rice = { ID: 338, DOP_Pantry_Min: null, DOP_Pantry_Max: 2, DOP_Pantry_Metric: 'Years', Pantry_After_Opening_Min: 1, Pantry_After_Opening_Max: 1, Pantry_After_Opening_Metric: 'Years' };
const hardBoiled = { ID: 23, Refrigerate_Min: 1, Refrigerate_Max: 1, Refrigerate_Metric: 'Weeks', Freeze_Min: null, Freeze_Max: null, Freeze_Metric: 'Not Recommended' };

test('timesFor reads fridge, freezer and pantry', () => {
  assert.deepEqual(timesFor(cookedPoultry), { fridge: { min: 3, max: 4 }, freezer: { min: 120, max: 180 }, pantry: null });
});

test('timesFor falls back to the date-of-purchase fields', () => {
  assert.deepEqual(timesFor(strawberries), { fridge: { min: 2, max: 3 }, freezer: { min: 360, max: 360 }, pantry: null });
});

test('timesFor ignores "after opening" times', () => {
  assert.deepEqual(timesFor(rice), { fridge: null, freezer: null, pantry: { min: 730, max: 730 } });
});

test('"Not Recommended" for the freezer is null', () => {
  assert.deepEqual(timesFor(hardBoiled), { fridge: { min: 7, max: 7 }, freezer: null, pantry: null });
});

test('a "Package use-by date" fridge time comes from the small use-by table, a week at most', () => {
  const milk = { ID: 27, Refrigerate_Min: null, Refrigerate_Max: null, Refrigerate_Metric: 'Package use-by date' };
  assert.deepEqual(timesFor(milk).fridge, { min: 5, max: 7 });
  const notInTable = { ID: 999, Refrigerate_Metric: 'Package use-by date' };
  assert.equal(timesFor(notInTable).fridge, null);
});
