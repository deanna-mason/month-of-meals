// intake-model settings -> the profile the API takes, and back, through the real normalizeProfile.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { normalizeProfile } = require('../lib/plan/profile');
const { OPTIONAL_EQUIPMENT } = require('../lib/plan/retrieve');
const { suggestProtein } = require('../lib/plan/targets');
const model = require('../public/intake-model');
const { serverText } = require('../public/plan-view');

const { defaults, toProfile, fromProfile, stepForError } = model;

function typedOnly() {
  const s = defaults();
  s.targets = { kcal: '1,800', protein: '120' };
  return s;
}
function workedOut() {
  const s = defaults();
  s.mode = 'work';
  s.about = { ...s.about, sex: 'male', age: '38', weightLb: '182', heightFt: '5', heightIn: '11', activity: 'moderate', goal: 'gain' };
  return s;
}
function everything() {
  const s = typedOnly();
  s.allergies = ['peanut', 'sesame'];
  s.dislikes = ['cilantro', 'olives'];
  s.likes = ['salmon'];
  s.moreOf = ['beans'];
  s.lessOf = ['pasta'];
  s.pantry = [{ text: 'frozen spinach', fdcId: 168463, name: 'Spinach, frozen' }, { text: 'rice' }];
  s.myFoods = [
    { name: 'Oikos Triple Zero', serving: '1 cup', kcal: 100, protein: 15, sodium: 60, use: { as: 'meal', kinds: ['lunch'], days: ['Mon', 'Tue'] }, have: true },
    { name: 'Protein bar', serving: '1 bar', kcal: 200, protein: 20, sodium: 150, use: { as: 'snack' } },
    { name: 'Frozen burrito', kcal: 350, protein: 14, sodium: 700, use: { as: 'swap', kinds: ['dinner'] } }
  ];
  s.fixedMeals = [{ kind: 'dinner', days: ['Sat'], what: { type: 'out', label: 'Pizza night', kcal: 900, protein: 35, sodium: 1800 } }];
  s.sodium = { mode: 'doctor', mg: '1,500' };
  s.shortList = true;
  s.weeks = 2;
  model.setMealChoice(s, 'breakfast', 'none');
  model.setMealChoice(s, 'lunch', '3-4');
  s.effort = { breakfast: 'any', lunch: 'little', dinner: 'none' };
  s.prepDays = ['Sun'];
  s.prepMinutes = 90;
  s.equipment = ['oven', 'air-fryer'];
  Object.assign(s, model.cuisineChoice(model.CUISINE_PILLS.filter(p => p.label !== 'Thai').map(p => p.label), []));
  return s;
}

const FIXTURES = {
  'defaults with only calories typed': () => { const s = defaults(); s.targets.kcal = '1800'; return s; },
  'typed targets only': typedOnly,
  'work it out only': workedOut,
  'everything filled': everything
};
const savedProfiles = () => {
  const dir = path.join(__dirname, 'fixtures', 'profiles');
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => [f, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))]);
};

test('every settings fixture normalizes', () => {
  for (const [name, make] of Object.entries(FIXTURES)) {
    assert.doesNotThrow(() => normalizeProfile(toProfile(make())), name);
  }
  const n = normalizeProfile(toProfile(everything()));
  assert.equal(n.overrides.kcal, 1800);
  assert.deepEqual(n.sodium, { mode: 'doctor', mg: 1500 });
  assert.equal(n.weeks, 2);
  assert.deepEqual(n.meals, ['lunch', 'snack', 'dinner']);
  assert.equal(n.repeat.lunch, 'halves');
  assert.deepEqual(n.cuisines, []);
  assert.deepEqual(n.avoidCuisines, ['thai', 'thai-inspired', 'thai-american']);
  assert.equal(n.fixedMeals.find(f => f.what.type === 'out').what.sodium, 1800);
});

test('defaults alone have no targets: the server would ask for them on the Targets step', () => {
  assert.throws(() => normalizeProfile(toProfile(defaults())));
  assert.equal(stepForError('about: Give your calories, or your age, height and weight'), 'targets');
  const s = defaults();
  assert.equal(s.prepMinutes, 180);
  assert.equal(s.sodium.mode, 'reasonable');
  assert.equal(s.mode, 'typed');
});

test('round trip', () => {
  const cases = [
    ...Object.entries(FIXTURES).map(([name, make]) => [name, normalizeProfile(toProfile(make()))]),
    ...savedProfiles().map(([name, p]) => [name, normalizeProfile(p)])
  ];
  for (const [name, n] of cases) {
    assert.deepEqual(normalizeProfile(toProfile(fromProfile(n))), n, name);
  }
  for (const [name, p] of savedProfiles()) {
    assert.deepEqual(normalizeProfile(toProfile(fromProfile(p))), normalizeProfile(p), `${name} raw`);
  }
});

test('carried fields survive', () => {
  for (const [name, p] of savedProfiles()) {
    const raw = { ...p, healthNotes: 'Blood pressure is fine; I walk a lot', foodsToInclude: [{ text: 'greek yogurt', fdcId: 170894, name: 'Yogurt, Greek' }, { text: 'lentils' }] };
    const back = normalizeProfile(toProfile(fromProfile(normalizeProfile(raw))));
    assert.equal(back.healthNotes, raw.healthNotes, name);
    assert.deepEqual(back.foodsToInclude, normalizeProfile(raw).foodsToInclude, name);
    assert.equal(back.sodium.mode, normalizeProfile(raw).sodium.mode, name);
  }
  const s = fromProfile(normalizeProfile({ ...toProfile(typedOnly()), healthNotes: 'low salt please' }));
  assert.equal(s.carried.healthNotes, 'low salt please');
  // sodium is always sent, so the notes never preset it
  assert.equal(toProfile(s).sodium.mode, 'reasonable');
});

