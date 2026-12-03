// Egg dishes cooked to order (omelets, scrambled, fried and poached eggs): only the filling is made ahead; the eggs
// are cooked the day the dish is eaten. Frittatas, egg muffins, quiche, strata and egg bakes keep, so they stay whole.
const COOK_TO_ORDER = /\b(omelets?|omelettes?|scrambled eggs?|egg scramble|fried eggs?|sunny[- ]side[- ]up|over[- ]easy|poached eggs?|eggs poached|eggs? benedict|shakshuka|shakshouka|huevos)\b/i;
const KEEPS = /\b(frittatas?|muffins?|cups?|quiches?|stratas?|bakes?|baked|casseroles?|hard[- ]boiled|deviled)\b/i;
// a line that is the eggs themselves: "eggs", "large eggs", "egg whites"
const EGG_LINE = /\b(eggs?|egg whites?|egg yolks?|yolks?)$/i;
// what isn't food to cook ahead: fat, seasoning, sauces and condiments, sugar, flour, dairy, bread and garnish.
// (Its own list: the prep SEASONING word "pepper" would also catch bell peppers, which are filling.)
const NOT_FILLING = new RegExp([
  // the fat itself ("olive oil", "peanut butter", "oil for frying"), not "butter beans" or "tuna in oil"
  /(?<!\bin (?:[\w-]+ ){0,3})\b(oils?|butter|ghee|lard|cooking spray|fat)(?=$|[,(]|\s+\(?(?:for|to|divided|plus|as needed)\b)/,
  /\b(salt|(?:black|white|ground|cayenne|crushed red) pepper|peppercorns?|spices?|seasoning|cumin|cinnamon|paprika|turmeric|powder|nutmeg|chil[il]i? flakes|furikake|sesame seeds|garlic powder|to taste)\b|^pepper$/,
  /^(?:fresh |mixed |dried )?herbs?$|\b(parsley|cilantro|basil|mint|chives|dill|oregano|thyme|rosemary|garnish|zest)\b/,
  /\b(sauces?|vinegar|juice|paste|harissa|ketchup|mustard|mayonnaise|mayo|syrup|honey|sugar|mirin|sake|wine|stock|broth)\b|\bwater$/,
  /\b(flour|starch|cornstarch|breadcrumbs|baking powder)\b/,
  // a cheese itself, not "cheese ravioli"
  /\b(milk|cream|cr[eè]me fra[iî]che|yogurt)\b|\b(cheese|parmesan|parmigiano(?: reggiano)?|pecorino(?: romano)?|cheddar|feta|mozzarella|gruy[eè]re|emmental(?:er)?|comt[eé]|manchego|gouda|swiss|monterey jack|brie|asiago|provolone|fontina|ricotta)(?=$|,|\s+\()/,
  /\b(tortillas?|bread|toast|english muffins?|pita|buns?|rolls?)\b/,
  /^part \d+$/
].map(r => r.source).join('|'), 'i');
const EGGS_FRESH = 'Cook the eggs the day you eat it.';

// matched on the title alone (a bowl topped with a fried egg is still a bowl); a keeping dish wins
const cookedToOrder = fill => !KEEPS.test(fill?.title || '') && COOK_TO_ORDER.test(fill?.title || '');
const isEggLine = name => EGG_LINE.test(String(name || '').trim());
// the recipe card's line, or null
const eggsLine = fill => (cookedToOrder(fill) ? EGGS_FRESH : null);

module.exports = { cookedToOrder, isEggLine, eggsLine, NOT_FILLING, EGGS_FRESH };
