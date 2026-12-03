// Server side: edge heights and weights, retrying a failed first step, BusyError says busy, picksFrom skips left-out
// plates, the last failure's words live in runs.js status().
const test = require('node:test');
const assert = require('node:assert/strict');
const { StateGraph, MemorySaver, Annotation, START, END } = require('@langchain/langgraph');
const { createApp } = require('../lib/app');
const { normalizeProfile } = require('../lib/plan/profile');
const { makeRuns, BusyError } = require('../lib/graph/runs');
const { graph: realGraph } = require('../lib/graph');
const { setDeps } = require('../lib/graph/deps');
const { friendlyError } = require('../lib/errors');
const { fakeDeps } = require('./helpers/graph-fixtures');
const { makeFakePlanner } = require('./helpers/fake-planner');
const model = require('../public/intake-model');
const planView = require('../public/plan-view');
const month = require('./fixtures/plan-month.json');

async function withApp(deps, fn) {
  const server = createApp(deps).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
const send = (method, url, body) => fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
async function eventsOf(res) {
  const text = await res.text();
  return text.split('\n\n').map(b => b.split('\n').filter(l => !l.startsWith(':')).join('\n')).filter(Boolean)
    .map(block => { const [e, d] = block.split('\n'); return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) }; });
}


function about({ ft, inches, lb }) {
  const s = model.defaults();
  s.mode = 'work';
  s.about = { ...s.about, age: '40', weightLb: String(lb), heightFt: String(ft), heightIn: String(inches) };
  return s;
}

test('1: every edge the front end allows passes preview, normalize, and normalize again', async () => {
  const [minIn, maxIn] = model.RANGES.heightIn;
  const [minLb, maxLb] = model.RANGES.weightLb;
  const cases = [
    { ft: Math.floor(minIn / 12), inches: minIn % 12, lb: minLb },
    { ft: Math.floor(maxIn / 12), inches: maxIn % 12, lb: maxLb }
  ];
  await withApp({ searchFoods: async () => [] }, async base => {
    for (const c of cases) {
      const s = about(c);
      const res = await send('POST', `${base}/api/intake/preview`, model.toProfile(s));
      assert.equal(res.status, 200, `preview takes ${JSON.stringify(c)}`);
      const { profile } = await res.json();
      // setup_month normalizes the normalized profile again; a PUT of an edited profile carries the cm/kg numbers
      const again = normalizeProfile(profile);
      assert.deepEqual(normalizeProfile(again), again);
      normalizeProfile(model.toProfile(model.fromProfile(profile)));
    }
  });
});

test('1: a goal weight at the pound edges normalizes twice too', () => {
  for (const goalWeightLb of model.RANGES.weightLb) {
    const once = normalizeProfile({ about: { age: 40, heightIn: 65, weightLb: 165, goalWeightLb } });
    assert.deepEqual(normalizeProfile(once), once);
  }
});

test('1: unrounded conversions (47 in = 119.38 cm, 91 in = 231.14 cm, 77 lb = 34.93 kg) are taken', () => {
  for (const a of [{ heightCm: 119.38, weightKg: 34.93 }, { heightCm: 231.14, weightKg: 299.37, goalWeightKg: 34.93 }]) {
    const p = normalizeProfile({ about: { age: 40, ...a } });
    assert.deepEqual(normalizeProfile(p), p);
  }
});

test('1: PUT of an edited profile carrying heightCm 119.38 is taken (202), not a 400', async () => {
  const fake = makeFakePlanner({ saved: month });
  const ID = '55555555-5555-4555-8555-555555555555';
  fake.seed(ID, { stage: 'review', week: 1 });
  // building, so the edit is kept for later (202)
  fake.set({ conflict: false });
  await withApp({ searchFoods: async () => [], planner: { ...fake, isRunning: () => true, status: async id => ({ ...(await fake.status(id)), waitingFor: null, running: true }) } }, async base => {
    const profile = { ...month.profile, about: { ...month.profile.about, heightIn: undefined, heightCm: 119.38 } };
    const res = await send('PUT', `${base}/api/plans/${ID}/profile`, { profile });
    assert.equal(res.status, 202, JSON.stringify(await res.clone().json()));
  });
});


// a two-node graph shaped like the real one at its start: setup_month writes the plan from the profile
// (it throws while failSetup is above zero), then a review that waits for a reply
function tinyGraph(counter) {
  const State = Annotation.Root({
    profile: Annotation(), plan: Annotation(), approved: Annotation(), week: Annotation(), phase: Annotation(), targets: Annotation()
  });
  const { interrupt } = require('@langchain/langgraph');
  return new StateGraph(State)
    .addNode('setup_month', async () => {
      counter.setup++;
      // (a test can hold the step here, so a second call finds the plan running)
      if (counter.gate) await counter.gate;
      if (counter.failSetup > 0) { counter.failSetup--; throw new Error('connect ECONNREFUSED 127.0.0.1:4000'); }
      return { plan: { weeks: [] }, approved: [], week: 0, phase: 'review', targets: { kcal: 2000 } };
    })
    .addNode('ask', async () => { interrupt({ kind: 'review', week: 0 }); return {}; })
    .addEdge(START, 'setup_month')
    .addEdge('setup_month', 'ask')
    .addEdge('ask', END)
    .compile({ checkpointer: new MemorySaver() });
}

