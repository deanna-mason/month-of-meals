// What a cooked recipe keeps like, for "cook Sunday, eat Thursday?" (FoodKeeper times in cooked.json).
const COOKED = require('./cooked.json');

// First match wins, so the specific kinds (soup, salads, casserole) come before the protein.
const RULES = [
  ['soup-stew', /\b(soups?|stews?|chili|chowder|bisque|gumbo)\b/],
  ['chicken-salad', /\bchicken salad\b/],
  ['seafood-salad', /\b(tuna|salmon|shrimp|crab|lobster|seafood)\b.*\bsalad\b/],
  ['pasta-salad', /\b(pasta|macaroni|orzo)\b.*\bsalad\b/],
  ['casserole', /\b(casseroles?|bake|baked ziti|lasagna|gratin)\b/],
  ['hard-boiled-egg', /\b(hard[- ]boiled|deviled) eggs?\b/],
  ['fish', /\b(fish|salmon|cod|tilapia|tuna|halibut|trout|mahi|snapper|sardines?|mackerel|haddock|catfish|swordfish)\b/],
  ['shellfish', /\b(shrimp|prawns?|scallops?|crab|lobster|clams?|mussels?|oysters?|calamari|squid)\b/],
  ['poultry', /\b(chicken|turkey|duck)\b/],
  // FoodKeeper's "leftovers with meat" also covers egg dishes
  ['meat-dish', /\b(beef|pork|lamb|steaks?|sausages?|ham|bacon|veal|chorizo|meatballs?|brisket|frittata|quiche|omelets?|eggs?)\b/],
  ['pasta', /\b(pasta|spaghetti|penne|noodles?|linguine|fettuccine|macaroni|orzo|rigatoni)\b/],
  ['rice', /\b(rice|risotto|pilaf)\b/],
  ['quinoa', /\bquinoa\b/]
];
// "fish sauce" or "chicken broth" in the names says nothing about what the dish keeps like
const FLAVOR_ONLY = /\b(broth|stock|bouillon|sauce|paste|fat|drippings)\b/;

const kindIn = text => RULES.find(([, re]) => re.test(text))?.[0] ?? null;

// The title decides first; the ingredient names only when the title names nothing.
function cookedKind(recipe) {
  const roles = [].concat(recipe.mealRole || []);
  const title = String(recipe.title || '').toLowerCase();
  if (roles.includes('soup')) return 'soup-stew';
  const names = (recipe.names || []).map(n => String(n).toLowerCase()).filter(n => !FLAVOR_ONLY.test(n)).join(' | ');
  return kindIn(title) ?? kindIn(names) ?? 'veg-dish';
}

const cookedStorage = recipe => ({ kind: cookedKind(recipe), ...COOKED[cookedKind(recipe)] });

module.exports = { cookedKind, cookedStorage, COOKED };
