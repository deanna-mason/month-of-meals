const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeProfile } = require('../lib/plan/profile');
const { retrieveForSlots } = require('../lib/plan/retrieve');
const { checkWeek } = require('../lib/plan/check');
const { makeMonth, findSlot } = require('../lib/plan/month');
const { shoppingList } = require('../lib/plan/shopping');
const { draftWeekPrompt, fillBlockPrompt } = require('../lib/graph/prompts');
const { startState } = require('./helpers/graph-fixtures');
const { renderPrint } = require('../lib/pages/print');

const about = { age: 40, heightCm: 165, weightKg: 70 };
const targets = { kcal: 1900, protein: 110, sodiumMode: 'reasonable', sodiumMax: null };
const base = { meals: ['breakfast', 'lunch', 'snack', 'dinner'], allergies: [], dislikes: [] };
const doc = (id, extra = {}) => ({
  _id: id, title: `Recipe ${id}`, cuisine: 'indian', score: 0.8,
  names: ['rice'], lines: [{ name: 'rice', fdcId: 20, grams: 200 }],
  macros: { kcal: 570, protein: 40, carbs: 50, fat: 20, fiber: 3, sodium: 600 }, macroSource: 'usda',
  profile: { effort: '30 minutes, one pan' }, ...extra
});
const withProfile = (d, p) => ({ ...d, profile: { ...d.profile, ...p } });
function fakeDeps(docs) {
  const pipelines = [];
  return {
    pipelines,
    embedder: { queries: async texts => texts.map(() => [0.1]) },
    recipes: { aggregate: p => { pipelines.push(p); const i = pipelines.length - 1; return { toArray: async () => (typeof docs === 'function' ? docs(i) : docs) }; } },
    allCuisines: async () => ['indian', 'thai'], storage: {}
  };
}
const run = async (docs, profile = base, slotId = 'w1-lunch-2', plan = makeMonth(profile, targets)) =>
  (await retrieveForSlots([{ slotId, query: 'x' }], { plan, weekIndex: 0, profile, targets, deps: fakeDeps(docs) }))[slotId];

test('profile: moreOf, lessOf, effort and shortList defaults and cleaning', () => {
  const d = normalizeProfile({ about });
  assert.deepEqual([d.moreOf, d.lessOf, d.shortList], [[], [], false]);
  assert.deepEqual(d.effort, { breakfast: 'any', lunch: 'any', dinner: 'any' });
  const p = normalizeProfile({ about, moreOf: [' Fish ', 'fish'], lessOf: ['Pasta'], effort: { breakfast: 'none' }, shortList: true });
  assert.deepEqual([p.moreOf, p.lessOf, p.shortList], [['fish'], ['pasta'], true]);
  assert.deepEqual(p.effort, { breakfast: 'none', lunch: 'any', dinner: 'any' });
  assert.throws(() => normalizeProfile({ about, effort: { lunch: 'lots' } }));
});

test('more of +0.04, less of -0.06, once per list; plural and singular both match', async () => {
  const docs = [doc('plain'), doc('fish', { title: 'Baked fish', names: ['fish'] }), doc('pasta', { names: ['Pastas', 'pasta'] }), doc('both', { names: ['fish', 'pasta', 'beans'] })];
  const out = await run(docs, { ...base, moreOf: ['fish', 'beans'], lessOf: ['pasta'] });
  const score = id => out.find(c => c.recipeId === id).score;
  assert.equal(score('plain'), 0.8);
  assert.equal(score('fish'), 0.84);
  assert.equal(score('pasta'), 0.74);
  assert.equal(score('both'), 0.78);
  const beans = await run([doc('b', { ingredients: ['1 can black bean'] })], { ...base, moreOf: ['beans'] });
  assert.equal(beans[0].score, 0.84);
});

test('effort none drops a 15-minute recipe and a quick one that does not keep; keeps a 5-minute one that keeps 3 days', async () => {
  const docs = [
    doc('slow', { profile: { effort: '15 minutes hands-on', makeAhead: 'Keeps 3 days' } }),
    doc('quick', { profile: { effort: '5 minutes hands-on', makeAhead: 'Best fresh' } }),
    doc('ahead', { profile: { effort: '5 minutes hands-on', makeAhead: 'Keeps 3 days' } })
  ];
  const none = await run(docs, { ...base, effort: { lunch: 'none' } });
  assert.deepEqual(none.map(c => c.recipeId), ['ahead']);
  assert.deepEqual(none[0].warnings, []);
  // little: 20 minutes or made ahead
  const little = await run(docs, { ...base, effort: { lunch: 'little' } });
  assert.deepEqual(little.map(c => c.recipeId).sort(), ['ahead', 'quick', 'slow']);
  const strict = await run([doc('slow', { profile: { effort: '40 minutes hands-on', makeAhead: 'Best fresh' } })], { ...base, effort: { lunch: 'little' } });
  assert.equal(strict.length, 1);
  assert.equal((await run(docs, { ...base, effort: { lunch: 'none' } }, 'w1-dinner-2')).length, 3);
});

