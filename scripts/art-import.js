// Copies the APPROVED drawings (ART_SRC, default the design/review folder) into the app and rebuilds
// public/art/manifest.json. decisions.json is the only source of truth; rerunnable; never writes to the source.
const fs = require('node:fs');
const path = require('node:path');

const SRC = process.env.ART_SRC || path.join(__dirname, '..', '..', 'design', 'art-2026-11');
const OUT = path.join(__dirname, '..', 'public', 'art');

const RENAME = {
  'avocado-toast-2': 'avocado-toast', 'flour-2': 'flour', 'cheddar-2': 'cheddar',
  'cornstarch-labeled': 'cornstarch', 'broth-labeled': 'broth', 'peanut-butter-labeled': 'peanut-butter'
};
// the 17 original dish drawings that were already in the app before the new art (not in the design folder)
const ORIGINALS = ['burger', 'curry', 'eggs', 'flatbread', 'grain-bowl', 'noodles', 'oatmeal', 'parfait', 'pasta', 'plate',
  'salad', 'salmon', 'sheet-pan', 'snack', 'soup', 'tacos', 'wrap'];
const ALIASES = { carrots: 'baby-carrots', carrot: 'baby-carrots' };

// Match words per ingredient beyond its own name. Plain words match side by side ("bell pepper"); "a+b" means both
// appear anywhere (USDA puts commas between). The longest match wins: "peanut butter" beats "butter".
const EXTRA = {
  almonds: 'almond|sliced almonds|almond slivers',
  anchovies: 'anchovy|anchovy fillets',
  apple: 'apple|apple slices',
  artichokes: 'artichoke|artichoke hearts',
  arugula: 'arugula|rocket',
  asparagus: 'asparagus',
  avocado: 'avocado|guacamole',
  'baby-carrots': 'baby carrots|carrot|carrots|carrot sticks|shredded carrots',
  bacon: 'bacon|pancetta',
  basil: 'basil|fresh basil',
  beer: 'beer|ale|lager|stout',
  beets: 'beet|beetroot',
  'bell-pepper': 'bell pepper|red pepper|green pepper|yellow pepper|orange pepper|sweet pepper|pepper+sweet|capsicum|roasted red peppers',
  berries: 'berries|mixed berries|raspberries|blackberries|cranberries|raspberry|blackberry',
  'black-beans': 'black beans|beans+black',
  'black-eyed-peas': 'black eyed peas|cowpeas',
  blueberries: 'blueberry|blueberries',
  'bread-crumbs': 'bread crumbs|breadcrumbs|panko',
  bread: 'bread|sourdough|toast|baguette|bagel|pita|english muffin|sandwich bread',
  broccoli: 'broccoli|broccolini',
  broth: 'broth|stock|chicken broth|chicken stock|beef broth|beef stock|vegetable broth|vegetable stock|bouillon',
  'brown-rice': 'brown rice|wild rice',
  'brown-sugar': 'brown sugar|light brown sugar|dark brown sugar',
  buckwheat: 'buckwheat|kasha',
  buns: 'buns|hamburger buns|burger buns|hot dog buns|dinner rolls|brioche',
  butter: 'butter|unsalted butter|salted butter|ghee|margarine',
  buttermilk: 'buttermilk',
  'butternut-squash': 'butternut squash|butternut|winter squash|acorn squash|kabocha|pumpkin|squash+butternut',
  cabbage: 'cabbage|napa cabbage|red cabbage|coleslaw mix',
  capers: 'capers',
  celery: 'celery|celery stalks|celery ribs',
  cheddar: 'cheddar|cheese+cheddar|sharp cheddar',
  'chicken-breast': 'chicken breast|chicken+breast',
  'chicken-tenderloins': 'chicken tenderloins|chicken tenders|chicken+tenderloin',
  'chicken-thighs': 'chicken thighs|chicken+thigh',
  chicken: 'chicken|chicken pieces|chicken drumsticks|chicken legs|chicken wings|ground chicken|chicken+drumstick',
  chickpeas: 'chickpeas|garbanzo beans|garbanzo|beans+garbanzo',
  'chili-peppers': 'chili pepper|chile pepper|chiles|chilies|serrano|thai chili|fresno chili|red chili|green chili',
  chives: 'chives|fresh chives',
  cilantro: 'cilantro|coriander leaves|fresh coriander',
  'coconut-milk': 'coconut milk|coconut cream',
  'cooking-wine': 'cooking wine|white wine|dry white wine|wine|sherry|rice wine|shaoxing|sake|marsala|vermouth',
  'corn-tortillas': 'corn tortillas|tortillas+corn',
  corn: 'corn|corn kernels|sweet corn|corn on the cob',
  cornmeal: 'cornmeal|corn meal|polenta',
  cornstarch: 'cornstarch|corn starch',
  cotija: 'cotija',
  'cottage-cheese': 'cottage cheese|cheese+cottage',
  crab: 'crab|crabmeat|crab meat',
  'cream-cheese': 'cream cheese|cheese+cream|neufchatel',
  cucumber: 'cucumber|english cucumber',
  dill: 'dill|dill weed|fresh dill',
  'dried-chiles': 'dried chiles|dried chili|ancho|guajillo|chipotle|chile de arbol',
  'dry-pasta': 'pasta|spaghetti|penne|macaroni|linguine|fettuccine|rigatoni|fusilli|rotini|orzo|lasagna|farfalle|ziti|tortellini|ravioli',
  edamame: 'edamame',
  'egg-noodles': 'egg noodles|noodles|rice noodles|ramen|udon|soba|lo mein|vermicelli|ramen noodles',
  eggplant: 'eggplant|aubergine',
  fennel: 'fennel|fennel bulb',
  feta: 'feta|feta cheese|cheese+feta',
  'fish-sauce': 'fish sauce',
  'flour-tortillas': 'flour tortillas|tortillas|tortilla|wraps|tortillas+flour',
  flour: 'flour|all purpose flour|whole wheat flour|bread flour|oat flour',
  garlic: 'garlic|garlic cloves|clove garlic|cloves garlic|minced garlic',
  ginger: 'ginger|ginger root|fresh ginger',
  'goat-cheese': 'goat cheese|chevre|cheese+goat',
  granola: 'granola',
  'greek-yogurt': 'greek yogurt|yogurt+greek|greek style yogurt',
  'green-beans': 'green beans|string beans|haricots verts|beans+snap|beans+green',
  'ground-beef': 'ground beef|beef+ground|hamburger meat|ground sirloin|beef mince',
  'ground-pork': 'ground pork|pork+ground|pork mince',
  gruyere: 'gruyere|cheese+gruyere|comte',
  ham: 'ham|prosciutto',
  'heavy-cream': 'cream|heavy cream|whipping cream|heavy whipping cream|cream+heavy|cream+whipping|double cream|half and half',
  honey: 'honey|agave',
  'hot-sauce': 'hot sauce|sriracha|tabasco|chili sauce|sambal|chili garlic sauce|harissa',
  hummus: 'hummus',
  jalapeno: 'jalapeno|jalapeno pepper',
  kale: 'kale|curly kale|lacinato kale',
  ketchup: 'ketchup|catsup',
  'kidney-beans': 'kidney beans|beans+kidney',
  leeks: 'leek',
  lemon: 'lemon|lemon juice|lemon zest|lemon wedges',
  lettuce: 'lettuce|romaine|romaine lettuce|iceberg lettuce|butter lettuce|little gem|lettuce+romaine',
  lime: 'lime|lime juice|lime zest|lime wedges',
  'maple-syrup': 'maple syrup|syrup|pancake syrup',
  mayonnaise: 'mayonnaise|mayo',
  milk: 'milk|whole milk|skim milk|oat milk|almond milk|soy milk|soymilk|nonfat milk',
  mint: 'mint|fresh mint|spearmint',
  mirin: 'mirin',
  'mixed-nuts': 'mixed nuts|nuts|cashews|pistachios|hazelnuts|macadamia nuts',
  mozzarella: 'mozzarella|cheese+mozzarella|fresh mozzarella',
  mushrooms: 'mushroom|cremini|shiitake|portobello|button mushrooms',
  mustard: 'mustard|dijon|dijon mustard',
  oats: 'oats|rolled oats|oatmeal|old fashioned oats|steel cut oats|cereals+oats',
  olives: '=olives|=black olives|=green olives|=kalamata olives|=kalamata olive|=black olive|=green olive',
  onion: 'onion|yellow onion|red onion|white onion|sweet onion',
  'orange-juice': 'orange juice',
  orange: 'orange|orange zest|orange segments',
  parmesan: 'parmesan|parmigiano|parmigiano reggiano|cheese+parmesan|pecorino',
  parsley: 'parsley|flat leaf parsley|italian parsley|fresh parsley',
  'peanut-butter': 'peanut butter|almond butter|nut butter|cashew butter',
  peanuts: 'peanut',
  pear: 'pear',
  peas: 'peas|green peas|snow peas|snap peas|sugar snap peas|split peas|peas+green',
  pecans: 'pecan|pecan halves',
  'pine-nuts': 'pine nuts|pignoli',
  'pork-chops': 'pork chops|pork+chop|pork loin|pork tenderloin|pork cutlets|pork',
  potatoes: 'potato|russet|yukon gold|baby potatoes|red potatoes|new potatoes|fingerling potatoes',
  'pumpkin-seeds': 'pumpkin seeds|pepitas|seeds+pumpkin|kernels+pumpkin',
  radishes: 'radish',
  raisins: 'raisins|sultanas',
  'red-wine': 'red wine|wine+red|dry red wine',
  rice: 'rice|white rice|jasmine rice|basmati rice|arborio rice|long grain rice|cooked rice',
  ricotta: 'ricotta|cheese+ricotta',
  rosemary: 'rosemary|fresh rosemary',
  'rotisserie-chicken': 'rotisserie chicken|rotisserie',
  'salad-greens': 'salad greens|mixed greens|spring mix|baby greens|salad mix|mesclun',
  salami: 'salami|pepperoni|soppressata',
  'salmon-fillet': 'salmon|salmon fillet|salmon fillets|fish+salmon',
  salsa: 'salsa|pico de gallo',
  sausage: 'sausage|chorizo|kielbasa|bratwurst|italian sausage|breakfast sausage|chicken sausage',
  scallions: 'scallions|green onion|green onions|spring onion|spring onions',
  seaweed: 'seaweed|nori|kelp|wakame',
  'sesame-seeds': 'sesame seeds|sesame seed',
  shallots: 'shallot',
  shrimp: 'shrimp|prawns|prawn',
  'smoked-salmon': 'smoked salmon|lox|salmon+smoked',
  'sour-cream': 'sour cream|creme fraiche',
  'soy-sauce': 'soy sauce|tamari|shoyu|coconut aminos|liquid aminos',
  soybeans: 'soybeans|soy beans',
  spices: 'spices|spice|paprika|smoked paprika|cumin|cumin seeds|cinnamon|oregano|thyme|turmeric|chili powder|curry powder|curry paste|garam masala|coriander|nutmeg|cayenne|cayenne pepper|bay leaf|bay leaves|red pepper flakes|crushed red pepper|pepper flakes|chili flakes|garlic powder|onion powder|ground cloves|whole cloves|allspice|ground ginger|ginger powder|italian seasoning|taco seasoning|seasoning|sage|cardamom|fennel seeds|mustard seeds|mustard powder|dry mustard|saffron|zaatar|sumac|herbes de provence|peppercorns|dried oregano|dried thyme|dried basil|dried parsley|dried dill|dried herbs|dried rosemary|dried mint|vanilla|vanilla extract',
  spinach: 'spinach|baby spinach|spinach leaves',
  steak: 'steak|sirloin|flank steak|ribeye|skirt steak|beef+steak|beef+sirloin|beef+flank|beef+tenderloin|beef+chuck|beef roast|beef',
  strawberries: 'strawberry|strawberries',
  sugar: 'sugar|granulated sugar|white sugar|powdered sugar|confectioners sugar|caster sugar',
  'sweet-potato': 'sweet potato|yam',
  tofu: 'tofu|firm tofu|silken tofu',
  'tomato-paste': 'tomato paste',
  'tomato-sauce': 'tomato sauce|marinara|passata|pasta sauce|pizza sauce|marinara sauce',
  tomatoes: 'tomato|cherry tomatoes|grape tomatoes|roma tomatoes|canned tomatoes|diced tomatoes|crushed tomatoes|plum tomatoes',
  'tortilla-chips': 'tortilla chips|corn chips|tortillas+chips',
  vinegar: 'vinegar|rice vinegar|wine vinegar|balsamic vinegar|cider vinegar|apple cider vinegar|red wine vinegar|white vinegar|balsamic',
  walnuts: 'walnut',
  'white-beans': 'white beans|cannellini|great northern beans|navy beans|beans+white|beans+cannellini|beans+navy',
  'whole-eggs': 'egg|egg whole|large eggs|egg yolks|egg whites|egg yolk|egg white',
  worcestershire: 'worcestershire|worcestershire sauce',
  yeast: 'yeast|active dry yeast|instant yeast',
  yogurt: 'yogurt|yoghurt|plain yogurt',
  zucchini: 'zucchini|courgette|summer squash|squash+summer'
};

