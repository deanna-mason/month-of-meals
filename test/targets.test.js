const test = require('node:test');
const assert = require('node:assert/strict');
const { bmr, makeTargets, lbToKg, inToCm, PROTEIN_CAP } = require('../lib/plan/targets');

const pat = { sex: 'female', age: 40, heightCm: 165, weightKg: 70, activity: 'light', goal: 'keep' };
const sam = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activity: 'moderate', goal: 'gain' };

test('bmr: Mifflin-St Jeor, +5 for men and -161 for women', () => {
  assert.equal(bmr(pat), 10 * 70 + 6.25 * 165 - 5 * 40 - 161); // 1370.25
  assert.equal(bmr(sam), 10 * 80 + 6.25 * 180 - 5 * 30 + 5);   // 1780
});

test('kcal = bmr x activity + goal, rounded to 50', () => {
  const t = makeTargets({ about: pat });
  assert.equal(t.bmr, 1370);
  assert.equal(t.tdee, 1884);          // 1370.25 x 1.375 = 1884.1
  assert.equal(t.kcal, 1900);
  assert.equal(makeTargets({ about: { ...pat, goal: 'lose' } }).kcal, 1400); // 1384 -> 1400
  assert.equal(makeTargets({ about: sam }).kcal, 3050);                       // 1780 x 1.55 + 300 = 3059
});

test('kcal never goes under the floor: 1200 for women, 1500 for men', () => {
  const small = { sex: 'female', age: 70, heightCm: 150, weightKg: 45, activity: 'sedentary', goal: 'lose' };
  assert.equal(makeTargets({ about: small }).kcal, 1200);
  const smallMan = { ...small, sex: 'male' };
  assert.equal(makeTargets({ about: smallMan }).kcal, 1500);
});

test('protein = 1.6 g per kg of goal weight (else current), rounded to 5, capped at 180', () => {
  assert.equal(makeTargets({ about: pat }).protein, 110);                       // 112 -> 110
  assert.equal(makeTargets({ about: { ...pat, goalWeightKg: 62 } }).protein, 100); // 99.2 -> 100
  assert.equal(makeTargets({ about: { ...sam, weightKg: 140 } }).protein, PROTEIN_CAP);
});

test('overrides win', () => {
  const t = makeTargets({ about: pat, overrides: { kcal: 1750 } });
  assert.equal(t.kcal, 1750);
  assert.equal(t.protein, 110);
  assert.equal(makeTargets({ about: pat }, { protein: 95 }).protein, 95);
});

test('sodium modes: only the doctor mode has a day limit, 1500 mg when no number is given', () => {
  assert.deepEqual([makeTargets({ about: pat }).sodiumMode, makeTargets({ about: pat }).sodiumMax], ['reasonable', null]);
  assert.equal(makeTargets({ about: pat, sodium: { mode: 'none' } }).sodiumMax, null);
  assert.equal(makeTargets({ about: pat, sodium: { mode: 'doctor', mg: 2000 } }).sodiumMax, 2000);
  assert.equal(makeTargets({ about: pat, sodium: { mode: 'doctor' } }).sodiumMax, 1500);
  assert.equal(makeTargets({ about: pat, sodium: { mode: 'shouting' } }).sodiumMode, 'reasonable');
});

test('imperial helpers', () => {
  assert.equal(lbToKg(150), 68);
  assert.equal(inToCm(65), 165.1);
});

test('explicit overrides without kcal fall back to the profile (no NaN)', () => {
  const typedOnly = { about: null, overrides: { kcal: 1800 } };
  const t = makeTargets(typedOnly, { protein: 130 });
  assert.equal(t.kcal, 1800);
  assert.equal(t.protein, 130);
  // nothing given explicitly (or only empty values): protein is still suggested from the profile's calories
  assert.equal(makeTargets(typedOnly, {}).protein, 122);
  assert.equal(makeTargets(typedOnly, { kcal: undefined, protein: null }).kcal, 1800);
  assert.equal(makeTargets(typedOnly, { kcal: undefined, protein: null }).protein, 122);
  const t2 = makeTargets({ about: pat, overrides: { kcal: 1750 } }, { protein: 95 });
  assert.equal(t2.kcal, 1750);
  assert.equal(t2.protein, 95);
  // nothing anywhere: null, never NaN
  const t3 = makeTargets({ about: null }, { protein: 120 });
  assert.equal(t3.kcal, null);
  assert.equal(t3.protein, 120);
  assert.equal(makeTargets({ about: null }).protein, null);
});
