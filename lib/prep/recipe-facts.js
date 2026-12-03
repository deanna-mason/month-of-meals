// What a recipe's profile text says about prep: time at the stove and how long it keeps. The texts are written in one
// style ("About 50 minutes, 20 hands-on"; "Keeps 4 days; freezes 2 months"), so plain patterns read most of them.

const DURATION = /(\d+(?:\.\d+)?)\s*\+?\s*(hours?|hrs?|h\b|minutes?|mins?|m\b)/gi;
const toMinutes = (n, unit) => Math.round(Number(n) * (/^h/i.test(unit) ? 60 : 1));
const DEFAULT_HANDS_ON = 30;

// "3h30" -> "3 hours 30 minutes"; "1½" -> "1.5"
const spellOut = text => String(text || '').replace(/(\d*)\s*½/g, (m, n) => `${n || 0}.5`).replace(/(\d*)\s*¼/g, (m, n) => `${n || 0}.25`).replace(/(\d+)h(\d+)/gi, '$1 hours $2 minutes');

// "About 1 hour 15 minutes, …" -> 75; the time before any comma, "plus 6 hours brining" or "with chilling"
function totalMinutes(effort) {
  const head = spellOut(effort).split(/\bplus\b|\bwith\b|[;,]/i)[0];
  let total = 0;
  for (const [, n, unit] of head.matchAll(DURATION)) total += toMinutes(n, unit);
  return total || null;
}

// Hands-on minutes, from the best clue in the text: an explicit number, "all hands-on" (whole time), "mostly" (3/4),
// "hands-off" (1/4), only a total (half), else 30
function handsOnMinutes(effort) {
  const text = spellOut(effort);
  const total = totalMinutes(text);
  // "1 hour 15 minutes hands-on" (every part counts), "20 minutes hands-on", "20 hands-on"
  const timed = text.match(/((?:\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\s*)+)(?:of\s+)?(?:hands-on|active)\b/i);
  const bare = text.match(/(\d+(?:\.\d+)?)\s+(?:hands-on|active)\b/i);
  let minutes;
  if (timed) minutes = [...timed[1].matchAll(DURATION)].reduce((sum, [, n, unit]) => sum + toMinutes(n, unit), 0);
  else if (bare) minutes = Number(bare[1]);
  else if (total == null) minutes = DEFAULT_HANDS_ON;
  else if (/\ball (?:hands-on|active)\b|\bno[- ]cook(?:ing)?\b/i.test(text)) minutes = total;
  else if (/\bmostly hands-on\b|\bmoderately hands-on\b/i.test(text)) minutes = total * 0.75;
  else if (/\bhands-off\b/i.test(text)) minutes = total * 0.25;
  else minutes = total * 0.5;
  return Math.round(total ? Math.min(minutes, total) : minutes);
}

const DAYS_PER = { day: 1, days: 1, week: 7, weeks: 7, month: 30, months: 30 };

// "Keeps 4 days … freezes 2 months" -> { fridgeDays: 4, freezes: true, freezerDays: 60 };
// "Best fresh" -> fridgeDays 0. null for a part the text doesn't say.
function keepsFromMakeAhead(makeAhead) {
  const text = String(makeAhead || '');
  let fridgeDays = null;
  // made to eat at once: "best fresh", "doesn't keep", "best assembled just before serving", "best the day it's
  // made"
  if (/\bbest (?:eaten |served )?fresh\b|\bserve (?:it )?fresh\b|\beat (?:it )?fresh\b|\b(?:doesn't|does not|won't) keep\b|\bbest (?:assembled|made|served|eaten) (?:just )?before\b|\bbest the day\b/i.test(text)) fridgeDays = 0;
  const bestWithin = text.match(/\bbest within (\d+)\s*(days?|weeks?)\b/i);
  if (bestWithin) fridgeDays = Number(bestWithin[1]) * DAYS_PER[bestWithin[2].toLowerCase()];
  if (/\bkeeps? (?:for )?several weeks\b/i.test(text)) fridgeDays = 14;
  const keep = text.match(/\b(?:keeps?|fridge|holds?|lasts?)\b[^.;]*?(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*(days?|weeks?)\b/i);
  if (keep) fridgeDays = Number(keep[2] || keep[1]) * DAYS_PER[keep[3].toLowerCase()];
  else if (fridgeDays == null && /\bkeeps? overnight\b/i.test(text)) fridgeDays = 1;

  let freezes = null;
  let freezerDays = null;
  // "Don't freeze", "Not freezable", "Not ideal frozen", "Freezing not recommended", "Not freezer-friendly",
  // "Freezing can make it grainy"
  if (/\b(?:do not|don't|doesn't|does not|won't|not|never|avoid)\b[^.;]{0,25}\b(?:freez|frozen)|\bfreez\w*\s+(?:is\s+|are\s+)?not\b|\bfreezing (?:can |will )?(?:make|turn|ruin|change|soften|split)/i.test(text)) freezes = false;
  const frozen = text.match(/\bfreez(?:es|e)\b[^.;]*?(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*(days?|weeks?|months?)\b/i);
  if (frozen && freezes !== false) {
    freezes = true;
    freezerDays = Number(frozen[2] || frozen[1]) * DAYS_PER[frozen[3].toLowerCase()];
  } else if (freezes == null && /\bfreezes?\b/i.test(text)) freezes = true;
  return { fridgeDays, freezes, freezerDays };
}

module.exports = { totalMinutes, handsOnMinutes, keepsFromMakeAhead, DEFAULT_HANDS_ON };
