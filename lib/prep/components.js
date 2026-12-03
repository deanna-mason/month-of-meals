// One approved week -> the make-ahead components the prep planner batches: a recipe slot is one component; plate
// foods that need cooking are one per food, merged across plates eaten on the same days. Raw produce needs no prep.
const { DAYS } = require('../plan/profile');
const { weekSlots, slotLabel } = require('../plan/days');
const { cookedStorage, COOKED } = require('../storage/cooked');
const { handsOnMinutes, keepsFromMakeAhead } = require('./recipe-facts');
const { cookedToOrder, isEggLine, NOT_FILLING, EGGS_FRESH } = require('./cook-to-order');
const { shortTitle } = require('../../public/display-title');

// Day numbers inside one week: 0 is the Sunday before it, Mon 1 … Sun 7.
// Prep may use 0–6 only: the week's own Sunday is the next week's day 0.
const DAY_NUMBER = Object.fromEntries(DAYS.map((d, i) => [d, i + 1]));
const prepDayNumbers = profile => [...new Set((profile.prepDays || []).map(d => (d === 'Sun' ? 0 : DAY_NUMBER[d])))].filter(n => n >= 0 && n <= 6).sort((a, b) => a - b);

const METHOD_OF = { grill: 'grill', oven: 'oven', 'air-fryer': 'oven', stovetop: 'stovetop', 'slow-cooker': 'stovetop', 'pressure-cooker': 'stovetop', 'no-cook': 'counter', blender: 'counter' };
const METHOD_ORDER = ['grill', 'oven', 'stovetop', 'counter'];
function methodFor(equipment = []) {
  const methods = equipment.map(e => METHOD_OF[e]).filter(Boolean);
  return METHOD_ORDER.find(m => methods.includes(m)) || 'stovetop';
}

const GRAMS_PER_SERVING = 350;
const SEASONING = /\b(salt|pepper|peppercorns?|spices?|seasoning|herbs?|parsley|cilantro|basil|mint|chives|oil|vinegar|garnish|zest|juice|sauce|to taste)\b/i;

const FILLING_HANDS_ON = 10;   // minutes to chop and saute a filling
const FILLING_GRAMS_PER_SERVING = 100;   // a filling's default: a serving's vegetables, not a whole dish

// an omelet (or scrambled, fried, poached eggs): the filling is the job, the eggs are cooked on the day
function fillingComponent(slot, dayNumbers, servingsCooked) {
  const fill = slot.fill;
  // the filling is the real food to cook ahead: not the eggs, fat, seasoning, sauces, sugar, flour, dairy or bread
  const isFilling = name => !isEggLine(name) && !NOT_FILLING.test(String(name || '').trim());
  const lines = (fill.lines || []).filter(l => isFilling(l.name));
  const names = fill.lines?.length ? lines.map(l => l.name) : (fill.names || []).filter(isFilling);
  const lineGrams = lines.filter(l => l.grams > 0).reduce((s, l) => s + l.grams, 0);
  // no amounts or no servings count: a serving counts the filling default
  const grams = lineGrams && fill.servings ? (lineGrams * servingsCooked) / fill.servings : FILLING_GRAMS_PER_SERVING * servingsCooked;
  // no real filling: nothing to make ahead, like "best fresh"
  const fresh = !names.length;
  return {
    id: slot.id, kind: 'recipe', recipeId: fill.recipeId, item: fresh ? fill.title : `${shortTitle(fill.title) || fill.title} filling`, dish: slotLabel(slot),
    method: 'stovetop', rawGrams: Math.round(grams), servings: Math.round(servingsCooked * 4) / 4,
    eatDays: dayNumbers, handsOn: FILLING_HANDS_ON,
    // keeps like cooked veg; a filling isn't frozen
    keepDays: fresh ? 0 : COOKED['veg-dish'].fridge.max, freezes: false, freezerDays: null,
    fresh, note: EGGS_FRESH
  };
}

function recipeComponent(slot, dayNumbers) {
  const fill = slot.fill;
  const servingsCooked = fill.portion * slot.days.length;
  if (cookedToOrder(fill)) return fillingComponent(slot, dayNumbers, servingsCooked);
  const lines = (fill.lines || []).filter(l => !/^water$/i.test(l.name || ''));
  const lineGrams = lines.filter(l => l.grams > 0).reduce((s, l) => s + l.grams, 0);
  const fromLines = lineGrams && fill.servings ? (lineGrams * servingsCooked) / fill.servings : 0;
  // a food named without an amount (often the main protein) leaves the lines short, so a serving counts at least the
  // default (seasonings and garnishes often have no amount; they don't count)
  const missing = lines.some(l => l.fdcId != null && !(l.grams > 0) && !SEASONING.test(l.name || ''));
  const rawGrams = Math.round(!fromLines ? GRAMS_PER_SERVING * servingsCooked : missing ? Math.max(fromLines, GRAMS_PER_SERVING * servingsCooked) : fromLines);
  const said = keepsFromMakeAhead(fill.makeAhead);
  const cooked = cookedStorage({ title: fill.title, names: fill.names });
  const keepDays = Math.min(said.fridgeDays ?? cooked.fridge.max, cooked.fridge.max);
  const freezes = said.freezes ?? cooked.freezer != null;
  return {
    id: slot.id, kind: 'recipe', recipeId: fill.recipeId, item: fill.title, dish: slotLabel(slot),
    method: methodFor(fill.equipment), rawGrams, servings: Math.round(servingsCooked * 4) / 4,
    eatDays: dayNumbers, handsOn: handsOnMinutes(fill.effort),
    keepDays, freezes, freezerDays: freezes ? (said.freezerDays ?? cooked.freezer?.max ?? 30) : null,
    // "best fresh": nothing to make ahead
    fresh: keepDays === 0
  };
}

