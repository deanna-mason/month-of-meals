// Fixed meals ("Saturday dinner out"): set in the profile, in every week, never touched by the planner.
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeProfile, profileErrors } = require('../lib/plan/profile');
const { makeMonth, findSlot, dayTotals } = require('../lib/plan/month');
const { mealsOn } = require('../lib/plan/days');
const { checkWeek } = require('../lib/plan/check');
const { checkSlotCalls, checkFixCalls, checkReviewCalls } = require('../lib/plan/slot-calls');
const { shoppingList } = require('../lib/plan/shopping');
const { planToComponents } = require('../lib/prep/components');
const { fillBlockPrompt, fixWeekPrompt, reviewPrompt } = require('../lib/graph/prompts');
const { checkWeekNode } = require('../lib/graph/nodes/check-week');
const { fillBlockNode } = require('../lib/graph/nodes/fill-block');
const { makeRuns } = require('../lib/graph/runs');
const { renderPrint, recipeCodes } = require('../lib/pages/print');

const about = { age: 40, heightCm: 165, weightKg: 70 };
const satOut = { kind: 'dinner', days: ['Sat'] };
const targets = { kcal: 1900, protein: 110, sodiumMode: 'reasonable', sodiumMax: null };
const recipe = (id, kcal, protein, sodium = 500) => ({ type: 'recipe', recipeId: id, title: `Recipe ${id}`, portion: 1, macros: { kcal, protein, carbs: 0, fat: 0, fiber: 0, sodium }, fdcIds: [], names: [], ingredients: [], lines: [], servings: 4, warnings: [] });
const days = (week, kind) => week.slots.filter(s => s.kind === kind).map(s => s.days);
const call = (name, args, id) => ({ name, args, id, type: 'tool_call' });


test('profile: a fixed meal gets the eating-out defaults; the label follows its meal', () => {
  const p = normalizeProfile({ about, fixedMeals: [satOut, { kind: 'lunch', days: ['Sun', 'Fri', 'Sun'], what: { type: 'out', label: 'Brunch at Mom\'s', kcal: 800, protein: 25 } }] });
  assert.deepEqual(p.fixedMeals[0], { kind: 'dinner', days: ['Sat'], what: { type: 'out', label: 'Dinner out', kcal: 650, protein: 30 } });
  assert.deepEqual(p.fixedMeals[1], { kind: 'lunch', days: ['Fri', 'Sun'], what: { type: 'out', label: 'Brunch at Mom\'s', kcal: 800, protein: 25 } });
  assert.deepEqual(normalizeProfile({ about }).fixedMeals, []);
});

test('profile: sodium is asked for in doctor mode (1500 mg estimate) and left out otherwise', () => {
  const doctor = normalizeProfile({ about, sodium: { mode: 'doctor' }, fixedMeals: [satOut] });
  assert.equal(doctor.fixedMeals[0].what.sodium, 1500);
  const given = normalizeProfile({ about, sodium: { mode: 'doctor' }, fixedMeals: [{ ...satOut, what: { type: 'out', sodium: 2200 } }] });
  assert.equal(given.fixedMeals[0].what.sodium, 2200);
  const reasonable = normalizeProfile({ about, fixedMeals: [{ ...satOut, what: { type: 'out', sodium: 2200 } }] });
  assert.equal('sodium' in reasonable.fixedMeals[0].what, false);
});

test('profile: a fixed meal has to be one of the person\'s meals, and not the snack', () => {
  const errors = input => { try { normalizeProfile(input); return []; } catch (e) { return profileErrors(e); } };
  assert.match(errors({ about, fixedMeals: [{ kind: 'snack', days: ['Sat'] }] }).join(), /A fixed meal has to be one of your meals/);
  assert.match(errors({ about, meals: ['lunch', 'dinner'], fixedMeals: [{ kind: 'breakfast', days: ['Sat'] }] }).join(), /A fixed meal has to be one of your meals/);
  assert.match(errors({ about, fixedMeals: [satOut, { kind: 'dinner', days: ['Fri', 'Sat'] }] }).join(), /Two fixed meals on Sat dinner/);
  assert.ok(errors({ about, fixedMeals: [{ kind: 'dinner', days: [] }] }).length);
  assert.ok(errors({ about, fixedMeals: [{ kind: 'dinner', days: ['Caturday'] }] }).length);
  assert.ok(errors({ about, fixedMeals: [{ kind: 'dinner', days: ['Sat'], what: { type: 'teleport' } }] }).length);
});


