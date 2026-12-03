const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Annotation, StateGraph, MemorySaver, Command, interrupt, START, END } = require('@langchain/langgraph');
const { createApp } = require('../lib/app');
const { makeRuns, BusyError } = require('../lib/graph/runs');
const { setDeps } = require('../lib/graph/deps');
const { fakeDeps } = require('./helpers/graph-fixtures');
const { makeFakePlanner } = require('./helpers/fake-planner');

const month = require('./fixtures/plan-month.json');
const short = require('./fixtures/plan-short.json');
const LIVE = path.join(__dirname, 'fixtures', 'sse-live.txt');
const ID = '11111111-1111-4111-8111-111111111111';

// "event: x\ndata: {...}\n\n" blocks -> [{ event, data }] (heartbeat comments are dropped)
const parseEvents = text => text.split('\n\n').map(b => b.split('\n').filter(l => !l.startsWith(':')).join('\n')).filter(Boolean).map(block => {
  const [e, d] = block.split('\n');
  return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) };
});
const keysByType = events => {
  const out = {};
  for (const { event, data } of events) out[event] = [...new Set([...(out[event] || []), ...Object.keys(data)])].sort();
  return out;
};
async function fakeStream(options = {}) {
  const fake = makeFakePlanner({ saved: month });
  fake.set(options);
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: month.profile }, send);
  const reply = async resume => fake.run(ID, new Command({ resume }), send);
  await reply({ swap: true });
  await reply({ snack: true });
  await reply({ text: 'looks good' });
  return { fake, events, reply, send };
}

// the recording has two parts: the plan up to its first question, then (after a "# reply" line) one approving reply
const [liveStart, liveReply] = fs.existsSync(LIVE) ? fs.readFileSync(LIVE, 'utf8').trim().split(/^# reply\n/m) : [];

test('fake events carry the same keys as the live stream', { skip: !fs.existsSync(LIVE) && 'no test/fixtures/sse-live.txt (the model server was down when it was recorded)' }, async () => {
  const live = keysByType(parseEvents(liveStart.trim()).filter(e => e.event !== 'start'));
  const { events } = await fakeStream();
  const fake = keysByType(events);
  for (const type of Object.keys(live)) assert.deepEqual(fake[type], live[type], `keys of ${type}`);
});

test('the fake approving reply has the same events and keys as the live one (approved, then the second question)', { skip: !fs.existsSync(LIVE) && 'no test/fixtures/sse-live.txt' }, async () => {
  const live = parseEvents(liveReply.trim()).filter(e => e.event !== 'start');
  const fake = makeFakePlanner({ saved: month });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: month.profile }, send);
  const before = events.length;
  await fake.run(ID, new Command({ resume: { text: 'Looks good, approve this week.' } }), send);
  const reply = events.slice(before);
  assert.ok(live.some(e => e.event === 'approved') && live.at(-1).event === 'interrupt');
  assert.deepEqual(reply.map(e => e.event).filter(e => e !== 'step'), live.map(e => e.event).filter(e => e !== 'step'));
  assert.deepEqual(keysByType(reply), keysByType(live));
  // the second question is week 2, same kind
  assert.deepEqual([reply.at(-1).data.kind, reply.at(-1).data.week], [live.at(-1).data.kind, live.at(-1).data.week]);
});

// a planner over a stub graph with the same shape of state: the first step takes as long as `gate`, then a review
// question
function stubRuns(gate) {
  const S = Annotation.Root({
    profile: Annotation(), targets: Annotation(), plan: Annotation(), week: Annotation(), phase: Annotation(),
    approved: Annotation({ default: () => [], reducer: (a, b) => b }),
    trace: Annotation({ default: () => [], reducer: (a, b) => a.concat(b) })
  });
  const g = new StateGraph(S)
    .addNode('setup_month', async () => { await gate; return { profile: month.profile, targets: month.targets, plan: { weeks: month.plan.weeks }, week: 0, phase: 'review', trace: [{ node: 'setup_month', decision: 'ok' }] }; })
    .addNode('ask_review', async s => { interrupt({ kind: 'review', week: s.week, warnings: [] }); return {}; })
    .addEdge(START, 'setup_month').addEdge('setup_month', 'ask_review').addEdge('ask_review', END)
    .compile({ checkpointer: new MemorySaver() });
  return makeRuns(g);
}

