const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { storageFor, loadStorage } = require('../lib/storage/match-storage');
const { readProducts } = require('../lib/storage/foodkeeper');

const days = (min, max, metric = 'Days') => ({ DOP_Refrigerate_Min: min, DOP_Refrigerate_Max: max, DOP_Refrigerate_Metric: metric });
// Name, keywords and category copied from the real FoodKeeper rows; times trimmed to the fridge.
const products = [
  { ID: 3, Category_ID: 7, Name: 'Cheese', Name_subtitle: 'hard such as cheddar, swiss, block parmesan', Keywords: 'Cheese,cheddar, swiss,parmesan', ...days(6, 6, 'Months') },
  { ID: 9, Category_ID: 7, Name: 'Cottage cheese', Name_subtitle: null, Keywords: 'Cottage cheese,cheese', ...days(2, 2, 'Weeks') },
  { ID: 17, Category_ID: 7, Name: 'Egg substitutes', Name_subtitle: 'liquid', Keywords: 'Egg substitutes,liquid,egg,substitutes,substitute', ...days(1, 1, 'Weeks') },
  { ID: 21, Category_ID: 7, Name: 'Eggs', Name_subtitle: 'in shell', Keywords: 'Eggs,in shell,egg,shell', ...days(3, 5, 'Weeks') },
  { ID: 25, Category_ID: 7, Name: 'Kefir', Name_subtitle: 'fermented milk', Keywords: 'Kefir,fermented milk,milk,fermented', ...days(1, 1, 'Weeks') },
  { ID: 27, Category_ID: 7, Name: 'Milk', Name_subtitle: 'plain or flavored', Keywords: 'Milk,plain,flavored,flavor', ...days(1, 1, 'Weeks') },
  { ID: 113, Category_ID: 15, Name: 'Chicken', Name_subtitle: 'whole', Keywords: 'Chicken,whole', ...days(1, 2) },
  { ID: 117, Category_ID: 15, Name: 'Chicken parts', Name_subtitle: 'breast halves, boneless', Keywords: 'Chicken parts,breast halves,boneless,chicken,breast,halves,half,bone', ...days(1, 2) },
  { ID: 134, Category_ID: 14, Name: 'Chicken nuggets, patties', Name_subtitle: null, Keywords: 'Chicken nuggets, patties,chicken,nuggets,nugget,patty', ...days(1, 2) },
  { ID: 135, Category_ID: 14, Name: 'Cooked poultry dishes', Name_subtitle: null, Keywords: 'Cooked poultry dishes,poultry dishes,poultry', Refrigerate_Min: 3, Refrigerate_Max: 4, Refrigerate_Metric: 'Days' },
  { ID: 136, Category_ID: 14, Name: 'Fried chicken', Name_subtitle: null, Keywords: 'Fried chicken,chicken', Refrigerate_Min: 3, Refrigerate_Max: 4, Refrigerate_Metric: 'Days' },
  { ID: 151, Category_ID: 21, Name: 'Shrimp, crayfish', Name_subtitle: null, Keywords: 'Shrimp,crayfish,cray,fish', ...days(1, 3) },
  { ID: 173, Category_ID: 25, Name: 'Leftovers', Name_subtitle: 'with meat, fish, poultry, or egg', Keywords: 'Leftovers,meat,fish,poultry,egg,leftover', Refrigerate_Min: 3, Refrigerate_Max: 4, Refrigerate_Metric: 'Days' },
  { ID: 418, Category_ID: 25, Name: 'Chicken salad', Name_subtitle: null, Keywords: 'Chicken salad,chicken,salad', Refrigerate_Min: 3, Refrigerate_Max: 4, Refrigerate_Metric: 'Days' }
];
const food = (name, group) => ({ name, group });

test('raw chicken breast matches the raw breast product, never a deli chicken salad', () => {
  const s = storageFor(food('Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw', 'Poultry Products'), products);
  assert.equal(s.productId, 117);
  assert.deepEqual(s.fridge, { min: 1, max: 2 });
});

test('cooked chicken matches a cooked poultry product, not nuggets', () => {
  const s = storageFor(food('Chicken, broilers or fryers, breast, meat only, cooked, roasted', 'Poultry Products'), products);
  assert.equal(s.productId, 136);
  assert.deepEqual(s.fridge, { min: 3, max: 4 });
});

