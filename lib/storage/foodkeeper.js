// FoodKeeper (USDA FSIS, CC0) comes as a workbook export: each row is an array of one-key objects.
const UNIT_DAYS = { Hours: 1 / 24, Days: 1, Weeks: 7, Months: 30, Year: 365, Years: 365 };
// "Indefinitely" still needs a number so day math works; ten years is forever for a meal plan
const FOREVER_DAYS = 3650;
const USE_BY = 'Package use-by date';
// FoodKeeper says only "use by the package date" for these; once opened, a week at most (plant milks say 7–10 d
// open).
const USE_BY_FRIDGE = {
  27: { min: 5, max: 7 }, // milk
  29: { min: 7, max: 7 }, // sour cream
  421: { min: 7, max: 7 }, // soy milk
  427: { min: 7, max: 7 }, // almond milk
  428: { min: 7, max: 7 }, // rice milk
  429: { min: 7, max: 7 } // coconut milk
};

function readProducts(workbook) {
  const sheet = (workbook.sheets || []).find(s => s.name === 'Product');
  if (!sheet) throw new Error('No Product sheet in the FoodKeeper file');
  return sheet.data.map(row => Object.assign({}, ...row));
}

// A min/max/metric triple -> { min, max } in days, or null when there's no usable time.
function toDays(min, max, metric) {
  if (metric === 'Indefinitely') return { min: FOREVER_DAYS, max: FOREVER_DAYS };
  // "Not Recommended", "When Ripe", "Package use-by date" and null have no number of days
  if (!Object.hasOwn(UNIT_DAYS, metric)) return null;
  const lo = typeof min === 'number' ? min : null;
  const hi = typeof max === 'number' ? max : null;
  if (lo === null && hi === null) return null;
  const days = x => Math.round(x * UNIT_DAYS[metric] * 100) / 100;
  return { min: days(lo ?? hi), max: days(hi ?? lo) };
}

// The plain field first, then the "from date of purchase" one; "after opening" times are not storage times.
function place(product, key) {
  const t = k => toDays(product[`${k}_Min`], product[`${k}_Max`], product[`${k}_Metric`]);
  return t(key) ?? t(`DOP_${key}`);
}

// A use-by-date fridge time has no days, so the small table above fills it in.
function fridgeFor(product) {
  const useBy = product.Refrigerate_Metric === USE_BY || product.DOP_Refrigerate_Metric === USE_BY;
  return place(product, 'Refrigerate') ?? (useBy ? USE_BY_FRIDGE[product.ID] ?? null : null);
}

function timesFor(product) {
  return { fridge: fridgeFor(product), freezer: place(product, 'Freeze'), pantry: place(product, 'Pantry') };
}

module.exports = { readProducts, toDays, timesFor, FOREVER_DAYS, USE_BY_FRIDGE };
