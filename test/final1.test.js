// Final review fixes: the startup env check and clean JSON errors for a bad saved plan (or any uncaught error).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('crypto');
const { checkEnv } = require('../lib/startup');
const { createApp } = require('../lib/app');
const { loadPlanFile } = require('../lib/plan/saved-plans');

const FULL = { MONGODB_URI: 'mongodb+srv://secret-uri', LLM_API_KEY: 'secret-llm-key', TYPESAFE_API_KEY: 'secret-jev' };

test('checkEnv: everything set, no errors or warnings', () => {
  assert.deepEqual(checkEnv(FULL), { errors: [], warnings: [] });
});

test('checkEnv: a missing MONGODB_URI or LLM_API_KEY is an error, one plain line each', () => {
  assert.deepEqual(checkEnv({ ...FULL, MONGODB_URI: '' }).errors, ['MONGODB_URI is missing from .env: see README, Running it']);
  assert.deepEqual(checkEnv({ ...FULL, LLM_API_KEY: undefined }).errors, ['LLM_API_KEY is missing from .env: see README, Running it']);
  assert.equal(checkEnv({}).errors.length, 2);
});

test('checkEnv: no TYPESAFE_API_KEY is only a warning (JEV is optional)', () => {
  const { TYPESAFE_API_KEY, ...rest } = FULL;
  assert.deepEqual(checkEnv(rest), { errors: [], warnings: ["TYPESAFE_API_KEY not set: JEV is off, so each pick uses the search's top result"] });
});

test('checkEnv: never says a value', () => {
  const lines = [...checkEnv({ ...FULL, MONGODB_URI: ' ' }).errors, ...checkEnv(FULL).warnings].join('\n');
  for (const v of Object.values(FULL)) assert.ok(!lines.includes(v));
});

// a fake planner that knows no running plan, so every route falls back to the saved file
const noPlans = { status: async () => null, planView: async (id, load) => load(id), isRunning: () => false };

async function withApp(opts, fn) {
  const server = createApp({ searchFoods: async () => [], ...opts }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('a corrupt saved plan: a JSON 500 that says so, not an HTML stack trace', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-'));
  const id = randomUUID();
  fs.writeFileSync(path.join(dir, `${id}.json`), '{ not json');
  const quiet = console.error;
  console.error = () => {};
  try {
    await withApp({ planner: noPlans, loadPlanFile: x => loadPlanFile(x, dir) }, async base => {
      for (const url of [`/api/plans/${id}`, `/plans/${id}/print`, `/api/plans/${id}/print-summary`, `/api/plans/${id}/prep/1`, `/api/plans/${id}/shopping`]) {
        const res = await fetch(`${base}${url}`);
        assert.equal(res.status, 500, url);
        assert.match(res.headers.get('content-type'), /json/, url);
        assert.deepEqual(await res.json(), { error: "That saved plan can't be read." }, url);
      }
    });
  } finally {
    console.error = quiet;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('any other uncaught route error: a JSON 500 with a plain message; a bad JSON body is still a 400', async () => {
  const broken = { ...noPlans, status: async () => { throw new Error('boom at /secret/path'); } };
  const quiet = console.error;
  console.error = () => {};
  try {
    await withApp({ planner: broken }, async base => {
      const res = await fetch(`${base}/api/plans/${randomUUID()}`);
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.error, 'Something went wrong. Check the server log.');
      const bad = await fetch(`${base}/api/intake/preview`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{ nope' });
      assert.equal(bad.status, 400);
      assert.match(bad.headers.get('content-type'), /json/);
      assert.ok((await bad.json()).error);
    });
  } finally {
    console.error = quiet;
  }
});