test('cooked beef with no cooked beef product keeps like leftovers with meat', () => {
  const beef = [...products, { ID: 43, Category_ID: 10, Name: 'Beef', Name_subtitle: 'ground', Keywords: 'Beef,ground', ...days(1, 2) }];
  assert.equal(storageFor(food('Beef, ground, 90% lean meat / 10% fat, crumbles, cooked, pan-browned', 'Beef Products'), beef).productId, 173);
  assert.equal(storageFor(food('Beef, ground, 90% lean meat / 10% fat, raw', 'Beef Products'), beef).productId, 43);
});

test('whole egg is eggs in shell, not a substitute', () => {
  assert.equal(storageFor(food('Egg, whole, raw, fresh', 'Dairy and Egg Products'), products).productId, 21);
});

test('the product named in the food wins a tie: milk is milk, not kefir', () => {
  assert.equal(storageFor(food('Milk, lowfat, fluid, 1% milkfat', 'Dairy and Egg Products'), products).productId, 27);
});

test('the rest of the name breaks ties: cottage cheese over hard cheese', () => {
  assert.equal(storageFor(food('Cheese, cottage, lowfat, 2% milkfat', 'Dairy and Egg Products'), products).productId, 9);
  assert.equal(storageFor(food('Cheese, cheddar', 'Dairy and Egg Products'), products).productId, 3);
});

test('when the first part names nothing, the second part is the food', () => {
  assert.equal(storageFor(food('Crustaceans, shrimp, raw', 'Finfish and Shellfish Products'), products).productId, 151);
});

test('groups gate the categories: no group, a restaurant food, or no shared word is null', () => {
  assert.equal(storageFor(food('Chicken, raw', 'Fast Foods'), products), null);
  assert.equal(storageFor(food('Chicken, raw', undefined), products), null);
  assert.equal(storageFor(food('Tofu, raw, firm', 'Legumes and Legume Products'), products), null);
});

test('loadStorage is empty when the file is not built yet', () => {
  assert.deepEqual(loadStorage('/no/such/storage.json'), {});
});

const more = [
  { ID: 82, Category_ID: 12, Name: 'Ham', Name_subtitle: 'canned (“keep refrigerated” label)', Keywords: 'Ham,canned,keep refrigerated,label,refrigerated', ...days(6, 9, 'Months') },
  { ID: 83, Category_ID: 12, Name: 'Ham', Name_subtitle: 'fully cooked, bone-in, whole', Keywords: 'Ham,fully cooked,bone-in,whole,cooked,bone', ...days(7, 7) },
  { ID: 85, Category_ID: 12, Name: 'Ham', Name_subtitle: 'fully cooked, slices, half, or spiral cut', Keywords: 'Ham,fully cooked,slices,half,spiral cut,cooked,slice', ...days(3, 4) },
  { ID: 104, Category_ID: 12, Name: 'Sausage', Name_subtitle: 'hard, dry (pepperoni), sliced', Keywords: 'Sausage,hard,dry,pepperoni,sliced,slice,dry pepperoni', ...days(2, 3, 'Weeks') },
  { ID: 114, Category_ID: 15, Name: 'Turkey', Name_subtitle: 'whole', Keywords: 'Turkey,whole', ...days(1, 2) },
  { ID: 144, Category_ID: 20, Name: 'Lean fish', Name_subtitle: 'cod, flounder, haddock, halibut, sole, etc.', Keywords: 'Lean fish,cod,flounder,haddock,halibut,sole,fish', ...days(1, 2) },
  { ID: 145, Category_ID: 20, Name: 'Lean fish', Name_subtitle: 'pollock, ocean perch, rockfish, sea trout.', Keywords: 'Lean fish,pollock,ocean perch,rockfish,sea trout,fish', ...days(1, 2) },
  { ID: 146, Category_ID: 20, Name: 'Fatty fish', Name_subtitle: 'bluefish, catfish, mackerel, mullet, salmon, tuna, etc.', Keywords: 'Fatty fish,bluefish,catfish,mackerel,mullet,salmon,tuna,fish', ...days(1, 2) },
  { ID: 164, Category_ID: 22, Name: 'Fish', Name_subtitle: 'hot smoked, air pack', Keywords: 'Fish,hot smoked,air pack,hot,smoked,pack', ...days(14, 45) },
  { ID: 431, Category_ID: 14, Name: 'Turkey bacon', Name_subtitle: null, Keywords: 'Turkey bacon,turkey,bacon', ...days(2, 2, 'Weeks') },
  { ID: 515, Category_ID: 25, Name: 'Ham', Name_subtitle: 'pre-packaged, luncheon/deli meat', Keywords: 'Ham,pre-packaged,luncheon/deli meat,packaged,luncheon,deli', ...days(2, 2, 'Weeks') }
];
const all = [...products, ...more];

