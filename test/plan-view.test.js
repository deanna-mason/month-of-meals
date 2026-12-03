// The plan page's small decisions (public/plan-view.js): what "Also good" offers, when the poll replaces the weeks.
const test = require('node:test');
const assert = require('node:assert/strict');
const { offeredSwapFoods, weeksDiffer } = require('../public/plan-view');

test('offeredSwapFoods: a typed swap food the person didn\'t like isn\'t offered again', () => {
  const swapFoods = [{ id: 'f-bar', name: 'Bar', kinds: ['lunch'] }, { id: 'f-wrap', name: 'Wrap', kinds: ['lunch', 'dinner'] }, { id: 'f-oats', name: 'Oats', kinds: ['breakfast'] }];
  const slot = { kind: 'lunch' };
  const fill = { type: 'recipe', recipeId: 'r1' };
  assert.deepEqual(offeredSwapFoods(swapFoods, slot, fill, { recipes: [], foods: [] }).map(x => x.id), ['f-bar', 'f-wrap']);
  assert.deepEqual(offeredSwapFoods(swapFoods, slot, fill, { recipes: [], foods: [{ key: 'food:f-bar', name: 'Bar' }] }).map(x => x.id), ['f-wrap']);
  assert.deepEqual(offeredSwapFoods(swapFoods, slot, { type: 'food', foodId: 'f-wrap' }, null).map(x => x.id), ['f-bar']);
});

test('weeksDiffer: a rebuild with the same number of weeks but new meals is a difference', () => {
  const old = [{ index: 0, slots: [{ id: 'w1-lunch-1', fill: { recipeId: 'a' } }] }];
  const rebuilt = [{ index: 0, slots: [{ id: 'w1-lunch-1', fill: { recipeId: 'b' } }] }];
  assert.equal(weeksDiffer(old, rebuilt), true);
  assert.equal(weeksDiffer(old, structuredClone(old)), false);
  assert.equal(weeksDiffer([], old), true);
  assert.equal(weeksDiffer(old, undefined), false);
});

// ---- the Build step and the shared event handling ----
const pv = require('../public/plan-view');
const tips = require('../public/tips');
const month = require('../test/fixtures/plan-month.json');
const clone = x => JSON.parse(JSON.stringify(x));
const blank = w => ({ ...clone(w), slots: w.slots.map(s => ({ ...clone(s), fill: s.fixed ? clone(s.fill) : null })) });

test('stepWords: the status word for a node, null for one it has no words for', () => {
  assert.equal(pv.stepWords('fill_block'), 'Picking meals…');
  assert.equal(pv.stepWords('rebuild_weeks'), 'Rebuilding the weeks you haven\'t approved…');
  assert.equal(pv.stepWords('nope'), null);
});

test('builtCount: a week counts once every slot has a fill (a blank or rebuilding week does not)', () => {
  const [a, b, c] = month.plan.weeks;
  assert.equal(pv.builtCount([a, b, blank(c)]), 2);
  assert.equal(pv.builtCount([a, null, undefined]), 1);
  assert.equal(pv.builtCount([]), 0);
});

test('resumeStep: saved first, then done, failed, asking, building', () => {
  const base = { weeks: month.plan.weeks, approved: [], waitingFor: null, failed: false, done: false };
  // a saved plan says waitingFor null and week 0 always: done -> print, else read-only week 1
  assert.equal(pv.resumeStep({ ...base, saved: true, done: true, approved: [0, 1, 2, 3] }), 'print');
  assert.equal(pv.resumeStep({ ...base, saved: true, week: 0, approved: [0] }), 'review-1');
  assert.equal(pv.resumeStep({ ...base, done: true }), 'print');
  assert.equal(pv.resumeStep({ ...base, failed: true }), 'build');
  assert.equal(pv.resumeStep({ ...base, waitingFor: { kind: 'review', week: 2 } }), 'review-3');
  assert.equal(pv.resumeStep({ ...base, running: true }), 'build');
});

test('fromStatus: the plan as the screens keep it, with the question carrying its week', () => {
  const s = { threadId: 'p1', weeks: month.plan.weeks, approved: [0], waitingFor: { id: 'q', kind: 'review', week: 1, warnings: [] }, failed: false, done: false, prep: { 0: 'ready' }, swaps: {}, changes: {}, swapFoods: [], dislikes: { recipes: [], foods: [] }, targets: month.targets, profile: month.profile };
  const p = pv.fromStatus(s, 3);
  assert.equal(p.id, 'p1');
  assert.equal(p.count, 4);
  assert.equal(p.question.week, 1);
  assert.equal(p.question.plan, month.plan.weeks[1]);
  assert.equal(p.saved, false);
  assert.equal(p.failed, null);
  // first-step status: no weeks yet, so the count is the settings'
  assert.equal(pv.fromStatus({ threadId: 'p2', weeks: [], approved: [] }, 3).count, 3);
  assert.equal(pv.fromStatus({ threadId: 'p3', weeks: [], approved: [], failed: true }, 3).failed, 'A step didn\'t finish.');
  assert.equal(pv.fromStatus({ ...s, saved: true }, 3).saved, true);
});