const VOWELS = 'aeiou';
function singular(w) {
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w) && !/(ss|us|is)$/.test(w) && w.length > 3) return w.slice(0, -1);
  return w;
}
function plural(w) {
  if (/[^aeiou]y$/.test(w)) return [w.slice(0, -1) + 'ies'];
  if (/(s|x|z|ch|sh)$/.test(w)) return [w + 'es'];
  if (/o$/.test(w)) return [w + 's', w + 'es'];
  return [w + 's'];
}
// a word's singular and plural forms; a "+" word varies each part, a phrase varies its last word
function variants(word) {
  if (word.includes('+')) {
    return word.split('+').map(p => [...new Set([p, singular(p), ...plural(singular(p))])])
      .reduce((acc, forms) => acc.flatMap(a => forms.map(f => a ? `${a}+${f}` : f)), ['']);
  }
  const parts = word.split(' ');
  const last = parts.pop();
  return [...new Set([last, singular(last), ...plural(singular(last))])].map(f => [...parts, f].join(' '));
}
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();

function wordsFor(name) {
  const extra = (EXTRA[name] || '').split('|');
  // "=" words are exact: "olives" must not also match "olive oil"
  const raw = [(extra[0].startsWith('=') ? '=' : '') + name.replace(/-/g, ' '), ...extra].filter(Boolean);
  const out = new Set();
  for (const r of raw) {
    if (r.startsWith('=')) out.add(norm(r.slice(1)));
    else for (const v of variants(norm(r))) out.add(v);
  }
  return [...out].sort();
}

