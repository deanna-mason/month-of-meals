// Short and panel names, the finishing wait, the note after "Ask for a change", plate food names, picks after a
// reload.
const test = require('node:test');
const assert = require('node:assert/strict');
const { shortTitle, cleanTitle } = require('../public/display-title');
const wv = require('../public/week-view');
const pv = require('../public/plan-view');
const { shortDish, renderPrint } = require('../lib/pages/print');
const month = require('./fixtures/plan-month.json');

const clone = x => JSON.parse(JSON.stringify(x));
const recipe = title => ({ type: 'recipe', title });


test('shortTitle: the seven titles from the live run name their dish', () => {
  const cases = {
    '(Korean Squash, Sweet Potato, And Bean Porridge)': 'Korean Squash and Bean Porridge',
    'Spinach, Egg, And Feta Breakfast Pockets': 'Spinach and Feta Breakfast Pockets',
    'Rice, Garbanzo And Artichoke Salad': 'Rice, Garbanzo and Artichoke Salad',
    'Ham, Gruyère And Spinach Strata': 'Ham, Gruyère and Spinach Strata',
    "Don Ceviche (Sea Bass Ceviche) From 'Ceviche: Peruvian Kitchen'": 'Don Ceviche',
    "Carne Asada From Roy Choi'S 'L.A. Son'": 'Carne Asada',
    'Spicy Tomato Sauce With Lentils And Baked Eggs': 'Tomato Sauce with Lentils'
  };
  for (const [title, want] of Object.entries(cases)) {
    assert.equal(shortTitle(title), want, title);
    assert.equal(wv.shortName(recipe(title)), want, title);
    assert.equal(shortDish(recipe(title)), want, title);
  }
});

