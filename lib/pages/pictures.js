// One drawing per printed page, in its corner: fridge = the week's most-repeated dinner, prep = the first thing cooked,
// shopping = an ingredient on the page. No two pages in a week share one; a page with no approved drawing gets none.

const fs = require('fs');
const path = require('path');
const { dishFor } = require('../../public/dish-art');
const { ingredientFor } = require('../../public/ingredient-art');
const { orderedGroups } = require('./prep-order');
const { shoppingSheets } = require('./shop-pages');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
function onDisk(manifest) {
  const there = e => fs.existsSync(path.join(PUBLIC, e.file));
  return { ...manifest, dishes: manifest.dishes.filter(there), ingredients: manifest.ingredients.filter(there) };
}
let art;
const approvedArt = () => (art ??= onDisk(require('../../public/art/manifest.json')));

const dishFile = (name, manifest) => manifest.dishes.find(d => d.name === name)?.file || null;

const MEAL_ORDER = ['dinner', 'lunch', 'breakfast', 'snack'];
// the fridge page's choices: dinners by how many days they are eaten, then the other meals the same way
function fridgeChoices(week, manifest) {
  const slots = (week.slots || []).filter(s => s.fill && s.fill.type !== 'out');
  const ranked = MEAL_ORDER.flatMap(kind => slots.filter(s => s.kind === kind).sort((a, b) => b.days.length - a.days.length));
  return ranked.map(s => dishFile(dishFor(s.kind, s.fill), manifest));
}

// a prep job's dish: the slot it cooks for (a recipe by its id, a food by the plate it is on), else the food's
// drawing
function jobChoices(item, week, plan, manifest) {
  const slots = [...(week?.slots || []), ...plan.weeks.flatMap(w => w.slots || [])];
  const slot = item.recipeId
    ? slots.find(s => s.fill?.recipeId === item.recipeId)
    : slots.find(s => s.fill?.type === 'plate' && (s.fill.items || []).some(i => i.name === item.item));
  return [slot ? dishFile(dishFor(slot.kind, slot.fill), manifest) : null, ingredientFor(item.item, manifest)?.file || null];
}

function shopChoices(sheet, manifest) {
  const rows = [...sheet.foods.filter(f => f.aisle === 'Produce'), ...sheet.foods.filter(f => f.aisle !== 'Produce')];
  return rows.map(r => ingredientFor(r.name, manifest)?.file || null);
}

// plan, prep: the saved plan's; shopping: the saved list or its laid-out sheets; foods: { fdcId: food } (aisles).
// -> { fridge: [file per week], prep: { 'W-N': file }, shopping: [file per sheet] }; null where a page has no drawing
function pagePictures(plan, prep, shopping, foods = {}, manifest = approvedArt()) {
  const used = new Map();
  const pick = (week, choices) => {
    if (!used.has(week)) used.set(week, new Set());
    const taken = used.get(week);
    const file = choices.find(f => f && !taken.has(f)) || null;
    if (file) taken.add(file);
    return file;
  };
  const fridge = plan.weeks.map((w, i) => pick(i, fridgeChoices(w, manifest)));
  const prepPics = {};
  for (const [key, sheet] of Object.entries(prep || {}).sort((a, b) => a[0] - b[0])) {
    if (!sheet || typeof sheet !== 'object') continue;
    const week = Number(key);
    (sheet.sessions || []).forEach((s, n) => {
      const jobs = orderedGroups(s).flatMap(g => g.items);
      prepPics[`${week + 1}-${n + 1}`] = pick(week, jobs.flatMap(i => jobChoices(i, plan.weeks[week], plan, manifest)));
    });
  }
  const sheets = Array.isArray(shopping) ? shopping : shoppingSheets(shopping, foods);
  const shoppingPics = sheets.map(s => pick(s.week, shopChoices(s, manifest)));
  return { fridge, prep: prepPics, shopping: shoppingPics };
}

const cardPicture = (card, manifest = approvedArt()) => dishFile(card.dish, manifest);

module.exports = { pagePictures, cardPicture, approvedArt };
