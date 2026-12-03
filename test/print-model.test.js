// print-model.js: which rows can be ticked and why not, page counts, the print address, when counts refetch.
const test = require('node:test');
const assert = require('node:assert/strict');
const pm = require('../public/print-model');

const summary = { fridge: 4, shopping: 7, recipes: 31, prep: 8, pictures: { fridge: ['/a.webp', '/b.webp', '/c.webp', '/d.webp'], shopping: [], recipes: ['/r.webp'], prep: ['/p.webp'] } };
const done = { id: 'p1', done: true, saved: false, count: 4, approved: [0, 1, 2, 3], prep: { 0: 'ready', 1: 'ready', 2: 'ready', 3: 'ready' } };
const byId = rows => Object.fromEntries(rows.map(r => [r.id, r]));

test('rows: the four sections in order, their words, and fridge, shopping and recipes ticked at first', () => {
  const rows = pm.rows(done, summary);
  assert.deepEqual(rows.map(r => [r.id, r.label, r.on]), [
    ['fridge', 'Fridge pages', true], ['shopping', 'Shopping lists', true], ['recipes', 'Recipe cards', true], ['prep', 'Prep sheets', false]]);
  assert.deepEqual(rows.map(r => r.pages), ['4 pages', '7 pages', '31 pages', '8 pages']);
  assert.ok(rows.every(r => !r.disabled && !r.reason));
  assert.equal(rows[0].about, 'One per week. Short meal names and prep reminders.');
  assert.deepEqual(rows[0].pictures, ['/a.webp', '/b.webp', '/c.webp']);
  assert.deepEqual(byId(rows).shopping.pictures, []);
  assert.equal(pm.pagesText(1), '1 page');
});

test('rows: before the counts come, no page count and nothing turned off except the shopping list before the end', () => {
  const rows = byId(pm.rows({ ...done, done: false, approved: [0] }, null));
  assert.equal(rows.fridge.pages, '');
  assert.equal(rows.fridge.disabled, false);
  assert.deepEqual(rows.fridge.pictures, []);
  assert.equal(rows.shopping.disabled, true);
  assert.equal(rows.shopping.reason, 'Comes once every week is approved.');
});

test('rows: a section with no pages is turned off, with a short reason', () => {
  const none = { ...summary, fridge: 0, shopping: 0, recipes: 0, prep: 0 };
  const rows = byId(pm.rows(done, none));
  assert.equal(rows.fridge.reason, 'No weeks are planned yet.');
  assert.equal(rows.shopping.reason, 'This plan has no shopping list.');
  assert.equal(rows.recipes.reason, 'No recipes in this plan: every meal is a plate.');
  assert.equal(rows.prep.reason, 'No prep sessions in this plan.');
  assert.ok(Object.values(rows).every(r => r.disabled));
  assert.ok(Object.values(rows).every(r => r.pages === ''), 'a turned-off row shows its reason, not "0 pages"');
  const planning = byId(pm.rows({ ...done, prep: { ...done.prep, 3: 'running' } }, none));
  assert.equal(planning.prep.reason, 'Prep sheets come as each week\'s prep is planned.');
});

test('rows: a plan read back after a restart (saved) has no list when it has none, and nothing is "coming"', () => {
  const saved = { id: 'p1', done: false, saved: true, count: 4, approved: [0, 1], prep: { 0: 'ready' } };
  const rows = byId(pm.rows(saved, { ...summary, shopping: 0, prep: 0 }));
  assert.equal(rows.shopping.reason, 'This plan has no shopping list.');
  assert.equal(rows.prep.reason, 'No prep sessions in this plan.');
  assert.equal(pm.prepPending(saved), false);
});

test('prep counts say "so far" while sheets are still coming', () => {
  assert.equal(pm.prepPending(done), false);
  assert.equal(pm.prepPending({ ...done, prep: { ...done.prep, 2: 'waiting' } }), true);
  const reviewing = { ...done, done: false, approved: [0], prep: { 0: 'ready' } };
  assert.equal(pm.prepPending(reviewing), true);
  assert.equal(byId(pm.rows(reviewing, summary)).prep.pages, '8 pages so far');
  assert.equal(byId(pm.rows(done, summary)).prep.pages, '8 pages');
});

test('chosen: the ticked rows that can print, in page order; a turned-off row never prints', () => {
  const rows = pm.rows({ ...done, done: false }, summary);
  assert.deepEqual(pm.chosen(rows, {}), ['fridge', 'recipes']);
  assert.deepEqual(pm.chosen(rows, { prep: true, fridge: false, shopping: true }), ['recipes', 'prep']);
  assert.deepEqual(pm.chosen(pm.rows(done, summary), { prep: true }), ['fridge', 'shopping', 'recipes', 'prep']);
});

test('printHref: sections, pictures on or off, and the Save as PDF line', () => {
  assert.equal(pm.printHref('p 1', ['fridge', 'recipes']), '/plans/p%201/print?sections=fridge,recipes&pictures=1');
  assert.equal(pm.printHref('p1', ['prep'], { pictures: false }), '/plans/p1/print?sections=prep&pictures=0');
  assert.equal(pm.printHref('p1', ['fridge'], { pdf: true }), '/plans/p1/print?sections=fridge&pictures=1&pdf=1');
});

test('summaryKey: the counts are fetched again when prep, the approvals or the end change, not on other events', () => {
  const k = pm.summaryKey(done);
  assert.equal(pm.summaryKey({ ...done, trace: [1, 2, 3], word: 'x' }), k);
  assert.notEqual(pm.summaryKey({ ...done, prep: { ...done.prep, 0: 'running' } }), k);
  assert.notEqual(pm.summaryKey({ ...done, done: false }), k);
  assert.notEqual(pm.summaryKey({ ...done, approved: [0] }), k);
});

test('summaryKey: a week landing or a meal changing during a build fetches the counts again', () => {
  const week = fill => ({ slots: [{ id: 'w1-dinner-1', fill }] });
  const building = { ...done, done: false, approved: [], weeks: [week(null)] };
  const k = pm.summaryKey(building);
  assert.notEqual(pm.summaryKey({ ...building, weeks: [week(null), week(null)] }), k);
  assert.notEqual(pm.summaryKey({ ...building, weeks: [week({ type: 'recipe', recipeId: 'r1' })] }), k);
  assert.notEqual(pm.summaryKey({ ...building, weeks: [week({ type: 'recipe', recipeId: 'r2' })] }), pm.summaryKey({ ...building, weeks: [week({ type: 'recipe', recipeId: 'r1' })] }));
  assert.equal(pm.summaryKey({ ...building, weeks: [week(null)] }), k);
});

test('countsWait: no counts until the first week is built', () => {
  assert.equal(pm.countsWait({ id: 'p1', running: true, weeks: [] }), 'Counts come once the first week is built.');
  assert.equal(pm.countsWait({ id: 'p1', running: true, weeks: [null] }), 'Counts come once the first week is built.');
  assert.equal(pm.countsWait({ id: 'p1', running: true, weeks: [{ slots: [] }] }), null);
  // after a reload during week 1 nothing streams, and the weeks are still empty
  assert.equal(pm.countsWait({ id: 'p1', running: false, weeks: [] }), 'Counts come once the first week is built.');
  assert.equal(pm.countsWait({ id: 'p1', done: true, weeks: [] }), null);
});
