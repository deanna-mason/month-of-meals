// A USDA food -> the FoodKeeper product it keeps like. Groups gate the categories, then words decide.
const fs = require('fs');
const path = require('path');
const { timesFor } = require('./foodkeeper');

// USDA group -> FoodKeeper category ids it may match (hand-checked against the Category sheet).
const GROUP_CATEGORIES = {
  'Dairy and Egg Products': [7],
  'Poultry Products': [14, 15],
  'Beef Products': [10],
  'Pork Products': [10, 12],
  'Lamb, Veal, and Game Products': [10],
  'Sausages and Luncheon Meats': [12, 25],
  'Finfish and Shellfish Products': [20, 21, 22, 23],
  'Vegetables and Vegetable Products': [19],
  'Fruits and Fruit Juices': [18],
  'Legumes and Legume Products': [9, 23, 24],
  'Cereal Grains and Pasta': [9],
  'Nut and Seed Products': [23],
  'Spices and Herbs': [3, 19, 23],
  'Fats and Oils': [3, 6, 7, 23],
  'Soups, Sauces, and Gravies': [6, 25],
  'Baked Products': [2, 3, 4],
  'Breakfast Cereals': [23],
  Snacks: [23],
  Sweets: [3, 6, 23],
  Beverages: [5]
};
// Cooked, deli and assembled foods: a raw food never keeps like these.
const COOKED_CATEGORIES = [13, 14, 17, 25];
const COOKED_WORDS = /\b(cooked|roasted|boiled|grilled|fried|baked|braised|stewed|broiled|rotisserie|leftovers?)\b/;
// Processed products a whole food should never land on ("Egg, whole, raw" is not an egg substitute).
const SKIP_PRODUCTS = /\b(nuggets?|patties|substitutes?|imitation|pate|mixes|eggnog|creamer)\b/;
const COOKED_FALLBACK = { 'Beef Products': 173, 'Pork Products': 173, 'Lamb, Veal, and Game Products': 173, 'Poultry Products': 135, 'Finfish and Shellfish Products': 148 };
// A product made into a form (bacon, deli meat) only fits a food that names the same form ("Turkey, roasted" is not
// turkey bacon). Each pair: the form in the product's name -> the food words that name that form.
const FORMS = [
  [/\bbacon\b/, /\bbacon\b/],
  [/\bsausages?\b/, /\b(sausages?|salami|pepperoni|kielbasa|bratwurst|chorizo|bologna|braunschweiger|knockwurst|frankfurters?)\b/],
  [/\bjerky\b/, /\bjerky\b/],
  [/\b(luncheon|deli)\b/, /\b(luncheon|deli|pre-?packaged|sliced|salami|bologna|pastrami|loaf)\b/],
  [/\bhot dogs?\b/, /\b(hot dogs?|frankfurters?|wieners?)\b/],
  [/\bnuggets?\b/, /\bnuggets?\b/]
];
// Meat, poultry and seafood categories, where a preserved product keeps far longer than the fresh food.
const PROTEIN_CATEGORIES = [10, 11, 12, 14, 15, 16, 17, 20, 21, 22];
// A preserved product word -> the food words that allow it ("Fish, tilapia, raw" is not hot smoked fish).
const PRESERVED = [
  [/\bcanned\b/, /\bcanned\b/],
  [/\bpasteurized\b/, /\b(pasteurized|canned)\b/],
  [/\bsmoked\b/, /\b(smoked|kippered|lox|kielbasa)\b/],
  [/\b(dry|hard)\b/, /\b(dry|dried|cured|salami|pepperoni)\b/]
];
// Category 22 is smoked or pickled fish: only a food that says so may land there.
const PRESERVED_FOOD = /\b(smoked|kippered|lox|canned|cured|dry|dried|pickled)\b/;
const FINFISH = 'Finfish and Shellfish Products';
// FoodKeeper's fresh fish rows: 144 lean (1–2 d), 146 fatty (1–2 d); oily species go to fatty.
const LEAN_FISH = 144;
const FATTY_FISH = 146;
const FATTY = /\b(salmon|mackerel|trout|sardines?|herring|bluefish|tuna|catfish|mullet|pompano|sablefish|shad|whitefish|eel)\b/;
const STOP = new Set(['and', 'or', 'with', 'without', 'the', 'raw', 'all', 'such', 'etc']);
// "sliced" in a food and "slices" in a product are the same word
const SAME = { sliced: 'slice' };

