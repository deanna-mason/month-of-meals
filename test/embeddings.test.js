const test = require('node:test');
const assert = require('node:assert/strict');
const { shorten, makeEmbedder, INSTRUCTIONS } = require('../lib/embeddings');

const norm = v => Math.sqrt(v.reduce((s, x) => s + x * x, 0));

test('shorten keeps the first N numbers and rescales to unit length', () => {
  const v = shorten([3, 4, 100, 100], 2);
  assert.equal(v.length, 2);
  assert.ok(Math.abs(v[0] - 0.6) < 1e-9 && Math.abs(v[1] - 0.8) < 1e-9);
});

test('shorten of an all-zero vector stays zero instead of NaN', () => {
  assert.deepEqual(shorten([0, 0, 0], 2), [0, 0]);
});

test('query adds the instruction for its kind and shortens', async () => {
  const seen = [];
  const base = {
    embedQuery: async t => { seen.push(t); return Array.from({ length: 4096 }, (_, i) => (i < 1024 ? 1 : 9)); },
    embedDocuments: async ts => ts.map(() => Array(4096).fill(1))
  };
  const e = makeEmbedder(base);
  const v = await e.query('2 cups kale', 'food');
  assert.equal(seen[0], INSTRUCTIONS.food + '2 cups kale');
  assert.equal(v.length, 1024);
  assert.ok(Math.abs(norm(v) - 1) < 1e-9);
  const docs = await e.documents(['a', 'b']);
  assert.equal(docs.length, 2);
  assert.equal(docs[0].length, 1024);
});

test('queries embeds many asks in one documents call, each with the instruction', async () => {
  let calls = 0; let got;
  const base = { embedQuery: async () => { throw new Error('not used'); }, embedDocuments: async ts => { calls++; got = ts; return ts.map(() => Array(4096).fill(1)); } };
  const vs = await makeEmbedder(base).queries(['a', 'b'], 'recipe');
  assert.equal(calls, 1);
  assert.deepEqual(got, [INSTRUCTIONS.recipe + 'a', INSTRUCTIONS.recipe + 'b']);
  assert.equal(vs.length, 2);
});

test('an unknown kind throws instead of sending "undefined" as the instruction', async () => {
  const base = { embedQuery: async () => Array(4096).fill(1), embedDocuments: async ts => ts.map(() => Array(4096).fill(1)) };
  const e = makeEmbedder(base);
  await assert.rejects(e.query('x', 'foods'), /Unknown embedding kind: foods/);
  await assert.rejects(e.queries(['x'], undefined), /Unknown embedding kind: undefined/);
});
