const test = require('node:test');
const assert = require('node:assert/strict');
const { ToolMessage } = require('@langchain/core/messages');
const { checkSlotCalls, checkFixCalls, toolMessagesFor } = require('../lib/plan/slot-calls');

const slots = ['breakfast', 'lunch', 'snack', 'dinner'].map(kind => ({ id: `w1-${kind}-2`, kind, theme: 'thai' }));
const themed = theme => slots.map(s => ({ ...s, theme }));
const call = (name, args, id) => ({ name, args, id, type: 'tool_call' });

test('one call per slot passes through, in slot order', () => {
  const { calls, skipped, notes } = checkSlotCalls([
    call('build_plate', { slot: 'w1-dinner-2', foods: [{ name: 'salmon' }] }, 'c1'),
    call('search_recipes', { slot: 'w1-breakfast-2', query: 'oats' }, 'c2'),
    call('search_recipes', { slot: 'w1-lunch-2', query: 'tacos' }, 'c3')
  ], slots);
  assert.deepEqual(calls.map(c => [c.id, c.args.slot]), [['c2', 'w1-breakfast-2'], ['c3', 'w1-lunch-2'], ['c1', 'w1-dinner-2']]);
  assert.deepEqual(skipped, {});
  assert.deepEqual(notes, []);
});

test('duplicates, unknown slots, other tools and snack calls are dropped with a reason', () => {
  const { calls, skipped } = checkSlotCalls([
    call('search_recipes', { slot: 'w1-lunch-2', query: 'a' }, 'c1'),
    call('search_recipes', { slot: 'w1-lunch-2', query: 'b' }, 'c2'),
    call('search_recipes', { slot: 'w9-lunch-9', query: 'c' }, 'c3'),
    call('pick', { slot: 'w1-dinner-2' }, 'c4'),
    call('build_plate', { slot: 'w1-snack-2', foods: [{ name: 'apple' }] }, 'c5')
  ], slots);
  assert.equal(calls.find(c => c.args.slot === 'w1-lunch-2').id, 'c1');
  assert.deepEqual(skipped, { c2: 'this slot already has a call', c3: 'no such slot', c4: 'not a slot tool', c5: 'the snack is built by code' });
  assert.ok(calls.every(c => c.args.slot !== 'w1-snack-2'));
});

test('missing slots get a default search from the theme and kind', () => {
  const { calls, notes } = checkSlotCalls([call('search_recipes', { slot: 'w1-lunch-2', query: 'pad thai' }, 'c1')], slots);
  assert.deepEqual(calls.map(c => [c.args.slot, c.args.query, c.id]), [
    ['w1-breakfast-2', 'thai breakfast', 'auto-w1-breakfast-2'], ['w1-lunch-2', 'pad thai', 'c1'], ['w1-dinner-2', 'thai dinner', 'auto-w1-dinner-2']
  ]);
  assert.equal(notes.length, 2);
  assert.equal(checkSlotCalls([], themed(null)).calls[0].args.query, 'breakfast');
  assert.equal(checkSlotCalls(undefined, themed('greek')).calls.length, 3);
});

test('a slot named by its kind is accepted and rewritten to the id', () => {
  const { calls } = checkSlotCalls([call('search_recipes', { slot: 'Dinner', query: 'curry' }, 'c1')], slots);
  assert.deepEqual(calls.at(-1).args, { slot: 'w1-dinner-2', query: 'curry' });
});

test('a part with only two meals', () => {
  const two = [{ id: 'w1-lunch-4', kind: 'lunch' }, { id: 'w1-dinner-4', kind: 'dinner' }];
  assert.deepEqual(checkSlotCalls([], two).calls.map(c => c.args.slot), ['w1-lunch-4', 'w1-dinner-4']);
});

test('a kind names a slot only when the part has just one slot of that kind', () => {
  const part = [{ id: 'w1-lunch-2', kind: 'lunch', theme: 'thai' }, { id: 'w1-dinner-3', kind: 'dinner', theme: 'thai' }, { id: 'w1-dinner-4', kind: 'dinner', theme: 'thai' }];
  const { calls, skipped } = checkSlotCalls([call('search_recipes', { slot: 'dinner', query: 'curry' }, 'c1'), call('search_recipes', { slot: 'lunch', query: 'noodles' }, 'c2')], part);
  assert.deepEqual(skipped, { c1: 'no such slot' });
  assert.deepEqual(calls.map(c => [c.id, c.args.slot]), [['c2', 'w1-lunch-2'], ['auto-w1-dinner-3', 'w1-dinner-3'], ['auto-w1-dinner-4', 'w1-dinner-4']]);
  // one dinner slot: "dinner" still finds it
  const one = checkSlotCalls([call('search_recipes', { slot: 'dinner', query: 'curry' }, 'c1')], part.slice(0, 2));
  assert.deepEqual(one.calls.map(c => [c.id, c.args.slot]), [['auto-w1-lunch-2', 'w1-lunch-2'], ['c1', 'w1-dinner-3']]);
});

