// USDA numbers this far from the old estimate come from a misread line (a whole turkey for a hot dog), not the
// recipe.
function kcalOutlier(usdaKcal, estKcal, mealRole) {
  if (usdaKcal > 2500) return true;
  // a dinner main under 100 kcal lost its protein line (an unread fillet or ham)
  if ([].concat(mealRole || []).includes('dinner-main') && usdaKcal < 100) return true;
  if (!(estKcal > 0)) return false;
  return (usdaKcal > 3 * estKcal && usdaKcal > 1500) || (usdaKcal < estKcal / 3 && estKcal >= 150);
}

// The new recipe doc: old fields, the ingredient names, and USDA macros when we could read enough of the recipe.
function toNewRecipeDoc(oldDoc, names, macros) {
  const { embedding, embedText, ...rest } = oldDoc;
  let usda = macros.perServing ? { perServing: macros.perServing, coverage: macros.coverage, saltToTaste: macros.saltToTaste } : null;
  if (usda && kcalOutlier(usda.perServing.kcal, oldDoc.estPerServing?.kcal, oldDoc.mealRole)) usda = { ...usda, rejected: 'kcal-outlier' };
  const useUsda = usda && !usda.rejected;
  return {
    ...rest, names, usda, coverage: macros.coverage,
    // each line's food and grams, for allergies, cooked weight and shopping later (raw text is in ingredients)
    lines: (macros.lines || []).map(({ name, fdcId, grams }) => ({ name, fdcId, grams })),
    macros: useUsda ? usda.perServing : oldDoc.estPerServing,
    macroSource: useUsda ? 'usda' : 'estimate'
  };
}
module.exports = { toNewRecipeDoc, kcalOutlier };