test('rebuiltPlan: approved weeks stay, the others empty, the count follows the server, swaps and notes go', () => {
  const s = { weeks: month.plan.weeks.slice(0, 3), approved: [0], swaps: { 'w2-lunch-1': { recipeId: 'x' } }, changes: {}, swapFoods: [{ id: 'f' }], dislikes: { recipes: [{ recipeId: 'r' }], foods: [] } };
  const p = pv.rebuiltPlan(s);
  assert.equal(p.count, 3);
  assert.deepEqual(p.weeks.map(Boolean), [true, false, false]);
  assert.deepEqual(p.approved, [0]);
  assert.deepEqual(p.swaps, s.swaps);
  assert.deepEqual(p.notes, {});
  assert.deepEqual(p.swapFoods, [{ id: 'f' }]);
  assert.equal(p.question, null);
  // new targets come with new settings; a status without them leaves the page's alone
  assert.equal('targets' in p, false);
  assert.deepEqual(pv.rebuiltPlan({ ...s, targets: { kcal: 1900, protein: 128 } }).targets, { kcal: 1900, protein: 128 });
});

test('dropApplied: a week\'s swaps the plan now has go; other weeks\' and ones not in stay', () => {
  const w = clone(month.plan.weeks[0]);
  const slot = w.slots.find(s => s.fill?.type === 'recipe');
  const swaps = {
    [slot.id]: { recipeId: slot.fill.recipeId },
    [`${slot.id.replace(/-\d+$/, '')}-99`]: { recipeId: 'not-in' },
    'w2-lunch-1': { recipeId: slot.fill.recipeId }
  };
  assert.deepEqual(Object.keys(pv.dropApplied(swaps, 0, w)).sort(), [`${slot.id.replace(/-\d+$/, '')}-99`, 'w2-lunch-1'].sort());
  assert.deepEqual(pv.dropApplied({ 'w1-dinner-1': { ask: 'x' }, 'w2-dinner-1': { snack: true } }, 0, w, { all: true }), { 'w2-dinner-1': { snack: true } });
});

test('finishing: prep and shopping steps after the last approval', () => {
  assert.equal(pv.finishing('start_prep', 4, 4), true);
  assert.equal(pv.finishing('shopping', 2, 2), true);
  assert.equal(pv.finishing('start_prep', 1, 4), false);
  assert.equal(pv.finishing('fill_block', 4, 4), false);
});

test('tip labels: kind words, plus "it\'s in your plan" when its food is', () => {
  const tip = tips.TIPS.find(t => t.food === 'garlic');
  assert.equal(pv.tipKind(tip, new Set(), tips.KIND_LABELS), tip.kind === 'prep' ? 'Prep tip' : tips.KIND_LABELS[tip.kind]);
  assert.equal(pv.tipKind({ kind: 'history', food: 'garlic' }, new Set(['garlic']), tips.KIND_LABELS), 'Food history · it\'s in your plan');
  assert.equal(pv.tipKind({ kind: 'swap', food: 'x' }, null, tips.KIND_LABELS), 'Swap');
  assert.equal(pv.foodLabel('bell-pepper'), 'Bell pepper');
  assert.equal(pv.foodLabel('cornstarch-labeled'), 'Cornstarch');
});

test('planCardTurn: every 4th turn once a week has landed', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 8].map(n => pv.planCardTurn(n, 1)), [false, false, false, true, false, true]);
  assert.equal(pv.planCardTurn(4, 0), false);
});

test('picksFrom: the meals in a pick_recipes or build_plate trace line, as slot fills', () => {
  const live = 'w1-lunch-1: Make-Ahead Chicken-Feta Meatballs With Chive Yogurt And Carrots (jev) | w1-dinner-1: Mediterranean Pan-Roasted Salmon (llm) | JEV 160 ms';
  assert.deepEqual(pv.picksFrom('pick_recipes', live), [
    { slotId: 'w1-lunch-1', kind: 'lunch', fill: { type: 'recipe', title: 'Make-Ahead Chicken-Feta Meatballs With Chive Yogurt And Carrots' } },
    { slotId: 'w1-dinner-1', kind: 'dinner', fill: { type: 'recipe', title: 'Mediterranean Pan-Roasted Salmon' } }
  ]);
  assert.deepEqual(pv.picksFrom('build_plate', 'w2-breakfast-1: 150 g Yogurt, Greek, plain + 40 g Cereals, oats (fits)'), [
    { slotId: 'w2-breakfast-1', kind: 'breakfast', fill: { type: 'plate', items: [{ name: 'Yogurt, Greek, plain' }, { name: 'Cereals, oats' }] } }
  ]);
  assert.deepEqual(pv.picksFrom('build_plate', 'no plates'), []);
  assert.deepEqual(pv.picksFrom('pick_recipes', null), []);
  assert.deepEqual(pv.picksFrom('fill_block', 'w1-lunch-3 search_recipes'), []);
  assert.deepEqual(pv.picksFrom('pick_recipes', 'w1-lunch-3: nothing fit'), []);
});

// ---- Review: the week grid, the dish panel, the reply and the sodium question ----
const wv = require('../public/week-view');
const short = require('../test/fixtures/plan-short.json');
const cards = require('../lib/pages/cards');
const days = require('../lib/plan/days');