test('shortTitle: series prefixes, attributions, stray quotes and colons, and the dish noun kept', () => {
  const cases = {
    'Cook the Book: Eggs Poached in Tomato Sauce on Couscous': 'Eggs Poached in Tomato Sauce',
    'Farmers Wife Chicken & Dumplings:': 'Farmers Wife Chicken and Dumplings',
    'Pesto By Pierre': 'Pesto',
    'Simple Green Salad (From The Splendid Table)': 'Simple Green Salad',
    'Chicken Stew (': 'Chicken Stew',
    "| Debbi'S Egg-Yolk Butter & Asparagus Tea Sandwiches |": "Debbi's Egg-Yolk Butter Sandwiches",
    'Penne W/Ricotta & Asparagus': 'Penne with Ricotta and Asparagus',
    'Chicken With Roasted Sweet Potato Salad': 'Chicken with Potato Salad',
    'Corn - Cheese Casserole': 'Corn Cheese Casserole',
    'Slow-Cooker Pot Roast (User Rating: 4-Star)': 'Slow-Cooker Pot Roast',
    "Men'S Health Black Bean & Quinoa Burger": 'Quinoa Burger',
    'Green Chili Sauce With Pork': 'Green Chili Sauce with Pork',
    'Salmon With Lemon And Dill': 'Salmon with Lemon and Dill',
    'Slow Cooker Honey Garlic Chicken Thighs': 'Honey Garlic Chicken Thighs',
    'Shrimp And Bean Burrito Bowl': 'Shrimp and Bean Burrito Bowl',
    'Chicken & Shrimp Chow Mein': 'Chicken and Shrimp Chow Mein',
    'Teriyaki-Glazed Salmon, Cucumber, And Avocado Rice Bowls': 'Salmon and Avocado Rice Bowls',
    "Cauliflower 'Alfredo' Sauce": 'Cauliflower Alfredo Sauce',
    'Joyce\x92S Cincinnati Chili': "Joyce's Cincinnati Chili",
    'Eggplant With Pasta: A Macaroni Dish Tough To Unseat': 'Eggplant with Pasta',
    'Cook The Book: "Overnight Oats" (Make-Ahead) With Berries and Honey': 'Overnight Oats',
    'Sheet-Pan Lemon Garlic Salmon and Sweet Potatoes for Busy Weeknights': 'Sheet-Pan Lemon Garlic Salmon',
    'Chicken Tikka Masala': 'Chicken Tikka Masala'
  };
  for (const [title, want] of Object.entries(cases)) assert.equal(shortTitle(title), want, title);
  // never stray punctuation, never empty for a title with words
  for (const title of Object.keys(cases)) assert.doesNotMatch(shortTitle(title), /[:"“”|(]|^\W|[^\w)'.!]$/u, title);
});


test('shortTitle (fix round 1): sauces, sources after a series name, "Without", compounds, \'n\'', () => {
  const cases = {
    'Tomato Sauce With Bay Leaf And Butter': 'Tomato Sauce with Bay Leaf',
    'Mussels In Tomato Sauce With Fennel And Saffron Broth': 'Mussels in Tomato Sauce',
    // the series name goes before the source cut, and a "From" that's part of a name stays
    'Cooking From The Glossies: Zucchini Blossom Frittata': 'Zucchini Blossom Frittata',
    'Snapshots From Italy: Carrots In Marsala': 'Carrots in Marsala',
    'Fresh From The Garden Tuna Salad': 'Fresh From the Garden Tuna Salad',
    'Aromatic Cauliflower: Origins From The House Of Medici': 'Aromatic Cauliflower',
    // "Without" isn't "with"; "W." is
    'Penne Without The Vodka': 'Penne Without the Vodka',
    'Shanghai-Style Rice Cake W. Pickled Mustard Green': 'Shanghai-Style Rice Cake',
    'Slow Cooker Chicken Tinga Tacos': 'Chicken Tinga Tacos',
    'Sous Vide Connecticut-Style Lobster Rolls (With Lemon And Butter)': 'Connecticut-Style Lobster Rolls',
    'Deep Dish Pizza Chicago Style (Lou Malnatti\'S)': 'Deep Dish Pizza Chicago',
    'Chicken And Bok Choy Stir Fry': 'Bok Choy Stir Fry',
    'Carne Asada Dry Rub Mix': 'Carne Asada Dry Rub',
    'Instant Pot Creamy Tuscan Garlic Chicken': 'Creamy Tuscan Garlic Chicken',
    '30-Minute Lemon Garlic Butter Shrimp Pasta': 'Lemon Garlic Butter Shrimp',
    'Sheet Pan Chicken Fajitas With Peppers': 'Sheet Pan Chicken Fajitas',
    "Cluck 'N Moo Fajita Burger": "Cluck 'n' Moo Fajita Burger",
    "Smoky Mac 'N Cheese": "Smoky Mac 'n' Cheese",
    "Roasted Vegetable Mac 'N' Cheese": "Roasted Vegetable Mac 'n' Cheese",
    // quotes, a title's own "A", a dish word after a describing word
    "Gluten-Free Tortilla 'Crackers'": 'Gluten-Free Tortilla Crackers',
    'A Clockwork Orange': 'A Clockwork Orange',
    'Cook The Book: Spicy Coconut Curry Steamed Mussels With Mango Couscous': 'Coconut Curry Steamed Mussels',
    'Thanksgiving Leftovers: Sichuan-Style Hot And Numbing Sliced Turkey': 'Hot and Numbing Sliced Turkey',
    "Patricia Wells' Instant No-Knead Dough": 'Instant No-Knead Dough',
    "Helga'S Meatballs And Gravy With Carrot-Apple Mashed Potatoes From 'Marcus Off Duty'": "Helga's Meatballs and Gravy"
  };
  for (const [title, want] of Object.entries(cases)) assert.equal(shortTitle(title), want, title);
});

test('cleanTitle (fix round 1): a title all in quotes, a curly apostrophe before a space, a series name with "From"', () => {
  assert.equal(cleanTitle("Cook The Book: 'Roast Salmon With Fennel, Parsley And Tomato'"), 'Roast Salmon with Fennel, Parsley and Tomato');
  assert.equal(cleanTitle('“Thanksgiving Leftovers Mini Pot Pie Bites”'), 'Thanksgiving Leftovers Mini Pot Pie Bites');
  assert.equal(cleanTitle('Patricia Wells’ Instant No-Knead Dough'), "Patricia Wells' Instant No-Knead Dough");
  assert.equal(cleanTitle('Cooking From The Glossies: Zucchini Blossom Frittata'), 'Zucchini Blossom Frittata');
  assert.equal(cleanTitle('Aromatic Cauliflower: Origins From The House Of Medici'), 'Aromatic Cauliflower');
});

test('cleanTitle: the longer name for the dish panel, without series prefixes or attributions', () => {
  assert.equal(cleanTitle('Cook the Book: Eggs Poached in Tomato Sauce on Couscous'), 'Eggs Poached in Tomato Sauce on Couscous');
  assert.equal(cleanTitle('Healthy & Delicious: Scallion Scrambled Eggs With Cumin'), 'Scallion Scrambled Eggs with Cumin');
  assert.equal(cleanTitle('(Korean Squash, Sweet Potato, And Bean Porridge)'), 'Korean Squash, Sweet Potato, and Bean Porridge');
  assert.equal(cleanTitle("Carne Asada From Roy Choi'S 'L.A. Son'"), 'Carne Asada');
  assert.equal(cleanTitle("Don Ceviche (Sea Bass Ceviche) From 'Ceviche: Peruvian Kitchen'"), 'Don Ceviche (Sea Bass Ceviche)');
  assert.equal(cleanTitle('Farmers Wife Chicken & Dumplings:'), 'Farmers Wife Chicken & Dumplings');
  assert.equal(cleanTitle("The Apple Doesn'T Fall Far From The Lettuce Leaf Salad"), "The Apple Doesn't Fall Far From the Lettuce Leaf Salad");
  assert.equal(cleanTitle('Chicken Tikka Masala'), 'Chicken Tikka Masala');
  assert.equal(cleanTitle(null), '');
});

test('longName: the panel heading and the notes use the cleaned title; other fills their short name', () => {
  assert.equal(wv.longName(recipe('Sunday Brunch: Aguadito De Pollo')), 'Aguadito De Pollo');
  assert.equal(wv.longName({ type: 'out', label: 'Dinner out' }), 'Dinner out');
  assert.equal(wv.longName({ type: 'plate', items: [{ name: 'Hummus, commercial' }, { name: 'Carrots, baby, raw' }] }), 'Hummus and carrots');
  const before = recipe('Spicy Tomato Sauce With Lentils And Baked Eggs');
  const after = recipe('Cook the Book: Shakshuka');
  assert.equal(pv.afterNote('dislike', before, after), 'Noted: Spicy Tomato Sauce with Lentils and Baked Eggs won\'t be planned again. Swapped in Shakshuka.');
});


test('foodList: a plate lists plain food names (the ones the diagram labels use), a typed food its own', () => {
  const plate = { type: 'plate', items: [{ name: 'Hummus, commercial', grams: 45 }, { name: 'Carrots, baby, raw', grams: 75 }, { name: 'Seeds, pumpkin and squash seed kernels, roasted, without salt', grams: 10 }] };
  assert.deepEqual(pv.foodList(plate), [{ amount: '45 g', name: 'hummus' }, { amount: '75 g', name: 'carrots' }, { amount: '10 g', name: 'pumpkin seeds' }]);
  assert.deepEqual(pv.foodList({ type: 'food', name: 'Protein shake', servings: 2, serving: '1 bottle' }), [{ amount: '2 × 1 bottle', name: 'Protein shake' }]);
  const { plainFood } = require('../lib/pages/print');
  for (const s of month.plan.weeks.flatMap(w => w.slots)) for (const i of s.fill?.items || []) assert.equal(wv.plainFood(i.name), plainFood(i.name), i.name);
});


test('finishingLines: a time line, and how many prep plans are ready', () => {
  const line = 'Finishing the prep plans and writing the shopping list, usually 3 to 5 minutes.';
  assert.deepEqual(pv.finishingLines({}, 2), { line, word: 'Planning the prep for each week…' });
  assert.deepEqual(pv.finishingLines({ 0: 'ready', 1: 'running' }, 2), { line, word: 'Prep plans ready: 1 of 2 weeks.' });
  assert.deepEqual(pv.finishingLines({ 0: 'waiting', 1: 'running', 2: 'waiting', 3: 'waiting' }, 4), { line, word: 'Prep plans ready: 0 of 4 weeks.' });
  assert.deepEqual(pv.finishingLines({ 0: 'ready', 1: 'ready' }, 2), { line, word: 'All 2 prep plans are ready. Writing the shopping list…' });
  assert.deepEqual(pv.finishingLines({ 0: 'ready' }, 1), { line, word: 'The prep plan is ready. Writing the shopping list…' });
  // a failed one is tried again by the planner: not counted as ready
  assert.deepEqual(pv.finishingLines({ 0: 'ready', 1: 'failed' }, 2), { line, word: 'Prep plans ready: 1 of 2 weeks (1 being tried again).' });
});

test('fromStatus: every week approved and not done yet is the finishing wait (a reload during it)', () => {
  const s = { threadId: 'p', weeks: clone(month.plan.weeks.slice(0, 2)), approved: [0, 1], done: false, failed: false, waitingFor: null, prep: { 0: 'ready', 1: 'running' } };
  assert.equal(pv.fromStatus(s, 4).finishing, true);
  assert.equal(pv.fromStatus({ ...s, done: true }, 4).finishing, false);
  assert.equal(pv.fromStatus({ ...s, failed: true }, 4).finishing, false);
  assert.equal(pv.fromStatus({ ...s, approved: [0] }, 4).finishing, false);
  assert.equal(pv.fromStatus({ ...s, weeks: [], approved: [] }, 4).finishing, false);
});


test('kitchenTitle: "this month" only for a plan of four weeks or more', () => {
  assert.equal(pv.kitchenTitle(4), 'In your kitchen this month');
  assert.equal(pv.kitchenTitle(5), 'In your kitchen this month');
  assert.equal(pv.kitchenTitle(2), 'In your kitchen');
  assert.equal(pv.kitchenTitle(1), 'In your kitchen');
});


test('earlyPicks: meals already in a week that is still being filled (status weeks after a reload), and the trace picks', () => {
  const built = clone(month.plan.weeks[0]);
  const filling = clone(month.plan.weeks[1]);
  // half of week 2 is picked; a fixed meal is there from the start and isn't a pick
  filling.slots.forEach((s, i) => { if (!s.fixed && i % 2) s.fill = null; });
  const picked = filling.slots.filter(s => s.fill && !s.fixed && s.fill.type !== 'out');
  const fromTrace = { 'w2-dinner-9': { kind: 'dinner', fill: recipe('Traced Dish') }, [built.slots[0].id]: { kind: 'x', fill: recipe('Old') } };
  const out = pv.earlyPicks([built, filling, null], fromTrace);
  assert.deepEqual(out.filter(x => x.slotId !== 'w2-dinner-9').map(x => x.slotId).sort(), picked.map(s => s.id).sort());
  for (const x of out.filter(x => x.slotId !== 'w2-dinner-9')) assert.equal(x.fill, filling.slots.find(s => s.id === x.slotId).fill);
  // a trace pick for a slot not filled yet stays; one in a built week goes
  assert.ok(out.some(x => x.slotId === 'w2-dinner-9'));
  assert.ok(!out.some(x => x.slotId === built.slots[0].id));
  assert.deepEqual(pv.earlyPicks([], {}), []);
});


test('replyNote: what the reply changed in the week, or that nothing did', () => {
  const before = clone(month.plan.weeks[0]);
  assert.equal(pv.replyNote(before, clone(before)), 'Nothing in the week changed.');
  const after = clone(before);
  const lunch = after.slots.find(s => s.kind === 'lunch' && s.fill?.type === 'recipe');
  const was = wv.shortName(lunch.fill);
  lunch.fill = { ...lunch.fill, recipeId: 'new-one', title: 'Chicken-Avocado Soft Tacos' };
  const snack = after.slots.find(s => s.kind === 'snack' && s.fill?.macros);
  const kcal = Math.round(snack.fill.macros.kcal);
  snack.fill.macros.kcal = kcal + 28;
  assert.equal(pv.replyNote(before, after), `${pv.slotLabel(lunch)}: ${was} → Chicken-Avocado Soft Tacos; ${pv.slotLabel(snack)} is bigger (${kcal} → ${kcal + 28} cal).`);
  const tiny = clone(before);
  tiny.slots.find(s => s.id === snack.id).fill.macros.kcal += 3;
  assert.equal(pv.replyNote(before, tiny), 'Nothing in the week changed.');
  const many = clone(before);
  const recipes = many.slots.filter(s => s.fill?.type === 'recipe');
  recipes.forEach((s, i) => { s.fill = { ...s.fill, recipeId: `n${i}` }; });
  const note = pv.replyNote(before, many);
  assert.match(note, new RegExp(`and ${recipes.length - 3} more changes\\.$`));
  assert.equal(note.split('; ').length, 4);
  const smaller = clone(before);
  smaller.slots.find(s => s.id === snack.id).fill.macros.kcal = kcal - 40;
  assert.match(pv.replyNote(before, smaller), / is smaller \(\d+ → \d+ cal\)\.$/);
  assert.equal(pv.replyNote(null, after), null);
});


test('editNote: saving also replaces changes asked for in weeks not approved', () => {
  assert.equal(pv.editNote(0), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there.');
  assert.equal(pv.editNote(1), 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there. Week 1 stays as it is, approved with your earlier settings.');
});


test('print page: has an icon (no /favicon.ico 404), an existing drawing', () => {
  const html = renderPrint({ ...clone(month), approved: [0, 1, 2, 3] }, { sections: ['fridge'] });
  const m = /<link rel="icon" href="([^"]+)">/.exec(html);
  assert.ok(m, 'icon link');
  assert.ok(require('fs').existsSync(require('path').join(__dirname, '..', 'public', m[1])), m[1]);
});


test('fake planner: askChange makes a typed reply a change; the finishing wait lasts until the prep is ready', async () => {
  const { Command } = require('@langchain/langgraph');
  const { makeFakePlanner } = require('./helpers/fake-planner');
  const ID = '22222222-2222-4222-8222-222222222222';
  const fake = makeFakePlanner({ saved: { ...month, plan: { weeks: month.plan.weeks.slice(0, 1) } } });
  fake.set({ askChange: true });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: { ...month.profile, weeks: 1 } }, send);
  const before = clone((await fake.status(ID)).weeks[0]);
  const q = (await fake.status(ID)).waitingFor;
  await fake.run(ID, new Command({ resume: { text: 'A lighter lunch on Wednesday, please.' } }), send);
  const s = await fake.status(ID);
  assert.deepEqual([s.waitingFor.kind, s.waitingFor.week, s.approved], ['review', 0, []]);
  assert.notEqual(s.waitingFor.id, q.id);
  assert.match(pv.replyNote(before, s.weeks[0]), /lunch: .+ → .+; .+ snack is bigger \(\d+ → \d+ cal\)\.$/);
  // the approval: collect_prep waits for the prep job
  fake.set({ prepMs: 300 });
  const t0 = Date.now();
  await fake.run(ID, new Command({ resume: { text: 'Looks good, approve this week.' } }), send);
  assert.ok(Date.now() - t0 >= 250, 'waited for the prep');
  assert.equal((await fake.status(ID)).done, true);
});


