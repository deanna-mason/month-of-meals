const fs = require('fs'); const path = require('path');
const { makeEmbedder } = require('../lib/embeddings');
const { foodText } = require('../lib/usda/food-text');
const { DIMS } = require('../lib/config');

const dir = path.join(__dirname, '..', 'data');
const out = path.join(dir, 'foods.f32');
const partial = out + '.partial';
const countFile = out + '.count';
const BATCH = 32;

const isConnError = e => /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|fetch failed|Connection error|timed out/i
  .test(`${e?.message} ${e?.code} ${e?.cause?.code} ${e?.cause?.message}`);

async function main() {
  const foods = JSON.parse(fs.readFileSync(path.join(dir, 'foods.json'), 'utf8'));
  if (fs.existsSync(out)) return console.log(`${out} already exists; delete it to re-embed.`);
  let done = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, 'utf8')) || 0 : 0;
  if (!fs.existsSync(partial)) done = 0;
  fs.writeFileSync(partial, Buffer.alloc(0), { flag: 'a' });
  fs.truncateSync(partial, done * DIMS * 4);
  if (done) console.log(`resuming at ${done}/${foods.length}`);

  const embedder = makeEmbedder();
  for (let i = done, b = 0; i < foods.length; i += BATCH, b++) {
    const vectors = await embedder.documents(foods.slice(i, i + BATCH).map(foodText));
    const flat = new Float32Array(vectors.length * DIMS);
    vectors.forEach((v, r) => flat.set(v, r * DIMS));
    fs.appendFileSync(partial, Buffer.from(flat.buffer));
    fs.writeFileSync(countFile, String(i + vectors.length));
    if (b % 20 === 0) console.log(`${i + vectors.length}/${foods.length} foods embedded`);
  }
  fs.renameSync(partial, out);
  fs.unlinkSync(countFile);
  console.log(`wrote ${out} (${foods.length} rows)`);
}

main().catch(e => {
  if (isConnError(e)) { console.error("Can't reach the model server. Is it running, and is LLM_BASE_URL right?"); process.exit(1); }
  console.error(e); process.exit(1);
});
