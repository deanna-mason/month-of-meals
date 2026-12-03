// The screen decisions behind the second end-to-end review and the live run's findings: meal-out sodium with a
// doctor's limit, the one sodium banner, display titles in notes and the trace, theme names, Print after a restart.
const test = require('node:test');
const assert = require('node:assert/strict');
const pv = require('../public/plan-view');
const model = require('../public/intake-model');
const pm = require('../public/print-model');
const wv = require('../public/week-view');
const { themeName } = require('../public/display-title');
const { normalizeProfile } = require('../lib/plan/profile');
const month = require('./fixtures/plan-month.json');

const clone = x => JSON.parse(JSON.stringify(x));
const doctor = (mg = '1500') => { const s = model.defaults(); s.sodium = { mode: 'doctor', mg }; return s; };
const out = (extra = {}) => ({ kind: 'dinner', days: ['Sat'], what: { type: 'out', label: 'Dinner out with friends', kcal: 650, protein: 30, ...extra } });

// ---- a meal out under a doctor's limit ----
test('a meal out without its sodium is flagged only with a doctor\'s limit', () => {
  const s = doctor();
  s.fixedMeals = [out(), out({ sodium: 900 })];
  assert.deepEqual(model.missingOutSodium(s), [0]);
  s.sodium.mode = 'reasonable';
  assert.deepEqual(model.missingOutSodium(s), []);
});

test('the meal-out box starts with no sodium when 1,500 mg would fill the limit, and then needs one', () => {
  const s = doctor('1500');
  s.meals = ['breakfast', 'lunch', 'dinner', 'snack'];
  assert.equal(model.outSodiumDefault(s), null);
  const d = model.fixedMealDraft(s);
  assert.equal(d.sodium, '');
  const r = model.makeFixedMeal(s, { ...d, days: ['Sat'] });
  assert.match(r.error, /Give a sodium estimate: without one a meal out counts as 1,500 mg, all of your daily limit\./);
  assert.equal(model.makeFixedMeal(s, { ...d, days: ['Sat'], sodium: '800' }).fixed.what.sodium, 800);
  assert.match(model.makeFixedMeal(doctor('1000'), { ...d, days: ['Sat'] }).error, /more than your daily limit/);
});

test('a limit above 1,500 mg keeps the 1,500 mg estimate in the box', () => {
  const s = doctor('2300');
  assert.equal(model.outSodiumDefault(s), 1500);
  assert.equal(model.fixedMealDraft(s).sodium, '1,500');
  assert.equal(model.makeFixedMeal(s, { ...model.fixedMealDraft(s), days: ['Sat'] }).fixed.what.sodium, 1500);
});

// the meal out as the server sends it: normalizeProfile gives it 1,500 mg in doctor mode when none was typed
function overSat(sodium) {
  const profile = normalizeProfile({ overrides: { kcal: 1800 }, sodium: { mode: 'doctor', mg: 1500 }, fixedMeals: [out(sodium === undefined ? {} : { sodium })] });
  const what = profile.fixedMeals[0].what;
  const week = clone(month.plan.weeks[0]);
  const slot = week.slots.find(x => x.kind === 'dinner' && x.days.includes('Sat'));
  slot.days = ['Sat'];
  slot.fixed = true;
  slot.fill = { type: 'out', label: what.label, macros: { kcal: what.kcal, protein: what.protein, sodium: what.sodium } };
  week.warnings = ['Sat is 887 mg over the sodium limit'];
  const plan = { targets: { sodiumMode: 'doctor', sodiumMax: 1500 }, profile, question: null };
  return { plan, week };
}

const OUT_NOTE = 'Sat\'s dinner out counts as 1,500 mg (the estimate used when none is given); change it on Your week.';
test('Review\'s banner names a meal out at the 1,500 mg estimate on a day over', () => {
  const { plan, week } = overSat();
  assert.deepEqual(pv.bannerLines(plan, week), ['Sat is 887 mg over the sodium limit', OUT_NOTE]);
  assert.deepEqual(pv.bannerLines({ ...plan, profile: null }, week), ['Sat is 887 mg over the sodium limit', OUT_NOTE], 'the fill is enough');
  const own = overSat(600);
  assert.deepEqual(pv.bannerLines(own.plan, own.week), ['Sat is 887 mg over the sodium limit'], 'its own estimate: no note');
  week.warnings = [];
  assert.deepEqual(pv.bannerLines(plan, week), [], 'no day over: no note');
});

