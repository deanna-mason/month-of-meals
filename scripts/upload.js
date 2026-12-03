const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { DB_NAME, DIMS } = require('../lib/config');
const { insertNew } = require('../lib/db');
const { toBinary, loadF32 } = require('../lib/vectors');

// The old cluster has 4096-number recipes; this script must never touch it.
function checkTarget({ uri, oldUri, sampleDims }) {
  if (!uri) return "MONGODB_URI is not set. Put the NEW cluster's connection string in .env";
  if (oldUri && uri === oldUri) return 'MONGODB_URI is the OLD cluster. Put the NEW cluster in MONGODB_URI.';
  if (sampleDims !== null && sampleDims !== undefined && sampleDims !== 1024) return `recipes here have ${sampleDims}-number vectors: this looks like the OLD cluster. Stopping.`;
  return null;
}

function toUploadDocs(docs, vectors, dims) {
  if (vectors.length / dims !== docs.length) throw new Error(`${vectors.length / dims} vectors for ${docs.length} docs`);
  return docs.map((d, i) => ({ ...d, embedding: toBinary(Array.from(vectors.subarray(i * dims, (i + 1) * dims))) }));
}

function loadDocs(name) {
  const dir = path.join(__dirname, '..', 'data');
  const docs = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  return toUploadDocs(docs, loadF32(path.join(dir, `${name}.f32`), DIMS), DIMS);
}

async function uploadTo(db, { uri, oldUri, replace, loadDocs, log }) {
  const sample = await db.collection('recipes').findOne({ embedding: { $exists: true } }, { projection: { embedding: 1 } });
  const e = sample?.embedding;
  const sampleDims = e ? (e.toFloat32Array ? e.toFloat32Array().length : e.length) : null;
  const problem = checkTarget({ uri, oldUri, sampleDims });
  if (problem) return problem;

  for (const name of ['foods', 'recipes']) {
    const docs = loadDocs(name);
    // a rebuild changes docs under the same _id; insertNew would skip them, so drop the old ones first
    if (replace) await db.collection(name).deleteMany({});
    for (let i = 0; i < docs.length; i += 500) await insertNew(db.collection(name), docs.slice(i, i + 500));
    log(`${name}: ${docs.length} uploaded (${replace ? 'replaced the old ones' : 'existing ones skipped'})`);
  }
  return null;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const oldUri = process.env.OLD_MONGODB_URI;
  const replace = process.argv.includes('--replace');
  const early = checkTarget({ uri, oldUri, sampleDims: null });
  if (early) { console.error(early); process.exit(1); }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    const problem = await uploadTo(client.db(DB_NAME), { uri, oldUri, replace, loadDocs, log: console.log });
    if (problem) { console.error(problem); process.exit(1); }
    console.log('Create these two Atlas Vector Search indexes (JSON editor) on mealplan.foods → food_vector_index and mealplan.recipes → recipe_vector_index:');
    console.log(`  ${path.join(__dirname, '..', 'docs', 'vector-index-foods.json')}`);
    console.log(`  ${path.join(__dirname, '..', 'docs', 'vector-index-recipes.json')}`);
  } finally {
    await client.close();
  }
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exit(1); });

module.exports = { toUploadDocs, checkTarget, uploadTo };
