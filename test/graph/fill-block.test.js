const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { fillBlockNode } = require('../../lib/graph/nodes/fill-block');
const { fakeModel, call, says } = require('../helpers/fake-model');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

// a state in week 1, part 2 (Wed+Thu), with the part's theme set by draft_week
function blockState() {
  const state = startState({ part: 1 });
  state.plan.weeks[0].slots.filter(s => s.part === 1).forEach(s => { s.theme = 'thai'; });
  return state;
}

test('fill_block: one call per slot becomes search requests and plates', async () => {
  const model = fakeModel([says(
    call('search_recipes', { slot: 'w1-lunch-2', query: 'peanut-free noodle salad', cuisine: null }),
    call('build_plate', { slot: 'dinner', foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] })
  )]);
  // the thinking model has no replies, so using it instead would throw
  setDeps(fakeDeps({ model, thinkingModel: fakeModel([]) }));
  const state = blockState();
  const out = await fillBlockNode(state);

  // lunch searched in the slot's theme; breakfast had no call, so code searched for it
  assert.deepEqual(out.requests, [
    { slotId: 'w1-breakfast-2', query: 'thai breakfast', cuisine: 'thai', diet: null },
    { slotId: 'w1-lunch-2', query: 'peanut-free noodle salad', cuisine: 'thai', diet: null }
  ]);
  // "dinner" was matched to the part's one dinner slot
  assert.deepEqual(out.plates, [{ slotId: 'w1-dinner-2', foods: [{ name: 'zz chicken' }, { name: 'zz spinach' }] }]);

  assert.deepEqual(model.seen[0].tools, ['search_recipes', 'build_plate']);
  assert.match(model.seen[0].messages.at(-1).content, /Part Wed\+Thu, cuisine: thai/);

  assert.equal(out.messages.at(-1).tool_calls.length, 2);
  assert.equal(out.toolCalls.length, 2);
  assert.equal(out.trace[0].node, 'fill_block');
  assert.match(out.trace[0].decision, /w1-dinner-2 build_plate/);
  // fill_block plans the part; it doesn't change the plan
  assert.equal(out.plan, undefined);
});

test('fill_block: a reply with no tool calls still searches every slot', async () => {
  setDeps(fakeDeps({ model: fakeModel([says()]) }));
  const out = await fillBlockNode(blockState());
  assert.deepEqual(out.requests.map(r => r.slotId), ['w1-breakfast-2', 'w1-lunch-2', 'w1-dinner-2']);
  assert.deepEqual(out.plates, []);
  assert.match(out.trace[0].decision, /no call/);
});

test('fill_block: a part with nothing to fill makes no model call', async () => {
  // breakfast and lunch all week, dinner twice a week: Wed+Thu (part 2) starts no meal
  setDeps(fakeDeps({ model: fakeModel([]) }));
  const state = startState({ part: 1, intake: { repeat: { breakfast: 'week', lunch: 'week', dinner: 'halves' } } });
  const out = await fillBlockNode(state);
  assert.deepEqual([out.requests, out.plates], [[], []]);
  assert.equal(out.trace[0].decision, 'part 2: nothing to fill');
  assert.equal(out.messages, undefined);
});

test('fill_block: with dinner every day, the part lists both dinners with their days', async () => {
  const model = fakeModel([says()]);
  setDeps(fakeDeps({ model }));
  const state = startState({ part: 1, intake: { repeat: { breakfast: 'week', lunch: 'pairs', dinner: 'daily' } } });
  const out = await fillBlockNode(state);
  const prompt = model.seen[0].messages.at(-1).content;
  assert.match(prompt, /- w1-dinner-3 \(Wed dinner\): about \d+ kcal/);
  assert.match(prompt, /- w1-dinner-4 \(Thu dinner\)/);
  assert.doesNotMatch(prompt, /breakfast/);
  assert.deepEqual(out.requests.map(r => r.slotId), ['w1-lunch-2', 'w1-dinner-3', 'w1-dinner-4']);
});
