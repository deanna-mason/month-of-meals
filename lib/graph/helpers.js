// Small pieces the nodes share: trace rows, and turning tool calls and JEV picks into plan changes.
const { findSlot, recipeFill } = require('../plan/month');
const { weekSlots, dayLabel } = require('../plan/days');
const { planToComponents } = require('../prep/components');
const { resolveFoods } = require('../plan/plate');

const weekCount = state => state.plan.weeks.length;

// the first week after `after` that isn't approved, or null (a rebuild keeps approved weeks, so they're skipped)
function nextUnapproved(state, after = state.week) {
  const approved = state.approved || [];
  for (let w = after + 1; w < weekCount(state); w++) if (!approved.includes(w)) return w;
  return null;
}
const firstUnapproved = state => nextUnapproved(state, -1);

const MAX_TRIES = 3;   // check_week -> fix_week rounds per week before the week goes on with warnings

// one row per node for the progress line and the trace panel; why: the model's reasoning, when it thought first
const traceRow = (node, decision, why) => ({ node, decision, ...(why ? { why } : {}), at: new Date().toISOString() });

const slug = t => String(t).toLowerCase().trim().replace(/\s+/g, '-');

// A cuisine named twice in one week becomes one of the person's cuisines not yet in the week (unused in earlier
// weeks first). With none spare, the repeat stays.
function distinctThemes(themes, cuisines = [], earlier = []) {
  const out = [];
  const spares = [...cuisines.filter(c => !earlier.includes(c)), ...cuisines.filter(c => earlier.includes(c))];
  for (const t of themes) {
    if (!out.includes(t)) { out.push(t); continue; }
    const spare = spares.find(c => !out.includes(c) && !themes.includes(c));
    out.push(spare ?? t);
  }
  return out;
}

// set_week_plan's args -> a new plan with themes on its slots and anchors matched to USDA foods
async function applyWeekPlan(plan, weekIndex, { themes = [], anchors = [] }, searchFoods, profile = {}) {
  const next = structuredClone(plan);
  const week = next.weeks[weekIndex];
  const earlier = next.weeks.slice(0, weekIndex).flatMap(w => w.themes || []);
  // an unticked cuisine (exact stored values) is never a theme: swapped for one of their cuisines not in the week,
  // else null (retrieve then searches every cuisine)
  const avoid = profile.avoidCuisines || [];
  const wanted = (profile.cuisines || []).filter(c => !avoid.includes(slug(c)));
  const kept = themes.map(t => (t != null && avoid.includes(slug(t)) ? wanted.find(c => !themes.map(slug).includes(c)) ?? null : t));
  week.themes = distinctThemes(kept, wanted, earlier);
  week.slots.forEach(s => { s.theme = week.themes[s.part] ?? week.themes.at(-1) ?? null; });
  week.anchors = (await resolveFoods(anchors, searchFoods)).map(({ name, fdcId }) => ({ name, fdcId }));
  return next;
}

// no usable week plan from the model: the person's cuisines in turn, continuing from earlier weeks
// (none at intake -> no themes)
function fallbackWeekPlan(profile, weekIndex) {
  const avoid = profile.avoidCuisines || [];
  const cuisines = (profile.cuisines || []).filter(c => !avoid.includes(slug(c)));
  const themes = cuisines.length ? [0, 1, 2, 3].map(i => cuisines[(weekIndex * 4 + i) % cuisines.length]) : [];
  return { themes, anchors: [] };
}

// checked slot calls -> what retrieve searches for and build_plate builds
// (search_recipes and repick both become requests; a repick searches its slot's theme)
function splitSlotCalls(calls, plan) {
  const requests = [];
  const plates = [];
  for (const { name, args } of calls) {
    if (name === 'build_plate') { plates.push({ slotId: args.slot, foods: args.foods }); continue; }
    const theme = findSlot(plan, args.slot)?.slot.theme;
    requests.push({ slotId: args.slot, query: args.query, cuisine: args.cuisine || theme || null, diet: args.diet || null });
  }
  return { requests, plates };
}