// ---- the sodium question says its days once, in the banner ----
test('the sodium question\'s days go in the banner, each once', () => {
  const { plan, week } = overSat();
  plan.question = { kind: 'sodium', week: week.index, days: [{ day: 'Sat', message: 'Sat is 887 mg over the sodium limit' }, { day: 'Sun', message: 'Sun is 10 mg over the sodium limit' }] };
  const lines = pv.bannerLines(plan, week);
  assert.equal(lines.filter(l => /^Sat is/.test(l)).length, 1);
  assert.ok(lines.includes('Sun is 10 mg over the sodium limit'));
});

// ---- theme names ----
test('one theme helper for Review and the fridge page', () => {
  assert.equal(themeName('middle-eastern'), 'Middle Eastern');
  assert.equal(themeName(' middle eastern '), 'Middle Eastern');
  assert.equal(themeName(null), '');
  assert.equal(pv.themesLine({ themes: ['indian', 'middle-eastern', 'middle eastern'] }), 'Indian · Middle Eastern');
});

// ---- the Didn't-like note ----
test('dislikeNote: one line, display titles, won\'t be planned again', () => {
  const before = { type: 'recipe', recipeId: 'r-old', title: 'Chicken-Avocado Soft Tacos With Lime' };
  const was = wv.longName(before);
  assert.equal(pv.dislikeNote(before, { fill: { type: 'recipe', title: 'Grilled Chicken Tacos With Pumpkin Seed Sauce' } }, 0, { queued: true }),
    `Noted: ${was} won't be planned again. Grilled Chicken Tacos with Pumpkin Seed Sauce goes in when week 1 is reviewed.`);
  assert.equal(pv.dislikeNote(before, { message: 'Noted: a different meal will be picked when week 2 is reviewed.' }, 1),
    `Noted: ${was} won't be planned again. A different meal will be picked when week 2 is reviewed.`);
  assert.equal(pv.dislikeNote(before, { message: 'Noted: it won\'t be planned again. Week 1 is approved, so this meal stays.' }, 0),
    `Noted: ${was} won't be planned again. Week 1 is approved, so this meal stays.`);
  assert.equal(pv.dislikeNote(null, { message: 'Swapped.' }, 0), 'Swapped.');
  // a finished plan (200): changed at once, so no "goes in when … is reviewed"
  const after = { type: 'recipe', recipeId: 'r-new', title: 'Grilled Chicken Tacos With Pumpkin Seed Sauce' };
  assert.equal(pv.dislikeNote(before, { fill: after, message: 'Swapped in Grilled Chicken Tacos With Pumpkin Seed Sauce.' }, 0, { queued: false }),
    `Noted: ${was} won't be planned again. Swapped in Grilled Chicken Tacos with Pumpkin Seed Sauce.`);
  // (the 200 sends the slot's fill: the disliked dish itself when nothing else fits)
  assert.equal(pv.dislikeNote(before, { fill: before, message: 'Noted: it won\'t be planned again, but nothing else fits this meal right now, so it stays.' }, 0, { queued: false }),
    `Noted: ${was} won't be planned again, but nothing else fits this meal right now, so it stays.`);
});

// ---- the trace's titles ----
test('traceText: pick lines show recipe titles as the screens do', () => {
  assert.equal(pv.traceText('pick_recipes', 'w1-dinner-4: Carne Asada From Roy Choi\'S \'L.A. Son\' (jev) | w1-lunch-1: nothing fit'),
    'w1-dinner-4: Carne Asada From Roy Choi\'s \'L.A. Son\' (jev) | w1-lunch-1: nothing fit');
  assert.equal(pv.traceText('pick_recipes', 'w1-lunch-2: Tacos With Pumpkin Seed Sauce (fits)'), 'w1-lunch-2: Tacos with Pumpkin Seed Sauce (fits)');
  assert.equal(pv.traceText('check_week', '2,000 kcal With'), '2,000 cal With');
});