// Plate foods that need cooking, by USDA group: how, what cooked/raw weight it has, and what it keeps like Ready to
// eat as bought: canned, smoked, cured and deli foods; flours, brans and roasted snacks aren't cooked as a food.
const READY = /\b(canned|smoked|cured|luncheon|deli|frankfurters?|bologna|salami|jerky|dried beef|flour|bran|roasted soy|soy nuts|breaded|frozen meal|prepackaged)\b/i;
const COOKABLE = [
  { groups: ['Poultry Products'], method: 'oven', yield: 0.71, keeps: 'poultry' },
  { groups: ['Beef Products', 'Pork Products', 'Lamb, Veal, and Game Products', 'Sausages and Luncheon Meats'], method: 'oven', yield: 0.71, keeps: 'meat-dish' },
  { groups: ['Finfish and Shellfish Products'], method: 'oven', yield: 0.8, keeps: 'fish' },
  { groups: ['Cereal Grains and Pasta'], when: /\b(rice|quinoa|pasta|noodles|barley|farro|couscous|bulgur|spaghetti|macaroni)\b/i, method: 'stovetop', yield: 2.5, keeps: name => (/quinoa/i.test(name) ? 'quinoa' : /rice/i.test(name) ? 'rice' : 'pasta') },
  { groups: ['Legumes and Legume Products'], when: /\b(cooked|boiled|mature seeds|dry|dried|raw)\b/i, unless: /\b(peanuts?|tofu|soy ?milk|hummus|tempeh|miso|natto|edamame|soybeans, green)\b/i, method: 'stovetop', yield: 2.4, keeps: 'veg-dish' },
  { groups: ['Dairy and Egg Products'], when: /\bhard-boiled\b/i, method: 'stovetop', yield: 1, keeps: 'hard-boiled-egg' }
];
const PLATE_HANDS_ON = 10;   // minutes to season and start one food; the oven or pot does the rest
// the entry is the weight as bought (raw, dry, frozen uncooked), not the cooked weight
const RAW = /\b(raw|dry|dried|uncooked)\b|\bfrozen\b(?!.*\bcooked\b)/i;

function cookingFor(food) {
  if (!food) return null;
  if (READY.test(food.name)) return null;
  const rule = COOKABLE.find(r => r.groups.includes(food.group) && (!r.when || r.when.test(food.name)) && !(r.unless && r.unless.test(food.name)));
  if (!rule) return null;
  const kind = typeof rule.keeps === 'function' ? rule.keeps(food.name) : rule.keeps;
  return { ...rule, kind, storage: COOKED[kind] };
}

function planToComponents(plan, weekIndex, profile, foods = {}) {
  const week = plan.weeks[weekIndex];
  const components = [];
  const byFood = new Map();
  for (const slot of weekSlots(week)) {
    const fill = slot.fill;
    if (!fill || fill.type === 'out' || fill.type === 'food') continue;
    const dayNumbers = slot.days.map(d => DAY_NUMBER[d]);
    if (fill.type === 'recipe') { components.push(recipeComponent(slot, dayNumbers)); continue; }
    for (const item of fill.items || []) {
      const food = foods[item.fdcId];
      const cook = cookingFor(food);
      if (!cook) continue;
      const grams = item.grams * slot.days.length;
      const rawGrams = RAW.test(food.name) ? grams : grams / cook.yield;
      const key = `${slot.days.join('')}-${item.fdcId}`;
      let c = byFood.get(key);
      if (!c) {
        c = {
          id: `${week.id}-${slot.days.join('')}-food-${item.fdcId}`, kind: 'food', fdcId: item.fdcId, item: food.name, dish: '', uses: [],
          method: cook.method, rawGrams: 0, eatDays: dayNumbers, handsOn: PLATE_HANDS_ON,
          keepDays: cook.storage.fridge.max, freezes: cook.storage.freezer != null, freezerDays: cook.storage.freezer?.max ?? null, fresh: false
        };
        byFood.set(key, c);
        components.push(c);
      }
      c.rawGrams += rawGrams;
      c.uses.push(slotLabel(slot));
    }
  }
  for (const c of byFood.values()) {
    c.rawGrams = Math.round(c.rawGrams);
    c.dish = c.uses.join(', ');
    delete c.uses;
  }
  return { components, prepDays: prepDayNumbers(profile) };
}

module.exports = { planToComponents, methodFor, prepDayNumbers, cookingFor, DAY_NUMBER };
