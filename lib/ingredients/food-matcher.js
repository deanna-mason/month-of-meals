// name -> USDA food, through the name map from npm run names:match
function loadFoodMatcher({ foods, nameMap }) {
  const byId = new Map(foods.map(f => [f.fdcId, f]));
  // fdcId null is a forced no-match for junk names; hasOwn so "constructor" isn't a name
  return name => (Object.hasOwn(nameMap, name) && nameMap[name]?.fdcId ? byId.get(nameMap[name].fdcId) ?? null : null);
}

module.exports = { loadFoodMatcher };