test('fake status has the same keys as runs.status', async () => {
  setDeps(fakeDeps());
  try {
    let release;
    const runs = stubRuns(new Promise(r => { release = r; }));
    const fake = makeFakePlanner({ saved: month, script: { steps: [] } });
    const keys = async p => Object.keys(await p).sort();

    const realRun = runs.run(ID, { profile: month.profile }, () => {});
    const gate = new Promise(r => { fake.__release = r; });
    const fakeRun = fake.run(ID, { profile: month.profile }, async () => { await gate; });
    assert.deepEqual(await keys(fake.status(ID)), await keys(runs.status(ID)));
    assert.equal((await fake.status(ID)).running, true);
    fake.__release();
    release();
    await Promise.all([realRun, fakeRun]);

    const [real, fk] = [await runs.status(ID), await fake.status(ID)];
    assert.ok(real.waitingFor && fk.waitingFor);
    assert.deepEqual(Object.keys(fk).sort(), Object.keys(real).sort());
    assert.deepEqual(Object.keys(fk.waitingFor).sort(), Object.keys(real.waitingFor).sort());
  } finally {
    setDeps();
  }
});

async function withApp(planner, fn) {
  const app = createApp({ planner, loadPlanFile: () => null });
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  try {
    await fn(`http://localhost:${server.address().port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('routes accept the fake', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'review', week: 0 });
  await withApp(fake, async base => {
    const got = await fetch(`${base}/api/plans/${ID}`);
    assert.equal(got.status, 200);
    const plan = await got.json();
    assert.equal(plan.waitingFor.kind, 'review');
    assert.equal(plan.weeks.length, 4);

    const reply = await fetch(`${base}/api/plans/${ID}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: plan.waitingFor.id, text: 'looks good' }) });
    assert.equal(reply.status, 200);
    const events = parseEvents((await reply.text()).trim());
    assert.deepEqual(events.map(e => e.event).filter(e => ['start', 'approved', 'interrupt'].includes(e)), ['start', 'approved', 'interrupt']);
    assert.equal(events.at(-1).data.week, 1);

    assert.equal((await fetch(`${base}/api/plans/${ID}/prep/1`)).status, 200);
    assert.equal((await fetch(`${base}/api/plans/${ID}/shopping`)).status, 409);
  });
});

test('the fake runs a whole plan: every week asked and approved, then prep, shopping and done', async () => {
  const fake = makeFakePlanner({ saved: short });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: short.profile }, send);
  const nodes = () => events.filter(e => e.event === 'step').map(e => e.data.node);
  assert.deepEqual(['setup_month', 'draft_week', 'start_review', 'start_prep'].filter(n => !nodes().includes(n)), []);
  assert.equal(events.filter(e => e.event === 'week').length, 2);
  assert.equal(events.at(-1).event, 'interrupt');
  assert.equal((await fake.status(ID)).waitingFor.id, events.at(-1).data.id);
  assert.equal((await fake.status(ID)).phase, 'review');

  await fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  await fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  assert.deepEqual(events.slice(-3).map(e => e.event), ['step', 'step', 'done']);
  assert.deepEqual(events.slice(-3).map(e => e.data.node || null), ['collect_prep', 'shopping', null]);
  const now = await fake.status(ID);
  assert.equal(now.done, true);
  assert.deepEqual(now.approved, [0, 1]);
  assert.equal((await fake.shoppingList(ID, () => null)).counts.length, 2);
});