test('makeMonth: a fixed day comes out of its meal\'s groups and becomes its own filled slot, numbered in day order', () => {
  const profile = normalizeProfile({ about, fixedMeals: [satOut] });
  const plan = makeMonth(profile, targets);
  const week = plan.weeks[0];
  assert.deepEqual(days(week, 'dinner'), [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri'], ['Sat'], ['Sun']]);
  assert.deepEqual(week.slots.filter(s => s.kind === 'dinner').map(s => s.id), ['w1-dinner-1', 'w1-dinner-2', 'w1-dinner-3', 'w1-dinner-4', 'w1-dinner-5']);
  const sat = findSlot(plan, 'w1-dinner-4').slot;
  assert.equal(sat.fixed, true);
  assert.equal(sat.part, 2);
  assert.deepEqual(sat.fill, { type: 'out', label: 'Dinner out', macros: { kcal: 650, protein: 30, carbs: 0, fat: 0, fiber: 0, sodium: null }, estimate: true });
  assert.equal(findSlot(plan, 'w1-dinner-3').slot.fixed, undefined);
  assert.equal(findSlot(plan, 'w1-dinner-3').slot.budget.kcal, findSlot(plan, 'w1-dinner-1').slot.budget.kcal);
  assert.deepEqual(days(week, 'snack'), [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri'], ['Sat'], ['Sun']]);
  assert.ok(plan.weeks.every(w => w.slots.some(s => s.fixed && s.id === `w${w.index + 1}-dinner-4`)));
  for (const d of ['Mon', 'Sat', 'Sun']) assert.deepEqual(mealsOn(week, d).map(s => s.kind).sort(), ['breakfast', 'dinner', 'lunch', 'snack']);
});

test('makeMonth: every day with a fixed meal gets a one-day snack; days not in a row are one fixed slot per run', () => {
  const repeat = { breakfast: 'week', lunch: 'week', dinner: 'week' };
  const profile = normalizeProfile({ about, repeat, fixedMeals: [{ kind: 'dinner', days: ['Sat', 'Sun'] }, { kind: 'lunch', days: ['Mon', 'Wed'] }] });
  const week = makeMonth(profile, targets).weeks[0];
  assert.deepEqual(days(week, 'dinner'), [['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], ['Sat', 'Sun']]);
  assert.deepEqual(week.slots.filter(s => s.kind === 'dinner').map(s => !!s.fixed), [false, true]);
  assert.deepEqual(days(week, 'lunch'), [['Mon'], ['Tue'], ['Wed'], ['Thu', 'Fri', 'Sat', 'Sun']]);
  assert.deepEqual(week.slots.filter(s => s.kind === 'lunch').map(s => !!s.fixed), [true, false, true, false]);
  assert.deepEqual(week.slots.filter(s => s.kind === 'lunch').map(s => s.fill?.label ?? null), ['Lunch out', null, 'Lunch out', null]);
  assert.deepEqual(days(week, 'snack'), [['Mon'], ['Tue'], ['Wed'], ['Thu', 'Fri'], ['Sat'], ['Sun']]);
});

test('makeMonth: doctor mode puts the sodium estimate in the fill', () => {
  const profile = normalizeProfile({ about, sodium: { mode: 'doctor' }, fixedMeals: [satOut] });
  assert.equal(findSlot(makeMonth(profile, targets), 'w1-dinner-4').slot.fill.macros.sodium, 1500);
});


// lunch + dinner, every slot a 950 kcal recipe, Sat dinner out (650)
function fixedPlan(extra = {}) {
  const profile = normalizeProfile({ about, meals: ['lunch', 'dinner'], allergies: ['peanut'], fixedMeals: [{ ...satOut, what: { type: 'out', label: 'Peanut palace' } }], ...extra });
  const plan = makeMonth(profile, targets);
  let n = 0;
  for (const w of plan.weeks) for (const s of w.slots) if (!s.fixed) s.fill = recipe(`r${n++}`, 950, 55);
  return { plan, profile };
}

test('checkWeek: a fixed meal is never empty, a portion or an allergy; it counts in the day totals', () => {
  const { plan, profile } = fixedPlan();
  assert.equal(dayTotals(plan, 0).Sat.kcal, 950 + 650);
  const problems = checkWeek(plan, 0, { targets, profile });
  assert.deepEqual(problems.filter(p => p.slotId === 'w1-dinner-4'), []);
  // under target with a fixed meal: the other meals can fix that, so it's a normal day problem
  assert.deepEqual(problems.map(p => [p.kind, p.message]), [['kcal-day', 'Sat is 300 kcal under'], ['protein-day', 'Sat is 25 g short on protein']]);
});

test('checkWeek: a day over because of its fixed meal is kcal-fixed, and check_week never sends it to fix_week', async () => {
  // dinner out at 1,400 kcal against a 1,023 kcal dinner budget (lunch + dinner): 377 over, all of it the meal out's
  const { plan, profile } = fixedPlan({ fixedMeals: [{ ...satOut, what: { type: 'out', label: 'Peanut palace', kcal: 1400 } }] });
  Object.assign(findSlot(plan, 'w1-lunch-3').slot.fill.macros, { kcal: 877 });   // Fri+Sat lunch, on its budget
  const problems = checkWeek(plan, 0, { targets, profile });
  assert.deepEqual(problems.filter(p => p.day === 'Sat' && /kcal/.test(p.kind)).map(p => [p.kind, p.message]), [['kcal-fixed', 'Sat is 377 kcal over (with your fixed meal)']]);
  const out = await checkWeekNode({ week: 0, targets, profile, plan, phase: 'build' });
  assert.ok(out.plan.weeks[0].warnings.includes('Sat is 377 kcal over (with your fixed meal)'));
  assert.ok(!out.problems.some(p => p.kind === 'kcal-fixed' || (p.day === 'Sat' && p.kind === 'kcal-day')));
});

test('checkWeek: a day over with a fixed meal that is within its budget is a normal, fixable kcal-day (§18.1)', () => {
  // the 650 kcal dinner out is under its budget: the 1,500 kcal lunch is what's over, and a meal swap can fix that
  const { plan, profile } = fixedPlan();
  Object.assign(findSlot(plan, 'w1-lunch-3').slot.fill.macros, { kcal: 1500, protein: 80 });   // Fri+Sat lunch
  const problems = checkWeek(plan, 0, { targets, profile });
  assert.deepEqual(problems.filter(p => p.day === 'Sat').map(p => [p.kind, p.message]), [['kcal-day', 'Sat is 250 kcal over']]);
  // a typed breakfast every day (a fixed meal on every day, under its budget) leaves every over day fixable
  const typed = normalizeProfile({ about, myFoods: [{ name: 'Oats cup', kcal: 300, protein: 10, use: { as: 'meal', kinds: ['breakfast'], days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] } }] });
  const month = makeMonth(typed, targets);
  let n = 0;
  for (const s of month.weeks[0].slots) if (!s.fixed) s.fill = recipe(`t${n++}`, s.kind === 'snack' ? 190 : 900, 40);
  const over = checkWeek(month, 0, { targets, profile: typed }).filter(p => /kcal over/.test(p.message));
  assert.ok(over.length > 0);
  assert.ok(over.every(p => p.kind === 'kcal-day'), JSON.stringify(over));
});

test('checkWeek: unknown sodium counts 0; in doctor mode (a guard) the day says so, otherwise nothing', async () => {
  const { plan, profile } = fixedPlan();
  assert.equal(dayTotals(plan, 0).Sat.sodium, 500);
  const doctor = { ...targets, sodiumMode: 'doctor', sodiumMax: 1500 };
  const problems = checkWeek(plan, 0, { targets: doctor, profile });
  assert.ok(problems.some(p => p.message === 'Sat: sodium not given for Peanut palace'));
  assert.ok(!checkWeek(plan, 0, { targets, profile }).some(p => /sodium not given/.test(p.message)));
  const out = await checkWeekNode({ week: 0, targets: doctor, profile, plan, phase: 'build' });
  assert.ok(!out.problems.some(p => /sodium not given/.test(p.message)));
});


test('slot calls: a fixed slot named by the model is skipped, and gets no search of its own', () => {
  const week = makeMonth(normalizeProfile({ about, fixedMeals: [satOut] }), targets).weeks[0];
  const part = week.slots.filter(s => s.part === 2);
  const { calls, skipped } = checkSlotCalls([call('search_recipes', { slot: 'w1-dinner-4', query: 'steak' }, 'c1'), call('search_recipes', { slot: 'dinner', query: 'tacos' }, 'c2')], part);
  assert.deepEqual(skipped, { c1: 'a fixed meal' });
  assert.ok(!calls.some(c => c.args.slot === 'w1-dinner-4'));
  // "dinner" means the part's one dinner the planner fills
  assert.equal(calls.find(c => c.id === 'c2').args.slot, 'w1-dinner-3');
  assert.deepEqual(checkFixCalls([call('repick', { slot: 'w1-dinner-4', query: 'salad' }, 'f1')], week.slots).skipped, { f1: 'a fixed meal' });
  const review = checkReviewCalls([call('change_meals', { changes: [{ slot: 'w1-dinner-4', ask: 'pizza' }] }, 'r1')], week.slots);
  assert.equal(review.decision, 'unclear');
  assert.deepEqual(review.notes, ['w1-dinner-4: a fixed meal']);
});

test('prompts: fixed meals are listed for context, never as slots to fill, fix or change', () => {
  const profile = normalizeProfile({ about, fixedMeals: [satOut] });
  const plan = makeMonth(profile, targets);
  const fill = fillBlockPrompt({ profile, targets, plan, week: 0, part: 2 })[1].content;
  assert.match(fill, /Fixed: Sat dinner out \(650 kcal, estimate\)/);
  assert.match(fill, /w1-dinner-3/);
  assert.doesNotMatch(fill, /w1-dinner-4/);
  const fix = fixWeekPrompt({ profile, targets, plan, week: 0, problems: [{ message: 'Sat is 300 kcal under', day: 'Sat' }] })[1].content;
  assert.match(fix, /Fixed: Sat dinner out \(650 kcal, estimate\)/);
  assert.doesNotMatch(fix, /w1-dinner-4/);
  const nobu = normalizeProfile({ about, fixedMeals: [{ ...satOut, what: { type: 'out', label: 'Nobu' } }] });
  assert.match(fillBlockPrompt({ profile: nobu, targets, plan: makeMonth(nobu, targets), week: 0, part: 2 })[1].content, /Fixed: Sat Nobu \(650 kcal, estimate\)/);
  const review = reviewPrompt({ plan, week: 0, reply: 'ok' })[1].content;
  assert.match(review, /Fixed: Sat dinner out/);
  assert.doesNotMatch(review, /w1-dinner-4/);
});

test('fill_block: a part with only a fixed meal makes no model call', async () => {
  const profile = normalizeProfile({ about, meals: ['dinner'], fixedMeals: [{ kind: 'dinner', days: ['Sun'] }] });
  const plan = makeMonth(profile, targets);
  const out = await fillBlockNode({ profile, targets, plan, week: 0, part: 3 });
  assert.deepEqual([out.requests, out.plates, out.trace[0].decision], [[], [], 'part 4: nothing to fill']);
});

test('swaps: a fixed meal can\'t be swapped', async () => {
  const { plan } = fixedPlan();
  const runs = makeRuns({ getState: async () => ({ values: { plan, approved: [] } }) });
  assert.deepEqual(await runs.checkSwap('t', 'w1-dinner-4', { recipeId: 'r1' }), { error: 'That meal is fixed: you set it in your preferences.' });
});


test('shopping and prep leave a meal out alone', () => {
  const profile = normalizeProfile({ about, fixedMeals: [satOut] });
  const plan = makeMonth(profile, targets);
  const list = shoppingList(plan, { foods: {}, storage: {} });
  assert.deepEqual([list.monthly, list.staples, list.check, list.weeks.flatMap(w => w.fresh)], [[], [], [], []]);
  assert.deepEqual(planToComponents(plan, 0, profile, {}).components, []);
  assert.equal(recipeCodes(plan).size, 0);
});

test('print: the fixed meal is a fridge cell that says Out, with its own label; its numbers stay in the app', () => {
  const { plan, profile } = fixedPlan();
  const html = renderPrint({ profile, targets, plan, prep: {}, shoppingList: null });
  assert.match(html, /<td class="out"><b class="dish">Out<\/b><span class="dd">Peanut palace<\/span><\/td>/);
  assert.doesNotMatch(html, />650</);
});
