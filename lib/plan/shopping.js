// The plan's shopping list: buy-once, weekly fresh and staples, then what they already have and typed foods in
// servings. Recipe lines scale to the servings eaten; FoodKeeper times decide once vs weekly.

const { cookingFor } = require('../prep/components');
const { weekSlots, slotLabel } = require('./days');
const { WEIGHT_G, fractionText, plural } = require('../units');
const { shopName, sameFoodKey, boughtAs, BASE_IDS } = require('./shop-names');

const SHORT_DAYS = 2;      // keeps two days or less in the fridge: buy close to cooking, or freeze on arrival
const STAPLE_GROUPS = ['Spices and Herbs', 'Fats and Oils'];
// units people shop in; cups, slices and pieces aren't
const COUNT_UNITS = ['medium', 'large', 'small', 'whole', 'each', 'breast', 'fillet', 'thigh', 'clove', 'head', 'bunch', 'can', 'package', 'ear', 'stalk', 'link'];
const SKIP = /^(water|ice|tap water)\b/i;
// a food entry is a cooked weight; what is bought is raw or dry, by the yield planToComponents uses
const COOKED = /\b(cooked|roasted|boiled|grilled|braised|stewed|baked|broiled|steamed)\b/i;
// bought before week 1; the last meal of week w is about 7 w + 7 days later
const daysUntilEndOf = week => 7 * week + 7;

const roundGrams = g => (g < 50 ? Math.ceil(g / 5) * 5 : Math.ceil(g / 25) * 25);
const lb = g => Math.round((g / 453.6) * 10) / 10;

// a count unit people shop in: "3 large", "2 fillets", "1 package (10 oz)"; null when USDA has none.
// Always whole items, rounded up: nobody buys half a cabbage or 1.5 eggs.
function countUnit(food, grams) {
  const unitOf = p => (COUNT_UNITS.includes(p.unit) ? p.unit : COUNT_UNITS.find(u => new RegExp(`^${u}\\b`, 'i').test(p.label || '')));
  const counts = (food?.portions || []).filter(p => p.grams >= 15 && unitOf(p));
  // eggs in large, the size recipes weigh
  const portion = (/^eggs?\b/i.test(food?.name || '') ? ['large', ...COUNT_UNITS] : COUNT_UNITS).map(u => counts.find(p => unitOf(p) === u)).find(Boolean);
  if (!portion) return null;
  const each = portion.grams / (portion.amount || 1);
  const exact = grams / each;
  // 1e-6: a hair over a whole number is float noise
  const n = Math.max(1, Math.ceil(exact - 1e-6));
  // small things needed by the dozen are sold by weight or the bag (baby carrots), not counted out
  if (each < 30 && n > 12) return null;
  // "medium (approx 2-3/4" long…)" -> "medium"; "medium whole" -> "medium"; "package (10 oz)" keeps its size, which
  // is what's on the shelf
  const label = (portion.label || portion.unit).replace(/^\d+\s*/, '').replace(/\s*\((?!\d+(?:\.\d+)? ?oz\)).*?\)/g, '').split(',')[0].trim()
    .replace(/^(small|medium|large|extra large|jumbo)\b.*$/i, '$1');
  // the count word takes the plural: "2 packages (10 oz)", "6 breasts"; sizes don't ("3 medium")
  const [word, ...rest] = label.split(' ');
  return [n, /^(extra|jumbo)/i.test(label) ? label : [plural(word, n), ...rest].join(' ')].join(' ');
}

// a weight as bought, rounded up: whole ounces under a pound, else pounds to the quarter ("11 oz", "1 ¼ lb")
function storeWeight(grams) {
  const oz = Math.max(1, Math.ceil(grams / WEIGHT_G.oz - 1e-6));
  if (oz < 16) return `${oz} oz`;
  return `${fractionText(Math.ceil((grams / WEIGHT_G.lb) * 4 - 1e-6) / 4)} lb`;
}

const storeUnit = (food, grams) => countUnit(food, grams) || storeWeight(grams);

// what a food keeps in days: the longer of fridge and pantry (freezing is the cook's choice, not the plan's)
const keepsDays = storage => Math.max(storage?.fridge?.max ?? 0, storage?.pantry?.max ?? 0) || null;

