// Foods I have: typed-in foods (a fixed meal, a snack or a swap) and the pantry.
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeProfile, profileErrors } = require('../lib/plan/profile');
const { makeMonth, findSlot, dayTotals, foodFill } = require('../lib/plan/month');
const { closeGap } = require('../lib/plan/plate');
const { checkWeek } = require('../lib/plan/check');
const { swapFill } = require('../lib/plan/swaps');
const { shoppingList } = require('../lib/plan/shopping');
const { retrieveForSlots } = require('../lib/plan/retrieve');
const { planToComponents } = require('../lib/prep/components');
const { draftWeekPrompt, fillBlockPrompt, fillText } = require('../lib/graph/prompts');
const { checkWeekNode } = require('../lib/graph/nodes/check-week');
const { makeRuns } = require('../lib/graph/runs');
const { setDeps } = require('../lib/graph/deps');
const { createApp } = require('../lib/app');
const { renderPrint } = require('../lib/pages/print');
const SNACKS = require('../lib/plan/snacks.json');
const { fakeDeps } = require('./helpers/graph-fixtures');

const about = { age: 40, heightCm: 165, weightKg: 70 };
const targets = { kcal: 1900, protein: 110, sodiumMode: 'reasonable', sodiumMax: null };
const oikos = (use, extra = {}) => ({ name: 'Oikos Triple Zero', serving: '1 cup', kcal: 100, protein: 15, use, ...extra });
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const breakfastOikos = oikos({ as: 'meal', kinds: ['breakfast'], days: weekdays });
const errors = input => { try { normalizeProfile(input); return []; } catch (e) { return profileErrors(e); } };
const recipe = (id, extra = {}) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal: 500, protein: 30, carbs: 0, fat: 0, fiber: 0, sodium: 400 }, fdcIds: [], names: [], ingredients: [], lines: [], servings: 4, warnings: [], ...extra });

// ---------- profile ----------

test('profile: each typed food gets an id from its name, made unique; have defaults to false; a typed sodium is kept in any mode', () => {
  const p = normalizeProfile({ about, myFoods: [oikos({ as: 'snack' }, { sodium: 60 }), oikos({ as: 'snack' }), { ...oikos({ as: 'snack' }), id: 'mine' }] });
  assert.deepEqual(p.myFoods.map(f => f.id), ['f-oikos-triple-zero', 'f-oikos-triple-zero-2', 'mine']);
  assert.deepEqual(p.myFoods[0], { id: 'f-oikos-triple-zero', name: 'Oikos Triple Zero', serving: '1 cup', kcal: 100, protein: 15, sodium: 60, use: { as: 'snack' }, have: false });
  assert.equal(p.myFoods[1].sodium, undefined);
  const doctor = normalizeProfile({ about, sodium: { mode: 'doctor' }, myFoods: [oikos({ as: 'snack' }, { sodium: 60 })] });
  assert.equal(doctor.myFoods[0].sodium, 60);
  assert.deepEqual(normalizeProfile({ about }).myFoods, []);
  assert.deepEqual(normalizeProfile({ about }).pantry, []);
});

test('profile: in doctor mode a typed food needs its sodium', () => {
  assert.ok(errors({ about, sodium: { mode: 'doctor' }, myFoods: [oikos({ as: 'snack' })] }).some(e => e.endsWith('Give the sodium for Oikos Triple Zero: you have a sodium limit')));
  assert.ok(errors({ about, healthNotes: 'high blood pressure', myFoods: [oikos({ as: 'snack' })] }).some(e => /Give the sodium for Oikos Triple Zero/.test(e)));
  assert.deepEqual(errors({ about, myFoods: [oikos({ as: 'snack' })] }), []);
});

test('profile: a typed meal becomes a fixed meal (servings as typed); normalizing twice changes nothing', () => {
  const p = normalizeProfile({ about, myFoods: [breakfastOikos], fixedMeals: [{ kind: 'dinner', days: ['Sat'] }] });
  assert.deepEqual(p.fixedMeals.map(f => [f.kind, f.days, f.what.type]), [['dinner', ['Sat'], 'out'], ['breakfast', weekdays, 'food']]);
  assert.deepEqual(p.fixedMeals[1].what, { type: 'food', foodId: 'f-oikos-triple-zero' });
  assert.deepEqual(normalizeProfile(p), p);
});

