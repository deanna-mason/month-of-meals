const test = require('node:test');
const assert = require('node:assert/strict');
const { ingredientFor, forLines, forPlan, plateOrBowl } = require('../public/ingredient-art');
const manifest = require('../public/art/manifest.json');
const plan = require('./fixtures/plan-month.json').plan;

const name = n => ingredientFor(n, manifest)?.name ?? null;

test('ingredient art: USDA names and recipe line names find a drawing', () => {
  assert.equal(name('Chicken, broilers or fryers, breast, meat only, cooked, roasted'), 'chicken-breast');
  assert.equal(name('ground chicken'), 'chicken');
  assert.equal(name('Yogurt, Greek, plain, nonfat'), 'greek-yogurt');
  assert.equal(name('Cheese, cottage, lowfat, 2% milkfat'), 'cottage-cheese');
  assert.equal(name('Beef, ground, 85% lean meat / 15% fat, raw'), 'ground-beef');
  assert.equal(name('Peppers, sweet, red, raw'), 'bell-pepper');
  assert.equal(name('Tomatoes, red, ripe, raw'), 'tomatoes');
  assert.equal(name('green onions'), 'scallions');
  assert.equal(name('Beans, snap, green, raw'), 'green-beans');
  assert.equal(name('chicken broth'), 'broth');
  assert.equal(name('peanut butter'), 'peanut-butter');
  assert.equal(name('Nuts, almonds'), 'almonds');
  assert.equal(name('Eggs, Grade A, Large, egg whole'), 'whole-eggs');
  assert.equal(name('Olives, ripe, canned'), 'olives');
  assert.equal(name('1 jalapeño'), 'jalapeno');
});

test('ingredient art: longest word wins, aliases apply, no match is null', () => {
  assert.equal(name('apple cider vinegar'), 'vinegar');
  assert.equal(name('sweet potatoes'), 'sweet-potato');
  assert.equal(name('carrots'), 'baby-carrots');
  assert.equal(name('Kosher salt'), null);
  assert.equal(name('black pepper'), null);
  assert.equal(name('extra-virgin olive oil'), null); // no olive-oil drawing, and not the olives one
  assert.equal(name(''), null);
  assert.equal(name('freshly ground black pepper'), null);
  assert.equal(name('Spices, pepper, black'), null);
  assert.equal(name('white pepper'), null);
  assert.equal(name('red bell pepper'), 'bell-pepper');
  assert.equal(name('jalapeno pepper'), 'jalapeno');
  assert.equal(name('Seeds, pumpkin and squash seed kernels, roasted, without salt'), 'pumpkin-seeds');
  assert.equal(name('Snacks, tortilla chips, plain, white corn'), 'tortilla-chips');
  assert.equal(name('cream'), 'heavy-cream');
  assert.equal(name('Nuts, mixed nuts, dry roasted'), 'mixed-nuts');
  assert.equal(name('mixed nuts'), 'mixed-nuts');
  assert.equal(name('cloves'), null);
  assert.equal(name('ice cream'), null);
  assert.equal(name('cream of tartar'), null);
  assert.equal(name('cream cheese'), 'cream-cheese');
  assert.equal(name('salt pork'), 'pork-chops');
  assert.equal(name('garlic salt'), null);
  assert.equal(name('kalamata olive'), 'olives');
  assert.equal(name('olive'), null);
  assert.deepEqual(ingredientFor('garlic', manifest), { name: 'garlic', file: '/art/ingredients/garlic.webp' });
});

