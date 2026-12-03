const test = require('node:test');
const assert = require('node:assert/strict');
const { renderPrint, printSummary, parseSections, shortFood, shortDish, plainFood, recipeCodes } = require('../lib/pages/print');
const { printPictures } = require('../lib/pages/print-pictures');
const { aisleOf } = require('../lib/pages/aisles');
const { calText } = require('../lib/pages/cal-text');
const { createApp } = require('../lib/app');
const { batchCards, enoughFor, daysText, minutesOf } = require('../lib/pages/cards');
const month = JSON.parse(JSON.stringify(require('./fixtures/plan-month.json')));
const { startState } = require('./helpers/graph-fixtures');

const recipe = (id, title, extra) => ({
  type: 'recipe', recipeId: id, title, portion: 1.5, servings: 4, macros: { kcal: 520, protein: 41, fiber: 6, sodium: 700 },
  lines: [{ name: 'chicken thighs', fdcId: 1, grams: 800 }, { name: 'water', fdcId: null, grams: 200 }], ingredients: ['800 g chicken thighs'],
  effort: 'About 40 minutes, 15 hands-on', makeAhead: 'Keeps 4 days', warnings: [], ...extra
});

function view() {
  const { plan, targets, profile } = startState();
  const slot = (kind, part) => plan.weeks[0].slots.find(s => s.kind === kind && s.part === part);
  plan.weeks[0].themes = ['thai', 'greek', 'mexican', 'italian'];
  slot('dinner', 0).fill = recipe('r-curry', 'Thai <Red> Curry', { warnings: ['Go light on the salt'] });
  slot('lunch', 0).fill = { type: 'plate', items: [{ fdcId: 2, name: 'Rice, white, long-grain, regular, cooked', grams: 150 }, { fdcId: 3, name: 'Seeds, pumpkin and squash seed kernels, roasted', grams: 20 }], macros: { kcal: 300, protein: 10 } };
  // the same recipe again later: one code, one card
  slot('dinner', 1).fill = recipe('r-curry', 'Thai <Red> Curry');
  plan.weeks[0].warnings = ['Mon is 12 g short on protein', 'zz spinach isn\'t used this week', 'Sunflower seeds isn\'t used this week', 'Wed+Thu snack is empty'];
  const prep = {
    0: { week: 0, sessions: [{ day: 0, label: 'Sunday before week 1', minutes: 45, groups: [{ method: 'oven', items: [{ kind: 'recipe', item: 'Thai <Red> Curry', recipeId: 'r-curry', rawGrams: 600, freeze: true, thaw: 'Tuesday night' }] }] }], cookFresh: [{ kind: 'recipe', recipeId: 'r-curry', item: 'Thai <Red> Curry', dish: 'Wed+Thu dinner', reason: 'x' }] }
  };
  const shoppingList = {
    monthly: [{ fdcId: 10, name: 'Rice, white, long-grain, raw', grams: 300, lb: 0.7, count: null, note: null }, { fdcId: 11, name: 'Rice, white, medium-grain, raw', grams: 100, lb: 0.2, count: null, note: null }],
    weeks: [{ week: 0, fresh: [{ fdcId: 1, name: 'Chicken, thigh, raw', grams: 600, lb: 1.3, count: '3 thighs', note: 'Keeps 2 days: buy it for the day it\'s cooked, or freeze it on arrival.' }] }, { week: 1, fresh: [] }, { week: 2, fresh: [] }, { week: 3, fresh: [] }],
    staples: [], check: [{ name: 'salmon fillets', grams: null, uses: ['Thai <Red> Curry (Mon+Tue dinner)'] }]
  };
  return { profile, targets, plan, prep, shoppingList };
}

const recipes = { 'r-curry': { _id: 'r-curry', servings: 4, ingredients: ['800 g chicken thighs', '1 can coconut milk'], directions: ['Brown the chicken.', '', 'Simmer 20 minutes.'], profile: { taste: 'Rich and spicy.', serveWith: 'jasmine rice' }, source: { site: 'example.com', url: 'https://example.com/curry' } } };
const foods = { 1: { name: 'Chicken, thigh, raw', portions: [{ amount: 1, unit: 'thigh', label: 'thigh', grams: 200 }] }, 2: { per100: { kcal: 130 } }, 3: { per100: { kcal: 574 } } };

const weekOf = (html, n) => html.slice(html.indexOf(`id="week${n}"`), html.indexOf(`id="week${n + 1}"`) > 0 ? html.indexOf(`id="week${n + 1}"`) : html.indexOf('id="shopping"'));

test('a null theme prints no leading separator', () => {
  const v = view();
  v.plan.weeks[0].themes = [null, 'italian'];
  const wt = renderPrint(v, { recipes, foods }).match(/<span class="wt">(.*?)<\/span>/)[1];
  assert.equal(wt, 'Italian');
});

test('print: a fridge page per week: a 7-day grid, a short dish and a detail line per cell, no calories', () => {
  const html = renderPrint(view(), { recipes, foods });
  for (const w of [1, 2, 3, 4]) assert.match(html, new RegExp(`<article class="page fridge" id="week${w}" data-week="${w}">`));
  const week1 = weekOf(html, 1);
  assert.match(week1, /<th>Mon<\/th><th>Tue<\/th><th>Wed<\/th><th>Thu<\/th><th>Fri<\/th><th>Sat<\/th><th>Sun<\/th>/);
  assert.match(week1, /<th scope="row">Breakfast<\/th>/);
  // one code for the curry everywhere it's eaten; the cell is its short name + code and portion
  assert.equal(recipeCodes(view().plan).get('r-curry'), 'R1');
  assert.match(week1, /<td><b class="dish">Thai &lt;Red&gt; Curry<\/b><span class="dd">R1 · 1.5 servings<\/span><\/td>/);
  assert.doesNotMatch(html, /Thai <Red> Curry/);
  // a plate: its first two foods, then "+ the others" (here there are none)
  assert.match(week1, /<b class="dish">White rice and pumpkin seeds<\/b><\/td>/);
  for (let w = 1; w <= 4; w++) assert.doesNotMatch(weekOf(html, w), /kcal|\bcal\b|\d g\b/);
  // a week not approved yet says so; an approved one doesn't
  const approved = renderPrint({ ...view(), approved: [0] }, { recipes, foods });
  assert.doesNotMatch(weekOf(approved, 1), /draft/);
  assert.match(weekOf(approved, 2), /draft: not approved yet/);
  // an empty slot says so
  assert.match(html, /nothing planned/);
});

test('print: a meal eaten all week is written in each of the 7 days; a meal out says Out; typed foods are cells too', () => {
  const s = startState({ intake: { repeat: { breakfast: 'week', lunch: 'pairs', snack: 'pairs', dinner: 'daily' } } });
  const slots = s.plan.weeks[0].slots;
  slots.find(x => x.kind === 'breakfast').fill = recipe('r-oats', 'Cook The Book: "Overnight Oats" (Make-Ahead) With Berries and Honey');
  const fri = slots.find(x => x.kind === 'dinner' && x.days[0] === 'Fri');
  Object.assign(fri, { fixed: true, fill: { type: 'out', label: 'Dinner out', estimate: true, macros: { kcal: 800, protein: 30 } } });
  slots.find(x => x.kind === 'lunch' && x.part === 0).fill = { type: 'food', foodId: 'f1', name: 'Protein shake', serving: '1 bottle', servings: 1.5, typed: true, macros: { kcal: 240, protein: 45 } };
  const html = renderPrint({ ...view(), plan: s.plan }, { recipes: {}, foods: {} });
  const week1 = weekOf(html, 1);
  const count = re => (week1.match(re) || []).length;
  assert.equal(count(/<td><b class="dish">Overnight Oats<\/b><span class="dd">R1 · 1.5 servings<\/span><\/td>/g), 7);
  assert.match(week1, /<td class="out"><b class="dish">Out<\/b><\/td>/);
  assert.equal(count(/<td><b class="dish">Protein shake<\/b><span class="dd">1.5 × 1 bottle<\/span><\/td>/g), 2);
  assert.match(week1, /style="--rows:4"/);
  const book = html.slice(html.indexOf('id="recipes"'));
  assert.equal((book.match(/<section class="recipe"/g) || []).length, 1);
  assert.doesNotMatch(book, /Protein shake|Dinner out/);
});