test('toolMessagesFor answers every call, objects as JSON, ok by default', () => {
  const calls = [call('search_recipes', {}, 'c1'), call('pick', {}, 'c2'), call('build_plate', {}, 'c3')];
  const msgs = toolMessagesFor(calls, { c1: 'skipped: no such slot', c3: { items: [1] } });
  assert.ok(msgs.every(m => m instanceof ToolMessage));
  assert.deepEqual(msgs.map(m => [m.tool_call_id, m.content]), [['c1', 'skipped: no such slot'], ['c2', 'ok'], ['c3', '{"items":[1]}']]);
  assert.deepEqual(toolMessagesFor(undefined), []);
});

test('fix calls: repick or build_plate by slot id across the week; no default calls are added', () => {
  const week = [1, 2].flatMap(n => ['lunch', 'snack', 'dinner'].map(kind => ({ id: `w1-${kind}-${n}`, kind })));
  const { calls, skipped } = checkFixCalls([
    call('repick', { slot: 'w1-lunch-2', query: 'lighter' }, 'f1'),
    call('repick', { slot: 'lunch', query: 'x' }, 'f2'),
    call('build_plate', { slot: 'w1-snack-1', foods: [{ name: 'apple' }] }, 'f3'),
    call('search_recipes', { slot: 'w1-dinner-1', query: 'x' }, 'f4'),
    call('build_plate', { slot: 'w1-dinner-1', foods: [{ name: 'salmon' }] }, 'f5')
  ], week);
  assert.deepEqual(calls.map(c => [c.name, c.args.slot]), [['repick', 'w1-lunch-2'], ['build_plate', 'w1-dinner-1']]);
  assert.deepEqual(skipped, { f2: 'no such slot', f3: 'the snack is built by code', f4: 'not a slot tool' });
});

