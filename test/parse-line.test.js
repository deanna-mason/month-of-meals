const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLine } = require('../lib/ingredients/parse-line');

const cases = [
  ['5 pounds ripe plum tomatoes', { qty: 5, unit: 'lb', kind: 'weight', name: 'ripe plum tomatoes' }],
  ['3-1/2 pounds firm eggplants', { qty: 3.5, unit: 'lb' }],
  ['1 1/2 cups milk', { qty: 1.5, unit: 'cup', kind: 'volume', name: 'milk' }],
  ['½ cup extra-virgin olive oil', { qty: 0.5, unit: 'cup', name: 'extra-virgin olive oil' }],
  ['3 cups finely chopped onions, about 1-1/4 pounds', { qty: 3, unit: 'cup', altGrams: 567, name: 'finely chopped onions' }],
  ['2 teaspoons salt, plus more to taste', { qty: 2, unit: 'tsp', toTaste: false, name: 'salt' }],
  ['Salt and pepper to taste', { qty: null, toTaste: true }],
  ['1 (14.5-ounce) can diced tomatoes', { qty: 1, unit: 'can', kind: 'count', parenGrams: 411, name: 'diced tomatoes' }],
  ['2 (8 oz) packages cream cheese', { qty: 2, unit: 'package', parenGrams: 227 }],
  ['2 large eggs', { qty: 2, unit: 'large', kind: 'count', size: 'large', name: 'eggs' }],
  ['3 cloves garlic, minced', { qty: 3, unit: 'clove', kind: 'count', name: 'garlic' }],
  ['1 onion', { qty: 1, unit: null, kind: null, name: 'onion' }],
  ['2 to 3 tablespoons lemon juice', { qty: 2.5, unit: 'tbsp' }],
  ['2-3 T butter', { qty: 2.5, unit: 'tbsp' }],
  ['1/4 t cayenne', { qty: 0.25, unit: 'tsp' }],
  ['8 fl oz chicken broth', { qty: 8, unit: 'fl oz', kind: 'volume' }],
  ['500 g chicken thighs (about 1 pound)', { qty: 500, unit: 'g', altGrams: 454 }],
  ['3 or 4 large branches fresh basil with leaves', { qty: 3.5, unit: 'large', size: 'large' }],
  ['1/2 cup olive oil', { qty: 0.5, unit: 'cup', name: 'olive oil' }],
  ['.5 cup rice', { qty: 0.5, unit: 'cup' }],
  ['a pinch of saffron', { qty: 1, unit: 'pinch' }],
  ['1 15-ounce can black beans, drained', { qty: 1, unit: 'can', parenGrams: 425, name: 'black beans' }],
  ['4 (about 8 ounces each) chicken breasts', { qty: 4, parenGrams: 227, altGrams: null }],
  ['2 tbsps butter', { qty: 2, unit: 'tbsp' }],
  ['Kosher salt and freshly ground black pepper', { qty: null, toTaste: true }],
  ['Salt', { toTaste: true }],
  ['Chicken:', { header: true }],
  ['Makes about 3 quarts of sauce', { header: true }],
  ['', { header: true }],
  ['About 1/2 teaspoon salt', { qty: 0.5, unit: 'tsp', name: 'salt' }],
  ['Scant 1 cup sugar', { qty: 1, unit: 'cup', name: 'sugar' }],
  ['Dash of salt', { qty: 1, unit: 'dash', name: 'salt' }],
  ['Juice of 1 lemon', { qty: 1, name: 'lemon', toTaste: false }],
  ['juice of half a lemon', { qty: 0.5, name: 'lemon' }],
  ['Zest of 1 lemon', { toTaste: true }],
  ['Cooking spray', { toTaste: true }],
  ['salt &amp; pepper', { toTaste: true }],
  ['&nbsp', { header: true }],
  ['Ingredients', { header: true }],
  ['or', { header: true }],
  ['(optional)', { header: true }],
  [', divided', { header: true }],
  // "A or B" names take the last choice; leading skinless/boneless is not the food
  ['1 tablespoon vegetable or canola oil', { qty: 1, unit: 'tbsp', name: 'canola oil' }],
  ['3 tablespoons vegetable, canola, or peanut oil', { qty: 3, unit: 'tbsp', name: 'peanut oil' }],
  ['1/4 cup red or white wine vinegar', { name: 'white wine vinegar' }],
  ['4 (6-ounce) skinless, boneless chicken breast halves', { qty: 4, parenGrams: 170, name: 'chicken breast halves' }],
  ['1 T. flour', { qty: 1, unit: 'tbsp', name: 'flour' }],
  // outliers (a 100 g line read as 100 chickens): metric with an imperial twin, "gr", "40+"
  ['225g/8oz egg noodles', { qty: 225, unit: 'g', kind: 'weight', name: 'egg noodles' }],
  ['100ml/3 1/2fl oz double cream', { qty: 100, unit: 'ml', name: 'double cream' }],
  ['500 gr Sausages', { qty: 500, unit: 'g', name: 'sausages' }],
  ['40+ cloves of garlic', { qty: 40, unit: 'clove', name: 'garlic' }],
  ['450 gms yogurt', { qty: 450, unit: 'g', name: 'yogurt' }],
  // a lost space in old recipes: "31/2 pounds" is 3 1/2, "13/4 cups" is 1 3/4
  ['31/2 pounds chicken pieces', { qty: 3.5, unit: 'lb' }],
  ['13/4 cups milk', { qty: 1.75, unit: 'cup' }],
  ['3/4 cup milk', { qty: 0.75 }],
  // "N ounces each" after the name is one item's weight, not the total
  ['4 skinless striped bass fillets (6 ounces each)', { qty: 4, parenGrams: 170, altGrams: null, name: 'striped bass fillets' }],
  ['4 boneless, skinless chicken breasts (6 to 8 ounces each)', { qty: 4, parenGrams: 198, altGrams: null, name: 'chicken breasts' }]
];

for (const [line, want] of cases) {
  test(`parseLine: ${line || '(empty)'}`, () => {
    const got = parseLine(line);
    for (const [k, v] of Object.entries(want)) {
      if (typeof v === 'number') assert.ok(Math.abs(got[k] - v) < (k === 'qty' ? 1e-9 : 0.5), `${k}: ${got[k]} vs ${v}`);
      else assert.equal(got[k], v, k);
    }
  });
}

test('never NaN on junk', () => {
  for (const s of ['1/0 cup x', '- - -', '1-', '((', '2 x 3']) {
    const p = parseLine(s);
    assert.ok(p.qty === null || Number.isFinite(p.qty), s);
  }
});
