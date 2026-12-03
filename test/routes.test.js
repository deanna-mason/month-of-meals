const test = require('node:test');
const assert = require('node:assert/strict');
const { displayTitle } = require('../public/display-title');
const { createApp } = require('../lib/app');
const { makeFakePlanner } = require('./helpers/fake-planner');
const month = require('./fixtures/plan-month.json');

async function withApp(deps, fn) {
  const server = createApp(deps).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('GET /api/foods/search returns matches and clamps limit', async () => {
  let got;
  await withApp({ searchFoods: async (q, opts) => { got = { q, opts }; return [{ name: 'Onions, raw' }]; } }, async base => {
    const res = await fetch(`${base}/api/foods/search?q=onion&limit=99`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { results: [{ name: 'Onions, raw' }] });
    assert.deepEqual(got, { q: 'onion', opts: { limit: 20 } });
  });
});

test('blank q is a 400', async () => {
  await withApp({ searchFoods: async () => [] }, async base => {
    const res = await fetch(`${base}/api/foods/search?q=%20`);
    assert.equal(res.status, 400);
  });
});

test('failures are a friendly 503', async () => {
  await withApp({ searchFoods: async () => { throw new Error('connect ECONNREFUSED'); } }, async base => {
    const res = await fetch(`${base}/api/foods/search?q=onion`);
    assert.equal(res.status, 503);
    assert.match((await res.json()).error, /LLM_BASE_URL|database/i);
  });
});

const post = (base, body) => fetch(`${base}/api/intake/preview`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('POST /api/intake/preview returns the profile and its targets', async () => {
  await withApp({ searchFoods: async () => [] }, async base => {
    const res = await post(base, { about: { age: 40, heightCm: 165, weightKg: 70 }, healthNotes: 'high blood pressure' });
    assert.equal(res.status, 200);
    const { profile, targets } = await res.json();
    assert.deepEqual(profile.meals, ['breakfast', 'lunch', 'snack', 'dinner']);
    assert.deepEqual(targets, { kcal: 1900, protein: 110, bmr: 1370, tdee: 1884, sodiumMode: 'doctor', sodiumMax: 1500 });
  });
});

test('POST /api/intake/preview: overrides win', async () => {
  await withApp({ searchFoods: async () => [] }, async base => {
    const res = await post(base, { about: { age: 40, heightCm: 165, weightKg: 70 }, overrides: { kcal: 1750 } });
    assert.equal((await res.json()).targets.kcal, 1750);
  });
});

test('POST /api/intake/preview: bad answers are a 400 with readable details', async () => {
  await withApp({ searchFoods: async () => [] }, async base => {
    const res = await post(base, { about: { age: 'forty', heightCm: 165, weightKg: 70 }, meals: [] });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /fix/);
    assert.ok(body.details.some(d => d.startsWith('about.age')));
    assert.ok(body.details.some(d => d.startsWith('meals')));
  });
});

test('POST /api/intake/preview with no about is a 200, not a 500', async () => {
  await withApp({ searchFoods: async () => [] }, async base => {
    const res = await post(base, { overrides: { kcal: 1800 } });
    assert.equal(res.status, 200);
    const { profile, targets } = await res.json();
    assert.equal(profile.about, null);
    assert.equal(targets.kcal, 1800);
    assert.equal(targets.protein, 122);
  });
});

const CARD_ID = '11111111-1111-4111-8111-111111111111';
const cardDeps = (fake, extra = {}) => ({
  searchFoods: async () => [], planner: fake,
  getRecipes: async ids => Object.fromEntries(ids.map(id => [id, { directions: ['Cook it.'], ingredients: [] }])),
  getFoods: async () => ({}), ...extra
});

test('cards route returns the card for a recipe slot and 404 for a plate', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(CARD_ID, { stage: 'done' });
  const slots = (await fake.status(CARD_ID)).weeks.flatMap(w => w.slots);
  const recipe = slots.find(s => s.fill?.type === 'recipe');
  const plate = slots.find(s => s.fill?.type === 'plate');
  await withApp(cardDeps(fake), async base => {
    const res = await fetch(`${base}/api/plans/${CARD_ID}/cards/${recipe.id}`);
    assert.equal(res.status, 200);
    const card = await res.json();
    assert.equal(card.slotId, recipe.id);
    assert.equal(card.title, displayTitle(recipe.fill.title));
    assert.match(card.code, /^R\d+$/);
    assert.match(card.enoughFor, /^Enough for .* \(\d meals?\)$/);
    assert.deepEqual(card.instructions, ['Cook it.']);
    assert.equal((await fetch(`${base}/api/plans/${CARD_ID}/cards/${plate.id}`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/${CARD_ID}/cards/w9-nothing-1`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/${CARD_ID}/cards/${'x'.repeat(500)}`)).status, 404);
    assert.equal((await fetch(`${base}/api/plans/22222222-2222-4222-8222-222222222222/cards/${recipe.id}`)).status, 404);
  });
});

