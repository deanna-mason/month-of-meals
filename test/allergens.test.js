const test = require('node:test');
const assert = require('node:assert/strict');
const { allergyFilter, wordMatcher, expandAllergy } = require('../lib/plan/allergens');

test('whole words only, plurals allowed', () => {
  const hits = wordMatcher(['almond', 'egg', 'oil']);
  assert.deepEqual(hits(['sliced almonds']), ['almond']);
  assert.deepEqual(hits(['eggplant', 'boil water']), []);
  assert.deepEqual(hits(['2 large eggs']), ['egg']);
});

test('allergies expand to their foods', () => {
  assert.deepEqual(expandAllergy('Tree nuts').slice(0, 3), ['tree nut', 'almond', 'walnut']);
  assert.ok(expandAllergy('shellfish').includes('shrimp'));
  assert.ok(expandAllergy('milk').includes('cheese'));
  assert.deepEqual(expandAllergy('kiwi'), ['kiwi']);
  const hits = allergyFilter({ allergies: ['tree nuts', 'shellfish'] });
  assert.deepEqual(hits(['walnuts', 'chicken']), ['walnut']);
  assert.deepEqual(hits(['Crustaceans, shrimp, raw']), ['shrimp']);
});

test('the phrase that is not the allergen does not hit', () => {
  const dairy = allergyFilter({ allergies: ['dairy'] });
  assert.deepEqual(dairy(['peanut butter', 'coconut milk']), []);
  assert.deepEqual(dairy(['peanut butter', 'butter']), ['butter']);
  assert.deepEqual(allergyFilter({ allergies: ['gluten'] })(['almond flour']), []);
  assert.deepEqual(allergyFilter({ allergies: ['gluten'] })(['all-purpose flour']), ['flour']);
});

test('USDA names are matched too', () => {
  assert.deepEqual(allergyFilter({ allergies: ['peanuts'] })(['Peanut butter, smooth style, with salt']), ['peanut']);
  assert.deepEqual(allergyFilter({ allergies: ['dairy'] })(['Cheese, cottage, lowfat, 2% milkfat']), ['cheese']);
});

test('dislikes match without expansion', () => {
  const hits = allergyFilter({ dislikes: ['mushrooms', 'cilantro'] });
  assert.deepEqual(hits(['cremini mushrooms', 'fresh cilantro']), ['mushroom', 'cilantro']);
  assert.deepEqual(allergyFilter({ dislikes: ['fish'] })(['salmon']), []);
});

test('nothing to avoid never hits', () => {
  assert.deepEqual(allergyFilter({})(['peanuts']), []);
  assert.deepEqual(allergyFilter({ allergies: ['peanut'] })(undefined), []);
});

test('plural forms match whatever form was typed (y/ies, es)', () => {
  assert.deepEqual(allergyFilter({ allergies: ['fish'] })(['anchovies']), ['anchovy']);
  const berry = allergyFilter({ dislikes: ['strawberries'] });
  assert.deepEqual(berry(['fresh strawberries']), ['strawberry']);
  assert.deepEqual(berry(['strawberry jam']), ['strawberry']);
  assert.deepEqual(allergyFilter({ dislikes: ['peach'] })(['peaches']), ['peach']);
  assert.deepEqual(allergyFilter({ dislikes: ['peaches'] })(['sliced peach']), ['peach']);
  assert.deepEqual(allergyFilter({ dislikes: ['tomato'] })(['tomatoes']), ['tomato']);
  assert.deepEqual(allergyFilter({ dislikes: ['tomatoes'] })(['tomato']), ['tomato']);
  assert.deepEqual(wordMatcher(['cherry'])(['cherries']), ['cherry']);
  assert.deepEqual(allergyFilter({ allergies: ['egg'] })(['eggplant']), []);
  assert.deepEqual(allergyFilter({ allergies: ['dairy'] })(['peanut butter']), []);
});

test('more words per allergy: dairy cheeses and creams', () => {
  const dairy = allergyFilter({ allergies: ['dairy'] });
  for (const w of ['grated parmesan', 'fresh mozzarella', 'crumbled feta', 'ricotta', 'crème fraîche', 'creme fraiche', 'sharp cheddar', 'queso fresco', 'half-and-half', 'brie', 'ghee', 'whey protein', 'buttermilk', 'mascarpone']) {
    assert.ok(dairy([w]).length, w);
  }
});

test('more words per allergy: gluten, with corn tortillas, rice noodles and tamari left alone', () => {
  const gluten = allergyFilter({ allergies: ['gluten'] });
  for (const w of ['egg noodles', 'flour tortillas', 'spaghetti', 'hamburger buns', 'beer', 'saltine crackers', 'linguine', 'penne', 'macaroni', 'lasagna noodles', 'orzo', 'ramen', 'udon', 'farro', 'bulgur', 'pita', 'puff pastry', 'croutons', 'couscous', 'panko', 'breadcrumbs', 'soy sauce']) {
    assert.ok(gluten([w]).length, w);
  }
  assert.deepEqual(gluten(['corn tortillas', 'rice noodles', 'gluten-free soy sauce', 'tamari']), []);
  assert.deepEqual(allergyFilter({ dislikes: ['tortillas'] })(['corn tortillas']), ['tortilla']);
});

test('more words per allergy: fish and shellfish, with oyster mushrooms left alone', () => {
  const fish = allergyFilter({ allergies: ['fish'] });
  for (const w of ['sea bass', 'swordfish steaks', 'catfish', 'mahi-mahi', 'halibut', 'trout', 'sardines', 'mackerel', 'red snapper']) assert.ok(fish([w]).length, w);
  const shellfish = allergyFilter({ allergies: ['shellfish'] });
  for (const w of ['squid', 'fried calamari', 'octopus', 'crawfish', 'oysters', 'oyster sauce']) assert.ok(shellfish([w]).length, w);
  assert.deepEqual(shellfish(['oyster mushrooms']), []);
});

test('more words per allergy: tree nuts, egg and soy', () => {
  const nuts = allergyFilter({ allergies: ['tree nuts'] });
  for (const w of ['basil pesto', 'pecan praline', 'marzipan', 'nutella']) assert.ok(nuts([w]).length, w);
  const egg = allergyFilter({ allergies: ['egg'] });
  for (const w of ['garlic aioli', 'meringue', 'mayonnaise', 'mayo']) assert.ok(egg([w]).length, w);
  assert.deepEqual(allergyFilter({ allergies: ['soy'] })(['white miso']), ['miso']);
  assert.deepEqual(allergyFilter({ allergies: ['soy'] })(['2 tbsp tamari', 'shoyu ramen broth']), ['tamari', 'shoyu']);
});

test('sesame allergy drops tahini', () => {
  const hits = allergyFilter({ allergies: ['sesame'] });
  assert.deepEqual(hits(['2 tbsp tahini']), ['tahini']);
  assert.ok(hits(['sesame seeds']).length);
  assert.deepEqual(hits(['1 cup hummus']), ['hummus']);
});