test('profile: a typed meal is checked like a fixed meal', () => {
  assert.match(errors({ about, myFoods: [oikos({ as: 'meal', kinds: ['snack'], days: ['Mon'] })] }).join(), /A fixed meal has to be one of your meals/);
  assert.match(errors({ about, meals: ['lunch', 'dinner'], myFoods: [breakfastOikos] }).join(), /A fixed meal has to be one of your meals/);
  assert.match(errors({ about, myFoods: [oikos({ as: 'meal', kinds: ['dinner'], days: ['Fri', 'Sat'] })], fixedMeals: [{ kind: 'dinner', days: ['Sat'] }] }).join(), /Two fixed meals on Sat dinner/);
  assert.ok(errors({ about, myFoods: [oikos({ as: 'meal', kinds: ['dinner'], days: [] })] }).length);
  assert.ok(errors({ about, myFoods: [oikos({ as: 'meal', days: ['Mon'] })] }).length);
  assert.ok(errors({ about, myFoods: [oikos({ as: 'swap' })] }).length);
  assert.ok(errors({ about, myFoods: [oikos({ as: 'lunchbox' })] }).length);
});

test('profile: the pantry takes words or matched foods, like foods to include', () => {
  const p = normalizeProfile({ about, pantry: ['frozen peas', { text: 'brown rice', fdcId: 169703, name: 'Rice, brown, raw' }, '  '] });
  assert.deepEqual(p.pantry, [{ text: 'frozen peas' }, { text: 'brown rice', fdcId: 169703, name: 'Rice, brown, raw' }]);
});

// ---------- fills ----------

test('makeMonth: a typed meal is a fixed slot with a food fill of one serving', () => {
  const profile = normalizeProfile({ about, myFoods: [breakfastOikos] });
  const plan = makeMonth(profile, targets);
  const slot = findSlot(plan, 'w1-breakfast-1').slot;
  assert.deepEqual(slot.days, weekdays);
  assert.equal(slot.fixed, true);
  assert.deepEqual(slot.budget, { kcal: 100, protein: 15 });
  assert.deepEqual(slot.fill, { type: 'food', foodId: 'f-oikos-triple-zero', name: 'Oikos Triple Zero', serving: '1 cup', servings: 1, macros: { kcal: 100, protein: 15, carbs: null, fat: null, fiber: null, sodium: null }, typed: true });
  assert.equal(findSlot(plan, 'w1-breakfast-2').slot.fixed, undefined);
});

test('foodFill: 1, 1.5 or 2 servings, whichever is closest to the target', () => {
  const food = { id: 'f-x', name: 'X', serving: '1 bar', kcal: 200, protein: 10, sodium: 100 };
  assert.equal(foodFill(food, 300).servings, 1.5);
  assert.deepEqual(foodFill(food, 300).macros, { kcal: 300, protein: 15, carbs: null, fat: null, fiber: null, sodium: 150 });
  assert.equal(foodFill(food, 100).servings, 1);
  assert.equal(foodFill(food, 900).servings, 2);
});

test('dayTotals: unknown sodium (and carbs, fat) count 0', () => {
  const profile = normalizeProfile({ about, meals: ['breakfast'], myFoods: [oikos({ as: 'meal', kinds: ['breakfast'], days: ['Mon'] })] });
  const t = dayTotals(makeMonth(profile, targets), 0).Mon;
  assert.deepEqual([t.kcal, t.protein, t.sodium, t.carbs, t.fat], [100, 15, 0, 0, 0]);
});

// ---------- snacks ----------

// every snack-set food: 100 kcal and 8 g protein per 100 g
const FOODS = Object.fromEntries(SNACKS.sets.flatMap(s => s.items).map(i => [i.fdcId, { fdcId: i.fdcId, name: i.name, per100: { kcal: 100, protein: 8, carbs: 0, fat: 0, fiber: 0, sodium: 0 }, portions: [] }]));

