// shopping (code): every week is approved and prepped; the plan's shopping list, then the finished plan is saved.
const { planShoppingList } = require('../../plan/shopping');
const { withDislikes } = require('../../plan/dislikes');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

async function shoppingNode(state, config) {
  const { getFoods, savePlan, dislikes } = getDeps();
  const shopping = await planShoppingList(state.plan, state.profile, getFoods);

  const id = config?.configurable?.thread_id;
  // "didn't like it"s made since the last approval go into the saved profile
  const profile = id && dislikes ? withDislikes(state.profile, dislikes.take(id)) : state.profile;
  if (id) {
    const { targets, plan, approved, reviews, allowOverSodium, prep } = state;
    savePlan(id, { profile, targets, plan, approved, reviews, allowOverSodium, prep, shoppingList: shopping });
  }
  const fresh = shopping.weeks.map(w => w.fresh.length).join('/');
  // (the state field can't be called "shopping": that's this node's name)
  return {
    profile,
    shoppingList: shopping,
    trace: [traceRow('shopping', `${shopping.monthly.length} monthly buys, ${fresh} fresh by week, ${shopping.staples.length} staples${shopping.check.length ? `, ${shopping.check.length} to check` : ''}`)]
  };
}

module.exports = { shoppingNode };