test('effort fallback: any cuisine first, then no effort filter with a warning', async () => {
  const hard = doc('hard', { profile: { effort: '45 minutes hands-on', makeAhead: 'Best fresh' } });
  const profile = { ...base, effort: { lunch: 'none' } };
  const deps = fakeDeps([hard]);
  const plan = makeMonth(profile, targets);
  const out = (await retrieveForSlots([{ slotId: 'w1-lunch-2', query: 'x', cuisine: 'thai' }], { plan, weekIndex: 0, profile, targets, deps }))['w1-lunch-2'];
  assert.equal(out.length, 1);
  assert.ok(out[0].warnings.includes('More hands-on than you asked for'));
  // thai and any-cuisine found nothing within the effort; the third search drops the effort filter
  assert.equal(deps.pipelines.length, 3);
  const small = { ...hard, macros: { ...hard.macros, kcal: 190, protein: 11 } };
  const snack = await run([small], { ...base, effort: { lunch: 'none', snack: 'none' } }, 'w1-snack-1');
  assert.equal(snack.length, 1);
  assert.deepEqual(snack[0].warnings, []);
});

test('shortList: anchor and reuse bonuses x3, and -0.02 per food new to the plan (cap -0.1)', async () => {
  const profile = { ...base, shortList: true };
  const plan = makeMonth(profile, targets);
  plan.weeks[0].anchors = [{ name: 'kale', fdcId: 50 }];
  plan.weeks[0].slots[3].fill = { type: 'plate', items: [{ fdcId: 60, grams: 100 }, { fdcId: 70, grams: 100 }], macros: { kcal: 600 } };
  const deps = fakeDeps([
    doc('anchor', { lines: [{ name: 'kale', fdcId: 50 }] }),
    doc('reuse', { lines: [{ name: 'spinach', fdcId: 60 }] }),
    doc('known', { lines: [{ name: 'rice', fdcId: 70 }] }),
    doc('new2', { lines: [{ name: 'a', fdcId: 1 }, { name: 'b', fdcId: 2 }] }),
    doc('new8', { lines: Array.from({ length: 8 }, (_, i) => ({ name: `n${i}`, fdcId: 100 + i })) })
  ]);
  deps.storage = { 60: { fridge: { min: 3, max: 7 } } };
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-2', query: 'x' }], { plan, weekIndex: 0, profile, targets, deps });
  const score = id => out['w1-lunch-2'].find(c => c.recipeId === id).score;
  assert.equal(score('anchor'), 0.95);
  assert.equal(score('reuse'), 0.89);   // 0.8 + 3 x 0.03 (a used food is not new)
  assert.equal(score('known'), 0.8);
  assert.equal(score('new2'), 0.76);
  assert.equal(score('new8'), 0.7);
  assert.equal((await run([doc('new2', { lines: [{ name: 'a', fdcId: 1 }] })]))[0].score, 0.8);
});

test('shortList: pantry foods are not new', async () => {
  const profile = { ...base, shortList: true, pantry: [{ text: 'rice', fdcId: 20 }] };
  const out = await run([doc('p')], profile);
  // a pantry food earns the anchor bonus (x3), and no new-food penalty
  assert.equal(out[0].score, 0.95);
});

test('keep for span: +0.03 for a slot over 2 days when it keeps that long or freezes', async () => {
  const profile = { ...base, repeat: { lunch: 'halves' } };
  const plan = makeMonth(profile, targets);
  assert.equal(findSlot(plan, 'w1-lunch-1').slot.days.length, 4);
  const out = await run([
    doc('keeps4', { profile: { effort: 'x', makeAhead: 'Keeps 4 days' } }),
    doc('keeps3', { profile: { effort: 'x', makeAhead: 'Keeps 3 days' } }),
    doc('freezes', { profile: { effort: 'x', makeAhead: 'Keeps 2 days; freezes 2 months' } }),
    doc('fresh', { profile: { effort: 'x', makeAhead: 'Best fresh' } })
  ], profile, 'w1-lunch-1', plan);
  const score = id => out.find(c => c.recipeId === id).score;
  assert.deepEqual(['keeps4', 'keeps3', 'freezes', 'fresh'].map(score), [0.83, 0.8, 0.83, 0.8]);
  const two = await run([doc('keeps4', { profile: { effort: 'x', makeAhead: 'Keeps 4 days' } })]);
  assert.equal(two[0].score, 0.8);
});

