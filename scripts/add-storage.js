// $set the storage field on the foods already in Atlas (the NEW cluster only).
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { DB_NAME } = require('../lib/config');
const { checkTarget } = require('./upload');

// One update per food; foods with no match get storage: null so a re-run clears stale matches.
function storageUpdates(fdcIds, storage) {
  return fdcIds.map(fdcId => ({ updateOne: { filter: { fdcId }, update: { $set: { storage: storage[fdcId] ?? null } } } }));
}

async function addStorageTo(db, { uri, oldUri, storage, log }) {
  const sample = await db.collection('recipes').findOne({ embedding: { $exists: true } }, { projection: { embedding: 1 } });
  const e = sample?.embedding;
  const sampleDims = e ? (e.toFloat32Array ? e.toFloat32Array().length : e.length) : null;
  const problem = checkTarget({ uri, oldUri, sampleDims });
  if (problem) return problem;
  const foods = db.collection('foods');
  const ids = (await foods.find({}, { projection: { _id: 0, fdcId: 1 } }).toArray()).map(f => f.fdcId);
  const ops = storageUpdates(ids, storage);
  for (let i = 0; i < ops.length; i += 1000) await foods.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
  log(`foods: storage set on ${ops.length} (${ids.filter(id => storage[id]).length} with times)`);
  return null;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const oldUri = process.env.OLD_MONGODB_URI;
  const early = checkTarget({ uri, oldUri, sampleDims: null });
  if (early) { console.error(early); process.exit(1); }
  const storage = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'storage.json'), 'utf8'));
  const client = new MongoClient(uri);
  try {
    await client.connect();
    const problem = await addStorageTo(client.db(DB_NAME), { uri, oldUri, storage, log: console.log });
    if (problem) { console.error(problem); process.exit(1); }
  } finally {
    await client.close();
  }
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exit(1); });

module.exports = { storageUpdates, addStorageTo };
