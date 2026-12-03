// Kitchen measures for recipe cards: grams -> "1 ½ cups", "2 Tbsp", "3 large" from USDA portions. A count unit if the
// food has one, else spoon/cup, else ounces, else grams; an amount over 15% off the true grams goes to a smaller spoon.

const { PACKED_TEXT, mainWords, cannedTomato, CANNED_CUP_G } = require('../ingredients/grams');
const { normalizeUnit, VOLUME_ML, WEIGHT_G, COUNT_UNITS, friendly, fractionText, plural } = require('../units');

const KITCHEN_COUNTS = COUNT_UNITS.filter(u => !['pinch', 'dash'].includes(u));

// a portion's unit: its own unit field, or the first word of its label ("cup, chopped" -> cup)
function unitOf(p) {
  for (const word of [p.unit, String(p.label || '').split(/[,(]/)[0].trim()]) {
    const u = word ? normalizeUnit(word) : null;
    if (u) return u;
  }
  return null;
}

const gramsPerUnit = p => p.grams / (p.amount || 1);

// "a leaf" or "a sprig" is no way to measure herbs: cups and spoons instead
const NEVER_COUNTED = ['leaf', 'sprig'];
const PACKED_FOOD = /\b(canned|dried|dry(?! heat)|frozen|crushed|paste|sauce|puree|juice|powder)\b/i;
// USDA's fillet, breast and piece sizes rarely match a recipe's, so those go by weight
const BY_WEIGHT = ['fillet', 'breast', 'piece'];
// a count may be this far (15%) off the true grams
const MAX_ERROR = 0.15;
const SIZE_UNITS = ['large', 'medium', 'small', 'whole'];

// eggs are always counted, however many (nobody buys a cup of egg)
const EGG = /^eggs?\b/i;

function countMeasure(grams, portions, name, packed) {
  // a food with sizes (tomato, onion, pepper) is not counted in slices; bread, cheese and bacon only have slices
  const hasSizes = portions.some(x => SIZE_UNITS.includes(unitOf(x)?.unit));
  const eggs = EGG.test(name);
  const usable = portions.filter(x => {
    const u = unitOf(x);
    if (hasSizes && u?.unit === 'slice') return false;
    if (u?.kind !== 'count' || !KITCHEN_COUNTS.includes(u.unit) || NEVER_COUNTED.includes(u.unit)) return false;
    if (BY_WEIGHT.includes(u.unit) || (SIZE_UNITS.includes(u.unit) && packed)) return false;
    // a 5 g "large" enoki is no unit to count by (cloves of garlic are small and still counted)
    return gramsPerUnit(x) >= 10 || u.unit === 'clove';
  });
  // sizes first (a slice of onion is no way to count an onion), then the rest
  usable.sort((a, b) => SIZE_UNITS.includes(unitOf(b).unit) - SIZE_UNITS.includes(unitOf(a).unit));
  // every size that fits; keep the one whose rounded count is closest to the true grams
  let best = null;
  for (const p of usable) {
    const raw = grams / gramsPerUnit(p);
    if (!eggs && (raw < 0.4 || raw > 12.5)) continue;
    const rounded = raw < 3 ? Math.round(raw * 2) / 2 : Math.round(raw);
    const n = eggs ? Math.max(0.5, rounded) : Math.min(12, rounded);
    const error = Math.abs(n * gramsPerUnit(p) - grams) / grams;
    // errors within 5 points are a tie, and the earlier (primary) size wins: 7 large eggs, not 9 small
    if (n >= 0.5 && (!best || error < best.error - 0.05)) best = { error, text: `${fractionText(n)} ${plural(unitOf(p).unit, n)}` };
  }
  return best && (eggs || best.error <= MAX_ERROR) ? best.text : null;
}

// a spoon or cup amount: "⅛ tsp" (a real measuring spoon, too small a step for the shared fractions), else the
// usual "1 ½", "⅔"
const spoonText = (n, unit) => {
  if (unit === 'tsp') return `${n === 1 / 8 ? '⅛' : fractionText(n)} tsp`;
  if (unit === 'tbsp') return `${fractionText(n)} Tbsp`;
  return `${fractionText(n)} ${n > 1 ? 'cups' : 'cup'}`;
};

// USDA gives canned and cooked beans only a "can drained": a cup of drained beans is about 164 g
const BEANS = /\b(chickpeas|beans|lentils|peas)\b.*\b(canned|cooked|boiled|drained)\b/i;
const CANNED_CUP = [{ amount: 1, unit: 'cup', label: 'cup', grams: CANNED_CUP_G }];
const BEAN_CUP = { amount: 1, unit: 'cup', label: 'cup', grams: 164 };

// a food's grams per ml: a plain "cup" or "tbsp" portion first, then any volume portion; null with none
function gramsPerMl(portions, name = '') {
  const volumes = portions.filter(x => unitOf(x)?.kind === 'volume');
  const p = volumes.find(x => !/,/.test(x.label || '')) || volumes[0] || (BEANS.test(name) ? BEAN_CUP : null);
  return p ? gramsPerUnit(p) / VOLUME_ML[unitOf(p).unit] : null;
}

function volumeMeasure(grams, portions, name) {
  // the food's density gives every spoon and cup
  const gPerMl = gramsPerMl(portions, name);
  if (!gPerMl) return null;
  const ml = grams / gPerMl;
  // worked out from grams in this order so ties between two fractions round the same way
  const tsp = grams / (gPerMl * VOLUME_ML.tsp), tbsp = tsp / 3, cups = tbsp / 16;
  const option = (n, unit) => ({ n, unit, error: Math.abs(n * VOLUME_ML[unit] - ml) / ml });
  // pick the unit by the rounded amount, so 2.95 tsp reads "1 Tbsp", not "3 tsp"
  let first, finer = [];
  if (friendly(tsp) < 3) {
    if (tsp < 1 / 8) return 'a pinch';
    first = option(friendly(tsp), 'tsp');
    finer = [option(1 / 8, 'tsp')];
  } else if (friendly(tbsp) < 4) {
    first = option(friendly(tbsp), 'tbsp');
    finer = [option(friendly(tsp), 'tsp')];
  } else {
    first = option(friendly(cups), 'cup');
    if (tbsp <= 16) finer = [option(Math.round(tbsp * 2) / 2, 'tbsp')];
  }
  // the shared fractions leave gaps (⅓ to ½ cup is 20% either side): when the usual pick is over 15% off, use the
  // closest of it and the next smaller spoon
  if (first.error > MAX_ERROR) for (const o of finer) if (o.n > 0 && o.error < first.error) first = o;
  return spoonText(first.n, first.unit);
}

// fish and shellfish are bought and cooked by the ounce, though USDA often lists only fillets
const SEAFOOD = /^(fish|crustaceans|mollusks|salmon|whitefish|sea bass|tuna|mackerel|trout|cod|halibut|tilapia|snapper|sardines?|anchov(?:y|ies)|shrimp|prawns?|scallops?|crab)\b/i;
const SEAFOOD_GROUP = 'Finfish and Shellfish Products';

function ounceMeasure(grams, portions, name, group) {
  if (group !== SEAFOOD_GROUP && !SEAFOOD.test(name || '') && !portions.some(x => unitOf(x)?.unit === 'oz')) return null;
  const n = friendly(grams / WEIGHT_G.oz);
  if (n >= 16) return `${fractionText(Math.round(grams / WEIGHT_G.lb * 4) / 4)} lb`;
  return n > 0 ? `${fractionText(n)} oz` : null;
}

// Known data issue, left on purpose: USDA 173475 "Spearmint, fresh" gives 2 tbsp = 11.4 g (~3.5x peppermint). Grams
// are made with the same portion (lib/ingredients/grams.js), so "1 cup mint" round-trips; fixing it only here would
// print ~3 ½ cups. grams of a food -> a kitchen measure; food: { portions: [{ amount, unit, label, grams }] }
// text: the recipe's own words for the line, when there are some
function kitchenMeasure(grams, food, text = '') {
  const portions = (food?.portions || []).filter(p => p.grams > 0);
  const name = food?.name || '';
  const canned = cannedTomato(name, text);
  // canned in the recipe but fresh in USDA ("crushed tomatoes" as raw tomatoes): no "½ large", a cup instead
  return countMeasure(grams, portions, name, PACKED_FOOD.test(name) || PACKED_TEXT.test(mainWords(text)))
    || volumeMeasure(grams, canned ? CANNED_CUP : portions, name) || ounceMeasure(grams, portions, name, food?.group) || `${Math.round(grams).toLocaleString('en-US')} g`;
}

// grams of a recipe's own volume ("2 tablespoons") of a food; null when the food has no density
function volumeGrams(qty, unit, food, text = '') {
  const portions = cannedTomato(food?.name, text) ? CANNED_CUP : (food?.portions || []).filter(p => p.grams > 0);
  const gPerMl = gramsPerMl(portions, food?.name || '');
  return gPerMl && VOLUME_ML[unit] ? qty * VOLUME_ML[unit] * gPerMl : null;
}

module.exports = { kitchenMeasure, volumeGrams };