test('weekWarnings hides "X isn\'t used this week"; anchorNotes says it plainly for How it decided', () => {
  const week = { index: 1, warnings: ['Sat is 36 g short on protein', "Red lentils isn't used this week", "Baby spinach isn't used this week"] };
  assert.deepEqual(pv.weekWarnings({ question: null }, week), ['Sat is 36 g short on protein']);
  assert.deepEqual(pv.anchorNotes({ question: null }, week), [
    'Planned around red lentils, but no meal this week uses them.',
    'Planned around baby spinach, but no meal this week uses it.'
  ]);
  const plan = { question: { kind: 'review', week: 1, warnings: ["Chickpeas isn't used this week", 'Tue is 120 cal over'] } };
  assert.deepEqual(pv.weekWarnings(plan, week), ['Tue is 120 cal over']);
  assert.deepEqual(pv.anchorNotes(plan, week), ['Planned around chickpeas, but no meal this week uses them.']);
  assert.deepEqual(pv.anchorNotes({}, null), []);
});

test('finishingLines: a failed prep plan is being tried again', () => {
  assert.equal(pv.finishingLines({ 0: 'ready', 1: 'failed' }, 2).word, 'Prep plans ready: 1 of 2 weeks (1 being tried again).');
});

test('shortTitle (LOOK1): a leading time and a sentence tail are dropped; both copies agree', () => {
  const cases = {
    'The Only Barbecue Sauce You Need For Pork, Beef, And Anything Else You Pull Off The Grill': 'Barbecue Sauce',
    '15 Minutes': '15 Minutes',
    '15 Minute Meal': '15 Minute Meal',
    'Quick 20-Minute Chicken Soup': 'Chicken Soup',
    'Five-Minute Tacos': 'Tacos',
    '30-Minute Chili': 'Chili',
    '15 Minute Tarragon Chicken': 'Tarragon Chicken',
    '48 Hour Sous Vide Short Ribs': 'Sous Vide Short Ribs',
    'An Easy Salmon Frittata You Can Make In 15 Minutes': 'An Easy Salmon Frittata',
    'Homemade Vegan Burgers That Don\'T Suck': 'Homemade Vegan Burgers',
    'Cheese Lasagna That Meat-Lovers Will Love': 'Cheese Lasagna',
    'Refried Beans Your Way': 'Refried Beans',
    // a cut that would leave a bare or stray name is not made
    'The Only Bikini We Care About Is The Bikini Sandwich': 'Bikini Sandwich',
    'How To Drink Your Way To A Better Night\'S Sleep': 'Better Night\'s Sleep',
    'Easy 30-Minute Red Lentil Soup With Curry Yogurt': 'Red Lentil Soup',
    'Healthy & Delicious: 30-Minute Chicken Tagine': 'Chicken Tagine',
    'The Best Roast Chicken Recipe? Who Wants To Try It With Me?': 'Roast Chicken',
    '30-Minute Pasta And Kidney Bean Soup (Pasta E Fagioli)': 'Pasta and Kidney Bean Soup',
    '30-Minute Lemon Garlic Butter Shrimp Pasta': 'Lemon Garlic Butter Shrimp'
  };
  for (const [title, want] of Object.entries(cases)) {
    assert.equal(shortTitle(title), want, title);
    assert.equal(wv.shortName(recipe(title)), want, title);
    assert.equal(shortDish(recipe(title)), want, title);
  }
});