test('review grid on the fixtures: rows in order, snack last, cells placed by days; no breakfast row in short', () => {
  for (const fx of [month, short]) {
    const week = fx.plan.weeks[0];
    const rows = wv.weekGrid(week, fx.profile.meals);
    assert.deepEqual(rows.map(r => r.label), fx === short ? ['Lunch', 'Dinner', 'Snack'] : ['Breakfast', 'Lunch', 'Dinner', 'Snack']);
    const cells = rows.flatMap(r => r.cells).filter(c => c.slotId);
    assert.equal(cells.length, week.slots.length);
    for (const c of cells) {
      const slot = week.slots.find(s => s.id === c.slotId);
      assert.equal(c.day, slot.days[0]);
      assert.equal(c.span, slot.days.length);
    }
  }
  // month week 1 lunch: Mon+Tue, Wed+Thu, Fri+Sat, Sun
  const lunch = wv.weekGrid(month.plan.weeks[0], month.profile.meals).find(r => r.kind === 'lunch');
  assert.deepEqual(lunch.cells.map(c => [c.day, c.span]), [['Mon', 2], ['Wed', 2], ['Fri', 2], ['Sun', 1]]);
});

test('review grid: a fixed meal splits a pair (Fri alone, Sat out)', () => {
  const week = { slots: [
    { id: 'w1-dinner-1', kind: 'dinner', days: ['Mon', 'Tue'], fill: null },
    { id: 'w1-dinner-2', kind: 'dinner', days: ['Wed', 'Thu'], fill: null },
    { id: 'w1-dinner-3', kind: 'dinner', days: ['Fri'], fill: null },
    { id: 'w1-dinner-4', kind: 'dinner', days: ['Sat'], fixed: true, fill: { type: 'out', label: 'Dinner out', estimate: true, macros: { kcal: 650, protein: 30, carbs: 0, fat: 0, fiber: 0, sodium: null } } },
    { id: 'w1-dinner-5', kind: 'dinner', days: ['Sun'], fill: null }
  ] };
  const [row] = wv.weekGrid(week, ['dinner']);
  assert.deepEqual(row.cells.map(c => [c.slotId, c.span]), [['w1-dinner-1', 2], ['w1-dinner-2', 2], ['w1-dinner-3', 1], ['w1-dinner-4', 1], ['w1-dinner-5', 1]]);
});

test('cellText: picking, out (estimate, macros.kcal), typed food (its own name), recipe and plate', () => {
  const slots = month.plan.weeks[0].slots;
  assert.deepEqual(pv.cellText(null), { name: 'Picking…', cal: null, tag: null, sub: '' });
  const out = slots.find(s => s.fill?.type === 'out');
  assert.deepEqual(pv.cellText(out.fill), { name: 'Dinner out', cal: '650 cal', tag: 'estimate', sub: '650 cal · estimate' });
  const food = slots.find(s => s.fill?.type === 'food');
  assert.deepEqual(pv.cellText(food.fill), { name: 'Oikos Triple Zero + Grape-Nuts', cal: '330 cal', tag: 'your food · label numbers', sub: '330 cal · your food · label numbers' });
  const recipe = slots.find(s => s.fill?.type === 'recipe');
  assert.deepEqual(pv.cellText(recipe.fill), { name: wv.shortName(recipe.fill), cal: `${Math.round(recipe.fill.macros.kcal)} cal`, tag: null, sub: `${Math.round(recipe.fill.macros.kcal)} cal` });
  const plate = slots.find(s => s.fill?.type === 'plate');
  assert.equal(pv.cellText(plate.fill).name, wv.shortName(plate.fill));
  assert.equal(pv.cellText({ type: 'out', label: 'Lunch out', macros: { kcal: 1234.4 } }).cal, '1,234 cal');
});

test('day totals equal the sum of fill.macros on each day, with queued swaps standing in', () => {
  const week = month.plan.weeks[1];
  const dinner = week.slots.find(s => s.kind === 'dinner' && s.days.includes('Wed') && s.fill.type === 'recipe');
  const swaps = { [dinner.id]: { recipeId: 'x', fill: { type: 'recipe', macros: { kcal: 10, protein: 1 } } } };
  const totals = wv.dayTotals(week, swaps);
  for (const t of totals) {
    const on = week.slots.filter(s => s.days.includes(t.day));
    const sum = k => Math.round(on.reduce((a, s) => a + ((swaps[s.id]?.fill || s.fill).macros[k] || 0), 0));
    assert.deepEqual(t, { day: t.day, kcal: sum('kcal'), protein: sum('protein') });
  }
});

test('sodiumText: missing sodium is "not given", never 0', () => {
  assert.equal(wv.sodiumText(null), 'not given');
  assert.equal(wv.sodiumText(undefined), 'not given');
});

test('alsoGoodOffered (review): drops recipes used elsewhere in the plan and disliked ones', () => {
  const weeks = clone(month.plan.weeks);
  const slot = weeks[0].slots.find(s => s.fill?.type === 'recipe' && (s.fill.alsoGood || []).length >= 2);
  const [a, b, ...rest] = slot.fill.alsoGood;
  weeks[2].slots.find(s => s.fill?.type === 'recipe').fill.recipeId = a.recipeId;
  const out = wv.alsoGoodOffered(slot, slot.fill, { weeks, swaps: {} }, { recipes: [{ recipeId: b.recipeId }], foods: [] }, []);
  const ids = out.map(o => o.recipeId);
  assert.ok(!ids.includes(a.recipeId) && !ids.includes(b.recipeId));
  assert.deepEqual(ids, rest.map(r => r.recipeId).filter(id => !weeks.some(w => w.slots.some(s => s.fill?.recipeId === id))));
});