test('closeGap: a typed snack within 20 % of the snack target wins on protein; one too far off is skipped', () => {
  const profile = { myFoods: [{ id: 'f-oikos', name: 'Oikos Triple Zero', serving: '1 cup', kcal: 100, protein: 15, use: { as: 'snack' }, have: false }] };
  // 200 kcal: two cups, 30 g protein, beats a 16 g plate
  const fill = closeGap({ kcal: 200, protein: 30 }, FOODS, { profile });
  assert.equal(fill.type, 'food');
  assert.equal(fill.servings, 2);
  assert.equal(fill.macros.protein, 30);
  // 300 kcal: two cups are 200, a third off
  assert.equal(closeGap({ kcal: 300, protein: 30 }, FOODS, { profile }).type, 'plate');
  // only a snack food, and never one with an allergy in its name
  assert.equal(closeGap({ kcal: 200, protein: 30 }, FOODS, { profile: { myFoods: [{ ...profile.myFoods[0], use: { as: 'swap', kinds: ['lunch'] } }] } }).type, 'plate');
  assert.equal(closeGap({ kcal: 200, protein: 30 }, FOODS, { profile: { allergies: ['oikos'], myFoods: profile.myFoods } }).type, 'plate');
});

test('closeGap: on a tie the typed snack wins', () => {
  const plate = closeGap({ kcal: 200, protein: 0 }, FOODS, {});
  const same = { id: 'f-same', name: 'Same', serving: '1', kcal: 100, protein: plate.macros.protein / 2, use: { as: 'snack' } };
  assert.equal(closeGap({ kcal: 200, protein: 0 }, FOODS, { profile: { myFoods: [same] } }).type, 'food');
});

// ---------- swaps ----------

const lunchSwap = { id: 'f-wrap', name: 'Costco chicken wrap', serving: '1 wrap', kcal: 300, protein: 25, use: { as: 'swap', kinds: ['lunch'] }, have: false };
const swapSlot = () => ({ id: 'w1-lunch-1', kind: 'lunch', days: ['Mon', 'Tue'], budget: { kcal: 600, protein: 35 }, fill: recipe('a', { confidence: 0.7, pickedBy: 'jev', alsoGood: [recipe('b', { p: 0.2 })] }) });

test('swapFill: a typed swap food goes in sized to the meal; the meal it replaced stays in "Also good" to swap back', () => {
  const profile = { myFoods: [lunchSwap] };
  const out = swapFill(swapSlot(), { foodId: 'f-wrap' }, profile);
  assert.equal(out.type, 'food');
  assert.equal(out.servings, 2);
  assert.equal(out.macros.kcal, 600);
  assert.equal(out.pickedBy, 'you');
  assert.deepEqual(out.alsoGood.map(a => [a.recipeId, a.p]), [['a', 0.7], ['b', 0.2]]);
  const back = swapFill({ ...swapSlot(), fill: out }, { recipeId: 'a' }, profile);
  assert.equal(back.recipeId, 'a');
  assert.deepEqual(back.alsoGood.map(a => a.recipeId), ['b']);
  assert.equal(swapFill(swapSlot(), { recipeId: 'b' }, profile).recipeId, 'b');
  // not a swap food, not for this meal, unknown, or the same food again
  assert.equal(swapFill(swapSlot(), { foodId: 'f-wrap' }, { myFoods: [{ ...lunchSwap, use: { as: 'snack' } }] }), null);
  assert.equal(swapFill({ ...swapSlot(), kind: 'dinner' }, { foodId: 'f-wrap' }, profile), null);
  assert.equal(swapFill(swapSlot(), { foodId: 'nope' }, profile), null);
  assert.equal(swapFill({ ...swapSlot(), fill: out }, { foodId: 'f-wrap' }, profile), null);
});