test('dislikes made during the run are merged', () => {
  const p = normalizeProfile({ ...toProfile(typedOnly()), dislikedRecipes: [{ recipeId: 'r-old', title: 'Old soup' }] });
  const x = { recipeId: 'r-new', title: 'New stew' };
  const s = fromProfile(p, { recipes: [x, { recipeId: 'r-old', title: 'Old soup' }], foods: [{ key: 'food:f-bar', name: 'Bar' }] });
  assert.deepEqual(s.dislikedRecipes.map(r => r.recipeId), ['r-old', 'r-new']);
  assert.deepEqual(s.dislikedFoods.map(f => f.key), ['food:f-bar']);
  const n = normalizeProfile(toProfile(s));
  assert.ok(n.dislikedRecipes.some(r => r.recipeId === 'r-new' && r.title === 'New stew'));
});

test('Don\'t plan removes the meal', () => {
  const s = typedOnly();
  model.setMealChoice(s, 'breakfast', 'none');
  assert.equal(model.mealChoice(s, 'breakfast'), 'none');
  assert.ok(!toProfile(s).meals.includes('breakfast'));
  assert.deepEqual(model.effortMeals(s), ['lunch', 'dinner']);
  model.setMealChoice(s, 'breakfast', 'week');
  assert.ok(toProfile(s).meals.includes('breakfast'));
  assert.equal(toProfile(s).repeat.breakfast, 'week');
  assert.deepEqual(model.effortMeals(s), ['breakfast', 'lunch', 'dinner']);
});

test('the last planned meal and the last prep day stay', () => {
  const s = typedOnly();
  for (const m of ['breakfast', 'lunch', 'snack']) model.setMealChoice(s, m, 'none');
  assert.equal(model.canDropMeal(s, 'dinner'), false);
  assert.equal(model.setMealChoice(s, 'dinner', 'none'), false);
  assert.deepEqual(toProfile(s).meals, ['dinner']);
  s.prepDays = ['Wed'];
  assert.equal(model.canUntickPrepDay(s, 'Wed'), false);
  assert.equal(model.canUntickPrepDay(s, 'Sun'), true);
});

test('stepForError maps zod paths', () => {
  assert.equal(stepForError('about.age: Too small: expected number to be >=18'), 'work-1');
  assert.equal(stepForError('about.activity: Invalid option'), 'work-2');
  assert.equal(stepForError('about.goal: Invalid option'), 'work-2');
  assert.equal(stepForError('myFoods.0.sodium: Give the sodium for Bar: you have a sodium limit'), 'have');
  assert.equal(stepForError('fixedMeals.0.days: Two fixed meals on Mon dinner'), 'week');
  assert.equal(stepForError('overrides.kcal: Too big: expected number to be <=6000'), 'targets');
  const map = {
    allergies: 'avoid', dislikes: 'avoid', dislikedRecipes: 'avoid', dislikedFoods: 'avoid',
    pantry: 'have', myFoods: 'have', foodsToInclude: 'have',
    weeks: 'week', meals: 'week', repeat: 'week', fixedMeals: 'week',
    effort: 'cooking', prepDays: 'cooking', prepMinutes: 'cooking', equipment: 'cooking',
    likes: 'taste', moreOf: 'taste', lessOf: 'taste', cuisines: 'taste', avoidCuisines: 'taste',
    sodium: 'health', shortList: 'health', healthNotes: 'health'
  };
  for (const [key, step] of Object.entries(map)) assert.equal(stepForError(`${key}.0: bad`), step, key);
  assert.equal(stepForError('something: else'), 'targets');
  assert.equal(stepForError('profile: bad'), 'targets');
  assert.equal(stepForError(''), 'targets');
});

test('protein blank is not sent', () => {
  const s = typedOnly();
  s.targets.protein = '';
  const p = toProfile(s);
  assert.deepEqual(p.overrides, { kcal: 1800 });
  assert.ok(!('about' in p), 'no about key on the typed path');
  assert.equal(model.suggestedProtein('1,800'), suggestProtein(1800));
  assert.equal(model.suggestedProtein(''), null);
});

test('numbers: commas stripped, sent as integers, ranges checked before Next', () => {
  assert.equal(model.toNumber('1,500'), 1500);
  assert.equal(model.toNumber(' 165.6 '), 166);
  assert.equal(model.toNumber(''), null);
  assert.equal(model.toNumber('abc'), NaN);
  const s = typedOnly();
  assert.deepEqual(model.checkTargets(s), {});
  s.targets = { kcal: '900', protein: '500' };
  assert.deepEqual(Object.keys(model.checkTargets(s)).sort(), ['kcal', 'protein']);
  s.targets = { kcal: '', protein: '' };
  assert.ok(model.checkTargets(s).kcal);
  const w = workedOut();
  assert.deepEqual(model.checkAbout(w), {});
  w.about = { ...w.about, age: '17', weightLb: '70', heightFt: '3', heightIn: '2' };
  assert.deepEqual(Object.keys(model.checkAbout(w)).sort(), ['age', 'height', 'weight']);
  // inches are 0 to 11
  const w2 = workedOut();
  w2.about.heightIn = '12';
  assert.deepEqual(Object.keys(model.checkAbout(w2)), ['height']);
  w2.about.heightIn = '0';
  assert.deepEqual(model.checkAbout(w2), {});
  w2.about.heightIn = '';
  assert.deepEqual(model.checkAbout(w2), {});
  assert.ok(model.checkSodium({ sodium: { mode: 'doctor', mg: '400' } }).mg);
  assert.deepEqual(model.checkSodium({ sodium: { mode: 'reasonable', mg: '400' } }), {});
});

