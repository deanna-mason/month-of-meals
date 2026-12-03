const { test } = require('node:test');
const assert = require('node:assert/strict');
const { weekSlots, allSlots, mealsOn, dayLabel, slotLabel, PARTS, partOf, REPEATS, dayGroups } = require('../lib/plan/days');
const { DAYS } = require('../lib/plan/profile');
const { makeMonth } = require('../lib/plan/month');

const plan = makeMonth({ meals: ['breakfast', 'lunch', 'snack', 'dinner'] }, { kcal: 2000, protein: 100 });

test('dayLabel', () => {
  assert.equal(dayLabel(['Mon']), 'Mon');
  assert.equal(dayLabel(['Mon', 'Tue']), 'Mon+Tue');
  assert.equal(dayLabel(['Mon', 'Tue', 'Wed', 'Thu']), 'Mon–Thu');
  assert.equal(dayLabel(DAYS), 'Every day');
  assert.equal(dayLabel(['Fri', 'Sat', 'Sun']), 'Fri–Sun');
  assert.equal(dayLabel(['Sun', 'Mon']), 'Mon+Sun');
});

test('mealsOn', () => {
  assert.equal(mealsOn(plan.weeks[0], 'Mon').length, 4);
  assert.deepEqual(mealsOn(plan.weeks[0], 'Sun').map(s => s.id), ['w1-breakfast-4', 'w1-lunch-4', 'w1-snack-4', 'w1-dinner-4']);
});

test('weekSlots and allSlots', () => {
  const slots = weekSlots(plan.weeks[0]);
  assert.equal(slots.length, 16);
  assert.equal(slots[0].id, 'w1-breakfast-1');
  assert.equal(slots[15].id, 'w1-dinner-4');
  assert.equal(allSlots(plan).length, 64);
  assert.equal(allSlots(plan)[16].weekIndex, 1);
});

test('slotLabel', () => {
  assert.equal(slotLabel({ days: ['Wed', 'Thu'], kind: 'lunch' }), 'Wed+Thu lunch');
});

test('PARTS and partOf', () => {
  assert.deepEqual(PARTS, [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri', 'Sat'], ['Sun']]);
  assert.deepEqual(DAYS.map(partOf), [0, 0, 1, 1, 2, 2, 3]);
});

test('dayGroups: the four repeat choices', () => {
  assert.deepEqual(REPEATS, ['daily', 'pairs', 'halves', 'week']);
  assert.deepEqual(dayGroups('daily'), DAYS.map(d => [d]));
  assert.deepEqual(dayGroups('pairs'), [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri', 'Sat'], ['Sun']]);
  assert.deepEqual(dayGroups('halves'), [['Mon', 'Tue', 'Wed', 'Thu'], ['Fri', 'Sat', 'Sun']]);
  assert.deepEqual(dayGroups('week'), [DAYS]);
});

test('dayGroups: skipped days come out, and what is left splits into runs of days in a row', () => {
  assert.deepEqual(dayGroups('week', ['Sat']), [['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], ['Sun']]);
  assert.deepEqual(dayGroups('halves', ['Wed']), [['Mon', 'Tue'], ['Thu'], ['Fri', 'Sat', 'Sun']]);
  assert.deepEqual(dayGroups('pairs', ['Sat']), [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri'], ['Sun']]);
  assert.deepEqual(dayGroups('daily', ['Mon', 'Sun']).length, 5);
});
