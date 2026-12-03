const test = require('node:test');
const assert = require('node:assert/strict');
const { savedStatus } = require('../lib/plan/saved-status');

const weeks = [{ id: 'w1' }, { id: 'w2' }];
const profile = {
  dislikedRecipes: ['r1'], dislikedFoods: ['cilantro'],
  myFoods: [{ id: 'f1', name: 'Jerky', serving: '1 bag', kcal: 100, protein: 10, use: { as: 'swap', kinds: ['snack'] } }, { id: 'f2', name: 'Oats', use: { as: 'eat' } }]
};

test('savedStatus: a finished saved plan has the status keys, read-only', () => {
  const s = savedStatus('abc', { profile, targets: { kcal: 2000 }, plan: { weeks }, approved: [0, 1], prep: { 0: { sessions: [] }, 1: { sessions: [] } } });
  assert.deepEqual(s, {
    threadId: 'abc', running: false, phase: 'review', week: 0, approved: [0, 1], targets: { kcal: 2000 }, weeks,
    waitingFor: null, failed: false, done: true, prep: { 0: 'ready', 1: 'ready' }, swaps: {}, changes: {},
    swapFoods: [{ id: 'f1', name: 'Jerky', serving: '1 bag', kcal: 100, protein: 10, kinds: ['snack'] }],
    dislikes: { recipes: ['r1'], foods: ['cilantro'] }, profile, pendingProfile: false, saved: true
  });
});

test('savedStatus: an unfinished plan is not done; weeks without a sheet are not listed', () => {
  const s = savedStatus('abc', { profile: {}, plan: { weeks }, approved: [0], prep: { 0: { sessions: [] } } });
  assert.equal(s.done, false);
  assert.deepEqual(s.prep, { 0: 'ready' });
  assert.deepEqual(s.dislikes, { recipes: [], foods: [] });
  assert.equal(s.saved, true);
});

test('savedStatus: null profile, prep and approved do not throw', () => {
  const s = savedStatus('abc', { profile: null, prep: null, approved: null, plan: { weeks } });
  assert.deepEqual([s.prep, s.approved, s.dislikes, s.swapFoods, s.done], [{}, [], { recipes: [], foods: [] }, [], false]);
});

test('savedStatus: a plan with no weeks is not done', () => {
  assert.equal(savedStatus('abc', { plan: { weeks: [] }, approved: [] }).done, false);
});