test('daysText and slotHeading match the printed cards ("Dinner · Mon and Tue")', () => {
  for (const d of [['Mon'], ['Mon', 'Tue'], ['Mon', 'Tue', 'Wed'], ['Mon', 'Wed', 'Fri'], ['Mon', 'Tue', 'Thu', 'Fri', 'Sat'], days.PARTS.flat()]) {
    assert.equal(pv.daysText(d), cards.daysText(d), d.join());
  }
  assert.equal(pv.slotHeading({ kind: 'dinner', days: ['Mon', 'Tue'] }), 'Dinner · Mon and Tue');
  assert.equal(pv.slotHeading({ kind: 'breakfast', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] }), 'Breakfast · Mon–Fri');
});

test('themesLine: the week\'s cuisines, capitalized, null themes skipped, each once', () => {
  assert.equal(pv.themesLine(month.plan.weeks[0]), 'Mediterranean · Mexican · Japanese · Indian');
  assert.equal(pv.themesLine({ themes: ['thai', null, 'thai', 'middle-eastern'] }), 'Thai · Middle Eastern');
  assert.equal(pv.themesLine({ themes: ['middle_eastern', 'Middle Eastern'] }), 'Middle Eastern'); // the model sometimes writes ids with _
  assert.equal(pv.themesLine({ themes: [null] }), '');
  assert.equal(pv.themesLine(null), '');
});

test('weekWarnings: the question\'s warnings for the week asked about, else the week\'s; "kcal" says "cal"', () => {
  const week = month.plan.weeks[0];
  assert.deepEqual(pv.weekWarnings({ question: null }, week), ['Sat is 225 cal over', 'Sat is 39 g short on protein']);
  assert.deepEqual(pv.weekWarnings({ question: { kind: 'review', week: 0, warnings: ['Mon is 5 kcal over'] } }, week), ['Mon is 5 cal over']);
  assert.equal(pv.weekWarnings({ question: { kind: 'review', week: 1, warnings: ['x'] } }, week).length, 2);
  assert.deepEqual(pv.weekWarnings({ question: null }, null), []);
});

test('reviewMode: saved, done, the sodium question, asking, another week waiting, approved, building', () => {
  const p = { saved: false, done: false, question: null, approved: [] };
  assert.equal(pv.reviewMode({ ...p, saved: true, done: false }, 0), 'saved');
  assert.equal(pv.reviewMode({ ...p, done: true }, 0), 'done');
  assert.equal(pv.reviewMode({ ...p, question: { kind: 'sodium', week: 1 } }, 1), 'sodium');
  assert.equal(pv.reviewMode({ ...p, question: { kind: 'review', week: 1 } }, 1), 'asking');
  assert.equal(pv.reviewMode({ ...p, question: { kind: 'review', week: 1 } }, 0), 'other-week');
  assert.equal(pv.reviewMode({ ...p, approved: [0] }, 0), 'approved');
  assert.equal(pv.reviewMode(p, 2), 'building');
});

test('replyIdeas: the old page\'s three suggestions, naming real meals of the week', () => {
  assert.deepEqual(pv.replyIdeas(month.plan.weeks[0]), [
    'Swap Wed+Thu lunch for something lighter',
    'A different protein for Mon dinner',
    'Make Sun dinner quicker'
  ]);
  assert.deepEqual(pv.replyIdeas({ slots: [{ kind: 'dinner', days: ['Mon'] }] }), ['A different protein for Mon dinner']);
  // the same labels as the server's (lib/plan/days.js slotLabel), so the reply reads like its warnings
  const lunch = month.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-2');
  assert.equal(pv.replyIdeas(month.plan.weeks[0])[0], `Swap ${days.slotLabel(lunch)} for something lighter`);
});

test('approveLabel and the approve reply', () => {
  assert.equal(pv.approveLabel(0, 4), 'Looks good, next week');
  assert.equal(pv.approveLabel(3, 4), 'Looks good, finish');
  assert.equal(pv.approveLabel(0, 1), 'Looks good, finish');
  assert.equal(pv.APPROVE_TEXT, 'Looks good, approve this week.');
});

test('mealFacts: cal · protein · minutes (when effort has them); sodium only in doctor mode', () => {
  const recipe = month.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-1').fill;
  assert.equal(pv.mealFacts(recipe), '466 cal · 37 g protein · 40 min');
  assert.equal(pv.mealFacts(recipe, { doctor: true }), '466 cal · 37 g protein · 40 min · 589 mg sodium');
  assert.equal(pv.mealFacts({ ...recipe, effort: 'Quick, one pan' }), '466 cal · 37 g protein');
  const out = month.plan.weeks[0].slots.find(s => s.fill?.type === 'out').fill;
  assert.equal(pv.mealFacts(out, { doctor: true }), '650 cal · 30 g protein · sodium not given · estimate');
  const food = month.plan.weeks[0].slots.find(s => s.fill?.type === 'food').fill;
  assert.equal(pv.mealFacts(food), '330 cal · 28 g protein · your numbers');
});

test('foodList: a plate\'s foods and a typed food\'s servings, with amounts', () => {
  const plate = month.plan.weeks[0].slots.find(s => s.fill?.type === 'plate').fill;
  const list = pv.foodList(plate);
  assert.equal(list.length, plate.items.length);
  assert.deepEqual(list[0], { amount: `${Math.round(plate.items[0].grams)} g`, name: wv.plainFood(plate.items[0].name) });
  assert.deepEqual(pv.foodList({ type: 'food', name: 'Oats', serving: '1 bowl', servings: 2 }), [{ amount: '2 × 1 bowl', name: 'Oats' }]);
  assert.deepEqual(pv.foodList({ type: 'recipe' }), []);
});

