const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { dishFor, DISHES, EMPTY, src } = require('../public/dish-art');

const recipe = title => ({ type: 'recipe', title });
const plate = (...names) => ({ type: 'plate', items: names.map(name => ({ name })) });

test('dish art: a recipe gets the picture its title names; the first rule wins', () => {
  assert.equal(dishFor('dinner', recipe('Thai Red Chicken Curry')), 'curry');
  assert.equal(dishFor('dinner', recipe('Chicken Noodle Soup')), 'soup');
  assert.equal(dishFor('lunch', recipe('Grilled Chicken Caesar Salad')), 'chicken-caesar');
  assert.equal(dishFor('dinner', recipe('Shrimp Tacos With Mango Salsa')), 'tacos');
  assert.equal(dishFor('dinner', recipe("Cook The Book: 'Roast Salmon With Fennel, Parsley And Tomato'")), 'salmon');
  assert.equal(dishFor('breakfast', recipe('Spinach-Feta Frittatas')), 'eggs');
  assert.equal(dishFor('dinner', recipe('Beef and Broccoli Stir-Fry')), 'noodles');
  assert.equal(dishFor('dinner', recipe('Sheet-Pan Chicken Thighs')), 'roast-chicken-thighs');
  assert.equal(dishFor('lunch', recipe('Mediterranean Quinoa Bowl')), 'mediterranean-bowl');
  assert.equal(dishFor('breakfast', recipe('Roasted Chile Egg Bake')), 'eggs');
  assert.equal(dishFor('breakfast', recipe('Scrambled Eggs With Chili Oil')), 'scrambled-eggs');
  assert.equal(dishFor('breakfast', recipe('Masala Scrambled Eggs - Egg Bhurji')), 'scrambled-eggs');
  assert.equal(dishFor('dinner', recipe('Curried Chicken And Chickpeas')), 'curry');
  assert.equal(dishFor('dinner', recipe('Make-Ahead Chicken-Feta Meatballs With Chive Yogurt And Carrots')), 'sheet-pan');
  assert.equal(dishFor('dinner', recipe('Oyakodon (Japanese Chicken And Egg Rice Bowl)')), 'grain-bowl');
  assert.equal(dishFor('dinner', recipe('Oven-Roasted Striped Bass With Peppers')), 'salmon');
  assert.equal(dishFor('dinner', recipe('Turkey Chili')), 'chili-bowl');
  assert.equal(dishFor('dinner', recipe('Chili Con Carne')), 'chili-bowl');
  assert.equal(dishFor('dinner', recipe('Chili-Lime Salmon')), 'salmon');
  assert.equal(dishFor('dinner', recipe('Overnight Marinated Chicken')), 'sheet-pan');
  assert.equal(dishFor('breakfast', recipe('Overnight Oats With Berries')), 'overnight-oats');
  assert.equal(dishFor('dinner', recipe('Grandma\'s Special')), 'plate');
  assert.equal(dishFor('breakfast', recipe('Sunrise Special')), 'eggs');
  // "mac" is a word, not the start of "macadamia"
  assert.equal(dishFor('snack', recipe('Macadamia Bites')), 'snack');
});

test('dish art: plates of plain foods, snacks, and empty slots', () => {
  assert.equal(dishFor('lunch', plate('Chicken, breast, roasted', 'Rice, white, cooked')), 'plate');
  assert.equal(dishFor('breakfast', plate('Yogurt, Greek, plain', 'Blueberries, raw')), 'parfait');
  assert.equal(dishFor('breakfast', plate('Cereals, oats, regular, cooked', 'Bananas, raw')), 'oatmeal');
  assert.equal(dishFor('breakfast', plate('Chicken, breast, roasted', 'Spinach, raw')), 'plate');
  assert.equal(dishFor('breakfast', plate('Egg, whole, cooked, hard-boiled')), 'hard-boiled-eggs');
  assert.equal(dishFor('snack', plate('Cheese, cheddar', 'Apples, raw')), 'snack');
  assert.equal(dishFor('dinner', null), 'plate');
});

