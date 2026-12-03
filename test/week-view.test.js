const test = require('node:test');
const assert = require('node:assert/strict');
const wv = require('../public/week-view');
const { shortDish } = require('../lib/pages/print');
const manifest = require('../public/art/manifest.json');
const month = require('./fixtures/plan-month.json');
const short = require('./fixtures/plan-short.json');

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const fixtures = { month, short };

for (const [name, fx] of Object.entries(fixtures)) {
  test(`weekGrid (${name}): row order, snack last, 7 days once, spans match slots`, () => {
    for (const week of fx.plan.weeks) {
      const rows = wv.weekGrid(week, fx.profile.meals);
      const order = ['breakfast', 'lunch', 'dinner', 'snack'];
      const kinds = rows.map(r => r.kind);
      assert.deepEqual(kinds, order.filter(k => kinds.includes(k)));
      assert.equal(kinds.at(-1), 'snack');
      for (const row of rows) {
        const covered = row.cells.flatMap(c => DAYS.slice(c.start, c.start + c.span));
        assert.deepEqual(covered, DAYS);
        for (const c of row.cells) {
          assert.equal(c.day, DAYS[c.start]);
          if (c.slotId) assert.equal(c.span, week.slots.find(s => s.id === c.slotId).days.length);
          else assert.equal(c.span, 1);
        }
      }
    }
  });
}

test('weekGrid: no breakfast row when the profile has none; breakfast spans', () => {
  assert.ok(!wv.weekGrid(short.plan.weeks[0], short.profile.meals).some(r => r.kind === 'breakfast'));
  const rows = wv.weekGrid(month.plan.weeks[0], month.profile.meals);
  const b = rows.find(r => r.kind === 'breakfast');
  assert.equal(b.label, 'Breakfast');
  assert.equal(b.cells[0].span, 5);
});

test('weekGrid: out slot and food slot cells; empty days get slotId null', () => {
  const week = { slots: [
    { id: 'a', kind: 'dinner', days: ['Mon'], fill: { type: 'out', label: 'Out', macros: { kcal: 700, protein: 20 } } },
    { id: 'b', kind: 'dinner', days: ['Wed', 'Thu'], fill: { type: 'food', name: 'Toast', macros: { kcal: 100, protein: 3 } } }
  ] };
  const [row] = wv.weekGrid(week, ['dinner']);
  assert.deepEqual(row.cells.map(c => [c.slotId, c.span]), [['a', 1], [null, 1], ['b', 2], [null, 1], [null, 1], [null, 1]]);
  assert.equal(row.cells.length, 6);
});

test('weekGrid: two snacks on one day make a second row (lane 2)', () => {
  const week = { slots: [
    { id: 's1', kind: 'snack', days: ['Mon'], fill: null },
    { id: 's2', kind: 'snack', days: ['Mon'], fill: null }
  ] };
  const rows = wv.weekGrid(week, ['snack']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].label, rows[1].label);
  assert.equal(rows[1].lane, 2);
  assert.equal(rows[0].lane, undefined);
  for (const r of rows) assert.equal(r.cells.reduce((n, c) => n + c.span, 0), 7);
});

test('cellKind', () => {
  assert.equal(wv.cellKind(null), 'empty');
  for (const t of ['recipe', 'plate', 'food', 'out']) assert.equal(wv.cellKind({ type: t }), t);
});

test('shortName matches print.js shortDish on every fixture fill', () => {
  let n = 0;
  for (const fx of Object.values(fixtures)) for (const w of fx.plan.weeks) for (const s of w.slots) {
    assert.equal(wv.shortName(s.fill), shortDish(s.fill), s.id);
    n++;
  }
  assert.ok(n > 50);
  assert.equal(wv.shortName({ type: 'out', label: 'Dinner out' }), 'Dinner out');
  assert.equal(wv.shortName({ type: 'food', name: 'Banana' }), 'Banana');
});

test('dayTotals: hand sum for Mon of plan-month week 1, plus a queued swap', () => {
  const week = month.plan.weeks[0];
  const mon = week.slots.filter(s => s.days.includes('Mon'));
  const kcal = Math.round(mon.reduce((a, s) => a + (s.fill?.macros?.kcal || 0), 0));
  const protein = Math.round(mon.reduce((a, s) => a + (s.fill?.macros?.protein || 0), 0));
  const t = wv.dayTotals(week);
  assert.equal(t.length, 7);
  assert.deepEqual(t[0], { day: 'Mon', kcal, protein });
  const dinner = mon.find(s => s.kind === 'dinner');
  const swap = { [dinner.id]: { foodId: 'x', fill: { type: 'food', macros: { kcal: 100, protein: 5 } } } };
  const t2 = wv.dayTotals(week, swap);
  assert.equal(t2[0].kcal, Math.round(mon.reduce((a, s) => a + (s === dinner ? 100 : s.fill?.macros?.kcal || 0), 0)));
  assert.equal(t2[0].protein, Math.round(mon.reduce((a, s) => a + (s === dinner ? 5 : s.fill?.macros?.protein || 0), 0)));
});

