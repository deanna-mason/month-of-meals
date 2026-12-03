// The planner's tools. Every one returns 'ok': the node reads the call's args and does the work in code.
const { tool } = require('@langchain/core/tools');
const { z } = require('zod');
const { DIETS } = require('../vocab');

const ok = async () => 'ok';
const slot = z.string().describe('The slot id exactly as listed, e.g. "w1-lunch-2"');

const setWeekPlanTool = tool(ok, {
  name: 'set_week_plan',
  description: "Set this week's four part themes (one cuisine each, in part order) and 3-4 perishable anchor ingredients to reuse across the week.",
  schema: z.object({
    themes: z.array(z.string()).length(4).describe('One cuisine per part: Mon+Tue, Wed+Thu, Fri+Sat, Sun. e.g. ["mediterranean", "mexican", "thai", "italian"]'),
    anchors: z.array(z.string()).min(3).max(4).describe('Fresh ingredients to buy once and use in several meals, e.g. ["spinach", "chicken thighs", "cilantro"]')
  })
});

const searchRecipesTool = tool(ok, {
  name: 'search_recipes',
  description: 'Find recipes for one slot. Use plain words: main ingredient, taste, technique.',
  schema: z.object({
    slot,
    query: z.string().describe('What to look for, e.g. "lemony chicken with greens"'),
    // nullish, not optional: the model often sends null for filters it isn't using
    cuisine: z.string().nullish().describe("A cuisine, usually the part's theme"),
    diet: z.string().nullish().describe(`Only if the person needs it. One of: ${DIETS.join(', ')}`)
  })
});

const buildPlateTool = tool(ok, {
  name: 'build_plate',
  description: 'Build a simple plate of whole foods for one slot instead of a recipe. Grams are optional; the code sizes them to the slot.',
  schema: z.object({
    slot,
    foods: z.array(z.object({
      name: z.string().describe('A whole food, e.g. "cottage cheese" or "rotisserie chicken"'),
      grams: z.number().positive().nullish()
    })).min(1)
  })
});

const repickTool = tool(ok, {
  name: 'repick',
  description: 'Search again for a slot that has a problem.',
  schema: z.object({ slot, query: z.string().describe('What to look for this time, aimed at the problem') })
});

const approveWeekTool = tool(ok, {
  name: 'approve_week',
  description: 'The person is happy with this week as it is.',
  schema: z.object({})
});

const changeMealsTool = tool(ok, {
  name: 'change_meals',
  description: 'The person wants some meals changed. One entry per slot to change.',
  schema: z.object({
    changes: z.array(z.object({
      slot,
      ask: z.string().describe("What the person wants instead, in their words"),
      // nullish: the model often sends null for a filter it isn't using
      cuisine: z.string().nullish().describe("Only if they asked for a cuisine; otherwise the slot's theme is used")
    })).min(1)
  })
});

// the tool sets each LLM node binds (pick_recipes asks JEV instead: lib/jev.js)
const TOOLS = {
  draft_week: [setWeekPlanTool],
  fill_block: [searchRecipesTool, buildPlateTool],
  fix_week: [repickTool, buildPlateTool],
  read_review: [approveWeekTool, changeMealsTool]
};

module.exports = { setWeekPlanTool, searchRecipesTool, buildPlateTool, repickTool, approveWeekTool, changeMealsTool, TOOLS };
