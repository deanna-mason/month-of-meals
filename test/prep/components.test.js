const test = require('node:test');
const assert = require('node:assert/strict');
const { planToComponents, methodFor, prepDayNumbers } = require('../../lib/prep/components');
const { startState } = require('../helpers/graph-fixtures');

const recipe = extra => ({
  type: 'recipe', recipeId: 'r1', title: 'Lemon Chicken Traybake', portion: 1.5, macros: { kcal: 600, protein: 40 },
  names: ['chicken thighs', 'lemon'], ingredients: [], servings: 4, equipment: ['oven', 'stovetop'],
  effort: 'About 50 minutes, 20 hands-on, one pan', makeAhead: 'Keeps 3 days; freezes 2 months.',
  lines: [{ name: 'chicken thighs', fdcId: 1, grams: 800 }, { name: 'lemon', fdcId: 2, grams: 100 }, { name: 'water', fdcId: null, grams: 250 }, { name: 'salt', fdcId: 3, grams: null }],
  ...extra
});
const plate = items => ({ type: 'plate', items, macros: { kcal: 500, protein: 40 }, warnings: [] });
const FOODS = {
  10: { name: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', group: 'Poultry Products' },
  11: { name: 'Rice, white, long-grain, regular, cooked', group: 'Cereal Grains and Pasta' },
  12: { name: 'Spinach, raw', group: 'Vegetables and Vegetable Products' },
  13: { name: 'Chicken, broilers or fryers, meat only, raw', group: 'Poultry Products' }
};

test('prep days: Sun is the Sunday before the week (0), Wed is 3; the week\'s own Sunday is never a prep day', () => {
  assert.deepEqual(prepDayNumbers({ prepDays: ['Sun', 'Wed'] }), [0, 3]);
  assert.deepEqual(prepDayNumbers({ prepDays: ['Wed', 'Sat', 'Sun', 'Wed'] }), [0, 3, 6]);
  assert.deepEqual(prepDayNumbers({}), []);
});

test('methodFor: the most demanding station a recipe uses', () => {
  assert.equal(methodFor(['stovetop', 'oven']), 'oven');
  assert.equal(methodFor(['grill', 'oven']), 'grill');
  assert.equal(methodFor(['slow-cooker']), 'stovetop');
  assert.equal(methodFor(['air-fryer']), 'oven');
  assert.equal(methodFor(['no-cook', 'blender']), 'counter');
  assert.equal(methodFor([]), 'stovetop');
});

test('a recipe slot is one component: raw grams for the servings eaten, its days, its time and keep', () => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill = recipe();
  const { components, prepDays } = planToComponents(plan, 0, profile, FOODS);
  assert.deepEqual(prepDays, [0, 3]);
  const [c] = components;
  assert.deepEqual(c, {
    id: 'w1-dinner-1', kind: 'recipe', recipeId: 'r1', item: 'Lemon Chicken Traybake', dish: 'Mon+Tue dinner',
    // (800 + 100) g for 4 servings; 1.5 servings on each of 2 days = 3 servings
    method: 'oven', rawGrams: 675, servings: 3,
    eatDays: [1, 2], handsOn: 20,
    // the recipe says 3 days; cooked poultry keeps up to 4: the stricter wins
    keepDays: 3, freezes: true, freezerDays: 60, fresh: false
  });
});

test('recipe keep: FoodKeeper caps a long make-ahead claim; "best fresh" has nothing to make ahead; no grams uses a default', () => {
  const { plan, profile } = startState();
  const slots = plan.weeks[0].slots.filter(s => s.part === 1);
  slots.find(s => s.kind === 'lunch').fill = recipe({ recipeId: 'r2', title: 'Chicken Soup', makeAhead: 'Keeps 7 days.' });
  slots.find(s => s.kind === 'dinner').fill = recipe({ recipeId: 'r3', title: 'Crispy Fish Tacos', makeAhead: 'Best fresh; the batter goes soft.', lines: [], servings: null });
  const [soup, tacos] = planToComponents(plan, 0, profile, FOODS).components;
  assert.equal(soup.keepDays, 4);
  assert.equal(tacos.fresh, true);
  assert.equal(tacos.keepDays, 0);
  assert.equal(tacos.rawGrams, 350 * 3);
});

test('a main ingredient with no amount ("4 salmon fillets") makes the dish at least the default size; unmeasured seasoning doesn\'t', () => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill = recipe({ lines: [{ name: 'sake', fdcId: 5, grams: 30 }, { name: 'salmon fillets', fdcId: 6, grams: null }, { name: 'salt', fdcId: 3, grams: null }] });
  // 3 servings: 30 g of sake alone would be 23 g; the default is 350 g a serving
  assert.equal(planToComponents(plan, 0, profile, FOODS).components[0].rawGrams, 1050);
});

