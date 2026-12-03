// The prep planner's tools. Two lookups do real work in run_lookup; the decision tools are placeholders the graph
// reads.
const { tool } = require('@langchain/core/tools');
const { z } = require('zod');

const METHODS = ['grill', 'oven', 'stovetop', 'counter'];
const DAY = 'A day number in this week: 0 is the Sunday before the week, 1 Monday … 6 Saturday. Only the prep days listed are allowed.';
const REASON = 'One short sentence saying why, in plain words. This is shown to the cook.';
const placeholder = async () => { /* exists only so the agent can decide */ };


const listUnplannedTool = tool(placeholder, {
  name: 'list_unplanned',
  description: 'List the components that still need a prep session: id, dish, raw grams, the days it is eaten, its cooking method and hands-on minutes. Optionally only one method.',
  schema: z.object({
    method: z.enum(METHODS).optional().describe('Only list components cooked this way. Leave out to list everything.')
  })
});

const getComponentFactsTool = tool(placeholder, {
  name: 'get_component_facts',
  description: 'Look up how long components keep once cooked (fridge days), whether they freeze and for how long, and their hands-on minutes. Ask for ALL the components you are wondering about in ONE call. Use this before deciding how far ahead something can be cooked.',
  schema: z.object({
    ids: z.array(z.string()).describe('Component ids exactly as listed. Put every one you need in this one list.')
  })
});


const proposeBatchTool = tool(placeholder, {
  name: 'ProposeBatch',
  description: 'Propose ONE prep batch: components that share a cooking method, cooked together on one prep day. Put in everything that sensibly shares the heat and fits the session time. The batch will be checked by code for shelf life, capacity and time.',
  schema: z.object({
    component_ids: z.array(z.string()).describe('Component ids exactly as listed. All must use the same method.'),
    day: z.number().describe(`The prep day to cook on. ${DAY} It must not be later than the first day any of these is eaten.`),
    method: z.enum(METHODS).describe('The one method this batch uses. counter means no heat: chopping, mixing, assembling.'),
    reason: z.string().describe(REASON)
  })
});

const noMoreBatchesTool = tool(placeholder, {
  name: 'NoMoreBatches',
  description: 'Report that planning is finished. Only use this when the list of unplanned components is empty.',
  schema: z.object({ reason: z.string().describe(REASON) })
});


const splitBatchTool = tool(placeholder, {
  name: 'SplitBatch',
  description: 'Fix the batch by making it smaller: keep only some components. The ones dropped go back to the unplanned list for a later batch. Use when some would be too old, or the batch is over capacity or over time.',
  schema: z.object({
    keep_ids: z.array(z.string()).describe('The component ids to KEEP in this batch.'),
    reason: z.string().describe(REASON)
  })
});

const freezeSomeTool = tool(placeholder, {
  name: 'FreezeSome',
  description: 'Fix the batch by freezing part of it after cooking, so it lasts until it is eaten (thaw it in the fridge the night before). Only for components that freeze. Use when one would be too old in the fridge.',
  schema: z.object({
    freeze_ids: z.array(z.string()).describe('The component ids to freeze after cooking.'),
    reason: z.string().describe(REASON)
  })
});

const moveDayTool = tool(placeholder, {
  name: 'MoveDay',
  description: 'Fix the batch by cooking it on the other prep day. Use when the day is after something is eaten, or the other prep day would keep everything fresh enough or has more time.',
  schema: z.object({
    day: z.number().describe(`The new prep day. ${DAY}`),
    reason: z.string().describe(REASON)
  })
});

const addToBatchTool = tool(placeholder, {
  name: 'AddToBatch',
  description: 'Make better use of the heat: add more components that use the same method to this batch. Use when told that other components would also work in this batch.',
  schema: z.object({
    add_ids: z.array(z.string()).describe('The component ids to add.'),
    freeze_ids: z.array(z.string()).optional().describe('Of the added ids, the ones that must be frozen after cooking to last until they are eaten.'),
    reason: z.string().describe(REASON)
  })
});

const keepAsIsTool = tool(placeholder, {
  name: 'KeepAsIs',
  description: 'Keep the batch unchanged even though more could be added, because there is a good reason (fresher later, too much for one session). Does not fix real problems like food that would be too old.',
  schema: z.object({ reason: z.string().describe(REASON) })
});

const proposeTools = [listUnplannedTool, getComponentFactsTool, proposeBatchTool, noMoreBatchesTool];
const reviseTools = [splitBatchTool, freezeSomeTool, moveDayTool, addToBatchTool, keepAsIsTool];
const LOOKUPS = ['list_unplanned', 'get_component_facts'];
const FIXES = reviseTools.map(t => t.name);

module.exports = { proposeTools, reviseTools, LOOKUPS, FIXES, METHODS };