const recipe = (id, names = []) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal: 950, protein: 55, carbs: 0, fat: 0, fiber: 0, sodium: 500 }, fdcIds: [], names, ingredients: [], warnings: [] });
function pastaWeek(count, profile) {
  const plan = makeMonth(profile, targets);
  let n = 0;
  for (const s of plan.weeks[0].slots) s.fill = recipe(`r${n++}`, n <= count ? ['whole wheat pasta'] : []);
  return plan;
}

test('less-of: a word in 2 slots is fine; the 3rd slot on is a fixable problem, one per slot', () => {
  const profile = { meals: ['lunch', 'dinner'], allergies: [], dislikes: [], lessOf: ['pasta'] };
  const two = checkWeek(pastaWeek(2, profile), 0, { targets, profile });
  assert.deepEqual(two, []);
  const plan = pastaWeek(4, profile);
  const four = checkWeek(plan, 0, { targets, profile });
  assert.deepEqual(four.map(p => p.kind), ['less-of', 'less-of']);
  assert.deepEqual(four.map(p => p.slotId), [plan.weeks[0].slots[2].id, plan.weeks[0].slots[3].id]);
  assert.equal(four[0].message, 'Pasta is in 4 meals this week (you asked for less)');
  const three = checkWeek(pastaWeek(3, profile), 0, { targets, profile });
  assert.equal(three[0].message, 'Pasta is in 3 meals this week (you asked for less)');
  assert.deepEqual(checkWeek(pastaWeek(4, profile), 0, { targets, profile: { ...profile, lessOf: [] } }), []);
});

test('less-of: meals out are not counted', () => {
  const profile = { meals: ['lunch', 'dinner'], allergies: [], dislikes: [], lessOf: ['pasta'] };
  const plan = pastaWeek(2, profile);
  const slot = plan.weeks[0].slots[5];
  slot.fill = { type: 'out', label: 'Pasta night out', macros: { kcal: 950, protein: 55, sodium: 500 } };
  assert.deepEqual(checkWeek(plan, 0, { targets, profile }), []);
});

test('prompts: more/less line only when set; shortList asks for 3 anchors; effort marks slots', () => {
  const s = startState({ intake: { moreOf: ['fish'], lessOf: ['pasta'], effort: { lunch: 'none', dinner: 'little' }, shortList: true } });
  const draft = draftWeekPrompt(s);
  assert.match(draft[1].content, /More of: fish\. Less of: pasta\./);
  assert.match(draft[0].content, /Pick 3 fresh/);
  s.plan.weeks[0].slots.filter(x => x.part === 0).forEach(x => { x.theme = 'thai'; });
  const block = fillBlockPrompt({ ...s, part: 0 });
  assert.match(block[1].content, /w1-lunch-1 \(Mon\+Tue lunch\) \(no-cook\)/);
  assert.match(block[1].content, /w1-dinner-1 \(Mon\+Tue dinner\) \(quick\)/);
  assert.doesNotMatch(block[1].content, /breakfast\) \(/);
  assert.match(block[0].content, /build_plate fits it best/);
  const plain = startState();
  assert.doesNotMatch(draftWeekPrompt(plain)[1].content, /More of/);
  assert.match(draftWeekPrompt(plain)[0].content, /3-4 fresh/);
  assert.doesNotMatch(fillBlockPrompt({ ...plain, part: 0 })[0].content, /no-cook/);
});