test('checkSwap: a typed swap food may repeat; status lists the swap foods', async () => {
  setDeps(fakeDeps());
  const profile = normalizeProfile({ about, myFoods: [{ ...lunchSwap, id: undefined }, oikos({ as: 'snack' })] });
  const plan = makeMonth(profile, targets);
  let n = 0;
  for (const w of plan.weeks) for (const s of w.slots) s.fill = recipe(`r${n++}`, { confidence: 0.6, alsoGood: [] });
  findSlot(plan, 'w1-lunch-2').slot.fill = foodFill(lunchSwap, 600);
  const runs = makeRuns({ getState: async () => ({ values: { plan, profile, approved: [], targets }, tasks: [], next: ['x'] }) });
  const ok = await runs.checkSwap('t', 'w1-lunch-1', { foodId: 'f-costco-chicken-wrap' });
  assert.equal(ok.week, 0);
  assert.equal(ok.fill.type, 'food');
  assert.match((await runs.checkSwap('t', 'w1-lunch-1', { foodId: 'f-oikos-triple-zero' })).error, /swap/);
  const s = await runs.status('t');
  assert.deepEqual(s.swapFoods, [{ id: 'f-costco-chicken-wrap', name: 'Costco chicken wrap', serving: '1 wrap', kcal: 300, protein: 25, kinds: ['lunch'] }]);
});

test('check_week: a queued food swap goes in at review', async () => {
  const deps = fakeDeps();
  setDeps(deps);
  const profile = normalizeProfile({ about, myFoods: [{ ...lunchSwap, id: undefined }] });
  const plan = makeMonth(profile, targets);
  findSlot(plan, 'w1-lunch-1').slot.fill = recipe('a', { alsoGood: [] });
  deps.swaps.add('t', 'w1-lunch-1', { foodId: 'f-costco-chicken-wrap' }, null);
  const out = await checkWeekNode({ week: 0, targets, profile, plan, phase: 'review' }, { configurable: { thread_id: 't' } });
  assert.equal(findSlot(out.plan, 'w1-lunch-1').slot.fill.name, 'Costco chicken wrap');
  assert.match(out.trace[0].decision, /swapped in w1-lunch-1 -> Costco chicken wrap/);
});

test('POST swaps: exactly one of recipeId or foodId', async () => {
  const kept = [];
  const planner = {
    status: async () => ({ threadId: 'x', running: false, phase: 'build', week: 1, waitingFor: null, done: false }),
    checkSwap: async (id, slotId, pick) => ({ week: 0, fill: { pick } }),
    keepSwap: (...args) => kept.push(args),
    isRunning: () => false
  };
  const server = createApp({ searchFoods: async () => [], planner }).listen(0);
  const url = `http://localhost:${server.address().port}/api/plans/11111111-1111-1111-1111-111111111111/swaps`;
  const post = body => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ slotId: 'w1-lunch-1', foodId: 'f-wrap' })).status, 202);
    assert.deepEqual(kept[0].slice(1, 3), ['w1-lunch-1', { foodId: 'f-wrap' }]);
    assert.equal((await post({ slotId: 'w1-lunch-1', recipeId: 'b' })).status, 202);
    assert.deepEqual(kept[1][2], { recipeId: 'b' });
    assert.equal((await post({ slotId: 'w1-lunch-1', recipeId: 'b', foodId: 'f-wrap' })).status, 400);
    assert.equal((await post({ slotId: 'w1-lunch-1' })).status, 400);
    assert.equal(kept.length, 2);
  } finally {
    server.close();
  }
});

// ---------- check ----------

test('checkWeek: a typed food may repeat; its name is checked for allergies', () => {
  const profile = normalizeProfile({ about, meals: ['lunch', 'dinner'], allergies: ['chicken'], myFoods: [{ ...lunchSwap, id: undefined }] });
  const plan = makeMonth(profile, targets);
  let n = 0;
  for (const w of plan.weeks) for (const s of w.slots) s.fill = recipe(`r${n++}`);
  findSlot(plan, 'w1-lunch-1').slot.fill = foodFill(lunchSwap, 600);
  findSlot(plan, 'w1-lunch-2').slot.fill = foodFill(lunchSwap, 600);
  const problems = checkWeek(plan, 0, { targets, profile });
  assert.ok(!problems.some(p => p.kind === 'repeat'));
  assert.deepEqual(problems.filter(p => p.kind === 'allergy').map(p => p.slotId), ['w1-lunch-1', 'w1-lunch-2']);
});