test('3: a first step that fails is a failed plan (status says failed with its words), and run(null) re-runs setup_month', async () => {
  setDeps(fakeDeps());
  const counter = { setup: 0, failSetup: 1 };
  const runs = makeRuns(tinyGraph(counter));
  const id = 'first-step-fails';
  await assert.rejects(runs.run(id, { profile: { about: null } }, () => {}));
  const failed = await runs.status(id);
  assert.equal(failed.failed, true);
  assert.equal(failed.running, false);
  assert.equal(failed.done, false);
  assert.deepEqual(failed.weeks, []);
  assert.equal(failed.error, friendlyError(new Error('connect ECONNREFUSED')));
  assert.ok(!failed.error.includes('ECONNREFUSED'), 'the user-safe words, never the raw message');
  const events = [];
  await runs.run(id, null, (e, d) => events.push(e));
  assert.equal(counter.setup, 2, 'setup_month ran again');
  const now = await runs.status(id);
  assert.equal(now.failed, false);
  assert.ok(!('error' in now), 'the words go once the plan runs again');
  assert.equal(now.waitingFor.kind, 'review');
  assert.ok(events.includes('interrupt'));
});

test('3: an unknown plan is still null', async () => {
  setDeps(fakeDeps());
  const runs = makeRuns(tinyGraph({ setup: 0, failSetup: 0 }));
  assert.equal(await runs.status('never-started'), null);
});

test('3: through the API: POST /plans fails in the first step, GET says failed with the words, POST /retry runs it again', async () => {
  setDeps(fakeDeps());
  const counter = { setup: 0, failSetup: 1 };
  const planner = makeRuns(tinyGraph(counter));
  const realError = console.error;
  console.error = () => {};
  try {
    await withApp({ searchFoods: async () => [], planner }, async base => {
      const events = await eventsOf(await send('POST', `${base}/api/plans`, month.profile));
      const id = events[0].data.threadId;
      const streamed = events.find(e => e.event === 'error').data;
      assert.ok(!streamed.busy);
      const got = await (await fetch(`${base}/api/plans/${id}`)).json();
      assert.equal(got.failed, true);
      assert.equal(got.error, streamed.error);
      const retried = await eventsOf(await send('POST', `${base}/api/plans/${id}/retry`));
      assert.ok(retried.some(e => e.event === 'interrupt'), JSON.stringify(retried));
      assert.equal(counter.setup, 2);
      const after = await (await fetch(`${base}/api/plans/${id}`)).json();
      assert.equal(after.failed, false);
      assert.ok(!('error' in after));
    });
  } finally { console.error = realError; }
});

test('3: the real graph: a first-step failure leaves a checkpoint with the profile and setup_month next', async () => {
  setDeps(fakeDeps());
  const runs = makeRuns(realGraph);
  const id = `real-first-${Math.random().toString(36).slice(2)}`;
  // a profile setup_month can't read (its normalizeProfile throws): the node fails before any plan exists
  await assert.rejects(runs.run(id, { profile: { weeks: 99 } }, () => {}));
  const state = await realGraph.getState({ configurable: { thread_id: id } });
  assert.deepEqual(state.next, ['setup_month'], 'a retry (stream(null)) resumes at setup_month');
  assert.ok(state.values.profile && !state.values.plan);
  const s = await runs.status(id);
  assert.equal(s.failed, true);
  assert.equal(s.error, 'Something went wrong. Check the server log.');
});

test('9: a BusyError keeps no words (the run that has the plan cleared them when it started)', async () => {
  setDeps(fakeDeps());
  const counter = { setup: 0, failSetup: 1 };
  const runs = makeRuns(tinyGraph(counter));
  const id = 'busy-keeps-nothing';
  await assert.rejects(runs.run(id, { profile: {} }, () => {}));
  const words = (await runs.status(id)).error;
  assert.ok(words);
  let release;
  counter.failSetup = 0;
  counter.gate = new Promise(r => { release = r; });
  const slow = runs.run(id, null, () => {});
  await new Promise(r => setImmediate(r));
  await assert.rejects(runs.run(id, null, () => {}), BusyError);
  // still going: the run that has the plan cleared the words when it started, and the BusyError put none back
  const during = await runs.status(id);
  assert.equal(during.running, true);
  assert.equal(during.failed, false);
  assert.ok(!('error' in during));
  release();
  await slow;
  // the slow run worked: no words
  assert.ok(!('error' in (await runs.status(id))));
});