test('a box that isn\'t a number is left out, so the server asks for it instead of failing on NaN', () => {
  const s = typedOnly();
  s.targets = { kcal: '1800', protein: 'lots' };
  s.sodium = { mode: 'doctor', mg: 'abc' };
  const p = toProfile(s);
  assert.deepEqual(p.overrides, { kcal: 1800 });
  assert.deepEqual(p.sodium, { mode: 'doctor' });
  assert.ok(!JSON.stringify(p).includes('null'));
  s.targets.kcal = 'x';
  assert.deepEqual(toProfile(s).overrides, {});
});

test('missingSodium names typed foods without sodium in doctor mode', () => {
  const s = everything();
  s.myFoods = [{ name: 'Bar', kcal: 1, protein: 1, use: { as: 'snack' } }, { name: 'Soup', kcal: 1, protein: 1, sodium: 10, use: { as: 'snack' } }];
  assert.deepEqual(model.missingSodium(s), [0]);
  s.sodium.mode = 'reasonable';
  assert.deepEqual(model.missingSodium(s), []);
});

test('a fixed food meal is not copied from the profile (the server makes it from myFoods)', () => {
  const n = normalizeProfile(toProfile(everything()));
  assert.ok(n.fixedMeals.some(f => f.what.type === 'food'));
  assert.ok(fromProfile(n).fixedMeals.every(f => f.what.type !== 'food'));
});

test('pill lists', () => {
  assert.deepEqual(model.TOOL_PILLS.map(p => p.value), OPTIONAL_EQUIPMENT);
  assert.deepEqual(model.TOOL_PILLS.map(p => p.label), ['Oven', 'Grill', 'Slow cooker', 'Instant Pot', 'Air fryer']);
  assert.deepEqual(model.SODIUM_PILLS.map(p => p.value), ['none', 'reasonable', 'doctor']);
  assert.deepEqual(model.ACTIVITY_PILLS.map(p => p.value), ['sedentary', 'light', 'moderate', 'active']);
  assert.deepEqual(model.GOAL_PILLS.map(p => p.value), ['lose', 'keep', 'gain']);
  assert.deepEqual(model.PREP_MINUTES.map(p => p.value), [30, 60, 90, 180]);
  assert.deepEqual(model.REPEAT_CHOICES.map(p => [p.value, p.repeat]), [['never', 'daily'], ['2', 'pairs'], ['3-4', 'halves'], ['week', 'week'], ['none', null]]);
  assert.deepEqual(model.CUISINE_PILLS.map(p => p.label), ['American', 'Italian', 'French', 'Mexican', 'Mediterranean', 'Chinese', 'Indian', 'Middle Eastern', 'Thai', 'Japanese', 'Spanish', 'Greek', 'Cajun and Creole', 'Vietnamese', 'Korean', 'Moroccan', 'Caribbean']);
  // no stored value is under two pills, and "american" never hides another country's American variant
  const all = model.CUISINE_PILLS.flatMap(p => p.values);
  assert.equal(new Set(all).size, all.length);
  assert.ok(!model.CUISINE_PILLS.find(p => p.label === 'American').values.includes('italian-american'));
  assert.ok(model.CUISINE_PILLS.find(p => p.label === 'Mexican').values.includes('tex-mex'));
  assert.ok(model.CUISINE_PILLS.find(p => p.label === 'Italian').values.includes('italian-american'));
});

test('cuisine choice: All, unticked, and + Other', () => {
  const labels = model.CUISINE_PILLS.map(p => p.label);
  assert.deepEqual(model.cuisineChoice(labels, []), { cuisines: [], avoidCuisines: [] });
  assert.deepEqual(model.cuisineChoice([], []), { cuisines: [], avoidCuisines: [] });
  const noThai = labels.filter(l => l !== 'Thai');
  assert.deepEqual(model.cuisineChoice(noThai, []), { cuisines: [], avoidCuisines: ['thai', 'thai-inspired', 'thai-american'] });
  const noMexican = model.cuisineChoice(labels.filter(l => l !== 'Mexican'), []);
  assert.deepEqual(noMexican.avoidCuisines, model.CUISINE_PILLS.find(p => p.label === 'Mexican').values);
  const other = model.cuisineChoice(noThai, ['Peruvian']);
  assert.deepEqual(other.avoidCuisines, ['thai', 'thai-inspired', 'thai-american']);
  // one value per ticked pill (its first): the themes come from this list, and variants would crowd it
  assert.deepEqual(other.cuisines, [...model.CUISINE_PILLS.filter(p => p.label !== 'Thai').map(p => p.values[0]), 'peruvian']);
  assert.ok(other.cuisines.includes('mexican') && !other.cuisines.includes('tex-mex'));
  assert.deepEqual(model.cuisineTicks(other), { ticked: noThai, other: ['peruvian'] });
  assert.deepEqual(model.cuisineTicks({ cuisines: [], avoidCuisines: [] }), { ticked: labels, other: [] });
  assert.deepEqual(model.cuisineTicks({ cuisines: [], avoidCuisines: ['thai', 'thai-inspired', 'thai-american'] }), { ticked: noThai, other: [] });
});

const RECIPES = path.join(__dirname, '..', 'data', 'recipes.json');
test('every cuisine pill value is a cuisine in the recipes', { skip: !fs.existsSync(RECIPES) && 'data/recipes.json is not here' }, () => {
  const have = new Set(JSON.parse(fs.readFileSync(RECIPES, 'utf8')).map(r => r.cuisine));
  for (const p of model.CUISINE_PILLS) for (const v of p.values) assert.ok(have.has(v), `${p.label}: ${v}`);
});