test('dayTotals: a null fill counts 0; multi-day slot counts on each day', () => {
  const week = { slots: [
    { id: 'a', kind: 'lunch', days: ['Mon', 'Tue'], fill: { macros: { kcal: 400.4, protein: 30.2 } } },
    { id: 'b', kind: 'dinner', days: ['Mon'], fill: null }
  ] };
  const t = wv.dayTotals(week);
  assert.deepEqual(t.slice(0, 3), [{ day: 'Mon', kcal: 400, protein: 30 }, { day: 'Tue', kcal: 400, protein: 30 }, { day: 'Wed', kcal: 0, protein: 0 }]);
});

test('sodiumText and minutesOf', () => {
  assert.equal(wv.sodiumText(null), 'not given');
  assert.equal(wv.sodiumText(undefined), 'not given');
  assert.equal(wv.sodiumText(1234), '1,234 mg');
  assert.equal(wv.sodiumText(0), '0 mg');
  assert.equal(wv.minutesOf({ effort: 'About 40 minutes, mostly hands-on.' }), 40);
  assert.equal(wv.minutesOf({ effort: 'Quick' }), null);
  assert.equal(wv.minutesOf(null), null);
});

test('alsoGoodOffered drops recipes used elsewhere, queued, or disliked; adds typed foods', () => {
  const fill = { type: 'recipe', alsoGood: [
    { recipeId: 'r1', title: 'One', macros: { kcal: 1 } },
    { recipeId: 'r2', title: 'Two', macros: { kcal: 2 } },
    { recipeId: 'r3', title: 'Three', macros: { kcal: 3 } },
    { recipeId: 'r4', title: 'Four', macros: { kcal: 4 } }
  ] };
  const slot = { id: 'w1-dinner-1', kind: 'dinner', days: ['Mon'], fill };
  const weeks = [
    { slots: [slot] },
    { slots: [{ id: 'w2', kind: 'dinner', days: ['Mon'], fill: { type: 'recipe', recipeId: 'r1' } }] }
  ];
  const swapFoods = [
    { id: 'banana', name: 'Banana', kinds: ['snack'] },
    { id: 'rice', name: 'Rice', kinds: ['dinner'] },
    { id: 'beans', name: 'Beans', kinds: ['dinner'] }
  ];
  const dislikes = { recipes: [{ recipeId: 'r2' }], foods: [{ key: 'food:beans' }] };
  const out = wv.alsoGoodOffered(slot, fill, { weeks, swaps: { other: { recipeId: 'r3', fill: {} } } }, dislikes, swapFoods);
  assert.deepEqual(out.map(o => o.recipeId || o.id), ['r4', 'rice']);
  assert.equal(out[0].kind, 'recipe');
  assert.equal(out[1].kind, 'food');
  assert.deepEqual(wv.alsoGoodOffered(slot, fill, weeks, dislikes, swapFoods).map(o => o.recipeId || o.id), ['r3', 'r4', 'rice']);
});

test('buildStatus strings', () => {
  assert.equal(wv.buildStatus(4, 0, 0), 'Working on week 1, usually 2 to 7 minutes in all.');
  assert.equal(wv.buildStatus(4, 1, 0), 'Week 1 is ready. Working on week 2, usually 2 to 7 minutes in all.');
  assert.equal(wv.buildStatus(4, 3, 0), 'Weeks 1–3 are ready. Working on week 4, usually 2 to 7 minutes in all.');
  assert.equal(wv.buildStatus(4, 4, 0), 'All 4 weeks are built.');
  assert.equal(wv.buildStatus(1, 1, 0), 'Your week is built.');
});

test('pickedDishes: each dish says what its fill is (recipeId or foodId), for the shelf to group by', () => {
  const week = { index: 0, slots: [
    { id: 'w1-dinner-1', kind: 'dinner', fill: { type: 'recipe', recipeId: 'r1', title: 'Grilled Salmon' } },
    { id: 'w1-snack-1', kind: 'snack', fill: { type: 'food', foodId: 'f1', name: 'Bar' } }
  ] };
  const picked = wv.pickedDishes([week]);
  assert.equal(picked[0].recipeId, 'r1');
  assert.equal(picked[1].foodId, 'f1');
});

test('pickedDishes: newest week first, no out slots, dish and title set', () => {
  const weeks = month.plan.weeks;
  const picked = wv.pickedDishes(weeks);
  assert.ok(picked.length > 0);
  assert.equal(picked[0].week, weeks.at(-1).index);
  assert.ok(picked.every(p => p.slotId && p.dish && typeof p.title === 'string'));
  const outIds = weeks.flatMap(w => w.slots).filter(s => s.fill?.type === 'out').map(s => s.id);
  assert.ok(!picked.some(p => outIds.includes(p.slotId)));
});

