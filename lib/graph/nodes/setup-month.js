// setup_month (code): the intake profile -> day targets and an empty plan of 1 to 4 weeks, ready for week 1.
const { normalizeProfile } = require('../../plan/profile');
const { makeTargets } = require('../../plan/targets');
const { makeMonth } = require('../../plan/month');
const { resolveFoods, toFoodsToInclude, nameMatches } = require('../../plan/plate');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

// Foods to include and pantry words never matched to a whole food (an API caller's, or the page's when its
// lookup failed) are matched here, all in one lookup. One already looked up (fdcId given, even null) stays as it is.
// A lookup that fails keeps the words: the plan is made without them counting as foods.
async function matchWholeFoods(profile) {
  const lists = ['foodsToInclude', 'pantry'];
  const todo = lists.flatMap(list => profile[list].map((f, i) => ({ list, i, text: f.text })).filter(x => profile[list][x.i].fdcId === undefined));
  if (!todo.length) return { profile, note: '' };
  let matched;
  try {
    matched = toFoodsToInclude(await resolveFoods(todo.map(x => x.text), getDeps().searchFoods));
    // the saved profile carries each food's name (a pinned name comes with its id only)
    matched = await nameMatches(matched, getDeps().getFoods);
  } catch (error) {
    return { profile, note: `; couldn't match ${todo.length} food${todo.length === 1 ? '' : 's'} (${error.message})` };
  }
  const out = { ...profile, ...Object.fromEntries(lists.map(list => [list, [...profile[list]]])) };
  todo.forEach((x, n) => { out[x.list][x.i] = matched[n]; });
  return { profile: out, note: `; matched ${matched.filter(m => m.fdcId != null).length} of ${todo.length} foods` };
}

async function setupMonthNode(state) {
  const { profile, note } = await matchWholeFoods(normalizeProfile(state.profile));
  const targets = makeTargets(profile);
  return {
    profile, targets, plan: makeMonth(profile, targets),
    week: 0, part: 0, mode: 'build', tries: 0,
    trace: [traceRow('setup_month', `${targets.kcal} kcal and ${targets.protein} g protein a day; meals: ${profile.meals.join(', ')}${note}`)]
  };
}

module.exports = { setupMonthNode, matchWholeFoods };
