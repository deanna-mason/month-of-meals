const test = require('node:test');
const assert = require('node:assert/strict');
const { checkBatch, applyRevision, batchFromProposal } = require('../../lib/prep/check');

// a week's components: days 1 Mon … 7 Sun; prep on 0 (the Sunday before) and 3 (Wed)
const comp = (id, extra) => ({ id, kind: 'recipe', item: id, dish: '', method: 'oven', rawGrams: 1000, eatDays: [1, 2], handsOn: 30, keepDays: 4, freezes: true, freezerDays: 60, fresh: false, ...extra });
const components = [
  comp('monA'), comp('monB', { method: 'stovetop' }),
  comp('satA', { eatDays: [5, 6] }), comp('satNoFreeze', { eatDays: [5, 6], freezes: false, freezerDays: null }),
  comp('big', { rawGrams: 5500, eatDays: [3, 4] }), comp('slow', { handsOn: 100, eatDays: [3, 4], method: 'stovetop' })
];
const ctx = extra => ({ components, unplanned: components.map(c => c.id), accepted: [], tries: 0, prepDays: [0, 3], sessionMinutes: 120, ...extra });
const batch = (ids, day, method = 'oven', extra) => ({ ...batchFromProposal({ component_ids: ids, day, method }), ...extra });
const codes = problems => problems.map(p => p.code);
const errors = problems => problems.filter(p => !p.advisory);

test('a batch on a day that is not a prep day is refused first', () => {
  assert.deepEqual(codes(checkBatch(batch(['monA'], 1), ctx())), ['NOT_A_PREP_DAY']);
  assert.match(checkBatch(batch(['monA'], 6), ctx())[0].message, /0 \(the Sunday before\) or 3 \(Wednesday\)/);
});

test('keep times come from the component: too old in the fridge, fine frozen; some things can\'t freeze', () => {
  // Sunday before -> Saturday is 6 days; keeps 4
  const old = checkBatch(batch(['satA'], 0), ctx());
  assert.deepEqual(codes(old), ['TOO_OLD']);
  assert.match(old[0].message, /It does freeze/);
  assert.deepEqual(errors(checkBatch(applyRevision(batch(['satA'], 0), { name: 'FreezeSome', args: { freeze_ids: ['satA'] } }), ctx())), []);
  assert.deepEqual(codes(checkBatch(batch(['satNoFreeze'], 0, 'oven', { frozenIds: ['satNoFreeze'] }), ctx())), ['CANT_FREEZE']);
  assert.deepEqual(errors(checkBatch(batch(['satA', 'satNoFreeze'], 3), ctx())), []);
  assert.deepEqual(codes(checkBatch(batch(['monA'], 3), ctx())), ['COOK_AFTER_EAT']);
});

test('capacity is per method and day, counting what is already accepted', () => {
  // oven: 3000 g x 2 loads
  assert.deepEqual(codes(checkBatch(batch(['big', 'satA'], 3), ctx())), ['OVER_CAPACITY']);
  const accepted = [{ componentIds: ['satA'], day: 3, method: 'oven', frozenIds: [] }];
  assert.deepEqual(codes(checkBatch(batch(['big'], 3), ctx({ accepted, unplanned: ['big', 'slow'] }))), ['OVER_CAPACITY']);
});

test('time is per day across every method: one cook, one session', () => {
  // already 30 min of oven work on Wednesday; 100 more at the stove makes 130 > 120
  const accepted = [{ componentIds: ['satA'], day: 3, method: 'oven', frozenIds: [] }];
  const problems = checkBatch(batch(['slow'], 3, 'stovetop'), ctx({ accepted, unplanned: ['slow', 'monA'] }));
  assert.deepEqual(codes(problems), ['OVER_TIME']);
  assert.match(problems[0].message, /130 minutes hands-on; a prep session is 120/);
  assert.deepEqual(checkBatch(batch(['slow'], 3, 'stovetop'), ctx({ sessionMinutes: 180, unplanned: ['slow'] })), []);
});

test('the batchmate suggestion only offers what fits the oven and the session', () => {
  const problems = checkBatch(batch(['monA'], 0), ctx({ sessionMinutes: 60 }));
  assert.deepEqual(codes(problems), ['MISSED_BATCHMATE']);
  // satA (frozen) fits the time; satNoFreeze would be too old and can't freeze; big is over capacity
  assert.deepEqual(problems[0].mateIds, ['satA']);
  assert.deepEqual(problems[0].freezeIds, ['satA']);
  assert.equal(problems[0].advisory, true);
  assert.deepEqual(checkBatch(batch(['monA'], 0), ctx({ tries: 1 })), []);
});

test('ids and methods are checked as in the original prep planner', () => {
  assert.deepEqual(codes(checkBatch(batch(['nope', 'monB'], 0), ctx())), ['UNKNOWN_COMPONENT', 'WRONG_METHOD']);
  assert.deepEqual(codes(checkBatch(batch(['monA'], 0), ctx({ unplanned: [] }))), ['ALREADY_PLANNED']);
  assert.deepEqual(codes(checkBatch(batch([], 0), ctx())), ['EMPTY_BATCH']);
});

test('days as the model writes them: numbers, "day 3", names; a move with no readable day keeps the day', () => {
  const { parseDay } = require('../../lib/prep/check');
  assert.deepEqual([3, '3', 'day 3', 'Wednesday', 'wed', 'the Sunday before', 'Sunday'].map(parseDay), [3, 3, 3, 3, 3, 0, 0]);
  assert.ok(Number.isNaN(parseDay(undefined)));
  assert.equal(applyRevision(batch(['monA'], 0), { name: 'MoveDay', args: { reason: 'x' } }).day, 0);
  assert.equal(applyRevision(batch(['monA'], 0), { name: 'MoveDay', args: { day: 'Wednesday' } }).day, 3);
});