test('kitchenRow max 12; fromYourPlanCard text and rotation', () => {
  const weeks = month.plan.weeks;
  const row = wv.kitchenRow(weeks, manifest);
  assert.ok(row.length > 0 && row.length <= 12);
  const c0 = wv.fromYourPlanCard(weeks, manifest, 0);
  assert.equal(c0.name, row[0].name);
  assert.equal(wv.fromYourPlanCard(weeks, manifest, row.length).name, row[0].name);
  assert.equal(wv.fromYourPlanCard(weeks, manifest, 1).name, row[1 % row.length].name);
  // text for 1 and 5 meals, by a one-meal and a five-meal plan
  const mk = (names) => names.map((n, i) => ({ slots: [{ id: `s${i}`, kind: 'dinner', days: ['Mon'], fill: { type: 'plate', items: [{ name: n }], macros: {} } }] }));
  const one = wv.fromYourPlanCard(mk(['Chicken, broilers or fryers, breast, meat only, cooked, roasted']), manifest, 0);
  // the drawing's name read as words: chicken-breast -> "Chicken breast"
  assert.equal(one.name, 'chicken-breast');
  assert.equal(one.text, 'Chicken breast · in 1 of your meals');
  const five = wv.fromYourPlanCard(mk(Array(5).fill('Nuts, almonds')), manifest, 0);
  assert.match(five.text, / · in 5 of your meals$/);
  assert.equal(wv.fromYourPlanCard([], manifest, 0), null);
});

test('alsoGoodOffered: nothing the server would refuse', () => {
  const week = month.plan.weeks[0];
  const fixedOut = week.slots.find(s => s.id === 'w1-dinner-6');
  assert.deepEqual(wv.alsoGoodOffered(fixedOut, fixedOut.fill, month.plan, {}, [{ id: 'x', name: 'X', kinds: ['dinner'] }]), []);
  const recipe = { type: 'recipe', alsoGood: [{ recipeId: 'r9', title: 'Nine', macros: {} }] };
  const foods = [{ id: 'rice', name: 'Rice', kinds: ['dinner'] }];
  assert.deepEqual(wv.alsoGoodOffered({ id: 'p', kind: 'dinner', days: ['Mon'] }, { type: 'plate', alsoGood: recipe.alsoGood }, [], {}, foods), []);
  assert.deepEqual(wv.alsoGoodOffered({ id: 'n', kind: 'dinner', days: ['Mon'] }, null, [], {}, foods), []);
  assert.deepEqual(wv.alsoGoodOffered({ id: 'f', kind: 'dinner', days: ['Mon'], fixed: true }, recipe, [], {}, foods), []);
  const slot = { id: 'a1', kind: 'dinner', days: ['Mon'], fill: recipe };
  const weeks = [{ index: 0, slots: [slot] }];
  assert.deepEqual(wv.alsoGoodOffered(slot, recipe, weeks, {}, foods, { approved: [0] }), []);
  assert.equal(wv.alsoGoodOffered(slot, recipe, weeks, {}, foods, { approved: [0], done: true }).length, 2);
  assert.equal(wv.alsoGoodOffered(slot, recipe, weeks, {}, foods, { approved: [1] }).length, 2);
});

test('defaults: fromYourPlanCard index, dayTotals(undefined)', () => {
  assert.equal(wv.fromYourPlanCard(month.plan.weeks, manifest).name, wv.kitchenRow(month.plan.weeks, manifest)[0].name);
  const t = wv.dayTotals(undefined);
  assert.equal(t.length, 7);
  assert.ok(t.every(x => x.kcal === 0 && x.protein === 0));
});

test('shortName: a plate is named by its first two foods (a snack plate is not just "Chicken")', () => {
  const plate = items => ({ type: 'plate', items: items.map(name => ({ name })) });
  const chickenApple = plate(['Chicken, broilers or fryers, breast, meat only, cooked, roasted', 'Apples, raw, with skin (Includes foods for USDA\'s Food Distribution Program)']);
  assert.equal(wv.shortName(chickenApple), 'Chicken and apples');
  assert.equal(shortDish(chickenApple), 'Chicken and apples');
  const three = plate(['Hummus, commercial', 'Carrots, baby, raw', 'Seeds, pumpkin and squash seed kernels, roasted, without salt']);
  assert.equal(wv.shortName(three), 'Hummus and carrots');
  assert.equal(wv.shortName(plate(['Yogurt, Greek, plain, nonfat'])), 'Greek yogurt');
  // the same food twice is said once
  assert.equal(wv.shortName(plate(['Apples, raw', 'Apples, raw, with skin'])), 'Apples');
  // "Egg and eggs" (a real plan): names differing only by a trailing s are the same food
  const eggs = plate(['Egg, whole, cooked, hard-boiled', 'Eggs, scrambled']);
  assert.equal(wv.shortName(eggs), shortDish(eggs));
  assert.doesNotMatch(wv.shortName(eggs), / and /);
  assert.equal(wv.shortName({ type: 'plate', items: null }), shortDish({ type: 'plate', items: null }));
  const eggsEgg = plate(['Eggs, scrambled', 'Egg, whole, cooked, hard-boiled']);
  assert.equal(wv.shortName(eggsEgg), 'Eggs');
  assert.equal(shortDish(eggsEgg), 'Eggs');
});