// ---------- pantry: retrieve and prompts ----------

test('retrieve: a recipe using a pantry food gets the anchor bonus', async () => {
  const profile = { meals: ['breakfast', 'lunch', 'snack', 'dinner'], allergies: [], dislikes: [], pantry: [{ text: 'kale', fdcId: 50 }, { text: 'peas' }] };
  const plan = makeMonth(profile, targets);
  const doc = (id, score, lines) => ({ _id: id, title: id, cuisine: 'x', score, names: [], lines, macros: { kcal: 570, protein: 40, carbs: 50, fat: 20, fiber: 3, sodium: 600 }, macroSource: 'usda', profile: {} });
  const docs = [doc('plain', 0.8, [{ name: 'rice', fdcId: 20 }]), doc('pantry', 0.77, [{ name: 'kale', fdcId: 50 }])];
  const deps = { embedder: { queries: async t => t.map(() => [0.1]) }, recipes: { aggregate: () => ({ toArray: async () => docs }) }, allCuisines: async () => [], storage: {} };
  const out = (await retrieveForSlots([{ slotId: 'w1-lunch-1', query: 'x' }], { plan, weekIndex: 0, profile, targets, deps }))['w1-lunch-1'];
  assert.deepEqual(out.map(c => [c.recipeId, c.score]), [['pantry', 0.82], ['plain', 0.8]]);
});

test('prompts: the pantry is listed for draft_week; a typed meal shows as fixed with your numbers', () => {
  const profile = normalizeProfile({ about, pantry: ['frozen peas', 'brown rice'], myFoods: [breakfastOikos] });
  const plan = makeMonth(profile, targets);
  assert.match(draftWeekPrompt({ profile, targets, plan, week: 0 })[1].content, /Already in their kitchen \(use first\): frozen peas, brown rice/);
  assert.doesNotMatch(draftWeekPrompt({ profile: normalizeProfile({ about }), targets, plan, week: 0 })[1].content, /Already in their kitchen/);
  assert.match(fillBlockPrompt({ profile, targets, plan, week: 0, part: 0 })[1].content, /Fixed: Mon–Fri Oikos Triple Zero \(100 kcal, your numbers\)/);
  assert.equal(fillText(findSlot(plan, 'w1-breakfast-1').slot.fill), 'Oikos Triple Zero (1 × 1 cup)');
});

// ---------- shopping, prep, print ----------

function shoppingPlan(have) {
  const profile = normalizeProfile({ about, weeks: 1, pantry: [{ text: 'brown rice', fdcId: 2, name: 'Rice, brown, raw' }], myFoods: [{ ...breakfastOikos, have }] });
  const plan = makeMonth(profile, targets);
  findSlot(plan, 'w1-dinner-1').slot.fill = recipe('d', { title: 'Rice Bowl', lines: [{ name: 'brown rice', fdcId: 2, grams: 400 }, { name: 'chicken', fdcId: 1, grams: 600 }] });
  return { profile, plan };
}
const SHOP_FOODS = { 1: { name: 'Chicken, raw', group: 'Poultry Products', portions: [] }, 2: { name: 'Rice, brown, raw', group: 'Cereal Grains and Pasta', portions: [] } };
const SHOP_STORAGE = { 1: { fridge: { min: 1, max: 2 } }, 2: { pantry: { min: 700, max: 730 } } };