test('the fake says busy, fails and retries, and asks the sodium question', async () => {
  const fake = makeFakePlanner({ saved: month });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  fake.set({ sodium: true, fail: true });
  await assert.rejects(fake.run(ID, { profile: month.profile }, send), /did not answer/);
  let now = await fake.status(ID);
  assert.equal(now.failed, true);
  assert.equal(now.running, false);
  await fake.run(ID, null, send);
  assert.equal((await fake.status(ID)).failed, false);

  const first = fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  await assert.rejects(fake.run(ID, new Command({ resume: { text: 'ok' } }), send), BusyError);
  await first;
  now = await fake.status(ID);
  assert.deepEqual([now.waitingFor.kind, now.waitingFor.week, now.waitingFor.options], ['sodium', 1, ['ok', 'lower']]);
  await fake.run(ID, new Command({ resume: { answer: 'ok' } }), send);
  now = await fake.status(ID);
  assert.deepEqual([now.waitingFor.kind, now.waitingFor.week], ['review', 1]);
});

test('createApp reads saved plans through the loadPlanFile it is given: an old one is a 410 with its profile', async () => {
  const old = { profile: { about: { age: 40 } }, plan: { weeks: [{ blocks: [] }] } };
  const app = createApp({ planner: makeFakePlanner({ saved: month }), loadPlanFile: id => (id === ID ? old : null) });
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  try {
    const base = `http://localhost:${server.address().port}`;
    const gone = await fetch(`${base}/api/plans/${ID}`);
    assert.equal(gone.status, 410);
    assert.deepEqual((await gone.json()).profile, old.profile);
    assert.equal((await fetch(`${base}/api/plans/22222222-2222-4222-8222-222222222222`)).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

// ---- the fake is as strict as the real server (lib/graph/runs.js, routing.js) ----

// runs `fake` through a list of steps; each is a resume value (or a function of the fake's status)
async function drive(fake, resumes, { profile = month.profile } = {}) {
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile }, send);
  const marks = [events.length];
  for (const r of resumes) {
    await fake.run(ID, new Command({ resume: r }), send);
    marks.push(events.length);
  }
  return { events, marks };
}

test('week events come only while weeks are built, never from a review reply (runs.js:66)', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.set({ sodium: true });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: month.profile }, send);
  assert.equal(events.filter(e => e.event === 'week').length, 4);
  const built = events.length;

  // a swap: pick the first "Also good" of a recipe slot of week 1
  const slot = (await fake.status(ID)).weeks[0].slots.find(s => s.fill?.type === 'recipe' && s.fill.alsoGood?.length);
  const pick = { recipeId: slot.fill.alsoGood[0].recipeId };
  const checked = await fake.checkSwap(ID, slot.id, pick);
  assert.ok(!checked.error, checked.error);
  fake.keepSwap(ID, slot.id, pick, checked.fill);
  const reply = resume => fake.run(ID, new Command({ resume }), send);
  await reply({ swap: true });
  await reply({ snack: true });
  await reply({ change: [{ slot: slot.id, ask: 'something different' }] });
  await reply({ text: 'ok' });                    // week 1 approved: the sodium question for week 2
  assert.equal((await fake.status(ID)).waitingFor.kind, 'sodium');
  await reply({ answer: 'lower' });
  await reply({ text: 'ok' });
  assert.equal(events.slice(built).filter(e => e.event === 'week').length, 0);
  assert.equal(events.slice(built).filter(e => e.event === 'interrupt').length, 6);
});

test('a rebuild sends week events for the weeks it builds again', async () => {
  const fake = makeFakePlanner({ saved: month });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: month.profile }, send);
  const before = events.length;
  await fake.run(ID, new Command({ resume: { rebuild: { ...month.profile, weeks: 3 } } }), send);
  assert.deepEqual(events.slice(before).filter(e => e.event === 'week').map(e => e.data.week), [0, 1, 2]);
  assert.equal((await fake.status(ID)).weeks.length, 3);
});

