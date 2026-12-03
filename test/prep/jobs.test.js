const test = require('node:test');
const assert = require('node:assert/strict');
const { Annotation, StateGraph, MemorySaver, START, END } = require('@langchain/langgraph');
const { makePrepJobs } = require('../../lib/prep/jobs');

const ok = input => ({ sheet: { week: input.week }, trace: [], error: null });
const tick = () => new Promise(resolve => setImmediate(resolve));

test('jobs: one per plan and week; starting it again starts nothing', async () => {
  const runs = [];
  const jobs = makePrepJobs(async input => { runs.push(input.week); return ok(input); });
  jobs.start('p1', 0, { week: 0 });
  jobs.start('p1', 0, { week: 0 });
  jobs.start('p2', 0, { week: 0 });
  const r = await jobs.ensure('p1', 0, () => { throw new Error('not called: already started'); });
  assert.equal(r.ok, true);
  await jobs.ensure('p2', 0, () => ({}));
  assert.deepEqual(runs, [0, 0]);
  assert.deepEqual(jobs.status('p1'), { 0: 'ready' });
  assert.equal(jobs.has('p1', 1), false);
});

test('jobs: a failed run never rejects; ensure runs it once more, then reports the failure', async () => {
  let calls = 0;
  const jobs = makePrepJobs(async () => { calls++; throw new Error('model down'); });
  jobs.start('p', 0, { week: 0 });
  // nothing awaits it; if the job rejected, Node would report an unhandled rejection here
  await tick(); await tick();
  assert.deepEqual(jobs.status('p'), { 0: 'failed' });
  const r = await jobs.ensure('p', 0, () => ({ week: 0 }));
  assert.deepEqual(r, { ok: false, error: 'model down' });
  assert.equal(calls, 2);

  let n = 0;
  const flaky = makePrepJobs(async input => { if (++n === 1) throw new Error('blip'); return ok(input); });
  assert.equal((await flaky.ensure('p', 2, () => ({ week: 2 }))).ok, true);
});

test('jobs: ensure starts a week that was never started; runs go one at a time', async () => {
  let running = 0;
  let most = 0;
  const jobs = makePrepJobs(async input => { running++; most = Math.max(most, running); await tick(); running--; return ok(input); });
  for (const w of [0, 1, 2]) jobs.start('p', w, { week: w });
  const results = await Promise.all([0, 1, 2, 3].map(w => jobs.ensure('p', w, async () => ({ week: w }))));
  assert.deepEqual(results.map(r => r.sheet.week), [0, 1, 2, 3]);
  assert.equal(most, 1);
});

test('jobs: a week whose meals changed starts again; ensure waits for the newest run, and a stale result is never handed out', async () => {
  const gates = [];
  const runs = [];
  const jobs = makePrepJobs(async input => { runs.push(input.v); await new Promise(resolve => gates.push(resolve)); return { sheet: { v: input.v }, trace: [], error: null }; });
  // week 1 starts from its first meals and is running
  assert.equal(jobs.start('p', 0, { week: 0, v: 'old' }).started, true);
  assert.equal(jobs.start('p', 0, { week: 0, v: 'old' }).started, false);
  await tick();
  assert.deepEqual(jobs.status('p'), { 0: 'running' });
  // the review changed it: a new run is queued, and collect_prep's ensure waits for that one
  assert.equal(jobs.start('p', 0, { week: 0, v: 'new' }).started, true);
  const collected = jobs.ensure('p', 0, () => { throw new Error('not called: already started'); });
  gates.shift()();
  await tick(); await tick();
  assert.equal(jobs.result('p', 0), null);
  assert.deepEqual(jobs.status('p'), { 0: 'running' });
  gates.shift()();
  assert.deepEqual((await collected).sheet, { v: 'new' });
  assert.deepEqual(runs, ['old', 'new']);
});

test('jobs: a stale run still waiting in the queue is dropped, and its waiters move to the new one', async () => {
  const gates = [];
  const runs = [];
  const jobs = makePrepJobs(async input => { runs.push(`${input.week}${input.v}`); await new Promise(resolve => gates.push(resolve)); return { sheet: { v: input.v }, trace: [], error: null }; });
  jobs.start('p', 0, { week: 0, v: 'a' });
  jobs.start('p', 1, { week: 1, v: 'a' });
  const waiting = jobs.ensure('p', 1, () => ({}));
  await tick();
  // week 2 changes before its first run began
  jobs.start('p', 1, { week: 1, v: 'b' });
  for (let i = 0; i < 2; i++) { while (!gates.length) await tick(); gates.shift()(); }
  assert.deepEqual((await waiting).sheet, { v: 'b' });
  assert.deepEqual(runs, ['0a', '1b']);
});

