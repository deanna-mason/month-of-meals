const WEIGHT_G = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const VOLUME_ML = { tsp: 4.92892, tbsp: 14.7868, cup: 236.588, 'fl oz': 29.5735, pint: 473.176, quart: 946.353, ml: 1, l: 1000 };
const COUNT_UNITS = ['large', 'medium', 'small', 'whole', 'clove', 'slice', 'stalk', 'sprig', 'can', 'package', 'jar', 'bunch', 'head', 'pinch', 'dash', 'piece', 'fillet', 'breast', 'thigh', 'link', 'ear', 'leaf'];

const ALIASES = {
  g: 'g', gr: 'g', gms: 'g', gram: 'g', grams: 'g', kg: 'kg', kilogram: 'kg', kilograms: 'kg',
  oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb',
  tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', tbsp: 'tbsp', tbs: 'tbsp', tbl: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp',
  cup: 'cup', cups: 'cup', c: 'cup', 'fl oz': 'fl oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
  pint: 'pint', pints: 'pint', pt: 'pint', quart: 'quart', quarts: 'quart', qt: 'quart',
  ml: 'ml', milliliter: 'ml', milliliters: 'ml', l: 'l', liter: 'l', liters: 'l', litre: 'l', litres: 'l'
};

function singular(w) {
  if (w === 'leaves') return 'leaf';
  if (w.endsWith('ches') || w.endsWith('shes')) return w.slice(0, -2);
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

// Only the table's own keys count; plain lookups would match 'constructor' or '__proto__'.
const ownKey = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

function normalizeUnit(word) {
  if (!word) return null;
  // 'T' is tablespoon and 't' is teaspoon in old recipes; check case before lowercasing
  const cased = word.replace(/\.$/, '');
  if (cased === 'T') return { kind: 'volume', unit: 'tbsp' };
  if (cased === 't') return { kind: 'volume', unit: 'tsp' };
  const w = word.toLowerCase().replace(/\./g, '').trim();
  const u = ownKey(ALIASES, w) ?? ownKey(ALIASES, singular(w));
  if (u) return { kind: u in WEIGHT_G ? 'weight' : 'volume', unit: u };
  const s = singular(w);
  if (COUNT_UNITS.includes(s)) return { kind: 'count', unit: s };
  return null;
}

// Kitchen fractions: a number to the nearest whole, ¼, ⅓, ½, ⅔ or ¾ (1.46 -> 1.5, 0.32 -> ⅓)
const FRACTIONS = [[0, ''], [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'], [1, '']];
function friendly(n) {
  const whole = Math.floor(n);
  const [part] = FRACTIONS.reduce((best, f) => (Math.abs(n - whole - f[0]) < Math.abs(n - whole - best[0]) ? f : best));
  return whole + part;
}
// a friendly number as printed: "1 ½", "⅔", "3" (plain words and digits; no "~")
function fractionText(n) {
  const v = friendly(n);
  const whole = Math.floor(v + 1e-9);
  const sign = FRACTIONS.find(f => Math.abs(v - whole - f[0]) < 1e-9)?.[1] || '';
  return [whole || (sign ? '' : '0'), sign].filter(Boolean).join(' ');
}

// a count word for n of them: nouns take a plural ("2 cloves", "2 bunches"), sizes don't ("3 large")
const SIZES = ['large', 'medium', 'small', 'whole', 'extra large', 'jumbo'];
const plural = (word, n) => (n <= 1 || SIZES.includes(word) ? word : word === 'leaf' ? 'leaves' : /(ch|sh|s|x)$/.test(word) ? `${word}es` : `${word}s`);

module.exports = { normalizeUnit, WEIGHT_G, VOLUME_ML, COUNT_UNITS, friendly, fractionText, plural };