test('shownFill and findSlot: a queued swap\'s fill is the meal shown', () => {
  const weeks = month.plan.weeks;
  const found = pv.findSlot(weeks, 'w2-lunch-1');
  assert.equal(found.week, 1);
  assert.equal(found.slot.id, 'w2-lunch-1');
  assert.equal(pv.findSlot([null, ...weeks], 'nope'), null);
  const fill = { type: 'recipe', title: 'X' };
  assert.equal(pv.shownFill({ 'w2-lunch-1': { recipeId: 'x', fill } }, found.slot), fill);
  assert.equal(pv.shownFill({}, found.slot), found.slot.fill);
});

test('isUndo: picking the meal the slot has now (while a swap is queued) undoes the swap', () => {
  assert.equal(pv.isUndo({ recipeId: 'r1' }, { type: 'recipe', recipeId: 'r1' }), true);
  assert.equal(pv.isUndo({ recipeId: 'r2' }, { type: 'recipe', recipeId: 'r1' }), false);
  assert.equal(pv.isUndo({ foodId: 'f1' }, { type: 'food', foodId: 'f1' }), true);
  assert.equal(pv.isUndo({ foodId: 'f1' }, { type: 'recipe', recipeId: 'f1' }), false);
  assert.equal(pv.isUndo({ recipeId: 'r1' }, null), false);
});

test('swapOutcome: events, queued (202), done (200), or an error line (409 asks for the current question)', () => {
  assert.deepEqual(pv.swapOutcome({ ok: true, status: 200, stream: {} }), { kind: 'stream' });
  assert.deepEqual(pv.swapOutcome({ ok: true, status: 202, data: { slotId: 's', fill: { title: 'X' } } }), { kind: 'queued', fill: { title: 'X' } });
  const plan = { index: 0, slots: [] };
  assert.deepEqual(pv.swapOutcome({ ok: true, status: 200, data: { week: 0, plan, fill: {}, message: 'Swapped: 1 kcal' } }), { kind: 'done', week: 0, plan, message: 'Swapped: 1 cal' });
  assert.deepEqual(pv.swapOutcome({ ok: false, status: 400, data: { error: 'Used elsewhere' } }), { kind: 'error', error: 'Used elsewhere', recheck: false });
  assert.deepEqual(pv.swapOutcome({ ok: false, status: 409, data: { error: 'Busy' } }), { kind: 'error', error: 'Busy', recheck: true });
  assert.equal(pv.swapOutcome({ ok: false, status: 0, data: null }).error, 'That didn\'t go through. Try again in a moment.');
});

test('afterNote: comparing the meal before and after an update', () => {
  const a = { type: 'recipe', title: 'Chicken Tikka Masala' };
  const b = { type: 'recipe', title: 'Salmon Rice Bowl With Greens' };
  assert.equal(pv.afterNote('swap', a, b), `Swapped in ${wv.longName(b)}.`);
  assert.equal(pv.afterNote('swap', a, a), 'The week came back without the swap.');
  assert.equal(pv.afterNote('dislike', a, b), `Noted: ${wv.longName(a)} won't be planned again. Swapped in ${wv.longName(b)}.`);
  assert.equal(pv.afterNote('dislike', a, a), `Noted: ${wv.longName(a)} won't be planned again.`);
  assert.equal(pv.queuedLine(1), 'Will be swapped in when week 2 is reviewed');
});

test('softBreaks: a soft hyphen in the middle of a long word only', () => {
  assert.equal(pv.softBreaks('Mediterranean Chicken'), 'Mediter\u00ADranean Chicken');
  assert.equal(pv.softBreaks('Chicken Thighs'), 'Chicken Thighs');
  assert.equal(pv.softBreaks(null), '');
  // between two consonants near the middle, never inside a sound that starts a syllable (bl, gr, st, ch…);
  // a tie goes to double letters; a word with no good place gets no soft hyphen at all
  const shy = w => pv.softBreaks(w).replace('\u00AD', '-');
  const want = {
    Mediterranean: 'Mediter-ranean', 'Greek yogurt and blueberries': 'Greek yogurt and blueber-ries', strawberries: 'straw-berries',
    cranberries: 'cranber-ries', pappardelle: 'pappar-delle', breadcrumbs: 'bread-crumbs', breadsticks: 'bread-sticks',
    sweetbreads: 'sweet-breads', Worcestershire: 'Worcester-shire', scrumptious: 'scrump-tious', worthington: 'wor-thington',
    griddlecakes: 'griddlecakes', periwinkles: 'periwinkles', cheeseburger: 'cheeseburger',
    // no good place: left whole (the cell wraps it if it must)
    vinaigrette: 'vinaigrette', cauliflower: 'cauliflower', pomegranate: 'pomegranate', microgreens: 'microgreens',
    unsweetened: 'unsweetened', chimichurri: 'chimichurri'
  };
  for (const [w, out] of Object.entries(want)) assert.equal(shy(w), out, w);
});

