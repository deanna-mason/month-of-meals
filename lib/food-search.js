const { toBinary } = require('./vectors');

function buildFoodPipeline(vector, limit) {
  return [
    { $vectorSearch: { index: 'food_vector_index', path: 'embedding', queryVector: toBinary(vector), numCandidates: Math.max(100, limit * 20), limit } },
    { $project: { _id: 0, fdcId: 1, name: 1, group: 1, per100: 1, missing: 1, portions: 1, score: { $meta: 'vectorSearchScore' } } }
  ];
}

async function searchFoods(q, { limit = 5 } = {}, { collection, embedder }) {
  const vector = await embedder.query(q, 'food');
  return collection.aggregate(buildFoodPipeline(vector, limit)).toArray();
}

function makeFoodSearch({ getDb, embedder }) {
  return async (q, opts) => searchFoods(q, opts, { collection: (await getDb()).db.collection('foods'), embedder });
}

module.exports = { buildFoodPipeline, searchFoods, makeFoodSearch };
