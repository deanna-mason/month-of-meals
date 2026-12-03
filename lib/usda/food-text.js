// Keys are exact lowercased comma-parts of USDA names (each must exist in data/foods.json), or whole names when no
// part is specific enough. Never key a plain word like 'onions': most foods would pick it up.
const SYNONYMS = {
  'coriander (cilantro) leaves': 'cilantro, coriander leaves',
  'coriander leaf': 'dried cilantro',
  'spring or scallions (includes tops and bulb)': 'green onions, scallions',
  'chickpeas (garbanzo beans': 'garbanzo beans, chickpeas',
  'zucchini': 'courgette',
  'eggplant': 'aubergine',
  'arugula': 'rocket',
  'shrimp': 'prawns',
  'squid (calamari)': 'calamari',
  'squid': 'calamari',
  'catsup': 'ketchup',
  'chinese (pak-choi)': 'bok choy',
  'chinese (pe-tsai)': 'napa cabbage',
  'snap': 'green beans, string beans',
  'heavy whipping': 'heavy cream, whipping cream',
  'half and half': 'half-and-half cream',
  'red or cayenne': 'cayenne pepper, red pepper flakes',
  'baking soda': 'bicarbonate of soda',
  'cornstarch': 'corn starch, cornflour',
  'sugars, granulated': 'white sugar',
  'sugars, powdered': "confectioners' sugar, icing sugar",
  'sugars, brown': 'brown sugar',
  'peppers, sweet, red, raw': 'red bell pepper',
  'peppers, sweet, green, raw': 'green bell pepper',
  'peppers, sweet, yellow, raw': 'yellow bell pepper',
  'cos or romaine': 'romaine lettuce',
  'rutabagas': 'swede, yellow turnip',
  'black turtle': 'black beans',
  'great northern': 'white beans',
  'soy sauce made from soy and wheat (shoyu)': 'soy sauce',
  'witloof': 'belgian endive',
  'stock': 'broth',
  'cumin seed': 'cumin',
  'beef, ground, 80% lean meat / 20% fat, raw': 'ground beef, hamburger',
  'beef, ground, 90% lean meat / 10% fat, raw': 'ground beef, hamburger',
  'cream, sour, cultured': 'sour cream',
  'white button': 'button mushrooms',
  'ginger root': 'fresh ginger',
  'frankfurter': 'hot dog',
  'all-purpose': 'plain flour',
  'sesame butter': 'tahini'
};

function foodText(food) {
  const parts = food.name.split(',').map(p => p.trim().toLowerCase());
  const extra = [SYNONYMS[food.name.toLowerCase()], ...parts.map(p => SYNONYMS[p])].filter(Boolean);
  return extra.length ? `${food.name} (also: ${[...new Set(extra)].join('; ')})` : food.name;
}

module.exports = { foodText, SYNONYMS };
