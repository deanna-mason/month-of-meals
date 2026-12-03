const { checkEnv } = require('./lib/startup');

// check .env before anything starts: a missing key stops here with its name, not later as a vague "try again"
const { errors, warnings } = checkEnv(process.env);
for (const line of warnings) console.warn(line);
if (errors.length) {
  for (const line of errors) console.error(line);
  process.exit(1);
}

const { createApp } = require('./lib/app');
const { getDb } = require('./lib/db');
const { makeEmbedder } = require('./lib/embeddings');
const { makeFoodSearch } = require('./lib/food-search');
const { graph } = require('./lib/graph');
const { makeRuns } = require('./lib/graph/runs');
const { getFoodsByIds } = require('./lib/plan/plate');

const port = Number(process.env.PORT) || 4000;
const embedder = makeEmbedder();

// the printable plan reads whole recipes (directions, notes) and the foods' numbers from Atlas
const RECIPE_FIELDS = { title: 1, servings: 1, ingredients: 1, directions: 1, profile: 1, source: 1 };
const getRecipes = async ids => {
  const docs = await (await getDb()).db.collection('recipes').find({ _id: { $in: ids } }, { projection: RECIPE_FIELDS }).toArray();
  return Object.fromEntries(docs.map(d => [d._id, d]));
};
const getFoods = async ids => getFoodsByIds(ids, (await getDb()).db.collection('foods'));

createApp({ searchFoods: makeFoodSearch({ getDb, embedder }), planner: makeRuns(graph), getRecipes, getFoods }).listen(port, () => console.log(`Meal planner on http://localhost:${port}`));
