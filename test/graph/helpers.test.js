const test = require('node:test');
const assert = require('node:assert/strict');
const partThemes = week => [0, 1, 2, 3].map(p => week.slots.find(s => s.part === p).theme);
const { traceRow, applyWeekPlan, fallbackWeekPlan, splitSlotCalls, slotsToPick, fillFromPick } = require('../../lib/graph/helpers');
const { startState, fakeSearchFoods } = require('../helpers/graph-fixtures');

test('traceRow: node, decision and a time', () => {
  const r = traceRow('retrieve', 'found 5');
  assert.equal(r.node, 'retrieve');
  assert.equal(r.decision, 'found 5');
  assert.ok(!Number.isNaN(Date.parse(r.at)));
});

test('applyWeekPlan: themes on slots by part, anchors matched to foods, the old plan untouched', async () => {
  const { plan } = startState();
  const next = await applyWeekPlan(plan, 1, { themes: ['thai', 'greek', 'mexican', 'italian'], anchors: ['zz spinach', 'zz chicken', 'unknown thing'] }, fakeSearchFoods);
  assert.deepEqual(partThemes(next.weeks[1]), ['thai', 'greek', 'mexican', 'italian']);
  assert.deepEqual(next.weeks[1].themes, ['thai', 'greek', 'mexican', 'italian']);
  assert.deepEqual(next.weeks[1].anchors, [{ name: 'zz spinach', fdcId: 168462 }, { name: 'zz chicken', fdcId: 171477 }, { name: 'unknown thing', fdcId: null }]);
  assert.equal(plan.weeks[1].slots.find(s => s.part === 0).theme, null);
  assert.deepEqual(plan.weeks[1].anchors, []);
});

test('splitSlotCalls: searches and repicks become requests in the slot\'s theme, plates stay plates', () => {
  const { plan } = startState();
  plan.weeks[0].slots.filter(s => s.part === 1).forEach(s => { s.theme = 'mexican'; });
  const out = splitSlotCalls([
    { name: 'search_recipes', args: { slot: 'w1-lunch-2', query: 'burrito bowl', cuisine: null, diet: null } },
    { name: 'search_recipes', args: { slot: 'w1-dinner-2', query: 'pad thai', cuisine: 'thai', diet: 'vegan' } },
    { name: 'repick', args: { slot: 'w1-breakfast-2', query: 'eggs' } },
    { name: 'build_plate', args: { slot: 'w1-lunch-1', foods: [{ name: 'zz chicken', grams: 120 }] } }
  ], plan);
  assert.deepEqual(out.requests, [
    { slotId: 'w1-lunch-2', query: 'burrito bowl', cuisine: 'mexican', diet: null },
    { slotId: 'w1-dinner-2', query: 'pad thai', cuisine: 'thai', diet: 'vegan' },
    { slotId: 'w1-breakfast-2', query: 'eggs', cuisine: 'mexican', diet: null }
  ]);
  assert.deepEqual(out.plates, [{ slotId: 'w1-lunch-1', foods: [{ name: 'zz chicken', grams: 120 }] }]);
});

test('slotsToPick and fillFromPick', () => {
  const { plan } = startState();
  plan.weeks[0].slots.filter(s => s.part === 0).forEach(s => { s.theme = 'thai'; });
  const c = id => ({ recipeId: id, title: id, portion: 1, macros: { kcal: 500 }, perServing: { kcal: 500 }, macroSource: 'usda', fdcIds: [], names: [], line: 'x', score: 0.9 });
  const [s] = slotsToPick(plan, [{ slotId: 'w1-lunch-1', query: 'noodles' }], { 'w1-lunch-1': [c('a')] });
  assert.deepEqual({ ...s, budget: undefined }, { id: 'w1-lunch-1', kind: 'lunch', label: 'Mon+Tue', theme: 'thai', ask: 'noodles', budget: undefined, candidates: [c('a')] });
  assert.deepEqual(slotsToPick(plan, [{ slotId: 'w1-dinner-1', query: 'x' }], {})[0].candidates, []);
  const fill = fillFromPick({ candidate: c('a'), confidence: 0.4, source: 'jev', alsoGood: [{ candidate: c('b'), p: 0.3 }] });
  assert.equal(fill.type, 'recipe');
  assert.equal(fill.recipeId, 'a');
  assert.equal(fill.pickedBy, 'jev');
  assert.equal(fill.confidence, 0.4);
  assert.deepEqual(fill.alsoGood.map(x => [x.recipeId, x.p, x.type]), [['b', 0.3, 'recipe']]);
  assert.equal(fill.line, undefined);
  assert.equal(fillFromPick({ candidate: null, confidence: null, source: 'none', alsoGood: [] }), null);
});

