// How well ingredient lines resolve: right USDA food, grams within 25 % of a hand label. npm run eval:lines (add --
// --sample to print seeded random lines to label)
const fs = require('fs'); const path = require('path');
const { recipeMacros } = require('../lib/usda/recipe-macros');
const { loadFoodMatcher } = require('../lib/ingredients/food-matcher');

const dir = path.join(__dirname, '..', 'data');
const LABELS = path.join(__dirname, '..', 'test', 'fixtures', 'labeled-lines.json');
const SEED = 8;
const CANDIDATES = 80;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

function sample() {
  const docs = JSON.parse(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8'));
  const all = [];
  for (const d of docs) for (const line of d.ingredients || []) all.push({ line, names: d.names, id: d._id });
  const r = rng(SEED);
  // more than 50 so the labeler can skip headers and other non-food lines, in order, and say which
  const out = [];
  for (let i = 0; i < CANDIDATES; i++) out.push(all[Math.floor(r() * all.length)]);
  console.log(JSON.stringify(out, null, 1));
}

function evaluate() {
  const foods = JSON.parse(fs.readFileSync(path.join(dir, 'foods.json'), 'utf8'));
  const byId = new Map(foods.map(f => [f.fdcId, f]));
  const nameMap = JSON.parse(fs.readFileSync(path.join(dir, 'name-map.json'), 'utf8'));
  const foodForName = loadFoodMatcher({ foods, nameMap });
  const labels = JSON.parse(fs.readFileSync(LABELS, 'utf8'));
  let foodOk = 0, gramsOk = 0;
  const misses = [];
  for (const lab of labels) {
    const got = recipeMacros({ ingredients: [lab.line], names: lab.names, servings: 1 }, { foodForName }).lines[0];
    const food = got?.fdcId ? byId.get(got.fdcId) : null;
    const fOk = !!food && food.name.toLowerCase().includes(lab.food.toLowerCase());
    const g = got?.grams ?? null;
    const gOk = (g === 0 && lab.grams === 0) || (g !== null && lab.grams > 0 && Math.abs(g - lab.grams) <= 0.25 * lab.grams);
    if (fOk) foodOk++;
    if (gOk) gramsOk++;
    if (!fOk || !gOk) misses.push(`${fOk ? ' ' : 'F'}${gOk ? ' ' : 'G'} ${lab.line}\n     want ${lab.food} ${lab.grams} g | got ${food ? food.name : '-'} ${g ?? '-'} g (${got?.how ?? 'no grams'})`);
  }
  const pct = n => `${(100 * n / labels.length).toFixed(0)} %`;
  console.log(`${labels.length} labeled lines`);
  console.log(`food accuracy:  ${foodOk}/${labels.length} (${pct(foodOk)})  target 80 %`);
  console.log(`grams accuracy: ${gramsOk}/${labels.length} (${pct(gramsOk)})  target 70 %`);
  console.log('\nmisses (F = wrong food, G = grams off by more than 25 %):');
  console.log(misses.join('\n'));
}

if (process.argv.includes('--sample')) sample(); else evaluate();
