const test = require('node:test');
const assert = require('node:assert/strict');
const partThemes = week => [0, 1, 2, 3].map(p => week.slots.find(s => s.part === p).theme);
const { setDeps } = require('../../lib/graph/deps');
const { draftWeekNode } = require('../../lib/graph/nodes/draft-week');
const { fakeModel, call, says, text } = require('../helpers/fake-model');
const { fakeDeps, startState } = require('../helpers/graph-fixtures');

const THEMES = ['thai', 'greek', 'mexican', 'italian'];
const weekPlan = says(call('set_week_plan', { themes: THEMES, anchors: ['zz spinach', 'zz chicken', 'unknown thing'] }));

test('draft_week: the thinking model sets the week\'s themes and anchors', async () => {
  const thinkingModel = fakeModel([weekPlan]);
  // the plain model has no replies, so using it instead would throw
  setDeps(fakeDeps({ thinkingModel, model: fakeModel([]) }));
  const state = startState({ week: 1 });
  const out = await draftWeekNode(state);

  const w = out.plan.weeks[1];
  assert.deepEqual(partThemes(w), THEMES);
  assert.deepEqual(w.anchors, [{ name: 'zz spinach', fdcId: 168462 }, { name: 'zz chicken', fdcId: 171477 }, { name: 'unknown thing', fdcId: null }]);
  assert.equal(out.plan.weeks[0].slots.find(s => s.part === 0).theme, null);
  assert.equal(state.plan.weeks[1].slots.find(s => s.part === 0).theme, null);

  assert.equal(thinkingModel.seen.length, 1);
  assert.deepEqual(thinkingModel.seen[0].tools, ['set_week_plan']);
  assert.match(thinkingModel.seen[0].messages.at(-1).content, /Planning week 2/);

  // history: the model's reply, its tool call, one trace row
  assert.equal(out.messages.at(-1).tool_calls[0].name, 'set_week_plan');
  assert.deepEqual(out.toolCalls.map(c => c.name), ['set_week_plan']);
  assert.equal(out.trace.length, 1);
  assert.equal(out.trace[0].node, 'draft_week');
  assert.match(out.trace[0].decision, /thai/);
  // no reasoning came back, so none is kept
  assert.equal('why' in out.trace[0], false);
});

test('draft_week: the thinking model\'s reasoning goes in the trace row as why', async () => {
  const thought = says(call('set_week_plan', { themes: THEMES, anchors: [] }));
  thought.additional_kwargs = { reasoning_content: 'Thai and Greek last week, so Mexican and Italian lead this week.' };
  setDeps(fakeDeps({ thinkingModel: fakeModel([thought]) }));
  const out = await draftWeekNode(startState({ week: 1 }));
  assert.equal(out.trace[0].why, 'Thai and Greek last week, so Mexican and Italian lead this week.');
});

test('draft_week: no set_week_plan call falls back to the person\'s cuisines, in turn across weeks', async () => {
  setDeps(fakeDeps({ thinkingModel: fakeModel([text('I think Thai would be nice.')]) }));
  const out = await draftWeekNode(startState({ week: 1, intake: { cuisines: ['thai', 'greek', 'mexican'] } }));
  // week 1 used thai, greek, mexican, thai; week 2 carries on from there
  assert.deepEqual(partThemes(out.plan.weeks[1]), ['greek', 'mexican', 'thai', 'greek']);
  assert.deepEqual(out.plan.weeks[1].anchors, []);
  assert.match(out.trace[0].decision, /no set_week_plan call/);
  assert.deepEqual(out.toolCalls, []);
});

test('draft_week: no call and no cuisines at intake leaves the themes empty', async () => {
  setDeps(fakeDeps({ thinkingModel: fakeModel([text('Hmm.')]) }));
  const out = await draftWeekNode(startState());
  assert.equal(out.plan.weeks[0].slots.find(s => s.part === 0).theme, null);
  assert.deepEqual(out.plan.weeks[0].anchors, []);
});

test('draft_week: set_week_plan args in the wrong shape are not used', async () => {
  const bad = [
    { themes: '["thai","greek","mexican","italian"]', anchors: ['zz spinach', 'zz chicken', 'zz peanuts'] },
    { themes: THEMES, anchors: 'zz spinach, zz chicken' },
    { themes: THEMES, anchors: [{ name: 'zz spinach' }, { name: 'zz chicken' }, { name: 'zz peanuts' }] },
    null
  ];
  for (const args of bad) {
    setDeps(fakeDeps({ thinkingModel: fakeModel([says(call('set_week_plan', args))]) }));
    const out = await draftWeekNode(startState({ intake: { cuisines: ['indian'] } }));
    assert.deepEqual(partThemes(out.plan.weeks[0]), ['indian', 'indian', 'indian', 'indian'], JSON.stringify(args));
    assert.deepEqual(out.plan.weeks[0].anchors, []);
    assert.match(out.trace[0].decision, /wrong shape/);
  }
});
