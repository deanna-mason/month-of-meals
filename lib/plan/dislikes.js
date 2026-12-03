// "Didn't like it": dishes the person doesn't want again, and the changes waiting to go into the plan. A dislike bans the
// exact dish only. While a plan runs they wait in a per-plan side store; approve and shopping move them into the profile.
const { weekOf } = require('./swaps');

// The dish a fill is, as one key: recipe:<id>, plate:<fdcIds sorted, joined by +>, food:<foodId>; null for a meal
// out. A snack is a plate or a typed food, so it has the same keys.
function dishKey(fill) {
  if (fill?.type === 'recipe') return `recipe:${fill.recipeId}`;
  if (fill?.type === 'plate') return `plate:${[...new Set(fill.items.map(i => i.fdcId))].sort((a, b) => a - b).join('+')}`;
  if (fill?.type === 'food') return `food:${fill.foodId}`;
  return null;
}

const dishName = fill => (fill?.type === 'recipe' ? fill.title : fill?.type === 'food' ? fill.name : fill?.type === 'plate' ? fill.items.map(i => String(i.name).split(',')[0]).join(' + ') : '');

// a fill -> what the profile keeps: { recipeId, title, at } for a recipe, { key, name, at } for anything else
function dislikeOf(fill, at = new Date().toISOString()) {
  const key = dishKey(fill);
  if (!key) return null;
  return fill.type === 'recipe' ? { recipeId: fill.recipeId, title: fill.title, at } : { key, name: dishName(fill), at };
}

// the profile with more dislikes in it (each dish once; the first time it was disliked is kept)
function withDislikes(profile = {}, entries = []) {
  if (!entries.length) return profile;
  const recipes = [...(profile.dislikedRecipes || [])];
  const foods = [...(profile.dislikedFoods || [])];
  for (const e of entries) {
    if (e.recipeId != null) { if (!recipes.some(r => r.recipeId === e.recipeId)) recipes.push(e); } else if (!foods.some(f => f.key === e.key)) foods.push(e);
  }
  return { ...profile, dislikedRecipes: recipes, dislikedFoods: foods };
}

const dislikedKeys = (profile = {}) => new Set([
  ...(profile.dislikedRecipes || []).map(r => `recipe:${r.recipeId}`),
  ...(profile.dislikedFoods || []).map(f => f.key)
]);

const profileFor = (profile, store, threadId) => (store && threadId ? withDislikes(profile, store.all(threadId)) : profile);

function makeDislikes() {
  const plans = new Map();
  // (reads never make an entry: only add does)
  const list = threadId => plans.get(threadId) || [];
  return {
    add(threadId, entry) { if (entry) plans.set(threadId, [...list(threadId), entry]); },
    all: threadId => [...list(threadId)],
    take(threadId) { const out = list(threadId); plans.delete(threadId); return out; }
  };
}

// Changes waiting for their week's review, per plan and slot: { ask, key } (repick a meal; key is the dish then in
// the slot, so a meal changed since isn't repicked) or { snack: true } (redo the week's snacks)
function makeChanges() {
  const plans = new Map();
  const EMPTY = new Map();
  // (reads never make an entry: only add does)
  const of = threadId => plans.get(threadId) || EMPTY;
  const kindOf = change => (change.snack ? 'snack' : 'change');
  const inWeek = (threadId, week, kind) => [...of(threadId)].filter(([id, c]) => weekOf(id) === week && kindOf(c) === kind);
  return {
    add(threadId, slotId, change) { (plans.get(threadId) ?? plans.set(threadId, new Map()).get(threadId)).set(slotId, change); },
    all: threadId => Object.fromEntries(of(threadId)),
    has: (threadId, week, kind) => inWeek(threadId, week, kind).length > 0,
    take(threadId, week, kind) {
      const out = inWeek(threadId, week, kind);
      for (const [id] of out) of(threadId).delete(id);
      return out;
    },
    drop(threadId, week) { for (const id of [...of(threadId).keys()]) if (weekOf(id) === week) of(threadId).delete(id); }
  };
}

const dislikes = makeDislikes();
const changes = makeChanges();

module.exports = { dishKey, dishName, dislikeOf, withDislikes, dislikedKeys, profileFor, makeDislikes, makeChanges, dislikes, changes };
