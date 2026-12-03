const test = require('node:test');
const assert = require('node:assert/strict');
const { retrieveForSlots, makeRetrieveDeps, buildRecipePipeline, candidateLine, shortEffort, missingEquipment } = require('../lib/plan/retrieve');
const { makeMonth } = require('../lib/plan/month');

// Made-up targets. Lunch budget = 570 kcal / 33 g protein.
const targets = { kcal: 1900, protein: 110, sodiumMode: 'reasonable', sodiumMax: null };
const profile = { meals: ['breakfast', 'lunch', 'snack', 'dinner'], allergies: [], dislikes: [] };

const doc = (id, extra = {}) => ({
  _id: id, title: `Recipe ${id}`, cuisine: 'indian', score: 0.8,
  names: ['chicken thighs', 'rice'], lines: [{ name: 'chicken thighs', fdcId: 10, grams: 450 }, { name: 'rice', fdcId: 20, grams: 200 }],
  macros: { kcal: 570, protein: 40, carbs: 50, fat: 20, fiber: 3, sodium: 600 }, macroSource: 'usda',
  profile: { effort: '30 minutes, one pan' }, ...extra
});

function fakeDeps(docsBySearch) {
  const pipelines = [];
  let embedCalls = 0;
  return {
    pipelines,
    embedCalls: () => embedCalls,
    embedder: { queries: async (texts, kind) => { embedCalls++; assert.equal(kind, 'recipe'); return texts.map(() => [0.1, 0.2]); } },
    recipes: { aggregate: p => { pipelines.push(p); const i = pipelines.length - 1; return { toArray: async () => (typeof docsBySearch === 'function' ? docsBySearch(i, p) : docsBySearch) }; } },
    allCuisines: async () => ['indian', 'indian-american', 'thai'],
    storage: {}
  };
}

const ctx = (deps, plan = makeMonth(profile, targets), extra = {}) => ({ plan, weekIndex: 0, profile, targets, deps, ...extra });

test('pipeline: recipe index, 1024 binary vector, meal role plus cuisine and diet filters', () => {
  const p = buildRecipePipeline([0.5], { mealRole: 'dinner-main', cuisines: ['thai'], diet: 'vegan' });
  const vs = p[0].$vectorSearch;
  assert.equal(vs.index, 'recipe_vector_index');
  assert.equal(vs.numCandidates, 500);
  assert.equal(vs.limit, 100);
  assert.deepEqual(Array.from(vs.queryVector.toFloat32Array()), [0.5]);
  assert.deepEqual(vs.filter, { $and: [{ mealRole: { $in: ['dinner-main'] } }, { cuisine: { $in: ['thai'] } }, { diet: { $in: ['vegan'] } }] });
  assert.deepEqual(buildRecipePipeline([0.5], { mealRole: 'lunch' })[0].$vectorSearch.filter, { mealRole: { $in: ['lunch'] } });
  assert.deepEqual(p[1].$project.score, { $meta: 'vectorSearchScore' });
});

test('equipment: only appliances they lack are ruled out; no answer rules out nothing', () => {
  assert.deepEqual(missingEquipment({ equipment: [] }), []);
  assert.deepEqual(missingEquipment({}), []);
  assert.deepEqual(missingEquipment({ equipment: ['oven', 'stovetop'] }), ['grill', 'slow-cooker', 'pressure-cooker', 'air-fryer']);
  const f = buildRecipePipeline([0.5], { mealRole: 'lunch', missing: ['grill'] })[0].$vectorSearch.filter;
  assert.deepEqual(f, { $and: [{ mealRole: { $in: ['lunch'] } }, { equipment: { $nin: ['grill'] } }] });
});

test('retrieve passes the equipment rule to every search', async () => {
  const deps = fakeDeps([]);
  await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'soup' }, { slotId: 'w1-dinner-1', query: 'stew' }], ctx(deps, undefined, { profile: { ...profile, equipment: ['oven', 'grill', 'slow-cooker', 'pressure-cooker'] } }));
  for (const p of deps.pipelines) assert.deepEqual(p[0].$vectorSearch.filter.$and.at(-1), { equipment: { $nin: ['air-fryer'] } });
});