test('shopping: pantry foods the plan uses are "have"; typed foods are counted in servings, or "have" when ticked', () => {
  const { profile, plan } = shoppingPlan(false);
  const list = shoppingList(plan, { foods: SHOP_FOODS, storage: SHOP_STORAGE, profile });
  assert.deepEqual(list.have, [{ name: 'brown rice', uses: ['Rice Bowl (Mon+Tue dinner)'] }]);
  assert.deepEqual(list.typed, [{ name: 'Oikos Triple Zero', servings: 5, serving: '1 cup', weeks: [5] }]);
  // never bought
  const bought = [...list.monthly, ...list.staples, ...list.weeks.flatMap(w => w.fresh)].map(r => r.name);
  assert.deepEqual(bought, ['Chicken, raw']);
  assert.deepEqual(list.check, []);
  const ticked = shoppingList(shoppingPlan(true).plan, { foods: SHOP_FOODS, storage: SHOP_STORAGE, profile: shoppingPlan(true).profile });
  assert.deepEqual(ticked.typed, []);
  assert.deepEqual(ticked.have.map(h => h.name), ['brown rice', 'Oikos Triple Zero']);
  assert.deepEqual(ticked.have[1].uses, ['Mon–Fri breakfast']);
});

test('prep has nothing to do for a typed food', () => {
  const { profile, plan } = shoppingPlan(false);
  assert.ok(!planToComponents(plan, 0, profile, {}).components.some(c => c.id.includes('breakfast')));
});

test('print: a typed food is one line with your numbers; the shopping page has "Already have" and your foods', () => {
  const { profile, plan } = shoppingPlan(false);
  const shopping = shoppingList(plan, { foods: SHOP_FOODS, storage: SHOP_STORAGE, profile });
  const html = renderPrint({ profile, targets, plan, prep: {}, shoppingList: shopping });
  // a fridge cell (servings x the serving), never a recipe card
  assert.match(html, /<b class="dish">Oikos Triple Zero<\/b><span class="dd">1 cup<\/span>/);
  assert.doesNotMatch(html, /estimate/);
  assert.match(html, /Oikos Triple Zero: 5 servings \(1 cup\)/);
  assert.match(html, /Already have/);
  assert.match(html, /brown rice/);
});

// ---------- matching foods to include and the pantry ----------

const { setupMonthNode } = require('../lib/graph/nodes/setup-month');

test('POST /api/foods/match: each name -> its whole food, or no match; 400 for a bad list; 503 when the lookup fails', async () => {
  const searchFoods = async name => (name === 'zz yogurt' ? [{ fdcId: 170903, name: 'Yogurt, Greek, plain, nonfat', score: 0.95 }] : []);
  const server = createApp({ searchFoods }).listen(0);
  const url = `http://localhost:${server.address().port}/api/foods/match`;
  const post = body => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const res = await post({ names: [' zz yogurt ', 'zz nothing'] });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { matches: [{ text: 'zz yogurt', fdcId: 170903, name: 'Yogurt, Greek, plain, nonfat' }, { text: 'zz nothing', fdcId: null, name: null }] });
    for (const body of [{}, { names: [] }, { names: ['  '] }, { names: ['x'.repeat(81)] }, { names: Array(31).fill('egg') }, { names: [5] }]) assert.equal((await post(body)).status, 400, JSON.stringify(body).slice(0, 40));
  } finally {
    server.close();
  }
  const down = createApp({ searchFoods: async () => { throw new Error('connect ECONNREFUSED'); } }).listen(0);
  try {
    const res = await fetch(`http://localhost:${down.address().port}/api/foods/match`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names: ['zz yogurt'] }) });
    assert.equal(res.status, 503);
    assert.ok((await res.json()).error);
  } finally {
    down.close();
  }
});

