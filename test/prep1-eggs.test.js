// PREP1: the prep sheet and the recipe card say to cook the eggs fresh for a dish cooked to order
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSheet } = require('../lib/prep/sheet');
const { renderPrint, parseSections } = require('../lib/pages/print');
const { cardFor } = require('../lib/pages/cards');
const { cardNotes } = require('../lib/pages/card-pages');
const { startState } = require('./helpers/graph-fixtures');

const filling = { id: 'w1-breakfast-1', kind: 'recipe', recipeId: 'kimchi', item: 'Kimchi Omelet filling', dish: 'Mon+Tue breakfast', method: 'stovetop', rawGrams: 364, servings: 2, eatDays: [1, 2], handsOn: 10, keepDays: 4, freezes: true, freezerDays: 60, fresh: false, note: 'Cook the eggs the day you eat it.' };
const fill = { type: 'recipe', recipeId: 'kimchi', title: 'Kimchi Omelet With Sriracha Syrup', portion: 1, servings: 1, names: ['eggs', 'kimchi'], lines: [], ingredients: ['2 eggs', '1/2 cup kimchi'], effort: '15 min', makeAhead: 'Omelet is best eaten fresh.', warnings: [], macros: { kcal: 400, protein: 20 } };

test('PREP1: the prep sheet row for a filling carries the "cook the eggs" line', () => {
  const sheet = buildSheet({ week: 0, accepted: [{ day: 0, method: 'stovetop', componentIds: [filling.id], frozenIds: [], reason: '' }], cookFresh: [], unplanned: [], components: [filling] });
  assert.equal(sheet.sessions[0].groups[0].items[0].note, 'Cook the eggs the day you eat it.');
});

test('PREP1: the printed prep page and the recipe card say to cook the eggs the day you eat it', () => {
  const { plan, profile, targets } = startState();
  const slot = plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0);
  slot.fill = fill;
  const prep = { 0: buildSheet({ week: 0, accepted: [{ day: 0, method: 'stovetop', componentIds: [filling.id], frozenIds: [], reason: '' }], cookFresh: [], unplanned: [], components: [filling] }) };
  const html = renderPrint({ profile, targets, plan, prep, approved: [0] }, { recipes: {}, foods: {}, sections: parseSections('recipes,prep'), pictures: false });
  const prepPage = html.slice(html.indexOf('class="page prepday"'));
  assert.match(prepPage, /Cook Kimchi Omelet filling/);
  assert.match(prepPage, /Cook the eggs the day you eat it\./);
  const card = cardFor(slot, 0, fill, 'R1', {}, {});
  assert.deepEqual(cardNotes(card).find(([label]) => label === 'Eggs'), ['Eggs', 'Cook the eggs the day you eat it.']);
  assert.match(html.slice(html.indexOf('class="recipe'), html.indexOf('class="page prepday"')), /<b>Eggs:<\/b> Cook the eggs the day you eat it\./);
});

test('PREP1: a frittata card has no eggs line', () => {
  const { plan } = startState();
  const slot = plan.weeks[0].slots.find(s => s.kind === 'breakfast' && s.part === 0);
  const card = cardFor(slot, 0, { ...fill, recipeId: 'f', title: 'Spinach Frittata', makeAhead: 'Keeps 4 days.' }, 'R1', {}, {});
  assert.equal(cardNotes(card).find(([label]) => label === 'Eggs'), undefined);
});
