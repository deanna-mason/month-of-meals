const { parseLine } = require('../ingredients/parse-line');
const { lineGrams } = require('../ingredients/grams');

const MIN_COVERAGE = 0.7;
const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sodium'];

const PINS = require('../ingredients/pins.json');
const isJunkPin = n => PINS[n] === null;
// cut words: "tilapia filets" is tilapia; the bare word alone ("filets") names no food
const CUTS = new Set(['filets', 'fillets', 'steaks']);
const withoutCut = n => {
  const w = n.split(/\s+/);
  return w.length > 1 && CUTS.has(w.at(-1)) ? w.slice(0, -1).join(' ') : null;
};

// The longest name in the line wins; a shorter one stands in only when it's the longest's head noun ("smoked chicken"
// -> "chicken") or the longest is a junk pin. Never "chili oil" -> "chili".
function nameForLine(line, names, hasFood, isJunk = isJunkPin) {
  const l = line.toLowerCase();
  const found = [];
  for (const n of names || []) {
    const name = n.toLowerCase().trim();
    // whole words only: 'ice' must not match "rice", nor 'oil' "boil"
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (name && new RegExp(`(^|[^a-z])${esc}($|[^a-z])`).test(l)) found.push(name);
  }
  if (!found.length) return null;
  found.sort((a, b) => b.length - a.length);
  const best = found[0];
  if (!hasFood || hasFood(best)) return best;
  const ok = isJunk(best) ? n => true : n => best.endsWith(' ' + n) || withoutCut(best) === n;
  return found.find(n => n !== best && ok(n) && hasFood(n)) ?? best;
}

function knownTail(name, foodForName) {
  const words = (name || '').split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const t = words.slice(i).join(' ');
    if (CUTS.has(t)) break;
    if (foodForName(t)) return t;
    const bare = withoutCut(t);
    if (bare && foodForName(bare)) return bare;
  }
  return null;
}

function recipeMacros({ ingredients = [], names = [], servings }, { foodForName }) {
  const totals = Object.fromEntries(KEYS.map(k => [k, 0]));
  const lines = [];
  let countable = 0, resolved = 0, saltToTaste = false;
  for (const line of ingredients) {
    const parsed = parseLine(line);
    if (parsed.header) continue;
    if (parsed.toTaste) {
      if (/salt/i.test(line)) saltToTaste = true;
      continue;
    }
    countable++;
    let name = nameForLine(line, names, n => !!foodForName(n)) ?? parsed.name;
    let food = name ? foodForName(name) : null;
    // no food yet: try the parser's name, then its shorter tails ("fresh lemon juice" -> "lemon juice")
    const tail = !food && knownTail(parsed.name, foodForName);
    if (tail) { name = tail; food = foodForName(tail); }
    const { grams, how } = food ? lineGrams(parsed, food) : { grams: null, how: null };
    lines.push({ line, name, fdcId: food?.fdcId ?? null, grams: grams === null ? null : Math.round(grams), how });
    if (food && typeof grams === 'number' && Number.isFinite(grams)) {
      resolved++;
      for (const k of KEYS) totals[k] += grams * (food.per100[k] || 0) / 100;
    }
  }
  const coverage = countable === 0 ? 1 : Math.round((resolved / countable) * 100) / 100;
  const n = servings > 0 ? servings : 1;
  const perServing = coverage < MIN_COVERAGE ? null : Object.fromEntries(KEYS.map(k => {
    const v = totals[k] / n;
    return [k, k === 'kcal' || k === 'sodium' ? Math.round(v) : Math.round(v * 10) / 10];
  }));
  return { perServing, coverage, saltToTaste, lines };
}

module.exports = { recipeMacros, nameForLine, MIN_COVERAGE };