test('cards route uses a queued swap (its card, with the replaced dish\'s code)', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(CARD_ID, { stage: 'review', week: 0 });
  const status = await fake.status(CARD_ID);
  const slot = status.weeks[0].slots.find(s => s.fill?.type === 'recipe' && s.fill.alsoGood?.length);
  const pick = slot.fill.alsoGood[0];
  const planTitle = slot.fill.title;
  await withApp(cardDeps(fake), async base => {
    const queued = await fetch(`${base}/api/plans/${CARD_ID}/swaps`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slotId: slot.id, recipeId: pick.recipeId }) });
    assert.ok(queued.status < 300, `swap status ${queued.status}`);
    const swapped = (await fake.status(CARD_ID)).swaps[slot.id];
    const card = await (await fetch(`${base}/api/plans/${CARD_ID}/cards/${slot.id}`)).json();
    assert.equal(card.title, displayTitle(swapped.fill.title));
    assert.notEqual(card.title, planTitle);
    assert.equal(card.code, 'R1');
  });
});

test('cards route: a recipe queued into a plate slot has no code in the plan, so it gets the next free one', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(CARD_ID, { stage: 'review', week: 0 });
  const slots = (await fake.status(CARD_ID)).weeks[0].slots;
  const plate = slots.find(s => s.fill?.type === 'plate');
  const recipes = slots.filter(s => s.fill?.type === 'recipe');
  const planCodes = new Set((await fake.status(CARD_ID)).weeks.flatMap(w => w.slots).filter(s => s.fill?.type === 'recipe').map(s => s.fill.recipeId)).size;
  fake.keepSwap(CARD_ID, plate.id, { recipeId: 'r-new' }, { ...JSON.parse(JSON.stringify(recipes[0].fill)), recipeId: 'r-new', title: 'Queued Recipe' });
  await withApp(cardDeps(fake), async base => {
    const card = await (await fetch(`${base}/api/plans/${CARD_ID}/cards/${plate.id}`)).json();
    assert.equal(card.title, 'Queued Recipe');
    assert.equal(card.code, `R${planCodes + 1}`);
  });
});

test('cards route: a status that cannot be read means no swaps; a lookup failure is a 503', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(CARD_ID, { stage: 'done' });
  const recipe = (await fake.status(CARD_ID)).weeks[0].slots.find(s => s.fill?.type === 'recipe');
  const broken = { ...fake, planView: fake.planView, status: async () => { throw new Error('boom'); } };
  await withApp(cardDeps(broken), async base => {
    const res = await fetch(`${base}/api/plans/${CARD_ID}/cards/${recipe.id}`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).title, displayTitle(recipe.fill.title));
  });
  await withApp(cardDeps(fake, { getRecipes: async () => { throw new Error('querySrv ENOTFOUND cluster'); } }), async base => {
    assert.equal((await fetch(`${base}/api/plans/${CARD_ID}/cards/${recipe.id}`)).status, 503);
  });
});
