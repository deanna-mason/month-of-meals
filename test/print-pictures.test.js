// Print-step drawings must be the printed pages' own: each list is checked against the page the print route makes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderPrint } = require('../lib/pages/print');
const { printPictures, MAX_PICTURES } = require('../lib/pages/print-pictures');

const fixture = name => JSON.parse(JSON.stringify(require(`./fixtures/${name}.json`)));
const printed = html => [...new Set([...html.matchAll(/<img class="pic" src="([^"]+)"/g)].map(m => m[1]))];

test('printPictures: each section lists its printed pages\' drawings, in page order, each once, at most 4', () => {
  assert.equal(MAX_PICTURES, 4);
  for (const name of ['plan-month', 'plan-short']) {
    const f = fixture(name);
    const pics = printPictures(f, {});
    assert.deepEqual(Object.keys(pics), ['fridge', 'shopping', 'recipes', 'prep'], name);
    for (const section of Object.keys(pics)) {
      const want = printed(renderPrint(f, { sections: [section] })).slice(0, MAX_PICTURES);
      assert.ok(want.length > 0, `${name} ${section} has drawings to compare`);
      assert.deepEqual(pics[section], want, `${name} ${section}`);
    }
  }
});

test('printPictures: no shopping list, no prep sheets and no drawings give empty lists', () => {
  const f = fixture('plan-short');
  f.shoppingList = null;
  f.prep = {};
  const pics = printPictures(f, {});
  assert.deepEqual(pics.shopping, []);
  assert.deepEqual(pics.prep, []);
  const none = printPictures(fixture('plan-short'), { art: { dishes: [], ingredients: [], aliases: {} } });
  assert.deepEqual(none, { fridge: [], shopping: [], recipes: [], prep: [] });
});
