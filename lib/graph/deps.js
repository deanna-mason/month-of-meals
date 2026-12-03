// Everything the graph's nodes talk to: chat model, JEV, Atlas, food numbers. Made on first use so requiring the
// graph never connects; tests swap in fakes with setDeps.
const { makeModel } = require('../model');
const { makeSend } = require('../jev');
const { getDb } = require('../db');
const { makeEmbedder } = require('../embeddings');
const { makeFoodSearch } = require('../food-search');
const { makeRetrieveDeps } = require('../plan/retrieve');
const { getFoodsByIds } = require('../plan/plate');
const { loadStorage } = require('../storage/match-storage');
const { savePlanFile } = require('../plan/saved-plans');
// made at load, outside any graph run (see lib/prep/jobs.js)
const { prepJobs } = require('../prep/jobs');
const { swaps } = require('../plan/swaps');
const { dislikes, changes } = require('../plan/dislikes');
const { pendingProfiles } = require('../plan/profile');

function liveDeps() {
  const embedder = makeEmbedder();
  return {
    model: makeModel(),
    thinkingModel: makeModel({ thinking: true }),
    jev: makeSend(),
    retrieve: makeRetrieveDeps({ getDb, embedder, storage: loadStorage() }),
    searchFoods: makeFoodSearch({ getDb, embedder }),
    getFoods: async ids => getFoodsByIds(ids, (await getDb()).db.collection('foods')),
    savePlan: savePlanFile,
    prepJobs,
    swaps,
    // "didn't like it": dishes disliked while a plan runs, and the changes waiting for their week's review
    dislikes,
    changes,
    // preferences edited while a plan runs, waiting for its next review question (then the weeks are rebuilt)
    pendingProfiles
  };
}

let deps;
const getDeps = () => (deps ??= liveDeps());
// tests: setDeps({ model, thinkingModel, jev, retrieve, searchFoods, getFoods, savePlan, prepJobs, swaps, dislikes,
// changes, pendingProfiles }); setDeps() goes back to live
const setDeps = fakes => { deps = fakes; };

module.exports = { getDeps, setDeps };