test('fix 2: the fake clears fail: \'setup\' only on a new plan (a reply or retry before it doesn\'t use it up)', async () => {
  const fake = makeFakePlanner({ saved: month });
  const ID = '77777777-7777-4777-8777-777777777777';
  fake.seed(ID, { stage: 'review', week: 0 });
  fake.set({ fail: 'setup' });
  const q = (await fake.status(ID)).waitingFor;
  await fake.run(ID, { resume: { text: 'looks good' } }, () => {});
  assert.equal(fake.flags.fail, 'setup', 'still armed after a reply');
  assert.equal((await fake.status(ID)).failed, false);
  assert.ok(q);
  await assert.rejects(fake.run('88888888-8888-4888-8888-888888888888', { profile: month.profile }, () => {}));
  assert.equal(fake.flags.fail, false, 'used up by the new plan');
});

test('fix 1: a failed first step says Try again starts the plan again; a later failure keeps the old line', () => {
  const first = { failed: 'Something went wrong.', weeks: [], trace: [] };
  assert.equal(planView.retryLine(first), 'Try again starts the plan again with the same settings.');
  assert.equal(planView.retryLine({ failed: 'x', weeks: [], trace: [{ node: 'setup_month' }] }), 'Try again picks up from the last step it finished.');
  assert.equal(planView.retryLine({ failed: 'x', weeks: [null, null], trace: [] }), 'Try again picks up from the last step it finished.');
});

test('fix 4: a swap whose stream ended in an error: the error by the meal, no success note', () => {
  const before = month.plan.weeks[0].slots.find(s => s.kind === 'lunch').fill;
  assert.deepEqual(planView.afterSwapStream({ failed: 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?' }, before, before),
    { error: 'Can\'t reach the model server. Is it running, and is LLM_BASE_URL right?' });
  assert.deepEqual(planView.afterSwapStream({ failed: null }, before, before), { note: 'The week came back without the swap.' });
});


test('4: a BusyError\'s error event carries busy: true; a real failure doesn\'t', async () => {
  const fake = makeFakePlanner({ saved: month });
  const ID = '66666666-6666-4666-8666-666666666666';
  fake.seed(ID, { stage: 'review', week: 0 });
  let busy = true;
  const planner = { ...fake, run: async (...args) => { if (busy) { busy = false; throw new BusyError('This plan is still working.'); } return fake.run(...args); } };
  await withApp({ searchFoods: async () => [], planner }, async base => {
    const q = (await (await fetch(`${base}/api/plans/${ID}`)).json()).waitingFor;
    const events = await eventsOf(await send('POST', `${base}/api/plans/${ID}/reply`, { id: q.id, text: 'looks good' }));
    const err = events.find(e => e.event === 'error').data;
    assert.equal(err.busy, true);
    assert.equal(err.error, 'This plan is still working.');
  });
});


test('3: the fake\'s fail: \'setup\' stops before the plan exists; GET says failed with the words; /retry builds it', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.set({ fail: 'setup' });
  await withApp({ searchFoods: async () => [], planner: fake }, async base => {
    const events = await eventsOf(await send('POST', `${base}/api/plans`, month.profile));
    const id = events[0].data.threadId;
    assert.ok(!events.some(e => e.event === 'step' && e.data.node === 'setup_month'), 'setup_month never finished');
    const streamed = events.find(e => e.event === 'error').data.error;
    const got = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.equal(got.failed, true);
    assert.equal(got.running, false);
    assert.deepEqual(got.weeks, []);
    assert.equal(got.error, streamed);
    const retried = await eventsOf(await send('POST', `${base}/api/plans/${id}/retry`));
    assert.ok(retried.some(e => e.event === 'step' && e.data.node === 'setup_month'));
    assert.ok(retried.some(e => e.event === 'interrupt'));
    const after = await (await fetch(`${base}/api/plans/${id}`)).json();
    assert.equal(after.failed, false);
    assert.ok(!('error' in after));
  });
});


test('6: picksFrom skips a plate the planner left out (you didn\'t like it)', () => {
  const decision = "w1-lunch-2: Rice, white + Chicken, breast left out (you didn't like it) | w1-snack-1: 150 g Yogurt, greek + 30 g Almonds (fits)";
  const picks = planView.picksFrom('build_plate', decision);
  assert.deepEqual(picks.map(p => p.slotId), ['w1-snack-1']);
  assert.deepEqual(picks[0].fill.items.map(i => i.name), ['Yogurt, greek', 'Almonds']);
});


test('2: a swap or settings save answered 404 rechecks (the server may have restarted)', () => {
  assert.equal(planView.swapOutcome({ ok: false, status: 404, data: { error: 'No plan with that id.' } }).recheck, true);
  assert.equal(planView.editOutcome({ ok: false, status: 404, data: { error: 'No plan with that id.' } }).recheck, true);
  assert.equal(planView.swapOutcome({ ok: false, status: 400, data: { error: 'x' } }).recheck, false);
  assert.deepEqual(planView.editRecheck({ kind: 'error', error: 'No plan with that id.', recheck: true }, { id: 'p', saved: true }), { error: null, leave: true });
});
