const test = require('node:test');
const assert = require('node:assert/strict');
const { setDeps } = require('../../lib/graph/deps');
const { runPrep } = require('../../lib/prep/graph');
const { fakeModel, call, says, text } = require('../helpers/fake-model');
const { fakeDeps } = require('../helpers/graph-fixtures');

const comp = (id, extra) => ({ id, kind: 'recipe', recipeId: `r-${id}`, item: `Dish ${id}`, dish: `${id} dish`, method: 'oven', rawGrams: 800, servings: 3, eatDays: [1, 2], handsOn: 30, keepDays: 4, freezes: true, freezerDays: 60, fresh: false, ...extra });
const MON = comp('mon');
// on the stove, so it's never offered as an oven batchmate for Monday's dish
const SAT = comp('sat', { eatDays: [5, 6], method: 'stovetop' });
const TACOS = comp('tacos', { fresh: true, keepDays: 0 });
const input = (components = [MON, SAT, TACOS]) => ({ week: 0, components, prepDays: [0, 3], sessionMinutes: 120 });
const propose = (ids, day, method = 'oven') => says(call('ProposeBatch', { component_ids: ids, day, method, reason: 'they share the oven' }));
const done = says(call('NoMoreBatches', { reason: 'all planned' }));
const nodes = out => out.trace.map(r => r.node);

function run(script, components) {
  const model = fakeModel(script);
  setDeps(fakeDeps({ model }));
  return runPrep(input(components)).then(out => ({ ...out, model }));
}

test('prep: a batch per prep day, then done; "best fresh" dishes go straight to cook fresh', async () => {
  const out = await run([propose(['mon'], 0), propose(['sat'], 3, 'stovetop'), done]);
  assert.deepEqual(nodes(out), ['load_plan', 'propose_batch', 'check_batch', 'propose_batch', 'check_batch', 'propose_batch', 'build_sheet']);
  assert.equal(out.error, null);
  assert.deepEqual(out.sheet.sessions.map(s => [s.label, s.minutes, s.groups[0].items.map(i => i.item)]), [
    ['Sunday before week 1', 30, ['Dish mon']],
    ['Week 1 Wednesday', 30, ['Dish sat']]
  ]);
  assert.deepEqual(out.sheet.cookFresh.map(c => [c.id, c.reason]), [['tacos', 'Best made fresh: it doesn\'t keep.']]);
  const prompt = out.model.seen[0].messages.at(-1).content;
  assert.match(prompt, /day 0 \(the Sunday before\) and day 3 \(Wednesday\), up to 120 minutes/);
  assert.match(prompt, /- mon: Dish mon .*keeps 4 days, freezes 60 days/);
  assert.doesNotMatch(prompt, /- tacos/);
});

test('prep: a batch that fails its check is revised (the prep planner\'s fix tools), then accepted', async () => {
  // both on Sunday: Saturday's dish would be 6 days old, so it's frozen
  const satOven = comp('sat', { eatDays: [5, 6] });
  const out = await run([
    propose(['mon', 'sat'], 0),
    says(call('FreezeSome', { freeze_ids: ['sat'], reason: 'it keeps frozen' })),
    done
  ], [MON, satOven]);
  assert.deepEqual(nodes(out), ['load_plan', 'propose_batch', 'check_batch', 'revise_batch', 'check_batch', 'propose_batch', 'build_sheet']);
  assert.equal(out.trace[2].problems[0].code, 'TOO_OLD');
  const sat = out.sheet.sessions[0].groups[0].items.find(i => i.item === 'Dish sat');
  assert.deepEqual([sat.freeze, sat.thaw], [true, 'Thursday night']);
});

