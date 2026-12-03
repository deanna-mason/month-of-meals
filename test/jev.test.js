const test = require('node:test');
const assert = require('node:assert/strict');
const { pickRecipes, makeSend, buildRequest, rankByAnswer } = require('../lib/jev');
const { fakeJev } = require('./helpers/fake-jev');

const cand = id => ({ recipeId: id, title: `Recipe ${id}`, line: `R:${id} | Recipe ${id}`, names: ['chicken', 'rice'] });
const slot = (id, ids, extra = {}) => ({ id, kind: id.split('-')[1], label: 'Mon+Tue', theme: 'thai', ask: 'something', budget: { kcal: 500, protein: 30 }, candidates: ids.map(cand), ...extra });
const profile = { likes: ['chicken'], dislikes: ['cilantro'], about: { goal: 'lose' } };

test('one request, one question per slot with 2+ candidates, options r1..rN with ingredients', () => {
  const body = buildRequest([slot('w1-lunch-1', ['a', 'b']), slot('w1-dinner-1', ['c', 'd', 'e'])], profile);
  assert.equal(body.model, 'jev-latest');
  assert.deepEqual(Object.keys(body.questions), ['q1', 'q2']);
  assert.equal(body.questions.q2.type, 'choice');
  assert.deepEqual(Object.keys(body.questions.q2.criteria), ['r1', 'r2', 'r3']);
  assert.equal(body.questions.q1.criteria.r1, 'R:a | Recipe a | main: chicken, rice');
  assert.match(body.questions.q1.instructions, /Mon\+Tue lunch, asked for "something", in a thai part of the week/);
  assert.deepEqual(body.state.person.dislikes, ['cilantro']);
});

test("JEV's choice wins; runners-up ranked by probability become Also good (2 kept)", async () => {
  const send = fakeJev(() => ({ choice: 'r3', confidence: 0.42, probabilities: { r1: 0.1, r2: 0.3, r3: 0.5, r4: 0.1 } }));
  const { picks, notes } = await pickRecipes([slot('w1-lunch-1', ['a', 'b', 'c', 'd'])], { profile, send });
  const p = picks['w1-lunch-1'];
  assert.equal(p.candidate.recipeId, 'c');
  assert.equal(p.source, 'jev');
  assert.equal(p.confidence, 0.42);
  assert.deepEqual(p.alsoGood.map(x => [x.candidate.recipeId, x.p]), [['b', 0.3], ['a', 0.1]]);
  assert.deepEqual(notes, []);
});

test('zero candidates: empty pick; one candidate: taken without asking JEV', async () => {
  const send = fakeJev();
  const { picks } = await pickRecipes([slot('w1-lunch-1', []), slot('w1-dinner-1', ['only'])], { profile, send });
  assert.equal(send.requests.length, 0);
  assert.deepEqual(picks['w1-lunch-1'], { candidate: null, confidence: null, source: 'none', alsoGood: [] });
  assert.equal(picks['w1-dinner-1'].candidate.recipeId, 'only');
  assert.equal(picks['w1-dinner-1'].source, 'only');
});

