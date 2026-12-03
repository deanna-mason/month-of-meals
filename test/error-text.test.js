// A failed plan keeps its failure's own words, so a reload shows them (GET status `error`, only when failed)
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../lib/app');
const { BusyError } = require('../lib/graph/runs');
const { friendlyError } = require('../lib/errors');
const { makeFakePlanner } = require('./helpers/fake-planner');
const month = require('./fixtures/plan-month.json');

const ID = '33333333-3333-4333-8333-333333333333';
const SAVED_ID = '44444444-4444-4444-8444-444444444444';
const FAKE_FAILURE = friendlyError(new Error('The planner stopped: the language model did not answer (made-up failure).'));

async function withApp(deps, fn) {
  const server = createApp(deps).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
const postJson = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
// an SSE response read to its end -> [{ event, data }]
async function eventsOf(res) {
  const text = await res.text();
  return text.split('\n\n').map(b => b.split('\n').filter(l => !l.startsWith(':')).join('\n')).filter(Boolean)
    .map(block => { const [e, d] = block.split('\n'); return { event: e.replace('event: ', ''), data: JSON.parse(d.replace('data: ', '')) }; });
}
const getStatus = async (base, id) => (await fetch(`${base}/api/plans/${id}`)).json();

test('a run that fails: GET keeps failed:true and the failure\'s words; a retry that works clears them', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.set({ fail: true });
  await withApp({ searchFoods: async () => [], planner: fake }, async base => {
    const events = await eventsOf(await postJson(`${base}/api/plans`, month.profile));
    const threadId = events[0].data.threadId;
    const streamed = events.find(e => e.event === 'error').data.error;
    assert.equal(streamed, FAKE_FAILURE);
    const failed = await getStatus(base, threadId);
    assert.equal(failed.failed, true);
    assert.equal(failed.error, streamed);

    await eventsOf(await postJson(`${base}/api/plans/${threadId}/retry`));
    const after = await getStatus(base, threadId);
    assert.equal(after.failed, false);
    assert.ok(!('error' in after), 'no error key after a run that worked');
  });
});

test('a failed reply keeps its words too (the reply path goes through the same run)', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'review', week: 0 });
  await withApp({ searchFoods: async () => [], planner: fake }, async base => {
    const before = await getStatus(base, ID);
    fake.set({ fail: true });
    await eventsOf(await postJson(`${base}/api/plans/${ID}/reply`, { id: before.waitingFor.id, text: 'looks good' }));
    const now = await getStatus(base, ID);
    assert.equal(now.failed, true);
    assert.equal(now.error, FAKE_FAILURE);
  });
});

test('a busy plan (BusyError) keeps no error text', async () => {
  const fake = makeFakePlanner({ saved: month });
  fake.seed(ID, { stage: 'review', week: 0 });
  // the real planner throws BusyError from run() when another run has the plan; this one does it once on demand
  let busy = true;
  const planner = { ...fake, run: async (...args) => { if (busy) { busy = false; throw new BusyError('This plan is still working.'); } return fake.run(...args); } };
  await withApp({ searchFoods: async () => [], planner }, async base => {
    const before = await getStatus(base, ID);
    const events = await eventsOf(await postJson(`${base}/api/plans/${ID}/reply`, { id: before.waitingFor.id, text: 'looks good' }));
    assert.equal(events.find(e => e.event === 'error').data.error, 'This plan is still working.');
    const now = await getStatus(base, ID);
    assert.ok(!('error' in now));
  });
});

test('a plan that never failed has no error key', async () => {
  const fake = makeFakePlanner({ saved: month });
  await withApp({ searchFoods: async () => [], planner: fake }, async base => {
    const events = await eventsOf(await postJson(`${base}/api/plans`, month.profile));
    const now = await getStatus(base, events[0].data.threadId);
    assert.equal(now.failed, false);
    assert.ok(!('error' in now));
  });
});

test('a saved plan (after a restart) is answered as before, with no error key', async () => {
  const fake = makeFakePlanner({ saved: month });
  const loadPlanFile = id => (id === SAVED_ID ? month : null);
  await withApp({ searchFoods: async () => [], planner: fake, loadPlanFile }, async base => {
    const res = await fetch(`${base}/api/plans/${SAVED_ID}`);
    assert.equal(res.status, 200);
    const now = await res.json();
    assert.equal(now.saved, true);
    assert.ok(!('error' in now));
  });
});