test('plate foods that are ready as bought (canned, smoked, deli) need no prep; dry legumes do', () => {
  const { cookingFor } = require('../../lib/prep/components');
  assert.equal(cookingFor({ name: 'Fish, tuna, light, canned in water', group: 'Finfish and Shellfish Products' }), null);
  assert.equal(cookingFor({ name: 'Fish, salmon, chinook, smoked', group: 'Finfish and Shellfish Products' }), null);
  assert.equal(cookingFor({ name: 'Bologna, beef', group: 'Sausages and Luncheon Meats' }), null);
  assert.equal(cookingFor({ name: 'Rice flour, white', group: 'Cereal Grains and Pasta' }), null);
  assert.equal(cookingFor({ name: 'Peanuts, raw', group: 'Legumes and Legume Products' }), null);
  assert.equal(cookingFor({ name: 'Lentils, dry', group: 'Legumes and Legume Products' }).method, 'stovetop');
  assert.equal(cookingFor({ name: 'Fish, cod, Atlantic, raw', group: 'Finfish and Shellfish Products' }).method, 'oven');
});

test('plate foods that need cooking are components per set of days; raw produce is not', () => {
  const { plan, profile } = startState();
  const slot = (kind, part) => plan.weeks[0].slots.find(s => s.kind === kind && s.part === part);
  slot('lunch', 0).fill = plate([{ fdcId: 10, name: 'chicken', grams: 120 }, { fdcId: 11, name: 'rice', grams: 150 }, { fdcId: 12, name: 'spinach', grams: 60 }]);
  slot('snack', 0).fill = plate([{ fdcId: 10, name: 'chicken', grams: 80 }]);
  slot('snack', 2).fill = plate([{ fdcId: 13, name: 'chicken raw', grams: 100 }]);
  const { components } = planToComponents(plan, 0, profile, FOODS);
  assert.deepEqual(components.map(c => [c.id, c.method, c.rawGrams, c.eatDays.join(','), c.keepDays]), [
    // two plates of Mon+Tue share the chicken: (120 + 80) x 2 days, cooked, / 0.71 yield
    ['w1-MonTue-food-10', 'oven', 563, '1,2', 4],
    ['w1-MonTue-food-11', 'stovetop', 120, '1,2', 6],
    // a raw entry is already raw grams: 100 x 2 days
    ['w1-FriSat-food-13', 'oven', 200, '5,6', 4]
  ]);
  assert.equal(components[0].dish, 'Mon+Tue lunch, Mon+Tue snack');
  assert.equal(components[0].handsOn, 10);
});

test('a breakfast eaten all week is one component for all seven days; plates on different days stay apart', () => {
  const { plan, profile } = startState({ intake: { repeat: { breakfast: 'week', lunch: 'pairs', dinner: 'daily' } } });
  const slot = id => plan.weeks[0].slots.find(s => s.id === id);
  slot('w1-breakfast-1').fill = recipe({ recipeId: 'oats', title: 'Baked Oats' });
  slot('w1-dinner-1').fill = plate([{ fdcId: 10, name: 'chicken', grams: 100 }]);
  slot('w1-dinner-2').fill = plate([{ fdcId: 10, name: 'chicken', grams: 100 }]);
  const { components } = planToComponents(plan, 0, profile, FOODS);
  const oats = components.find(c => c.recipeId === 'oats');
  assert.deepEqual([oats.dish, oats.eatDays, oats.servings], ['Every day breakfast', [1, 2, 3, 4, 5, 6, 7], 1.5 * 7]);
  assert.deepEqual(components.filter(c => c.kind === 'food').map(c => [c.id, c.eatDays, c.dish]), [
    ['w1-Mon-food-10', [1], 'Mon dinner'],
    ['w1-Tue-food-10', [2], 'Tue dinner']
  ]);
});

// PREP1: dishes cooked to order (omelets, scrambled, fried and poached eggs) prep only the filling ahead
const omelet = extra => recipe({
  recipeId: 'kimchi', title: 'Kimchi Omelet With Sriracha Syrup', portion: 1, servings: 1, equipment: ['stovetop'],
  effort: '15 min, one small pot plus a skillet, mostly hands-on', makeAhead: 'Omelet is best eaten fresh; not for freezing.',
  names: ['rice vinegar', 'sugar', 'eggs', 'kimchi'],
  lines: [{ name: 'rice vinegar', fdcId: 1, grams: 119 }, { name: 'sugar', fdcId: 2, grams: 63 }, { name: 'kimchi', fdcId: null, grams: null }, { name: 'eggs', fdcId: 3, grams: 100 }],
  ...extra
});

