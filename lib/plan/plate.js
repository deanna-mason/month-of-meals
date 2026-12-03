// Plates are built by code from USDA numbers: build_plate for the model, and the snack that closes the day.
const fs = require('fs');
const path = require('path');
const SNACKS = require('./snacks.json');
const PINS = require('../ingredients/pins.json');
const { pickFood } = require('../ingredients/match');
const { MACROS, foodFill } = require('./month');
const { allergyFilter, wordMatcher, singular } = require('./allergens');
const { weekSlots, mealsOn, dayLabel } = require('./days');
const { dishKey, dislikedKeys } = require('./dislikes');

const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const LOW_PROTEIN = 0.6;      // a plate under 60 % of its protein budget gets a warning
const MIN_SNACK_KCAL = 100;   // even a full day gets a small snack
const MAX_SNACK_KCAL = 600;
const TYPED_SNACK_ROOM = 0.2; // a typed snack is used only within 20 % of the snack's kcal
const VARIETY_ROOM = 8;       // a snack within 8 g of the best protein fit counts as fitting; the least used one wins
// Atlas cosine scores are (1 + cos) / 2, so 0.8 here is a raw 0.6
const MIN_FOOD_SCORE = 0.8;
const toRaw = score => 2 * score - 1;
const toAtlas = raw => Math.round(((1 + raw) / 2) * 1000) / 1000;
const NAME_MAP = path.join(__dirname, '..', '..', 'data', 'name-map.json');

const round5 = g => Math.max(5, Math.round(g / 5) * 5);
const round1 = x => Math.round(x * 10) / 10;

function defaultGrams(food) {
  const p = (food.portions || [])[0];
  return p?.grams > 0 ? p.grams / (p.amount || 1) : 100;
}

function plateMacros(items, foods) {
  const sum = Object.fromEntries(MACROS.map(k => [k, 0]));
  for (const { fdcId, grams } of items) for (const k of MACROS) sum[k] += (grams * (foods[fdcId].per100[k] || 0)) / 100;
  return Object.fromEntries(MACROS.map(k => [k, k === 'kcal' || k === 'sodium' ? Math.round(sum[k]) : round1(sum[k])]));
}

// items: [{ fdcId, grams?, base?, name? }] -> a plate. Given grams stay; the rest scale together toward budget.kcal.
// hits (from allergyFilter) drops any food the person must avoid: allergies are hard rules here too.
function buildPlate(items, budget, foods, { hits = () => [] } = {}) {
  const warnings = [];
  const known = items.filter(i => {
    if (!foods[i.fdcId]) {
      // a name the resolver could not match comes with fdcId null; say the name, not "null"
      warnings.push(i.name ? `${i.name} left out (no matching food)` : `Unknown food ${i.fdcId} left out`);
      return false;
    }
    const hit = hits([foods[i.fdcId].name]);
    if (hit.length) warnings.push(`${foods[i.fdcId].name} left out (allergy or dislike: ${hit.join(', ')})`);
    return !hit.length;
  });
  const kcalOf = (i, grams) => (grams * foods[i.fdcId].per100.kcal) / 100;
  // each item keeps its own place, so the same food twice stays two items
  const start = known.map(i => (i.grams > 0 ? null : i.base > 0 ? i.base : defaultGrams(foods[i.fdcId])));
  const flexKcal = known.reduce((s, i, n) => s + (start[n] === null ? 0 : kcalOf(i, start[n])), 0);
  const room = budget.kcal - known.reduce((s, i, n) => s + (start[n] === null ? kcalOf(i, i.grams) : 0), 0);
  const scale = flexKcal > 0 ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, room / flexKcal)) : 1;
  const ordered = known.map((i, n) => ({ fdcId: i.fdcId, name: foods[i.fdcId].name, grams: round5(start[n] === null ? i.grams : start[n] * scale) }));
  const macros = ordered.length ? plateMacros(ordered, foods) : Object.fromEntries(MACROS.map(k => [k, 0]));
  if (budget.protein > 0 && macros.protein < LOW_PROTEIN * budget.protein) warnings.push('Low on protein');
  return { type: 'plate', items: ordered, macros, warnings };
}