test('setup_month: foods to include and pantry words are matched in one lookup; matched ones stay as they are', async () => {
  const seen = [];
  const deps = fakeDeps();
  const search = deps.searchFoods;
  setDeps({ ...deps, searchFoods: async (name, opts) => { seen.push(name); return search(name, opts); } });
  const out = await setupMonthNode({ profile: { about, foodsToInclude: ['zz chicken', { text: 'mine', fdcId: 1, name: 'Mine' }], pantry: ['zz spinach', 'zz unknown', { text: 'gone', fdcId: null, name: null }] } });
  assert.deepEqual(out.profile.foodsToInclude, [{ text: 'zz chicken', fdcId: 171477, name: 'Chicken breast, roasted' }, { text: 'mine', fdcId: 1, name: 'Mine' }]);
  assert.deepEqual(out.profile.pantry, [{ text: 'zz spinach', fdcId: 168462, name: 'Spinach, raw' }, { text: 'zz unknown', fdcId: null, name: null }, { text: 'gone', fdcId: null, name: null }]);
  assert.deepEqual(seen.sort(), ['zz chicken', 'zz spinach', 'zz unknown']);
  setDeps({ ...deps, searchFoods: async () => { throw new Error('down'); } });
  const kept = await setupMonthNode({ profile: { about, pantry: ['zz spinach'] } });
  assert.deepEqual(kept.profile.pantry, [{ text: 'zz spinach' }]);
  assert.ok(kept.plan.weeks.length);
  assert.match(kept.trace[0].decision, /couldn't match/);
});

test('print: a typed food is listed once in "Your foods", in servings, with each week\'s servings', () => {
  const profile = normalizeProfile({ about, weeks: 2, myFoods: [breakfastOikos] });
  const plan = makeMonth(profile, targets);
  const html = renderPrint({ profile, targets, plan, prep: {}, shoppingList: shoppingList(plan, { profile }) });
  assert.equal(html.match(/Oikos Triple Zero: 10 servings \(1 cup\)<\/span> <i class="note">Wk 1: 5, Wk 2: 5<\/i>/g).length, 1);
});

test('matching: a pinned name gets its food\'s name from getFoods (route and setup_month)', async () => {
  const getFoods = async ids => Object.fromEntries(ids.filter(id => id === 170000).map(id => [id, { fdcId: id, name: 'Onions, raw' }]));
  const server = createApp({ searchFoods: async () => [], getFoods }).listen(0);
  try {
    const res = await fetch(`http://localhost:${server.address().port}/api/foods/match`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names: ['onion'] }) });
    assert.deepEqual((await res.json()).matches, [{ text: 'onion', fdcId: 170000, name: 'Onions, raw' }]);
  } finally {
    server.close();
  }
  setDeps({ ...fakeDeps(), getFoods });
  const out = await setupMonthNode({ profile: { about, pantry: ['onion'] } });
  assert.deepEqual(out.profile.pantry, [{ text: 'onion', fdcId: 170000, name: 'Onions, raw' }]);
});

test('print: the fridge page has no sodium totals (the app keeps the numbers)', () => {
  const profile = normalizeProfile({ about, weeks: 1, myFoods: [breakfastOikos] });
  const plan = makeMonth(profile, targets);
  const html = renderPrint({ profile, targets, plan, prep: {}, shoppingList: null });
  assert.doesNotMatch(html, /sodium/);
});


test('typed sodium: kept through Doctor -> Reasonable -> Doctor, but only counted in Doctor\'s limit mode', () => {
  const doctor = normalizeProfile({ about, sodium: { mode: 'doctor' }, meals: ['breakfast'], myFoods: [oikos({ as: 'meal', kinds: ['breakfast'], days: ['Mon'] }, { sodium: 60 })] });
  const reasonable = normalizeProfile({ ...doctor, sodium: { mode: 'reasonable' } });
  assert.equal(reasonable.myFoods[0].sodium, 60);
  // back to doctor mode: no "give the sodium" error, the number is still there
  const again = normalizeProfile({ ...reasonable, sodium: { mode: 'doctor' } });
  assert.equal(again.myFoods[0].sodium, 60);
  // outside doctor mode it isn't counted (sodium not given); in doctor mode it is
  const fillOf = p => findSlot(makeMonth(p, targets), 'w1-breakfast-1').slot.fill;
  assert.equal(fillOf(reasonable).macros.sodium, null);
  assert.equal(fillOf(again).macros.sodium, 60);
  assert.equal(foodFill(reasonable.myFoods[0], 100, reasonable).macros.sodium, null);
  assert.equal(foodFill(again.myFoods[0], 100, again).macros.sodium, 60);
  const swap = normalizeProfile({ about, myFoods: [oikos({ as: 'swap', kinds: ['lunch'] }, { sodium: 60 })] });
  const slot = { kind: 'lunch', budget: { kcal: 100 }, fill: recipe('r1') };
  assert.equal(swapFill(slot, { foodId: swap.myFoods[0].id }, swap).macros.sodium, null);
});