test('raw fish no product names keeps like fresh lean fish, never hot smoked fish', () => {
  const s = storageFor(food('Fish, tilapia, farm raised, raw', 'Finfish and Shellfish Products'), all);
  assert.equal(s.productId, 144);
  assert.ok(s.fridge.max <= 2);
});

test('oily raw fish keeps like fatty fish; smoked fish may still match smoked fish', () => {
  assert.equal(storageFor(food('Fish, trout, rainbow, farmed, raw', 'Finfish and Shellfish Products'), all).productId, 146);
  assert.equal(storageFor(food('Fish, herring, Pacific, raw', 'Finfish and Shellfish Products'), all).productId, 146);
  assert.equal(storageFor(food('Fish, salmon, chinook, smoked, (lox), regular', 'Finfish and Shellfish Products'), all).productId, 164);
});

test('sliced deli ham is not canned ham or dry sausage', () => {
  const ham = storageFor(food('Ham, sliced, pre-packaged, deli meat (96%fat free, water added)', 'Sausages and Luncheon Meats'), all);
  assert.equal(ham.productId, 85);
  assert.ok(ham.fridge.max <= 5);
  assert.notEqual(storageFor(food('Turkey breast, sliced, prepackaged', 'Sausages and Luncheon Meats'), all)?.productId, 104);
  assert.equal(storageFor(food('Ham, chopped, not canned', 'Sausages and Luncheon Meats'), all).productId, 83);
  assert.equal(storageFor(food('Ham, chopped, canned', 'Sausages and Luncheon Meats'), all).productId, 82);
});

test('cooked turkey is cooked poultry, never turkey bacon', () => {
  const s = storageFor(food('Turkey, whole, dark meat, cooked, roasted', 'Poultry Products'), all);
  assert.equal(s.productId, 135);
  assert.ok(s.fridge.max <= 4);
  assert.equal(storageFor(food('Turkey bacon, cooked', 'Poultry Products'), all).productId, 431);
});

test('fluid milk with only a package use-by date still gets a fridge time of a week at most', () => {
  const milk = { ID: 27, Category_ID: 7, Name: 'Milk', Name_subtitle: 'plain or flavored', Keywords: 'Milk,plain,flavored,flavor', Refrigerate_Min: null, Refrigerate_Max: null, Refrigerate_Metric: 'Package use-by date' };
  const s = storageFor(food('Milk, lowfat, fluid, 1% milkfat, with added vitamin A and vitamin D', 'Dairy and Egg Products'), [milk]);
  assert.equal(s.productId, 27);
  assert.ok(s.fridge && s.fridge.max <= 7);
});

const DATA = path.join(__dirname, '..', 'data');
const RAW = path.join(DATA, 'raw', 'foodkeeper', 'foodkeeper.json');
const FOODS = path.join(DATA, 'foods.json');
test('real data: tilapia, deli ham, roasted dark turkey and 1% milk keep a safe number of days', { skip: !(fs.existsSync(RAW) && fs.existsSync(FOODS)) && 'no data/ files' }, () => {
  const real = readProducts(JSON.parse(fs.readFileSync(RAW, 'utf8')));
  const foods = new Map(JSON.parse(fs.readFileSync(FOODS, 'utf8')).map(f => [f.fdcId, f]));
  const maxDays = id => storageFor(foods.get(id), real)?.fridge?.max;
  assert.ok(maxDays(2684442) <= 2, 'tilapia raw');
  assert.ok(maxDays(332397) <= 5, 'deli ham sliced');
  assert.ok(maxDays(171091) <= 4, 'turkey dark meat roasted');
  assert.ok(maxDays(746772) <= 7, '1% milk');
});
