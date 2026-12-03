// Clean-up for recipe steps from the RecipeNLG data: numbers some steps carry, and last steps that were cut off.
const ENDERS = new Set(require('./step-end-words.json'));

// "1. ", "2) ", "Step 3: ", "4 - " at the start. A step that is only a number, or "350°F" / "2 cups", stays.
const LEAD = /^\s*(?:step\s*\d{1,2}\s*[.):-]\s*|\d{1,2}\s*[.)](?:\s+|(?=[A-Za-z]))|\d{1,2}\s+-\s+(?!\d))(?=\S)/i;
function stripStepNumber(text) {
  return String(text).replace(LEAD, '');
}

// A last step with no closing mark that ends on a word that never ends a step elsewhere in the data ("cool slight").
// Credits, links and short lines are not flagged; when unsure it flags (the cost is one extra note on the card).
function looksCutOff(step) {
  const t = String(step || '').trim();
  if (t.length < 30 || !/[A-Za-z]$/.test(t)) return false;
  if (/https?:|www\.|\.(com|htm|html)\b/i.test(t)) return false;
  const words = t.match(/[A-Za-z][A-Za-z']*/g) || [];
  const last = words.at(-1);
  if (last.length < 3 || ENDERS.has(last.toLowerCase())) return false;
  const cap = w => /^[A-Z]/.test(w || '');
  // "Taste Tested Recipe from The Bertolli Kitchens", "Nigella Lawson": a credit, not a cut
  if (cap(last) && cap(words.at(-2))) return false;
  return true;
}

// host and path of a link: "epicurious.com/recipes/..."
function shortUrl(url) {
  try {
    const u = new URL(url);
    return (u.host.replace(/^www\./, '') + u.pathname).replace(/\/$/, '');
  } catch { return String(url); }
}

module.exports = { stripStepNumber, looksCutOff, shortUrl };