test('ingredient art: forLines drops seasonings, merges spices, caps at 8, biggest first', () => {
  const lines = [
    { name: 'Kosher salt', grams: 5 }, { name: 'water', grams: 500 }, { name: 'baking soda', grams: 3 }, { name: 'black pepper', grams: 1 }, { name: 'freshly ground black pepper', grams: 1 }, { name: 'red bell pepper', grams: 10 },
    { name: 'paprika', grams: 2 }, { name: 'cumin', grams: 2 }, { name: 'mystery gadget', grams: 90 },
    { name: 'ground chicken', grams: 340 }, { name: 'spinach leaves', grams: 312 }, { name: 'feta cheese', grams: 75 }, { name: 'egg', grams: 44 }
  ];
  const got = forLines(lines, manifest).map(x => x.name);
  assert.deepEqual(got, ['chicken', 'spinach', 'feta', 'whole-eggs', 'bell-pepper', 'spices']);
  assert.equal(got.filter(n => n === 'spices').length, 1);
  const many = ['garlic', 'onion', 'lemon', 'lime', 'basil', 'butter', 'honey', 'milk', 'rice', 'peas'].map((n, i) => ({ name: n, grams: 100 - i }));
  assert.equal(forLines(many, manifest).length, 8);
  assert.deepEqual(forLines(undefined, manifest), []);
});

test('ingredient art: forPlan counts slots using each ingredient, most used first, max 12', () => {
  const got = forPlan(plan.weeks, manifest);
  assert.ok(got.length > 0 && got.length <= 12);
  for (let i = 1; i < got.length; i++) assert.ok(got[i - 1].meals >= got[i].meals);
  assert.ok(got.every(x => x.file.startsWith('/art/ingredients/') && x.meals >= 1));
  assert.ok(!got.some(x => x.name === 'spices'));
  const week = [{ slots: [
    { fill: { type: 'recipe', lines: [{ name: 'garlic' }, { name: 'garlic cloves' }, { name: 'rice' }] } },
    { fill: { type: 'plate', items: [{ name: 'Garlic, raw' }, { name: 'Apples, raw' }] } },
    { fill: { type: 'out' } }
  ] }];
  assert.deepEqual(forPlan(week, manifest).map(x => [x.name, x.meals]), [['garlic', 2], ['apple', 1], ['rice', 1]]);
});

test('ingredient art: plate or bowl', () => {
  for (const d of ['soup', 'curry', 'noodles', 'grain-bowl', 'oatmeal', 'parfait', 'chili-bowl', 'ramen-bowl', 'yogurt-bowl', 'cereal-and-milk', 'cottage-cheese-berries', 'poke-bowl']) assert.equal(plateOrBowl(d), 'bowl-empty', d);
  for (const d of ['salad', 'tacos', 'pasta', 'eggs', 'plate', 'snack', 'sandwich', 'salmon']) assert.equal(plateOrBowl(d), 'plate-empty', d);
});

const { forFill, labelOf, diagramLayout } = require('../public/ingredient-art');

