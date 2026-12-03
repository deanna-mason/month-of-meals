// How recipe cards go on paper: two cards to a half-sheet page, a long card alone, a very long one over several pages.
// Pages are worked out here (not by the browser) from print-sizes.js estimates, so printSummary matches the printer.

// characters per line of each column, and lines per column on a half sheet and a full page (see print-sizes.js). A
// card the estimate gets wrong still prints in full: it takes the next sheet.
const { ING_CHARS, STEP_CHARS, WIDE_CHARS, TITLE_CHARS, HALF_LINES, FULL_LINES } = require('./print-sizes');
// the lines a text wraps to: words fill a line of `width` characters; an over-long word takes what it needs
function lines(text, width) {
  let n = 1;
  let used = 0;
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const len = word.length;
    if (used && used + 1 + len > width) { n++; used = 0; }
    if (len > width) { n += Math.ceil(len / width) - 1; used = len % width; } else used += (used ? 1 : 0) + len;
  }
  return n;
}

const ingLines = i => lines(`${i.amount ? `${i.amount} ` : ''}${i.name}`, ING_CHARS);
const stepLines = s => lines(s, STEP_CHARS) + 0.25;
// the notes a printed card keeps: "Keeps:" (the make-ahead note's first sentence) and the salt note when there is
// one
const firstSentence = t => (String(t).match(/^.*?[.!?](?=\s|$)/) || [String(t)])[0].trim();
const cardNotes = c => [c.keeps && ['Keeps', firstSentence(c.keeps)], c.eggs && ['Eggs', c.eggs], c.salt && ['Salt', c.salt]].filter(Boolean);
function noteLines(c) {
  const text = cardNotes(c).map(([label, t]) => `${label}: ${t}`).join(' ');
  // the source line is small: one line, or two when the steps stop early
  const src = c.source ? (c.stepsCutOff ? 2 : 1) * 0.8 : 0;
  return text ? lines(text, WIDE_CHARS) + 0.8 + src : src ? src + 0.8 : 0;
}
const sum = a => a.reduce((t, x) => t + x, 0);

const topLines = c => 2 * (lines(c.title, TITLE_CHARS) - 1);

function fitsHalf(c) {
  const room = HALF_LINES - topLines(c) - noteLines(c);
  const ing = sum((c.ingredients || []).map(ingLines));
  const steps = sum((c.instructions || []).map(stepLines));
  return ing <= room && steps <= room;
}

// a list cut into pages of at most `room` lines each (an item longer than a page still gets one)
function chunks(items, size, room) {
  const out = [[]];
  let used = 0;
  items.forEach((x, i) => {
    const n = size(x);
    if (used + n > room && out.at(-1).length) { out.push([]); used = 0; }
    out.at(-1).push(i);
    used += n;
  });
  return out;
}

// a long card's full pages: each holds a run of ingredients and a run of steps (numbers carry on); the notes go
// across the foot of the last page, which gets an extra page if they don't fit
function longParts(c) {
  const room = FULL_LINES - topLines(c);
  const ing = chunks(c.ingredients || [], ingLines, room);
  const steps = chunks(c.instructions || [], stepLines, room);
  let n = Math.max(ing.length, steps.length);
  const height = (list, size, items) => sum((list[n - 1] || []).map(i => size(items[i])));
  const tallest = Math.max(height(ing, ingLines, c.ingredients || []), height(steps, stepLines, c.instructions || []));
  if (noteLines(c) && tallest + noteLines(c) > room) n += 1;
  return Array.from({ length: n }, (_, k) => ({
    ingredients: (ing[k] || []).map(i => c.ingredients[i]),
    instructions: (steps[k] || []).map(i => c.instructions[i]),
    start: (steps[k]?.[0] ?? 0) + 1,
    part: k + 1, of: n, notes: k === n - 1
  }));
}

// the printed pages in eating order: { half: [card, card?] } or { card, part } for a long card's page. Ordinary cards
// pair up in order; a long card in between takes its own page(s) and the waiting card pairs with the next ordinary one.
function cardSheets(cards) {
  const sheets = [];
  let open = null;
  for (const c of cards) {
    if (c.long) {
      for (const part of longParts(c)) sheets.push({ card: c, part });
    } else if (open) {
      open.half.push(c);
      open = null;
    } else {
      sheets.push(open = { half: [c] });
    }
  }
  return sheets;
}

module.exports = { fitsHalf, cardSheets, longParts, cardNotes };
