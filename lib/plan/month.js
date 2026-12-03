// setup_month's code: the empty plan (1 to 4 weeks), each slot with its kcal and protein budget.
const { MEALS, DAYS, OUT_DEFAULTS, outLabel } = require('./profile');
const { allSlots, mealsOn, dayGroups, runsOf, partOf } = require('./days');

const SLOT_SHARE = { breakfast: 0.25, lunch: 0.3, snack: 0.1, dinner: 0.35 };
const MACROS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sodium'];
const round1 = x => Math.round(x * 10) / 10;

// The day's targets split by meal, rescaled to the meals chosen; the last meal takes the rounding.
function slotBudgets(targets, meals) {
  const chosen = MEALS.filter(m => meals.includes(m));
  const total = chosen.reduce((s, m) => s + SLOT_SHARE[m], 0);
  const out = {};
  let kcalLeft = targets.kcal, proteinLeft = targets.protein;
  chosen.forEach((m, i) => {
    const last = i === chosen.length - 1;
    const kcal = last ? kcalLeft : Math.round((targets.kcal * SLOT_SHARE[m]) / total);
    const protein = last ? proteinLeft : Math.round((targets.protein * SLOT_SHARE[m]) / total);
    kcalLeft -= kcal;
    proteinLeft -= protein;
    out[m] = { kcal, protein };
  });
  return out;
}

// The snack's day groups: split wherever any other meal changes so each snack day eats the same meals (one gap sizes
// it); a day with a fixed meal gets its own snack. With no other meals, the snack's own repeat.
function snackGroups(groupsByKind, own, fixedDays = []) {
  const kinds = Object.values(groupsByKind);
  if (!kinds.length) return own;
  const groupOf = (groups, day) => groups.findIndex(g => g.includes(day));
  const out = [];
  DAYS.forEach((day, i) => {
    const alone = fixedDays.includes(day) || fixedDays.includes(DAYS[i - 1]);
    const same = i > 0 && !alone && kinds.every(groups => groupOf(groups, day) === groupOf(groups, DAYS[i - 1]));
    if (same) out.at(-1).push(day);
    else out.push([day]);
  });
  return out;
}

const fixedDaysOf = (profile, kind) => (profile.fixedMeals || []).filter(f => f.kind === kind).flatMap(f => f.days);

// Each chosen meal -> the day groups the planner fills, from profile.repeat (default: every 2 days).
// A fixed meal's days come out of its kind's groups.
function mealGroups(profile) {
  const repeat = profile.repeat || {};
  const kinds = MEALS.filter(m => profile.meals.includes(m));
  const groups = Object.fromEntries(kinds.filter(k => k !== 'snack').map(k => [k, dayGroups(repeat[k] || 'pairs', fixedDaysOf(profile, k))]));
  if (kinds.includes('snack')) {
    const fixedDays = (profile.fixedMeals || []).flatMap(f => f.days);
    groups.snack = snackGroups({ ...groups }, dayGroups(repeat.snack || 'pairs'), fixedDays);
  }
  return groups;
}

// A food the person typed (profile.myFoods) eaten `servings` times its serving. Only kcal, protein and (in Doctor's
// limit mode) sodium are known; the rest are null and count 0. profile: its mode says whether a typed sodium counts.
const countsSodium = profile => !profile || profile.sodium?.mode === 'doctor';
function typedFill(food, servings, profile) {
  const times = (x, round) => (x == null ? null : round(x * servings));
  const sodium = countsSodium(profile) ? food.sodium : null;
  return {
    type: 'food', foodId: food.id, name: food.name, serving: food.serving, servings,
    macros: { kcal: times(food.kcal, Math.round), protein: times(food.protein, round1), carbs: null, fat: null, fiber: null, sodium: times(sodium, Math.round) },
    typed: true
  };
}

const FOOD_SERVINGS = [1, 1.5, 2];
function foodFill(food, kcalTarget, profile) {
  const servings = FOOD_SERVINGS.reduce((best, n) => (Math.abs(food.kcal * n - kcalTarget) < Math.abs(food.kcal * best - kcalTarget) ? n : best));
  return typedFill(food, servings, profile);
}

const FIXED_FILLS = {
  food: (what, kind, profile) => {
    const food = (profile?.myFoods || []).find(f => f.id === what.foodId);
    return food ? typedFill(food, 1, profile) : null;
  },
  // eating out: the person's estimate; sodium null when it wasn't given (it counts 0, and says so)
  out: (what, kind) => ({
    type: 'out',
    label: what.label || outLabel(kind),
    macros: { kcal: what.kcal ?? OUT_DEFAULTS.kcal, protein: what.protein ?? OUT_DEFAULTS.protein, carbs: 0, fat: 0, fiber: 0, sodium: what.sodium ?? null },
    estimate: true
  })
};
const fixedFill = (what, kind, profile) => FIXED_FILLS[what?.type || 'out'](what || {}, kind, profile);

