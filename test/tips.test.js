const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { TIPS, KIND_LABELS, pickTip } = require('../public/tips');
const ingredientArt = require('../public/ingredient-art');
const manifest = require('../public/art/manifest.json');

// "Dr." is not a sentence end.
const sentences = s => (s.replace(/\bDr\./g, 'Dr').match(/[.!?](\s|$)/g) || []).length;

test('55-65 tips with unique ids', () => {
  assert.ok(TIPS.length >= 55 && TIPS.length <= 65, String(TIPS.length));
  assert.strictEqual(new Set(TIPS.map(t => t.id)).size, TIPS.length);
});

test('every food resolves to an ingredient drawing', () => {
  const names = new Set(manifest.ingredients.map(i => i.name));
  for (const t of TIPS) {
    const hit = ingredientArt.ingredientFor(t.food, manifest);
    assert.ok(names.has(t.food) || hit, `${t.id}: ${t.food}`);
  }
});

test('wording rules: no filler, no kcal, no health claims, short', () => {
  for (const t of TIPS) {
    assert.ok(!/did you know/i.test(t.text), t.id);
    assert.ok(!/\bkcal\b/i.test(t.text), t.id);
    assert.ok(!/healthy|cure|boost/i.test(t.text), t.id);
    assert.ok(sentences(t.text) <= 2, `${t.id}: ${sentences(t.text)} sentences`);
    assert.ok(t.text.length <= 300, `${t.id}: ${t.text.length} chars`);
    assert.ok(t.text === t.text.trim(), t.id);
    const qs = (t.text.match(/\?/g) || []).length;
    assert.ok(qs <= 1, `${t.id}: ${qs} question marks`);
    if (qs) assert.ok(/^[^.!?]*\?(\s|$)/.test(t.text), `${t.id}: question not first`);
  }
});

test('KIND_LABELS covers every kind', () => {
  for (const t of TIPS) assert.ok(KIND_LABELS[t.kind], t.kind);
});

test('pickTip prefers plan foods and avoids repeats until all seen', () => {
  const seen = new Set();
  const first = pickTip(new Set(['garlic']), seen, () => 0);
  assert.strictEqual(first.food, 'garlic');
  const garlicCount = TIPS.filter(t => t.food === 'garlic').length;
  for (let i = 1; i < garlicCount; i++) assert.strictEqual(pickTip(new Set(['garlic']), seen, () => 0).food, 'garlic');
  assert.notStrictEqual(pickTip(new Set(['garlic']), seen, () => 0).food, 'garlic');
  const s2 = new Set();
  const ids = TIPS.map(() => pickTip(new Set(), s2, Math.random).id);
  assert.strictEqual(new Set(ids).size, TIPS.length);
  assert.strictEqual(pickTip(new Set(), s2, () => 0).id, TIPS[0].id);
  assert.strictEqual(s2.size, 1);
});

test('pickTip with a high rand still takes a plan-food tip, and never repeats', () => {
  const seen = new Set();
  const plan = new Set(['garlic', 'onion']);
  const n = TIPS.filter(t => plan.has(t.food)).length;
  for (let i = 0; i < n; i++) assert.ok(plan.has(pickTip(plan, seen, () => 0.999999).food));
  assert.strictEqual(seen.size, n);
  assert.ok(!plan.has(pickTip(plan, seen, () => 0.999999).food));
});

test('every tip id is in docs/tips-sources.md', () => {
  const md = fs.readFileSync(path.join(__dirname, '../docs/tips-sources.md'), 'utf8');
  for (const t of TIPS) assert.ok(md.includes(`- ${t.id}:`), t.id);
});
