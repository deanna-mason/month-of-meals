const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { retrieveNode } = require('../../lib/graph/nodes/retrieve');
const { pickRecipesNode } = require('../../lib/graph/nodes/pick-recipes');
const { findSlot } = require('../../lib/plan/month');
const { fakeJev } = require('../helpers/fake-jev');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

const fillOf = (plan, id) => findSlot(plan, id).slot.fill;

// a state right after retrieve: lunch and dinner each have 5 candidates (r1-r5 and r6-r10)
async function afterRetrieve(extra = {}) {
  const state = startState({ requests: [{ slotId: 'w1-lunch-1', query: 'noodles' }, { slotId: 'w1-dinner-1', query: 'curry' }], ...extra });
  const { candidates } = await retrieveNode(state);
  return { ...state, candidates };
}

test('pick_recipes: JEV picks one recipe per slot, with its confidence and runners-up', async () => {
  const jev = fakeJev(() => 'r2');
  setDeps(fakeDeps({ jev }));
  const state = await afterRetrieve();
  const out = await pickRecipesNode(state);

  assert.equal(jev.requests.length, 1);
  assert.deepEqual(Object.keys(jev.requests[0].questions), ['q1', 'q2']);

  const lunch = fillOf(out.plan, 'w1-lunch-1');
  assert.equal(lunch.type, 'recipe');
  assert.equal(lunch.recipeId, 'r2');
  assert.equal(lunch.pickedBy, 'jev');
  assert.equal(lunch.confidence, 0.8);
  assert.equal(lunch.alsoGood.length, 2);
  assert.equal(fillOf(out.plan, 'w1-dinner-1').recipeId, 'r7');
  assert.equal(fillOf(out.plan, 'w1-breakfast-1'), null);
  assert.equal(fillOf(state.plan, 'w1-lunch-1'), null);

  assert.equal(out.trace.length, 1);
  assert.equal(out.trace[0].node, 'pick_recipes');
  assert.match(out.trace[0].decision, /w1-lunch-1: Recipe 2/);
});

test('pick_recipes: JEV down, so each slot takes search\'s #1 and the trace says why', async () => {
  setDeps(fakeDeps({ jev: fakeJev('error') }));
  const out = await pickRecipesNode(await afterRetrieve());
  assert.equal(fillOf(out.plan, 'w1-lunch-1').recipeId, 'r1');
  assert.equal(fillOf(out.plan, 'w1-lunch-1').pickedBy, 'fallback');
  assert.match(out.trace[0].decision, /JEV 500/);
});

test('pick_recipes: no candidates leaves an empty slot empty while building', async () => {
  setDeps(fakeDeps());
  const state = await afterRetrieve();
  state.candidates['w1-dinner-1'] = [];
  const out = await pickRecipesNode(state);
  assert.equal(fillOf(out.plan, 'w1-lunch-1').type, 'recipe');
  assert.equal(fillOf(out.plan, 'w1-dinner-1'), null);
});

test('pick_recipes: no candidates in a fix keeps the meal that was there', async () => {
  setDeps(fakeDeps());
  const state = await afterRetrieve({ mode: 'fix' });
  const old = { type: 'recipe', recipeId: 'old', title: 'Old dinner', macros: { kcal: 600, protein: 40 } };
  findSlot(state.plan, 'w1-dinner-1').slot.fill = old;
  state.candidates['w1-dinner-1'] = [];
  const out = await pickRecipesNode(state);
  assert.deepEqual(fillOf(out.plan, 'w1-dinner-1'), old);
});