test('PREP1: a kimchi omelet is a filling job: stovetop, a few minutes, keeps like cooked veg, weighed without the eggs', () => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0).fill = omelet();
  const [c] = planToComponents(plan, 0, profile, FOODS).components;
  assert.equal(c.item, 'Kimchi Omelet filling');
  assert.equal(c.recipeId, 'kimchi');
  assert.equal(c.method, 'stovetop');
  assert.equal(c.handsOn, 10);
  // the kimchi has no amount, so a serving counts the filling default 100 g, x 2 days; the eggs, vinegar and sugar don't count
  assert.equal(c.rawGrams, 200);
  // keeps like cooked veg; a filling doesn't freeze
  assert.deepEqual([c.keepDays, c.freezes, c.freezerDays, c.fresh], [4, false, null, false]);
  assert.equal(c.note, 'Cook the eggs the day you eat it.');
});

test('PREP1: a frittata stays a whole make-ahead dish', () => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0).fill = recipe({
    recipeId: 'fritt', title: "Virginie'S Frittata", equipment: ['stovetop', 'oven'], effort: 'About 40 minutes, 20 hands-on',
    makeAhead: 'Fridge 4 days; slices reheat well.', names: ['eggs', 'shallots', 'baby spinach'],
    lines: [{ name: 'eggs', fdcId: 3, grams: 450 }, { name: 'shallots', fdcId: 4, grams: 160 }]
  });
  const [c] = planToComponents(plan, 0, profile, FOODS).components;
  assert.equal(c.item, "Virginie'S Frittata");
  assert.equal(c.method, 'oven');
  assert.equal(c.handsOn, 20);
  assert.equal(c.note, undefined);
});

test('PREP1: fried eggs with nothing but seasoning and fat have no prep job: cooked fresh', () => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0).fill = omelet({
    recipeId: 'fried', title: 'Crispy Fried Eggs', makeAhead: 'Keeps 2 days.', names: ['eggs', 'butter', 'salt', 'black pepper'],
    lines: [{ name: 'eggs', fdcId: 3, grams: 100 }, { name: 'butter', fdcId: 5, grams: 14 }, { name: 'salt', fdcId: 6, grams: 1 }, { name: 'black pepper', fdcId: 7, grams: 0 }]
  });
  const [c] = planToComponents(plan, 0, profile, FOODS).components;
  assert.deepEqual([c.fresh, c.keepDays], [true, 0]);
});

// fix round 1: only real food to cook ahead makes a filling (not oil, seasoning, sauce, sugar, flour, dairy, bread)
const breakfast = (fill) => {
  const { plan, profile } = startState();
  plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0).fill = fill;
  return planToComponents(plan, 0, profile, FOODS).components[0];
};

test('PREP1 fix 1: Slowly Scrambled Eggs With Mirin and Thai-Style Omelet (Khai Jiao) have no prep job', () => {
  const mirin = breakfast(omelet({ recipeId: 'mirin', title: 'Slowly Scrambled Eggs With Mirin', servings: 2, names: [],
    lines: [{ name: 'eggs', fdcId: 3, grams: 176 }, { name: 'mirin', fdcId: 8, grams: 29 }, { name: 'sugar', fdcId: 2, grams: 12 }, { name: 'chives', fdcId: 9, grams: null }, { name: 'cold butter', fdcId: 5, grams: 13 }, { name: 'creme fraiche', fdcId: 10, grams: 12 }] }));
  const khai = breakfast(omelet({ recipeId: 'khai', title: 'Thai-Style Omelet (Khai Jiao)', names: [],
    lines: [{ name: 'eggs', fdcId: 3, grams: 100 }, { name: 'lime juice', fdcId: 11, grams: 3 }, { name: 'fish sauce', fdcId: 12, grams: 6 }, { name: 'water', fdcId: 13, grams: 15 }, { name: 'rice flour', fdcId: 14, grams: 10 }, { name: 'vegetable oil', fdcId: 15, grams: 191 }] }));
  assert.deepEqual([mirin.fresh, mirin.keepDays, mirin.item], [true, 0, 'Slowly Scrambled Eggs With Mirin']);
  assert.deepEqual([khai.fresh, khai.keepDays], [true, 0]);
});

