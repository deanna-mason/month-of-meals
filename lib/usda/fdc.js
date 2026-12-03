const { normalizeUnit } = require('../units');

const NUTRIENTS = { protein: 1003, fat: 1004, carbs: [1005, 1050], fiber: 1079, sodium: 1093, energy: [1008, 2048, 2047] };
const round1 = x => Math.round(x * 10) / 10;
const SKIP_UNITS = ['1010', '1011', '1061', '1062'];

function firstOf(values, ids) {
  for (const id of ids) if (values.has(id)) return values.get(id);
  return undefined;
}

function portionUnit(row, unitNames) {
  if (row.measure_unit_id !== '9999') return normalizeUnit(unitNames.get(row.measure_unit_id));
  const words = (row.modifier || '').split(/[\s,(]+/).filter(Boolean);
  if (/^fl$/i.test(words[0]) && /^oz/i.test(words[1] || '')) return normalizeUnit('fl oz');
  return normalizeUnit(words[0]);
}

function buildFoods({ foods, nutrients, portions, units, categories, source }) {
  const unitNames = new Map(units.map(u => [u.id, u.name]));
  const groups = new Map(categories.map(c => [c.id, c.description]));
  const byFood = new Map();
  for (const n of nutrients) {
    // an empty amount is "not measured", not zero
    if (n.amount === '' || n.amount === undefined) continue;
    if (!byFood.has(n.fdc_id)) byFood.set(n.fdc_id, new Map());
    byFood.get(n.fdc_id).set(Number(n.nutrient_id), Number(n.amount));
  }
  const portionsByFood = new Map();
  for (const p of portions) {
    const grams = Number(p.gram_weight);
    // 1010/1011/1061/1062 are Foundation gram weights, not household measures
    if (!(grams > 0) || SKIP_UNITS.includes(p.measure_unit_id)) continue;
    const u = portionUnit(p, unitNames);
    const label = p.modifier || p.portion_description || unitNames.get(p.measure_unit_id) || '';
    const entry = { amount: Number(p.amount) || 1, unit: u?.unit ?? null, kind: u?.kind ?? null, label, grams };
    if (!portionsByFood.has(p.fdc_id)) portionsByFood.set(p.fdc_id, []);
    portionsByFood.get(p.fdc_id).push([Number(p.seq_num), entry]);
  }
  const docs = [];
  for (const f of foods) {
    const v = byFood.get(f.fdc_id) || new Map();
    const protein = v.get(NUTRIENTS.protein);
    const fat = v.get(NUTRIENTS.fat);
    const carbs = firstOf(v, NUTRIENTS.carbs);
    let kcal = firstOf(v, NUTRIENTS.energy);
    if (kcal === undefined && [protein, fat, carbs].every(x => x !== undefined)) kcal = 4 * protein + 4 * carbs + 9 * fat;
    // a food we can't count isn't worth keeping
    if ([kcal, protein, fat, carbs].some(x => x === undefined || Number.isNaN(x))) continue;
    const missing = ['fiber', 'sodium'].filter(k => !v.has(NUTRIENTS[k]));
    docs.push({
      _id: `fdc-${f.fdc_id}`, fdcId: Number(f.fdc_id), name: f.description,
      group: groups.get(f.food_category_id) || null, source,
      per100: {
        kcal: round1(kcal), protein: round1(protein), carbs: round1(carbs), fat: round1(fat),
        fiber: round1(v.get(NUTRIENTS.fiber) ?? 0), sodium: Math.round(v.get(NUTRIENTS.sodium) ?? 0)
      },
      missing,
      portions: (portionsByFood.get(f.fdc_id) || []).sort((a, b) => a[0] - b[0]).map(([, e]) => e)
    });
  }
  return docs;
}

// Foundation is newer lab data; SR Legacy has the household portions. Same name: keep both strengths.
function mergeSources(foundationDocs, srDocs) {
  const srByName = new Map(srDocs.map(d => [d.name.toLowerCase(), d]));
  const used = new Set();
  const out = foundationDocs.map(f => {
    const s = srByName.get(f.name.toLowerCase());
    if (!s) return f;
    used.add(s._id);
    // Foundation often lacks fiber/sodium; SR has them
    const per100 = { ...f.per100 };
    const missing = [];
    for (const k of f.missing || []) {
      if ((s.missing || []).includes(k)) missing.push(k);
      else per100[k] = s.per100[k];
    }
    return { ...f, per100, missing, portions: [...f.portions, ...s.portions] };
  });
  return [...out, ...srDocs.filter(s => !used.has(s._id))];
}

module.exports = { NUTRIENTS, buildFoods, mergeSources };