// The fixed meals' slots for a week: one per fixed meal and run of days in a row (Mon and Wed are two slots)
const fixedGroups = profile => (profile.fixedMeals || []).filter(f => profile.meals.includes(f.kind))
  .flatMap(f => runsOf(f.days).map(days => ({ kind: f.kind, days, what: f.what })));

// One empty week: a flat list of slots, each one meal on its own days; ids w{week}-{kind}-{n}, sorted by first day
// then meal. fixed: slots already filled that the planner never touches. profile: where typed foods' numbers are.
function emptyWeek(w, groups, budgets, fixed = [], profile = {}) {
  const planned = Object.entries(groups).flatMap(([kind, list]) => list.map(days => ({ kind, days })));
  const all = [...planned, ...fixed];
  const first = s => DAYS.indexOf(s.days[0]);
  all.sort((a, b) => first(a) - first(b) || MEALS.indexOf(a.kind) - MEALS.indexOf(b.kind));
  const count = {};
  const slots = all.map(({ kind, days, what }) => {
    count[kind] = (count[kind] || 0) + 1;
    const slot = { id: `w${w + 1}-${kind}-${count[kind]}`, kind, days: [...days], part: partOf(days[0]), theme: null, budget: { ...budgets[kind] }, fill: null };
    if (!what) return slot;
    const fill = fixedFill(what, kind, profile);
    if (!fill) return slot;
    return { ...slot, budget: { kcal: fill.macros.kcal, protein: fill.macros.protein }, fill, fixed: true };
  });
  return { index: w, id: `w${w + 1}`, themes: [], anchors: [], warnings: [], slots };
}

// One empty week of the plan (index from 0), made from the profile and targets: setup_month makes every week this
// way, rebuild_weeks remakes the unapproved ones.
function makeWeek(profile, targets, index) {
  return emptyWeek(index, mealGroups(profile), slotBudgets(targets, profile.meals), fixedGroups(profile), profile);
}

function makeMonth(profile, targets) {
  return { weeks: Array.from({ length: profile.weeks ?? 4 }, (_, w) => makeWeek(profile, targets, w)) };
}

function findSlot(plan, slotId) {
  for (const week of plan.weeks) {
    const slot = week.slots.find(s => s.id === slotId);
    if (slot) return { weekIndex: week.index, week, slot };
  }
  return null;
}

function filledSlots(plan) {
  return allSlots(plan).filter(({ slot }) => slot.fill);
}

const fillFdcIds = fill => (fill?.type === 'plate' ? fill.items.map(i => i.fdcId) : fill?.fdcIds || []);

// A picked candidate (from retrieve) -> the slot's fill.
function recipeFill(candidate) {
  const { recipeId, title, portion, macros, perServing, macroSource, fdcIds, names, ingredients = [] } = candidate;
  // the raw ingredient lines ride along so check_week can re-check allergies on them;
  // servings, equipment, effort, make-ahead notes and line grams are what the prep list works from
  const { servings = null, equipment = [], effort = '', makeAhead = '', lines = [] } = candidate;
  return { type: 'recipe', recipeId, title, portion, macros, perServing, macroSource, fdcIds, names, ingredients, servings, equipment, effort, makeAhead, lines, warnings: [...(candidate.warnings || [])] };
}

// A slot is eaten on each of its days, so it counts once per day.
function dayTotals(plan, weekIndex) {
  const totals = Object.fromEntries(DAYS.map(d => [d, Object.fromEntries(MACROS.filter(k => k !== 'fiber').map(k => [k, 0]))]));
  for (const day of DAYS) {
    for (const slot of mealsOn(plan.weeks[weekIndex], day)) {
      if (!slot.fill?.macros) continue;
      for (const k of Object.keys(totals[day])) totals[day][k] += slot.fill.macros[k] || 0;
    }
  }
  for (const day of DAYS) for (const k of Object.keys(totals[day])) totals[day][k] = k === 'kcal' || k === 'sodium' ? Math.round(totals[day][k]) : round1(totals[day][k]);
  return totals;
}

module.exports = { SLOT_SHARE, MACROS, slotBudgets, mealGroups, makeWeek, makeMonth, findSlot, filledSlots, fillFdcIds, recipeFill, foodFill, typedFill, dayTotals };
