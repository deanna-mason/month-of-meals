// Which dish drawing a meal gets, from the recipe's title or the plate's foods. The first matching rule wins
// ("chicken noodle soup" is soup); later plate rules go first only where they can't change an earlier answer.
(function (root) {
  const R = {
    // "chili" the dish, not chili oil or chili-lime: the last word, or "chili con carne / with / and"
    chili: /\bchili$|\bchili (con|with|and)\b/,
    soup: /\b(soups?|stews?|chowders?|bisques?|pho|gumbo|minestrone|broth)\b/,
    curry: /\b(curr(y|ies|ied)|masala|tikka|korma|vindaloo|dh?al|dahl|biryani)\b/,
    tacos: /\b(tacos?|burritos?|quesadillas?|enchiladas?|fajitas?|nachos|tostadas?|tinga|tortillas)\b/,
    noodles: /\b(noodles?|lo mein|pad thai|ramen|udon|soba|chow mein|stir[- ]?fr(y|ied|ies))\b/,
    omelet: /\b(omelett?e?s?|khai jiao)\b/,
    scrambled: /\bscrambled?\b/,
    eggs: /\b(frittatas?|omelett?e?s?|eggs?|quiches?|shakshuka|scrambled?|pancakes?|waffles?)\b/
  };
  const STIR = 'stir[- ]?fr(y|ied|ies)';
  const RULES = [
    ['chili-bowl', R.chili],
    ['soup', R.soup],
    ['curry', R.curry],
    // dinners with their own drawing; none of these change the titles the plain rules below already answer
    ['breakfast-burrito', /\bbreakfast (burritos?|tacos?)\b/],
    ['burrito-bowl', /\bburrito bowls?\b/],
    ['chicken-quesadilla', /\bchicken\b.*\bquesadillas?\b/],
    ['tacos', R.tacos],
    ['ramen-bowl', /\bramen\b/],
    ['chicken-fried-rice', /\bchicken\b.*\bfried rice\b/],
    ['chicken-stir-fry', new RegExp(`\\bchicken\\b.*\\b${STIR}\\b|\\b${STIR}\\b.*\\bchicken\\b`)],
    ['stir-fry-rice', new RegExp(`\\b(vegetable|veggie|veg)\\b.*\\b${STIR}\\b`)],
    ['noodles', R.noodles],
    ['pasta', /\b(pasta|spaghetti|penne|lasagnas?|linguine|fettuccine|macaroni|mac|ziti|orzo|gnocchi|ravioli|rigatoni|tortellini)\b/],
    ['flatbread', /\b(pizzas?|flatbreads?|naan|calzones?)\b/],
    ['burger', /\b(burgers?|sliders?|sloppy joes?)\b/],
    ['sandwich', /\bsandwich(es)?\b/],
    ['wrap', /\b(wraps?|paninis?|pitas?|gyros?|banh mi|subs?|lettuce cups?|roll-?ups?)\b/],
    // skewers of meat (not fish, vegetables, tofu or cheese: those keep another drawing); before salad so "skewers
    // over salad" is skewers
    ['chicken-skewers', /^(?!.*\b(salmon|shrimp|fish|tuna|cod|scallops?|prawns?|vegetables?|veggies?|veggie|tofu|halloumi|paneer)\b).*\b(skewers?|kebabs?|yakitori|satay)\b/],
    ['salmon-salad', /\bsalmon\b.*\bsalads?\b|\bsalads?\b.*\bsalmon\b/],
    ['chicken-caesar', /\bcaesar\b/],
    ['salad', /\b(salads?|slaws?)\b/],
    ['teriyaki-salmon-bowl', /\bteriyaki salmon\b/],
    ['poke-bowl', /\bpoke\b/],
    ['salmon-rice-broccoli', /\bsalmon\b.*\b(rice|broccoli)\b/],
    ['salmon-potatoes-asparagus', /\bsalmon\b.*\b((?<!sweet )potato(es)?|asparagus)\b/],
    ['salmon', /\b(salmon|fish|cod|tilapia|shrimp|prawns?|tuna|halibut|trout|scallops?|mahi|seafood|bass|snapper|mackerel|sardines?)\b/],
    ['tofu-bowl', /\btofu\b/],
    ['buddha-bowl', /\bbuddha\b/],
    ['mediterranean-bowl', /\bmediterranean\b.*\bbowls?\b/],
    ['lentil-bowl', /\blentils?\b/],
    ['rice-and-beans', /\brice (and|&|with) beans\b/],
    ['grain-bowl', /\b(bowls?|rice|quinoa|grains?|risotto|pilaf|farro|couscous|bulgur)\b/],
    ['hard-boiled-eggs', /\bhard[- ]?boiled\b/],
    ['omelet', R.omelet],
    ['scrambled-eggs', R.scrambled],
    ['eggs', R.eggs],
    ['chicken-sweet-potato', /\bchicken\b.*\bsweet potato(es)?\b/],
    ['roast-chicken-thighs', /\bchicken thighs?\b/],
    ['grilled-chicken-plate', /\b(grilled|roast(ed)?|baked|seared|pan[- ]seared)\b.*\bchicken\b(?! sausages?)|\bchicken breasts?\b/],
    ['sheet-pan', /\b(chicken|roast(ed)?|sheet[- ]pan|bake[ds]?|thighs?|drumsticks?|pork|beef|lamb|turkey|steaks?|meatballs?|kebabs?|skewers?|tray ?bake)\b/]
  ];
  const SMOOTHIES = [
    ['smoothie-bowl', /\bsmoothie bowls?\b/],
    ['green-smoothie', /\b(green|spinach|kale)\b.*\bsmoothies?\b|\bsmoothies?\b.*\b(spinach|kale|greens?)\b/],
    ['smoothie', /\b(smoothies?|lassis?)\b/]
  ];
  const OATS = /\boat(s|meal)?\b(?! milk)/;
  const CEREAL_TITLE = /\b(cereal|cheerios|grape[- ]?nuts|corn flakes|bran flakes)\b(?!.*\boat(s|meal)?\b(?! milk))/;
  // breakfasts and snacks look for these first ("masala scrambled eggs" is eggs at breakfast);
  // other meals never get them ("meatballs with chive yogurt" isn't a parfait)
  const MORNING = [
    ['pancakes', /\bpancakes?\b/],
    ['waffles', /\bwaffles?\b/],
    ['french-toast', /\bfrench toast\b/],
    ['avocado-toast', /\bavocado toast\b/],
    ['peanut-butter-toast', /\bpeanut butter toast\b/],
    ['smoked-salmon-bagel', /\bsmoked salmon\b.*\bbagels?\b|\bbagels?\b.*\bsmoked salmon\b/],
    ['bagel-cream-cheese', /\bbagels?\b/],
    ['breakfast-sandwich', /\b(breakfast|egg( and| &)? cheese) (sandwich(es)?|muffins?)\b/],
    ['egg-muffins', /\begg (muffins?|cups|bites)\b/],
    ['chia-pudding', /\bchia pudding\b/],
    ['cereal-and-milk', CEREAL_TITLE],
    ['yogurt-bowl', /\byogh?urt bowls?\b/],
    ['granola-bowl', /\bgranola (bowl|and milk)\b/],
    ['parfait', /\b(parfaits?|yogh?urt|granola)\b/],
    ['overnight-oats', /\bovernight oats\b/],
    ['oatmeal', /\b(oats|oatmeal|porridge|overnight oats)\b/],
    ['hard-boiled-eggs', /\bhard[- ]?boiled\b/],
    ['omelet', R.omelet],
    ['scrambled-eggs', R.scrambled],
    ['eggs', R.eggs]
  ];

  const has = (names, re) => names.some(n => re.test(n));
  const BERRY = /\b(berr(y|ies)|strawberr|blueberr|raspberr|blackberr)/;
  const FRUIT = /\b(apples?|grapes?|pears?|oranges?|bananas?|berr(y|ies)|strawberr\w*|blueberr\w*|melon|fruit)\b/;
  const GREEN_VEG = /\b(broccoli|green beans|asparagus|carrots?|zucchini|cauliflower|brussels)\b/;
  const PLATES = [
    ['cottage-cheese-berries', (n, t) => /cottage/.test(t) && BERRY.test(t)],
    ['hummus-veggies', (n, t) => /hummus/.test(t) && /\b(carrots?|cucumbers?|celery|peppers?|veg(etables?|g(ie|y|ies))?)\b/.test(t)],
    ['apple-peanut-butter', (n, t) => /\bapples?\b/.test(t) && /peanut butter/.test(t)],
    ['string-cheese-fruit', (n, t) => /string cheese|mozzarella/.test(t) && FRUIT.test(t)],
    ['protein-bar', (n, t) => /\b(protein|nutrition|granola|snack|energy) bars?\b/.test(t)],
    ['snack-board', (n, t, k) => k === 'snack' && n.length >= 3 && /cheese|cracker/.test(t)],
    ['hard-boiled-eggs', (n, t) => /hard[- ]?boiled/.test(t)],
    ['eggs-and-toast', (n, t) => /\beggs?\b/.test(t) && /\b(toast|bread)\b/.test(t)],
    ['avocado-toast', (n, t) => /avocado/.test(t) && /\b(toast|bread)\b/.test(t)],
    ['peanut-butter-toast', (n, t) => /peanut butter/.test(t) && /\b(toast|bread)\b/.test(t)],
    ['sandwich', (n, t) => /\bbread\b|sandwich/.test(t) && /\b(turkey|ham|chicken|cheese|tuna|roast beef)\b|sandwich/.test(t)],
    ['salmon-rice-broccoli', (n, t) => /salmon/.test(t) && /\brice\b/.test(t)],
    ['salmon-potatoes-asparagus', (n, t) => /salmon/.test(t) && /(?<!sweet )potato|asparagus/.test(t)],
    ['chicken-sweet-potato', (n, t) => /chicken/.test(t) && /sweet potato/.test(t)],
    ['chicken-and-veg-plate', (n, t) => /chicken/.test(t) && GREEN_VEG.test(t)],
    ['yogurt-bowl', n => n.length > 0 && n.every(x => /yogh?urt|\b(oikos|skyr|siggi)/.test(x))],
    ['overnight-oats', (n, t) => /overnight/.test(t) || (/\boats\b|oatmeal/.test(t) && /yogh?urt|chia/.test(t))],
    ['cereal-and-milk', (n, t) => CEREAL_TITLE.test(t) && !OATS.test(t)],
    ...SMOOTHIES.map(([d, re]) => [d, (n, t) => re.test(t)])
  ];

  const TITLE_PLATES = new Set(['apple-peanut-butter', 'hummus-veggies', 'cottage-cheese-berries', 'protein-bar', 'string-cheese-fruit', 'eggs-and-toast']);
  const EMPTY = ['plate-empty', 'bowl-empty'];
  const ORIGINAL = ['burger', 'curry', 'eggs', 'flatbread', 'grain-bowl', 'noodles', 'oatmeal', 'parfait', 'pasta', 'plate', 'salad', 'salmon', 'sheet-pan', 'snack', 'soup', 'tacos', 'wrap'];
  const DISHES = [...new Set([...RULES, ...SMOOTHIES, ...MORNING, ...PLATES].map(r => r[0]).concat(ORIGINAL))];

  // a meal: { kind, fill } as it is in the plan; returns a picture name, e.g. 'curry'
  function dishFor(kind, fill) {
    const isRecipe = fill && fill.type === 'recipe';
    const names = !fill ? [] : isRecipe ? [fill.title || ''] : fill.type === 'food' ? [fill.name || ''] : (fill.items || []).map(i => i.name || '');
    const text = names.join(' ').toLowerCase();
    const lower = names.map(n => n.toLowerCase());
    const morning = kind === 'breakfast' || kind === 'snack';
    for (const [name, re] of SMOOTHIES) if (re.test(text)) return name;
    if (fill && !isRecipe) {
      for (const [name, test] of PLATES) if (test(lower, text, kind)) return name;
      // a plate of plain foods is a plate, unless it's yogurt, oats or eggs (snacks too), or a snack
      for (const [name, re] of MORNING) if (re.test(text)) return name;
      return kind === 'snack' ? 'snack' : 'plate';
    }
    // a few everyday plates are also recipe titles ("Apple Slices With Peanut Butter"): first at
    // breakfast and snack, but at lunch and dinner only after the main-dish rules ("Hummus Wrap" is a wrap)
    const titlePlate = () => { for (const [name, test] of PLATES) if (TITLE_PLATES.has(name) && test(lower, text, kind)) return name; };
    if (morning) { const t = titlePlate(); if (t) return t; }
    for (const [name, re] of morning ? MORNING.concat(RULES) : RULES) if (re.test(text)) return name;
    if (!morning) { const t = titlePlate(); if (t) return t; }
    return kind === 'breakfast' ? 'eggs' : kind === 'snack' ? 'snack' : 'plate';
  }

  const src = name => `/art/dishes/${name}.webp`;
  const api = { dishFor, DISHES, EMPTY, src };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.dishArt = api;
})(this);
