// Made-up person, foods and fake services for graph tests. No model server, Atlas or JEV needed.
const { normalizeProfile, makePendingProfiles } = require('../../lib/plan/profile');
const { makeSwaps } = require('../../lib/plan/swaps');
const { makeDislikes, makeChanges } = require('../../lib/plan/dislikes');
const { makeTargets } = require('../../lib/plan/targets');
const { makeMonth } = require('../../lib/plan/month');
const SNACKS = require('../../lib/plan/snacks.json');
const { fakeJev } = require('./fake-jev');
const { makePrepJobs } = require('../../lib/prep/jobs');

// a prep job store whose runs return an empty sheet at once; `inputs` records what each run was given
function fakePrepJobs(run = async input => ({ sheet: { week: input.week, sessions: [], cookFresh: [] }, trace: [], error: null })) {
  const inputs = [];
  const jobs = makePrepJobs(async input => { inputs.push(input); return run(input); });
  jobs.inputs = inputs;
  return jobs;
}

const intake = { about: { sex: 'female', age: 40, heightCm: 165, weightKg: 75, activity: 'light', goal: 'lose' }, likes: ['chicken'], dislikes: ['cilantro'], allergies: ['peanut'] };

// per-100 g numbers; the snack sets' foods plus a few plate foods
const food = (fdcId, name, per100) => ({ fdcId, name, per100: { carbs: 0, fat: 0, fiber: 0, sodium: 0, ...per100 }, portions: [] });
const FOODS = {
  ...Object.fromEntries(SNACKS.sets.flatMap(s => s.items).map(i => [i.fdcId, food(i.fdcId, i.name, { kcal: 100, protein: 8 })])),
  171477: food(171477, 'Chicken breast, roasted', { kcal: 165, protein: 31 }),
  168462: food(168462, 'Spinach, raw', { kcal: 23, protein: 2.9 }),
  171265: food(171265, 'Peanuts, raw', { kcal: 567, protein: 25.8 }),
  169383: food(169383, 'Pickles, cucumber, dill', { kcal: 12, protein: 0.5, sodium: 875 })
};
// test-only names, so the pins and the local name map never answer before the fake search
const FOOD_IDS = { 'zz chicken': 171477, 'zz spinach': 168462, 'zz peanuts': 171265, 'zz pickles': 169383 };

// Recipe docs that fit any slot (portion = slot kcal / 500), a new id for every search result.
// names: what every recipe is made of (the less-of and more-of words match these)
function fakeRetrieve({ perSearch = 5, empty = () => false, names = ['chicken'] } = {}) {
  let n = 0;
  const pipelines = [];
  return {
    pipelines,
    embedder: { queries: async texts => texts.map(() => [0.1]) },
    allCuisines: async () => ['thai', 'mexican', 'italian', 'greek'],
    storage: {},
    recipes: {
      aggregate: p => {
        pipelines.push(p);
        const none = empty(p);
        return { toArray: async () => (none ? [] : Array.from({ length: perSearch }, (_, i) => ({
          _id: `r${++n}`, title: `Recipe ${n}`, cuisine: 'thai', score: 0.9 - i * 0.01,
          names: [...names], lines: [{ name: 'chicken', fdcId: 171477, grams: 200 }], ingredients: ['200 g chicken'],
          macros: { kcal: 500, protein: 35, carbs: 40, fat: 15, fiber: 4, sodium: 400 }, macroSource: 'usda', profile: { effort: '30 minutes' }
        }))) };
      }
    }
  };
}

const fakeSearchFoods = async name => {
  const id = FOOD_IDS[name];
  return id ? [{ fdcId: id, name: FOODS[id].name, group: 'x', score: 0.95 }] : [];
};

function fakeDeps(extra = {}) {
  const getFoodsCalls = [];
  const saved = [];
  return {
    jev: fakeJev(),
    retrieve: fakeRetrieve(),
    searchFoods: fakeSearchFoods,
    getFoods: async ids => { getFoodsCalls.push(ids); return Object.fromEntries(ids.filter(id => FOODS[id]).map(id => [id, FOODS[id]])); },
    // approve and shopping save here instead of data/plans (a closure, so it works however it's called)
    saved,
    savePlan: (id, plan) => { saved.push({ id, plan }); },
    prepJobs: fakePrepJobs(),
    swaps: makeSwaps(),
    dislikes: makeDislikes(),
    changes: makeChanges(),
    pendingProfiles: makePendingProfiles(),
    getFoodsCalls,
    ...extra
  };
}

function startState(extra = {}) {
  const profile = normalizeProfile({ ...intake, ...(extra.intake || {}) });
  const targets = makeTargets(profile);
  const { intake: _, ...rest } = extra;
  return { profile, targets, plan: makeMonth(profile, targets), week: 0, part: 0, mode: 'build', tries: 0, requests: [], plates: [], candidates: {}, problems: [], ...rest };
}

module.exports = { intake, FOODS, FOOD_IDS, fakeRetrieve, fakeSearchFoods, fakeDeps, fakePrepJobs, startState };