test('errorText: a server line a person can read, with cal for kcal', () => {
  assert.equal(model.errorText('about.age: Too small: expected number to be >=18'), 'Age: that\'s too small.');
  assert.equal(model.errorText('overrides.kcal: Too big: expected number to be <=6000'), 'Calories: that\'s too big.');
  assert.equal(serverText('Over by 200 kcal (kcal)'), 'Over by 200 cal (cal)');
  assert.equal(serverText(null), '');
});

// ---------- Foods you don't eat, Foods you have ----------

test('missingSodium lists only typed foods without sodium, and only with a doctor\'s limit', () => {
  const s = defaults();
  s.myFoods = [
    { name: 'Bar', kcal: 1, protein: 1, use: { as: 'snack' } },
    { name: 'Blank', kcal: 1, protein: 1, sodium: '', use: { as: 'snack' } },
    { name: 'Zero', kcal: 1, protein: 1, sodium: 0, use: { as: 'snack' } }
  ];
  for (const mode of ['none', 'reasonable']) { s.sodium.mode = mode; assert.deepEqual(model.missingSodium(s), []); }
  s.sodium.mode = 'doctor';
  // 0 mg is a real number, not missing; the foods are named by their place on the list (two can share a name)
  assert.deepEqual(model.missingSodium(s), [0, 1]);
  s.myFoods[2].name = 'Bar';
  assert.deepEqual(model.missingSodium(s), [0, 1]);
});

test('every allergy pill is a word lib/plan/allergens.js expands (a key or an alias)', () => {
  const { EXPANSIONS, expandAllergy } = require('../lib/plan/allergens');
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'plan', 'allergens.js'), 'utf8');
  const aliases = Object.keys(eval(`(${/const ALIASES = (\{[^}]*\})/.exec(src)[1]})`));
  assert.deepEqual(model.ALLERGY_PILLS.map(p => p.value), ['peanut', 'tree nut', 'shellfish', 'fish', 'dairy', 'egg', 'gluten', 'soy', 'sesame']);
  assert.deepEqual(model.ALLERGY_PILLS.map(p => p.label), ['Peanuts', 'Tree nuts', 'Shellfish', 'Fish', 'Dairy', 'Eggs', 'Gluten', 'Soy', 'Sesame']);
  for (const { value } of model.ALLERGY_PILLS) {
    assert.ok(value in EXPANSIONS || aliases.includes(value), value);
    assert.deepEqual(expandAllergy(value).slice(1), EXPANSIONS[value]);
  }
});

test('splitWords: comma or Enter separated, trimmed, lowercased, no repeats', () => {
  assert.deepEqual(model.splitWords(' Cilantro, olives ,,cilantro '), ['cilantro', 'olives']);
  assert.deepEqual(model.splitWords(''), []);
  assert.equal(model.splitWords('x'.repeat(100))[0].length, 80);
});

test('unknownFoodNote says the word is in no recipe, with the suggestion when there is one', () => {
  assert.equal(model.unknownFoodNote('brocoli', 'broccoli'), 'We don\'t see \'brocoli\' in any recipe, so it wouldn\'t change your plan. Did you mean broccoli?');
  assert.equal(model.unknownFoodNote('zzzz', null), 'We don\'t see \'zzzz\' in any recipe, so it wouldn\'t change your plan.');
});

test('the food check on the real known-foods list: brocoli suggests broccoli, broccoli is known', () => {
  const { checkFood } = require('../public/food-check');
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'known-foods.json'), 'utf8'));
  assert.deepEqual(checkFood('brocoli', data), { known: false, suggestion: 'broccoli' });
  assert.equal(checkFood('broccoli', data).known, true);
});

test('dislikedDishes lists recipes then other dishes; removeDislikedDish takes one off', () => {
  const s = defaults();
  assert.deepEqual(model.dislikedDishes(s), []);
  s.dislikedRecipes = [{ recipeId: 'r1', title: 'Beef stew' }, { recipeId: 'r2', title: '' }];
  s.dislikedFoods = [{ key: 'food:f-bar', name: 'Protein bar' }];
  assert.deepEqual(model.dislikedDishes(s), ['Beef stew', 'A recipe', 'Protein bar']);
  model.removeDislikedDish(s, 2);
  assert.deepEqual(s.dislikedFoods, []);
  model.removeDislikedDish(s, 0);
  assert.deepEqual(s.dislikedRecipes.map(r => r.recipeId), ['r2']);
  assert.deepEqual(normalizeProfile(toProfile({ ...s, targets: { kcal: '1800', protein: '' } })).dislikedRecipes.map(r => r.recipeId), ['r2']);
});

test('pantry: new words only, and how each pill reads while it is checked and after', () => {
  const list = [{ text: 'Frozen spinach', fdcId: 1, name: 'Spinach, frozen' }];
  assert.deepEqual(model.newPantryWords('frozen spinach, brown rice, Brown rice', list), ['brown rice']);
  assert.equal(model.newPantryWords(Array.from({ length: 40 }, (_, i) => `food ${i}`).join(','), []).length, 30);
  assert.equal(model.pantryText({ text: 'black beans' }, true), 'black beans · checking…');
  assert.equal(model.pantryText({ text: 'frozen spinach', fdcId: 168463, name: 'Spinach, frozen, chopped or leaf, unprepared' }), 'frozen spinach → Spinach, frozen, chopped or leaf');
  assert.equal(model.pantryText({ text: 'zzz', fdcId: null, name: null }), 'zzz · no match, so it won\'t count as a food you have');
  assert.equal(model.pantryText({ text: 'kale' }), 'kale');
});

