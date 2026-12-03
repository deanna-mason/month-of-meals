const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { graphMarkdown, readmeWithGraph, OUT, README } = require('../../scripts/draw-graph');

test('docs/graph.md matches the graph (run npm run graph:draw after changing the wiring)', async () => {
  assert.equal(fs.readFileSync(OUT, 'utf8'), await graphMarkdown());
});

test('README.md shows the same diagram, between its graph markers (npm run graph:draw)', async () => {
  const readme = fs.readFileSync(README, 'utf8');
  assert.equal(readme, await readmeWithGraph(readme));
  assert.match(readme, /```mermaid/);
});
