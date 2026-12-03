// A shopping row's plain name, and which USDA foods are the same buy (USDA names are for lookups, not shoppers).

const { shortFood } = require('../pages/shop-food');

// name parts that don't change what is bought: enriched and unenriched rice is one bag, roasted chicken is bought raw
const NOT_THE_BUY = /^(raw|fresh|enriched|unenriched|regular|without salt|with salt|drained|unprepared|year round average|cooked|roasted|boiled|grilled|baked|braised|stewed|broiled|steamed|hard-boiled)$/i;
function sameFoodKey(name) {
  return String(name || '').replace(/\s*\(.*?\)/g, '').toLowerCase().replace(/\bbroiler or fryers\b/, 'broilers or fryers')
    .split(/,\s*/).map(p => p.trim()).filter(p => p && !NOT_THE_BUY.test(p)).join(', ');
}

// parts bought whole, with grams of whole per gram of part (egg 50 g / white 34 g; lemon 58 g / juice 48 g, zest 6 g)
const EGGS = 171287, LEMONS = 167746, LIMES = 168155;
const BOUGHT_AS = [
  { when: /^Eggs?,.*\begg whites?\b|^Egg, white\b/i, base: EGGS, factor: 50 / 34 },
  { when: /^Egg, whole, (raw, fresh|cooked, hard-boiled)/i, base: EGGS, factor: 1 },
  { when: /^Lemon juice, raw/i, base: LEMONS, factor: 58 / 48 },
  { when: /^Lemon peel, raw/i, base: LEMONS, factor: 58 / 6 },
  { when: /^Lemons, raw/i, base: LEMONS, factor: 1 },
  { when: /^Lime juice, raw/i, base: LIMES, factor: 67 / 44 },
  { when: /^Limes, raw/i, base: LIMES, factor: 1 }
];
const boughtAs = food => BOUGHT_AS.find(b => b.when.test(food?.name || '')) || null;
const BASE_IDS = [...new Set(BOUGHT_AS.map(b => b.base))];

// leftovers: USDA names with no good recipe words to stand in for them
const NAMES = [
  [/^Egg, whole, raw, fresh/i, 'Eggs'],
  [/^Lemons, raw/i, 'Lemons'],
  [/^Limes, raw/i, 'Limes'],
  [/^Water convolvulus/i, 'Water spinach'],
  [/^Alcoholic beverage, wine, table, white/i, 'White wine'],
  [/^Alcoholic beverage, wine, table, red/i, 'Red wine'],
  [/^Alcoholic beverage, rice \(sake\)/i, 'Sake'],
  [/^Alcoholic beverage, beer/i, 'Beer'],
  [/^Alcoholic beverage/i, 'Wine or spirits: check the recipe'],
  [/^Pork, cured, bacon/i, 'Bacon'],
  [/^Pork, cured, ham/i, 'Ham'],
  [/^Pork, cured/i, 'Cured pork'],
  [/^Sugars, granulated/i, 'Sugar']
];
const leftoverName = usda => NAMES.find(([re]) => re.test(usda || ''))?.[1] || null;

// half-parsed line names are no name: "boil", "fresh squeezed juice from", "part 1"
const NOT_A_NAME = /^(boil|spice|liquid|liquid made|part \d+)$|\b(from|of|and|or)$/i;
const usable = n => n && !/,/.test(n) && !NOT_A_NAME.test(n);
// "fresh cilantro" and "cilantro", "carrot" and "carrots" are the same words
const plainWords = n => n.toLowerCase().replace(/^(fresh|freshly chopped|chopped)\s+/, '').replace(/(es|s)$/, '');
const upperFirst = t => t.charAt(0).toUpperCase() + t.slice(1);

// food: the row's USDA food; lineNames: the recipe words it was matched from (plate items carry USDA names, skipped)
function shopName(food, lineNames = [], { base = false } = {}) {
  const usda = food?.name || '';
  // a part bought whole ("egg whites" as eggs) takes the whole food's name
  if (base && leftoverName(usda)) return leftoverName(usda);
  const names = lineNames.map(n => String(n || '').trim()).filter(n => n && n !== usda);
  const good = names.filter(usable);
  if (good.length && good.length === names.length && new Set(good.map(plainWords)).size === 1) {
    // the most used way of writing it, "fresh" dropped
    const counts = new Map();
    for (const n of good) { const t = n.replace(/^(fresh|freshly chopped)\s+/i, ''); counts.set(t, (counts.get(t) || 0) + 1); }
    const top = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    // a list says "Carrots", whichever way the recipes wrote it
    return upperFirst([...counts.keys()].find(t => t === `${top}s` || t === `${top}es`) || top);
  }
  const cleaned = usda.replace(/\s+made from\b[^,]*/i, '').split(/,\s*/).filter(part => !NOT_THE_BUY.test(part.trim())).join(', ');
  return leftoverName(usda) || shortFood(cleaned) || usda;
}

module.exports = { shopName, sameFoodKey, boughtAs, leftoverName, BASE_IDS };
