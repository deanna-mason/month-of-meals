const test = require('node:test');
const assert = require('node:assert/strict');
const t = require('../lib/plan/tools');

const parses = (tool, args) => tool.schema.safeParse(args).success;

test('every tool has its name and returns ok', async () => {
  const names = [t.setWeekPlanTool, t.searchRecipesTool, t.buildPlateTool, t.repickTool, t.approveWeekTool, t.changeMealsTool].map(x => x.name);
  assert.deepEqual(names, ['set_week_plan', 'search_recipes', 'build_plate', 'repick', 'approve_week', 'change_meals']);
  assert.equal(await t.repickTool.invoke({ slot: 'w1-lunch-1', query: 'lighter' }), 'ok');
  assert.equal(await t.approveWeekTool.invoke({}), 'ok');
});

test('set_week_plan: exactly 4 themes, 3-4 anchors', () => {
  assert.ok(parses(t.setWeekPlanTool, { themes: ['thai', 'greek', 'mexican', 'italian'], anchors: ['kale', 'chicken thighs', 'lime'] }));
  assert.ok(!parses(t.setWeekPlanTool, { themes: ['thai', 'greek', 'mexican'], anchors: ['kale', 'chicken', 'lime'] }));
  assert.ok(!parses(t.setWeekPlanTool, { themes: ['a', 'b', 'c', 'd'], anchors: ['kale', 'lime'] }));
  assert.ok(!parses(t.setWeekPlanTool, { themes: ['a', 'b', 'c', 'd'], anchors: ['1', '2', '3', '4', '5'] }));
});

test('search_recipes: slot and query required, filters may be null', () => {
  assert.ok(parses(t.searchRecipesTool, { slot: 'w1-lunch-1', query: 'lemony chicken', cuisine: null, diet: null }));
  assert.ok(parses(t.searchRecipesTool, { slot: 'w1-lunch-1', query: 'lemony chicken' }));
  assert.ok(!parses(t.searchRecipesTool, { query: 'lemony chicken' }));
});

test('build_plate: at least one food, grams optional and positive', () => {
  assert.ok(parses(t.buildPlateTool, { slot: 'w1-lunch-1', foods: [{ name: 'cottage cheese' }, { name: 'berries', grams: 100 }] }));
  assert.ok(parses(t.buildPlateTool, { slot: 'w1-lunch-1', foods: [{ name: 'eggs', grams: null }] }));
  assert.ok(!parses(t.buildPlateTool, { slot: 'w1-lunch-1', foods: [] }));
  assert.ok(!parses(t.buildPlateTool, { slot: 'w1-lunch-1', foods: [{ name: 'eggs', grams: -5 }] }));
});

test('repick and change_meals parse good args and refuse bad ones', () => {
  assert.ok(parses(t.repickTool, { slot: 's', query: 'lighter' }));
  assert.ok(!parses(t.repickTool, { slot: 's' }));
  assert.ok(parses(t.changeMealsTool, { changes: [{ slot: 'w1-lunch-2', ask: 'something lighter' }] }));
  assert.ok(!parses(t.changeMealsTool, { changes: [] }));
});

test('TOOLS groups the tools by the node that binds them', () => {
  assert.deepEqual(t.TOOLS.fill_block.map(x => x.name), ['search_recipes', 'build_plate']);
  assert.deepEqual(t.TOOLS.fix_week.map(x => x.name), ['repick', 'build_plate']);
  assert.deepEqual(t.TOOLS.read_review.map(x => x.name), ['approve_week', 'change_meals']);
  assert.deepEqual(Object.keys(t.TOOLS), ['draft_week', 'fill_block', 'fix_week', 'read_review']);
});
