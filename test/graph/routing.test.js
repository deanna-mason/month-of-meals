const test = require('node:test');
const assert = require('node:assert/strict');
const { END } = require('@langchain/langgraph');
const { startState } = require('../helpers/graph-fixtures');
const { routeAfterFill, routeAfterPlate, routeAfterCheck, routeAfterApprove } = require('../../lib/graph/routing');

const plan = n => startState({ intake: { weeks: n } }).plan;
const request = { slotId: 'w1-lunch-1', query: 'noodles' };
const plate = { slotId: 'w1-dinner-1', foods: [{ name: 'chicken' }] };

test('routeAfterFill: any recipe search goes to retrieve first; plates only go straight to build_plate', () => {
  assert.equal(routeAfterFill({ requests: [request], plates: [] }), 'retrieve');
  // build_plate still runs after pick_recipes, so the plates aren't lost
  assert.equal(routeAfterFill({ requests: [request], plates: [plate] }), 'retrieve');
  assert.equal(routeAfterFill({ requests: [], plates: [plate] }), 'build_plate');
});

test('routeAfterPlate: while building, the next part until all four are done; then close_gaps', () => {
  assert.equal(routeAfterPlate({ mode: 'build', part: 1 }), 'fill_block');
  assert.equal(routeAfterPlate({ mode: 'build', part: 3 }), 'fill_block');
  // build_plate has just moved part on past the last one (Sun is part 3)
  assert.equal(routeAfterPlate({ mode: 'build', part: 4 }), 'close_gaps');
  // a fix changes meals across the week, so it always goes back to close_gaps and check_week
  assert.equal(routeAfterPlate({ mode: 'fix', part: 4 }), 'close_gaps');
});

test('routeAfterCheck while building: fix while there are problems and tries left; then the next week, or the review after week 4', () => {
  const problem = { kind: 'protein-day', message: 'Mon is short on protein' };
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [problem], tries: 0, week: 0 }), 'fix_week');
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [problem], tries: 2, week: 0 }), 'fix_week');
  // out of tries (MAX_TRIES is 3): the week goes on with its warnings
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [problem], tries: 3, week: 0 }), 'next_week');
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [], tries: 0, week: 2 }), 'next_week');
  // week 4 is index 3
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [], tries: 0, week: 3 }), 'start_review');
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'build', problems: [problem], tries: 3, week: 3 }), 'start_review');
  assert.equal(routeAfterCheck({ plan: plan(4), problems: [], tries: 0, week: 0 }), 'next_week');
});

test('routeAfterCheck while reviewing: no fix before a change, never the build again; days over the sodium limit are asked about first', () => {
  const protein = { kind: 'protein-day', message: 'Mon is short on protein' };
  const sodium = { kind: 'sodium-day', day: 'Tue', message: 'Tue is 340 mg over the sodium limit' };
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'review', problems: [protein], tries: 0, week: 0 }), 'ask_review');
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'review', problems: [], tries: 0, week: 3 }), 'ask_review');
  assert.equal(routeAfterCheck({ plan: plan(4), phase: 'review', problems: [protein, sodium], tries: 1, week: 2 }), 'confirm_sodium');
});

test('routeAfterCheck after a review change: fix what it broke while tries remain, then the review; sodium is still asked first', () => {
  const protein = { kind: 'protein-day', day: 'Sun', message: 'Sun is 22 g short on protein' };
  const sodium = { kind: 'sodium-day', day: 'Tue', message: 'Tue is 340 mg over the sodium limit' };
  const changed = { week: 0, reply: 'more fish', decision: 'change', changes: [{ slot: 'w1-dinner-1', ask: 'fish' }] };
  const review = extra => ({ plan: plan(4), phase: 'review', week: 0, reviews: [changed], ...extra });
  assert.equal(routeAfterCheck(review({ problems: [protein], tries: 0 })), 'fix_week');
  assert.equal(routeAfterCheck(review({ problems: [protein], tries: 2 })), 'fix_week');
  // out of tries (MAX_TRIES is 3): back to the reviewer with the warning
  assert.equal(routeAfterCheck(review({ problems: [protein], tries: 3 })), 'ask_review');
  assert.equal(routeAfterCheck(review({ problems: [], tries: 0 })), 'ask_review');
  // sodium only, or sodium with other problems: the sodium question comes first, as before
  assert.equal(routeAfterCheck(review({ problems: [sodium], tries: 0 })), 'confirm_sodium');
  assert.equal(routeAfterCheck(review({ problems: [protein, sodium], tries: 1 })), 'confirm_sodium');
  // a swap, an approval or an unclear reply after the change: no fix round
  const swap = { week: 0, reply: '', decision: 'swap', changes: [] };
  assert.equal(routeAfterCheck(review({ problems: [protein], tries: 0, reviews: [changed, swap] })), 'ask_review');
  // a change made in another week's review doesn't count for this week
  assert.equal(routeAfterCheck(review({ problems: [protein], tries: 0, week: 1 })), 'ask_review');
});

test('routeAfterApprove: the next week\'s check and review, or collecting the prep after four approvals', () => {
  assert.equal(routeAfterApprove({ plan: plan(4), approved: [0] }), 'check_week');
  assert.equal(routeAfterApprove({ plan: plan(4), approved: [0, 1, 2] }), 'check_week');
  assert.equal(routeAfterApprove({ plan: plan(4), approved: [0, 1, 2, 3] }), 'collect_prep');
});

test('a shorter plan: the review starts after its last week, and the prep is collected after its last approval', () => {
  assert.equal(routeAfterCheck({ plan: plan(2), phase: 'build', problems: [], tries: 0, week: 0 }), 'next_week');
  assert.equal(routeAfterCheck({ plan: plan(2), phase: 'build', problems: [], tries: 0, week: 1 }), 'start_review');
  assert.equal(routeAfterCheck({ plan: plan(1), phase: 'build', problems: [], tries: 0, week: 0 }), 'start_review');
  assert.equal(routeAfterApprove({ plan: plan(2), approved: [0] }), 'check_week');
  assert.equal(routeAfterApprove({ plan: plan(2), approved: [0, 1] }), 'collect_prep');
  assert.equal(routeAfterApprove({ plan: plan(1), approved: [0] }), 'collect_prep');
});
