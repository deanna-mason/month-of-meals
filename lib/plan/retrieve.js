// retrieve's code: one recipe search per requested slot, then the rules that make a candidate usable.
const { toBinary } = require('../vectors');
const { expandCuisine } = require('../cuisines');
const { DIETS } = require('../vocab');
const { findSlot, filledSlots, fillFdcIds } = require('./month');
const { allergyFilter, wordMatcher, singular } = require('./allergens');
const { handsOnMinutes, keepsFromMakeAhead } = require('../prep/recipe-facts');
const { SERVING_SODIUM_CAP, SALT_NOTE_MG } = require('./targets');

const MEAL_ROLE = { breakfast: 'breakfast', lunch: 'lunch', dinner: 'dinner-main', snack: 'snack' };
const MIN_PORTION = 0.5;
const MAX_PORTION = 2;
const TOP = 5;
// allergies and dislikes are checked after the search and can drop most of a cuisine (peanuts and cilantro in Thai):
// 100 results leave enough (30 left 1-2 usable Thai lunches for a peanut allergy, 100 leave 11-20)
const SEARCH_LIMIT = 100;
const NUM_CANDIDATES = 500;
const ANCHOR_BONUS = 0.05;
// the anchor + pantry bonus counts at most this many foods (or the week's own anchors, when more), so a recipe that
// uses up a big pantry can't outscore everything
const MAX_ANCHORS_COUNTED = 3;
const REUSE_BONUS = 0.03;
// per gram a portion falls short of the slot's protein: 15 g short costs about as much as two anchors earn
const PROTEIN_SHORT = 0.006;
const MORE_BONUS = 0.04;
const LESS_PENALTY = 0.06;
const SPAN_BONUS = 0.03;
// "keep my shopping list short": the two reuse bonuses triple, and each food new to the plan costs a little (to a
// cap)
const SHORT_LIST_FACTOR = 3;
const NEW_FOOD_PENALTY = 0.02;
const NEW_FOOD_CAP = 0.1;
const MADE_AHEAD_DAYS = 2;
const OVER_EFFORT = 'More hands-on than you asked for';
// a food that keeps two weeks or less in the fridge is worth using up
const PERISHABLE_DAYS = 14;
// the appliances intake asks about; a stovetop, a blender and no-cook are taken for granted
const OPTIONAL_EQUIPMENT = ['oven', 'grill', 'slow-cooker', 'pressure-cooker', 'air-fryer'];

// Does a recipe's effort fit the slot's level? none: <= 5 hands-on minutes and made ahead; little: <= 20, or made
// ahead. A recipe whose hands-on time can't be read is kept only for any.
function effortOk(level, effort, makeAhead) {
  if (!level || level === 'any') return true;
  const minutes = handsOnMinutes(effort);
  if (minutes == null) return false;
  const madeAhead = (keepsFromMakeAhead(makeAhead).fridgeDays ?? 0) >= MADE_AHEAD_DAYS;
  return level === 'none' ? minutes <= 5 && madeAhead : minutes <= 20 || madeAhead;
}

// the words as a matcher: "beans" also hits "bean"; once for the whole list
const listMatcher = words => wordMatcher((words || []).map(w => singular(String(w).toLowerCase().trim())).filter(Boolean));

const round1 = x => Math.round(x * 10) / 10;
const roundQuarter = x => Math.round(x * 4) / 4;

// The appliances to rule out. No equipment at intake means they didn't say, so nothing is ruled out.
function missingEquipment(profile) {
  const have = profile?.equipment || [];
  return have.length ? OPTIONAL_EQUIPMENT.filter(e => !have.includes(e)) : [];
}

function buildRecipePipeline(vector, { mealRole, cuisines, diet, missing, avoid }) {
  const parts = [{ mealRole: { $in: [mealRole] } }];
  if (cuisines?.length) parts.push({ cuisine: { $in: cuisines } });
  // cuisines they untick: exact stored values, so this holds for every retry too
  if (avoid?.length) parts.push({ cuisine: { $nin: avoid } });
  if (diet) parts.push({ diet: { $in: [diet] } });
  if (missing?.length) parts.push({ equipment: { $nin: missing } });
  return [
    { $vectorSearch: { index: 'recipe_vector_index', path: 'embedding', queryVector: toBinary(vector), numCandidates: NUM_CANDIDATES, limit: SEARCH_LIMIT, filter: parts.length === 1 ? parts[0] : { $and: parts } } },
    { $project: { _id: 1, title: 1, cuisine: 1, names: 1, lines: 1, macros: 1, macroSource: 1, 'profile.effort': 1, 'profile.makeAhead': 1, ingredients: 1, servings: 1, equipment: 1, score: { $meta: 'vectorSearchScore' } } }
  ];
}