test('applyPantryMatches swaps each entry for its match where it still is; a failed lookup keeps the words', () => {
  const a = { text: 'frozen spinach' }, b = { text: 'kale' }, c = { text: 'rice' };
  const list = [a, b, c];
  list.splice(1, 1); // kale removed while it was checked
  model.applyPantryMatches(list, [a, b, c], [{ text: 'frozen spinach', fdcId: 5, name: 'Spinach, frozen' }, { text: 'kale', fdcId: 6, name: 'Kale' }, { text: 'rice', fdcId: null, name: null }]);
  assert.deepEqual(list, [{ text: 'frozen spinach', fdcId: 5, name: 'Spinach, frozen' }, { text: 'rice', fdcId: null, name: null }]);
  const d = { text: 'oats' };
  const list2 = [d];
  model.applyPantryMatches(list2, [d], null);
  assert.deepEqual(list2, [{ text: 'oats' }]);
  const s = typedOnly();
  s.pantry = [...list, ...list2];
  assert.equal(normalizeProfile(toProfile(s)).pantry.length, 3);
});

test('myFoodLine: serving, cal, protein, and sodium only with a doctor\'s limit ("not given" when missing)', () => {
  const s = defaults();
  const f = { name: 'Oikos', serving: '1 cup', kcal: 100, protein: 15, use: { as: 'snack' } };
  assert.equal(model.myFoodLine(f, s), '1 cup · 100 cal · 15 g protein');
  s.sodium.mode = 'doctor';
  assert.equal(model.myFoodLine(f, s), '1 cup · 100 cal · 15 g protein · sodium not given');
  assert.equal(model.myFoodLine({ ...f, sodium: 1200 }, s), '1 cup · 100 cal · 15 g protein · 1,200 mg sodium');
  assert.equal(model.myFoodLine({ ...f, serving: '' }, s).split(' · ')[0], '1 serving');
  assert.ok(!/kcal/.test(model.myFoodLine(f, s)));
});

test('useText says how a typed food is used', () => {
  assert.equal(model.useText({ as: 'snack' }), 'A snack');
  assert.equal(model.useText({ as: 'meal', kinds: ['lunch'], days: ['Fri'] }), 'Lunch on Fri');
  assert.equal(model.useText({ as: 'meal', kinds: ['breakfast'], days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] }), 'Breakfast on Mon, Tue, Wed, Thu, Fri');
  assert.equal(model.useText({ as: 'meal', kinds: ['dinner'], days: model.DAYS }), 'Dinner every day');
  assert.equal(model.useText({ as: 'swap', kinds: ['lunch', 'dinner'] }), 'A swap for lunch or dinner');
  assert.equal(model.useText({ as: 'swap', kinds: ['breakfast', 'lunch', 'dinner'] }), 'A swap for breakfast, lunch or dinner');
});

test('makeMyFood checks the form and builds a food the server takes', () => {
  const s = typedOnly();
  const draft = { name: ' Oikos ', serving: '1 cup', kcal: '100', protein: '15', sodium: '', as: 'meal', kind: 'lunch', days: ['Tue', 'Mon'], swapKinds: [], have: false };
  const ok = model.makeMyFood(s, draft);
  assert.equal(ok.error, null);
  assert.deepEqual(ok.food, { name: 'Oikos', serving: '1 cup', kcal: 100, protein: 15, use: { as: 'meal', kinds: ['lunch'], days: ['Mon', 'Tue'] }, have: false });
  s.myFoods.push(ok.food);
  assert.equal(normalizeProfile(toProfile(s)).myFoods.length, 1);

  const bad = patch => model.makeMyFood(s, { ...draft, ...patch }).error;
  assert.equal(bad({ name: ' ' }), 'Say what the food is.');
  assert.equal(bad({ kcal: '' }), 'Give its calories and protein per serving.');
  assert.equal(bad({ protein: 'lots' }), 'Give its calories and protein per serving.');
  assert.equal(bad({ kcal: '4000' }), 'Calories go from 0 to 3,000 a serving.');
  assert.equal(bad({ days: [] }), 'Pick at least one day.');
  assert.equal(bad({}), 'Mon lunch already has a fixed meal.');
  // editing that same food (index 0) doesn't clash with itself
  assert.equal(model.makeMyFood(s, draft, 0).error, null);
  s.fixedMeals = [{ kind: 'dinner', days: ['Sat'], what: { type: 'out' } }];
  assert.equal(bad({ kind: 'dinner', days: ['Sat'] }), 'Sat dinner already has a fixed meal.');
  assert.equal(bad({ as: 'swap', swapKinds: [] }), 'Tick the meals it can swap into.');
  assert.deepEqual(model.makeMyFood(s, { ...draft, as: 'swap', swapKinds: ['dinner', 'lunch'] }).food.use, { as: 'swap', kinds: ['lunch', 'dinner'] });
  assert.deepEqual(model.makeMyFood(s, { ...draft, as: 'snack', have: true }).food.use, { as: 'snack' });

  // a doctor's limit: sodium is needed (0 is fine)
  s.sodium.mode = 'doctor';
  assert.equal(bad({ as: 'snack' }), 'Give the sodium for Oikos: you have a sodium limit.');
  assert.equal(model.makeMyFood(s, { ...draft, as: 'snack', sodium: '0' }).food.sodium, 0);
  assert.equal(model.makeMyFood(s, { ...draft, as: 'snack', sodium: '1,200' }).food.sodium, 1200);
  s.sodium.mode = 'reasonable';
  assert.equal(model.makeMyFood(s, { ...draft, as: 'snack', sodium: '90' }).food.sodium, 90);
});