test('dish art: every picture a rule can name is in public/art/dishes', () => {
  for (const name of [...DISHES, ...EMPTY]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', 'art', 'dishes', `${name}.webp`)), name);
  assert.ok(DISHES.length > 17);
  assert.equal(new Set(DISHES).size, DISHES.length);
  assert.equal(src('curry'), '/art/dishes/curry.webp');
});

test('dish art: the everyday plates, built from USDA-style item names', () => {
  assert.equal(dishFor('breakfast', plate('Yogurt, Greek, plain, nonfat')), 'yogurt-bowl');
  assert.equal(dishFor('breakfast', plate('Cheese, cottage, lowfat, 2% milkfat', 'Strawberries, raw', 'Nuts, almonds')), 'cottage-cheese-berries');
  assert.equal(dishFor('breakfast', plate('Egg, whole, cooked, fried', 'Bread, whole-wheat, toasted')), 'eggs-and-toast');
  assert.equal(dishFor('breakfast', plate('Overnight oats with chia')), 'overnight-oats');
  assert.equal(dishFor('breakfast', plate('Cereals, ready-to-eat, bran flakes', 'Milk, lowfat, 1%')), 'cereal-and-milk');
  assert.equal(dishFor('snack', plate('Cheese, mozzarella, part skim, string', 'Apples, raw')), 'string-cheese-fruit');
  assert.equal(dishFor('lunch', plate('Bread, whole-wheat', 'Turkey breast, sliced')), 'sandwich');
  assert.equal(dishFor('snack', plate('Protein bar')), 'protein-bar');
  assert.equal(dishFor('snack', plate('Cheese, cheddar', 'Crackers, wheat', 'Grapes, raw', 'Nuts, almonds')), 'snack-board');
  assert.equal(dishFor('snack', plate('Hummus, commercial', 'Carrots, baby, raw', 'Cucumber, raw')), 'hummus-veggies');
  assert.equal(dishFor('snack', plate('Apples, raw', 'Peanut butter, smooth style')), 'apple-peanut-butter');
  assert.equal(dishFor('snack', plate('Egg, whole, cooked, hard-boiled')), 'hard-boiled-eggs');
  assert.equal(dishFor('lunch', plate('Chicken, broilers or fryers, breast, roasted', 'Broccoli, cooked', 'Rice, white, cooked')), 'chicken-and-veg-plate');
  assert.equal(dishFor('dinner', plate('Salmon, Atlantic, cooked', 'Rice, white, cooked', 'Broccoli, cooked')), 'salmon-rice-broccoli');
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Protein bar' }), 'protein-bar');
});

test('dish art: smoothies, and the other new styles by title', () => {
  assert.equal(dishFor('breakfast', recipe('Green Smoothie with Spinach and Banana')), 'green-smoothie');
  assert.equal(dishFor('breakfast', recipe('Mango Smoothie')), 'smoothie');
  assert.equal(dishFor('snack', recipe('Kale Pineapple Smoothie')), 'green-smoothie');
  assert.equal(dishFor('breakfast', plate('Smoothie, green')), 'green-smoothie');
  assert.equal(dishFor('breakfast', recipe('Fluffy Blueberry Pancakes')), 'pancakes');
  assert.equal(dishFor('breakfast', recipe('Easy French Toast')), 'french-toast');
  assert.equal(dishFor('breakfast', recipe('Breakfast Burritos')), 'breakfast-burrito');
  assert.equal(dishFor('dinner', recipe('Chicken Stir-Fry With Peppers')), 'chicken-stir-fry');
  assert.equal(dishFor('dinner', recipe('Chicken Quesadillas')), 'chicken-quesadilla');
  assert.equal(dishFor('dinner', recipe('Teriyaki Salmon')), 'teriyaki-salmon-bowl');
  assert.equal(dishFor('lunch', recipe('Turkey Sandwich')), 'sandwich');
  assert.equal(dishFor('dinner', recipe('Rice and Beans')), 'rice-and-beans');
});

test('dish art: approved drawings that had no rule are reachable', () => {
  assert.equal(dishFor('lunch', recipe('Salmon Salad With Dill')), 'salmon-salad');
  assert.equal(dishFor('lunch', recipe('Green Salad With Grilled Salmon')), 'salmon-salad');
  assert.equal(dishFor('lunch', recipe('Chicken Caesar Wraps')), 'wrap');
  assert.equal(dishFor('lunch', recipe('Caesar Salad')), 'chicken-caesar');
  assert.equal(dishFor('breakfast', recipe('Spinach Omelette')), 'omelet');
  assert.equal(dishFor('breakfast', recipe('Japanese Vegetable Omelet')), 'omelet');
  assert.equal(dishFor('lunch', recipe('Chicken Tortillas With Salsa')), 'tacos');
  assert.equal(dishFor('dinner', recipe('Chicken Tinga')), 'tacos');
  assert.equal(dishFor('breakfast', recipe('Thai Omelet (Khai Jiao)')), 'omelet');
  assert.equal(dishFor('dinner', recipe('Chicken Skewers With Yogurt Sauce')), 'chicken-skewers');
  assert.equal(dishFor('dinner', recipe('Beef Kebabs')), 'chicken-skewers');
  assert.equal(dishFor('dinner', recipe('Shrimp Skewers')), 'salmon');
  assert.equal(dishFor('dinner', recipe('Chicken Yakitori')), 'chicken-skewers');
  assert.equal(dishFor('dinner', recipe('Chili-Lime Salmon')), 'salmon');
  assert.equal(dishFor('dinner', recipe('Chicken Noodle Soup')), 'soup');
  assert.equal(dishFor('dinner', recipe('Overnight Marinated Chicken')), 'sheet-pan');
  assert.equal(dishFor('dinner', recipe('Grilled Chipotle Chicken And Sweet Potato Toss')), 'chicken-sweet-potato');
  assert.equal(dishFor('dinner', recipe('Grilled Chicken Breasts With Lemon')), 'grilled-chicken-plate');
  assert.equal(dishFor('dinner', recipe('Roasted Chicken Thighs With Garlic')), 'roast-chicken-thighs');
  assert.equal(dishFor('dinner', recipe('Crispy Chicken Thighs')), 'roast-chicken-thighs');
  assert.equal(dishFor('snack', recipe('Mango Lassi')), 'smoothie');
  assert.equal(dishFor('dinner', recipe('Baked Salmon With Sweet Potatoes')), 'salmon');
  assert.equal(dishFor('dinner', recipe('Baked Salmon With Potatoes And Asparagus')), 'salmon-potatoes-asparagus');
  assert.equal(dishFor('dinner', plate('Salmon, cooked', 'Sweet potato, baked')), 'plate');
  assert.equal(dishFor('breakfast', recipe('Soft Scrambled Eggs')), 'scrambled-eggs');
});

test('dish art: snacks reach the everyday drawings, by plate or by title', () => {
  assert.equal(dishFor('snack', plate('Yogurt, Greek, plain', 'Blueberries, raw')), 'parfait');
  assert.equal(dishFor('snack', plate('Yogurt, Greek, plain, nonfat')), 'yogurt-bowl');
  assert.equal(dishFor('snack', plate('Hummus, commercial', 'Carrots, baby, raw')), 'hummus-veggies');
  assert.equal(dishFor('snack', plate('Apples, raw, with skin', 'Peanut butter, smooth style, with salt')), 'apple-peanut-butter');
  assert.equal(dishFor('snack', recipe('Hard-Boiled Eggs')), 'hard-boiled-eggs');
  assert.equal(dishFor('snack', recipe('Apple Slices With Peanut Butter')), 'apple-peanut-butter');
  assert.equal(dishFor('snack', recipe('Hummus With Veggie Sticks')), 'hummus-veggies');
  assert.equal(dishFor('snack', plate('Cheese, cheddar', 'Apples, raw')), 'snack');
});

test('dish art: typed brand foods', () => {
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Oikos Triple Zero + Grape-Nuts' }), 'yogurt-bowl');
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Siggi\'s skyr' }), 'yogurt-bowl');
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Cheerios' }), 'cereal-and-milk');
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Grape-Nuts' }), 'cereal-and-milk');
});