test('an avoided cuisine is never returned, even by the any-cuisine retry', async () => {
  const deps = fakeDeps([]);
  await retrieveForSlots([{ slotId: 'w1-dinner-1', query: 'thai curry', cuisine: 'thai' }], ctx(deps, undefined, { profile: { ...profile, avoidCuisines: ['thai'] } }));
  assert.ok(deps.pipelines.length >= 2);
  for (const p of deps.pipelines) assert.ok(p[0].$vectorSearch.filter.$and.some(x => JSON.stringify(x) === JSON.stringify({ cuisine: { $nin: ['thai'] } })));
});

test('avoiding american keeps italian-american', () => {
  const f = buildRecipePipeline([0.5], { mealRole: 'lunch', avoid: ['american'] })[0].$vectorSearch.filter;
  assert.deepEqual(f, { $and: [{ mealRole: { $in: ['lunch'] } }, { cuisine: { $nin: ['american'] } }] });
});

test('one embed call for all slots, one search per slot, filters from the slot and request', async () => {
  const deps = fakeDeps([doc('a')]);
  const out = await retrieveForSlots([
    { slotId: 'w1-lunch-1', query: 'chicken curry', cuisine: 'Indian', diet: 'gluten free' },
    { slotId: 'w1-dinner-1', query: 'salmon', diet: 'carnivore' }
  ], ctx(deps));
  assert.equal(deps.embedCalls(), 1);
  assert.equal(deps.pipelines.length, 2);
  const [lunch, dinner] = deps.pipelines.map(p => p[0].$vectorSearch.filter);
  assert.deepEqual(lunch.$and, [{ mealRole: { $in: ['lunch'] } }, { cuisine: { $in: ['indian', 'indian-american'] } }, { diet: { $in: ['gluten-free'] } }]);
  assert.deepEqual(dinner, { mealRole: { $in: ['dinner-main'] } });
  assert.deepEqual(Object.keys(out).sort(), ['w1-dinner-1', 'w1-lunch-1']);
});

test('a candidate: portion, scaled macros, ids and the compact line', async () => {
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'curry' }], ctx(fakeDeps([doc('a', { macros: { kcal: 456, protein: 30, carbs: 40, fat: 15, fiber: 2, sodium: 400 } })])));
  const c = out['w1-lunch-1'][0];
  assert.equal(c.portion, 1.25);                  // 570 / 456 = 1.25
  assert.deepEqual(c.macros, { kcal: 570, protein: 37.5, carbs: 50, fat: 18.8, fiber: 2.5, sodium: 500 });
  assert.equal(c.perServing.kcal, 456);
  assert.deepEqual(c.fdcIds, [10, 20]);
  assert.deepEqual(c.names, ['chicken thighs', 'rice']);
  assert.equal(c.line, 'R:a | Recipe a | indian | 1.25 sv | 570 kcal 37.5 g P | 30 minutes');
});

test('an estimate is marked with ≈ in the line', () => {
  assert.match(candidateLine({ recipeId: 'b', title: 'T', cuisine: 'thai', portion: 1, macros: { kcal: 500, protein: 30 }, macroSource: 'estimate' }, ''), /≈500 kcal/);
});

test('portions outside ½–2 and recipes with no kcal are dropped', async () => {
  const docs = [
    doc('tiny', { macros: { kcal: 2000, protein: 50, sodium: 100 } }),  // 0.25 sv
    doc('huge', { macros: { kcal: 150, protein: 5, sodium: 100 } }),    // 3.75 sv
    doc('zero', { macros: { kcal: 0, protein: 0, sodium: 0 } }),
    doc('none', { macros: undefined }),
    doc('ok')
  ];
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps(docs)));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['ok']);
});

test('allergies hit line names even when the title is clean; dislikes too', async () => {
  const docs = [
    doc('satay', { title: 'Chicken Skewers', names: ['chicken'], lines: [{ name: 'chicken', fdcId: 10 }, { name: 'peanut butter', fdcId: 30 }] }),
    doc('herby', { title: 'Herby Rice', names: ['rice', 'cilantro'] }),
    doc('ok')
  ];
  const p = { ...profile, allergies: ['peanuts'], dislikes: ['cilantro'] };
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps(docs), makeMonth(p, targets), { profile: p }));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['ok']);
});