test('myFoodDraft turns a saved food back into the form', () => {
  const d = model.myFoodDraft({ name: 'Oikos', serving: '1 cup', kcal: 100, protein: 15, sodium: 0, use: { as: 'swap', kinds: ['lunch'] }, have: true });
  assert.deepEqual(d, { name: 'Oikos', serving: '1 cup', kcal: '100', protein: '15', sodium: '0', as: 'swap', kind: 'lunch', days: [], swapKinds: ['lunch'], have: true });
  const blank = model.myFoodDraft(null, defaults());
  assert.equal(blank.as, 'snack');
  assert.equal(blank.kind, 'breakfast');
});


test('editing a ready-made food keeps its id (swaps and plan fills point at it); a new food has none', () => {
  const s = typedOnly();
  s.myFoods = [{ id: 'f-oikos', name: 'Oikos', serving: '1 cup', kcal: 100, protein: 15, use: { as: 'swap', kinds: ['lunch'] }, have: false }];
  const d = model.myFoodDraft(s.myFoods[0], s);
  assert.equal(d.id, 'f-oikos');
  d.name = 'Oikos Triple Zero';
  const { food, error } = model.makeMyFood(s, d, 0);
  assert.equal(error, null);
  assert.equal(food.id, 'f-oikos');
  s.myFoods[0] = food;
  assert.equal(normalizeProfile(toProfile(s)).myFoods[0].id, 'f-oikos');
  const fresh = model.makeMyFood(s, { ...model.myFoodDraft(null, s), name: 'Bar', kcal: '200', protein: '20' });
  assert.equal(fresh.error, null);
  assert.ok(!('id' in fresh.food));
});

test('with snacks not planned a new food starts on a meal, and can\'t be saved as a snack', () => {
  const s = typedOnly();
  assert.equal(model.myFoodDraft(null, s).as, 'snack');
  model.setMealChoice(s, 'snack', 'none');
  const d = model.myFoodDraft(null, s);
  assert.equal(d.as, 'meal');
  const r = model.makeMyFood(s, { ...d, name: 'Bar', kcal: '200', protein: '20', as: 'snack' });
  assert.equal(r.error, 'Snacks aren\'t planned, so it can\'t be a snack. Pick how it\'s used.');
  model.setMealChoice(s, 'lunch', 'none');
  assert.equal(model.makeMyFood(s, { ...d, name: 'Bar', kcal: '200', protein: '20', as: 'meal', kind: 'lunch', days: ['Mon'] }).error, 'Lunch isn\'t planned, so pick another meal.');
});

test('useProblem: a food used as a meal or snack that is no longer planned', () => {
  const s = typedOnly();
  const lunch = { name: 'Burrito', kcal: 400, protein: 20, use: { as: 'meal', kinds: ['lunch'], days: ['Fri'] } };
  const snack = { name: 'Bar', kcal: 200, protein: 20, use: { as: 'snack' } };
  const swap = { name: 'Soup', kcal: 200, protein: 20, use: { as: 'swap', kinds: ['lunch', 'dinner'] } };
  assert.equal(model.useProblem(lunch, s), null);
  model.setMealChoice(s, 'lunch', 'none');
  model.setMealChoice(s, 'snack', 'none');
  assert.equal(model.useProblem(lunch, s), 'Lunch isn\'t planned — pick how it\'s used');
  assert.equal(model.useProblem(snack, s), 'Snacks aren\'t planned — pick how it\'s used');
  assert.equal(model.useProblem(swap, s), null);
  model.setMealChoice(s, 'breakfast', 'none');
  s.meals = ['breakfast'];
  assert.equal(model.useProblem(swap, s), 'Lunch and dinner aren\'t planned — pick how it\'s used');
});

test('kept words ("Keep it anyway") stay in the draft only, never in the profile', () => {
  const s = typedOnly();
  assert.deepEqual(s.keptWords, []);
  s.keptWords = ['qqqq'];
  assert.ok(!('keptWords' in toProfile(s)));
});

// ---------- Your week, Cooking, Taste, Health and shopping ----------

test('Plan for: 1 to 4 weeks; in edit mode the weeks already approved can\'t be planned away', () => {
  assert.deepEqual(model.weekPills().map(p => [p.label, p.value, p.disabled]), [['1 week', 1, false], ['2 weeks', 2, false], ['3 weeks', 3, false], ['4 weeks', 4, false]]);
  // two weeks approved: a 1-week plan would lose one of them
  assert.deepEqual(model.weekPills(2).map(p => p.disabled), [true, false, false, false]);
  assert.deepEqual(model.weekPills(4).map(p => p.disabled), [true, true, true, false]);
});

test('snacks: Plan snacks / Don\'t plan takes snack out of meals and back', () => {
  const s = typedOnly();
  assert.equal(model.mealChoice(s, 'snack'), 'plan');
  assert.equal(model.chooseMeal(s, 'snack', 'none').ok, true);
  assert.equal(model.mealChoice(s, 'snack'), 'none');
  assert.deepEqual(toProfile(s).meals, ['breakfast', 'lunch', 'dinner']);
  assert.deepEqual(normalizeProfile(toProfile(s)).meals, ['breakfast', 'lunch', 'dinner']);
  model.chooseMeal(s, 'snack', 'plan');
  assert.deepEqual(toProfile(s).meals, ['breakfast', 'lunch', 'snack', 'dinner']);
});

