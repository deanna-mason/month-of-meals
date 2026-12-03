const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { fixWeekNode } = require('../../lib/graph/nodes/fix-week');
const { fakeModel, call, says } = require('../helpers/fake-model');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

const PROBLEM = { kind: 'day-protein', message: 'Mon is 30 g short on protein' };

// week 1, built, with one problem from check_week
function checkedState(extra = {}) {
  const state = startState({ part: 4, problems: [PROBLEM], ...extra });
  state.plan.weeks[0].slots.forEach(s => { s.theme = ['thai', 'greek', 'mexican', 'italian'][s.part]; });
  return state;
}

test('fix_week: repicks and plates for the slots to change, in fix mode, one more try', async () => {
  const model = fakeModel([says(
    call('repick', { slot: 'w1-dinner-1', query: 'high-protein chicken curry' }),
    call('build_plate', { slot: 'w1-lunch-1', foods: [{ name: 'zz chicken' }] }),
    // a whole week has four lunches, so a fix has to name the slot by its id
    call('repick', { slot: 'lunch', query: 'tofu bowl' })
  )]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = checkedState({ tries: 1 });
  const out = await fixWeekNode(state);

  assert.deepEqual(out.requests, [{ slotId: 'w1-dinner-1', query: 'high-protein chicken curry', cuisine: 'thai', diet: null }]);
  assert.deepEqual(out.plates, [{ slotId: 'w1-lunch-1', foods: [{ name: 'zz chicken' }] }]);
  // without mode 'fix', build_plate would move part on and routeAfterPlate would start filling parts again
  assert.equal(out.mode, 'fix');
  assert.equal(out.tries, 2);

  assert.deepEqual(model.seen[0].tools, ['repick', 'build_plate']);
  assert.match(model.seen[0].messages.at(-1).content, /Mon is 30 g short on protein/);
  assert.equal(out.toolCalls.length, 3);
  assert.equal(out.trace[0].node, 'fix_week');
  assert.match(out.trace[0].decision, /w1-dinner-1 repick/);
  assert.match(out.trace[0].decision, /no such slot/);
  // fix_week only decides what to change; the later nodes change the plan
  assert.equal(out.plan, undefined);
});

test('fix_week: no usable calls still counts as a try, so the loop always ends', async () => {
  setDeps(fakeDeps({ model: fakeModel([says()]) }));
  const out = await fixWeekNode(checkedState());
  assert.deepEqual(out.requests, []);
  assert.deepEqual(out.plates, []);
  assert.equal(out.mode, 'fix');
  assert.equal(out.tries, 1);
});

test('fix_week in the review: the meals the reviewer changed or picked stay, unless a problem is about that meal', async () => {
  const model = fakeModel([says(
    call('repick', { slot: 'w1-dinner-1', query: 'high-protein chicken' }),
    call('repick', { slot: 'w1-lunch-1', query: 'high-protein tofu' }),
    call('repick', { slot: 'w1-lunch-2', query: 'high-protein beans' }),
    call('repick', { slot: 'w1-breakfast-1', query: 'eggs' })
  )]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = checkedState({
    phase: 'review', tries: 0,
    problems: [PROBLEM, { kind: 'empty', slotId: 'w1-lunch-2', message: 'Wed+Thu lunch is empty' }],
    reviews: [{ week: 0, reply: 'more fish', decision: 'change', changes: [{ slot: 'w1-dinner-1', ask: 'fish' }, { slot: 'w1-lunch-2', ask: 'fish' }] }]
  });
  const lunch = state.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-1');
  lunch.fill = { type: 'recipe', title: 'Pad Thai', recipeId: 'r9', pickedBy: 'you', macros: { kcal: 500, protein: 20 } };
  const out = await fixWeekNode(state);

  // the reviewer's fish dinner and their pick stay; the empty lunch they asked for can still be filled
  assert.deepEqual(out.requests.map(r => r.slotId), ['w1-lunch-2', 'w1-breakfast-1']);
  assert.match(out.trace[0].decision, /kept Mon\+Tue dinner: you asked for it/);
  assert.match(out.trace[0].decision, /kept Mon\+Tue lunch: you picked it/);
  // the prompt says which meals to leave
  const human = model.seen[0].messages.at(-1).content;
  assert.match(human, /w1-dinner-1 \([^)]*\): [^\n]*keep: the person asked for it/);
  assert.match(human, /w1-lunch-1 \([^)]*\): [^\n]*keep: the person picked it/);
  assert.doesNotMatch(human, /w1-lunch-2 \([^)]*\): [^\n]*keep/);
});

test('fix_week in the review: a repeat or portion problem on a kept meal leaves it; the fix changes a different meal', async () => {
  const model = fakeModel([says(
    call('repick', { slot: 'w1-dinner-1', query: 'something new' }),
    call('repick', { slot: 'w1-lunch-1', query: 'smaller portion' }),
    call('repick', { slot: 'w1-dinner-2', query: 'high-protein chicken' })
  )]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = checkedState({
    phase: 'review', tries: 0,
    problems: [
      { kind: 'repeat', slotId: 'w1-dinner-1', message: 'Mon+Tue dinner repeats week 2' },
      { kind: 'portion', slotId: 'w1-lunch-1', message: 'Mon+Tue lunch is 2.5 servings' },
      PROBLEM
    ],
    reviews: [{ week: 0, reply: 'more fish', decision: 'change', changes: [{ slot: 'w1-dinner-1', ask: 'fish' }] }]
  });
  const lunch = state.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-1');
  lunch.fill = { type: 'recipe', title: 'Pad Thai', recipeId: 'r9', pickedBy: 'you', macros: { kcal: 500, protein: 20 } };
  const out = await fixWeekNode(state);
  assert.deepEqual(out.requests.map(r => r.slotId), ['w1-dinner-2']);
  assert.match(out.trace[0].decision, /kept Mon\+Tue dinner: you asked for it/);
  assert.match(out.trace[0].decision, /kept Mon\+Tue lunch: you picked it/);
});

test('fix_week in the review: an allergy on a kept meal can still be fixed there', async () => {
  const model = fakeModel([says(call('repick', { slot: 'w1-dinner-1', query: 'no peanuts' }))]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = checkedState({
    phase: 'review', tries: 0,
    problems: [{ kind: 'allergy', slotId: 'w1-dinner-1', message: 'Mon+Tue dinner has peanut' }],
    reviews: [{ week: 0, reply: 'more fish', decision: 'change', changes: [{ slot: 'w1-dinner-1', ask: 'fish' }] }]
  });
  const out = await fixWeekNode(state);
  assert.deepEqual(out.requests.map(r => r.slotId), ['w1-dinner-1']);
});
