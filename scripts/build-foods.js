const fs = require('fs'); const path = require('path');
const { parse } = require('csv-parse/sync');
const { buildFoods, mergeSources } = require('../lib/usda/fdc');

const root = path.join(__dirname, '..', 'data', 'raw', 'usda');

// zips unzip into a folder that may hold one more folder, so search by file name
function find(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const hit = find(p, name); if (hit) return hit; }
  }
  return null;
}

function load(dir, name) {
  const file = find(dir, name);
  if (!file) throw new Error(`${name} not found under ${dir}. Run npm run usda:fetch first.`);
  return parse(fs.readFileSync(file), { columns: true, skip_empty_lines: true, bom: true, relax_quotes: true });
}

function build(prefix, listFile, source) {
  const dir = fs.readdirSync(root, { withFileTypes: true }).find(e => e.isDirectory() && e.name.includes(prefix));
  if (!dir) throw new Error(`No ${prefix} folder in ${root}. Run npm run usda:fetch first.`);
  const d = path.join(root, dir.name);
  const ids = new Set(load(d, listFile).map(r => r.fdc_id));
  const foods = load(d, 'food.csv').filter(f => ids.has(f.fdc_id));
  const docs = buildFoods({
    source, foods,
    nutrients: load(d, 'food_nutrient.csv').filter(n => ids.has(n.fdc_id)),
    portions: load(d, 'food_portion.csv').filter(p => ids.has(p.fdc_id)),
    units: load(d, 'measure_unit.csv'),
    categories: load(d, 'food_category.csv')
  });
  console.log(`${source}: ${docs.length} kept, ${foods.length - docs.length} dropped`);
  return docs;
}

const sr = build('sr_legacy', 'sr_legacy_food.csv', 'sr');
const foundation = build('foundation', 'foundation_food.csv', 'foundation');
const merged = mergeSources(foundation, sr);
console.log(`merged: ${sr.length + foundation.length - merged.length} same-name merges, ${merged.length} docs`);
fs.mkdirSync(path.join(__dirname, '..', 'data'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'data', 'foods.json'), JSON.stringify(merged));
