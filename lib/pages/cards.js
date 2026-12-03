// One recipe card per batch: scales the ingredients to the meals the batch covers. Plain functions from plan to card
// data.

const { DAYS } = require('../plan/profile');
const { allSlots, runsOf } = require('../plan/days');
const { kitchenMeasure, volumeGrams } = require('./measures');
const { parseLine } = require('../ingredients/parse-line');
const { normalizeUnit } = require('../units');
const { dishFor } = require('../../public/dish-art');
const { fitsHalf } = require('./card-pages');
const { stripStepNumber, looksCutOff, shortUrl } = require('./steps');
const { displayTitle } = require('../../public/display-title');
const { eggsLine } = require('../prep/cook-to-order');

// "Mon and Tue", "Mon–Thu" (3+ in a row), "Mon, Wed and Fri"; days in week order
function daysText(days) {
  const parts = runsOf(days).flatMap(run => (run.length >= 3 ? [`${run[0]}–${run.at(-1)}`] : run));
  return parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ');
}

// "Enough for Mon and Tue dinner (2 meals)"
function enoughFor(slot) {
  const n = slot.days.length;
  return `Enough for ${daysText(slot.days)} ${slot.kind} (${n} meal${n === 1 ? '' : 's'})`;
}

// effort is a sentence ("About 40 minutes, mostly hands-on"): the first number before "min", else unknown
const minutesOf = effort => {
  const m = /(\d+)\s*min/i.exec(String(effort || ''));
  return m ? Number(m[1]) : null;
};


