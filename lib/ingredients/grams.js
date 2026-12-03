const { WEIGHT_G, VOLUME_ML } = require('../units');

const SIZES = ['large', 'medium', 'small', 'whole'];
const COUNT_DEFAULTS = { can: 400, head: 40, pinch: 0.4, dash: 0.6, egg: 50, clove: 3, garlic: 3, onion: 110, shallot: 40, lemon: 85, lime: 67, tomato: 123, potato: 213, carrot: 61, 'bell pepper': 119, pepper: 119, zucchini: 196, avocado: 150, banana: 118, apple: 182, tortilla: 45, 'chicken breast': 174, breast: 174, thigh: 116, fillet: 150, filet: 150, bay: 0.2, leaf: 0.2, sprig: 1, stalk: 40, celery: 40, scallion: 15, 'green onion': 15, jalapeno: 14, chile: 14, cucumber: 300, bun: 60, slice: 28,
  // From SR Legacy portions (large yolk/white, medium ear, leek, beet, medium radish, fennel bulb); a cinnamon stick
  // is about 3 g
  'egg yolk': 17, yolk: 17, 'egg white': 33, 'cinnamon stick': 3, ear: 102, leek: 89, beet: 82, radish: 4.5, 'fennel bulb': 234 };

// a can, jar or carton in the recipe's words, before any "; canned are also fine" alternative
const PACKED_TEXT = /\b(cans?|jars?|cartons?|crushed|canned|puree|paste|sauce)\b/i;
const mainWords = text => String(text).split(/;|\bor\b/i)[0];
// USDA has no canned portion for these tomatoes: a cup of canned tomatoes is about 240 g, a fresh cup (149 g) is far less
const CANNED_CUP_G = 240;
const cannedTomato = (foodName, text) => /^tomatoes?\b.*\braw\b/i.test(foodName || '') && PACKED_TEXT.test(mainWords(text));

const singular = w => (w === 'leaves' ? 'leaf' : w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('oes') ? w.slice(0, -2) : w.endsWith('s') ? w.slice(0, -1) : w);
const perItem = p => p.grams / (p.amount || 1);
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function countDefault(parsed) {
  // a container or unit ("1 can tomatoes", "1 head garlic") weighs what the unit weighs, not one tomato
  if (parsed.unit && !SIZES.includes(parsed.unit)) return COUNT_DEFAULTS[parsed.unit] ?? null;
  const words = parsed.name.split(/\s+/).map(singular);
  const lastTwo = words.slice(-2).join(' ');
  const g = COUNT_DEFAULTS[lastTwo] ?? COUNT_DEFAULTS[words.at(-1)] ?? COUNT_DEFAULTS[parsed.unit];
  return g === undefined ? null : g;
}

function lineGrams(parsed, food) {
  if (parsed.toTaste) return { grams: 0, how: 'to-taste' };
  if (parsed.altGrams) return { grams: parsed.altGrams, how: 'alt-weight' };
  if (parsed.qty === null) return { grams: null, how: null };
  const q = parsed.qty;
  if (parsed.kind === 'weight') return { grams: q * WEIGHT_G[parsed.unit], how: 'weight' };
  if (parsed.parenGrams) return { grams: q * parsed.parenGrams, how: 'paren' };
  const portions = food?.portions || [];
  if (parsed.kind === 'volume' && VOLUME_ML[parsed.unit] && cannedTomato(food?.name, parsed.raw)) {
    return { grams: q * VOLUME_ML[parsed.unit] / VOLUME_ML.cup * CANNED_CUP_G, how: 'canned-cup' };
  }
  if (parsed.kind === 'volume') {
    // "1 cup sliced almonds": the cup portion labeled "sliced" beats the first cup portion
    const sameUnit = portions.filter(p => p.unit === parsed.unit);
    const nameWords = parsed.name.split(/[^a-z]+/);
    const same = sameUnit.find(p => (p.label || '').toLowerCase().split(/[^a-z]+/).some(w => w.length > 3 && w !== 'cups' && nameWords.includes(w))) || sameUnit[0];
    if (same) return { grams: q * perItem(same), how: 'portion' };
    const anyVol = portions.find(p => p.kind === 'volume' && VOLUME_ML[p.unit]);
    if (anyVol) return { grams: q * VOLUME_ML[parsed.unit] * perItem(anyVol) / VOLUME_ML[anyVol.unit], how: 'volume-from-portion' };
    return { grams: null, how: null };
  }
  // a count ("2 large eggs", "1 onion", "3 cloves")
  const word = parsed.size || parsed.unit;
  const re = word && new RegExp(`\\b${escapeRe(word)}`, 'i');
  const named = re && portions.find(p => re.test(p.label || ''));
  if (named) return { grams: q * perItem(named), how: 'count-portion' };
  // "1 onion": a medium one when USDA lists it, since SR often lists "large" first
  const medium = !parsed.unit && portions.find(p => /\bmedium\b/i.test(p.label || ''));
  if (medium) return { grams: q * perItem(medium), how: 'count-portion' };
  const firstCount = portions.find(p => (p.kind === 'count' || p.kind == null) && !/^serving/i.test(p.label || ''));
  if (firstCount && (!parsed.unit || SIZES.includes(parsed.unit))) return { grams: q * perItem(firstCount), how: 'count-portion' };
  const d = countDefault(parsed);
  return d === null ? { grams: null, how: null } : { grams: q * d, how: 'count-default' };
}

module.exports = { lineGrams, COUNT_DEFAULTS, PACKED_TEXT, mainWords, cannedTomato, CANNED_CUP_G };