function scaleMacros(perServing, portion) {
  return Object.fromEntries(Object.entries(perServing).map(([k, v]) => [k, k === 'kcal' || k === 'sodium' ? Math.round(v * portion) : round1(v * portion)]));
}

const EFFORT_CHARS = 40;
// "About 1 hour total, 25 minutes hands-on, one skillet" -> "About 1 hour total"; a period in "3.5 hours" is not an
// end
function shortEffort(effort) {
  const first = String(effort || '').split(/[,;]|\.(?!\d)/)[0].trim();
  if (first.length <= EFFORT_CHARS) return first;
  const cut = first.slice(0, EFFORT_CHARS + 1).replace(/\s+\S*$/, '');
  return cut || first.slice(0, EFFORT_CHARS);
}

// The one line the model sees per candidate; ≈ marks numbers from the old estimate, not USDA.
function candidateLine(c, effort) {
  const approx = c.macroSource === 'usda' ? '' : '≈';
  return `R:${c.recipeId} | ${c.title} | ${c.cuisine} | ${c.portion} sv | ${approx}${c.macros.kcal} kcal ${c.macros.protein} g P | ${shortEffort(effort)}`;
}

// The plan so far: recipes already used, and the perishable foods already bought.
function monthSoFar(plan, storage) {
  const used = new Set();
  const usedFdc = new Set();
  const perishable = new Set();
  for (const { slot } of filledSlots(plan)) {
    if (slot.fill.type === 'recipe') used.add(slot.fill.recipeId);
    for (const id of fillFdcIds(slot.fill)) usedFdc.add(id);
    for (const id of fillFdcIds(slot.fill)) if (storage[id]?.fridge && storage[id].fridge.max <= PERISHABLE_DAYS) perishable.add(id);
  }
  return { used, usedFdc, perishable };
}

const DOCTOR_ROOM = 1.2;
const doctorCap = (rules, slot) => (rules.sodiumMax * slot.budget.kcal * DOCTOR_ROOM) / rules.targetsKcal;

// One doc -> a candidate for this slot, or null when a rule drops it.
function toCandidate(doc, slot, rules) {
  const per = doc.macros;
  if (!(per?.kcal > 0)) return null;
  const portion = roundQuarter(slot.budget.kcal / per.kcal);
  if (portion < MIN_PORTION || portion > MAX_PORTION) return null;
  if (rules.used.has(doc._id)) return null;
  const lines = doc.lines || [];
  const names = [...new Set([...(doc.names || []), ...lines.map(l => l.name)].filter(Boolean))];
  // the raw lines too: "1/3 cup peanut butter" may have no matched name at all
  const ingredients = (doc.ingredients || []).map(String);
  if (rules.hits([doc.title, ...names, ...ingredients]).length) return null;
  const effort = doc.profile?.effort || '';
  const makeAhead = doc.profile?.makeAhead || '';
  const fits = effortOk(rules.effort, effort, makeAhead);
  if (!fits && !rules.effortSoft) return null;
  const macros = scaleMacros(per, portion);
  if (rules.sodiumMode === 'reasonable' && macros.sodium > SERVING_SODIUM_CAP) return null;
  // the day's limit spread by the slot's share of kcal, with 20% room to balance
  if (rules.sodiumMode === 'doctor' && macros.sodium > doctorCap(rules, slot)) return null;
  const fdcIds = [...new Set(lines.map(l => l.fdcId).filter(id => id != null))];
  const anchorsUsed = fdcIds.filter(id => rules.anchors.has(id)).length;
  const reused = fdcIds.filter(id => !rules.anchors.has(id) && rules.perishable.has(id)).length;
  const warnings = rules.sodiumMode === 'reasonable' && macros.sodium > SALT_NOTE_MG ? ['Go light on the salt'] : [];
  if (!fits) warnings.push(OVER_EFFORT);
  const textNames = [doc.title, ...names, ...ingredients];
  const factor = rules.shortList ? SHORT_LIST_FACTOR : 1;
  const fresh = rules.shortList ? fdcIds.filter(id => !rules.usedFdc.has(id) && !rules.anchors.has(id)).length : 0;
  let bonus = ANCHOR_BONUS * factor * Math.min(anchorsUsed, rules.anchorCap) + REUSE_BONUS * factor * reused - Math.min(NEW_FOOD_CAP, NEW_FOOD_PENALTY * fresh);
  if (rules.more(textNames).length) bonus += MORE_BONUS;
  if (rules.less(textNames).length) bonus -= LESS_PENALTY;
  const days = slot.days?.length || 0;
  if (days > 2) {
    const keeps = keepsFromMakeAhead(makeAhead);
    if ((keeps.fridgeDays ?? 0) >= days || keeps.freezes) bonus += SPAN_BONUS;
  }
  const c = {
    recipeId: doc._id, title: doc.title, cuisine: doc.cuisine, portion, macros, perServing: per,
    macroSource: doc.macroSource, fdcIds, names, ingredients, warnings,
    servings: doc.servings ?? null, equipment: doc.equipment || [], effort, makeAhead,
    lines: lines.map(({ name, fdcId, grams }) => ({ name, fdcId: fdcId ?? null, grams: grams ?? null })),
    score: Math.round((doc.score + bonus - PROTEIN_SHORT * Math.max(0, slot.budget.protein - macros.protein)) * 1000) / 1000
  };
  return { ...c, line: candidateLine(c, doc.profile?.effort) };
}

