// Pure logic behind the Build and Review week grid: cell placement, short names, day totals, "also good" offers,
// build status line. No DOM. On the page it loads after dish-art.js and ingredient-art.js; tests require it too.
(function (root) {
  const dishArt = typeof module === 'object' && module.exports ? require('./dish-art') : root.dishArt;
  const titles = typeof module === 'object' && module.exports ? require('./display-title') : { cleanTitle: root.cleanTitle, shortTitle: root.shortTitle };
  const ingredientArt = typeof module === 'object' && module.exports ? require('./ingredient-art') : root.ingredientArt;

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];
  const LABELS = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

  // one row per meal kind; two slots of a kind on the same day (rare) take a second row (lane 2)
  function weekGrid(week, meals) {
    const rows = [];
    for (const kind of ORDER) {
      if (meals && !meals.includes(kind)) continue;
      const slots = (week.slots || []).filter(s => s.kind === kind);
      if (!slots.length) continue;
      const lanes = [];
      for (const slot of slots) {
        let lane = lanes.find(l => slot.days.every(d => !l.has(d)));
        if (!lane) lanes.push(lane = new Map());
        lane.set(slot.days[0], slot);
        slot.days.slice(1).forEach(d => lane.set(d, null)); // covered by the first day's cell
      }
      lanes.forEach((lane, n) => {
        const cells = [];
        DAYS.forEach((day, start) => {
          if (!lane.has(day)) cells.push({ slotId: null, span: 1, start, day });
          else if (lane.get(day)) cells.push({ slotId: lane.get(day).id, span: lane.get(day).days.length, start, day });
        });
        rows.push({ kind, label: LABELS[kind], ...(n ? { lane: n + 1 } : {}), cells });
      });
    }
    return rows;
  }

  const cellKind = fill => (fill && ['recipe', 'plate', 'food', 'out'].includes(fill.type) ? fill.type : 'empty');

  // A copy on purpose: the browser can't load lib/, and a test against print.js shortDish guards against drift.
  // ---- short names: same rules as shortDish in lib/pages/print.js ----
  const GENERIC = /^(seeds|nuts|beans|fish|cheese|peppers|squash|lettuce|cereals|spices|oil|vinegar|beverages|crustaceans|mollusks|game meat|cabbage|onions|mushrooms|rice|pasta|bread|yogurt|milk|beef|pork|lamb|turkey|snacks)$/i;
  const KIND_AFTER = /^(seeds|beans|peppers|squash|lettuce|rice|pasta|bread|yogurt|milk|cheese|onions|mushrooms|cabbage|oil|vinegar|beef|pork|lamb|turkey)$/i;
  const GROUP_START = /^(cereals|snacks|candies|beverages|soups?|sweets|fast foods)\b/i;
  function plainFood(name) {
    const [first = '', second] = String(name || '').replace(/\s*\(.*?\)/g, '').split(/,\s*/).map(p => p.trim()).filter(Boolean);
    let words = first.toLowerCase();
    if (second && (GENERIC.test(first) || GROUP_START.test(first))) {
      const what = second.split(/\s+(?:and|or|with)\b/)[0].split(/\s+/).slice(0, 2).join(' ');
      const stem = first.toLowerCase().replace(/s$/, '');
      words = KIND_AFTER.test(first) && !what.toLowerCase().includes(stem) ? `${what} ${first.toLowerCase()}` : what;
    }
    return words.split(/\s+/).filter((w, i, all) => i === 0 || w.toLowerCase() !== all[i - 1].toLowerCase()).join(' ');
  }
  const upperFirst = t => t.charAt(0).toUpperCase() + t.slice(1);
  // a plate is named by its first two foods ("Chicken and apples"): the first alone said too little. The rest go on
  // the detail line. Kept in step with print.js shortDish (drift test).
  function plateName(items) {
    const names = (items || []).slice(0, 2).map(i => plainFood(i?.name)).filter(Boolean);
    // the same food twice is said once ("Egg and eggs")
    if (names.length === 2 && names[0].replace(/s$/, '') === names[1].replace(/s$/, '')) names.pop();
    return upperFirst(names.join(' and '));
  }

  function shortName(fill, code) {
    if (!fill) return '';
    if (fill.type === 'recipe') return titles.shortTitle(fill.title) || code || 'Recipe';
    if (fill.type === 'plate') return plateName(fill.items);
    if (fill.type === 'food') return fill.name;
    return fill.label || 'Out';
  }
  // the dish panel's heading and the notes about a meal: a recipe's whole title, cleaned ("Cook the Book:" and
  // "From …" dropped); any other meal its short name
  const longName = fill => (fill?.type === 'recipe' && titles.cleanTitle(fill.title)) || shortName(fill);

  // cal and protein per day: every slot covering the day; a queued swap's fill stands in for the slot's own
  function dayTotals(week = {}, swaps = {}) {
    const totals = DAYS.map(day => ({ day, kcal: 0, protein: 0 }));
    for (const slot of week.slots || []) {
      const fill = swaps?.[slot.id]?.fill || slot.fill;
      const m = fill?.macros;
      if (!m) continue;
      for (const d of slot.days) {
        const t = totals.find(x => x.day === d);
        if (t) { t.kcal += m.kcal || 0; t.protein += m.protein || 0; }
      }
    }
    return totals.map(t => ({ day: t.day, kcal: Math.round(t.kcal), protein: Math.round(t.protein) }));
  }

  const sodiumText = mg => (typeof mg === 'number' && Number.isFinite(mg) ? `${Math.round(mg).toLocaleString('en-US')} mg` : 'not given');

  function minutesOf(fill) {
    const m = /(\d+)\s*min/i.exec(fill?.effort || '');
    return m ? Number(m[1]) : null;
  }

  // `plan` is { weeks, swaps? } (or just the weeks array); swaps are the queued ones, { slotId: { recipeId?, fill }
  // }
  function alsoGoodOffered(slot, fill, plan, dislikes, swapFoods, { approved = [], done = false } = {}) {
    const weeks = Array.isArray(plan) ? plan : plan?.weeks || [];
    // never offer what the server answers 400: only a recipe or typed food that isn't a fixed meal can be swapped,
    // and an approved week of an unfinished plan only remembers changes
    if ((fill?.type !== 'recipe' && fill?.type !== 'food') || slot?.fixed) return [];
    const home = weeks.find(w => (w.slots || []).some(s => s.id === slot.id));
    if (!done && home && approved.includes(home.index)) return [];
    const swaps = Array.isArray(plan) ? {} : plan?.swaps || {};
    const used = new Set();
    for (const w of weeks) for (const s of w.slots || []) if (s.fill?.recipeId) used.add(s.fill.recipeId);
    for (const q of Object.values(swaps)) if (q?.recipeId) used.add(q.recipeId);
    const dislikedRecipes = new Set((dislikes?.recipes || []).map(r => r.recipeId));
    const recipes = (fill?.alsoGood || [])
      .filter(r => !used.has(r.recipeId) && !dislikedRecipes.has(r.recipeId))
      .map(r => ({ kind: 'recipe', recipeId: r.recipeId, title: r.title, macros: r.macros }));
    const dislikedFoods = new Set((dislikes?.foods || []).map(f => f.key));
    const foods = (swapFoods || [])
      .filter(x => x.kinds.includes(slot.kind) && !(fill?.type === 'food' && fill.foodId === x.id) && !dislikedFoods.has(`food:${x.id}`))
      .map(x => ({ kind: 'food', ...x }));
    return [...recipes, ...foods];
  }

  function buildStatus(count, weeksBuilt, approvedCount) {
    if (weeksBuilt >= count) return count === 1 ? 'Your week is built.' : `All ${count} weeks are built.`;
    const working = `Working on week ${weeksBuilt + 1}, usually 2 to 7 minutes in all.`;
    if (weeksBuilt === 0) return working;
    return `${weeksBuilt === 1 ? 'Week 1 is ready.' : `Weeks 1–${weeksBuilt} are ready.`} ${working}`;
  }

  // every filled slot (not out), newest week first, each with its dish drawing and short title, and what the fill is
  // (recipeId / foodId) so the Build shelf can tell two recipes with one short title apart
  function pickedDishes(weeks) {
    const out = [];
    for (const w of [...(weeks || [])].reverse()) {
      for (const slot of w.slots || []) {
        if (!slot.fill || slot.fill.type === 'out') continue;
        out.push({ slotId: slot.id, week: w.index, dish: dishArt.dishFor(slot.kind, slot.fill), title: shortName(slot.fill), recipeId: slot.fill.recipeId, foodId: slot.fill.foodId });
      }
    }
    return out;
  }

  const kitchenRow = (weeks, manifest) => ingredientArt.forPlan(weeks, manifest).slice(0, 12);

  function fromYourPlanCard(weeks, manifest, index = 0) {
    const row = kitchenRow(weeks, manifest);
    if (!row.length) return null;
    const i = ((index % row.length) + row.length) % row.length;
    const item = row[i];
    const words = item.name.replace(/-/g, ' ');
    const name = words.charAt(0).toUpperCase() + words.slice(1);
    // at/total: its place among the plan's foods, for the tip card's "n of N"
    return { name: item.name, file: item.file, meals: item.meals, text: `${name} · in ${item.meals} of your meals`, at: i + 1, total: row.length };
  }

  const api = { weekGrid, cellKind, shortName, longName, plainFood, dayTotals, sodiumText, minutesOf, alsoGoodOffered, buildStatus, pickedDishes, kitchenRow, fromYourPlanCard };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.weekView = api;
})(this);
