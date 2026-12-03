const test = require('node:test');
const assert = require('node:assert/strict');
const { toUploadDocs, checkTarget } = require('../scripts/upload');

test('refuses the old cluster', () => {
  assert.match(checkTarget({ uri: 'a', oldUri: 'a', sampleDims: null }), /OLD cluster/);
  assert.match(checkTarget({ uri: 'b', oldUri: 'a', sampleDims: 4096 }), /4096/);
  assert.match(checkTarget({ uri: '', oldUri: 'a', sampleDims: null }), /not set/);
  assert.equal(checkTarget({ uri: 'b', oldUri: 'a', sampleDims: null }), null);
  assert.equal(checkTarget({ uri: 'b', oldUri: 'a', sampleDims: 1024 }), null);
});

test('attaches each row of the vector file as a binary embedding', () => {
  const docs = toUploadDocs([{ _id: 'a' }, { _id: 'b' }], new Float32Array([1, 0, 0, 1]), 2);
  assert.deepEqual(Array.from(docs[1].embedding.toFloat32Array()), [0, 1]);
});

test('row count mismatch throws', () => {
  assert.throws(() => toUploadDocs([{ _id: 'a' }], new Float32Array([1, 0, 0, 1]), 2), /2 vectors for 1 docs/);
});

const { uploadTo } = require('../scripts/upload');
function fakeDb(sampleDims) {
  const calls = [];
  const coll = name => ({
    findOne: async () => (sampleDims ? { embedding: { length: sampleDims } } : null),
    deleteMany: async filter => { calls.push(['deleteMany', name, filter]); },
    insertMany: async docs => { calls.push(['insertMany', name, docs.length]); }
  });
  return { calls, db: { collection: coll } };
}
const loadDocs = () => [{ _id: 'a' }, { _id: 'b' }];

test('--replace deletes each collection before inserting', async () => {
  const { calls, db } = fakeDb(1024);
  const problem = await uploadTo(db, { uri: 'new', oldUri: 'old', replace: true, loadDocs, log: () => {} });
  assert.equal(problem, null);
  assert.deepEqual(calls, [
    ['deleteMany', 'foods', {}], ['insertMany', 'foods', 2],
    ['deleteMany', 'recipes', {}], ['insertMany', 'recipes', 2]
  ]);
});
test('without --replace nothing is deleted', async () => {
  const { calls, db } = fakeDb(null);
  await uploadTo(db, { uri: 'new', oldUri: 'old', replace: false, loadDocs, log: () => {} });
  assert.equal(calls.filter(c => c[0] === 'deleteMany').length, 0);
});
test('--replace never deletes on the old cluster', async () => {
  const { calls, db } = fakeDb(4096);
  const problem = await uploadTo(db, { uri: 'new', oldUri: 'old', replace: true, loadDocs, log: () => {} });
  assert.match(problem, /4096/);
  assert.deepEqual(calls, []);
});
