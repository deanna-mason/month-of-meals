// docs/graph.svg is drawn by hand for the README, so this keeps it honest: every node and every edge of the
// compiled graph appears in it exactly once (as data-node / data-edge attributes), and nothing else does.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { graph } = require('../../lib/graph');

const SVG = path.join(__dirname, '..', '..', 'docs', 'graph.svg');
const attrs = (svg, name) => [...svg.matchAll(new RegExp(`data-${name}="([^"]+)"`, 'g'))].map(m => m[1]);
const sorted = list => [...list].sort();

test('docs/graph.svg shows every node of the graph once, and no others', async () => {
  const svg = fs.readFileSync(SVG, 'utf8');
  const g = await graph.getGraphAsync();
  assert.deepEqual(sorted(attrs(svg, 'node')), sorted(Object.keys(g.nodes)));
});

test('docs/graph.svg draws every edge of the graph once (an arrow or a stub), and no others', async () => {
  const svg = fs.readFileSync(SVG, 'utf8');
  const g = await graph.getGraphAsync();
  assert.deepEqual(sorted(attrs(svg, 'edge')), sorted(g.edges.map(e => `${e.source}->${e.target}`)));
});

test('docs/graph.svg: a dashed arrow is a router\'s choice, a solid one always taken', async () => {
  const svg = fs.readFileSync(SVG, 'utf8');
  const g = await graph.getGraphAsync();
  const conditional = new Set(g.edges.filter(e => e.conditional).map(e => `${e.source}->${e.target}`));
  for (const m of svg.matchAll(/<[^>]*data-edge="([^"]+)"[^>]*>/g)) {
    assert.equal(/data-kind="choice"/.test(m[0]), conditional.has(m[1]), `${m[1]} should be ${conditional.has(m[1]) ? 'dashed (data-kind="choice")' : 'solid'}`);
  }
});
