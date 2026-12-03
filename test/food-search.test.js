const test = require('node:test');
const assert = require('node:assert/strict');
const { searchFoods, buildFoodPipeline, makeFoodSearch } = require('../lib/food-search');

test('pipeline: food index, 1024 vector, projection with score', () => {
  const p = buildFoodPipeline([0.1], 5);
  assert.equal(p[0].$vectorSearch.index, 'food_vector_index');
  assert.equal(p[0].$vectorSearch.limit, 5);
  assert.equal(p[1].$project.embedding, undefined);
  assert.deepEqual(p[1].$project.score, { $meta: 'vectorSearchScore' });
  // so callers can tell sodium 0 from sodium unknown
  assert.equal(p[1].$project.missing, 1);
});

test('searchFoods embeds with the food instruction and maps results', async () => {
  let kind;
  const embedder = { query: async (t, k) => { kind = k; return [0.1]; } };
  const collection = { aggregate: () => ({ toArray: async () => [{ fdcId: 1, name: 'Onions, raw', group: 'V', per100: { kcal: 40 }, portions: [], score: 0.9 }] }) };
  const r = await searchFoods('onion', {}, { collection, embedder });
  assert.equal(kind, 'food');
  assert.equal(r[0].name, 'Onions, raw');
});

test('makeFoodSearch searches the foods collection with the embedder', async () => {
  let used, pipeline;
  const db = { collection: name => { used = name; return { aggregate: p => { pipeline = p; return { toArray: async () => [{ fdcId: 7 }] }; } }; } };
  const embedder = { query: async () => [0.2] };
  const search = makeFoodSearch({ getDb: async () => ({ db }), embedder });
  const r = await search('kale', { limit: 3 });
  assert.equal(used, 'foods');
  assert.equal(pipeline[0].$vectorSearch.limit, 3);
  assert.deepEqual(r, [{ fdcId: 7 }]);
});
