// Build the new recipe docs: USDA macros per recipe plus 1024-number vectors cut from the old 4096 ones.
// Reads the OLD cluster only (find with a projection); never writes to it.
const fs = require('fs'); const path = require('path'); const readline = require('readline');
const { MongoClient } = require('mongodb');
const { recipeMacros } = require('../lib/usda/recipe-macros');
const { loadFoodMatcher } = require('../lib/ingredients/food-matcher');
const { toNewRecipeDoc } = require('../lib/recipe-doc');
const { shorten } = require('../lib/embeddings');
const { saveF32 } = require('../lib/vectors');

const dir = path.join(__dirname, '..', 'data');
// the earlier recipe-search project's data folder (profiled.jsonl, filtered.jsonl); only for rebuilding the data
const recipeSrc = process.env.RECIPE_SOURCE_DIR || path.join(__dirname, '..', '..', 'recipe-search', 'data');

async function lines(file, fn) {
  for await (const line of readline.createInterface({ input: fs.createReadStream(file) })) if (line.trim()) fn(JSON.parse(line));
}

async function namesById() {
  const keep = new Set();
  await lines(path.join(recipeSrc, 'profiled.jsonl'), r => { if (r.keep) keep.add(r.id); });
  const byId = new Map();
  await lines(path.join(recipeSrc, 'filtered.jsonl'), r => { if (keep.has(r.id)) byId.set(r.id, r.names || []); });
  return byId;
}

// seeded so the 10 examples are the same on every run
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const pct = (n, d) => d ? `${(100 * n / d).toFixed(1)} %` : 'n/a';
const quantile = (sorted, q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null;

function topCounts(map, n) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function report(docs, unresolvedLines, unresolvedNames) {
  const onUsda = docs.filter(d => d.macroSource === 'usda');
  const bins = Array(10).fill(0);
  for (const d of docs) bins[Math.min(9, Math.floor(d.coverage * 10 + 1e-9))]++;
  const diffs = onUsda.filter(d => d.estPerServing?.kcal > 0)
    .map(d => Math.abs(d.usda.perServing.kcal - d.estPerServing.kcal) / d.estPerServing.kcal).sort((a, b) => a - b);
  const r = rng(42);
  const examples = [];
  const pool = onUsda.slice();
  while (examples.length < 10 && pool.length) examples.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const out = [
    '# Recipe build report', '',
    `- Recipes: ${docs.length}`,
    `- On USDA macros: ${onUsda.length} (${pct(onUsda.length, docs.length)})`,
    `- USDA numbers rejected as kcal outliers (estimate used instead): ${docs.filter(d => d.usda?.rejected).length}`,
    `- kcal difference |usda - est| / est (${diffs.length} recipes with est.kcal > 0): median ${(100 * quantile(diffs, 0.5)).toFixed(1)} %, p90 ${(100 * quantile(diffs, 0.9)).toFixed(1)} %`,
    '', '## Coverage histogram', '', '| coverage | recipes |', '|---|---|',
    ...bins.map((n, i) => `| ${i * 10}–${i * 10 + 10} % | ${n} |`),
    '', '## 10 random USDA recipes vs the old estimate (per serving)', '',
    '| title | servings | coverage | usda kcal/P/C/F | est kcal/P/C/F |', '|---|---|---|---|---|',
    ...examples.map(d => {
      const u = d.usda.perServing, e = d.estPerServing || {};
      return `| ${d.title.replace(/\|/g, '/')} | ${d.servings} | ${d.coverage} | ${u.kcal}/${u.protein}/${u.carbs}/${u.fat} | ${e.kcal}/${e.protein}/${e.carbs}/${e.fat} |`;
    }),
    '', '## 30 most common unresolved lines (lowercased)', '', '| count | line |', '|---|---|',
    ...topCounts(unresolvedLines, 30).map(([l, n]) => `| ${n} | ${l.replace(/\|/g, '/')} |`),
    '', '## 30 most common unresolved names (why)', '', '| count | name | why |', '|---|---|---|',
    ...topCounts(unresolvedNames, 30).map(([k, n]) => { const [name, why] = k.split('\t'); return `| ${n} | ${name} | ${why} |`; }),
    ''
  ];
  return out.join('\n');
}

async function main() {
  if (!process.env.OLD_MONGODB_URI) { console.error('OLD_MONGODB_URI is not set'); process.exit(1); }
  const foods = JSON.parse(fs.readFileSync(path.join(dir, 'foods.json'), 'utf8'));
  const nameMap = JSON.parse(fs.readFileSync(path.join(dir, 'name-map.json'), 'utf8'));
  const foodForName = loadFoodMatcher({ foods, nameMap });
  const names = await namesById();
  console.log(`${names.size} kept recipes with names`);

  const client = new MongoClient(process.env.OLD_MONGODB_URI);
  await client.connect();
  const docs = []; const vectors = [];
  const unresolvedLines = new Map(); const unresolvedNames = new Map();
  let missingNames = 0;
  try {
    const cursor = client.db('mealplan').collection('recipes').find({}, { projection: { embedText: 0 } }).sort({ _id: 1 });
    for await (const old of cursor) {
      const n = names.get(old._id);
      if (!n) missingNames++;
      const macros = recipeMacros({ ingredients: old.ingredients, names: n || [], servings: old.servings }, { foodForName });
      for (const l of macros.lines) {
        if (l.fdcId && l.grams !== null) continue;
        const key = l.line.toLowerCase().replace(/\s+/g, ' ').trim();
        unresolvedLines.set(key, (unresolvedLines.get(key) || 0) + 1);
        const why = `${l.name || '(no name)'}\t${l.fdcId ? 'no grams' : 'no food'}`;
        unresolvedNames.set(why, (unresolvedNames.get(why) || 0) + 1);
      }
      docs.push(toNewRecipeDoc(old, n || [], macros));
      vectors.push(shorten(Array.from(old.embedding.toFloat32Array())));
      if (docs.length % 2000 === 0) console.log(`${docs.length} recipes`);
    }
  } finally {
    await client.close();
  }
  fs.writeFileSync(path.join(dir, 'recipes.json'), JSON.stringify(docs));
  saveF32(path.join(dir, 'recipes.f32'), vectors);
  const md = report(docs, unresolvedLines, unresolvedNames);
  fs.writeFileSync(path.join(dir, 'recipes-report.md'), md);
  console.log(md.split('\n').slice(0, 5).join('\n'));
  console.log(`${missingNames} recipes had no names in filtered.jsonl`);
  console.log('wrote data/recipes.json, data/recipes.f32, data/recipes-report.md');
}

main().catch(e => { console.error(e.message); process.exit(1); });