function snackSets(profile = {}) {
  const own = (profile.foodsToInclude || []).filter(f => f.fdcId).map(f => ({ fdcId: f.fdcId }));
  return [...(own.length ? [{ name: 'Your foods', items: own }] : []), ...SNACKS.sets];
}

const snackFoodIds = profile => [...new Set(snackSets(profile).flatMap(s => s.items.map(i => i.fdcId)))];

// The snack slot, made last each week: sized to the days' remaining kcal and close to the protein needed. hits defaults
// to the profile's allergy rules. A disliked snack is never made; a "less of" one only when nothing else fits.
// used: how many of the week's snacks each snack (by dishKey) already is. Of the snacks within VARIETY_ROOM of the best
// protein fit, the least used wins (then the closer fit), so a week mixes its snacks instead of repeating one.
function closeGap(gap, foods, { profile = {}, hits = allergyFilter(profile), used = new Map() } = {}) {
  const disliked = dislikedKeys(profile);
  const lessOf = wordMatcher((profile.lessOf || []).map(w => singular(String(w).toLowerCase().trim())).filter(Boolean));
  const kcal = Math.min(MAX_SNACK_KCAL, Math.max(MIN_SNACK_KCAL, Math.round(gap.kcal)));
  const protein = Math.max(0, gap.protein);
  // every snack that can be made, with how far its protein is from the need and whether it has a "less of" word
  const offers = [];
  const offer = (plate, names) => {
    offers.push({ plate, miss: Math.abs(plate.macros.protein - protein), lessOf: lessOf(names).length > 0, uses: used.get(dishKey(plate)) || 0 });
  };
  // the person's typed snacks first, so a typed one wins a tie; each sized to the snack (1, 1.5 or 2 servings) and
  // used only when close to its kcal (a plate can be scaled; a cup of yogurt can't)
  for (const food of (profile.myFoods || []).filter(f => f.use?.as === 'snack')) {
    if (hits([food.name]).length || disliked.has(`food:${food.id}`)) continue;
    const fill = foodFill(food, kcal, profile);
    if (Math.abs(fill.macros.kcal - kcal) > TYPED_SNACK_ROOM * kcal) continue;
    offer(fill, [food.name]);
  }
  for (const set of snackSets(profile)) {
    if (!set.items.every(i => foods[i.fdcId])) continue;
    const names = set.items.map(i => foods[i.fdcId].name);
    if (hits(names).length) continue;
    if (disliked.has(dishKey({ type: 'plate', items: set.items }))) continue;
    offer(buildPlate(set.items.map(i => ({ fdcId: i.fdcId, base: i.grams })), { kcal, protein }, foods, { hits }), names);
  }
  // the snacks with no "less of" word, or all of them when none is left (the fallback)
  const pool = offers.some(o => !o.lessOf) ? offers.filter(o => !o.lessOf) : offers;
  if (!pool.length) return null;
  const bestMiss = Math.min(...pool.map(o => o.miss));
  // offers are in order (typed snacks first), so a strict < keeps the earlier one on a tie
  let pick = null;
  for (const o of pool.filter(o => o.miss <= bestMiss + VARIETY_ROOM)) {
    if (!pick || o.uses < pick.uses || (o.uses === pick.uses && o.miss < pick.miss)) pick = o;
  }
  return pick.plate;
}

const sum = (slots, key) => slots.reduce((s, x) => s + (x.fill?.macros?.[key] || 0), 0);
const average = xs => xs.reduce((s, x) => s + x, 0) / xs.length;

// A week's snack slots, each sized to close its days' kcal and protein gap. days: only snacks on these days (default
// all). Changes the week in place; foods: the snack sets' foods. -> one trace line per snack made
function fillSnacks(week, { targets, profile, foods, days = null }) {
  const made = [];
  const snacks = weekSlots(week).filter(s => s.kind === 'snack');
  const redo = s => !days || s.days.some(d => days.includes(d));
  // the week's snacks so far (the ones kept as they are), so each new one can be one the week has least
  const used = new Map();
  const count = fill => { if (fill) used.set(dishKey(fill), (used.get(dishKey(fill)) || 0) + 1); };
  snacks.filter(s => !redo(s)).forEach(s => count(s.fill));
  for (const snack of snacks) {
    if (!redo(snack)) continue;
    // each day's gap is its target less that day's other meals; a snack eaten on several days is sized to the
    // average
    const gaps = snack.days.map(day => {
      const meals = mealsOn(week, day).filter(s => s.kind !== 'snack');
      return { kcal: targets.kcal - sum(meals, 'kcal'), protein: targets.protein - sum(meals, 'protein') };
    });
    const gap = { kcal: average(gaps.map(g => g.kcal)), protein: average(gaps.map(g => g.protein)) };
    snack.fill = closeGap(gap, foods, { profile, used });
    count(snack.fill);
    made.push(`${dayLabel(snack.days)}: ${snack.fill ? `${snack.fill.macros.kcal} kcal, ${snack.fill.macros.protein} g protein` : 'no snack fits'}`);
  }
  return made;
}

