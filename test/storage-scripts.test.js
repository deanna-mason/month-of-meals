const test = require('node:test');
const assert = require('node:assert/strict');
const { buildStorage, storageReport } = require('../scripts/build-storage');
const { storageUpdates, addStorageTo } = require('../scripts/add-storage');

const products = [{ ID: 423, Category_ID: 19, Name: 'Kale', Name_subtitle: null, Keywords: 'Kale', DOP_Refrigerate_Min: 3, DOP_Refrigerate_Max: 5, DOP_Refrigerate_Metric: 'Days' }];
const foods = [
  { fdcId: 1, name: 'Kale, raw', group: 'Vegetables and Vegetable Products' },
  { fdcId: 2, name: 'Big Mac', group: 'Fast Foods' }
];

test('buildStorage keeps only matched foods, keyed by fdcId', () => {
  assert.deepEqual(buildStorage(foods, products), { 1: { productId: 423, fridge: { min: 3, max: 5 }, freezer: null, pantry: null } });
});

test('storageReport shows coverage by group and sample rows', () => {
  const md = storageReport(foods, buildStorage(foods, products), products);
  assert.match(md, /1 of 2 foods matched \(50%\)/);
  assert.match(md, /\| Fast Foods \| 0 \| 1 \|/);
  assert.match(md, /\| Kale, raw \| Kale \| 3–5 d \| – \| – \|/);
});

test('storageUpdates sets storage per food, null when unmatched', () => {
  assert.deepEqual(storageUpdates([1, 2], { 1: { productId: 423 } }), [
    { updateOne: { filter: { fdcId: 1 }, update: { $set: { storage: { productId: 423 } } } } },
    { updateOne: { filter: { fdcId: 2 }, update: { $set: { storage: null } } } }
  ]);
});

function fakeDb(sampleDims) {
  const writes = [];
  const coll = () => ({
    findOne: async () => (sampleDims ? { embedding: { length: sampleDims } } : null),
    find: () => ({ toArray: async () => [{ fdcId: 1 }, { fdcId: 2 }] }),
    bulkWrite: async ops => { writes.push(ops.length); }
  });
  return { writes, db: { collection: coll } };
}

test('addStorageTo writes on the new cluster', async () => {
  const { writes, db } = fakeDb(1024);
  const problem = await addStorageTo(db, { uri: 'new', oldUri: 'old', storage: { 1: { productId: 423 } }, log: () => {} });
  assert.equal(problem, null);
  assert.deepEqual(writes, [2]);
});

test('addStorageTo never writes to the old cluster', async () => {
  const { writes, db } = fakeDb(4096);
  assert.match(await addStorageTo(db, { uri: 'new', oldUri: 'old', storage: {}, log: () => {} }), /4096/);
  assert.match(await addStorageTo(db, { uri: 'old', oldUri: 'old', storage: {}, log: () => {} }), /OLD cluster/);
  assert.deepEqual(writes, []);
});