// ---- what the server would refuse, found first ----
test('localProblems: what the server refuses, plus a meal out with no sodium when 1,500 mg fills the limit', () => {
  const s = doctor();
  s.meals = ['breakfast', 'dinner', 'snack'];
  s.myFoods = [{ id: 'a', name: 'Soup', use: { as: 'meal', kinds: ['lunch'], days: ['Mon'] }, sodium: 200 }, { id: 'b', name: 'Yogurt', use: { as: 'snack' } }];
  assert.deepEqual(model.localProblems(s), [
    { step: 'have', line: 'Soup: Lunch isn\'t planned — pick how it\'s used.' },
    { step: 'have', line: 'Give the sodium for Yogurt: you have a sodium limit.' }]);
  assert.deepEqual(model.localProblems(model.defaults()), []);
  const w = doctor('1500');
  w.fixedMeals = [out()];
  assert.deepEqual(model.localProblems(w), [{ step: 'week', line: 'Sat dinner: Dinner out with friends needs a sodium estimate. Without one it counts as 1,500 mg, all of your daily limit.' }]);
  w.sodium.mg = '2,300';
  assert.deepEqual(model.localProblems(w), [], 'the default fits under the limit: the server\'s 1,500 mg is fine');
});

test('localProblems: a snack or swap use that isn\'t planned is only flagged, not blocked (the server takes it)', () => {
  const s = model.defaults();
  s.meals = ['breakfast', 'dinner'];
  s.myFoods = [{ id: 'a', name: 'Bar', use: { as: 'snack' } }, { id: 'b', name: 'Burrito', use: { as: 'swap', kinds: ['lunch'] } }];
  assert.deepEqual(model.localProblems(s), []);
  assert.ok(model.useProblem(s.myFoods[0], s), 'still flagged on Foods you have');
});

// ---- Ready after details were added ----
test('hasDetails: false on a fresh start, true once a detail is set', () => {
  const s = model.defaults();
  s.targets.kcal = '1800';
  assert.equal(model.hasDetails(s), false);
  assert.equal(model.hasDetails({ ...s, dislikes: ['broccoli'] }), true);
  assert.equal(model.hasDetails({ ...s, weeks: 2 }), true);
  assert.equal(model.hasDetails({ ...s, sodium: { mode: 'doctor', mg: '1500' } }), true);
});

// ---- the plan card's counter ----
test('a "From your plan" card has its place in the plan\'s foods', () => {
  const manifest = require('../public/art/manifest.json');
  const card = wv.fromYourPlanCard(month.plan.weeks, manifest, 0);
  assert.ok(card.total >= 1);
  assert.equal(card.at, 1);
  assert.equal(wv.fromYourPlanCard(month.plan.weeks, manifest, card.total).at, 1, 'wraps around');
});

// ---- Print after a reload or a restart ----
test('countsWait after a reload during week 1 (not running here): wait, don\'t count empty weeks', () => {
  assert.equal(pm.countsWait({ id: 'p1', running: false, weeks: [] }), 'Counts come once the first week is built.');
  assert.equal(pm.countsWait({ id: 'p1', running: false, weeks: [{ slots: [{ fill: null }] }] }), 'Counts come once the first week is built.');
  assert.equal(pm.countsWait({ id: 'p1', saved: true, weeks: [] }), null);
  assert.equal(pm.countsWait({ id: 'p1', done: true, weeks: [] }), null);
});

test('a plan read back after a restart with no shopping list: not "ready", and the list says why', () => {
  const p = { id: 'p1', saved: true, done: true, count: 2, approved: [0, 1], weeks: [{}, {}], prep: {} };
  assert.equal(pm.heading(p, { fridge: 2, shopping: 0, recipes: 10, prep: 2 }), 'Your plan so far');
  assert.equal(pm.heading(p, { fridge: 2, shopping: 3, recipes: 10, prep: 2 }), 'Your plan is ready');
  assert.equal(pm.heading({ ...p, saved: false }, null), 'Your plan is ready');
  assert.equal(pm.heading({ ...p, saved: false, done: false }, null), 'Your plan so far');
  const row = pm.rows(p, { fridge: 2, shopping: 0, recipes: 10, prep: 2 }).find(r => r.id === 'shopping');
  assert.equal(row.reason, 'The shopping list wasn\'t finished before the app restarted.');
});

// ---- the server's words are for the person, not a developer ----
test('no developer words in the answers the page shows', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../lib/app.js'), 'utf8');
  assert.doesNotMatch(src, /POST \/retry to|GET the plan for|press Retry first/);
});