const singular = w => (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('oes') ? w.slice(0, -2) : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = text => String(text || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 2 && !STOP.has(w)).map(singular).map(w => SAME[w] || w);
const fullName = p => `${p.Name} ${p.Name_subtitle || ''}`.toLowerCase();

// "dry heat" is a way of cooking and "not canned" says the opposite: neither is a preserved food
const preservedText = name => name.replace(/\b(dry heat|not [a-z]+)\b/g, '');

function preservedOk(p, foodName) {
  if (!PROTEIN_CATEGORIES.includes(p.Category_ID)) return true;
  const text = preservedText(foodName);
  if (p.Category_ID === 22 && !PRESERVED_FOOD.test(text)) return false;
  return PRESERVED.every(([productRe, foodRe]) => !productRe.test(fullName(p)) || foodRe.test(text));
}

// Every form the product is made into must be named in the food too.
const formOk = (p, foodName) => FORMS.every(([productRe, foodRe]) => !productRe.test(fullName(p)) || foodRe.test(foodName));

function productWords(p) {
  return new Set(words(`${p.Name} ${p.Name_subtitle || ''} ${p.Keywords || ''}`));
}

function isCookedProduct(p) {
  return COOKED_CATEGORIES.includes(p.Category_ID) || COOKED_WORDS.test(String(p.Name).toLowerCase());
}

// Best product for one head word list: most head words shared, then tail words; file order breaks ties.
function bestProduct(head, tail, cooked, candidates) {
  const all = new Set([...head, ...tail]);
  let best = null;
  for (const p of candidates) {
    const pw = productWords(p);
    const h = head.filter(w => pw.has(w)).length;
    if (!h) continue;
    // the product's own name inside the food's name breaks a tie ("Milk" over "Kefir (fermented milk)")
    const named = words(p.Name).every(w => all.has(w)) ? 0.5 : 0;
    // a cooked food leans to the cooked products ("Chicken, ..., roasted" -> fried or rotisserie chicken)
    const score = 10 * h + tail.filter(w => pw.has(w)).length + named + (cooked && isCookedProduct(p) ? 5 : 0);
    if (!best || score > best.score) best = { p, score };
  }
  return best?.p ?? null;
}

// "Fish, X, raw": X named by no product keeps like lean fish, or fatty fish for oily species.
function freshFish(match, name, parts, products) {
  const named = words(parts.slice(1).join(' ')).some(w => productWords(match).has(w));
  const fatty = FATTY.test(name);
  if (named && !(fatty && match.ID !== FATTY_FISH && [LEAN_FISH, 145].includes(match.ID))) return match;
  return products.find(p => p.ID === (fatty ? FATTY_FISH : LEAN_FISH)) ?? match;
}

function storageFor(food, products) {
  const allowed = GROUP_CATEGORIES[food.group] || [];
  if (!allowed.length) return null;
  const name = food.name.toLowerCase();
  const cooked = COOKED_WORDS.test(name);
  const candidates = products.filter(p => allowed.includes(p.Category_ID) && !SKIP_PRODUCTS.test(String(p.Name).toLowerCase()) && (cooked || !isCookedProduct(p)) && preservedOk(p, name) && formOk(p, name));
  const parts = name.split(',');
  // "Crustaceans, shrimp, raw": when the first part names nothing, the second part is the food
  let match = bestProduct(words(parts[0]), words(parts.slice(1).join(' ')), cooked, candidates);
  if (!match && parts.length > 1) match = bestProduct(words(parts[1]), words(parts.slice(2).join(' ')), cooked, candidates);
  if (match && cooked && !isCookedProduct(match) && COOKED_FALLBACK[food.group]) match = products.find(p => p.ID === COOKED_FALLBACK[food.group]) ?? match;
  if (match && food.group === FINFISH && /^fish\b/.test(name) && !cooked && !PRESERVED_FOOD.test(preservedText(name))) match = freshFish(match, name, parts, products);
  return match ? { productId: match.ID, ...timesFor(match) } : null;
}

// data/storage.json (fdcId -> storage), or {} before scripts/build-storage.js has run
function loadStorage(file = path.join(__dirname, '..', '..', 'data', 'storage.json')) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

module.exports = { storageFor, loadStorage, GROUP_CATEGORIES, COOKED_CATEGORIES };