function main() {
  const decisions = JSON.parse(fs.readFileSync(path.join(SRC, 'review', 'decisions.json'), 'utf8'));
  for (const sub of ['dishes', 'ingredients']) fs.mkdirSync(path.join(OUT, sub), { recursive: true });
  const keep = { dishes: new Set(ORIGINALS), ingredients: new Set() };
  let copied = 0;
  for (const [kind, dest] of [['dish', 'dishes'], ['empty', 'dishes'], ['ingredient', 'ingredients']]) {
    const dir = path.join(SRC, 'cut', kind);
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.webp'))) {
      const src = f.slice(0, -5);
      if (decisions[src] !== 'approved') continue;
      const name = RENAME[src] || src;
      fs.copyFileSync(path.join(dir, f), path.join(OUT, dest, `${name}.webp`));
      keep[dest].add(name);
      copied++;
    }
  }
  for (const name of ORIGINALS) if (!fs.existsSync(path.join(OUT, 'dishes', `${name}.webp`))) throw new Error(`original drawing missing: ${name}`);
  // anything else in public/art is a rejected or retired drawing: remove it so it can't be used by mistake
  for (const dest of Object.keys(keep)) {
    for (const f of fs.readdirSync(path.join(OUT, dest))) {
      if (!keep[dest].has(f.replace(/\.webp$/, ''))) { fs.rmSync(path.join(OUT, dest, f)); console.log(`removed ${dest}/${f}`); }
    }
  }
  const names = dest => [...keep[dest]].sort();
  const manifest = {
    dishes: names('dishes').map(name => ({ name, file: `/art/dishes/${name}.webp` })),
    ingredients: names('ingredients').map(name => ({ name, file: `/art/ingredients/${name}.webp`, words: wordsFor(name) })),
    aliases: ALIASES
  };
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  require('./art-pad').main();
  console.log(`copied ${copied} approved drawings; manifest: ${manifest.dishes.length} dishes, ${manifest.ingredients.length} ingredients`);
}
if (require.main === module) main();
module.exports = { wordsFor, RENAME, ALIASES };
