const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFoods, mergeSources } = require('../lib/usda/fdc');

const units = [{ id: '1000', name: 'cup' }, { id: '9999', name: 'undetermined' }];
const categories = [{ id: '11', description: 'Vegetables and Vegetable Products' }];

test('SR food: macros, sodium, portions from modifier text', () => {
  const docs = buildFoods({
    source: 'sr', units, categories,
    foods: [{ fdc_id: '1', description: 'Onions, raw', food_category_id: '11' }],
    nutrients: [
      { fdc_id: '1', nutrient_id: '1008', amount: '40' }, { fdc_id: '1', nutrient_id: '1003', amount: '1.1' },
      { fdc_id: '1', nutrient_id: '1004', amount: '0.1' }, { fdc_id: '1', nutrient_id: '1005', amount: '9.34' },
      { fdc_id: '1', nutrient_id: '1079', amount: '1.7' }, { fdc_id: '1', nutrient_id: '1093', amount: '4' }
    ],
    portions: [
      { fdc_id: '1', seq_num: '1', amount: '1', measure_unit_id: '9999', portion_description: '', modifier: 'cup, chopped', gram_weight: '160' },
      { fdc_id: '1', seq_num: '2', amount: '1', measure_unit_id: '9999', portion_description: '', modifier: 'medium (2-1/2" dia)', gram_weight: '110' },
      { fdc_id: '1', seq_num: '3', amount: '1', measure_unit_id: '9999', portion_description: '', modifier: 'bad', gram_weight: '0' }
    ]
  });
  assert.equal(docs.length, 1);
  const d = docs[0];
  assert.equal(d._id, 'fdc-1');
  assert.equal(d.group, 'Vegetables and Vegetable Products');
  assert.deepEqual(d.per100, { kcal: 40, protein: 1.1, carbs: 9.3, fat: 0.1, fiber: 1.7, sodium: 4 });
  assert.deepEqual(d.missing, []);
  assert.deepEqual(d.portions[0], { amount: 1, unit: 'cup', kind: 'volume', label: 'cup, chopped', grams: 160 });
  assert.deepEqual(d.portions[1], { amount: 1, unit: 'medium', kind: 'count', label: 'medium (2-1/2" dia)', grams: 110 });
  assert.equal(d.portions.length, 2);
});

test('Foundation energy fallback 2048 then 2047 then 4/4/9; drop foods without macros', () => {
  const base = id => [
    { fdc_id: id, nutrient_id: '1003', amount: '20' }, { fdc_id: id, nutrient_id: '1004', amount: '5' },
    { fdc_id: id, nutrient_id: '1050', amount: '0' }
  ];
  const docs = buildFoods({
    source: 'foundation', units, categories: [],
    foods: [{ fdc_id: '2', description: 'A' }, { fdc_id: '3', description: 'B' }, { fdc_id: '4', description: 'C' }, { fdc_id: '5', description: 'D' }],
    nutrients: [
      ...base('2'), { fdc_id: '2', nutrient_id: '2048', amount: '130' }, { fdc_id: '2', nutrient_id: '2047', amount: '999' },
      ...base('3'), { fdc_id: '3', nutrient_id: '2047', amount: '128' },
      ...base('4'),
      { fdc_id: '5', nutrient_id: '1003', amount: '3' }
    ],
    portions: []
  });
  assert.deepEqual(docs.map(d => [d.name, d.per100.kcal]), [['A', 130], ['B', 128], ['C', 125]]);
  assert.deepEqual(docs[0].missing, ['fiber', 'sodium']);
  assert.equal(docs[0].per100.carbs, 0);
});

test('merge: Foundation numbers win for the same name, portions combined', () => {
  const f = [{ _id: 'fdc-9', fdcId: 9, name: 'Kale, raw', source: 'foundation', per100: { kcal: 35 }, portions: [{ grams: 1 }] }];
  const s = [
    { _id: 'fdc-1', fdcId: 1, name: 'kale, raw', source: 'sr', per100: { kcal: 49 }, portions: [{ grams: 2 }] },
    { _id: 'fdc-8', fdcId: 8, name: 'Onions, raw', source: 'sr', per100: { kcal: 40 }, portions: [] }
  ];
  const m = mergeSources(f, s);
  assert.equal(m.length, 2);
  const kale = m.find(d => /kale/i.test(d.name));
  assert.equal(kale.per100.kcal, 35);
  assert.equal(kale.fdcId, 9);
  assert.deepEqual(kale.portions.map(p => p.grams), [1, 2]);
});

test('merge fills Foundation\'s missing fiber from SR', () => {
  const f = [{ _id: 'fdc-9', fdcId: 9, name: 'Celery, raw', per100: { kcal: 14, fiber: 0 }, missing: ['fiber'], portions: [] }];
  const s = [{ _id: 'fdc-1', fdcId: 1, name: 'Celery, raw', per100: { kcal: 16, fiber: 1.6 }, missing: [], portions: [] }];
  const kale = mergeSources(f, s)[0];
  assert.equal(kale.per100.fiber, 1.6);
  assert.equal(kale.per100.kcal, 14);
  assert.deepEqual(kale.missing, []);
});

test('empty nutrient amounts are skipped, not zero', () => {
  const docs = buildFoods({ source: 'sr', units: [], categories: [], portions: [],
    foods: [{ fdc_id: '7', description: 'X' }],
    nutrients: [{ fdc_id: '7', nutrient_id: '1003', amount: '1' }, { fdc_id: '7', nutrient_id: '1004', amount: '1' }, { fdc_id: '7', nutrient_id: '1005', amount: '1' }, { fdc_id: '7', nutrient_id: '1008', amount: '' }] });
  assert.equal(docs[0].per100.kcal, 17);
});
