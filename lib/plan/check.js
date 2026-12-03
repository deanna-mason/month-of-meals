// check_week's code: every rule a finished week must pass, as short plain problems.
const { DAYS, MEALS } = require('./profile');
const { weekSlots, slotLabel, mealsOn } = require('./days');
const { dayTotals, filledSlots, fillFdcIds, slotBudgets } = require('./month');
const { allergyFilter, wordMatcher, singular } = require('./allergens');
const { SALT_NOTE_MG } = require('./targets');

const KCAL_SLACK = 0.1;      // a day may be 10 % off its kcal target
const PROTEIN_SLACK = 10;    // g a day may be under its protein target
const MIN_PORTION = 0.5;
const MAX_PORTION = 2;

const mg = n => n.toLocaleString('en-US');
// a typed food is only its name: the person typed it, so there's nothing more to check it by
const fillNames = fill => (fill.type === 'plate' ? fill.items.map(i => i.name) : fill.type === 'out' ? [fill.label] : fill.type === 'food' ? [fill.name] : [fill.title, ...(fill.names || []), ...(fill.ingredients || [])]);

// "Reasonable" mode: a salty serving keeps its place but gets a note.
const saltNote = fill => (fill?.macros?.sodium > SALT_NOTE_MG ? 'Go light on the salt' : null);

function checkWeek(plan, weekIndex, { targets, profile, allowOverSodium = [] }) {
  const week = plan.weeks[weekIndex];
  const problems = [];
  const hits = allergyFilter(profile);
  const emptyDays = new Set();

  for (const slot of weekSlots(week)) {
    // a fixed meal is what the person set: it counts in the day, but nothing about it is the planner's to fix
    if (slot.fixed) continue;
    const fill = slot.fill;
    if (!fill) {
      problems.push({ kind: 'empty', slotId: slot.id, message: `${slotLabel(slot)} is empty` });
      slot.days.forEach(d => emptyDays.add(d));
      continue;
    }
    if (fill.type === 'recipe' && (fill.portion < MIN_PORTION || fill.portion > MAX_PORTION)) {
      problems.push({ kind: 'portion', slotId: slot.id, message: `${slotLabel(slot)} is ${fill.portion} servings` });
    }
    const hit = hits(fillNames(fill));
    if (hit.length) problems.push({ kind: 'allergy', slotId: slot.id, message: `${slotLabel(slot)} has ${hit.join(', ')}` });
  }

  const firstUse = new Map();
  for (const { weekIndex: w, slot } of filledSlots(plan)) {
    if (slot.fill.type !== 'recipe') continue;
    const seen = firstUse.get(slot.fill.recipeId);
    if (!seen) firstUse.set(slot.fill.recipeId, { w, slot });
    else if (w === weekIndex) problems.push({ kind: 'repeat', slotId: slot.id, message: `${slotLabel(slot)} repeats "${slot.fill.title}" (also week ${seen.w + 1} ${slotLabel(seen.slot)})` });
  }

  // a "less of" word may be in 2 of the planner's slots a week; the third on is a problem (counted in slots, not
  // days). Fixed meals and snacks aren't counted (close_gaps keeps the word out of snacks when another one fits)
  const MAX_LESS = 2;
  const flagged = new Set();
  for (const word of profile.lessOf || []) {
    const hasWord = wordMatcher([singular(word.toLowerCase().trim())]);
    const matching = weekSlots(week).filter(s => s.fill && !s.fixed && s.kind !== 'snack' && s.fill.type !== 'out' && hasWord(fillNames(s.fill)).length);
    if (matching.length <= MAX_LESS) continue;
    const label = `${word[0].toUpperCase()}${word.slice(1)}`;
    for (const slot of matching.slice(MAX_LESS)) {
      if (flagged.has(slot.id)) continue;
      flagged.add(slot.id);
      problems.push({ kind: 'less-of', slotId: slot.id, message: `${label} is in ${matching.length} meals this week (you asked for less)` });
    }
  }

  const totals = dayTotals(plan, weekIndex);
  // each meal kind's normal kcal budget: what a fixed meal is measured against
  const budgets = slotBudgets(targets, profile.meals || MEALS);
  const lo = targets.kcal * (1 - KCAL_SLACK);
  const hi = targets.kcal * (1 + KCAL_SLACK);
  for (const day of DAYS) {
    if (emptyDays.has(day) || !weekSlots(week).some(s => s.days.includes(day))) continue;
    const t = totals[day];
    const fixed = mealsOn(week, day).filter(s => s.fixed);
    if (t.kcal < lo) problems.push({ kind: 'kcal-day', day, message: `${day} is ${Math.round(targets.kcal - t.kcal)} kcal under` });
    // over because of a fixed meal (its kcal above its meal's normal budget covers the whole overage): a warning
    // only, since no swap can undo a dinner out. Over for any other reason is fixable, fixed meal or not
    if (t.kcal > hi) {
      const fixedExtra = fixed.reduce((s, x) => s + Math.max(0, (x.fill?.macros?.kcal || 0) - (budgets[x.kind]?.kcal ?? 0)), 0);
      if (fixed.length && fixedExtra >= t.kcal - targets.kcal) problems.push({ kind: 'kcal-fixed', day, message: `${day} is ${Math.round(t.kcal - targets.kcal)} kcal over (with your fixed meal)` });
      else problems.push({ kind: 'kcal-day', day, message: `${day} is ${Math.round(t.kcal - targets.kcal)} kcal over` });
    }
    if (t.protein < targets.protein - PROTEIN_SLACK) problems.push({ kind: 'protein-day', day, message: `${day} is ${Math.round(targets.protein - t.protein)} g short on protein` });
    // unknown sodium counts 0; Doctor's limit mode always asks for it, so this is only a guard
    if (targets.sodiumMode === 'doctor') {
      for (const s of fixed) if (s.fill?.macros?.sodium == null) problems.push({ kind: 'sodium-unknown', day, message: `${day}: sodium not given for ${s.fill.label ?? s.fill.name}` });
    }
    if (targets.sodiumMode === 'doctor' && targets.sodiumMax && t.sodium > targets.sodiumMax) {
      // a day the person OK'd stays on the week's warnings, marked, but isn't asked about or fixed again
      if (allowOverSodium.includes(day)) problems.push({ kind: 'sodium-ok', day, message: `${day} is ${mg(t.sodium - targets.sodiumMax)} mg over the sodium limit (OK'd)` });
      else problems.push({ kind: 'sodium-day', day, message: `${day} is ${mg(t.sodium - targets.sodiumMax)} mg over the sodium limit` });
    }
  }

  // each anchor bought for the week has to show up in at least one meal: by fdcId, or by name as a backup
  // (a recipe line may have matched a different USDA entry for the same food)
  const fills = weekSlots(week).map(s => s.fill).filter(Boolean);
  const used = new Set(fills.flatMap(fillFdcIds));
  const names = fills.flatMap(fillNames);
  for (const a of week.anchors || []) {
    if (a.fdcId == null || used.has(a.fdcId)) continue;
    if (wordMatcher([singular(String(a.name || '').toLowerCase().trim())])(names).length) continue;
    problems.push({ kind: 'anchor-unused', message: `${a.name} isn't used this week` });
  }
  return problems;
}

module.exports = { checkWeek, saltNote, KCAL_SLACK, PROTEIN_SLACK };