test('calls with bad arguments are skipped: fill_block searches those slots by default', () => {
  const { calls, skipped } = checkSlotCalls([
    call('build_plate', { slot: 'w1-lunch-2', foods: ['chicken', 'rice'] }, 'b1'),
    call('build_plate', { slot: 'w1-dinner-2' }, 'b2'),
    call('search_recipes', { slot: 'w1-breakfast-2' }, 'b3')
  ], slots);
  assert.match(skipped.b1, /^bad arguments \(foods\.0/);
  assert.match(skipped.b2, /^bad arguments \(foods\)/);
  assert.match(skipped.b3, /^bad arguments \(query\)/);
  assert.deepEqual(calls.map(c => [c.name, c.id]), [['search_recipes', 'auto-w1-breakfast-2'], ['search_recipes', 'auto-w1-lunch-2'], ['search_recipes', 'auto-w1-dinner-2']]);
});

test('checkReviewCalls: approve, change by slot id, or unclear', () => {
  const { checkReviewCalls } = require('../lib/plan/slot-calls');
  const slots = [{ id: 'w2-lunch-1', kind: 'lunch' }, { id: 'w2-snack-1', kind: 'snack' }, { id: 'w2-dinner-3', kind: 'dinner' }];
  const c = (name, args, id = name) => ({ name, args, id });

  assert.deepEqual(checkReviewCalls([c('approve_week', {})], slots), { decision: 'approve', changes: [], notes: [] });
  assert.deepEqual(checkReviewCalls([], slots).decision, 'unclear');
  assert.deepEqual(checkReviewCalls(undefined, slots).decision, 'unclear');

  const out = checkReviewCalls([
    c('change_meals', { changes: [
      { slot: 'w2-dinner-3', ask: 'something with salmon' },
      { slot: 'lunch', ask: 'no soup' },
      { slot: 'w2-snack-1', ask: 'nuts' },
      { slot: 'w2-dinner-3', ask: 'twice' },
      { slot: 'w1-lunch-1', ask: 'last week' }
    ] }),
    c('approve_week', {})
  ], slots);
  assert.equal(out.decision, 'change');
  assert.deepEqual(out.changes, [{ slot: 'w2-dinner-3', ask: 'something with salmon', cuisine: null }]);
  assert.equal(out.notes.length, 4);

  assert.equal(checkReviewCalls([c('change_meals', { changes: [{ slot: 'w9-lunch-9', ask: 'x' }] })], slots).decision, 'unclear');
  assert.equal(checkReviewCalls([c('change_meals', { changes: 'all of it' })], slots).decision, 'unclear');
});

test('checkReviewCalls: a meal the reviewer picked with "Use this" stays, unless the reply names that dish', () => {
  const { checkReviewCalls } = require('../lib/plan/slot-calls');
  const slots = [
    { id: 'w1-dinner-1', kind: 'dinner', days: ['Mon', 'Tue'], fill: { type: 'recipe', title: 'Pork Chops with Apples', pickedBy: 'you' } },
    { id: 'w1-lunch-1', kind: 'lunch', days: ['Mon', 'Tue'], fill: { type: 'recipe', title: 'Chicken Noodle Bowl', pickedBy: 'model' } },
    { id: 'w1-lunch-2', kind: 'lunch', days: ['Wed', 'Thu'], fill: { type: 'food', name: 'Oikos Triple Zero', pickedBy: 'you' } }
  ];
  const calls = [{ name: 'change_meals', id: 'c1', args: { changes: [
    { slot: 'w1-dinner-1', ask: 'a fish dinner' },
    { slot: 'w1-lunch-1', ask: 'a fish lunch' },
    { slot: 'w1-lunch-2', ask: 'a fish lunch' }
  ] } }];

  // "more fish" names neither pick: both are dropped, with a note for the trace
  const fish = checkReviewCalls(calls, slots, 'more fish');
  assert.deepEqual(fish.changes.map(c => c.slot), ['w1-lunch-1']);
  assert.ok(fish.notes.includes('kept Mon+Tue dinner: you picked it'), fish.notes.join(' | '));
  assert.ok(fish.notes.includes('kept Wed+Thu lunch: you picked it'), fish.notes.join(' | '));

  // a reply that names the dish (any case: its short name, or all its main words) changes it
  assert.deepEqual(checkReviewCalls(calls, slots, 'swap the PORK CHOPS for fish').changes.map(c => c.slot), ['w1-dinner-1', 'w1-lunch-1']);
  assert.deepEqual(checkReviewCalls(calls, slots, 'no more zero triple oikos, and the pork chop too').changes.map(c => c.slot), ['w1-dinner-1', 'w1-lunch-1', 'w1-lunch-2']);
  // one word of the dish is not naming it
  assert.deepEqual(checkReviewCalls(calls, slots, 'more pork, less oikos').changes.map(c => c.slot), ['w1-lunch-1']);
  // with no reply given, picks are kept too
  assert.deepEqual(checkReviewCalls(calls, slots).changes.map(c => c.slot), ['w1-lunch-1']);
});

test('checkReviewCalls: "more salmon" leaves a picked Salmon Bowl; its name or its day and meal unlock it', () => {
  const { checkReviewCalls } = require('../lib/plan/slot-calls');
  const slots = [{ id: 'w1-dinner-1', kind: 'dinner', days: ['Mon', 'Tue'], fill: { type: 'recipe', title: 'Salmon Bowl', pickedBy: 'you' } }];
  const change = [{ name: 'change_meals', id: 'c1', args: { changes: [{ slot: 'w1-dinner-1', ask: 'something else' }] } }];
  const slotsOf = reply => checkReviewCalls(change, slots, reply).changes.map(c => c.slot);
  assert.deepEqual(slotsOf('more salmon'), []);
  assert.deepEqual(slotsOf('change the salmon bowl'), ['w1-dinner-1']);
  // the slot named by day and meal, in slotLabel's forms or in full, any case
  assert.deepEqual(slotsOf('change Mon dinner'), ['w1-dinner-1']);
  assert.deepEqual(slotsOf("Monday's dinner please"), ['w1-dinner-1']);
  assert.deepEqual(slotsOf('MON+TUE DINNER'), ['w1-dinner-1']);
  assert.deepEqual(slotsOf('tuesday dinners are too much'), ['w1-dinner-1']);
  // a day alone, or the meal alone, is not the slot
  assert.deepEqual(slotsOf('more fish on Monday'), []);
  assert.deepEqual(slotsOf('more fish at dinner'), []);
  assert.deepEqual(slotsOf('change Wed dinner'), []);
});

test('checkReviewCalls: when the guard drops every change, the reply is unclear, never an approval', () => {
  const { checkReviewCalls } = require('../lib/plan/slot-calls');
  const slots = [{ id: 'w1-dinner-1', kind: 'dinner', days: ['Mon', 'Tue'], fill: { type: 'recipe', title: 'Pork Chops', pickedBy: 'you' } }];
  const calls = [
    { name: 'change_meals', id: 'c1', args: { changes: [{ slot: 'w1-dinner-1', ask: 'fish' }] } },
    { name: 'approve_week', id: 'a1', args: {} }
  ];
  const out = checkReviewCalls(calls, slots, 'looks good, more fish though');
  assert.equal(out.decision, 'unclear');
  assert.deepEqual(out.changes, []);
  assert.ok(out.notes.includes('kept Mon+Tue dinner: you picked it'));
  // an approval alone is still an approval
  assert.equal(checkReviewCalls([calls[1]], slots, 'looks good').decision, 'approve');
});