test('allergies hit the raw ingredient lines too, and the lines ride on the candidate', async () => {
  const satay = doc('satay', { title: 'Satay Sauce', names: ['corn oil', 'butter'], lines: [{ name: 'corn oil', fdcId: 40 }], ingredients: ['4 tsp corn oil', '1/3 cup of peanut butter'] });
  const p = { ...profile, allergies: ['peanuts'] };
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps([satay, doc('ok', { ingredients: ['2 chicken thighs'] })]), makeMonth(p, targets), { profile: p }));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['ok']);
  assert.deepEqual(out['w1-lunch-1'][0].ingredients, ['2 chicken thighs']);
  const pork = { ...profile, dislikes: ['pork'] };
  const chops = doc('chops', { title: 'Pan Chops', names: ['chops'], ingredients: ['4 bone-in pork chops'] });
  const out2 = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps([chops]), makeMonth(pork, targets), { profile: pork }));
  assert.deepEqual(out2['w1-lunch-1'], []);
});

test('a recipe already used in the month is dropped', async () => {
  const plan = makeMonth(profile, targets);
  plan.weeks[0].slots[3].fill = { type: 'recipe', recipeId: 'a', macros: { kcal: 600 }, fdcIds: [] };
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-2', query: 'x' }], ctx(fakeDeps([doc('a'), doc('b')]), plan));
  assert.deepEqual(out['w1-lunch-2'].map(c => c.recipeId), ['b']);
});

test('sodium: reasonable drops a scaled serving over 1500 mg and notes over 800; none keeps all; ties go to the less salty', async () => {
  const docs = [doc('salty', { macros: { kcal: 570, protein: 40, sodium: 1600 } }), doc('mid', { macros: { kcal: 570, protein: 40, sodium: 900 } }), doc('low')];
  const run = t => retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps(docs), makeMonth(profile, t), { targets: t })).then(o => o['w1-lunch-1']);
  const reasonable = await run(targets);
  assert.deepEqual(reasonable.map(c => c.recipeId), ['low', 'mid']);
  assert.deepEqual(reasonable[1].warnings, ['Go light on the salt']);
  assert.deepEqual(reasonable[0].warnings, []);
  assert.deepEqual((await run({ ...targets, sodiumMode: 'none' })).map(c => c.recipeId), ['low', 'mid', 'salty']);
});

test('doctor mode caps each serving at its share of the day limit plus 20 %, not the whole day', async () => {
  // lunch is 570 of 1900 kcal: 2300 mg x 0.3 x 1.2 = 828 mg
  const docs = [doc('mid', { macros: { kcal: 570, protein: 40, sodium: 900 } }), doc('low', { macros: { kcal: 570, protein: 40, sodium: 800 } })];
  const t = { ...targets, sodiumMode: 'doctor', sodiumMax: 2300 };
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps(docs), makeMonth(profile, t), { targets: t }));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['low']);
  assert.deepEqual(out['w1-lunch-1'][0].warnings, []);
});

test('effort text: "3.5 hours" is not cut at its period, and a long note is cut at a word', () => {
  assert.equal(shortEffort('About 1.25 hours plus overnight chill'), 'About 1.25 hours plus overnight chill');
  assert.equal(shortEffort('About 3.5 hours. Mostly oven time'), 'About 3.5 hours');
  assert.equal(shortEffort('About 1 hour total, 25 minutes hands-on'), 'About 1 hour total');
  assert.equal(shortEffort('About forty-five minutes of mostly unattended simmering on the stove'), 'About forty-five minutes of mostly');
  assert.equal(shortEffort(undefined), '');
});

test('reuse bonus: +0.05 per anchor, +0.03 per perishable food already bought this month', async () => {
  const plan = makeMonth(profile, targets);
  plan.weeks[0].anchors = [{ name: 'kale', fdcId: 50 }, { name: 'unmatched', fdcId: null }];
  plan.weeks[0].slots[3].fill = { type: 'plate', items: [{ fdcId: 60, grams: 100 }, { fdcId: 70, grams: 100 }], macros: { kcal: 600 } };
  const deps = fakeDeps([
    doc('plain', { score: 0.8 }),
    doc('anchor', { score: 0.77, lines: [{ name: 'kale', fdcId: 50 }] }),
    doc('reuse', { score: 0.76, lines: [{ name: 'spinach', fdcId: 60 }, { name: 'rice', fdcId: 70 }] })
  ]);
  deps.storage = { 60: { fridge: { min: 3, max: 7 } }, 70: { fridge: null, pantry: { min: 700, max: 730 } } };
  const out = (await retrieveForSlots([{ slotId: 'w1-lunch-2', query: 'x' }], ctx(deps, plan)))['w1-lunch-2'];
  assert.deepEqual(out.map(c => [c.recipeId, c.score]), [['anchor', 0.82], ['plain', 0.8], ['reuse', 0.79]]);
});