test('dish art: every dish drawing in the app can be chosen by some rule', () => {
  const dir = path.join(__dirname, '..', 'public', 'art', 'dishes');
  const on = fs.readdirSync(dir).map(f => f.replace('.webp', '')).filter(n => !EMPTY.includes(n));
  for (const n of on) assert.ok(DISHES.includes(n), `${n} has no rule`);
});

test('dish art: round 2, the wrong food is not put in front of the user', () => {
  for (const t of ['Grilled Vegetable Skewers', 'Tofu Satay', 'Halloumi Skewers', 'Paneer Tikka Skewers Veggie']) assert.notEqual(dishFor('dinner', recipe(t)), 'chicken-skewers', t);
  assert.equal(dishFor('dinner', recipe('Chicken Satay')), 'chicken-skewers');
  assert.equal(dishFor('lunch', recipe('Hummus Wrap With Veggies')), 'wrap');
  assert.equal(dishFor('dinner', recipe('Apple Walnut Chicken Salad With Peanut Butter Dressing')), 'salad');
  assert.ok(['salad', 'sandwich'].includes(dishFor('lunch', recipe('Egg Salad With Toast'))));
  assert.equal(dishFor('snack', recipe('Hummus With Veggie Sticks')), 'hummus-veggies');
  assert.equal(dishFor('lunch', recipe('Hummus With Carrots And Cucumber')), 'hummus-veggies');
  assert.equal(dishFor('breakfast', { type: 'food', name: 'Cheerios With Oat Milk' }), 'cereal-and-milk');
  assert.equal(dishFor('breakfast', recipe('Cheerios With Oat Milk')), 'cereal-and-milk');
  assert.equal(dishFor('breakfast', plate('Cereals, oats, regular, cooked')), 'oatmeal');
  assert.notEqual(dishFor('dinner', recipe('Grilled Chicken Sausage With Peppers')), 'grilled-chicken-plate');
});