// one ingredient list in the recipe's own order. fill.lines (the foods the planner could weigh) are in order but not one
// per string, so each goes to the string naming it as whole words; ties go to more weighed amounts, then longer names.
// Only the leading quantity and unit are replaced; anything unmatched stays as written (asWritten). Water is dropped.
const FRAC = '[½⅓⅔¼¾⅛⅜⅝⅞]';
const NUM = String.raw`(?:\d+\s*${FRAC}|${FRAC}|\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?|\.\d+)`;
const LEADING = new RegExp(String.raw`^\s*(?:(?:about|approximately|approx\.?|scant|heaping|generous|rounded)\s+)?${NUM}(?:\s*(?:-|to|or)\s*${NUM})?\+?\s*`, 'i');
// "2 cloves garlic, finely minced" -> "garlic, finely minced"; null with no leading amount to remove, or when the
// rest would still read half-stripped (it prints as written)
const MISSED_UNITS = /^(inch|inches|in|disc|discs|piece|pieces|slice|slices)\b\.?/i;
const CONTAINERS = '(?:cans?|packages?|jars?|bags?|boxes|box|containers?|bottles?|cartons?)';
const CONNECTOR = /^(plus|and|or|of|x|to|with|for|about)\b/i;
// size words describe the food ("large eggs", "whole cumin seeds"), so they stay in the name
const SIZE = /^(large|medium|small|whole|jumbo)$/i;
// "6-ounce", "14 1/2-ounce", "8- to 9-ounce": the weight of each, in front of the food or a container
const EACH_WEIGHT = new RegExp(String.raw`^${NUM}(?:\s*-?\s*(?:to|-)\s*${NUM})?[\s-]*(?:ounces?|oz|pounds?|lbs?|grams?|g)\.?(?=[\s-])[\s-]*`, 'i');
// a bracket with a measure in it ("(about 1 pound)", "(about 6 ounces; 170g)") is for the whole recipe, not this
// batch
const MEASURE_IN = /\d\s*-?\s*(?:g|kg|ml|l|oz|ounces?|pounds?|lbs?|grams?|cups?|tablespoons?|teaspoons?|tbsps?|tsps?|large|medium|small)\b/i;
// "(seeded if desired, about 2 tablespoons)" -> "(seeded if desired)": in a bracket with a measure, keep a part only
// if it has no numbers or only sizes ("1/2-inch pieces"); whole-recipe amounts go, and an empty bracket goes whole
const SIZE_NUMBER = new RegExp(String.raw`${NUM}\s*(?:-\s*)?(?:inch(?:es)?\b|in\.|"|-?thick\b)`, 'gi');
// amounts written as words count too ("(one sleeve, 4.6 ounces)")
const NUMBER_WORD = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen)\b/i;
const keepPart = part => { const p = part.replace(SIZE_NUMBER, ''); return !/\d/.test(p) && !NUMBER_WORD.test(p); };
function withoutMeasures(bracket) {
  if (!MEASURE_IN.test(bracket)) return bracket;
  const lead = /^\s*/.exec(bracket)[0];
  const parts = bracket.trim().slice(1, -1).split(/[,;]/).map(x => x.trim()).filter(Boolean);
  const keep = parts.map(keepPart);
  // a dropped part between two kept ones would join words never together ("or for less spice, or a fiesta blend"):
  // drop the whole bracket
  const first = keep.indexOf(true), last = keep.lastIndexOf(true);
  if (keep.slice(first, last + 1).includes(false)) return '';
  const kept = parts.filter((x, i) => keep[i]);
  return kept.length ? `${lead}(${kept.join(', ')})` : '';
}
function withoutAmount(text, parsed) {
  const m = LEADING.exec(text);
  if (!m || parsed.qty === null) return null;
  let rest = text.slice(m[0].length);
  const sizeUnit = SIZE.test(parsed.unit || '');
  let parsedUnitGone = !parsed.unit || sizeUnit;
  // a container word is part of the amount only after a weight ("14 ounce can", "1 (16-oz.) carton"), so "Bottle
  // gourd" keeps its name
  let weighed = parsed.kind === 'weight';
  for (let guard = 0; guard < 12; guard++) {
    const before = rest;
    rest = rest.replace(/^[-\s]+/, '')
      // "(340g)", "(6-oz.)": a measure in brackets right after the amount
      .replace(/^\([^)]*\)\s*/, () => { weighed = true; return ''; })
      .replace(EACH_WEIGHT, () => { weighed = true; return ''; })
      // "x 200g", "x 15ml spoons": the size of each
      .replace(/^x\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|l|oz)\b\s*(?:spoons?\b\s*)?/i, '')
      // "plus 2 teaspoons", "plus three tablespoons", "and 1 tablespoon": a second amount of the same thing
      .replace(new RegExp(String.raw`^plus\s+(?:${NUM}|a|an|one|two|three|four|five|six|a few)\s*(?:(?:tbsps?|tsps?|tablespoons?|teaspoons?|cups?|cloves?)\b\.?\s*)?`, 'i'), '')
      .replace(new RegExp(String.raw`^and\s+${NUM}\s*(?:tbsps?|tsps?|tablespoons?|teaspoons?|cups?)\b\.?\s*`, 'i'), '')
      .replace(/^of\s+/i, '');
    // "can crushed tomatoes"
    if (weighed) rest = rest.replace(new RegExp(String.raw`^${CONTAINERS}\b\.?\s*(?:of\s+)?`, 'i'), '');
    const words = rest.split(/\s+/);
    const unitAt = n => (words.length >= n ? normalizeUnit(words.slice(0, n).join(' ').replace(/[.,]$/, '')) : null);
    if (!parsedUnitGone) {
      const n = [2, 1].find(k => unitAt(k)?.unit === parsed.unit);
      if (n) { rest = words.slice(n).join(' '); parsedUnitGone = true; continue; }
    }
    // "3 medium cloves garlic", "1/2 small head cabbage": here the size is of the unit, so both go with the amount
    if (sizeUnit && SIZE.test(words[0]) && words.length > 2 && normalizeUnit(words[1].replace(/[.,]$/, ''))?.kind === 'count') {
      rest = words.slice(2).join(' ');
      continue;
    }
    // "fillets of salmon", "cloves of garlic"
    if (words.length > 2 && /^of$/i.test(words[1]) && normalizeUnit(words[0])?.kind === 'count' && !SIZE.test(words[0])) {
      rest = words.slice(2).join(' ');
      continue;
    }
    // a unit word the parser left (a repeated "tablespoon", "pound", "inch piece")
    if (MISSED_UNITS.test(rest) || ['weight', 'volume'].includes(unitAt(1)?.kind)) rest = rest.replace(/^\S+\s*/, '');
    if (rest === before) break;
  }
  rest = rest.replace(/\s*\([^()]*\)/g, withoutMeasures).trim();
  const first = rest.split(/\s+/)[0].replace(/[.,]$/, '');
  // "2% reduced-fat yogurt" may start with a digit; any other digit, connector or unit word is a half-stripped
  // amount
  if (!rest || (/^\d/.test(rest) && !/^\d+(?:\.\d+)?%/.test(rest)) || CONNECTOR.test(rest) || (normalizeUnit(first) && !SIZE.test(first))) return null;
  return rest;
}
// a line name with no letters ("+") would make an empty pattern that matches anything
const wordsRe = name => {
  const words = String(name).toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/[-\s]+/g, ' ').trim();
  return /[a-z]/.test(words) ? new RegExp(`(^|[^a-z])${words.replace(/ /g, '[-\\s]+')}($|[^a-z])`) : null;
};
// lines[j] -> strings[i] in order (no crossing), as many as possible; then weighed lines on items with an amount;
// then longer names. Returns each string's line or null.
function alignLines(strings, parsed, lines, usable) {
  const res = lines.map(l => (l.name ? wordsRe(l.name) : null));
  const texts = strings.map(t => String(t).toLowerCase());
  const fits = (i, j) => res[j] && !parsed[i].header && res[j].test(texts[i]);
  const gain = (i, j) => [1, usable(lines[j]) && parsed[i].qty !== null && !parsed[i].toTaste ? 1 : 0, lines[j].name.length];
  const add = (a, b) => a.map((x, k) => x + b[k]);
  const better = (a, b) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] > b[k]; return false; };
  const S = strings.length, L = lines.length;
  const best = Array.from({ length: S + 1 }, () => Array.from({ length: L + 1 }, () => [0, 0, 0]));
  for (let i = S - 1; i >= 0; i--) {
    for (let j = L - 1; j >= 0; j--) {
      let b = better(best[i + 1][j], best[i][j + 1]) ? best[i + 1][j] : best[i][j + 1];
      if (fits(i, j)) { const m = add(gain(i, j), best[i + 1][j + 1]); if (better(m, b)) b = m; }
      best[i][j] = b;
    }
  }
  const taken = new Array(S).fill(null);
  for (let i = 0, j = 0; i < S && j < L;) {
    if (fits(i, j) && String(add(gain(i, j), best[i + 1][j + 1])) === String(best[i][j])) { taken[i] = lines[j]; i++; j++; }
    else if (String(best[i + 1][j]) === String(best[i][j])) i++;
    else j++;
  }
  return taken;
}
// "3 large" + "large eggs": say the size once; likewise a count unit ending the food's own words ("2 cloves" + "garlic
// cloves, minced"). Elsewhere the unit is the recipe's own ("thin slices of prosciutto") and the name stays as written.
function joinName(amount, name) {
  const unit = amount.split(' ').at(-1).toLowerCase();
  const [first, ...more] = name.split(' ');
  if (more.length && SIZE.test(unit) && first.toLowerCase() === unit) return more.join(' ');
  const u = normalizeUnit(unit);
  if (u?.kind !== 'count' || SIZE.test(unit)) return name;
  const isUnit = w => normalizeUnit(String(w).replace(/[.;:]$/, '').toLowerCase())?.unit === u.unit;
  const lead = /^(?:a|an|one)\s+(\S+)\s+of\s+(?=\S)/i.exec(name);
  if (lead && isUnit(lead[1])) return name.slice(lead[0].length);
  // a unit word the amount parser left at the front ("clove(s) garlic, minced")
  const front = /^(\S+?)(?:\(s\))?\s+(?!(?:of|and|or)\b)(?=\S)/i.exec(name);
  if (front && isUnit(front[1])) return name.slice(front[0].length);
  const cut = name.search(/[,(]/);
  const head = cut < 0 ? name : name.slice(0, cut), tail = cut < 0 ? '' : name.slice(cut);
  const words = head.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || !isUnit(words.at(-1)) || /^\W/.test(words.at(-1))) return name;
  // only a plain "<food> <unit>": not after a size or shape word ("thin slices"), a number ("8-ounce package"), or a
  // phrase with a preposition in it ("prosciutto in 1/16-inch thin slices", "cream cheese ... from an 8-ounce package")
  if (/^(thin|thick|big|small|large|medium|jumbo|whole)$|\d|'s$/i.test(words.at(-2))) return name;
  if (words.some(w => /^(of|a|an|the|in|into|from|with|for|or|per|to)$/i.test(w))) return name;
  const punct = /[.;:]$/.exec(words.at(-1))?.[0] || '';
  words.pop();
  return words.join(' ') + punct + (tail.startsWith('(') ? ' ' : '') + tail;
}
// "Oil + 2 teaspoons for the batter" -> "Oil, plus 2 teaspoons for the batter"; "salt + pepper" -> "salt and
// pepper". Only a "+" after some words: "1 + 1/2 cups" and "4+ oz" are amounts and stay.
const plusText = s => s.replace(/\s+\+\s+/g, (m, at, all) => {
  if (!/[a-z]/i.test(all.slice(0, at))) return m;
  return /^(?:\d|[½⅓⅔¼¾⅛]|(?:more|a|an|some|extra)\b)/i.test(all.slice(at + m.length)) ? ', plus ' : ' and ';
});
// a misspelled spoon right after the amount ("2 tablepsoons juice"): two letters off a spoon word, at least 7 long
const SPOONS = ['tablespoon', 'tablespoons', 'teaspoon', 'teaspoons'];
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function fixSpoon(text) {
  return String(text).replace(new RegExp(String.raw`^(\s*${NUM}\s+)([a-z]{7,})\b`, 'i'), (m, lead, word) => {
    if (normalizeUnit(word.toLowerCase())) return m;
    const fix = SPOONS.map(s => [s, editDistance(word.toLowerCase(), s)]).sort((a, b) => a[1] - b[1])[0];
    return fix[1] <= 2 ? lead + fix[0] : m;
  });
}

function ingredientList(strings, lines, scale, foods) {
  const usable = l => l.grams > 0 && !/^water$/i.test(l.name || '');
  const amountOf = (l, text) => kitchenMeasure(l.grams * scale, foods[l.fdcId], text);
  if (!strings.length) return lines.filter(usable).map(l => ({ amount: amountOf(l), name: l.name, asWritten: false }));
  // lines were matched to the strings as written; amounts are read from them with spoon typos fixed
  const fixed = strings.map(fixSpoon);
  const parsed = fixed.map(t => parseLine(String(t)));
  const taken = alignLines(strings, strings.map(t => parseLine(String(t))), lines, usable);
  const out = [];
  strings.forEach((text, i) => {
    const line = taken[i];
    if (line && /^water$/i.test(line.name)) return;
    const as = { amount: null, name: plusText(String(text)), asWritten: true };
    if (!line || !usable(line)) return out.push(as);
    // no leading amount to replace ("Kosher salt", "Juice of 1 lemon"): it stays as the recipe wrote it
    const rest = withoutAmount(fixed[i], parsed[i]);
    if (!rest) return out.push(as);
    // a typo'd spoon was weighed as something else ("2" oranges): the recipe's own measure, scaled
    const own = fixed[i] !== String(text) && parsed[i].kind === 'volume' ? volumeGrams(parsed[i].qty, parsed[i].unit, foods[line.fdcId], text) : null;
    const amount = own ? kitchenMeasure(own * scale, foods[line.fdcId], text) : amountOf(line, String(text));
    out.push({ amount, name: plusText(joinName(amount, rest)), asWritten: false });
  });
  return out;
}

// the card for one slot's fill (the slot's own, or a queued swap's); code: the recipe's code in the plan
function cardFor(slot, week, fill, code, recipes, foods) {
  const doc = recipes[fill.recipeId] || {};
  // no servings count is taken as 4, as the shopping list does
  const servings = Number(fill.servings || doc.servings) || 4;
  const meals = slot.days.length;
  const scale = ((fill.portion ?? 1) * meals) / servings;
  // steps lose any number they carry (the list numbers them); the last one is checked for a cut-off
  const instructions = (doc.directions || []).map(d => stripStepNumber(String(d).trim()).trim()).filter(Boolean);
  const strings = (doc.ingredients || fill.ingredients || []).filter(i => String(i).trim());
  const ingredients = ingredientList(strings, fill.lines || [], scale, foods);
  const salt = (fill.warnings || []).find(w => /salt/i.test(w)) || null;
  const card = {
    code, slotId: slot.id, week: week + 1, title: displayTitle(fill.title), enoughFor: enoughFor(slot), meals,
    minutes: minutesOf(fill.effort), ingredients, instructions, stepsCutOff: looksCutOff(instructions.at(-1)),
    source: doc.source?.url ? { site: doc.source.site || 'source', url: doc.source.url, short: shortUrl(doc.source.url) } : null,
    dish: dishFor(slot.kind, fill),
    keeps: fill.makeAhead || null, eggs: eggsLine(fill), salt, serveWith: doc.profile?.serveWith || null, taste: doc.profile?.taste || null
  };
  card.long = !fitsHalf(card);
  return card;
}

function batchCards(plan, codes, recipes, foods) {
  return allSlots(plan).filter(({ slot }) => slot.fill?.type === 'recipe')
    .map(({ weekIndex, slot }) => cardFor(slot, weekIndex, slot.fill, codes.get(slot.fill.recipeId), recipes, foods));
}

// __joinName: test only (test/pages.test.js pins its rules); not for app code
module.exports = { batchCards, cardFor, daysText, enoughFor, minutesOf, __joinName: joinName };