function planFoods(plan) {
  const out = [];
  plan.weeks.forEach((w, week) => {
    for (const slot of weekSlots(w)) {
      const fill = slot.fill;
      // a meal out buys nothing; a typed food is counted in servings (typedFoods), not grams
      if (!fill || fill.type === 'out' || fill.type === 'food') continue;
      const where = slotLabel(slot);
      if (fill.type === 'recipe') {
        // the lines are for the whole recipe; the plan eats portion x days servings of it
        const scale = (fill.portion * slot.days.length) / (fill.servings || 4);
        // a line with no amount ("4 salmon fillets", "salt to taste") is listed to check, by name
        for (const l of fill.lines || []) if (!SKIP.test(l.name || '')) out.push({ fdcId: l.grams > 0 ? l.fdcId : null, name: l.name, week, grams: l.grams > 0 ? l.grams * scale : null, uses: `${fill.title} (${where})` });
      } else {
        for (const i of fill.items || []) out.push({ fdcId: i.fdcId, name: i.name, week, grams: i.grams * slot.days.length, uses: where });
      }
    }
  });
  return out;
}

// the typed foods the plan eats, in servings per week: { foodId: { name, serving, weeks: [5, 5, …], uses: Set } }
function typedFoods(plan) {
  const out = new Map();
  plan.weeks.forEach((w, week) => {
    for (const slot of weekSlots(w)) {
      const fill = slot.fill;
      if (fill?.type !== 'food') continue;
      const t = out.get(fill.foodId) || { name: fill.name, serving: fill.serving, weeks: plan.weeks.map(() => 0), uses: new Set() };
      t.weeks[week] += fill.servings * slot.days.length;
      t.uses.add(slotLabel(slot));
      out.set(fill.foodId, t);
    }
  });
  return out;
}

// foods: { fdcId: { name, group, portions } }; storage: { fdcId: { fridge, freezer, pantry } }
// profile: its pantry (matched foods are never bought) and its typed foods' "have"
function shoppingList(plan, { foods = {}, storage = {}, profile = {} } = {}) {
  const count = plan.weeks.length;
  const weekNumbers = Array.from({ length: count }, (_, w) => w);
  const totals = new Map();
  const check = new Map();
  // the pantry's matched foods: fdcId -> the words the person typed ("brown rice")
  const pantry = new Map((profile.pantry || []).filter(p => p.fdcId != null).map(p => [p.fdcId, p.text]));
  const have = new Map();
  // a pantry food also covers its parts and its other ids (eggs on hand cover egg whites; any long-grain white rice)
  const pantryKeys = new Map([...pantry.keys()].filter(id => foods[id]).map(id => [sameFoodKey(foods[id].name), id]));
  const onHand = id => [id, boughtAs(foods[id])?.base, pantryKeys.get(sameFoodKey(foods[id]?.name))].find(x => x != null && pantry.has(x));
  for (const f of planFoods(plan)) {
    const hasId = f.fdcId != null ? onHand(f.fdcId) : undefined;
    if (hasId != null) {
      // already in the kitchen: listed under "have" with the meals it goes in, never bought
      const h = have.get(hasId) || { name: pantry.get(hasId), uses: new Set() };
      h.uses.add(f.uses);
      have.set(hasId, h);
      continue;
    }
    if (f.fdcId == null) {
      // never matched to a USDA food, or no amount given: listed by name for the person to check
      const c = check.get(f.name) || { name: f.name, grams: 0, uses: new Set() };
      c.grams += f.grams || 0;
      c.uses.add(f.uses);
      check.set(f.name, c);
      continue;
    }
    // one food = one line: ids for the same buy share a key, in grams as bought (raw, whole eggs, whole lemons)
    const food = foods[f.fdcId];
    const part = boughtAs(food);
    const base = part && foods[part.base] ? part.base : null;
    const key = base ? `id:${base}` : (food && sameFoodKey(food.name)) || `id:${f.fdcId}`;
    const cook = !base && COOKED.test(food?.name || '') ? cookingFor(food) : null;
    const bought = base ? f.grams * part.factor : cook ? f.grams / cook.yield : f.grams;
    // grams and meals per week, so a weekly row names only that week's meals
    const t = totals.get(key) || { base, ids: new Map(), names: [], weeks: weekNumbers.map(() => 0), cooked: weekNumbers.map(() => 0), uses: weekNumbers.map(() => new Set()) };
    t.ids.set(f.fdcId, (t.ids.get(f.fdcId) || 0) + bought);
    t.names.push(f.name);
    t.weeks[f.week] += bought;
    if (cook) t.cooked[f.week] += f.grams;
    t.uses[f.week].add(f.uses);
    totals.set(key, t);
  }
  // the food a line is bought as: the whole food for a part, else a raw one before a cooked one, then the most used
  for (const t of totals.values()) {
    t.fdcId = t.base ?? [...t.ids].sort((a, b) => COOKED.test(foods[a[0]]?.name || '') - COOKED.test(foods[b[0]]?.name || '') || b[1] - a[1])[0][0];
    t.storage = storage[t.fdcId] ?? [...t.ids.keys()].map(id => storage[id]).find(Boolean) ?? null;
  }

  const row = (t, weeks = weekNumbers) => {
    const food = foods[t.fdcId];
    const keeps = keepsDays(t.storage);
    const g = roundGrams(weeks.reduce((a, w) => a + t.weeks[w], 0));
    const cooked = weeks.reduce((a, w) => a + t.cooked[w], 0);
    const notes = [];
    if (cooked) notes.push(`${storeWeight(roundGrams(cooked))} cooked`);
    if (t.storage?.fridge?.max <= SHORT_DAYS) notes.push(`keeps ${t.storage.fridge.max} days: buy it for the day it's cooked, or freeze it on arrival`);
    return {
      fdcId: t.fdcId, name: food?.name ?? `Food ${t.fdcId}`, shopName: shopName(food, t.names, { base: t.base != null }), grams: g, lb: lb(g),
      count: countUnit(food, g), store: storeUnit(food, g), keepsDays: keeps,
      note: notes.length ? notes.join('; ').replace(/^./, c => c.toUpperCase()) + '.' : null,
      uses: [...new Set(weeks.flatMap(w => [...t.uses[w]]))].slice(0, 6)
    };
  };

  const staples = [];
  const monthly = [];
  const monthlyUsed = weekNumbers.map(() => 0);
  const weeks = weekNumbers.map(week => ({ week, fresh: [] }));
  for (const t of totals.values()) {
    const food = foods[t.fdcId];
    const lastWeek = t.weeks.reduce((last, g, w) => (g > 0 ? w : last), 0);
    if (STAPLE_GROUPS.includes(food?.group) && !/\b(fresh|raw)\b/i.test(food?.name || '')) staples.push(row(t));
    // bought once only if it keeps until its last use; otherwise it's bought fresh the weeks it's used
    else if ((keepsDays(t.storage) ?? 0) >= daysUntilEndOf(lastWeek)) { monthly.push(row(t)); t.weeks.forEach((g, week) => { if (g > 0) monthlyUsed[week]++; }); }
    else t.weeks.forEach((g, week) => { if (g > 0) weeks[week].fresh.push(row(t, [week])); });
  }
  const byName = (a, b) => (a.shopName || a.name).localeCompare(b.shopName || b.name);
  // typed foods: "have" when ticked, otherwise counted in servings (they buy it as they always do)
  const hasIt = new Set((profile.myFoods || []).filter(f => f.have).map(f => f.id));
  const typed = [];
  for (const [id, t] of typedFoods(plan)) {
    const round = n => Math.round(n * 10) / 10;
    if (hasIt.has(id)) have.set(`food:${id}`, { name: t.name, uses: t.uses });
    else typed.push({ name: t.name, servings: round(t.weeks.reduce((a, b) => a + b, 0)), serving: t.serving, weeks: t.weeks.map(round) });
  }
  return {
    monthly: monthly.sort(byName),
    weeks: weeks.map(w => ({ ...w, fresh: w.fresh.sort(byName) })),
    staples: staples.sort(byName),
    check: [...check.values()].map(c => ({ name: c.name, grams: c.grams ? roundGrams(c.grams) : null, uses: [...c.uses].slice(0, 6) })).sort(byName),
    have: [...have.values()].map(h => ({ name: h.name, uses: [...h.uses].slice(0, 6) })).sort(byName),
    typed: typed.sort(byName),
    // distinct items to buy each week: its fresh rows and the once-only buys it uses (no staples, pantry or typed
    // foods)
    counts: weeks.map((w, week) => w.fresh.length + monthlyUsed[week])
  };
}