// data/name-map.json (recipe name -> fdcId), or {} when it isn't built; read once
let nameMapCache;
const loadNameMap = () => (nameMapCache ??= fs.existsSync(NAME_MAP) ? JSON.parse(fs.readFileSync(NAME_MAP, 'utf8')) : {});

// The same food the recipes use: a pin, then the recipe name map ("spinach" -> raw spinach, not frozen).
function knownFood(name, pins, nameMap) {
  const key = String(name || '').toLowerCase().trim();
  for (const k of [...new Set([key, singular(key)])]) {
    if (Object.hasOwn(pins, k)) return pins[k] ? { fdcId: pins[k], score: 1 } : { fdcId: null, score: null };
    if (Object.hasOwn(nameMap, k)) return nameMap[k]?.fdcId ? { fdcId: nameMap[k].fdcId, score: nameMap[k].pinned ? 1 : toAtlas(nameMap[k].score) } : { fdcId: null, score: null };
  }
  return null;
}

// Names -> the closest whole food each, or fdcId null when nothing is close enough.
// Known names come from the pins and name map; the rest are the top 5 by vector, re-ranked.
async function resolveFoods(names, searchFoods, { pins = PINS, nameMap = loadNameMap() } = {}) {
  return Promise.all(names.map(async name => {
    const known = knownFood(name, pins, nameMap);
    if (known) return { name, fdcId: known.fdcId, food: null, score: known.score };
    const top = await searchFoods(name, { limit: 5 });
    // under 0.8 (raw 0.6) is no match; pickFood then prefers raw foods and plain groups
    const close = top.filter(f => f.score >= MIN_FOOD_SCORE);
    const pick = pickFood(name, close.map(f => ({ food: f, score: toRaw(f.score) })));
    if (!pick) return { name, fdcId: null, score: top[0]?.score ?? null };
    const f = close.find(c => c.fdcId === pick.fdcId);
    return { name, fdcId: f.fdcId, food: f.name, score: f.score };
  }));
}

// resolveFoods results -> profile.foodsToInclude entries
const toFoodsToInclude = resolved => resolved.map(r => ({ text: r.name, fdcId: r.fdcId ?? null, name: r.food ?? null }));

// A pin or the name map gives a food's id but not its name: fill those names in from getFoods (ids -> { fdcId: food
// }). A lookup that fails leaves them null; the match itself still counts.
async function nameMatches(matches, getFoods) {
  const ids = [...new Set(matches.filter(m => m.fdcId != null && !m.name).map(m => m.fdcId))];
  if (!ids.length) return matches;
  let foods;
  try {
    foods = await getFoods(ids);
  } catch {
    return matches;
  }
  return matches.map(m => (m.fdcId != null && !m.name && foods?.[m.fdcId]?.name ? { ...m, name: foods[m.fdcId].name } : m));
}

// fdcIds -> { fdcId: food } with the numbers a plate needs (no vectors).
async function getFoodsByIds(ids, collection) {
  const docs = await collection.find({ fdcId: { $in: [...new Set(ids)] } }, { projection: { _id: 0, fdcId: 1, name: 1, group: 1, per100: 1, portions: 1, storage: 1 } }).toArray();
  return Object.fromEntries(docs.map(d => [d.fdcId, d]));
}

module.exports = { buildPlate, closeGap, fillSnacks, snackSets, snackFoodIds, resolveFoods, toFoodsToInclude, nameMatches, getFoodsByIds, defaultGrams, MIN_FOOD_SCORE };