test('PREP1 fix 1: the filling weight is the real food only; peppers are food, black pepper is seasoning', () => {
  const c = breakfast(omelet({ recipeId: 'hearty', title: 'Hearty Omelet', names: [],
    lines: [{ name: 'eggs', fdcId: 3, grams: 110 }, { name: 'coconut oil', fdcId: 16, grams: 12 }, { name: 'onion', fdcId: 17, grams: 20 }, { name: 'green pepper', fdcId: 18, grams: 19 }, { name: 'freshly ground black pepper', fdcId: 19, grams: 2 }] }));
  // (20 + 19) g x 2 days
  assert.deepEqual([c.fresh, c.rawGrams], [false, 78]);
});

test('PREP1 fix 1: huevos rancheros: the filling leaves out the tortillas and cheese', () => {
  const c = breakfast(omelet({ recipeId: 'huevos', title: 'Huevos Rancheros', names: [],
    lines: [{ name: 'part 1', fdcId: null, grams: null }, { name: 'eggs', fdcId: 3, grams: 88 }, { name: 'corn tortilla', fdcId: 20, grams: 19 }, { name: 'cheddar cheese', fdcId: 21, grams: 17 }, { name: 'extra virgin olive oil', fdcId: 22, grams: 14 }, { name: 'tomatoes', fdcId: 23, grams: 19 }, { name: 'onions', fdcId: 17, grams: 5 }, { name: 'cilantro', fdcId: 24, grams: 1 }] }));
  assert.deepEqual([c.item, c.rawGrams], ['Huevos Rancheros filling', 48]);
});


test('PREP1 fix 1: cooked to order is decided by the title: a bowl with a fried egg on top stays a normal dish', () => {
  const c = breakfast(recipe({ recipeId: 'bowl', title: 'Bibimbap With Bacon And Kimchi', names: ['rice', 'bacon', 'kimchi', 'fried eggs'] }));
  assert.deepEqual([c.item, c.method, c.note], ['Bibimbap With Bacon And Kimchi', 'oven', undefined]);
});

// fix round 2: fat, water and cheese words count only at the end of a name; herbs only as the whole name
test('PREP1 fix 2: butter beans, water chestnuts, herb sausage and foods packed in oil are filling; the fat itself is not', () => {
  const { NOT_FILLING } = require('../../lib/prep/cook-to-order');
  for (const food of ['butter beans', 'water chestnuts', 'herb sausage', 'tuna in oil', 'sun-dried tomatoes in oil', 'cheese ravioli']) assert.equal(NOT_FILLING.test(food), false, food);
  for (const not of ['olive oil', 'butter', 'water', 'fresh herbs', 'herbs', 'cheddar cheese', 'tomato paste', 'curry paste', 'peanut butter']) assert.equal(NOT_FILLING.test(not), true, not);
});

// MINOR1: a fat or cheese with a trailing note ("for frying") is still not filling; gruyère-type cheeses count as cheese
test('MINOR1: "oil for frying" and gruyère-type cheeses are not filling; butter beans and the like still are', () => {
  const { NOT_FILLING } = require('../../lib/prep/cook-to-order');
  for (const not of ['oil for frying', 'vegetable oil, for frying', 'olive oil, divided', 'butter for the pan', 'butter, for cooking', 'oil (for frying)',
    'gruyère', 'gruyere cheese', 'emmental', 'comté', 'manchego', 'smoked gouda', 'grated parmesan', 'parmigiano reggiano', 'pecorino romano', 'swiss', 'monterey jack', 'brie']) assert.equal(NOT_FILLING.test(not), true, not);
  for (const food of ['butter beans', 'water chestnuts', 'herb sausage', 'oil-packed tuna', 'tuna in oil', 'cheese ravioli', 'swiss chard', 'jackfruit', 'gouda ravioli']) assert.equal(NOT_FILLING.test(food), false, food);
});

test('MINOR1 fix round: cheese before a "(" is not filling; tuna in olive oil is', () => {
  const { NOT_FILLING } = require('../../lib/prep/cook-to-order');
  for (const not of ['swiss cheese (shredded)', 'gruyère (grated)', 'parmesan (optional)']) assert.equal(NOT_FILLING.test(not), true, not);
  for (const food of ['tuna in olive oil', 'tuna packed in olive oil', 'sardines in extra virgin olive oil', 'cheese ravioli (frozen)']) assert.equal(NOT_FILLING.test(food), false, food);
});

test('PREP1 fix 2: a filling with no amounts counts 100 g a serving, not a whole dish', () => {
  const c = breakfast(omelet({ servings: null, lines: [{ name: 'kimchi', fdcId: 25, grams: 150 }, { name: 'eggs', fdcId: 3, grams: 100 }] }));
  assert.equal(c.rawGrams, 200);
});