test('a meal out from the "+ Add one" box: defaults, label, sodium only with a doctor\'s limit', () => {
  const s = typedOnly();
  const d = model.fixedMealDraft(s);
  assert.deepEqual(d, { days: [], kind: 'dinner', label: '', kcal: '650', protein: '30', sodium: '1,500' });
  assert.equal(model.makeFixedMeal(s, d).error, 'Pick at least one day.');
  d.days = ['Sat', 'Fri'];
  const { fixed, error } = model.makeFixedMeal(s, d);
  assert.equal(error, null);
  // days in week order; the label defaults to "Dinner out"; no sodium without a doctor's limit
  assert.deepEqual(fixed, { kind: 'dinner', days: ['Fri', 'Sat'], what: { type: 'out', label: 'Dinner out', kcal: 650, protein: 30 } });
  assert.equal(model.fixedMealText(fixed), 'Fri and Sat dinner out');
  s.fixedMeals.push(fixed);
  const lunch = model.makeFixedMeal(s, { ...model.fixedMealDraft(s), kind: 'lunch', days: ['Wed'], label: '  Team lunch at Rosa\'s ', kcal: '1,100', protein: '' });
  assert.equal(lunch.error, null);
  assert.deepEqual(lunch.fixed.what, { type: 'out', label: 'Team lunch at Rosa\'s', kcal: 1100, protein: 30 });
  assert.equal(model.fixedMealText(lunch.fixed), 'Wed lunch: Team lunch at Rosa\'s');
  assert.equal(model.fixedMealText({ kind: 'dinner', days: ['Sat'], what: { type: 'out' } }), 'Sat dinner out');
  assert.equal(model.fixedMealText({ kind: 'lunch', days: ['Mon', 'Wed', 'Fri'], what: { type: 'out', label: 'Lunch out' } }), 'Mon, Wed and Fri lunch out');
  // doctor mode (a limit above the 1,500 mg default): sodium is asked for, and 1,500 when left as it was
  s.sodium.mode = 'doctor';
  s.sodium.mg = '2,300';
  const out = model.makeFixedMeal(s, { ...model.fixedMealDraft(s), kind: 'breakfast', days: ['Sun'] });
  assert.equal(out.fixed.what.sodium, 1500);
  assert.equal(model.makeFixedMeal(s, { ...model.fixedMealDraft(s), kind: 'breakfast', days: ['Sun'], sodium: '' }).fixed.what.sodium, 1500);
  assert.equal(model.makeFixedMeal(s, { ...d, days: ['Mon'], kcal: 'lots' }).error, 'Give a calorie estimate from 0 to 3,000.');
  assert.equal(model.makeFixedMeal(s, { ...d, days: ['Mon'], protein: '400' }).error, 'Protein goes from 0 to 300 g.');
  assert.equal(model.makeFixedMeal(s, { ...d, kind: 'snack' }).error, 'Pick breakfast, lunch or dinner.');
  s.fixedMeals.push(lunch.fixed, out.fixed);
  const n = normalizeProfile(toProfile(s));
  assert.equal(n.fixedMeals.filter(f => f.what.type === 'out').length, 3);
});

test('a day and meal already taken (a meal out or a typed food eaten as that meal) can\'t be picked again', () => {
  const s = everything();
  // everything(): Sat dinner out; Oikos eaten as lunch Mon and Tue
  assert.deepEqual(model.fixedTaken(s, 'dinner'), ['Sat']);
  assert.deepEqual(model.fixedTaken(s, 'lunch'), ['Mon', 'Tue']);
  assert.deepEqual(model.fixedTaken(s, 'breakfast'), []);
  const clash = model.makeFixedMeal(s, { ...model.fixedMealDraft(s), kind: 'lunch', days: ['Tue', 'Thu'] });
  assert.equal(clash.error, 'Tue lunch already has a fixed meal.');
});

test('a meal set to Don\'t plan takes its meals out with it, and says so', () => {
  const s = typedOnly();
  s.fixedMeals = [
    { kind: 'dinner', days: ['Sat'], what: { type: 'out', label: 'Dinner out', kcal: 650, protein: 30 } },
    { kind: 'lunch', days: ['Fri'], what: { type: 'out', label: 'Lunch out', kcal: 650, protein: 30 } },
    { kind: 'dinner', days: ['Wed'], what: { type: 'out', label: 'Choir potluck', kcal: 800, protein: 30 } }
  ];
  const r = model.chooseMeal(s, 'dinner', 'none');
  assert.equal(r.ok, true);
  assert.deepEqual(r.dropped.map(model.fixedMealText), ['Sat dinner out', 'Wed dinner: Choir potluck']);
  assert.equal(r.note, 'Dinner isn\'t planned now, so these came off: Sat dinner out, Wed dinner: Choir potluck.');
  assert.deepEqual(s.fixedMeals.map(f => f.kind), ['lunch']);
  assert.doesNotThrow(() => normalizeProfile(toProfile(s)));
  const one = model.chooseMeal(s, 'lunch', 'none');
  assert.equal(one.note, 'Lunch isn\'t planned now, so Fri lunch out came off.');
  assert.deepEqual(model.chooseMeal(s, 'snack', 'none'), { ok: true, dropped: [], note: null });
  s.fixedMeals = [{ kind: 'breakfast', days: ['Sun'], what: { type: 'out', label: 'Brunch', kcal: 650, protein: 30 } }];
  assert.deepEqual(model.chooseMeal(s, 'breakfast', 'none'), { ok: false, dropped: [], note: null });
  assert.equal(s.fixedMeals.length, 1);
  assert.deepEqual(model.chooseMeal(s, 'breakfast', 'week'), { ok: true, dropped: [], note: null });
  assert.equal(toProfile(s).repeat.breakfast, 'week');
});

test('an old plan\'s 120-minute prep days light no time pill and stay 120 until one is picked', () => {
  const s = fromProfile(normalizeProfile({ overrides: { kcal: 1800 } }));
  assert.equal(s.prepMinutes, 120);
  assert.ok(!model.PREP_MINUTES.some(p => p.value === s.prepMinutes));
  assert.equal(toProfile(s).prepMinutes, 120);
});

test('no kitchen tools ticked means "didn\'t say": nothing is sent that rules an oven out', () => {
  const s = typedOnly();
  assert.deepEqual(toProfile(s).equipment, []);
  assert.deepEqual(normalizeProfile(toProfile(s)).equipment, []);
});