test('fallbackWeekPlan: the person\'s cuisines in turn, carrying on week to week; none at intake, no themes', () => {
  assert.deepEqual(fallbackWeekPlan({ cuisines: ['thai', 'greek', 'mexican'] }, 0), { themes: ['thai', 'greek', 'mexican', 'thai'], anchors: [] });
  assert.deepEqual(fallbackWeekPlan({ cuisines: ['thai', 'greek', 'mexican'] }, 1).themes, ['greek', 'mexican', 'thai', 'greek']);
  assert.deepEqual(fallbackWeekPlan({ cuisines: [] }, 2), { themes: [], anchors: [] });
});

test('distinctThemes: a repeated cuisine is swapped for one of the person\'s not in the week, unused ones first', () => {
  const { distinctThemes } = require('../../lib/graph/helpers');
  // the live week 2: japanese, korean, japanese, korean
  assert.deepEqual(distinctThemes(['japanese', 'korean', 'japanese', 'korean'], ['thai', 'mexican', 'japanese', 'indian'], ['thai']), ['japanese', 'korean', 'mexican', 'indian']);
  assert.deepEqual(distinctThemes(['thai', 'greek', 'mexican', 'italian'], ['thai']), ['thai', 'greek', 'mexican', 'italian']);
  assert.deepEqual(distinctThemes(['thai', 'thai', 'greek', 'greek'], ['thai', 'greek']), ['thai', 'thai', 'greek', 'greek']);
  assert.deepEqual(distinctThemes(['thai', 'thai'], undefined), ['thai', 'thai']);
});

test('applyWeekPlan: repeats in a week are fixed from the profile\'s cuisines', async () => {
  const { plan } = startState();
  const next = await applyWeekPlan(plan, 0, { themes: ['thai', 'thai', 'greek', 'thai'], anchors: [] }, fakeSearchFoods, { cuisines: ['thai', 'greek', 'indian', 'mexican'] });
  assert.deepEqual(partThemes(next.weeks[0]), ['thai', 'indian', 'greek', 'mexican']);
});

test('applyWeekPlan: an avoided theme is replaced', async () => {
  const { plan } = startState();
  const next = await applyWeekPlan(plan, 0, { themes: ['thai', 'italian'], anchors: [] }, fakeSearchFoods, { cuisines: [], avoidCuisines: ['thai'] });
  assert.deepEqual(next.weeks[0].themes, [null, 'italian']);
  const spare = await applyWeekPlan(plan, 0, { themes: ['Thai', 'italian'], anchors: [] }, fakeSearchFoods, { cuisines: ['thai', 'greek'], avoidCuisines: ['thai'] });
  assert.deepEqual(spare.weeks[0].themes, ['greek', 'italian']);
});

test('fallbackWeekPlan skips avoided cuisines; the spare check reads slugged themes', async () => {
  assert.deepEqual(fallbackWeekPlan({ cuisines: ['thai', 'greek'], avoidCuisines: ['thai'] }, 0).themes, ['greek', 'greek', 'greek', 'greek']);
  assert.deepEqual(fallbackWeekPlan({ cuisines: ['thai'], avoidCuisines: ['thai'] }, 0).themes, []);
  const { plan } = startState();
  const next = await applyWeekPlan(plan, 0, { themes: ['Middle Eastern', 'thai'], anchors: [] }, fakeSearchFoods, { cuisines: ['middle-eastern', 'greek'], avoidCuisines: ['thai'] });
  assert.deepEqual(next.weeks[0].themes, ['Middle Eastern', 'greek']);
});

test('settledWeeks: approved weeks, except the one just approved until start_prep has run for it', () => {
  const { settledWeeks, lastApproved } = require('../../lib/graph/helpers');
  const state = { approved: [0, 1], reviews: [{ week: 0, decision: 'approve' }, { week: 1, decision: 'change' }, { week: 1, decision: 'approve' }] };
  assert.equal(lastApproved(state), 1);
  assert.equal(lastApproved({}), null);
  // approve ran, start_prep is next (or failed): week 2's old prep isn't shown as its prep
  assert.deepEqual(settledWeeks(state, ['start_prep']), [0]);
  assert.deepEqual(settledWeeks(state, ['ask_review']), [0, 1]);
  assert.deepEqual(settledWeeks({}, []), []);
});
