// Writes each drawing's padBottom, padTop and foodWidth (shares of its size, measured from alpha via macOS `sips`) into
// public/art/manifest.json, so the shelf stands plates on the plank and the Chef's diagram ends labels on the food.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const PUBLIC = path.join(__dirname, '..', 'public');
const MANIFEST = path.join(PUBLIC, 'art', 'manifest.json');
// a pixel this faint (alpha out of 255) counts as empty: soft edges and stray specks don't hold the drawing up
const ALPHA_MIN = 16;

// an 8-bit RGBA or RGB PNG, not interlaced (what sips writes) -> { width, height, channels, pixels }
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let at = 8;
  let width, height, depth, type, interlace;
  const data = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const kind = buf.toString('ascii', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (kind === 'IHDR') [width, height, depth, type, interlace] = [body.readUInt32BE(0), body.readUInt32BE(4), body[8], body[9], body[12]];
    else if (kind === 'IDAT') data.push(body);
    else if (kind === 'IEND') break;
    at += 12 + len;
  }
  if (depth !== 8 || ![2, 6].includes(type) || interlace) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`);
  const channels = type === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      pixels[y * stride + x] = v & 255;
    }
  }
  return { width, height, channels, pixels };
}

// the share of the height under the last row with a visible pixel, to 3 places (a picture with no alpha: 0)
function padBottom({ width, height, channels, pixels }) {
  if (channels !== 4) return 0;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) if (pixels[(y * width + x) * 4 + 3] >= ALPHA_MIN) return Math.round(((height - 1 - y) / height) * 1000) / 1000;
  }
  return 0;
}

// the share of the height above the first row with a visible pixel (a picture with no alpha, or nothing visible: 0)
function padTop({ width, height, channels, pixels }) {
  if (channels !== 4) return 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (pixels[(y * width + x) * 4 + 3] >= ALPHA_MIN) return Math.round((y / height) * 1000) / 1000;
  }
  return 0;
}

// the share of the width from the first to the last column with a visible pixel (nothing visible, or no alpha: 1)
function foodWidth({ width, height, channels, pixels }) {
  if (channels !== 4) return 1;
  let left = width, right = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] >= ALPHA_MIN) { if (x < left) left = x; if (x > right) right = x; }
    }
  }
  return right < 0 ? 1 : Math.round(((right - left + 1) / width) * 1000) / 1000;
}

// a .webp (or any file sips reads) -> { padTop, padBottom, foodWidth }
function measurePads(file) {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'art-pad-')), 'x.png');
  try {
    execFileSync('sips', ['-s', 'format', 'png', file, '--out', tmp], { stdio: 'ignore' });
    const img = decodePng(fs.readFileSync(tmp));
    return { padTop: padTop(img), padBottom: padBottom(img), foodWidth: foodWidth(img) };
  } finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
}
const measure = file => measurePads(file).padBottom;

function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  for (const x of [...manifest.dishes, ...manifest.ingredients]) Object.assign(x, measurePads(path.join(PUBLIC, x.file)));
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 1) + '\n');
  const pads = manifest.dishes.map(x => x.padBottom).sort((a, b) => a - b);
  console.log(`padTop, padBottom and foodWidth written for ${manifest.dishes.length} dishes and ${manifest.ingredients.length} ingredients; dishes ${pads[0]}..${pads.at(-1)}`);
}

module.exports = { decodePng, padBottom, padTop, foodWidth, measure, measurePads, main, ALPHA_MIN };
if (require.main === module) main();