test('sodium: every pill sends its mode; the daily limit only with a doctor\'s', () => {
  const s = typedOnly();
  for (const p of model.SODIUM_PILLS) {
    s.sodium.mode = p.value;
    const sent = toProfile(s).sodium;
    assert.equal(sent.mode, p.value);
    assert.equal('mg' in sent, p.value === 'doctor');
    assert.equal(normalizeProfile(toProfile(s)).sodium.mode, p.value);
  }
  assert.equal(toProfile(s).sodium.mg, 1500);
  assert.ok(model.sodiumHelp('none') && model.sodiumHelp('reasonable'));
  assert.match(model.sodiumHelp('doctor'), /1,500 mg/);
  assert.match(model.sodiumHelp('doctor'), /sodium/);
});

test('a typed "+ Other" cuisine that is one of the pills ticks that pill instead (never in both lists)', () => {
  const labels = model.CUISINE_PILLS.map(p => p.label);
  const noThai = labels.filter(l => l !== 'Thai');
  assert.equal(model.cuisinePill('thai'), 'Thai');
  assert.equal(model.cuisinePill('Tex-Mex'), 'Mexican');
  assert.equal(model.cuisinePill('middle eastern'), 'Middle Eastern');
  assert.equal(model.cuisinePill('Cajun and Creole'), 'Cajun and Creole');
  assert.equal(model.cuisinePill('peruvian'), null);
  assert.deepEqual(model.sortOtherCuisines(['thai', 'peruvian', 'tex-mex']), { pills: ['Thai', 'Mexican'], other: ['peruvian'] });
  // and cuisineChoice itself never sends a pill's word both ways
  const r = model.cuisineChoice(noThai, ['thai', 'peruvian']);
  assert.deepEqual(r.avoidCuisines, []);
  assert.ok(r.cuisines.includes('thai') && r.cuisines.includes('peruvian'));
  assert.equal(r.cuisines.filter(c => c === 'thai').length, 1);
  for (const c of r.cuisines) assert.ok(!r.avoidCuisines.includes(c));
  assert.deepEqual(model.cuisineChoice(noThai, ['Thai']), { cuisines: [], avoidCuisines: [] });
});

// ---- edit mode ----

test('edit mode: the month fixture\'s profile round-trips with its disliked dishes carried, not changed', () => {
  const month = require('./fixtures/plan-month.json');
  const disliked = {
    dislikedRecipes: [{ recipeId: 'r-old-soup', title: 'Old soup', at: '2026-11-01T10:00:00.000Z' }, { recipeId: 'r-stew', title: '' }],
    dislikedFoods: [{ key: 'food:f-trader-joe-s-chicken-burrito', name: 'Trader Joe\'s chicken burrito', at: '2026-11-02T10:00:00.000Z' }]
  };
  for (const raw of [month.profile, { ...month.profile, ...disliked }]) {
    const n = normalizeProfile(raw);
    const back = normalizeProfile(toProfile(fromProfile(raw)));
    assert.deepEqual(back.dislikedRecipes, n.dislikedRecipes);
    assert.deepEqual(back.dislikedFoods, n.dislikedFoods);
    // and nothing else moved either (health notes, foods to include and the typed foods' meals are carried too)
    assert.deepEqual(back, n);
  }
});

test('forEdit: the status\'s profile (the pending edit when there is one) with the run\'s dislikes merged in', () => {
  const month = require('./fixtures/plan-month.json');
  const status = {
    profile: { ...month.profile, weeks: 3, dislikedRecipes: [{ recipeId: 'r-old', title: 'Old soup' }] },
    pendingProfile: true,
    dislikes: { recipes: [{ recipeId: 'r-old', title: 'Old soup' }, { recipeId: 'r-new', title: 'New stew' }], foods: [{ key: 'food:f-bar', name: 'Bar' }] }
  };
  const s = model.forEdit(status);
  assert.equal(s.weeks, 3);
  assert.deepEqual(s.dislikedRecipes.map(r => r.recipeId), ['r-old', 'r-new']);
  assert.deepEqual(s.dislikedFoods.map(f => f.key), ['food:f-bar']);
  const n = normalizeProfile(toProfile(s));
  assert.equal(n.dislikedRecipes.length, 2);
  assert.equal(n.healthNotes, month.profile.healthNotes);
  assert.deepEqual(n.foodsToInclude, normalizeProfile(month.profile).foodsToInclude);
  assert.equal(model.forEdit(null), null);
  assert.equal(model.forEdit({ profile: null }), null);
});

test('withFreshDislikes: a draft set aside takes in the dislikes made since (a newer dislike wins)', () => {
  const month = require('./fixtures/plan-month.json');
  const old = { recipes: [{ recipeId: 'r-old', title: 'Old soup' }], foods: [] };
  const draft = fromProfile(month.profile, old);
  draft.weeks = 3;
  draft.dislikedRecipes = [];
  const fresh = fromProfile(month.profile, { recipes: [...old.recipes, { recipeId: 'r-new', title: 'New stew' }], foods: [{ key: 'food:f-bar', name: 'Bar' }] });
  const s = model.withFreshDislikes(draft, fresh);
  assert.equal(s.weeks, 3);
  assert.deepEqual(s.dislikedRecipes.map(r => r.recipeId), ['r-old', 'r-new']);
  assert.deepEqual(s.dislikedFoods.map(f => f.key), ['food:f-bar']);
  const n = normalizeProfile(toProfile(s));
  assert.ok(n.dislikedRecipes.some(r => r.recipeId === 'r-new'));
  assert.deepEqual(draft.dislikedRecipes, []);
});