test('step order: check_week before a question, ask_review only after a reply, start_prep after the last approval', async () => {
  const fake = makeFakePlanner({ saved: short });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: short.profile }, send);
  const nodes = () => events.map(e => (e.event === 'step' ? e.data.node : e.event));
  assert.ok(!nodes().includes('ask_review'));
  assert.deepEqual(nodes().slice(-2), ['check_week', 'interrupt']);
  await fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  assert.deepEqual(nodes().slice(-7), ['ask_review', 'read_review', 'approve', 'approved', 'start_prep', 'check_week', 'interrupt']);
  await fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  assert.deepEqual(nodes().slice(-6), ['approve', 'approved', 'start_prep', 'collect_prep', 'shopping', 'done']);
  assert.ok(events.some(e => e.event === 'step' && e.data.decision === null));
  assert.ok(events.filter(e => e.event === 'interrupt').every(e => typeof e.data.id === 'string'));
});

test('status while building: the week it is on, unbuilt weeks blank, no targets in the first step', async () => {
  const fake = makeFakePlanner({ saved: month });
  const seen = [];
  const send = async (event, data) => {
    if (event === 'step' && data.node === 'draft_week') seen.push(await fake.status(ID));
  };
  await fake.run(ID, { profile: month.profile }, send);
  assert.deepEqual(seen.map(s => s.week), [0, 1, 2, 3]);
  const mid = seen[1];
  assert.equal(mid.phase, 'build');
  assert.ok(mid.weeks[0].slots.some(s => s.fill) && mid.weeks[3].slots.filter(s => !s.fixed).every(s => s.fill === null && s.theme === null));
  assert.deepEqual([mid.weeks[3].anchors, mid.weeks[3].themes], [[], []]);
  assert.ok(mid.weeks[3].slots.filter(s => s.fixed).every(s => s.fill));
});

test('a preferences rebuild recomputes the targets', async () => {
  const fake = makeFakePlanner({ saved: month });
  const send = () => {};
  await fake.run(ID, { profile: month.profile }, send);
  const before = (await fake.status(ID)).targets;
  await fake.run(ID, new Command({ resume: { rebuild: { ...month.profile, about: { ...month.profile.about, goal: 'gain' } } } }), send);
  const after = (await fake.status(ID)).targets;
  assert.ok(after.kcal > before.kcal);
});