test('softBreaks (LOOK1): a fixed break for known compound words, original case kept; others unchanged', () => {
  const S = '\u00AD';
  const want = {
    horseradish: `horse${S}radish`, multigrains: `multi${S}grains`, interchangeable: `inter${S}changeable`, pumpkinseed: `pumpkin${S}seed`,
    misshomemade: `miss${S}homemade`, cucumbercream: `cucumber${S}cream`, skinnytaste: `skinny${S}taste`, broccoflower: `brocco${S}flower`,
    cheeseburgers: `cheese${S}burgers`, macquechoux: `macque${S}choux`, ladyfingers: `lady${S}fingers`, tortaburgers: `torta${S}burgers`,
    veggiecakes: `veggie${S}cakes`, johnnycakes: `johnny${S}cakes`, rhodeisland: `rhode${S}island`
  };
  for (const [w, out] of Object.entries(want)) {
    assert.equal(pv.softBreaks(w), out, w);
    assert.equal(pv.softBreaks(w.toUpperCase()), out.toUpperCase(), w);
  }
  assert.equal(pv.softBreaks('Horseradish'), `Horse${S}radish`);
  assert.equal(pv.softBreaks('Creamy Horseradish Dip'), `Creamy Horse${S}radish Dip`);
  for (const w of ['constructor', 'valueOf', 'toString', 'hasOwnProperty']) assert.doesNotMatch(pv.softBreaks(w), /\u00AD.*undefined|^function/, w);
  assert.equal(pv.softBreaks('constructor'), pv.softBreaks('constructor'));
  assert.ok(!pv.softBreaks('constructor').includes('function'));
  assert.equal(pv.softBreaks('Mediterranean strawberries'), `Mediter${S}ranean straw${S}berries`);
});

test('failedText: the server\'s words when the status has them, else the plain line', () => {
  assert.equal(pv.failedText({ failed: true }), 'A step didn\'t finish.');
  assert.equal(pv.failedText({ failed: true, error: 'Atlas is down (900 kcal).' }), 'Atlas is down (900 cal).');
  assert.equal(pv.failedText({ failed: 'Model timed out.' }), 'Model timed out.');
  assert.equal(pv.failedText({ failed: false }), null);
  assert.equal(pv.fromStatus({ threadId: 'p', weeks: [], approved: [], failed: true, error: 'Model timed out.' }, 2).failed, 'Model timed out.');
});

test('shelfWeeks: each meal once per week; the newest week in full; older weeks fold with 5 small drawings', () => {
  const d = (week, slotId, dish, title) => ({ slotId, week, dish, title, landed: true });
  const dishes = [
    d(0, 'w1-lunch-1', 'bowl', 'Chicken bowl'), d(0, 'w1-lunch-2', 'bowl', 'Chicken bowl'),
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((x, i) => d(0, `w1-dinner-${i + 1}`, `dish-${x}`, `Dinner ${x}`)),
    d(1, 'w2-lunch-1', 'bowl', 'Chicken bowl'), d(1, 'w2-lunch-2', 'bowl', 'Chicken bowl'), d(1, 'w2-dinner-1', 'pasta', 'Pasta'),
    { ...d(1, 'w2-dinner-2', 'plate', 'Chicken bowl'), recipeId: 'r-bowl' }
  ];
  for (const x of dishes) if (x.title === 'Chicken bowl' && !x.recipeId) x.recipeId = 'r-bowl';
  const out = pv.shelfWeeks(dishes);
  assert.deepEqual(out.map(w => w.week), [1, 0]);
  // newest week: full, each meal once (the first slot kept, so "Didn't like it" has a slot to send)
  assert.equal(out[0].folded, false);
  assert.deepEqual(out[0].dishes.map(x => x.slotId), ['w2-lunch-1', 'w2-dinner-1']);
  // older week: folded, its count is meals (not slots), and up to 5 small drawings
  assert.equal(out[1].folded, true);
  assert.equal(out[1].dishes.length, 7);
  assert.equal(out[1].summary, 'Week 1 · 7 meals');
  assert.deepEqual(out[1].preview, ['bowl', 'dish-a', 'dish-b', 'dish-c', 'dish-d']);
  assert.equal(pv.shelfWeeks([d(0, 'w1-lunch-1', 'bowl', 'Bowl')])[0].summary, 'Week 1 · 1 meal');
  assert.deepEqual(pv.shelfWeeks([]), []);
});

test('shelfWeeks: grouped by what the fill is: two recipes with one short title stay two, a repeated recipe one', () => {
  const d = (slotId, dish, title, ids) => ({ slotId, week: 0, dish, title, landed: true, ...ids });
  const out = pv.shelfWeeks([
    d('w1-dinner-1', 'salmon', 'Grilled Salmon', { recipeId: 'r1' }),
    d('w1-dinner-2', 'salmon', 'Grilled Salmon', { recipeId: 'r2' }),
    d('w1-dinner-3', 'salmon', 'Grilled Salmon', { recipeId: 'r1' }),
    // "Chicken" as a recipe and as a snack plate (no ids: its drawing and title)
    d('w1-lunch-1', 'chicken', 'Chicken', { recipeId: 'r3' }),
    d('w1-snack-1', 'plate', 'Chicken', {}),
    d('w1-snack-2', 'plate', 'Chicken', {}),
    d('w1-breakfast-1', 'bar', 'Bar', { foodId: 'f1' }),
    d('w1-breakfast-2', 'bar', 'Bar', { foodId: 'f1' })
  ]);
  assert.deepEqual(out[0].dishes.map(x => x.slotId), ['w1-dinner-1', 'w1-dinner-2', 'w1-lunch-1', 'w1-snack-1', 'w1-breakfast-1']);
});