test('shortDish: a few words from a recipe title, without prefixes, quotes, brackets and "With …" tails', () => {
  assert.equal(shortDish({ type: 'recipe', title: 'Cook The Book: "Overnight Oats" (Make-Ahead) With Berries and Honey' }), 'Overnight Oats');
  assert.equal(shortDish({ type: 'recipe', title: 'Sheet-Pan Lemon Garlic Salmon and Sweet Potatoes for Busy Weeknights' }), 'Sheet-Pan Lemon Garlic Salmon');
  assert.equal(shortDish({ type: 'recipe', title: 'Chicken Tikka Masala' }), 'Chicken Tikka Masala');
  assert.equal(shortDish({ type: 'plate', items: [{ name: 'Fish, salmon, Atlantic, raw' }, { name: 'Sweet potato, cooked' }] }), 'Salmon and sweet potato');
  assert.equal(shortDish({ type: 'out', label: 'Lunch out' }), 'Lunch out');
  // an empty trimmed title falls back to the recipe code
  assert.equal(shortDish({ type: 'recipe', title: '"" ()' }, 'R4'), 'R4');
  assert.equal(shortDish({ type: 'plate', items: [{ name: 'Yogurt, Greek, plain, nonfat' }] }), 'Greek yogurt');
});

test('plainFood: a short, plain food name from a USDA name, no repeated words', () => {
  const cases = {
    'Nuts, almonds': 'almonds', 'Seeds, sesame seeds, whole, dried': 'sesame seeds', 'Carrots, baby, raw': 'carrots',
    'Egg, whole, cooked, hard-boiled': 'egg', 'Tomatoes, red, ripe, raw': 'tomatoes', 'Blueberries, wild, frozen': 'blueberries',
    'Snacks, popcorn, air-popped': 'popcorn', 'Fish, salmon, Atlantic, raw': 'salmon', 'Rice, white, long-grain, cooked': 'white rice',
    'Seeds, pumpkin and squash seed kernels, roasted': 'pumpkin seeds', 'Spinach, raw': 'spinach', 'Cheese, cheddar': 'cheddar cheese',
    'Spices, pepper, black': 'pepper', 'Sweet potato, cooked, baked in skin': 'sweet potato'
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(plainFood(name), want, name);
});

test('print: plate cells and prep footer items use plain food names; a prep row without grams has no amount', () => {
  const v = view();
  const lunch = v.plan.weeks[0].slots.find(s => s.kind === 'lunch' && s.part === 1);
  lunch.fill = { type: 'plate', items: [{ fdcId: 7, name: 'Egg, whole, cooked, hard-boiled', grams: 100 }, { fdcId: 8, name: 'Spinach, raw', grams: 60 }, { fdcId: 9, name: 'Nuts, almonds', grams: 20 }] };
  v.prep[0].sessions[0].groups.push({ method: 'stovetop', items: [{ kind: 'food', item: 'Egg, whole, cooked, hard-boiled', rawGrams: 250 }, { kind: 'food', item: 'Carrots, baby, raw' }] });
  const eggs = { 7: { name: 'Egg, whole, cooked, hard-boiled', portions: [{ amount: 1, unit: 'large', label: 'large', grams: 50 }] } };
  const week1 = weekOf(renderPrint(v, { recipes, foods: { ...foods, ...eggs } }), 1);
  assert.match(week1, /<b class="dish">Egg and spinach<\/b><span class="dd">\+ almonds<\/span>/);
  assert.match(week1, /cook eggs \(5 large\), carrots<\/p>/);
  assert.doesNotMatch(week1, /undefined|NaN/);
});

test('print: the prep footer, one line per prep session, or a note while it isn\'t ready', () => {
  const html = renderPrint(view(), { recipes, foods });
  assert.match(weekOf(html, 1), /<p class="prepline"><b>Sun:<\/b> roast R1 \(freeze\)<\/p>/);
  assert.match(weekOf(html, 1), /<b>Cook fresh:<\/b> R1/);
  assert.match(weekOf(html, 2), /Prep comes after the week is approved/);
  const failed = renderPrint({ ...view(), prep: { 0: { week: 0, sessions: [], cookFresh: [], error: 'model down' } } }, { recipes, foods });
  assert.match(weekOf(failed, 1), /model down/);
});

test('print: the shopping list has checkboxes, store units and a count per section; grams only to check', () => {
  const html = renderPrint(view(), { recipes, foods });
  const shop = html.slice(html.indexOf('id="shopping"'), html.indexOf('id="recipes"'));
  assert.match(shop, /<input type="checkbox">/);
  assert.equal((shop.match(/type="checkbox"/g) || []).length, 4);
  // a count unit when the row has one, else oz under a pound (300 g -> 11 oz)
  assert.match(shop, /3 thighs/);
  assert.match(shop, /11 oz/);
  assert.match(shop, /buy it for the day it&#39;s cooked/);
  const order = ['Week 1 fresh', 'Buy once, lasts the plan', 'Pantry: check first', 'Check the recipe'].map(h => shop.indexOf(h));
  assert.ok(order.every((n, i) => n > 0 && (i === 0 || n > order[i - 1])), order.join());
  assert.match(shop, /Buy once, lasts the plan<\/h3><span class="count">2 items<\/span>/);
  assert.match(shop, /Week 1 fresh<\/h3><span class="count">1 item<\/span>/);
  // two kinds of white rice, so neither is just "Rice, white"
  assert.match(shop, /Rice, white, long-grain, raw/);
  assert.match(shop, /Rice, white, medium-grain, raw/);
  assert.match(shop, /salmon fillets/);
  assert.doesNotMatch(shop, /\d g\b/);
  assert.doesNotMatch(renderPrint({ ...view(), shoppingList: null }, { recipes, foods }), /class="page shopping"|>Shopping</);
});

test('print: the shopping list\'s "already have" and typed foods, in servings', () => {
  const v = view();
  v.shoppingList.have = [{ name: 'brown rice', uses: ['Mon+Tue lunch'] }];
  v.shoppingList.typed = [{ name: 'Protein shake', servings: 21, serving: '1 bottle', weeks: [7, 7, 7, 0] }];
  const shop = renderPrint(v, { recipes, foods }).split('id="shopping"')[1].split('id="recipes"')[0];
  assert.match(shop, /Already have: check it&#39;s there<\/h3><span class="count">1 item<\/span>/);
  assert.match(shop, /brown rice/);
  assert.match(shop, /Protein shake: 21 servings \(1 bottle\)/);
});

test('print: one recipe card for each batch, in kitchen measures, with the meals it covers', () => {
  const html = renderPrint(view(), { recipes, foods });
  const book = html.slice(html.indexOf('id="recipes"'));
  // the same recipe cooked twice (Mon+Tue dinner, Wed+Thu dinner) is two batches, each with its own card and the one
  // code
  assert.equal((book.match(/<section class="recipe/g) || []).length, 2);
  assert.match(book, /<h3 class="rtitle"><span class="rc">R1<\/span> Thai &lt;Red&gt; Curry<\/h3>/);
  assert.match(book, /<b>Enough for Mon and Tue dinner \(2 meals\)<\/b> · about 40 minutes · week 1/);
  assert.match(book, /40 minutes/);
  // 1.5 servings x 2 days = 3 of a recipe for 4: x0.75; 800 g chicken -> 600 g = 3 thighs
  assert.match(book, /<b>3 thighs<\/b> chicken<\/li>/); // the unit is said once
  assert.doesNotMatch(book, /water/);
  assert.match(book, /<li>Brown the chicken.<\/li><li>Simmer 20 minutes.<\/li>/);
  assert.match(book, /<b>Keeps:<\/b> Keeps 4 days/);
  assert.match(book, /<b>Salt:<\/b> Go light on the salt/);
  // the paper card has no taste line or "Serve with" (they stay in the card data for the app); it names its source site
  assert.doesNotMatch(book, /Rich and spicy|Serve with|jasmine rice|example\.com\/curry/);
  assert.match(book, /<p class="rsrc">From example\.com<\/p>/);
  assert.doesNotMatch(book, /steps stop early/);
  assert.equal(batchCards(view().plan, recipeCodes(view().plan), recipes, foods)[0].source.url, 'https://example.com/curry');
  assert.doesNotMatch(book, /pumpkin/i);
});

test('per-batch amounts: a 1.25 portion over 2 days of a 4-serving recipe is ×0.625', () => {
  const slot = JSON.parse(JSON.stringify(month.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-1')));
  slot.fill = { ...slot.fill, portion: 1.25, servings: 4, lines: [{ name: 'flour', fdcId: 9, grams: 400 }], ingredients: ['400 g flour'], effort: 'About 25 minutes, mostly hands-on' };
  const [card] = batchCards({ weeks: [{ index: 0, slots: [slot] }] }, new Map([[slot.fill.recipeId, 'R1']]), {}, { 9: { portions: [] } });
  assert.equal(card.ingredients[0].amount, '250 g');
  assert.equal(card.minutes, 25);
  assert.equal(card.meals, 2);
  assert.equal(card.week, 1);
  assert.equal(card.code, 'R1');
  assert.equal(card.long, false);
});

test('enoughFor says the days and the meal count', () => {
  assert.equal(enoughFor({ days: ['Mon', 'Tue'], kind: 'dinner' }), 'Enough for Mon and Tue dinner (2 meals)');
  assert.equal(enoughFor({ days: ['Sun'], kind: 'lunch' }), 'Enough for Sun lunch (1 meal)');
  assert.equal(enoughFor({ days: ['Mon', 'Tue', 'Wed', 'Thu'], kind: 'breakfast' }), 'Enough for Mon–Thu breakfast (4 meals)');
  assert.equal(daysText(['Mon', 'Wed', 'Fri']), 'Mon, Wed and Fri');
  assert.equal(minutesOf('Quick'), null);
});

test('shortFood: the food and what tells it apart, without USDA\'s extra detail', () => {
  assert.equal(shortFood('Chicken, broilers or fryers, breast, meat only, cooked, roasted'), 'Chicken, breast');
  assert.equal(shortFood('Seeds, pumpkin and squash seed kernels, roasted'), 'Seeds, pumpkin');
  assert.equal(shortFood('Apples, raw, with skin (Includes foods for USDA\'s Food Distribution Program)'), 'Apples');
  assert.equal(shortFood('Yogurt, Greek, plain, whole milk'), 'Yogurt, Greek, plain');
});

test('GET /plans/:id/print: the page from the plan, with recipes and foods looked up; 404 for an unknown plan', async () => {
  const asked = {};
  const planner = { planView: async id => (id === '11111111-1111-1111-1111-111111111111' ? view() : null) };
  const server = createApp({
    searchFoods: async () => [], planner,
    getRecipes: async ids => { asked.recipes = ids; return recipes; },
    getFoods: async ids => { asked.foods = ids; return foods; }
  }).listen(0);
  const base = `http://localhost:${server.address().port}`;
  try {
    const res = await fetch(`${base}/plans/11111111-1111-1111-1111-111111111111/print`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(await res.text(), /<h2>Week 1<\/h2>/);
    assert.deepEqual(asked, { recipes: ['r-curry'], foods: [2, 3, 1, 10, 11] });
    assert.equal((await fetch(`${base}/plans/22222222-2222-2222-2222-222222222222/print`)).status, 404);
    assert.equal((await fetch(`${base}/plans/not-an-id/print`)).status, 404);
    const css = await fetch(`${base}/print.css`);
    assert.equal(css.status, 200);
    assert.match(await css.text(), /@media print/);
  } finally {
    server.close();
  }
});

test('GET /plans/:id/print: a database outage is a 503 with a plain message', async () => {
  const planner = { planView: async () => view() };
  const server = createApp({ searchFoods: async () => [], planner, getRecipes: async () => { throw new Error('querySrv ENOTFOUND cluster'); } }).listen(0);
  try {
    const res = await fetch(`http://localhost:${server.address().port}/plans/11111111-1111-1111-1111-111111111111/print`);
    assert.equal(res.status, 503);
    assert.match(await res.text(), /recipe database/);
  } finally {
    server.close();
  }
});

test('print: an approved week kept through a rebuild says it was approved with the earlier settings', () => {
  const v = view();
  v.plan.weeks[0].note = 'approved with your earlier settings';
  const html = renderPrint({ ...v, approved: [0] }, { recipes, foods });
  assert.match(html.slice(html.indexOf('id="week1"'), html.indexOf('id="week2"')), /<h2>Week 1 <em>approved with your earlier settings<\/em><\/h2>/);
  assert.doesNotMatch(html.slice(html.indexOf('id="week2"')), /earlier settings/);
});

test('print: a kept week\'s targets stay in the app; the fridge page has no numbers to show them', () => {
  const v = view();
  v.plan.weeks[0].targets = { kcal: 1500, protein: 90 };
  const html = renderPrint({ ...v, approved: [0] }, { recipes, foods });
  assert.doesNotMatch(weekOf(html, 1), /1,500/);
});

test('a card lists every ingredient in the recipe\'s order: weighed lines scaled, the rest as written', () => {
  const slot = JSON.parse(JSON.stringify(month.plan.weeks[0].slots.find(s => s.id === 'w1-lunch-1')));
  const [card] = batchCards({ weeks: [{ index: 0, slots: [slot] }] }, new Map([[slot.fill.recipeId, 'R1']]), {}, {});
  assert.deepEqual(card.ingredients.map(i => i.asWritten ? i.name : `${i.amount} | ${i.name}`).slice(0, 4),
    ['23 g | extra-virgin olive oil', '260 g | spinach leaves', 'Kosher salt', '283 g | ground chicken']);
  const written = card.ingredients.filter(i => i.asWritten);
  assert.deepEqual(written.map(i => i.name), ['Kosher salt', '1 cup Greek yogurt', 'Pita pockets, for serving']);
  assert.ok(written.every(i => i.amount === null));
  assert.equal(card.ingredients.length, slot.fill.ingredients.length);
  // 1.25 x 2 days of a 3-serving recipe is x0.833: 27 g of olive oil becomes 23 g
  assert.equal(card.dish, 'sheet-pan');
});

// real fills (test/fixtures/card-fills.json): the printed name is the recipe's own text, the amount goes on the
// right item
const cardOf = (key, change = {}) => {
  const { slot, fill: real } = require('./fixtures/card-fills.json')[key];
  const fill = { ...real, ...change };
  const [card] = batchCards({ weeks: [{ index: 0, slots: [{ ...slot, fill }] }] }, new Map([[fill.recipeId, 'R1']]), {}, {});
  return card;
};
const itemOf = (card, re) => card.ingredients.find(i => re.test(i.name));

test('a card prints the recipe\'s own ingredient text with only the leading amount replaced', () => {
  const garlic = itemOf(cardOf('Mexican Street Chicken'), /garlic/);
  assert.equal(garlic.name, 'garlic, finely minced');
  assert.equal(garlic.asWritten, false);
  assert.ok(garlic.amount);
  // never a USDA-matched line name
  assert.equal(cardOf('Mexican Street Chicken').ingredients.filter(i => i.name === 'cloves').length, 0);
});

test('a line name with no letters matches nothing: the oil line is not "+"', () => {
  const card = cardOf('Savory Lentil Cakes');
  assert.ok(card.ingredients.every(i => i.name !== '+'));
  assert.ok(itemOf(card, /Oil, plus 2 teaspoons/));
  assert.equal(card.ingredients.length, 14);
});

test('a quantity item beats a header or a bare name for the same line', () => {
  const lemon = cardOf('Lemon-Oregano Chicken');
  const header = lemon.ingredients.find(i => i.name === 'Chicken:');
  assert.deepEqual([header.amount, header.asWritten], [null, true]);
  const breasts = itemOf(lemon, /boneless, skinless chicken breast halves/);
  assert.equal(breasts.asWritten, false);
  assert.equal(breasts.amount, `${Math.round(1020 * 1.5 * 2 / 6)} g`);
  const rice = cardOf('Breakfast Rice Bowls');
  const salts = rice.ingredients.filter(i => /salt/i.test(i.name));
  assert.deepEqual(salts.map(i => [i.name, i.asWritten]), [['Kosher salt', true], ['kosher salt, plus more', false], ['Kosher salt', true]]);
  assert.equal(salts[1].amount, `${Math.round(6 * 2 * 2 / 4)} g`);
});

test('same-name lines: the one with grams goes to the item that has an amount', () => {
  const grams = (key, re) => {
    const card = cardOf(key);
    const { slot, fill } = require('./fixtures/card-fills.json')[key];
    const scale = fill.portion * slot.days.length / fill.servings;
    return [itemOf(card, re), scale];
  };
  const [thighs, s1] = grams('Herb Chicken And Rice', /bone-in chicken thighs/);
  assert.equal(thighs.amount, `${Math.round(680 * s1)} g`);
  assert.equal(itemOf(cardOf('Herb Chicken And Rice'), /shredded poached chicken/).asWritten, true);
  const [oil, s2] = grams('Salmon Tikka', /^groundnut oil$/);
  assert.equal(oil.amount, `${Math.round(27 * s2)} g`);
  const [fillets, s3] = grams('Indian Salmon Salad', /wild salmon fillets/);
  assert.equal(fillets.amount, `${Math.round(792 * s3)} g`);
});

test('same-name lines go to their items in recipe order: the k-th "lime" item gets the k-th "lime" line', () => {
  // lines: lime (no grams) for the zest-and-juice item, lime 67 g for the wedges; scale 1 x 1 day / 2 servings
  const pork = cardOf('Curry Pork Skewers');
  const zest = itemOf(pork, /zest plus 1 teaspoon juice/);
  assert.deepEqual([zest.amount, zest.asWritten, zest.name], [null, true, '2 teaspoons zest plus 1 teaspoon juice from 1 lime']);
  const wedges = itemOf(pork, /cut into wedges/);
  assert.deepEqual([wedges.amount, wedges.name], [`${Math.round(67 / 2)} g`, 'lime, cut into wedges']);
  // garlic 1 g is the dash in the dressing, garlic 3 g the teaspoon in the taco meat (scale 1 here)
  const taco = cardOf('Simple Taco Salad', { portion: 8 });
  assert.equal(itemOf(taco, /dash of garlic/).asWritten, true);
  const tsp = itemOf(taco, /^garlic powder$/);
  assert.equal(tsp.amount, '3 g');
});

test('size words stay with the food, containers and second amounts go with the amount', () => {
  const one = text => {
    const [card] = batchCards({ weeks: [{ index: 0, slots: [{ id: 'w1-dinner-1', kind: 'dinner', days: ['Mon'], fill: { type: 'recipe', recipeId: 'x', title: 'T', portion: 1, servings: 1, ingredients: [text], lines: [{ name: 'food', fdcId: 1, grams: 100 }] } }] }] }, new Map([['x', 'R1']]), {}, {});
    return card.ingredients[0];
  };
  const cases = {
    '3 medium cloves garlic food, minced': 'garlic food, minced',
    '1 teaspoon whole food seeds': 'whole food seeds',
    '1/2 cup 2% reduced-fat food': '2% reduced-fat food',
    '14 ounce can crushed food': 'crushed food',
    '1/2 cup Bottle - gourd , grated food': 'Bottle - gourd , grated food',
    '1/4 cup and 1 tablespoon food': 'food',
    '4 6-ounce boneless, skinless food': 'boneless, skinless food',
    '1 16-ounce can small white food (drained)': 'small white food (drained)',
    '1 8- to 9-ounce package fresh food (such as udon)': 'fresh food (such as udon)',
    '1 14 1/2-ounce cans diced food': 'diced food',
    '4 large leaves (about 3 oz. total) food': 'food',
    '4 1/2-pound fillets of food, boneless': 'food, boneless',
    '1 (12-oz.) package 50%-less-fat food': '50%-less-fat food',
    // an unscaled weight or volume in brackets would be wrong next to the scaled amount
    '1 onion food, slivered (about 6 ounces; 170g)': 'onion food, slivered',
    '1/2 small head green food (about 1 pound), cut into pieces': 'green food, cut into pieces',
    '2 large cloves food, minced (about 1 tablespoon)': 'food, minced'
  };
  for (const [text, want] of Object.entries(cases)) {
    const item = one(text);
    assert.deepEqual([item.name, item.amount], [want, '100 g'], text);
  }
});

test('the leftover after the amount is cleaned, or the item prints as written', () => {
  const name = (text, cardKey) => {
    const [card] = batchCards({ weeks: [{ index: 0, slots: [{ id: 'w1-dinner-1', kind: 'dinner', days: ['Mon'], fill: { type: 'recipe', recipeId: 'x', title: 'T', portion: 1, servings: 1, ingredients: [text], lines: [{ name: text.split(/\s+/).at(-1), fdcId: 1, grams: 100 }] } }] }] }, new Map([['x', 'R1']]), {}, {});
    return card.ingredients[0];
  };
  assert.equal(name('12 ounces (340g) boneless, skinless chicken thighs', 0).name, 'boneless, skinless chicken thighs');
  assert.equal(name('4 1/2-pound salmon fillets', 0).name, 'salmon fillets');
  assert.equal(name('4 x 200g skinless salmon fillets', 0).name, 'skinless salmon fillets');
  assert.equal(name('1/4 cup plus three tablespoons extra virgin olive oil', 0).name, 'extra virgin olive oil');
  assert.equal(name('1 tbsp. plus 2 tsps. olive oil', 0).name, 'olive oil');
  assert.equal(name('1 inch disc of fresh ginger', 0).name, 'fresh ginger');
  const lemons = name('Juice of 5 lemons', 0);
  assert.deepEqual([lemons.amount, lemons.asWritten, lemons.name], [null, true, 'Juice of 5 lemons']);
});

// ---------- selectable sections, prep pages, shopping by aisle ----------

const PID = '11111111-1111-1111-1111-111111111111';
const sheetOf = (sessions, extra) => ({ 0: { week: 0, sessions, cookFresh: [], ...extra } });
const use = (dish, eatDays) => ({ id: 'x', dish, eatDays });
const prepView = () => {
  const v = view();
  v.prep = sheetOf([{
    day: 0, label: 'Sunday before week 1', minutes: 50, groups: [
      { method: 'counter', items: [{ kind: 'food', item: 'Cabbage, raw', rawGrams: 300, minutes: 5, freeze: false, thaw: null, uses: [use('Mon+Tue lunch', ['Monday', 'Tuesday'])] }] },
      { method: 'stovetop', items: [{ kind: 'food', item: 'Rice, white, long-grain, regular, cooked', rawGrams: 300, minutes: 10, freeze: false, thaw: null, uses: [use('Fri+Sat breakfast', ['Friday', 'Saturday'])] }] },
      { method: 'oven', items: [{ kind: 'recipe', item: 'Thai <Red> Curry', recipeId: 'r-curry', rawGrams: 600, minutes: 35, freeze: true, thaw: 'Tuesday night', uses: [use('Wed+Thu dinner', ['Wednesday', 'Thursday'])] }] }
    ]
  }]);
  return v;
};

test('aisleOf: a food group (or a tortilla name) says the aisle', () => {
  const rows = [
    [{ group: 'Vegetables and Vegetable Products', name: 'Carrots, raw' }, 'Produce'],
    [{ group: 'Fruits and Fruit Juices', name: 'Apples, raw' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Beans, snap, green, raw' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Beans, black, canned' }, 'Other'],
    [{ group: 'Poultry Products', name: 'Chicken, thigh, raw' }, 'Meat and fish'],
    [{ group: 'Beef Products', name: 'Beef, ground' }, 'Meat and fish'],
    [{ group: 'Pork Products', name: 'Pork, loin' }, 'Meat and fish'],
    [{ group: 'Lamb, Veal, and Game Products', name: 'Lamb, leg' }, 'Meat and fish'],
    [{ group: 'Finfish and Shellfish Products', name: 'Fish, salmon, raw' }, 'Meat and fish'],
    [{ group: 'Sausages and Luncheon Meats', name: 'Sausage, pork' }, 'Meat and fish'],
    [{ group: 'Dairy and Egg Products', name: 'Egg, whole, raw' }, 'Dairy and eggs'],
    [{ group: 'Baked Products', name: 'Bread, whole-wheat' }, 'Bread and tortillas'],
    [{ group: 'Cereal Grains and Pasta', name: 'Tortillas, ready-to-bake' }, 'Bread and tortillas'],
    [{ name: 'mystery' }, 'Other'],
    [undefined, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Edamame, frozen, prepared' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Peas, green, raw' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Peas, edible-podded, raw' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Mung beans, mature seeds, raw' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Lentils, raw' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Peas, split, mature seeds, raw' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Peanuts, all types, raw' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Chickpea flour (besan)' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Soy meal, defatted, raw' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Beans, black, mature seeds, canned' }, 'Other'],
    [{ group: 'Legumes and Legume Products', name: 'Mung beans, mature seeds, sprouted, raw' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Tofu, raw, firm' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Tempeh' }, 'Produce'],
    [{ group: 'Legumes and Legume Products', name: 'Hummus, commercial' }, 'Produce'],
    [{ group: 'Spices and Herbs', name: 'Basil, fresh' }, 'Produce'],
    [{ group: 'Spices and Herbs', name: 'Rosemary, fresh' }, 'Produce'],
    [{ group: 'Spices and Herbs', name: 'Cilantro, dried' }, 'Other'],
    [{ group: 'American Indian/Alaska Native Foods', name: 'Fish, salmon, raw (Alaska Native)' }, 'Meat and fish'],
    [{ group: 'American Indian/Alaska Native Foods', name: 'Seal, ringed, meat' }, 'Meat and fish'],
    [{ group: 'American Indian/Alaska Native Foods', name: 'Squash, acorn' }, 'Other'],
    [{ group: 'Snacks', name: 'Tortilla chips, plain' }, 'Other'],
    [{ group: 'Cereal Grains and Pasta', name: 'Tortillas, flour mix' }, 'Other'],
    [{ group: 'Baked Products', name: 'Tortillas, ready-to-bake or -fry, flour, without added calcium' }, 'Bread and tortillas'],
    [{ group: 'Fast Foods', name: 'Taco shell, tortilla' }, 'Other']
  ];
  for (const [food, aisle] of rows) assert.equal(aisleOf(food), aisle, JSON.stringify(food));
});

test('calText: "kcal" reads "cal"', () => {
  assert.equal(calText('Mon is 120 kcal short; kcal'), 'Mon is 120 cal short; cal');
  assert.equal(calText('kcalories'), 'kcalories');
});

test('sections: only the ones asked for are printed; unknown names are ignored; the default has no prep', () => {
  assert.deepEqual(parseSections(undefined), ['fridge', 'shopping', 'recipes']);
  assert.deepEqual(parseSections('prep,fridge,nonsense'), ['fridge', 'prep']);
  assert.deepEqual(parseSections('nonsense'), ['fridge', 'shopping', 'recipes']);
  const v = prepView();
  const only = renderPrint(v, { recipes, foods, sections: parseSections('prep') });
  assert.match(only, /class="page prepday"/);
  assert.doesNotMatch(only, /class="page fridge"|class="page shopping"|class="page book"/);
  const plain = renderPrint(v, { recipes, foods });
  assert.doesNotMatch(plain, /prepday/);
  assert.match(plain, /class="page fridge"/);
});

test('pictures=0 leaves no <img>, and pdf=1 adds the Save as PDF line (with a Print button always)', () => {
  const html = renderPrint(prepView(), { recipes, foods, sections: parseSections('fridge,shopping,recipes,prep'), pictures: false });
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /Save as PDF/);
  assert.match(html, /<button type="button" onclick="window.print\(\)">Print<\/button>/);
  assert.match(renderPrint(prepView(), { recipes, foods, pdf: true }), /Choose Save as PDF as the destination, then Save\./);
});

test('slot: only that meal\'s recipe card', () => {
  const v = view();
  const ids = v.plan.weeks[0].slots.filter(s => s.fill?.type === 'recipe').map(s => s.id);
  const html = renderPrint(v, { recipes, foods, sections: ['recipes'], slot: ids[1] });
  assert.equal((html.match(/<section class="recipe/g) || []).length, 1);
  assert.match(html, new RegExp(`id="R1-${ids[1]}"`));
});

test('shopping first page: week 1 by aisle, your foods, buy once, pantry, already have, check the recipe', () => {
  const v = view();
  v.shoppingList = {
    monthly: [{ fdcId: 10, name: 'Rice, white, long-grain, raw', grams: 300 }],
    weeks: [{ week: 0, fresh: [
      { fdcId: 30, name: 'Tortillas, ready-to-bake', grams: 200 }, { fdcId: 21, name: 'Egg, whole, raw', grams: 200, count: '4 large' },
      { fdcId: 1, name: 'Chicken, thigh, raw', grams: 600, count: '3 thighs' }, { fdcId: 20, name: 'Carrots, raw', grams: 400 }, { fdcId: 40, name: 'Basil, fresh', grams: 20 }] },
      { week: 1, fresh: [{ fdcId: 20, name: 'Carrots, raw', grams: 400 }] }, { week: 2, fresh: [] }],
    staples: [{ fdcId: 50, name: 'Oil, olive', grams: 100 }], have: [{ name: 'brown rice', uses: ['Mon+Tue lunch'] }],
    typed: [{ name: 'Shake', servings: 7, serving: '1 bottle', weeks: [7] }], check: [{ name: 'salmon fillets', grams: null, uses: ['x'] }]
  };
  const lookup = { ...foods, 20: { name: 'Carrots, raw', group: 'Vegetables and Vegetable Products' }, 21: { group: 'Dairy and Egg Products' }, 30: { group: 'Baked Products' }, 40: { group: 'Spices and Herbs' }, 1: { ...foods[1], group: 'Poultry Products' } };
  const html = renderPrint(v, { recipes, foods: lookup });
  const first = html.slice(html.indexOf('id="shopping"'), html.indexOf('id="shopping-w2"'));
  const at = ['Week 1 fresh', '>Produce<', '>Meat and fish<', '>Dairy and eggs<', '>Bread and tortillas<', '>Other<', 'Your foods', 'Buy once, lasts the plan', 'Pantry: check first', 'Already have', 'Check the recipe'].map(h => first.indexOf(h));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), at.join());
  assert.match(first, /no need to buy/);
  // later weeks: a page each, only when they have fresh items (week 4 has none)
  assert.match(html, /id="shopping-w2"/);
  assert.doesNotMatch(html, /id="shopping-w3"|id="shopping-w4"/);
  assert.match(html.slice(html.indexOf('id="shopping-w2"')), /<h2>Week 2 fresh<\/h2>[\s\S]*>Produce</);
  const old = view();
  assert.doesNotMatch(renderPrint(old, { recipes, foods }), /Already have|Your foods/);
});

test('prep pages: title, subtitle, sections in cooking order, the "for ..." line, freeze tag, thaw reminders', () => {
  const html = renderPrint(prepView(), { recipes, foods, sections: ['prep'] });
  assert.match(html, /<h2>Prep: Sunday<\/h2><span class="wt">Sunday before week 1 · about 50 minutes hands-on · oven first, then the stovetop while it roasts<\/span><\/header>\s*<p class="prepline overlap">Less if you overlap steps\.<\/p>/);
  const heads = ['>Oven<', '>Stovetop<', '>Counter<'].map(h => html.indexOf(h));
  assert.ok(heads.every((n, i) => n > 0 && (i === 0 || n > heads[i - 1])), heads.join());
  assert.match(html, /<span class="count">about 35 minutes hands-on<\/span>/);
  assert.match(html, /for Fri and Sat breakfast \(2 meals\)/);
  assert.match(html, /for Mon and Tue lunch \(2 meals\)/);
  assert.match(html, /recipe card R1/);
  assert.match(html, /<span class="tag">freeze<\/span>/);
  assert.match(html, /Before you're done/);
  assert.match(html, /Thaw reminders[\s\S]*Tuesday night/);
  const v = prepView();
  v.prep[0].sessions[0].groups[2].items[0].thaw = null;
  assert.doesNotMatch(renderPrint(v, { recipes, foods, sections: ['prep'] }), /Thaw reminders/);
});

test('prep pages: no-oven order, an error sheet with no sessions, server text says cal', () => {
  const v = prepView();
  v.prep[0].sessions[0].groups = v.prep[0].sessions[0].groups.slice(0, 2);
  assert.match(renderPrint(v, { recipes, foods, sections: ['prep'] }), /about 50 minutes hands-on · stovetop, then counter</);
  v.prep = sheetOf([], { error: 'model down kcal' });
  const html = renderPrint(v, { recipes, foods, sections: ['prep'] });
  assert.match(html, /Prep couldn't be planned this week: cook each meal fresh\./);
  v.prep = sheetOf(prepView().prep[0].sessions, { note: 'Old sheet: 100 kcal' });
  assert.match(renderPrint(v, { recipes, foods, sections: ['prep'] }), /Old sheet: 100 cal/);
});

test('printSummary: page counts for the month and short fixtures', () => {
  // shopping: the first trip runs over 3 sheets (month) or 2 (short); recipes: two to a page, a long card alone
  for (const [name, want] of [['plan-month', { fridge: 4, shopping: 7, recipes: 31, prep: 8 }], ['plan-short', { fridge: 2, shopping: 4, recipes: 17, prep: 4 }]]) {
    const f = JSON.parse(JSON.stringify(require(`./fixtures/${name}.json`)));
    assert.deepEqual(printSummary(f, { recipes: {}, foods: {} }), want, name);
    assert.equal(printSummary({ ...f, shoppingList: null }, {}).shopping, 0);
  }
});

test('print routes: sections, pictures, pdf, slot and the summary (503 when the lookup fails)', async () => {
  const f = JSON.parse(JSON.stringify(require('./fixtures/plan-short.json')));
  let fail = false;
  const server = createApp({ searchFoods: async () => [], planner: { planView: async id => (id === PID ? { ...f, approved: [0, 1] } : null) }, getRecipes: async () => { if (fail) throw new Error('querySrv ENOTFOUND cluster'); return {}; } }).listen(0);
  const base = `http://localhost:${server.address().port}/`;
  try {
    const text = async q => (await fetch(`${base}plans/${PID}/print${q}`)).text();
    assert.doesNotMatch(await text('?sections=prep'), /class="page fridge"/);
    assert.match(await text('?sections=prep'), /class="page prepday"/);
    assert.doesNotMatch(await text(''), /prepday/);
    assert.doesNotMatch(await text('?pictures=0'), /<img/);
    assert.match(await text('?pdf=1'), /Save as PDF/);
    const slot = f.plan.weeks[0].slots.find(s => s.fill?.type === 'recipe').id;
    assert.equal(((await text(`?slot=${slot}`)).match(/<section class="recipe/g) || []).length, 1);
    const res = await fetch(`${base}api/plans/${PID}/print-summary`);
    assert.equal(res.status, 200);
    // the counts, and the drawings each section's pages carry (the Print step shows them by its tick boxes)
    const summary = await res.json();
    assert.deepEqual({ ...summary, pictures: undefined }, { fridge: 2, shopping: 4, recipes: 17, prep: 4, pictures: undefined });
    assert.deepEqual(summary.pictures, printPictures({ ...f, approved: [0, 1] }, {}));
    assert.ok(summary.pictures.fridge.length > 0);
    assert.equal((await fetch(`${base}api/plans/22222222-2222-2222-2222-222222222222/print-summary`)).status, 404);
    fail = true;
    assert.equal((await fetch(`${base}api/plans/${PID}/print-summary`)).status, 503);
  } finally {
    server.close();
  }
});

test('S5 fixes: no shopping page without a list; summary matches printed pages; empty groups; nav; slot with no card', () => {
  const f = JSON.parse(JSON.stringify(require('./fixtures/plan-short.json')));
  f.shoppingList = null;
  const html = renderPrint(f, { sections: ['shopping'] });
  assert.doesNotMatch(html, /class="page shopping"/);
  assert.equal(printSummary(f, {}).shopping, 0);
  const v = prepView();
  v.prep[0].sessions[0].groups.push({ method: 'grill', items: [] });
  const prep = renderPrint(v, { recipes, foods, sections: ['prep'] });
  assert.doesNotMatch(prep, />Grill</);
  assert.match(prep, /oven first, then the stovetop while it roasts/);
  assert.match(prep, /<a href="#prep-w1-1">Prep<\/a>/);
  v.prep = { 1: v.prep[0] };
  const second = renderPrint(v, { recipes, foods, sections: ['prep'] });
  assert.match(second, /<a href="#prep-w2-1">Prep<\/a>/);
  assert.match(second, /id="prep-w2-1"/);
  assert.match(renderPrint(view(), { recipes, foods, sections: ['recipes'], slot: 'w1-lunch-9' }), /No recipe card for this meal\./);
  assert.doesNotMatch(renderPrint(view(), { recipes, foods, sections: ['recipes'], slot: 'w1-lunch-9' }), /every meal is a plate/);
});

// ---------- the print look and page pictures ----------

const fs = require('fs');
const path = require('path');
const { pagePictures } = require('../lib/pages/pictures');
const { cardSheets, longParts } = require('../lib/pages/card-pages');
const fixture = name => JSON.parse(JSON.stringify(require(`./fixtures/${name}.json`)));
const ALL = ['fridge', 'shopping', 'recipes', 'prep'];
// each printed sheet: its class, its week and the picture in its corner (the first <img class="pic"> after it opens)
const articles = html => [...html.matchAll(/<article class="page ([\w ]+)"[^>]*?(?:data-week="(\d+)")?>([\s\S]*?)<\/article>/g)]
  .map(m => ({ kind: m[1], week: m[2] ? Number(m[2]) : null, pic: (/^<img class="pic" src="([^"]+)"/.exec(m[3]) || [])[1] || null, body: m[3] }));

test('no two pages of a week share a picture', () => {
  for (const name of ['plan-month', 'plan-short']) {
    const pages = articles(renderPrint(fixture(name), { sections: ALL }));
    const weeks = new Map();
    for (const p of pages.filter(x => x.week)) {
      if (!p.pic) continue;
      if (!weeks.has(p.week)) weeks.set(p.week, []);
      weeks.get(p.week).push(p.pic);
    }
    assert.ok(weeks.size >= 2, name);
    for (const [w, pics] of weeks) assert.equal(new Set(pics).size, pics.length, `${name} week ${w}: ${pics.join(', ')}`);
    for (const p of pages.filter(x => x.pic)) assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', p.pic)), p.pic);
    assert.ok(pages.filter(x => x.kind === 'fridge').every(x => x.pic), name);
  }
});

test('page pictures: the most-repeated dinner, the next choice on a repeat, none without a drawing', () => {
  const { plan } = startState();
  const dinners = plan.weeks[0].slots.filter(s => s.kind === 'dinner');
  dinners.forEach((s, i) => { s.fill = recipe(`r${i}`, i === 1 ? 'Chicken Tacos' : 'Salmon With Rice and Broccoli'); });
  dinners[1].days = ['Mon', 'Tue', 'Wed', 'Thu'];
  const tacos = '/art/dishes/tacos.webp';
  const prep = { 0: { sessions: [{ day: 0, groups: [{ method: 'oven', items: [{ kind: 'recipe', item: 'Chicken Tacos', recipeId: 'r1' }, { kind: 'recipe', item: 'x', recipeId: 'r0' }] }] }] } };
  const pics = pagePictures(plan, prep, null, {});
  assert.equal(pics.fridge[0], tacos);
  assert.ok(pics.prep['1-1'] && pics.prep['1-1'] !== tacos, pics.prep['1-1']);
  assert.deepEqual(pics.shopping, []);
  // no approved drawings: no pictures at all (never a broken image)
  const none = pagePictures(plan, prep, null, {}, { dishes: [], ingredients: [] });
  assert.equal(none.fridge[0], null);
  assert.equal(none.prep['1-1'], null);
  const html = renderPrint(fixture('plan-month'), { sections: ALL, art: { dishes: [], ingredients: [] } });
  assert.doesNotMatch(html, /<img/);
  // pictures=0 removes every one
  assert.doesNotMatch(renderPrint(fixture('plan-month'), { sections: ALL, pictures: false }), /<img/);
  assert.match(renderPrint(fixture('plan-month'), { sections: ALL }), /<img class="pic" src="\/art\/ingredients\//);
});

test('fridge cells: every day filled, no colspan, no cal', () => {
  const html = renderPrint(fixture('plan-month'), { sections: ['fridge'] });
  const fridge = articles(html).filter(p => p.kind === 'fridge');
  assert.equal(fridge.length, 4);
  for (const p of fridge) {
    assert.doesNotMatch(p.body, /colspan/);
    assert.doesNotMatch(p.body, /\bk?cal\b/i);
    for (const row of p.body.match(/<tr><th scope="row"[\s\S]*?<\/tr>/g)) assert.equal((row.match(/<td/g) || []).length, 7);
  }
  assert.doesNotMatch(fridge[0].body, /class="empty"|nothing planned/);
  const heads = [...fridge[0].body.matchAll(/<th scope="row">(\w+)<\/th>/g)].map(m => m[1]);
  assert.deepEqual(heads, ['Breakfast', 'Lunch', 'Dinner', 'Snack']);
});

test('fridge page: Out, This week, no Every day', () => {
  const f = fixture('plan-month');
  const html = renderPrint(f, { sections: ['fridge'] });
  const week1 = articles(html)[0].body;
  assert.match(week1, /<td class="out"><b class="dish">Out<\/b><\/td>/);
  assert.match(week1, /<footer class="prep"><b class="tw">This week<\/b>/);
  assert.doesNotMatch(html, /Every day/i);
  // the title: "Week 1", with the week's dates in small caps when the plan has a start date
  assert.match(week1, /<h2>Week 1<\/h2>/);
  const dated = articles(renderPrint({ ...f, startDate: '2026-11-16' }, { sections: ['fridge'] }));
  assert.match(dated[0].body, /<h2>Week 1 <small class="dates">Mon 16 to Sun 22 November<\/small><\/h2>/);
  assert.match(dated[2].body, /<small class="dates">Mon 30 November to Sun 6 December<\/small>/);
});

test('Amatic only on titles', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => /Amatic SC/.test(m[2]));
  assert.ok(rules.length >= 1);
  for (const [, selectors] of rules) {
    for (const sel of selectors.split(',').map(x => x.trim())) assert.match(sel, /(^|[\s>])(h1|h2)$|\.rtitle$/, sel);
  }
  const html = renderPrint(fixture('plan-short'), {});
  assert.match(html, /family=Amatic\+SC:wght@700&family=Karla:wght@400;700/);
  assert.doesNotMatch(html, /Charis|Archivo/);
});

test('print summary counts are the printed sheets: shopping split over sheets, cards two to a page', () => {
  for (const name of ['plan-month', 'plan-short']) {
    const f = fixture(name);
    const pages = articles(renderPrint(f, { sections: ALL }));
    const count = kind => pages.filter(p => p.kind.split(' ')[0] === kind).length;
    const want = printSummary(f, {});
    assert.deepEqual({ fridge: count('fridge'), shopping: count('shopping'), recipes: count('cards'), prep: count('prepday') }, want, name);
    // every half-sheet page holds one or two cards with a cut line between; a full page holds one
    for (const p of pages.filter(x => x.kind.startsWith('cards'))) {
      const n = (p.body.match(/<section class="recipe/g) || []).length;
      assert.ok(p.kind === 'cards full' ? n === 1 : n === 1 || n === 2, p.kind);
      assert.equal((p.body.match(/class="cut"/g) || []).length, n === 2 ? 1 : 0);
    }
  }
  // the month's first trip runs onto more sheets; every row is printed once
  const f = fixture('plan-month');
  const shop = articles(renderPrint(f, { sections: ['shopping'] }));
  const firstTrip = shop.filter(p => p.week === 1).length;
  assert.ok(firstTrip >= 2, firstTrip);
  assert.deepEqual(shop.map(p => p.week).slice(firstTrip), [2, 3, 4]);
  assert.match(shop[1].body, /<span class="wt">continued<\/span>/);
  const l = f.shoppingList;
  const rows = l.weeks.reduce((t, w) => t + w.fresh.length, 0) + l.monthly.length + l.staples.length + l.have.length + l.typed.length + l.check.filter(c => c.name.trim()).length;
  assert.equal(shop.reduce((t, p) => t + (p.body.match(/type="checkbox"/g) || []).length, 0), rows);
});

test('card sheets: ordinary cards pair up in order around a long one; a very long card runs over full pages', () => {
  const card = (code, long, extra) => ({ code, long, title: code, ingredients: [], instructions: [], ...extra });
  const sheets = cardSheets([card('R1', false), card('R2', true), card('R3', false), card('R4', false)]);
  assert.deepEqual(sheets.map(s => (s.half ? s.half.map(c => c.code) : s.card.code)), [['R1', 'R3'], 'R2', ['R4']]);
  const steps = Array.from({ length: 30 }, (_, i) => `Step ${i + 1}: ${'stir the pot and keep going '.repeat(5)}`);
  const parts = longParts(card('R5', true, { instructions: steps, ingredients: [{ amount: '1 cup', name: 'rice' }], keeps: 'Keeps 3 days' }));
  assert.ok(parts.length >= 2);
  assert.equal(parts.flatMap(p => p.instructions).length, 30);
  assert.equal(parts[1].start, parts[0].instructions.length + 1);
  assert.deepEqual(parts.map(p => p.notes), parts.map((_, i) => i === parts.length - 1));
});

test('no "kcal" anywhere in the print output', () => {
  const f = fixture('plan-month');
  f.plan.weeks[0].note = 'kept: 1,850 kcal a day';
  f.prep[1] = { ...f.prep[1], note: 'Old sheet: 100 kcal' };
  const html = renderPrint(f, { sections: ALL });
  assert.doesNotMatch(html, /kcal/i);
});

test('S6 fix: keeps is its first sentence, salt stays; cuisines capitalized; one serving of a typed food is just its serving', () => {
  const v = view();
  v.plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill.makeAhead = 'Keeps 4 days in the fridge. Freezes well for a month.';
  v.plan.weeks[0].themes = ['middle-eastern', null, 'thai'];
  v.plan.weeks[0].slots.find(s => s.kind === 'breakfast').fill = { type: 'food', foodId: 'f1', name: 'Oikos', serving: '1 bowl', servings: 1, typed: true, macros: { kcal: 200, protein: 20 } };
  const html = renderPrint(v, { recipes, foods });
  assert.match(html, /<b>Keeps:<\/b> Keeps 4 days in the fridge\. <b>Salt:<\/b> Go light on the salt/);
  assert.doesNotMatch(html, /Freezes well for a month/);
  assert.match(html, /<span class="wt">Middle Eastern · Thai<\/span>/);
  assert.match(weekOf(html, 1), /<b class="dish">Oikos<\/b><span class="dd">1 bowl<\/span>/);
  assert.doesNotMatch(weekOf(html, 1), /1 × 1 bowl/);
});

test('print CSS never clips: no overflow hidden or clip, and no fixed sheet heights', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /overflow(-[xy])?\s*:\s*(hidden|clip)/);
  // pages and cards set a least height, never a fixed one
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/\.page|\.recipe/.test(sel) && !/\.pic\b/.test(sel)) assert.doesNotMatch(body, /(^|[;\s])height\s*:/, sel.trim());
  }
});


const { displayTitle } = require('../public/display-title');
const sizes = require('../lib/pages/print-sizes');

test('displayTitle: no capital after an apostrophe, small words lower mid-title', () => {
  assert.equal(displayTitle("Ming Tsai'S Crazy Chicken-Rice Noodle Stir-Fry"), "Ming Tsai's Crazy Chicken-Rice Noodle Stir-Fry");
  assert.equal(displayTitle("Mother'S Day Brunch"), "Mother's Day Brunch");
  assert.equal(displayTitle("Don'T Skip It"), "Don't Skip It");
  assert.equal(displayTitle('Curried Chicken And Chickpeas'), 'Curried Chicken and Chickpeas');
  assert.equal(displayTitle('The Salmon With Rice Or Beans In A Bowl For One To Go On The Side Of An Oven'), 'The Salmon with Rice or Beans in a Bowl for One to Go on the Side of an Oven');
  assert.equal(displayTitle('And Then Some'), 'And Then Some');
  assert.equal(displayTitle(''), '');
  assert.equal(displayTitle('Cook The Book: The Best Chili'), 'Cook the Book: The Best Chili');
  assert.equal(displayTitle('Vitamin A Salad'), 'Vitamin A Salad');
  assert.equal(displayTitle('Soup With A Twist'), 'Soup with a Twist');
  assert.equal(displayTitle('Make A Cake'), 'Make A Cake');
  assert.equal(displayTitle('Salad For A Crowd'), 'Salad for a Crowd');
  assert.equal(displayTitle('Fruit: A Treat'), 'Fruit: A Treat');
  assert.equal(displayTitle(null), '');
  // the card, the fridge cell and the "Check the recipe" note all use it
  const v = view();
  v.plan.weeks[0].slots.find(s => s.kind === 'dinner' && s.part === 0).fill.title = "Ming Tsai'S Chicken And Rice";
  v.shoppingList.check = [{ name: 'adobo sauce', grams: null, uses: ["Ming Tsai'S Chicken And Rice (Mon+Tue dinner)"] }, { name: '', grams: null, uses: ['x'] }];
  const html = renderPrint(v, { recipes, foods });
  assert.match(html, /<h3 class="rtitle"><span class="rc">R1<\/span> Ming Tsai&#39;s Chicken and Rice<\/h3>/);
  // the fridge cell's short name (up to four words besides the joining ones: the whole dish, "and Rice" too)
  assert.match(weekOf(html, 1), /<b class="dish">Ming Tsai&#39;s Chicken and Rice<\/b>/);
  assert.match(html, /Ming Tsai&#39;s Chicken and Rice \(Mon\+Tue dinner\)/);
  // a "Check the recipe" row with no name is dropped
  assert.match(html, /Check the recipe<\/h3><span class="count">1 item<\/span>/);
  assert.doesNotMatch(html, /Tsai&#39;S|Chicken And Rice/);
});

test('print sizes: print.css has the values the page estimates are built on', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = sel => {
    const m = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(r => r[1].trim() === sel);
    assert.ok(m, `no rule ${sel}`);
    return m[2];
  };
  const prop = (sel, name) => (new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`).exec(rule(sel)) || [])[1]?.trim();
  // shopping rows: 12.5px text on an 18px line, notes on 17px; two columns with their gap
  assert.equal(prop('.shop li', 'font-size'), `${sizes.TEXT_PX}px`);
  assert.equal(prop('.shop li', 'line-height'), `${sizes.SHOP_ROW_LINE_PX}px`);
  assert.equal(prop('.shop .note', 'line-height'), `${sizes.SHOP_NOTE_LINE_PX}px`);
  assert.equal(prop('.shoplist', 'gap'), `0 ${sizes.SHOP_COLUMN_GAP}`);
  assert.equal(prop('.page', 'padding'), sizes.PAGE_PADDING);
  // recipe cards: the page padding, a half card's least height, the line height and the ingredient column
  assert.equal(prop('.page.cards', 'padding'), sizes.CARDS_PAGE_PADDING);
  assert.equal(prop('.recipe', 'min-height'), `${sizes.HALF_CARD_IN}in`);
  assert.equal(parseFloat(prop('.recipe', 'padding')), sizes.CARD_PADDING_IN);
  assert.match(prop('.recipe', 'padding'), /in 0$/);
  assert.equal(prop('.rl,.rd', 'font-size'), `${sizes.TEXT_PX}px`);
  assert.equal(prop('.rl,.rd', 'line-height'), String(sizes.CARD_LINE_HEIGHT));
  assert.equal(prop('.rcols', 'grid-template-columns'), `${sizes.ING_COLUMN} 1fr`);
  // the sizes the estimates also lean on: card title, "Enough for" line, shopping heading, title row, cut line
  assert.equal(prop('.rtitle', 'font-size'), `${sizes.RTITLE_PX}px`);
  assert.equal(prop('.rtitle', 'line-height'), String(sizes.RTITLE_LINE));
  assert.equal(prop('.rw', 'font-size'), `${sizes.TEXT_PX}px`);
  assert.equal(prop('.rw', 'line-height') ?? 'normal', sizes.RW_LINE);
  assert.equal(prop('.shop h3', 'font-size'), `${sizes.SHOP_H3_PX}px`);
  assert.equal(prop('.shop h3', 'line-height'), `${sizes.SHOP_H3_LINE_PX}px`);
  assert.equal(prop('.pic + .wh', 'min-height'), sizes.WH_MIN_HEIGHT);
  assert.equal(prop('.cut', 'margin'), sizes.CUT_MARGIN);
});

test('S6 fix 2: pictures never taller than the title row; prep times read in hours and minutes', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'print.css'), 'utf8');
  assert.match(css, /\.pic\{[^}]*max-height:\.62in[^}]*object-fit:contain/);
  const v = prepView();
  v.prep[0].sessions[0].minutes = 110;
  const html = renderPrint(v, { recipes, foods, sections: ['prep'] });
  assert.match(html, /Sunday before week 1 · about 1 hour 50 minutes hands-on · /);
  v.prep[0].sessions[0].minutes = 60;
  assert.match(renderPrint(v, { recipes, foods, sections: ['prep'] }), / · about 1 hour hands-on · /);
});

const oneCard = (ingredients, lines, foods = {}) => {
  const fill = { type: 'recipe', recipeId: 'x', title: 'Test', portion: 1, servings: 1, ingredients, lines };
  const [card] = batchCards({ weeks: [{ index: 0, slots: [{ id: 'w1-dinner-1', kind: 'dinner', days: ['Mon'], fill }] }] }, new Map([['x', 'R1']]), {}, foods);
  return card;
};
test('the unit word is not said twice: "2 cloves garlic cloves" -> "2 cloves garlic"', () => {
  const real = require('./fixtures/measure-foods.json');
  const foods = Object.fromEntries((Array.isArray(real) ? real : Object.values(real)).map(f => [f.fdcId, f]));
  const card = oneCard(['2 garlic cloves, minced', '3 medium garlic cloves', '1 cup basmati rice, soaked in about a cup of water'],
    [{ name: 'garlic', grams: 6, fdcId: 1104647 }, { name: 'garlic', grams: 9, fdcId: 1104647 }, { name: 'basmati rice', grams: 185, fdcId: null }], foods);
  assert.deepEqual(card.ingredients.slice(0, 2).map(i => [i.amount, i.name]), [['2 cloves', 'garlic, minced'], ['3 cloves', 'medium garlic']]);
  assert.equal(card.ingredients[2].name, 'basmati rice, soaked in about a cup of water');
});
test('a measure bracket loses only its measure: prep notes in it stay', () => {
  const card = oneCard(['1 jalapeno, minced (seeded if desired, about 2 tablespoons)', '1 onion (about 6 ounces; 170g)', '1 can beans (drained)'],
    [{ name: 'jalapeno', grams: 14, fdcId: null }, { name: 'onion', grams: 170, fdcId: null }, { name: 'beans', grams: 400, fdcId: null }]);
  assert.deepEqual(card.ingredients.map(i => i.name), ['jalapeno, minced (seeded if desired)', 'onion', 'beans (drained)']);
});
test('"+" in a recipe line reads as words', () => {
  const card = oneCard(['2 tablespoons Oil + 2 teaspoons for the batter', 'salt + pepper', '2 cups flour + more for kneading', '1+1/2 tsp cumin'], []);
  assert.deepEqual(card.ingredients.map(i => i.name),
    ['2 tablespoons Oil, plus 2 teaspoons for the batter', 'salt and pepper', '2 cups flour, plus more for kneading', '1+1/2 tsp cumin']);
});
test('fix round 1: the unit goes only as the last food word, or with a leading "a … of"', () => {
  const real = require('./fixtures/measure-foods.json');
  const foods = Object.fromEntries((Array.isArray(real) ? real : Object.values(real)).map(f => [f.fdcId, f]));
  const card = oneCard(['a clove of garlic', 'thin slices of prosciutto', '2 big cloves garlic, minced', '3 garlic cloves'],
    [{ name: 'garlic', grams: 3, fdcId: 1104647 }, { name: 'prosciutto', grams: 30, fdcId: null }, { name: 'garlic', grams: 6, fdcId: 1104647 }, { name: 'garlic', grams: 9, fdcId: 1104647 }], foods);
  const names = card.ingredients.map(i => i.name);
  // "a clove of garlic" has no leading number: as written; the joinName rule itself is pinned below
  assert.equal(names[1], 'thin slices of prosciutto');
  assert.equal(names[3], 'garlic');
  const { __joinName } = require('../lib/pages/cards');
  assert.equal(__joinName('1 clove', 'a clove of garlic'), 'garlic');
  assert.equal(__joinName('3 slices', 'thin slices of prosciutto'), 'thin slices of prosciutto');
  assert.equal(__joinName('2 slices', 'Kraft Big slice jalapeno cheese'), 'Kraft Big slice jalapeno cheese');
  assert.equal(__joinName('2 pinches', 'big pinches salt'), 'big pinches salt');
  assert.equal(__joinName('2 stalks', 'celery stalks, sliced'), 'celery, sliced');
  assert.equal(__joinName('4 slices', 'bacon slices (thick-cut)'), 'bacon (thick-cut)');
});
test('fix round 1: a measure bracket keeps only number-free or size-only parts', () => {
  const card = oneCard([
    '3 large eggs (** or 2 large eggs &amp; 2 egg whites)',
    '6 cups thinly sliced peeled carrots (about 10; 1 3/4 lb. total)',
    '2 cups shredded zucchini (2-3 medium zucchinis, 300 gr)',
    '480g sliced mushrooms (about 1lb, or 2 boxes)',
    '3 tablespoons grape seed or olive oil, divided (1 tablespoon for the soup, 2 for the tadka)',
    '1 jalapeno, minced (seeded if desired, about 2 tablespoons)',
    '1 lb pork (cut in 1/2-inch pieces, about 4 cups)'],
  ['eggs', 'carrots', 'zucchini', 'mushrooms', 'olive oil', 'jalapeno', 'pork'].map(name => ({ name, grams: 100, fdcId: null })));
  assert.deepEqual(card.ingredients.map(i => i.name), [
    'large eggs', 'thinly sliced peeled carrots', 'shredded zucchini', 'sliced mushrooms', 'grape seed or olive oil, divided',
    'jalapeno, minced (seeded if desired)', 'pork (cut in 1/2-inch pieces)']);
});
test('fix round 1: a unit at the end of a longer phrase stays', () => {
  const { __joinName } = require('../lib/pages/cards');
  assert.equal(__joinName('2 slices', 'prosciutto in 1/16-inch thin slices'), 'prosciutto in 1/16-inch thin slices');
  assert.equal(__joinName('3 packages', 'cream cheese 1\'4" thick from an 8-ounce package'), 'cream cheese 1\'4" thick from an 8-ounce package');
  assert.equal(__joinName('1 clove', 'garlic cloves , pressed'), 'garlic, pressed');
  assert.equal(__joinName('1 clove', 'large garlic cloves, minced'), 'large garlic, minced');
  assert.equal(__joinName('2 ears', "pig's ears"), "pig's ears");
});
test('fix round 2: number words are amounts, a gap drops the whole bracket, a leading "clove(s)" is the unit', () => {
  const card = oneCard([
    '8 Crown Pilot crackers (one sleeve, 4.6 ounces)',
    '3 cups shredded Mexican cheese (or for less spice, use 1 cup pepper jack and 2 cups of cheddar, or a fiesta blend)',
    '1 jalapeno, minced (seeded if desired, about 2 tablespoons)'],
  ['crackers', 'cheese', 'jalapeno'].map(name => ({ name, grams: 100, fdcId: null })));
  assert.deepEqual(card.ingredients.map(i => i.name), ['Crown Pilot crackers', 'shredded Mexican cheese', 'jalapeno, minced (seeded if desired)']);
  const { __joinName } = require('../lib/pages/cards');
  assert.equal(__joinName('1 ½ cloves', 'clove(s) garlic, minced'), 'garlic, minced');
  assert.equal(__joinName('2 cloves', 'cloves garlic'), 'garlic');
  assert.equal(__joinName('2 slices', 'slices of bread'), 'slices of bread');
  assert.equal(__joinName('5 cloves', 'whole cloves'), 'whole cloves');
});

// a recipe whose steps carry their own numbers and whose last step stops mid-word
const chopped = { ...recipes['r-curry'], directions: ['1. Brown the chicken.', 'Step 2: Simmer and allow syrup to cool slight'] };

test('a card drops the numbers a step carries and says when the steps look cut off', () => {
  const v = view();
  const [card] = batchCards(v.plan, recipeCodes(v.plan), { 'r-curry': chopped }, foods);
  assert.deepEqual(card.instructions, ['Brown the chicken.', 'Simmer and allow syrup to cool slight']);
  assert.equal(card.stepsCutOff, true);
  const [whole] = batchCards(v.plan, recipeCodes(v.plan), recipes, foods);
  assert.equal(whole.stepsCutOff, false);
});

test('print: a cut-off recipe\'s card points to the source in short form', () => {
  const html = renderPrint(view(), { recipes: { 'r-curry': chopped }, foods });
  const book = html.slice(html.indexOf('id="recipes"'));
  assert.match(book, /<p class="rsrc">The steps stop early in the source; see the full recipe at example\.com\/curry\.<\/p>/);
  assert.doesNotMatch(book, /From example\.com/);
  assert.doesNotMatch(book, /<li>1\. |<li>Step 2/);
});
