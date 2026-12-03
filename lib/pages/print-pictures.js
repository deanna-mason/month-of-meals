// The drawings each printed section carries, shown beside its tick boxes on the Print step. Picked as the printed
// pages pick them (pictures.js), so the screen shows what lands on paper.
const { pagePictures, cardPicture, approvedArt } = require('./pictures');
const { shoppingSheets } = require('./shop-pages');
const { batchCards } = require('./cards');
const { cardSheets } = require('./card-pages');
const { recipeCodes } = require('./print');

const MAX_PICTURES = 4;
const firstFew = files => [...new Set(files.filter(Boolean))].slice(0, MAX_PICTURES);

// saved: the plan view the print route uses; recipes, foods: its lookups; art: the drawings to choose from
// (tests pass their own) -> { fridge, shopping, recipes, prep }: lists of drawing files
function printPictures(saved, { recipes = {}, foods = {}, art = null } = {}) {
  const { plan, prep, shoppingList } = saved;
  const manifest = art || approvedArt();
  const pics = pagePictures(plan, prep, shoppingSheets(shoppingList, foods), foods, manifest);
  // a recipe card's drawing is on its first page only (a long card that runs onto a second page has none there)
  const cards = cardSheets(batchCards(plan, recipeCodes(plan), recipes, foods))
    .flatMap(sh => sh.half || (!sh.part || sh.part.part === 1 ? [sh.card] : []));
  return {
    fridge: firstFew(pics.fridge),
    shopping: firstFew(pics.shopping),
    recipes: firstFew(cards.map(c => cardPicture(c, manifest))),
    prep: firstFew(Object.values(pics.prep))
  };
}

module.exports = { printPictures, MAX_PICTURES };