test('ingredient art: forFill reads a recipe\'s lines and a plate\'s items; typed foods and meals out have none', () => {
  const recipe = { type: 'recipe', lines: [{ name: 'Kosher salt', grams: 3 }, { name: 'garlic', grams: 6 }, { name: 'ground chicken', grams: 340 }, { name: 'mystery gadget', grams: 90 }] };
  assert.deepEqual(forFill(recipe, manifest).map(x => x.name), ['chicken', 'garlic']);
  const plate = { type: 'plate', items: [{ name: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', grams: 40 }, { name: 'Apples, raw, with skin', grams: 70 }] };
  assert.deepEqual(forFill(plate, manifest).map(x => x.name), ['apple', 'chicken-breast']);
  assert.deepEqual(forFill({ type: 'food', name: 'Greek yogurt cup' }, manifest), []);
  assert.deepEqual(forFill({ type: 'out', label: 'Dinner out' }, manifest), []);
  assert.deepEqual(forFill(null, manifest), []);
  // every fixture meal: at most 8, each with a drawing file
  for (const w of plan.weeks) for (const s of w.slots) {
    const got = forFill(s.fill, manifest);
    assert.ok(got.length <= 8, s.id);
    assert.ok(got.every(x => x.file.startsWith('/art/ingredients/') && x.label), s.id);
  }
});

test('ingredient art: labelOf says the food in plain words', () => {
  assert.equal(labelOf('green-beans'), 'green beans');
  assert.equal(labelOf('whole-eggs'), 'eggs');
  assert.equal(labelOf('salmon-fillet'), 'salmon');
  assert.equal(labelOf('dry-pasta'), 'pasta');
  assert.equal(labelOf('garlic'), 'garlic');
  // a plate's foods are said in the plural the panel uses ("Chicken and apples")
  assert.equal(labelOf('apple'), 'apples');
  assert.equal(labelOf('pear'), 'pears');
});

test('ingredient art: plate or bowl also listens to a title that says bowl, soup or stew', () => {
  assert.equal(plateOrBowl('salmon-rice-broccoli', 'Easy Teriyaki-Glazed Salmon, Cucumber, And Avocado Rice Bowls'), 'bowl-empty');
  assert.equal(plateOrBowl('plate', 'Beef Stew'), 'bowl-empty');
  assert.equal(plateOrBowl('plate', 'White Bean Soup'), 'bowl-empty');
  assert.equal(plateOrBowl('sheet-pan', 'Mediterranean Chicken'), 'plate-empty');
  assert.equal(plateOrBowl('tacos'), 'plate-empty');
});

test('ingredient art: diagramLayout labels go left and right in turn, their lines ending in the middle of the food', () => {
  assert.deepEqual(diagramLayout(0), { labels: [], spots: [], mid: 0.5, food: { w: 1, h: 1 } });
  const pads = { padTop: 0.3, padBottom: 0.1 }; // the food fills 30%..90% of the drawing's height
  const two = diagramLayout(2, pads).labels;
  assert.deepEqual(two.map(l => l.side), ['l', 'r'], 'two foods: one label per side');
  assert.deepEqual(diagramLayout(3, pads).labels.map(l => l.side), ['l', 'r', 'l']);
  assert.deepEqual(diagramLayout(7, pads).labels.map(l => l.side), ['l', 'r', 'l', 'r']);
  for (let n = 1; n <= 8; n++) {
    const { labels } = diagramLayout(n, pads);
    for (const l of labels) assert.ok(l.at >= 0.3 + 0.6 * 0.35 - 1e-9 && l.at <= 0.3 + 0.6 * 0.75 + 1e-9, `${n}: ${l.at}`);
    // two on one side never sit on the same line
    for (const side of ['l', 'r']) {
      const ats = labels.filter(l => l.side === side).map(l => l.at);
      if (ats.length === 2) assert.ok(Math.abs(ats[0] - ats[1]) * 150 >= 30, `${n} ${side} labels apart`);
    }
  }
  const four = diagramLayout(4, pads).labels;
  assert.deepEqual(four.map(l => Math.sign(l.shift)), [-1, -1, 1, 1]);
  assert.deepEqual(diagramLayout(2, pads).labels.map(l => l.shift), [0, 0]);
  // the food's middle, for centering it in the box, and its size as shares of the drawing (the page sizes the dish
  // by its food, not by the file)
  assert.equal(diagramLayout(2, pads).mid, 0.6);
  assert.deepEqual(diagramLayout(2, { ...pads, foodWidth: 0.9 }).food, { w: 0.9, h: 0.6 });
  assert.deepEqual(diagramLayout(2).food, { w: 1, h: 1 });
  assert.ok(diagramLayout(1).labels[0].at >= 0.35 && diagramLayout(1).labels[0].at <= 0.75);
});

test('ingredient art: diagramLayout puts every drawing above the plate, apart', () => {
  for (let n = 1; n <= 8; n++) {
    const { spots } = diagramLayout(n);
    assert.equal(spots.length, n);
    for (const s of spots) assert.ok(s.x >= 10 && s.x <= 90 && s.y >= 8 && s.y <= 62, `${n}: ${JSON.stringify(s)}`);
    // no two drawings on top of each other (in % of a box about 280 x 260)
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = (spots[i].x - spots[j].x) * 2.8, dy = (spots[i].y - spots[j].y) * 2.6;
      assert.ok(Math.hypot(dx, dy) >= 60, `${n}: ${i} and ${j} overlap`);
    }
  }
  assert.equal(diagramLayout(12).spots.length, 8);
});