test('shopping counts: a week\'s fresh rows plus the once-only buys it uses; no staples, pantry or typed foods', () => {
  const { plan } = startState();
  const slot = (w, kind, part) => plan.weeks[w].slots.find(s => s.kind === kind && s.part === part);
  slot(0, 'dinner', 0).fill = { type: 'recipe', title: 'A', portion: 1, servings: 4, macros: {}, lines: [{ name: 'chicken', fdcId: 1, grams: 400 }, { name: 'rice', fdcId: 2, grams: 200 }, { name: 'oil', fdcId: 4, grams: 10 }, { name: 'peas', fdcId: 6, grams: 100 }] };
  slot(1, 'dinner', 0).fill = { type: 'plate', items: [{ fdcId: 2, name: 'Rice', grams: 100 }], macros: {} };
  const foods = { 1: { name: 'Chicken, raw' }, 2: { name: 'Rice, white, raw' }, 4: { name: 'Oil, olive', group: 'Fats and Oils' }, 6: { name: 'Peas' } };
  const storage = { 1: { fridge: { max: 2 } }, 2: { pantry: { max: 730 } }, 4: { pantry: { max: 365 } }, 6: { fridge: { max: 5 } } };
  const list = shoppingList(plan, { foods, storage, profile: { pantry: [{ text: 'peas', fdcId: 6 }] } });
  // week 1: chicken (fresh) + rice (monthly); week 2: rice (monthly); peas have, oil staple
  assert.deepEqual(list.counts, [2, 1, 0, 0]);
});

test('print: each week section shows its count, and how many items the week uses in all', () => {
  const { plan, profile } = startState();
  const shopping = { monthly: [], staples: [], check: [], have: [], typed: [], counts: [12, 1, 0, 3], weeks: [0, 1, 2, 3].map(week => ({ week, fresh: week === 1 ? [{ fdcId: 5, name: 'Spinach, raw', grams: 100, count: '1 bag', note: null }] : [] })) };
  const html = renderPrint({ profile, targets, plan, prep: {}, shoppingList: shopping }, { recipes: {}, foods: {} });
  assert.match(html, /Week 1 fresh<\/h3><span class="count">0 items<\/span><\/header><p class="sub">bought the week it is eaten; the week uses 12 items in all<\/p>/);
  assert.match(html, /the week uses 1 item in all/);
});

test('less-of: only meals the planner can change count toward the 2; snacks and fixed meals never do', () => {
  const profile = { meals: ['lunch', 'snack', 'dinner'], allergies: [], dislikes: [], lessOf: ['pasta'] };
  const plan = makeMonth(profile, targets);
  const slots = plan.weeks[0].slots;
  const pastaPlate = { type: 'plate', items: [{ fdcId: 1, name: 'Pasta salad', grams: 100 }], macros: { kcal: 200, protein: 10, sodium: 0 }, warnings: [] };
  let n = 0;
  for (const s of slots) s.fill = s.kind === 'snack' ? structuredClone(pastaPlate) : recipe(`r${n++}`, []);
  const meals = slots.filter(s => s.kind !== 'snack');
  for (const s of meals.slice(0, 2)) s.fill.names = ['whole wheat pasta'];
  assert.deepEqual(checkWeek(plan, 0, { targets, profile }).filter(p => p.kind === 'less-of'), []);
  // a third meal: that one is flagged, and the count says 3 meals
  meals[2].fill.names = ['whole wheat pasta'];
  const less = checkWeek(plan, 0, { targets, profile }).filter(p => p.kind === 'less-of');
  assert.deepEqual(less.map(p => p.slotId), [meals[2].id]);
  assert.equal(less[0].message, 'Pasta is in 3 meals this week (you asked for less)');
});

test('pantry + anchors: the combined bonus is capped (3 anchors, or the week\'s own count); no pantry is unchanged', async () => {
  const lines = ids => ids.map(id => ({ name: `food ${id}`, fdcId: id, grams: 50 }));
  const pantry = [1, 2, 3, 4, 5, 6].map(id => ({ text: `food ${id}`, fdcId: id }));
  const six = [doc('six', { lines: lines([1, 2, 3, 4, 5, 6]) })];
  // six pantry foods earn what three anchors would, not six
  assert.equal((await run(six, { ...base, pantry }))[0].score, 0.95);
  // with "keep my list short" (x3): still capped at three anchors' worth
  assert.equal((await run(six, { ...base, pantry, shortList: true }))[0].score, 1.25);
  // no pantry: a week with 4 anchors, a recipe using all 4, earns all 4
  const plan = makeMonth(base, targets);
  plan.weeks[0].anchors = [11, 12, 13, 14].map(id => ({ name: `a${id}`, fdcId: id }));
  const four = [doc('four', { lines: lines([11, 12, 13, 14]) })];
  assert.equal((await run(four, base, 'w1-lunch-2', plan))[0].score, 1);
});
