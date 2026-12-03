const { normalizeUnit, WEIGHT_G } = require('../units');

const FRACTIONS = { '½': ' 1/2', '⅓': ' 1/3', '⅔': ' 2/3', '¼': ' 1/4', '¾': ' 3/4', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8' };
// mixed number first, then a fraction, then a plain number, so "1/2" isn't read as "1"
const NUM = String.raw`\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|\.\d+`;
const CONTAINER_WEIGHT = new RegExp(String.raw`^(${NUM})[\s-]*(ounces?|oz|pounds?|lbs?|grams?|g)\.?\s+(?=(cans?|packages?|jars?|bags?|boxes|box|containers?|bottles?|cartons?)\b)`, 'i');
const ONLY_SEASONING = /^(?:(?:kosher|sea|fine|coarse|freshly|fresh|ground|cracked|black|white|table|and|or|&|salt|pepper)[\s,]*)+$/i;
const QTY = new RegExp(String.raw`^(${NUM})(?:\s*(?:-|to|or)\s*(${NUM}))?\+?\s*`, 'i');
// "6 to 8 ounces" is a range: use the middle
const WEIGHT_IN = new RegExp(String.raw`(${NUM})(?:\s*(?:-|to)\s*(${NUM}))?[\s-]*(pounds?|lbs?|ounces?|oz|grams?|g|kg)\b`, 'i');
const TO_TASTE = /to taste|as needed|for garnish|for serving|optional|pinch|cooking spray/i;
// leftover words from split lines ("Ingredients", "or", ", divided") carry no food
const JUNK = /^(ingredients?|or|and|divided|optional|see note|note|for the|garnish)$/;

function num(text) {
  const t = text.trim();
  const mixed = t.match(/^(\d+)[\s-]+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = t.match(/^(\d+)\/(\d+)$/);
  // "31/2" lost its space: 3 1/2. Only when the last digit makes a proper fraction of 2, 3, 4 or 8.
  if (frac && frac[1].length > 1 && ['2', '3', '4', '8'].includes(frac[2]) && Number(frac[1].slice(-1)) < Number(frac[2])) {
    return Number(frac[1].slice(0, -1)) + Number(frac[1].slice(-1)) / Number(frac[2]);
  }
  if (frac) return Number(frac[2]) === 0 ? null : Number(frac[1]) / Number(frac[2]);
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function weightGrams(text) {
  const m = text.match(WEIGHT_IN);
  if (!m) return null;
  const a = num(m[1]);
  const b = m[2] ? num(m[2]) : null;
  const n = a === null || !m[2] ? a : b === null ? null : (a + b) / 2;
  const u = normalizeUnit(m[3]);
  return n === null || !u ? null : Math.round(n * WEIGHT_G[u.unit]);
}

function parseLine(line) {
  const raw = line ?? '';
  let s = raw.replace(/&nbsp;?/gi, ' ').replace(/&amp;/gi, '&').replace(/[½⅓⅔¼¾⅛⅜⅝⅞]/g, c => FRACTIONS[c]).replace(/\s+/g, ' ').trim();
  const out = { raw, header: false, toTaste: false, qty: null, unit: null, kind: null, size: null, parenGrams: null, altGrams: null, name: '' };
  const bare = s.replace(/\([^)]*\)/g, ' ').replace(/[^a-z]+/gi, ' ').trim().toLowerCase();
  if (!bare || JUNK.test(bare) || /:$/.test(s) || /^(makes|serves|yield|for the)\b/i.test(s)) return { ...out, header: true };

  const zestOnly = /^(?:finely\s+)?(?:grated\s+)?zest\s+(?:from|of)\s/i.test(s);
  // "Juice of 1 lemon" is about one lemon's worth; "About", "Scant" don't change the amount
  s = s.replace(/^(?:fresh\s+)?(?:(?:grated\s+)?zest\s+and\s+)?juice(?:\s+and\s+(?:grated\s+)?zest)?\s+(?:from|of)\s+/i, '')
    .replace(/^(?:about|approximately|approx\.?|scant|heaping|generous|rounded)\s+/i, '')
    .replace(/^half\s+(?:of\s+)?(?:an?\s+)?/i, '0.5 ')
    .replace(/^(dash|pinch|splash)\b/i, '1 $1');
  // "a pinch", "an onion", "one can"
  s = s.replace(/^(a|an|one)\s+/i, '1 ');
  const q = s.match(QTY);
  if (q) {
    const a = num(q[1]);
    const b = q[2] ? num(q[2]) : null;
    out.qty = a === null ? null : b === null ? a : (a + b) / 2;
    s = s.slice(q[0].length);
  }
  // "(14.5-ounce) can": the weight of one can
  const paren = s.match(/^\(([^)]*)\)\s*/);
  if (paren) {
    // "(about 8 ounces each)" is one item; "(about 1 pound)" is the total
    if (/about/i.test(paren[1]) && !/each/i.test(paren[1])) out.altGrams = weightGrams(paren[1]);
    else out.parenGrams = weightGrams(paren[1]);
    s = s.slice(paren[0].length);
  }
  // "1 15-ounce can": same as "1 (15-ounce) can"
  const container = out.parenGrams === null && s.match(CONTAINER_WEIGHT);
  if (container) {
    out.parenGrams = weightGrams(container[0]);
    s = s.slice(container[0].length);
  }
  if (out.qty !== null) {
    // "225g/8oz noodles": keep the first measure, drop its twin
    s = s.replace(/^([a-z]+\.?)\/(?:\d[\d\s\/.]*)\s?(?:fl\.?\s?oz|[a-z]+)\.?(?=\s|$)/i, '$1');
    const words = s.split(' ');
    const two = normalizeUnit(`${words[0]} ${words[1] || ''}`.trim());
    const one = two && two.unit === 'fl oz' ? two : normalizeUnit(words[0]);
    if (one) {
      out.unit = one.unit;
      out.kind = one.kind;
      if (['large', 'medium', 'small'].includes(one.unit)) out.size = one.unit;
      s = words.slice(one.unit === 'fl oz' && two ? 2 : 1).join(' ');
    }
  } else {
    // a bare "Salt" or "Kosher salt and black pepper" line is seasoning to taste
    out.toTaste = TO_TASTE.test(s) || (/salt|pepper/i.test(s) && ONLY_SEASONING.test(s));
  }
  const rest = s.split(',').slice(1).join(',') + ' ' + (s.match(/\(([^)]*)\)/)?.[1] || '');
  if (out.altGrams === null && /about|approx|\bg\b|pound|ounce/i.test(rest)) {
    // "(6 ounces each)" is one item's weight, so the count still multiplies it
    if (/\beach\b/i.test(rest)) { if (out.parenGrams === null) out.parenGrams = weightGrams(rest); }
    else out.altGrams = weightGrams(rest);
  }
  if (zestOnly) out.toTaste = true;
  // "skinless, boneless chicken breasts" is chicken breasts
  s = s.replace(/^(?:(?:skinless|boneless|bone-in|skin-on|seedless|pitted|unpeeled)\s*,?\s*(?:and\s+)?)+/i, '');
  // "vegetable, canola, or peanut oil" and "vegetable or canola oil": the last choice names the food
  const list = s.match(/^(?:[a-z-]+,\s*)+or\s+([^,(]+)/i);
  let first = list ? list[1] : s.split(',')[0];
  if (!list && /\sor\s/i.test(first)) first = first.split(/\s+or\s+/i).pop();
  out.name = first.replace(/\([^)]*\)/g, '').replace(/^of\s+/i, '').trim().toLowerCase();
  return out;
}

module.exports = { parseLine };