for (const failure of ['error', 'timeout']) {
  test(`JEV ${failure}: search's #1 for every asked slot, noted for the trace`, async () => {
    const { picks, notes } = await pickRecipes([slot('w1-lunch-1', ['a', 'b', 'c']), slot('w1-dinner-1', ['d', 'e'])], { profile, send: fakeJev(failure) });
    assert.equal(picks['w1-lunch-1'].candidate.recipeId, 'a');
    assert.equal(picks['w1-lunch-1'].source, 'fallback');
    assert.deepEqual(picks['w1-lunch-1'].alsoGood.map(x => x.candidate.recipeId), ['b', 'c']);
    assert.equal(picks['w1-dinner-1'].candidate.recipeId, 'd');
    assert.equal(notes.length, 1);
    assert.match(notes[0], failure === 'timeout' ? /JEV timed out: took search's #1 for w1-lunch-1, w1-dinner-1/ : /JEV JEV 500/);
  });
}

test('a missing or out-of-range answer falls back for that slot only', async () => {
  const send = fakeJev((q, key) => (key === 'q1' ? 'r9' : key === 'q2' ? null : 'r2'));
  const { picks, notes } = await pickRecipes([slot('w1-breakfast-1', ['a', 'b']), slot('w1-lunch-1', ['c', 'd']), slot('w1-dinner-1', ['e', 'f'])], { profile, send });
  assert.deepEqual(Object.values(picks).map(p => [p.candidate.recipeId, p.source]), [['a', 'fallback'], ['c', 'fallback'], ['f', 'jev']]);
  assert.equal(notes.length, 2);
});

test('the same recipe for two slots: the later slot walks down its list', async () => {
  const send = fakeJev(() => 'r1');
  const { picks, notes } = await pickRecipes([slot('w1-lunch-1', ['a', 'b']), slot('w1-lunch-2', ['a', 'c', 'd'])], { profile, send });
  assert.equal(picks['w1-lunch-1'].candidate.recipeId, 'a');
  assert.equal(picks['w1-lunch-2'].candidate.recipeId, 'c');
  assert.equal(picks['w1-lunch-2'].confidence, null);
  assert.deepEqual(picks['w1-lunch-2'].alsoGood.map(x => x.candidate.recipeId), ['d']);
  assert.match(notes[0], /w1-lunch-2: first choice already picked/);
});

test('rankByAnswer: bad choices are null; ties keep search order', () => {
  const cands = ['a', 'b', 'c'].map(cand);
  assert.equal(rankByAnswer({ choice: 'x' }, cands), null);
  assert.equal(rankByAnswer(undefined, cands), null);
  assert.deepEqual(rankByAnswer({ choice: 'r2', probabilities: {} }, cands).map(r => r.candidate.recipeId), ['b', 'a', 'c']);
});

test('makeSend: key, JSON body and a timeout signal; no key or a bad status throws', async () => {
  let seen;
  const fetch = async (url, opts) => { seen = { url, opts }; return { ok: true, json: async () => ({ answers: {} }) }; };
  assert.deepEqual(await makeSend({ apiKey: 'k', fetch })({ questions: {} }), { answers: {} });
  assert.equal(seen.url, 'https://api.typesafe.ai/v1/systemone');
  assert.equal(seen.opts.headers.Authorization, 'Bearer k');
  assert.ok(seen.opts.signal instanceof AbortSignal);
  await assert.rejects(makeSend({ apiKey: '', fetch })({}), /no TYPESAFE_API_KEY/);
  const bad = async () => ({ ok: false, status: 401, json: async () => ({ error: 'bad key' }) });
  await assert.rejects(makeSend({ apiKey: 'k', fetch: bad })({}), /JEV 401/);
});

test('makeSend times out on a hung request', async () => {
  const hang = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  // the abort timer is unref'd (a live server stays up anyway); hold the test open until it fires
  const keepAlive = setTimeout(() => {}, 1000);
  await assert.rejects(makeSend({ apiKey: 'k', fetch: hang, timeoutMs: 20 })({}), e => e.name === 'TimeoutError');
  clearTimeout(keepAlive);
});

test("Also good never offers a recipe another slot picked in the same round", async () => {
  const send = fakeJev((q, key) => (key === 'q1' ? { choice: 'r1', probabilities: { r1: 0.6, r2: 0.4 } } : { choice: 'r1', probabilities: { r1: 0.7, r2: 0.3 } }));
  const { picks } = await pickRecipes([slot('w1-lunch-1', ['x', 'y']), slot('w1-dinner-1', ['y', 'z'])], { profile, send });
  assert.equal(picks['w1-dinner-1'].candidate.recipeId, 'y');
  assert.deepEqual(picks['w1-lunch-1'].alsoGood, []);
  assert.deepEqual(picks['w1-dinner-1'].alsoGood.map(x => x.candidate.recipeId), ['z']);
});
