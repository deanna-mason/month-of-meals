// data/foods.json + the FoodKeeper file -> data/storage.json (fdcId -> storage) and a report to eyeball.
const fs = require('fs');
const path = require('path');
const { readProducts } = require('../lib/storage/foodkeeper');
const { storageFor } = require('../lib/storage/match-storage');

const DATA = path.join(__dirname, '..', 'data');

function buildStorage(foods, products) {
  const storage = {};
  for (const f of foods) {
    const s = storageFor(f, products);
    if (s) storage[f.fdcId] = s;
  }
  return storage;
}

function storageReport(foods, storage, products, sampleSize = 30) {
  const byGroup = new Map();
  for (const f of foods) {
    const g = byGroup.get(f.group) || { total: 0, matched: 0 };
    g.total++;
    if (storage[f.fdcId]) g.matched++;
    byGroup.set(f.group, g);
  }
  const productName = new Map(products.map(p => [p.ID, p.Name + (p.Name_subtitle ? ` (${p.Name_subtitle})` : '')]));
  const matched = foods.filter(f => storage[f.fdcId]).sort((a, b) => a.fdcId - b.fdcId);
  const step = Math.max(1, Math.floor(matched.length / sampleSize));
  const sample = matched.filter((_, i) => i % step === 0).slice(0, sampleSize);
  const days = t => (t ? `${t.min}–${t.max} d` : '–');
  const total = Object.keys(storage).length;
  return [
    '# Storage matches (FoodKeeper → USDA foods)', '',
    `${total} of ${foods.length} foods matched (${Math.round((100 * total) / Math.max(1, foods.length))}%).`, '',
    '| Group | Matched | Total |', '|---|---|---|',
    ...[...byGroup].sort((a, b) => b[1].total - a[1].total).map(([g, c]) => `| ${g} | ${c.matched} | ${c.total} |`), '',
    `## ${sample.length} sample matches`, '',
    '| Food | FoodKeeper product | Fridge | Freezer | Pantry |', '|---|---|---|---|---|',
    ...sample.map(f => {
      const s = storage[f.fdcId];
      return `| ${f.name} | ${productName.get(s.productId)} | ${days(s.fridge)} | ${days(s.freezer)} | ${days(s.pantry)} |`;
    }), ''
  ].join('\n');
}

function main() {
  const foods = JSON.parse(fs.readFileSync(path.join(DATA, 'foods.json'), 'utf8'));
  const products = readProducts(JSON.parse(fs.readFileSync(path.join(DATA, 'raw', 'foodkeeper', 'foodkeeper.json'), 'utf8')));
  const storage = buildStorage(foods, products);
  fs.writeFileSync(path.join(DATA, 'storage.json'), JSON.stringify(storage));
  fs.writeFileSync(path.join(DATA, 'storage-report.md'), storageReport(foods, storage, products));
  console.log(`${Object.keys(storage).length} of ${foods.length} foods have storage times. Report: data/storage-report.md`);
}

if (require.main === module) main();

module.exports = { buildStorage, storageReport };