test('swapOutcome: a finished plan\'s 200 with plan null is still done (the week stays as it is)', () => {
  assert.deepEqual(pv.swapOutcome({ ok: true, status: 200, data: { slotId: 's', week: 2, plan: null, fill: {}, message: 'Swapped.' } }), { kind: 'done', week: 2, plan: null, message: 'Swapped.' });
});

test('weekWarnings: a server warning starts with a capital', () => {
  // (the anchor line is hidden from the warnings: anchorNotes says it instead)
  assert.deepEqual(pv.weekWarnings({ question: null }, { index: 0, warnings: ["chicken thighs isn't used this week", 'sat is 5 kcal over'] }), ['Sat is 5 cal over']);
});

test('cellText sub line: cal first, then whose numbers', () => {
  assert.equal(pv.cellText({ type: 'out', label: 'Dinner out', macros: { kcal: 650 } }).sub, '650 cal · estimate');
  assert.equal(pv.cellText({ type: 'food', name: 'Oats', macros: { kcal: 330 } }).sub, '330 cal · your food · label numbers');
  assert.equal(pv.cellText({ type: 'recipe', title: 'Soba Salad', macros: { kcal: 428 } }).sub, '428 cal');
  assert.equal(pv.cellText(null).sub, '');
});

test('afterRecheck: Print only when the plan just finished; an already finished plan stays with its amber line', () => {
  const q = { id: 'q1', kind: 'review', week: 1 };
  const s = { done: false, failed: false, waitingFor: null };
  assert.deepEqual(pv.afterRecheck({ done: false, question: q }, { ...s, done: true }, 1), { go: 'print', flash: false });
  assert.deepEqual(pv.afterRecheck({ done: true, question: null }, { ...s, done: true }, 3), { go: null, flash: false });
  assert.deepEqual(pv.afterRecheck({ done: false, question: q }, { ...s, failed: true }, 1), { go: 'build', flash: false });
  // the same question: no "already answered"
  assert.deepEqual(pv.afterRecheck({ done: false, question: q }, { ...s, waitingFor: { ...q } }, 1), { go: null, flash: false });
  assert.deepEqual(pv.afterRecheck({ done: false, question: q }, { ...s, waitingFor: { id: 'q2', kind: 'review', week: 2 } }, 1), { go: 'review-3', flash: true });
  assert.deepEqual(pv.afterRecheck({ done: false, question: null }, s, 1), { go: null, flash: false });
});

test('undoGone: only "no swap waiting" 404 means the swap is already gone', () => {
  assert.equal(pv.undoGone({ ok: true, status: 200 }), true);
  assert.equal(pv.undoGone({ ok: false, status: 404, data: { error: 'No swap waiting for that meal.' } }), true);
  assert.equal(pv.undoGone({ ok: false, status: 404, data: { error: 'No plan with that id.' } }), false);
  assert.equal(pv.undoGone({ ok: false, status: 0, data: null }), false);
});

test('cardKey: a reply that changes the portion or the days makes a new recipe card', () => {
  const slot = { id: 'w1-lunch-1', days: ['Mon', 'Tue'] };
  const fill = { recipeId: 'r1', portion: 1 };
  const k = pv.cardKey('p', slot, fill);
  assert.equal(pv.cardKey('p', slot, { ...fill }), k);
  assert.notEqual(pv.cardKey('p', slot, { ...fill, portion: 1.25 }), k);
  assert.notEqual(pv.cardKey('p', { ...slot, days: ['Mon'] }, fill), k);
  assert.notEqual(pv.cardKey('p', slot, { ...fill, recipeId: 'r2' }), k);
});

// ---- edit mode ----

test('canEdit: a plan being built or reviewed, not a finished, finishing or saved one', () => {
  const p = over => ({ id: 'p1', count: 4, approved: [0], done: false, saved: false, finishing: false, ...over });
  assert.equal(pv.canEdit(p()), true);
  assert.equal(pv.canEdit(p({ failed: 'A step didn\'t finish.' })), true);
  assert.equal(pv.canEdit(p({ id: null })), false);
  assert.equal(pv.canEdit(p({ done: true })), false);
  assert.equal(pv.canEdit(p({ saved: true })), false);
  assert.equal(pv.canEdit(p({ finishing: true })), false);
  assert.equal(pv.canEdit(p({ approved: [0, 1, 2, 3] })), false);
  assert.equal(pv.canEdit(null), false);
});

test('editBlock: the sodium question waiting stops the save', () => {
  assert.equal(pv.editBlock({ question: { kind: 'sodium', week: 1 } }), 'Answer the sodium question first.');
  assert.equal(pv.editBlock({ question: { kind: 'review', week: 1 } }), null);
  assert.equal(pv.editBlock({ question: null }), null);
});