let storageFile;

// The list for a plan, with its foods looked up (getFoods: ids -> { fdcId: food }): the shopping node, and a change
// to a finished plan. Storage times ride on the food docs (npm run storage:add); data/storage.json covers the rest.
async function planShoppingList(plan, profile, getFoods) {
  let ids = [...new Set(planFoods(plan).map(f => f.fdcId).filter(id => id != null))];
  const foods = ids.length ? await getFoods(ids) : {};
  // a part bought whole (egg whites, lemon juice) needs the whole food; a pantry food needs its name to match other ids
  const pantryIds = (profile?.pantry || []).map(p => p.fdcId).filter(id => id != null);
  const more = [...new Set([...BASE_IDS.filter(id => ids.some(i => boughtAs(foods[i])?.base === id)), ...pantryIds])].filter(id => !foods[id]);
  if (more.length) Object.assign(foods, await getFoods(more));
  ids = [...ids, ...more];
  storageFile ??= require('../storage/match-storage').loadStorage();
  const storage = Object.fromEntries(ids.map(id => [id, foods[id]?.storage ?? storageFile[id] ?? null]));
  return shoppingList(plan, { foods, storage, profile });
}

module.exports = { shoppingList, planShoppingList, planFoods, countUnit, storeUnit, storeWeight, keepsDays };