test('conflict is one-shot: one reply gets the real 409, status stays honest, the next goes through', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'review', week: 0 });
  await withApp(fake, async base => {
    const post = async () => {
      const now = await (await fetch(`${base}/api/plans/${ID}`)).json();
      return fetch(`${base}/api/plans/${ID}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: now.waitingFor.id, text: 'ok' }) });
    };
    fake.set({ conflict: true });
    assert.equal((await (await fetch(`${base}/api/plans/${ID}`)).json()).running, false);
    const busy = await post();
    assert.equal(busy.status, 409);
    assert.match((await busy.json()).error, /still working/);
    assert.equal((await post()).status, 200);
  });
});

test('a finished plan changed while busy throws the real BusyError (a 409), once', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'done' });
  const slot = (await fake.status(ID)).weeks[0].slots.find(s => s.fill?.type === 'recipe' && s.fill.alsoGood?.length);
  const pick = { recipeId: slot.fill.alsoGood[0].recipeId };
  fake.set({ conflict: true });
  await assert.rejects(fake.changeFinished(ID, slot.id, pick), BusyError);
  const out = await fake.changeFinished(ID, slot.id, pick);
  assert.equal(out.error, undefined);
  assert.match(out.message, /^Swapped in /);
});

test('retry after a failed sodium answer replays the sodium answer', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.set({ sodium: true });
  const send = () => {};
  await fake.run(ID, { profile: month.profile }, send);
  await fake.run(ID, new Command({ resume: { text: 'ok' } }), send);
  assert.equal((await fake.status(ID)).waitingFor.kind, 'sodium');
  fake.set({ fail: true });
  await assert.rejects(fake.run(ID, new Command({ resume: { answer: 'ok' } }), send), /did not answer/);
  assert.equal((await fake.status(ID)).failed, true);
  await fake.run(ID, null, send);
  const now = await fake.status(ID);
  assert.deepEqual([now.failed, now.waitingFor.kind, now.waitingFor.week], [false, 'review', 1]);
});

test('prep can wait (202), run, fail (503), and restart on a change to a finished plan', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'done' });
  await withApp(fake, async base => {
    const prep = week => fetch(`${base}/api/plans/${ID}/prep/${week}`);
    assert.equal((await prep(1)).status, 200);
    fake.set({ prepWaitMs: 60000 });
    const waiting = await prep(1);
    assert.deepEqual([waiting.status, await waiting.json()], [202, { status: 'waiting' }]);
    fake.set({ prepWaitMs: 0, prepMs: 60000 });
    assert.equal((await (await prep(1)).json()).status, 'running');
    fake.set({ prepMs: 0, prepFail: true });
    const failed = await prep(1);
    assert.equal(failed.status, 503);
    assert.match((await failed.json()).error, /prep planner failed for week 1/);
    fake.set({ prepFail: false });

    // a change on the finished plan plans that week again: the old sheet, marked old, until the new one is ready
    fake.set({ prepMs: 60000 });
    const slot = (await fake.status(ID)).weeks[0].slots.find(s => s.fill?.type === 'recipe' && s.fill.alsoGood?.length);
    const swap = await fetch(`${base}/api/plans/${ID}/swaps`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slotId: slot.id, recipeId: slot.fill.alsoGood[0].recipeId }) });
    assert.equal(swap.status, 200);
    const old = await (await prep(1)).json();
    assert.match(old.note, /planned again/);
    fake.set({ prepMs: 0 });
    assert.equal((await (await prep(1)).json()).note, undefined);
  });
});

test('fixtures are what setup_month makes (slot ids, order, budgets), with fixed meals filled and no personal stats', () => {
  const { makeMonth } = require('../lib/plan/month');
  for (const f of [month, short]) {
    const fresh = makeMonth(f.profile, f.targets);
    assert.deepEqual(f.plan.weeks.map(w => w.slots.map(s => [s.id, s.kind, s.days, s.budget, !!s.fixed])), fresh.weeks.map(w => w.slots.map(s => [s.id, s.kind, s.days, s.budget, !!s.fixed])));
    assert.ok(f.plan.weeks.every(w => w.slots.every(s => s.fill)));
    assert.equal(f.savedAt, undefined);
    assert.equal(f.profile.healthNotes, '');
    assert.deepEqual(f.profile.about, { sex: 'female', age: 40, activity: 'light', goal: 'lose', heightCm: 165.1, weightKg: 74.8 });
  }
  const fixed = month.plan.weeks[0].slots.filter(s => s.fixed);
  assert.deepEqual(fixed.map(s => s.fill.type).sort(), ['food', 'out']);
  assert.ok(fixed.every(s => s.budget.kcal === s.fill.macros.kcal && s.budget.protein === s.fill.macros.protein));
  const fixedIds = new Set(month.plan.weeks.flatMap(w => w.slots.filter(s => s.fixed).map(s => s.id)));
  assert.deepEqual((JSON.stringify(month.prep).match(/w\d-[a-z]+-\d+/g) || []).filter(id => fixedIds.has(id)), []);
});

test('a rebuild acts like rebuild_weeks: approved weeks kept with the note and their targets, the run\'s dislikes dropped', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'review', week: 1 });
  const old = (await fake.status(ID)).targets;
  const slot = month.plan.weeks[1].slots.find(s => s.fill?.type === 'recipe');
  fake.keepDislike(ID, { recipeId: slot.fill.recipeId, title: slot.fill.title });
  assert.equal((await fake.status(ID)).dislikes.recipes.length, 1);
  await fake.run(ID, new Command({ resume: { rebuild: { ...month.profile, overrides: { kcal: 1900 } } } }), () => {});
  const s = await fake.status(ID);
  assert.equal(s.weeks[0].note, 'approved with your earlier settings');
  assert.deepEqual(s.weeks[0].targets, old);
  assert.equal(s.weeks[1].note, undefined);
  assert.equal(s.targets.kcal, 1900);
  assert.deepEqual(s.dislikes.recipes, []);
});
