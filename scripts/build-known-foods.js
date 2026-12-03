// Builds public/known-foods.json from recipes[].names for the "did you mean?" check: known = every cleaned name
// seen, suggest = names in >= MIN recipes minus misspellings and non-foods. Run: npm run foods:known
const fs = require('node:fs');
const path = require('node:path');

const MIN = Number(process.env.MIN_COUNT || 4);
const root = path.join(__dirname, '..');
const recipes = JSON.parse(fs.readFileSync(path.join(root, 'data/recipes.json'), 'utf8'));

const LEADING = new Set(['fresh', 'freshly', 'finely', 'coarsely', 'roughly', 'thinly', 'chopped', 'minced', 'diced', 'sliced', 'grated', 'shredded', 'crushed', 'ground', 'large', 'small', 'medium', 'big', 'ripe', 'whole', 'good', 'quality', 'cold', 'warm', 'hot', 'melted', 'softened', 'packed', 'plus', 'cooked', 'raw', 'dried', 'toasted', 'peeled', 'boneless', 'skinless', 'organic', 'a', 'an', 'the', 'of']);

// words that are measures, tools or instructions rather than foods (the recipe names field is messy)
const NOT_FOOD = new Set(['adjust', 'additions', 'attached', 'total', 'grated', 'tbl', 'tbsp', 'tsp', 'gram', 'grams', 'foil pan', 'mandoline', 'accent', 'accompaniment']);

// real words in the names field that are not foods: never offered as a suggestion (they stay "known": they
// are in the recipes)
const NOT_SUGGEST = new Set(['cooked', 'cold', 'angel', 'bone', 'containers', 'container', 'hearts', 'heart', 'warm', 'hot', 'raw', 'fresh', 'whole', 'large', 'small', 'medium', 'extra', 'optional', 'plus', 'more', 'other', 'your', 'favorite', 'storebought', 'homemade', 'drained', 'rinsed', 'divided', 'packed', 'cut', 'pieces', 'piece', 'slices', 'slice', 'strips', 'cubes', 'wedges', 'sprigs', 'sprig', 'leaves', 'leaf', 'stalks', 'cloves', 'bunch', 'package', 'packages', 'can', 'cans', 'jar', 'bag', 'box', 'pan', 'skewers', 'toothpicks', 'water bath', 'ice', 'garnish', 'topping', 'toppings', 'filling', 'dough', 'crust']);

// well-known misspellings some recipes use often enough to slip past the count rule (jalepeno, brussel sprouts), written
// as the spelling to suggest; tomatoe/potatoe come from reading "tomatoes" as tomatoe + s, but people type them
const RESPELL = {
  jalepeno: 'jalapeño', jalepenos: 'jalapeños',
  brussel: 'brussels',
  tomatoe: 'tomato', potatoe: 'potato'
};

function bad(s) {
  const t = s.split(' ');
  return NOT_FOOD.has(s) || /\b(from|of|es)$/.test(s) || t.some(x => x.length <= 2) || t[0] === 'juice' && t[1] === 'from';
}

function clean(raw) {
  let s = String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ').trim();
  let parts = s.split(' ');
  while (parts.length > 1 && LEADING.has(parts[0])) parts.shift();
  s = parts.join(' ').replace(/^[- ']+|[- ']+$/g, '');
  return s.length >= 3 && s.length <= 40 && parts.length <= 4 && !bad(s) ? s : '';
}

const counts = new Map();
for (const r of recipes) {
  const seen = new Set((r.names || []).map(clean).filter(Boolean));
  for (const n of seen) counts.set(n, (counts.get(n) || 0) + 1);
}
// a misspelling: a much more common entry is within reach and this one is under 10% of its count. Misspellings
// are left out of both lists, so a typed "brocoli" is nudged to broccoli rather than counted as a food.
function dist(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const isPlural = (a, b) => [a + 's', a + 'es', b + 's', b + 'es'].some((x, i) => x === (i < 2 ? b : a)) || a.replace(/ies$/, 'y') === b || b.replace(/ies$/, 'y') === a;
const candidates = [...counts].filter(([n, c]) => c >= MIN && !NOT_SUGGEST.has(n));
const dropped = [];
// only for longer names with the same first letter: short real foods (kale/salt, almond/salmon) sit within 2 edits
// of each other
function misspeltAs(n, c) {
  const reach = n.length >= 8 ? 2 : n.length >= 6 ? 1 : 0;
  if (!reach) return null;
  const hit = candidates.find(([m, cm]) => m !== n && m[0] === n[0] && c < cm * 0.1 && Math.abs(m.length - n.length) <= reach && !isPlural(n, m) && dist(n, m) <= reach);
  return hit ? hit[0] : null;
}
const wrong = new Set(Object.keys(RESPELL)); // single words that are misspellings: phrases holding one are dropped too
const known = [...counts].filter(([n, c]) => {
  const m = misspeltAs(n, c);
  if (m) { dropped.push(`${n} -> ${m}`); if (!n.includes(' ')) wrong.add(n); }
  return !m;
}).filter(([n]) => !n.split(' ').some(w => wrong.has(w))).map(([n]) => n).sort();
const gone = new Set(dropped.map(x => x.split(' -> ')[0]));
const suggest = candidates.filter(([n]) => !gone.has(n) && !n.split(' ').some(w => wrong.has(w))).map(([n]) => n).sort();

const out = JSON.stringify({ known, suggest, respell: RESPELL });
fs.writeFileSync(path.join(root, 'public/known-foods.json'), out);
console.log(`${known.length} known, ${suggest.length} suggest (min ${MIN} recipes; ${dropped.length} misspellings dropped from both lists), ${out.length} bytes`);
if (process.env.SHOW_DROPPED) console.log(dropped.join('\n'));
