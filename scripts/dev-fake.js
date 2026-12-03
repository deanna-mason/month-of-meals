// The app on $PORT (default 4100) with a fake planner (no model server, Atlas or JEV): npm run dev:fake. Plans at start: REVIEW,
// DONE, SHORT, OLD (410), RESTARTED (read-only). Switches: GET /fake/set?slow=&sodium=&fail=&conflict=&prepMs=&...
const fs = require('fs');
const path = require('path');
const { createApp } = require('../lib/app');
const { makeFakePlanner } = require('../test/helpers/fake-planner');
const month = require('../test/fixtures/plan-month.json');
const short = require('../test/fixtures/plan-short.json');

const PORT = Number(process.env.PORT) || 4100;
const IDS = {
  REVIEW: '10000000-0000-4000-8000-000000000001',
  DONE: '10000000-0000-4000-8000-000000000002',
  SHORT: '10000000-0000-4000-8000-000000000003',
  OLD: '10000000-0000-4000-8000-000000000004',
  RESTARTED: '10000000-0000-4000-8000-000000000005'
};
const OLD_PLAN = { profile: month.profile, targets: month.targets, plan: { weeks: [{ blocks: [] }] }, approved: [] };
// saved after week 1's approval, then the server restarted: no planner has it, only the file (approve saves it)
const RESTARTED_PLAN = { ...month, approved: [0], prep: { 0: month.prep[0] }, shoppingList: null };

const fake = makeFakePlanner({ saved: month });
fake.seed(IDS.REVIEW, { stage: 'review', week: 1 });
fake.seed(IDS.DONE, { stage: 'done' });
const fakeShort = makeFakePlanner({ saved: short });
fakeShort.seed(IDS.SHORT, { stage: 'done' });

const owner = id => (id === IDS.SHORT ? fakeShort : fake);
const planner = new Proxy(fake, {
  get(target, name) {
    if (name === 'run' || name === 'set' || name === 'seed' || name === 'flags') return target[name];
    return (threadId, ...rest) => owner(threadId)[name](threadId, ...rest);
  }
});

// (REVIEW has no saved file: it is a plan still being reviewed, so nothing of the finished plan is served for it)
const loadPlanFile = id => ({ [IDS.OLD]: OLD_PLAN, [IDS.DONE]: month, [IDS.SHORT]: short, [IDS.RESTARTED]: RESTARTED_PLAN })[id] ?? null;

const dataFile = name => path.join(__dirname, '..', 'data', name);
let foods;
const loadFoods = () => (foods ??= fs.existsSync(dataFile('foods.json')) ? JSON.parse(fs.readFileSync(dataFile('foods.json'), 'utf8')) : []);
let recipes;
const loadRecipes = () => (recipes ??= fs.existsSync(dataFile('recipes.json')) ? new Map(JSON.parse(fs.readFileSync(dataFile('recipes.json'), 'utf8')).map(r => [r._id, r])) : new Map());

// the food lookup the pantry box uses takes a few seconds for real: matchMs (GET /fake/set?matchMs=1500) slows it so
// "checking…" shows; "frozen spinach" always has the same match, even without data/foods.json
let matchMs = 0;
const FIXED_FOODS = { 'frozen spinach': { fdcId: 169287, name: 'Spinach, frozen, chopped or leaf, unprepared', score: 1 } };
const searchFoods = async (q, { limit = 5 } = {}) => {
  if (FIXED_FOODS[q.toLowerCase().trim()]) return [FIXED_FOODS[q.toLowerCase().trim()]];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return loadFoods().filter(f => words.every(w => f.name.toLowerCase().includes(w)))
    .sort((a, b) => a.name.length - b.name.length).slice(0, limit).map(f => ({ ...f, score: 1 }));
};
const getRecipes = async ids => Object.fromEntries(ids.map(id => [id, loadRecipes().get(id)]).filter(([, r]) => r));
const getFoods = async ids => Object.fromEntries(loadFoods().filter(f => ids.includes(f.fdcId)).map(f => [f.fdcId, f]));

const app = createApp({ searchFoods, planner, getRecipes, getFoods, loadPlanFile });
app.get('/fake/set', (req, res) => {
  const q = req.query;
  const options = {};
  for (const key of ['sodium', 'fail', 'conflict', 'prepFail', 'askChange', 'fixRound']) if (q[key] !== undefined) options[key] = q[key] === '1';
  if (q.fail === 'setup') options.fail = 'setup';
  for (const key of ['slow', 'prepMs', 'prepWaitMs']) if (q[key] !== undefined) options[key] = Number(q[key]);
  if (q.matchMs !== undefined) matchMs = Number(q.matchMs) || 0;
  fake.set(options);
  fakeShort.set(options);
  res.json(options);
});

// matchMs: the whole match call waits (a pinned name never reaches searchFoods, so the wait goes in front)
const outer = require('express')();
outer.post('/api/foods/match', (req, res, next) => (matchMs ? setTimeout(next, matchMs) : next()));
outer.use(app);

outer.listen(PORT, () => {
  console.log(`Meal planner with a fake planner on http://localhost:${PORT}`);
  for (const [name, id] of Object.entries(IDS)) console.log(`  ${name}: ${id}`);
});