// requests: [{ slotId, query, cuisine?, diet? }] -> { [slotId]: top 5 candidates } (an empty list is a valid answer)
async function retrieveForSlots(requests, { plan, weekIndex, profile, targets, deps }) {
  const out = {};
  const jobs = requests.map(r => ({ r, found: findSlot(plan, r.slotId) })).filter(j => {
    if (!j.found) out[j.r.slotId] = [];
    return j.found;
  });
  if (!jobs.length) return out;
  const storage = deps.storage || {};
  const { used, usedFdc, perishable } = monthSoFar(plan, storage);
  for (const r of profile?.dislikedRecipes || []) used.add(r.recipeId);
  const anchors = new Set([...(plan.weeks[weekIndex]?.anchors || []), ...(profile?.pantry || [])].map(a => a.fdcId).filter(id => id != null));
  const anchorCap = Math.max(MAX_ANCHORS_COUNTED, (plan.weeks[weekIndex]?.anchors || []).filter(a => a.fdcId != null).length);
  const rules = { used, usedFdc, perishable, anchors, anchorCap, shortList: !!profile?.shortList, more: listMatcher(profile?.moreOf), less: listMatcher(profile?.lessOf), hits: allergyFilter(profile), sodiumMode: targets.sodiumMode, sodiumMax: targets.sodiumMax, targetsKcal: targets.kcal };
  const missing = missingEquipment(profile);
  const all = await deps.allCuisines();
  const vectors = await deps.embedder.queries(jobs.map(({ r, found }) => String(r.query || '').trim() || found.slot.kind), 'recipe');
  await Promise.all(jobs.map(async ({ r, found }, i) => {
    const diet = String(r.diet || '').toLowerCase().trim().replace(/\s+/g, '-');
    const filters = { mealRole: MEAL_ROLE[found.slot.kind], cuisines: r.cuisine ? expandCuisine(r.cuisine, all) : [], diet: DIETS.includes(diet) ? diet : null, missing, avoid: profile?.avoidCuisines };
    // snacks have no effort level; the rest take the person's, per meal
    const effort = found.slot.kind === 'snack' ? undefined : profile?.effort?.[found.slot.kind];
    const search = async (f, extra = { effort }) => {
      const docs = await deps.recipes.aggregate(buildRecipePipeline(vectors[i], f)).toArray();
      return docs.map(d => toCandidate(d, found.slot, { ...rules, ...extra })).filter(Boolean).sort((a, b) => b.score - a.score || a.macros.sodium - b.macros.sodium).slice(0, TOP);
    };
    let top = await search(filters);
    // nothing usable in the slot's cuisine: any cuisine beats an empty slot (marked, for the trace)
    if (!top.length && filters.cuisines.length) top = (await search({ ...filters, cuisines: [] })).map(c => ({ ...c, anyCuisine: true }));
    if (!top.length && effort && effort !== 'any') {
      const soft = { effort, effortSoft: true };
      top = await search(filters, soft);
      if (!top.length && filters.cuisines.length) top = (await search({ ...filters, cuisines: [] }, soft)).map(c => ({ ...c, anyCuisine: true }));
    }
    out[r.slotId] = top;
  }));
  return out;
}

function makeRetrieveDeps({ getDb, embedder, storage }) {
  let cuisines;
  const recipes = { aggregate: pipeline => ({ toArray: async () => (await getDb()).db.collection('recipes').aggregate(pipeline).toArray() }) };
  return {
    embedder, storage, recipes,
    allCuisines: () => {
      // forget a failed lookup so the next call tries again
      cuisines ??= getDb().then(({ db }) => db.collection('recipes').distinct('cuisine')).catch(error => { cuisines = undefined; throw error; });
      return cuisines;
    }
  };
}

module.exports = { retrieveForSlots, makeRetrieveDeps, buildRecipePipeline, candidateLine, shortEffort, missingEquipment, MEAL_ROLE, TOP, SEARCH_LIMIT, OPTIONAL_EQUIPMENT };