test('prep: "finished" with dishes left gets a nudge; so does a tool that isn\'t offered', async () => {
  const out = await run([done, says(call('get_day_facts', { day: 0 })), propose(['mon'], 0), propose(['sat'], 3, 'stovetop'), done], [MON, SAT]);
  assert.deepEqual(nodes(out).slice(0, 6), ['load_plan', 'propose_batch', 'run_lookup', 'propose_batch', 'run_lookup', 'propose_batch']);
  assert.match(out.trace[2].reason, /Not finished: 2 still unplanned \(mon, sat\)/);
  assert.match(out.trace[4].reason, /get_day_facts isn't available here/);
  assert.equal(out.sheet.sessions.length, 2);
  assert.deepEqual(out.sheet.cookFresh, []);
});

test('prep: a revise that isn\'t a fix still uses a try; after 3, that dish is cooked fresh and planning goes on', async () => {
  const out = await run([
    propose(['mon'], 3),                                 // Wednesday is after Monday: COOK_AFTER_EAT
    says(call('ProposeBatch', { component_ids: ['mon'], day: 3, method: 'oven' })),
    text('not sure'),
    says(call('KeepAsIs', { reason: 'fine' })),
    propose(['sat'], 3, 'stovetop'),
    done
  ], [MON, SAT]);
  assert.deepEqual(nodes(out).slice(0, 10), ['load_plan', 'propose_batch', 'check_batch', 'revise_batch', 'check_batch', 'revise_batch', 'check_batch', 'revise_batch', 'check_batch', 'give_up']);
  assert.deepEqual(out.sheet.cookFresh.map(c => c.id), ['mon']);
  assert.match(out.sheet.cookFresh[0].reason, /Still failing after 3 tries/);
  assert.equal(out.sheet.sessions[0].groups[0].items[0].item, 'Dish sat');
});

test('prep: a model that never proposes stops after 4 nudges; everything left is cooked fresh', async () => {
  const out = await run({ list_unplanned: [text('hmm')] }, [MON, SAT]);
  assert.equal(nodes(out).at(-2), 'failure');
  assert.match(out.error, /looking things up \(4 lookups\)|did not make a tool call/);
  assert.deepEqual(out.sheet.cookFresh.map(c => c.id), ['mon', 'sat']);
  assert.match(out.sheet.cookFresh[0].reason, /Not planned ahead/);
});

test('prep: plate foods of the same kind in one session are one job', async () => {
  const chicken = (id, days) => comp(id, { kind: 'food', item: 'Chicken breast, roasted', rawGrams: 200, eatDays: days, handsOn: 10 });
  const out = await run([says(call('ProposeBatch', { component_ids: ['c1', 'c2'], day: 0, method: 'oven', reason: 'one tray' })), done], [chicken('c1', [1, 2]), chicken('c2', [3, 4])]);
  const items = out.sheet.sessions[0].groups[0].items;
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].rawGrams, items[0].minutes, items[0].uses.length], [400, 20, 2]);
});

test('prep: no prep days chosen means everything is cooked fresh, with no model call', async () => {
  const model = fakeModel([]);
  setDeps(fakeDeps({ model }));
  const out = await runPrep({ ...input([MON, SAT]), prepDays: [] });
  assert.deepEqual(nodes(out), ['load_plan', 'build_sheet']);
  assert.equal(model.seen.length, 0);
  assert.deepEqual(out.sheet.cookFresh.map(c => c.id), ['mon', 'sat']);
  assert.match(out.sheet.cookFresh[0].reason, /No prep days/);
});

test('prep: a day given by name counts; a batch of already-planned dishes ends the run instead of a blank cook-fresh row', async () => {
  const out = await run([
    says(call('ProposeBatch', { component_ids: ['mon'], day: 'Sunday', method: 'oven', reason: 'x' })),
    says(call('ProposeBatch', { component_ids: ['sat'], day: 'Wednesday', method: 'stovetop', reason: 'x' })),
    // everything is planned; a stray proposal goes nowhere
    propose(['mon'], 0)
  ], [MON, SAT]);
  assert.deepEqual(out.sheet.sessions.map(s => s.day), [0, 3]);
  assert.deepEqual(out.sheet.cookFresh, []);
  assert.equal(nodes(out).at(-1), 'build_sheet');
  assert.equal(out.sheet.error, null);
});

test('prep: a stop signal reaches the model call, and the run ends with an abort', { timeout: 5000 }, async () => {
  const stop = new AbortController();
  let seen = null;
  // a model call that only ends when it's aborted, like a slow model answer
  const model = { bindTools: () => ({ invoke: (_, options) => new Promise((resolve, reject) => {
    seen = options?.signal;
    seen?.addEventListener('abort', () => reject(new Error('aborted')));
  }) }) };
  setDeps(fakeDeps({ model }));
  const running = runPrep(input(), stop.signal);
  while (!seen) await new Promise(resolve => setImmediate(resolve));
  stop.abort();
  await assert.rejects(running, /abort/i);
  assert.equal(seen.aborted, true);
});
