// Draws the planner graph from the compiled graph so the picture can't drift: npm run graph:draw writes
// docs/graph.md and the diagram between the graph:start / graph:end markers in README.md
const fs = require('fs'); const path = require('path');
const { graph } = require('../lib/graph');

const OUT = path.join(__dirname, '..', 'docs', 'graph.md');
const README = path.join(__dirname, '..', 'README.md');
const START = '<!-- graph:start (written by npm run graph:draw) -->';
const END = '<!-- graph:end -->';

const mermaidBlock = async () => ['```mermaid', (await graph.getGraphAsync()).drawMermaid().trim(), '```'].join('\n');

async function readmeWithGraph(readme = fs.readFileSync(README, 'utf8')) {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error('README.md has no graph:start / graph:end markers');
  return readme.slice(0, a + START.length) + '\n' + await mermaidBlock() + '\n' + readme.slice(b);
}

async function graphMarkdown() {
  return [
    '# Planner graph',
    '',
    'Drawn from `lib/graph/index.js` by `npm run graph:draw`. Solid lines always go on; dotted lines are a routing function\'s choices (`lib/graph/routing.js`).',
    '',
    '- `setup_month` (daily targets and an empty plan) → `draft_week` (the week\'s cuisines and anchor ingredients) → `fill_block`.',
    '- `fill_block` / `fix_week` → `retrieve` when any slot needs a recipe search, else straight to `build_plate`.',
    '- `retrieve` (vector search) → `pick_recipes` (JEV picks) → `build_plate`.',
    '- `build_plate` → `fill_block` for the next part of the week while building (4 parts: Mon+Tue, Wed+Thu, Fri+Sat, Sun), else `close_gaps`.',
    '- `close_gaps` (snacks for each day\'s calorie and protein gap) → `check_week`.',
    '- `check_week`, building: `fix_week` while there are problems and tries left (3), else `next_week` (the next week not approved), or `start_review` after the last one.',
    '- `next_week` → `draft_week` to build that week.',
    '- `check_week`, reviewing: `confirm_sodium` for days over a doctor\'s sodium limit; `fix_week` when a review change left problems and tries are left (3); else `ask_review`.',
    '- `ask_review` and `confirm_sodium` pause the graph for the person\'s reply (`interrupt`).',
    '- `read_review` → `approve`, `retrieve` (change meals: the same pick path as fixes; a meal the person didn\'t like comes this way too, with no model call), `check_week` (a swap from "Also good", or a \"didn\'t like it\" change that couldn\'t go in: the week says so), `close_gaps` (a snack the person didn\'t like: the week\'s snacks are made again), `rebuild_weeks` (the person edited their preferences) or `ask_review` (unclear).',
    '- `rebuild_weeks` keeps the approved weeks (noted "approved with your earlier settings") and makes every other week again, empty, with the new preferences → `draft_week` to build them like the first time; `start_review` then reviews from the first week not approved. With no week left to build (the plan was cut to the weeks already approved) → `start_prep`.',
    '- `approve` → `start_prep`, which starts that week\'s prep (the prep planner, run in the background; at the end of a build or rebuild it starts every week not approved) → `check_week` for the next week\'s review, or `collect_prep` once every week is approved → `shopping` → the end.',
    '- `confirm_sodium` → `fix_week` (one lower-salt try) or `check_week`.',
    '- `start_review` → `start_prep` (every week\'s prep starts) → `check_week` to review the first week not approved.',
    '- A step that fails (model server or Atlas down) stops the run where it is; `POST /api/plans/:id/retry` runs that step again from the last checkpoint, the first step (`setup_month`) included (`lib/graph/runs.js`).',
    '',
    await mermaidBlock(),
    ''
  ].join('\n');
}

if (require.main === module) {
  (async () => {
    fs.writeFileSync(OUT, await graphMarkdown());
    fs.writeFileSync(README, await readmeWithGraph());
    console.log('wrote docs/graph.md and the diagram in README.md');
  })();
}

module.exports = { graphMarkdown, readmeWithGraph, OUT, README };
