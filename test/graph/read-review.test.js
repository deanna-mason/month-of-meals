const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { readReviewNode } = require('../../lib/graph/nodes/read-review');
const { routeAfterReview } = require('../../lib/graph/routing');
const { fakeModel, call, says, text } = require('../helpers/fake-model');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

// week 2 in review, themed, with the person's reply waiting
function reviewState(reply) {
  const state = startState({ phase: 'review', week: 1, mode: 'review', tries: 1, reply, reviews: [] });
  state.plan.weeks[1].slots.forEach(s => { s.theme = ['thai', 'greek', 'mexican', 'italian'][s.part]; });
  return state;
}

test('read_review: a change becomes recipe searches in the person\'s words, with fresh tries', async () => {
  const model = fakeModel([says(call('change_meals', { changes: [
    { slot: 'w2-dinner-1', ask: 'something with salmon' },
    { slot: 'w2-lunch-3', ask: 'pasta', cuisine: 'italian' }
  ] }))]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const out = await readReviewNode(reviewState('salmon on Monday please, and pasta Friday'));

  assert.equal(out.decision, 'change');
  assert.deepEqual(out.requests, [
    { slotId: 'w2-dinner-1', query: 'something with salmon', cuisine: 'thai', diet: null },
    { slotId: 'w2-lunch-3', query: 'pasta', cuisine: 'italian', diet: null }
  ]);
  assert.deepEqual(out.plates, []);
  // not 'build' (build_plate must not move part on), and a fresh try for a lower-salt question later
  assert.equal(out.mode, 'change');
  assert.equal(out.tries, 0);
  assert.deepEqual(out.reviews, [{ week: 1, reply: 'salmon on Monday please, and pasta Friday', decision: 'change', changes: [
    { slot: 'w2-dinner-1', ask: 'something with salmon', cuisine: null },
    { slot: 'w2-lunch-3', ask: 'pasta', cuisine: 'italian' }
  ] }]);
  assert.deepEqual(model.seen[0].tools, ['approve_week', 'change_meals']);
  assert.match(model.seen[0].messages.at(-1).content, /salmon on Monday please/);
  assert.equal(out.trace[0].node, 'read_review');
  assert.match(out.trace[0].decision, /w2-dinner-1: something with salmon/);
  assert.equal(out.plan, undefined);
  assert.equal(routeAfterReview(out), 'retrieve');
});

test('read_review: approval, and a reply it can\'t act on', async () => {
  setDeps(fakeDeps({ model: fakeModel([says(call('approve_week', {}))]) }));
  const ok = await readReviewNode(reviewState('looks great'));
  assert.equal(ok.decision, 'approve');
  assert.deepEqual(ok.requests, []);
  assert.deepEqual(ok.reviews[0], { week: 1, reply: 'looks great', decision: 'approve', changes: [] });
  assert.equal(routeAfterReview(ok), 'approve');

  setDeps(fakeDeps({ model: fakeModel([text('Could you say more?')]) }));
  const huh = await readReviewNode(reviewState('hmm'));
  assert.equal(huh.decision, 'unclear');
  assert.deepEqual(huh.toolCalls, []);
  assert.equal(routeAfterReview(huh), 'ask_review');

  setDeps(fakeDeps({ model: fakeModel([says(call('change_meals', { changes: [{ slot: 'w1-lunch-1', ask: 'soup' }] }))]) }));
  const wrong = await readReviewNode(reviewState('soup last week'));
  assert.equal(wrong.decision, 'unclear');
  assert.match(wrong.trace[0].decision, /no such slot this week/);
});

test('read_review: a reply from the page ("didn\'t like it") passes on with no model call', async () => {
  const model = fakeModel([]);
  setDeps(fakeDeps({ model }));
  const state = startState({ phase: 'review', reply: '', requests: [{ slotId: 'w1-dinner-1', query: 'something different from Pad thai', cuisine: null }] });
  const changed = await readReviewNode({ ...state, decision: 'page-change' });
  assert.deepEqual([changed.decision, changed.mode, changed.tries], ['change', 'change', 0]);
  assert.deepEqual(changed.reviews[0].changes, [{ slot: 'w1-dinner-1', ask: 'something different from Pad thai' }]);
  assert.equal(routeAfterReview({ ...state, ...changed }), 'retrieve');
  const snack = await readReviewNode({ ...state, decision: 'snack' });
  assert.equal(routeAfterReview({ ...state, decision: 'snack', ...snack }), 'close_gaps');
  const none = await readReviewNode({ ...state, requests: [], decision: 'page-change' });
  assert.equal(routeAfterReview({ ...state, ...none }), 'ask_review');
  assert.equal(model.seen.length, 0);
});

test('read_review: the system text tells "more of something" apart from changing a kind of meal', async () => {
  const model = fakeModel([says(call('approve_week', {}))]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  await readReviewNode(reviewState('more fish'));
  const system = model.seen[0].messages[0].content;
  // a kind of meal: every matching slot, as before
  assert.match(system, /"lighter lunches"/);
  assert.match(system, /one entry per matching slot/);
  // more of something: only a few meals, lunches and dinners first, breakfasts only when named
  assert.match(system, /"more fish"/);
  assert.match(system, /about 2-4 a week/);
  assert.match(system, /prefer lunches and dinners/i);
  assert.match(system, /breakfasts/);
  // and meals that already have it are skipped
  assert.match(system, /skip meals that already have it/);
});

test('read_review: a typed reply leaves the reviewer\'s own pick alone and says so in the trace', async () => {
  const model = fakeModel([says(call('change_meals', { changes: [
    { slot: 'w2-dinner-1', ask: 'fish' },
    { slot: 'w2-lunch-1', ask: 'fish' }
  ] }))]);
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = reviewState('more fish');
  const dinner = state.plan.weeks[1].slots.find(s => s.id === 'w2-dinner-1');
  dinner.fill = { type: 'recipe', title: 'Pork Chops with Apples', recipeId: 'r1', pickedBy: 'you', macros: { kcal: 500, protein: 30 } };
  const out = await readReviewNode(state);
  assert.deepEqual(out.requests.map(r => r.slotId), ['w2-lunch-1']);
  assert.deepEqual(out.reviews[0].changes.map(c => c.slot), ['w2-lunch-1']);
  assert.match(out.trace[0].decision, /kept Mon\+Tue dinner: you picked it/);
});
