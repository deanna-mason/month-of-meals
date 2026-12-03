const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../public/art/manifest.json');
const { RENAME } = require('../scripts/art-import');

const pub = path.join(__dirname, '..', 'public');
// the art review folder sits outside this repo; this check is skipped when it isn't there
const DESIGN = path.join(process.env.ART_SRC || path.join(__dirname, '..', '..', 'design', 'art-2026-11'), 'review', 'decisions.json');

test('art manifest: every manifest file exists on disk', () => {
  for (const x of [...manifest.dishes, ...manifest.ingredients]) {
    assert.ok(x.file.startsWith('/art/'), x.file);
    assert.ok(fs.existsSync(path.join(pub, x.file)), x.file);
  }
  for (const i of manifest.ingredients) assert.ok(i.words.length > 0 && i.words.every(w => w === w.toLowerCase()), i.name);
});

test('art manifest: no rejected drawing is in the manifest', { skip: !fs.existsSync(DESIGN) }, () => {
  const decisions = JSON.parse(fs.readFileSync(DESIGN, 'utf8'));
  const names = new Set([...manifest.dishes, ...manifest.ingredients].map(x => x.name));
  // a rejected original name may be present only as its approved redo (e.g. avocado-toast-2 saved as avocado-toast)
  const redos = new Set(Object.values(RENAME));
  for (const [n, d] of Object.entries(decisions)) {
    if (d === 'rejected') assert.ok(!names.has(n) || redos.has(n), n);
    if (d === 'approved') assert.ok(names.has(RENAME[n] || n), n);
  }
  assert.ok(!names.has('carrots'));
});

test('art manifest: carrots resolves to baby-carrots', () => {
  assert.equal(manifest.aliases.carrots, 'baby-carrots');
  assert.ok(manifest.ingredients.some(i => i.name === 'baby-carrots'));
});

const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const artPad = require('../scripts/art-pad');

// a tiny RGBA PNG: rows given as alpha values (one per row, every pixel in the row alike), each row filtered with Up
function png(width, rowAlphas) {
  const chunk = (kind, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    return Buffer.concat([len, Buffer.from(kind, 'ascii'), body, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(rowAlphas.length, 4); ihdr[8] = 8; ihdr[9] = 6;
  let prev = Buffer.alloc(width * 4);
  const rows = rowAlphas.map(a => {
    const row = Buffer.alloc(width * 4);
    for (let x = 0; x < width; x++) row.set([200, 100, 50, a], x * 4);
    const up = Buffer.from(row.map((v, i) => (v - prev[i]) & 255));
    prev = row;
    return Buffer.concat([Buffer.from([2]), up]);
  });
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('art-pad: padBottom is the share of the height under the last visible row (faint pixels count as empty)', () => {
  const img = artPad.decodePng(png(3, [0, 255, 255, 255, 255, 255, 8, 0, 0, 0]));
  assert.equal(img.pixels[5 * 12 + 3], 255);
  assert.equal(artPad.padBottom(img), 0.4);
  assert.equal(artPad.padBottom(artPad.decodePng(png(2, [255, 255]))), 0);
  assert.equal(artPad.padBottom(artPad.decodePng(png(2, [0, 0]))), 0);
});

test('art-pad: padTop is the share of the height above the first visible row (F8: the diagram\'s lines end on the food)', () => {
  assert.equal(artPad.padTop(artPad.decodePng(png(3, [0, 8, 0, 255, 255, 255, 255, 0, 0, 0]))), 0.3);
  assert.equal(artPad.padTop(artPad.decodePng(png(2, [255, 255]))), 0);
  assert.equal(artPad.padTop(artPad.decodePng(png(2, [0, 0]))), 0);
});

test('art-pad: foodWidth is the share of the width from the first to the last visible column', () => {
  // 10 x 2, visible in columns 2..6 of row 1 only
  const pixels = Buffer.alloc(10 * 2 * 4);
  for (let x = 2; x <= 6; x++) pixels[(10 + x) * 4 + 3] = 255;
  pixels[(10 + 8) * 4 + 3] = 8; // too faint to count
  assert.equal(artPad.foodWidth({ width: 10, height: 2, channels: 4, pixels }), 0.5);
  assert.equal(artPad.foodWidth({ width: 10, height: 2, channels: 4, pixels: Buffer.alloc(80) }), 1);
});

test('art manifest: every drawing has foodWidth, a share between 0.2 and 1', () => {
  for (const x of [...manifest.dishes, ...manifest.ingredients]) assert.ok(x.foodWidth >= 0.2 && x.foodWidth <= 1, `${x.name} ${x.foodWidth}`);
});

test('art manifest: every drawing has padTop, a share between 0 and 0.6', () => {
  for (const x of [...manifest.dishes, ...manifest.ingredients]) {
    assert.equal(typeof x.padTop, 'number', x.name);
    assert.ok(x.padTop >= 0 && x.padTop <= 0.6, `${x.name} ${x.padTop}`);
  }
});

test('art manifest: every drawing has padBottom, a share between 0 and 0.5', () => {
  for (const x of [...manifest.dishes, ...manifest.ingredients]) {
    assert.equal(typeof x.padBottom, 'number', x.name);
    assert.ok(x.padBottom >= 0 && x.padBottom <= 0.5, `${x.name} ${x.padBottom}`);
  }
});

let hasSips = false;
try { execFileSync('which', ['sips'], { stdio: 'ignore' }); hasSips = true; } catch { /* not a Mac */ }
test('art manifest: padBottom matches the files (a sample of dishes, measured again)', { skip: !hasSips && 'needs macOS sips' }, () => {
  const sample = manifest.dishes.filter((_, i) => i % 10 === 0);
  for (const x of sample) assert.equal(artPad.measure(path.join(pub, x.file)), x.padBottom, x.name);
  for (const x of sample) assert.deepEqual(artPad.measurePads(path.join(pub, x.file)), { padTop: x.padTop, padBottom: x.padBottom, foodWidth: x.foodWidth }, x.name);
});
