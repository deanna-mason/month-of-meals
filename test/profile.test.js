const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeProfile, sodiumPreset, profileErrors } = require('../lib/plan/profile');

const about = { age: 40, heightCm: 165, weightKg: 70 };

test('defaults fill every field', () => {
  const p = normalizeProfile({ about });
  assert.deepEqual(p.about, { sex: 'female', age: 40, heightCm: 165, weightKg: 70, activity: 'light', goal: 'keep' });
  assert.deepEqual(p.meals, ['breakfast', 'lunch', 'snack', 'dinner']);
  assert.deepEqual(p.prepDays, ['Sun', 'Wed']);
  assert.equal(p.prepMinutes, 120);
  assert.deepEqual(p.sodium, { mode: 'reasonable' });
  assert.deepEqual(p.overrides, {});
  for (const k of ['likes', 'dislikes', 'allergies', 'cuisines', 'avoidCuisines', 'equipment', 'foodsToInclude']) assert.deepEqual(p[k], [], k);
  assert.equal(p.healthNotes, '');
});

test('avoidCuisines are slugged like stored cuisines', () => {
  assert.deepEqual(normalizeProfile({ about, avoidCuisines: ['Middle Eastern', ' Thai ', 'thai'] }).avoidCuisines, ['middle-eastern', 'thai']);
});

test('repeat: every meal every 2 days by default; each meal can be set on its own', () => {
  assert.deepEqual(normalizeProfile({ about }).repeat, { breakfast: 'pairs', lunch: 'pairs', snack: 'pairs', dinner: 'pairs' });
  assert.deepEqual(normalizeProfile({ about, repeat: { breakfast: 'week', dinner: 'daily' } }).repeat, { breakfast: 'week', lunch: 'pairs', snack: 'pairs', dinner: 'daily' });
  assert.throws(() => normalizeProfile({ about, repeat: { lunch: 'monthly' } }));
});

test('meals and prep days keep the fixed order (prep days Sunday first), any subset', () => {
  const p = normalizeProfile({ about, meals: ['dinner', 'lunch', 'lunch'], prepDays: ['Wed', 'Sun', 'Mon'] });
  assert.deepEqual(p.meals, ['lunch', 'dinner']);
  assert.deepEqual(p.prepDays, ['Sun', 'Mon', 'Wed']);
});

test('word lists are lowercased, trimmed and deduped; equipment uses the vocab', () => {
  const p = normalizeProfile({ about, dislikes: [' Cilantro', 'cilantro', ''], allergies: ['Peanuts'], equipment: ['Instant Pot', 'Air fryer', 'oven'] });
  assert.deepEqual(p.dislikes, ['cilantro']);
  assert.deepEqual(p.allergies, ['peanuts']);
  assert.deepEqual(p.equipment, ['pressure-cooker', 'air-fryer', 'oven']);
});

test('foods to include accept plain strings or matched foods', () => {
  const p = normalizeProfile({ about, foodsToInclude: ['cottage cheese', { text: 'rotisserie chicken', fdcId: 171477, name: 'Chicken, roasted' }] });
  assert.deepEqual(p.foodsToInclude, [{ text: 'cottage cheese' }, { text: 'rotisserie chicken', fdcId: 171477, name: 'Chicken, roasted' }]);
});

test('imperial height and weights become cm and kg', () => {
  const p = normalizeProfile({ about: { age: 40, heightIn: 65, weightLb: 154, goalWeightLb: 140 } });
  assert.equal(p.about.heightCm, 165.1);
  assert.equal(p.about.weightKg, 69.9);
  assert.equal(p.about.goalWeightKg, 63.5);
  assert.equal(p.about.heightIn, undefined);
});

test('health notes preselect the doctor mode only when no mode was picked', () => {
  assert.equal(sodiumPreset('on meds for high blood pressure'), 'doctor');
  assert.equal(sodiumPreset('Hypertension'), 'doctor');
  assert.equal(sodiumPreset('watch my salt'), 'doctor');
  assert.equal(sodiumPreset('old knee injury'), null);
  assert.deepEqual(normalizeProfile({ about, healthNotes: 'high blood pressure' }).sodium, { mode: 'doctor', mg: 1500 });
  assert.deepEqual(normalizeProfile({ about, healthNotes: 'high blood pressure', sodium: { mode: 'none' } }).sodium, { mode: 'none' });
  assert.deepEqual(normalizeProfile({ about, sodium: { mode: 'doctor', mg: 2000 } }).sodium, { mode: 'doctor', mg: 2000 });
});

test('bad input throws with readable messages', () => {
  assert.throws(() => normalizeProfile({}), error => {
    assert.match(profileErrors(error).join('\n'), /^about:/m);
    return true;
  });
  assert.throws(() => normalizeProfile({ about: { age: 12, heightCm: 165 } }), error => {
    const lines = profileErrors(error).join('\n');
    assert.match(lines, /about\.age/);
    assert.match(lines, /weight/);
    return true;
  });
  assert.throws(() => normalizeProfile({ about, meals: [] }), /meals|too small/i);
  assert.throws(() => normalizeProfile({ about, equipment: ['wok'] }));
});

test('weeks: 1 to 4, default 4', () => {
  assert.equal(normalizeProfile({ about }).weeks, 4);
  assert.equal(normalizeProfile({ about, weeks: 2 }).weeks, 2);
  assert.throws(() => normalizeProfile({ about, weeks: 0 }), /weeks/);
  assert.throws(() => normalizeProfile({ about, weeks: 5 }), /weeks/);
  assert.throws(() => normalizeProfile({ about, weeks: 1.5 }));
});

test('about is optional when calories are typed', () => {
  const { makeTargets } = require('../lib/plan/targets');
  const p = normalizeProfile({ overrides: { kcal: 1800, protein: 130 } });
  assert.equal(p.about, null);
  assert.deepEqual(normalizeProfile(p), p); // idempotent: the planner normalizes again
  assert.deepEqual(normalizeProfile({ about: null, overrides: { kcal: 1800, protein: 130 } }), p);
  const t = makeTargets(p);
  assert.equal(t.kcal, 1800);
  assert.equal(t.protein, 130);
  assert.equal(t.bmr, null);
  assert.equal(t.tdee, null);
});

test('protein left blank is suggested from calories', () => {
  const { makeTargets, suggestProtein } = require('../lib/plan/targets');
  assert.equal(suggestProtein(1800), 122);
  assert.equal(makeTargets(normalizeProfile({ overrides: { kcal: 1800 } })).protein, 122);
});

test('about is still required without typed calories', () => {
  assert.throws(() => normalizeProfile({ overrides: { protein: 120 } }));
  assert.throws(() => normalizeProfile({}));
  const err = (() => { try { normalizeProfile({ about: null }); } catch (e) { return e; } })();
  assert.match(profileErrors(err).join('\n'), /about: Give your calories, or your age, height and weight/);
});