test('top 5 per slot, best score first', async () => {
  const docs = Array.from({ length: 8 }, (_, i) => doc(`r${i}`, { score: 0.5 + i / 100 }));
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps(docs)));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['r7', 'r6', 'r5', 'r4', 'r3']);
});

test('empty results, unknown slots and no requests are fine', async () => {
  const deps = fakeDeps([]);
  assert.deepEqual(await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }, { slotId: 'w9-lunch-9', query: 'y' }], ctx(deps)), { 'w1-lunch-1': [], 'w9-lunch-9': [] });
  assert.equal(deps.pipelines.length, 1);
  const none = fakeDeps([]);
  assert.deepEqual(await retrieveForSlots([], ctx(none)), {});
  assert.equal(none.embedCalls(), 0);
});

test('a blank query searches by the meal kind', async () => {
  let seen;
  const deps = fakeDeps([]);
  deps.embedder.queries = async texts => { seen = texts; return texts.map(() => [0.1]); };
  await retrieveForSlots([{ slotId: 'w1-dinner-1', query: '  ' }], ctx(deps));
  assert.deepEqual(seen, ['dinner']);
});

test('makeRetrieveDeps caches the cuisine list and forgets a failure', async () => {
  let calls = 0;
  let fail = true;
  const db = { collection: () => ({ distinct: async () => { calls++; if (fail) throw new Error('down'); return ['thai']; }, aggregate: () => ({ toArray: async () => [] }) }) };
  const deps = makeRetrieveDeps({ getDb: async () => ({ db }), embedder: {}, storage: {} });
  await assert.rejects(deps.allCuisines(), /down/);
  fail = false;
  assert.deepEqual(await deps.allCuisines(), ['thai']);
  await deps.allCuisines();
  assert.equal(calls, 2);
  assert.deepEqual(await deps.recipes.aggregate([]).toArray(), []);
});

test('nothing usable in the cuisine: one more search in any cuisine, marked; never when no cuisine was asked', async () => {
  const p = { ...profile, allergies: ['peanuts'] };
  const satay = doc('satay', { title: 'Peanut Noodles', cuisine: 'thai' });
  const deps = fakeDeps(i => (i === 0 ? [satay] : [doc('elsewhere')]));
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'noodles', cuisine: 'thai' }], ctx(deps, makeMonth(p, targets), { profile: p }));
  assert.equal(deps.pipelines.length, 2);
  assert.ok(JSON.stringify(deps.pipelines[0][0].$vectorSearch.filter).includes('"cuisine"'));
  assert.ok(!JSON.stringify(deps.pipelines[1][0].$vectorSearch.filter).includes('"cuisine"'));
  assert.deepEqual(out['w1-lunch-1'].map(c => [c.recipeId, c.anyCuisine]), [['elsewhere', true]]);

  const plain = fakeDeps([satay]);
  const none = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'noodles' }], ctx(plain, makeMonth(p, targets), { profile: p }));
  assert.equal(plain.pipelines.length, 1);
  assert.deepEqual(none['w1-lunch-1'], []);
});

test('a recipe short on the slot\'s protein ranks below a slightly weaker match that meets it', async () => {
  // lunch budget: 570 kcal, 33 g protein; both are one portion
  const thin = doc('thin', { score: 0.82, macros: { kcal: 570, protein: 15, carbs: 80, fat: 20, fiber: 3, sodium: 400 } });
  const meaty = doc('meaty', { score: 0.78 });
  const out = await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], ctx(fakeDeps([thin, meaty])));
  assert.deepEqual(out['w1-lunch-1'].map(c => c.recipeId), ['meaty', 'thin']);
  // 18 g short: 0.82 - 0.006 x 18
  assert.equal(out['w1-lunch-1'][1].score, 0.712);
});

// the stored values the cuisine pills untick must be real cuisines in the data (data/ is local, so skipped without
// it)
test('every pill cuisine value exists in the recipe data', { skip: !require('node:fs').existsSync(require('node:path').join(__dirname, '../data/recipes.json')) }, () => {
  const rows = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../data/recipes.json'), 'utf8'));
  const have = new Set((Array.isArray(rows) ? rows : rows.recipes).map(r => r.cuisine));
  for (const c of ['mexican', 'tex-mex', 'italian', 'italian-american', 'cajun', 'creole', 'middle-eastern', 'thai', 'indian', 'chinese', 'japanese', 'korean', 'greek', 'french']) assert.ok(have.has(c), c);
});