// read_review's changes -> recipe searches in the person's own words, in the cuisine they asked for or the slot's
// theme
const changesToRequests = (changes, plan) => splitSlotCalls(changes.map(c => ({ name: 'repick', args: { slot: c.slot, query: c.ask, cuisine: c.cuisine } })), plan).requests;

// check_week's problems -> doctor's-limit days to ask about (OK'd days are already left out)
const sodiumDays = problems => (problems || []).filter(p => p.kind === 'sodium-day');

// the last reply about this week changed meals (a swap, approval or unclear reply after it is a new review row)
const reviewChanged = state => { const last = (state.reviews || []).at(-1); return last?.decision === 'change' && last.week === state.week; };

// in the review, the meals fix_week leaves alone -> { slotId: why }: the ones the reviewer asked for (since the last
// rebuild) or picked. Only an empty meal or an allergy in it can be fixed there; any other problem is fixed elsewhere
function keptSlots(state) {
  if (state.phase !== 'review') return {};
  const slots = weekSlots(state.plan.weeks[state.week]);
  const reviews = state.reviews || [];
  const since = reviews.slice(reviews.findLastIndex(r => r.decision === 'rebuild') + 1);
  const asked = new Set(since.filter(r => r.week === state.week && r.decision === 'change').flatMap(r => r.changes.map(c => c.slot)));
  const named = new Set((state.problems || []).filter(p => p.kind === 'empty' || p.kind === 'allergy').map(p => p.slotId));
  const kept = {};
  for (const s of slots) {
    if (named.has(s.id)) continue;
    if (asked.has(s.id)) kept[s.id] = 'asked for it';
    else if (s.fill?.pickedBy === 'you') kept[s.id] = 'picked it';
  }
  return kept;
}

// one approved week -> what its prep needs: components, prep days, session time.
// getFoods: the plate foods' USDA groups decide what needs cooking.
async function prepInput(state, week, getFoods) {
  const ids = weekSlots(state.plan.weeks[week]).flatMap(s => (s.fill?.type === 'plate' ? s.fill.items.map(i => i.fdcId) : []));
  const foods = ids.length ? await getFoods([...new Set(ids)]) : {};
  const { components, prepDays } = planToComponents(state.plan, week, state.profile, foods);
  return { week, components, prepDays, sessionMinutes: state.profile.prepMinutes };
}

function lastApproved(state) {
  return (state.reviews || []).filter(r => r.decision === 'approve').at(-1)?.week ?? null;
}

// approved weeks whose prep is final: all but the week just approved while start_prep hasn't run for it
// (its meals may have changed in review)
function settledWeeks(state, next = []) {
  const approved = state.approved || [];
  return next.includes('start_prep') ? approved.filter(w => w !== lastApproved(state)) : approved;
}

// requests + retrieve's candidates -> the slots pickRecipes asks about
function slotsToPick(plan, requests, candidates) {
  return requests.map(r => {
    const { slot } = findSlot(plan, r.slotId);
    return { id: slot.id, kind: slot.kind, label: dayLabel(slot.days), theme: slot.theme, ask: r.query, budget: slot.budget, candidates: candidates[r.slotId] || [] };
  });
}

// one JEV pick -> the slot's fill, with JEV's confidence and the runners-up for "Also good"; null when nothing was
// picked
function fillFromPick(pick) {
  if (!pick?.candidate) return null;
  return {
    ...recipeFill(pick.candidate),
    confidence: pick.confidence,
    pickedBy: pick.source,
    alsoGood: pick.alsoGood.map(({ candidate, p }) => ({ ...recipeFill(candidate), p }))
  };
}

module.exports = { MAX_TRIES, weekCount, nextUnapproved, firstUnapproved, traceRow, applyWeekPlan, distinctThemes, prepInput, lastApproved, settledWeeks, fallbackWeekPlan, splitSlotCalls, changesToRequests, sodiumDays, reviewChanged, keptSlots, slotsToPick, fillFromPick };
