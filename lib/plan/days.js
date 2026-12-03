// Day helpers: the one place that knows where a week's slots live, so the rest of the code just asks for them.
const { DAYS, REPEATS } = require('./profile');

// The week is built in four parts, one cuisine each; a slot belongs to the part of its first day.
const PARTS = [['Mon', 'Tue'], ['Wed', 'Thu'], ['Fri', 'Sat'], ['Sun']];
const partOf = day => PARTS.findIndex(p => p.includes(day));

// How often a meal repeats -> the groups of days that eat the same meal.
const GROUPS = {
  daily: DAYS.map(d => [d]),
  pairs: PARTS,
  halves: [['Mon', 'Tue', 'Wed', 'Thu'], ['Fri', 'Sat', 'Sun']],
  week: [DAYS]
};

// days in week order -> runs of days in a row (["Mon","Tue","Thu"] -> [["Mon","Tue"], ["Thu"]])
function runsOf(days) {
  const runs = [];
  for (const d of DAYS.filter(x => days.includes(x))) {
    const last = runs.at(-1);
    if (last && DAYS.indexOf(d) === DAYS.indexOf(last.at(-1)) + 1) last.push(d);
    else runs.push([d]);
  }
  return runs;
}

// The day groups for a repeat choice. Skipped days (a fixed meal's) come out, and what's left of each group
// splits into runs of days in a row, so a label never reads "Mon–Fri + Sun".
const dayGroups = (repeat, skipDays = []) => (GROUPS[repeat] || GROUPS.pairs).flatMap(g => runsOf(g.filter(d => !skipDays.includes(d))));

const weekSlots = week => week.slots;

const allSlots = plan => plan.weeks.flatMap(week => weekSlots(week).map(slot => ({ weekIndex: week.index, slot })));

const mealsOn = (week, day) => weekSlots(week).filter(s => s.days.includes(day));

// "Mon", "Mon+Tue", "Mon–Thu" (3+ days in a row), "Every day"; days kept in week order.
function dayLabel(days) {
  const idx = DAYS.map((d, i) => (days.includes(d) ? i : -1)).filter(i => i >= 0);
  if (idx.length === DAYS.length) return 'Every day';
  const inARow = idx.length >= 3 && idx.every((n, i) => i === 0 || n === idx[i - 1] + 1);
  if (inARow) return `${DAYS[idx[0]]}–${DAYS[idx.at(-1)]}`;
  return idx.map(i => DAYS[i]).join('+');
}

const slotLabel = slot => `${dayLabel(slot.days)} ${slot.kind}`;

module.exports = { PARTS, partOf, REPEATS, runsOf, dayGroups, weekSlots, allSlots, mealsOn, dayLabel, slotLabel };