test('editNote: what saving does, and the approved weeks', () => {
  assert.equal(pv.editNote(0), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there.');
  assert.equal(pv.editNote(1), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there. Week 1 stays as it is, approved with your earlier settings.');
  assert.equal(pv.editNote(2), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there. Weeks 1 and 2 stay as they are, approved with your earlier settings.');
  assert.equal(pv.editNote(3), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there. Weeks 1, 2 and 3 stay as they are, approved with your earlier settings.');
});

test('editOutcome: events, saved for later, a fix to make, or an amber line', () => {
  assert.deepEqual(pv.editOutcome({ ok: true, status: 200, stream: {} }), { kind: 'stream' });
  assert.deepEqual(pv.editOutcome({ ok: true, status: 202, data: { message: 'Applies when your weeks are ready' } }),
    { kind: 'queued', note: 'Your settings are saved. They apply when your weeks are ready.' });
  assert.deepEqual(pv.editOutcome({ ok: true, status: 202, data: { message: 'Applies when your weeks are ready (press Try again first)' } }),
    { kind: 'queued', note: 'Your settings are saved. They apply when your weeks are ready (press Try again first).' });
  const details = ['about.age: Too small: expected number to be >=18'];
  assert.deepEqual(pv.editOutcome({ ok: false, status: 400, data: { error: 'Some answers need a fix.', details } }), { kind: 'invalid', details });
  assert.deepEqual(pv.editOutcome({ ok: false, status: 400, data: { error: 'You\'ve approved 2 weeks, so the plan can\'t be shorter than that.' } }),
    { kind: 'error', error: 'You\'ve approved 2 weeks, so the plan can\'t be shorter than that.', recheck: false });
  assert.deepEqual(pv.editOutcome({ ok: false, status: 409, data: { error: 'Answer the sodium question first.' } }),
    { kind: 'error', error: 'Answer the sodium question first.', recheck: true });
  // the last week's reply is running: wait for it (it may be a change, not an approval)
  assert.deepEqual(pv.editOutcome({ ok: false, status: 409, data: { error: 'This plan is finishing. Start a new plan with these preferences.' } }),
    { kind: 'error', error: 'Wait for this reply to finish, then save again.', recheck: true, finishing: true });
  assert.deepEqual(pv.editOutcome({ ok: false, status: 0, data: { error: 'The planner isn\'t answering. Is the server running?' } }),
    { kind: 'error', error: 'The planner isn\'t answering. Is the server running?', recheck: false });
  assert.equal(pv.editOutcome({ ok: false, status: 500, data: null }).error, 'That didn\'t go through. Try again in a moment.');
});

test('rebuildSeen: a week not approved that was built and now isn\'t', () => {
  const built = id => ({ slots: [{ id, fill: { recipeId: 'a' } }] });
  const blank = id => ({ slots: [{ id, fill: null }] });
  const before = [built('w1'), built('w2'), built('w3')];
  assert.equal(pv.rebuildSeen(before, [built('w1'), blank('w2'), blank('w3')], [0]), true);
  assert.equal(pv.rebuildSeen([built('w1'), blank('w2'), null], [built('w1'), built('w2'), blank('w3')], [0]), false);
  assert.equal(pv.rebuildSeen(before, structuredClone(before), [0]), false);
  // a page with no weeks yet has nothing to compare; the page's array is shorter than the server's while weeks land
  assert.equal(pv.rebuildSeen([], [blank('w1')], []), false);
  assert.equal(pv.rebuildSeen([built('w1')], [built('w1'), blank('w2'), blank('w3')], []), false);
  assert.equal(pv.rebuildSeen(before, [blank('w1'), built('w2'), built('w3')], [0]), false);
});

test('restoreEdit: the unsaved settings come back for the same plan while its settings are as they were', () => {
  const profile = { weeks: 4, dislikes: ['cilantro'] };
  const kept = { planId: 'p1', settings: { weeks: 3 }, base: JSON.stringify(profile) };
  assert.deepEqual(pv.restoreEdit(kept, 'p1', profile), { weeks: 3 });
  assert.equal(pv.restoreEdit(kept, 'p2', profile), null);
  assert.equal(pv.restoreEdit(kept, 'p1', { ...profile, dislikes: ['cilantro', 'olives'] }), null);
  assert.equal(pv.restoreEdit(null, 'p1', profile), null);
});

test('editRecheck: after a 409 and a fresh status, what the edit screen does', () => {
  const finishing = pv.editOutcome({ ok: false, status: 409, data: { error: 'This plan is finishing. Start a new plan with these preferences.' } });
  assert.equal(finishing.finishing, true);
  const live = { id: 'p1', count: 4, approved: [0, 1, 2], done: false, failed: null };
  assert.deepEqual(pv.editRecheck(finishing, live), { error: 'Wait for this reply to finish, then save again.', leave: false });
  // the last reply failed: Try again first
  assert.deepEqual(pv.editRecheck(finishing, { ...live, failed: 'A step didn\'t finish.' }),
    { error: 'The last reply didn\'t finish. Press Try again on the Build step, then save again.', leave: false });
  const finished = pv.editOutcome({ ok: false, status: 409, data: { error: 'This plan is finished. Start a new plan with these preferences.' } });
  assert.deepEqual(pv.editRecheck(finished, { ...live, done: true }), { error: 'This plan is finished. Start a new plan with these preferences.', leave: true });
  assert.deepEqual(pv.editRecheck(finished, { ...live, approved: [0, 1, 2, 3] }), { error: 'This plan is finished. Start a new plan with these preferences.', leave: true });
  assert.deepEqual(pv.editRecheck(finished, { ...live, finishing: true }).leave, true);
  assert.deepEqual(pv.editRecheck(finished, live), { error: 'This plan is finished. Start a new plan with these preferences.', leave: false });
});
