// Which ingredient drawing a food gets: matches free text against the match words in public/art/manifest.json. Pure:
// the manifest is passed in. Also required by tests.
(function (root) {
  // never get a drawing: plain salt, black or white pepper, water, leavening (on every line, they say nothing).
  // Other peppers are foods and keep theirs. Whole-name matches only: "Seeds, pumpkin, roasted, without salt" stays
  const DROP = new RegExp('^(?:(?:kosher|sea|table|flaky|fine|coarse|himalayan|pink) )*salt(?: and (?:black |white )?pepper)?$|^salt(?: (?:table|iodized|substitute|flakes))?$|^(?:garlic|onion|celery|seasoned) salt$'
    + '|^(?:spices )?(?:freshly )?(?:ground )?(?:(?:black|white) )?pepper(?:corns)?(?: (?:black|white))?$'
    + '|^(?:(?:cold|warm|hot|ice|boiling|tap|filtered) )?water(?: [a-z]+)?$|\\bbaking (?:soda|powder)\\b');
  const MAX_LINES = 8;
  const MAX_PLAN = 12;
  const SPICES = 'spices';

  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const tokens = s => norm(s).split(' ').filter(Boolean);

  const cache = new WeakMap();
  function indexOf(manifest) {
    if (cache.has(manifest)) return cache.get(manifest);
    const byName = new Map(manifest.ingredients.map(i => [i.name, i]));
    const entries = [];
    const add = (word, ing) => {
      const all = word.includes('+');
      const parts = all ? word.split('+') : norm(word).split(' ');
      entries.push({ all, parts, score: parts.join('').length, ing });
    };
    manifest.ingredients.forEach(ing => (ing.words || []).forEach(w => add(w, ing)));
    for (const [alias, target] of Object.entries(manifest.aliases || {})) if (byName.has(target)) add(alias, byName.get(target));
    const index = { entries };
    cache.set(manifest, index);
    return index;
  }

  function matches(entry, toks, set) {
    if (entry.all) return entry.parts.every(p => set.has(p));
    const n = entry.parts.length;
    for (let i = 0; i + n <= toks.length; i++) if (entry.parts.every((p, k) => toks[i + k] === p)) return true;
    return false;
  }

  // best drawing for a food name: the longest match word wins; a tie goes to the whole-name match, then the drawing
  // listed first
  function ingredientFor(name, manifest) {
    const toks = tokens(name);
    if (!toks.length || DROP.test(toks.join(' '))) return null;
    // an oil is not the food it comes from, and there are no oil drawings ("olive oil", "Oil, olive, salad")
    if (toks[0] === 'oil' || toks[toks.length - 1] === 'oil') return null;
    // "cream" is heavy cream, not ice cream or cream of tartar
    const flat = toks.join(' ');
    if (/\bice cream\b|\bcream of\b/.test(flat)) return null;
    const set = new Set(toks);
    let best = null;
    // a tie goes to the drawing whose own name words all appear ("tortilla chips" over "tortilla")
    const whole = e => e.ing.name.split('-').every(p => set.has(p) || set.has(p + 's'));
    for (const e of indexOf(manifest).entries) {
      if (matches(e, toks, set) && (!best || e.score > best.score || e.score === best.score && !whole(best) && whole(e))) best = e;
    }
    return best ? { name: best.ing.name, file: best.ing.file } : null;
  }

  const dropped = name => DROP.test(norm(name));

  // a fill's lines -> drawings: seasonings dropped, spices merged, no drawing skipped, biggest grams first
  function forLines(lines, manifest) {
    const found = new Map();
    for (const line of lines || []) {
      if (!line || dropped(line.name)) continue;
      const art = ingredientFor(line.name, manifest);
      if (!art) continue;
      const grams = Number(line.grams) || 0;
      const have = found.get(art.name);
      if (have) have.grams += grams;
      else found.set(art.name, { ...art, grams });
    }
    // dried spices all share one jar, and it never outranks real food
    return [...found.values()].sort((a, b) => (a.name === SPICES) - (b.name === SPICES) || b.grams - a.grams)
      .slice(0, MAX_LINES).map(({ name, file }) => ({ name, file }));
  }

  function foodNames(fill) {
    if (!fill) return [];
    if (fill.type === 'recipe') return (fill.lines || []).map(l => l.name);
    if (fill.type === 'plate') return (fill.items || []).map(i => i.name);
    return [];
  }

  function forPlan(weeks, manifest) {
    const counts = new Map();
    for (const week of weeks || []) {
      for (const slot of week.slots || []) {
        const seen = new Map();
        for (const n of foodNames(slot.fill)) {
          if (dropped(n)) continue;
          const art = ingredientFor(n, manifest);
          // the spice jar is in every kitchen; it would only take a place from a real food
          if (art && art.name !== SPICES) seen.set(art.name, art);
        }
        for (const [k, art] of seen) {
          const have = counts.get(k);
          if (have) have.meals++;
          else counts.set(k, { ...art, meals: 1 });
        }
      }
    }
    return [...counts.values()].sort((a, b) => b.meals - a.meals || a.name.localeCompare(b.name)).slice(0, MAX_PLAN);
  }

  // empty drawing a dish is drawn on in the exploded-dish animation: a bowl for bowl dishes, or when the title
  // says bowl, soup, stew or chili ("… Rice Bowls" is drawn as a plate of salmon, but it is eaten from a bowl)
  const BOWLS = new Set(['soup', 'curry', 'noodles', 'grain-bowl', 'oatmeal', 'parfait', 'yogurt-bowl', 'cereal-and-milk',
    'cottage-cheese-berries', 'chicken-fried-rice', 'overnight-oats', 'rice-and-beans', 'lentil-bowl']);
  const BOWL_TITLE = /\b(?:bowls?|soups?|stews?|chili|chowder|ramen|pho)\b/i;
  function plateOrBowl(dishName, title) {
    return BOWLS.has(dishName) || /(^|-)bowl$/.test(dishName || '') || BOWL_TITLE.test(title || '') ? 'bowl-empty' : 'plate-empty';
  }


  // a drawing's name in plain words for its hand-lettered label ("green-beans" -> "green beans")
  // (fruit a plate holds several of is said in the plural, as the panel's name says it: "Chicken and apples")
  const LABELS = { 'whole-eggs': 'eggs', 'salmon-fillet': 'salmon', 'dry-pasta': 'pasta', apple: 'apples', pear: 'pears', orange: 'oranges' };
  const labelOf = name => LABELS[name] || String(name || '').replace(/-/g, ' ');

  // the drawings in one meal: a recipe's lines or a plate's items (a typed food or a meal out is one thing: none)
  function forFill(fill, manifest) {
    const lines = fill?.type === 'recipe' ? fill.lines : fill?.type === 'plate' ? fill.items : null;
    return lines ? forLines(lines, manifest).map(x => ({ ...x, label: labelOf(x.name) })) : [];
  }

  // where things go: still labels (max 4) alternate left and right, ending inside the food's middle band (35%..75% of its
  // height; `at` is a share, `shift` moves the word in px). Exploded: drawings float above the plate.
  const BAND = { 1: [0.55], 2: [0.35, 0.75] };
  const WORD_STEP = 16;
  const ARCS = { 1: [[50, 30]], 2: [[32, 32], [68, 32]], 3: [[20, 38], [50, 24], [80, 38]], 4: [[16, 40], [39, 26], [61, 26], [84, 40]] };
  const row = (n, y) => Array.from({ length: n }, (_, i) => [n === 1 ? 50 : 16 + (68 * i) / (n - 1), y]);
  function diagramLayout(count, { padTop = 0, padBottom = 0, foodWidth = 1 } = {}) {
    const n = Math.min(Math.max(0, count | 0), MAX_LINES);
    const shown = Math.min(n, 4);
    const sides = Array.from({ length: shown }, (_, i) => (i % 2 ? 'r' : 'l'));
    const food = Math.max(0.2, 1 - padTop - padBottom);
    const labels = sides.map((side, i) => {
      const k = sides.filter(x => x === side).length;
      const nth = sides.slice(0, i).filter(x => x === side).length;
      // two on a side: the words step apart (px) and their lines slant in, so wrapped names never touch
      return { side, at: Math.round((padTop + food * BAND[k][nth]) * 1000) / 1000, shift: k === 2 ? (nth ? WORD_STEP : -WORD_STEP) : 0 };
    });
    const top = Math.ceil(n / 2);
    const spots = n <= 4 ? ARCS[n] || [] : [...row(top, 12), ...row(n - top, 47).map(([x, y]) => [n - top < top ? x * 0.8 + 10 : x, y])];
    // mid: the food's middle as a share of the drawing's height (the page centers the food, not the file);
    // food: its width and height as shares of the drawing (the page sizes the dish by them)
    const mid = Math.round((padTop + food / 2) * 1000) / 1000;
    return { labels, spots: spots.map(([x, y]) => ({ x: Math.round(x * 10) / 10, y })), mid, food: { w: foodWidth, h: Math.round(food * 1000) / 1000 } };
  }

  const api = { ingredientFor, forLines, forPlan, plateOrBowl, forFill, labelOf, diagramLayout };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ingredientArt = api;
})(this);