test('jobs: a new run after a change gets its own two tries', async () => {
  let calls = 0;
  const jobs = makePrepJobs(async input => { calls++; if (input.v === 'a' || calls === 3) throw new Error('blip'); return { sheet: { v: input.v }, trace: [], error: null }; });
  // the first meals fail twice
  assert.equal((await jobs.ensure('p', 0, () => ({ week: 0, v: 'a' }))).ok, false);
  jobs.start('p', 0, { week: 0, v: 'b' });
  assert.deepEqual((await jobs.ensure('p', 0, () => ({}))).sheet, { v: 'b' });
  assert.equal(calls, 4);
});

test('jobs: a replaced run is told to stop; an approved week\'s new run goes ahead of the waiting ones', async () => {
  const signals = [];
  const order = [];
  const gates = [];
  const jobs = makePrepJobs(async (input, signal) => {
    signals.push(signal);
    order.push(`${input.week}${input.v}`);
    await new Promise(resolve => gates.push(resolve));
    return { sheet: { v: input.v }, trace: [], error: null };
  });
  for (const w of [0, 1, 2]) jobs.start('p', w, { week: w, v: 'a' });
  await tick();
  // week 1 (index 0) is running when it changes: that run is stopped, and the new one jumps the queue
  jobs.start('p', 0, { week: 0, v: 'b' }, { first: true });
  assert.equal(signals[0].aborted, true);
  // week 3 approved unchanged: it moves up too, after week 1's new run
  assert.equal(jobs.start('p', 2, { week: 2, v: 'a' }, { first: true }).started, false);
  const all = Promise.all([0, 1, 2].map(w => jobs.ensure('p', w, () => ({}))));
  for (let i = 0; i < 4; i++) { while (!gates.length) await tick(); gates.shift()(); }
  assert.deepEqual((await all).map(r => r.sheet.v), ['b', 'a', 'a']);
  assert.deepEqual(order, ['0a', '0b', '2a', '1a']);
  assert.deepEqual(jobs.status('p'), { 0: 'ready', 1: 'ready', 2: 'ready' });
});

// The prep graph is a whole graph run from inside a planner node. Started directly there, it would
// inherit the node's run (its checkpointer and stream). Through the job store it doesn't.
const child = new StateGraph(Annotation.Root({ week: Annotation(), done: Annotation() }))
  .addNode('prep_step', async s => ({ done: `week ${s.week} prepped` }))
  .addEdge(START, 'prep_step').addEdge('prep_step', END)
  .compile({ checkpointer: false });
const jobs = makePrepJobs(async input => ({ sheet: await child.invoke(input), trace: [], error: null }));

test('jobs: a prep run started inside a planner node leaves the planner\'s thread and stream alone', async () => {
  const parent = new StateGraph(Annotation.Root({ n: Annotation() }))
    .addNode('start_prep', async () => { jobs.start('t1', 0, { week: 0 }); return { n: 1 }; })
    .addNode('collect_prep', async () => { const r = await jobs.ensure('t1', 0, () => ({ week: 0 })); return { n: r.sheet.done }; })
    .addEdge(START, 'start_prep').addEdge('start_prep', 'collect_prep').addEdge('collect_prep', END)
    .compile({ checkpointer: new MemorySaver() });
  const config = { configurable: { thread_id: 't1' } };
  const seen = [];
  for await (const chunk of await parent.stream({ n: 0 }, { ...config, streamMode: 'updates', subgraphs: true })) seen.push(chunk);

  assert.deepEqual(seen.map(([ns, update]) => [ns.length, Object.keys(update)[0]]), [[0, 'start_prep'], [0, 'collect_prep']]);
  assert.equal((await parent.getState(config)).values.n, 'week 0 prepped');
  const steps = [];
  for await (const snap of parent.getStateHistory(config)) steps.push(...Object.keys(snap.metadata?.writes || {}));
  assert.ok(!steps.includes('prep_step'), steps.join(', '));
});

test('jobs: drop dequeues a waiting job, aborts a running one, and forgets a finished result', async () => {
  let release;
  const signals = {};
  const jobs = makePrepJobs((input, signal) => { signals[input.week] = signal; return input.week === 0 ? new Promise(r => { release = () => r(ok(input)); }) : ok(input); });
  jobs.start('p', 0, { week: 0 });
  jobs.start('p', 1, { week: 1 });
  await tick();
  assert.deepEqual(jobs.status('p'), { 0: 'running', 1: 'waiting' });
  assert.equal(jobs.drop('p', 1), true);
  assert.equal(jobs.drop('p', 0), true);
  assert.equal(signals[0].aborted, true);
  assert.deepEqual(jobs.status('p'), {});
  release();
  await tick(); await tick();
  // week 2 never ran: dropped while it waited
  assert.equal(signals[1], undefined);
  assert.equal(jobs.result('p', 0), null);
  // a finished one is forgotten; ensure then starts it fresh
  jobs.start('p', 3, { week: 3 });
  await jobs.ensure('p', 3, () => ({ week: 3 }));
  assert.equal(jobs.drop('p', 3), true);
  assert.equal(jobs.result('p', 3), null);
  assert.equal(jobs.drop('p', 3), false);
  assert.equal((await jobs.ensure('p', 3, () => ({ week: 3 }))).ok, true);
});
