// Allergies and dislikes are hard rules in code: a matched word drops the recipe or food.
const EXPANSIONS = {
  peanut: ['peanut'],
  'tree nut': ['almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut', 'macadamia', 'brazil nut', 'pine nut', 'pesto', 'praline', 'marzipan', 'nutella'],
  shellfish: ['shrimp', 'prawn', 'crab', 'lobster', 'scallop', 'clam', 'mussel', 'oyster', 'crawfish', 'crayfish', 'squid', 'calamari', 'octopus'],
  dairy: ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'whey', 'ghee', 'buttermilk', 'parmesan', 'mozzarella', 'feta', 'ricotta',
    'crème fraîche', 'creme fraiche', 'cheddar', 'queso', 'half-and-half', 'brie', 'mascarpone'],
  egg: ['egg', 'mayonnaise', 'mayo', 'aioli', 'meringue'],
  gluten: ['wheat', 'flour', 'bread', 'pasta', 'barley', 'rye', 'couscous', 'breadcrumb', 'panko', 'seitan', 'noodle', 'tortilla', 'spaghetti',
    'bun', 'beer', 'cracker', 'linguine', 'penne', 'macaroni', 'lasagna', 'lasagne', 'orzo', 'ramen', 'udon', 'farro', 'bulgur', 'pita',
    'puff pastry', 'crouton', 'soy sauce'],
  soy: ['soy', 'tofu', 'edamame', 'tempeh', 'miso', 'tamari', 'shoyu'],
  sesame: ['sesame', 'tahini', 'benne', 'hummus'],
  fish: ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'anchovy', 'sardine', 'halibut', 'trout', 'mackerel', 'haddock', 'snapper', 'bass',
    'swordfish', 'catfish', 'mahi']
};
const ALIASES = { nut: 'tree nut', 'tree-nut': 'tree nut', milk: 'dairy', lactose: 'dairy', wheat: 'gluten', eggs: 'egg', seafood: 'shellfish' };
// phrases that contain an allergy word but are not that food ("peanut butter" has no dairy, "almond flour" no
// gluten)
const NOT_IT = {
  butter: ['peanut butter', 'almond butter', 'cashew butter', 'apple butter', 'cocoa butter', 'sunflower butter', 'sunflower seed butter', 'shea butter'],
  milk: ['coconut milk', 'almond milk', 'soy milk', 'oat milk', 'rice milk', 'cashew milk'],
  cream: ['coconut cream', 'cream of tartar'],
  flour: ['almond flour', 'rice flour', 'coconut flour', 'corn flour', 'chickpea flour', 'tapioca flour', 'potato flour', 'cassava flour'],
  egg: ['eggplant'],
  oyster: ['oyster mushroom'],
  // "dairy-free yogurt" names the allergy word but is the safe food
  dairy: ['dairy-free', 'dairy free'],
  gluten: ['gluten-free', 'gluten free']
};
// Gluten-free forms of a gluten word: they only clear an allergy, a dislike of "tortillas" still means corn ones
// too.
const GLUTEN_FREE = {
  tortilla: ['corn tortilla'],
  noodle: ['rice noodle', 'glass noodle', 'rice stick noodle'],
  'soy sauce': ['gluten-free soy sauce', 'gluten free soy sauce', 'tamari soy sauce']
};

const singular = w => (w.endsWith('ies') ? w.slice(0, -3) + 'y'
  : /(oes|ches|shes|xes|sses)$/.test(w) ? w.slice(0, -2)
  : w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('sh') ? w.slice(0, -1) : w);
const clean = w => String(w || '').toLowerCase().trim().replace(/\s+/g, ' ');
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// whole words only, plural allowed: "almond" hits "almonds" but not "almondine"; "egg" never hits "eggplant"
function wordMatcher(words, notIt = NOT_IT) {
  const tests = [...new Set(words.map(clean).filter(Boolean).map(w => (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w)))].map(w => {
    // "berry" also hits "berries"; other words take -s or -es
    const form = /[^aeiou]y$/.test(w) ? `${escapeRe(w.slice(0, -1))}(y|ies)` : `${escapeRe(w)}(s|es)?`;
    const re = new RegExp(`(^|[^a-z])${form}($|[^a-z])`);
    const skip = notIt[w] || [];
    return { w, has: text => re.test(skip.reduce((t, phrase) => t.split(phrase).join(' '), text)) };
  });
  return names => {
    const text = (names || []).map(clean).join(' | ');
    return tests.filter(t => t.has(text)).map(t => t.w);
  };
}

// The allergy's own word plus its expansions ("tree nuts" -> almond, walnut, ...).
function expandAllergy(allergy) {
  const a = clean(allergy);
  const key = ALIASES[a] ?? ALIASES[singular(a)] ?? (EXPANSIONS[a] ? a : EXPANSIONS[singular(a)] ? singular(a) : null);
  return key ? [key, ...EXPANSIONS[key]] : [singular(a)];
}

// profile -> hits(names) -> the matched words (empty when nothing hits)
function allergyFilter(profile) {
  const allergies = (profile.allergies || []).flatMap(expandAllergy);
  const dislikes = (profile.dislikes || []).map(d => singular(clean(d)));
  if (!allergies.length && !dislikes.length) return () => [];
  const allergyHits = wordMatcher(allergies, { ...NOT_IT, ...GLUTEN_FREE });
  const dislikeHits = wordMatcher(dislikes);
  return names => [...new Set([...allergyHits(names), ...dislikeHits(names)])];
}

module.exports = { allergyFilter, wordMatcher, expandAllergy, singular, EXPANSIONS };
