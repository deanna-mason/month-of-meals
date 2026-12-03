const { MongoClient } = require('mongodb');
const { DB_NAME } = require('./config');

let shared;
function getDb() {
  if (!shared) {
    if (!process.env.MONGODB_URI) return Promise.reject(new Error('MONGODB_URI is not set. Put it in .env'));
    const client = new MongoClient(process.env.MONGODB_URI);
    shared = client.connect().then(() => ({ client, db: client.db(DB_NAME) }));
    // a failed connect is forgotten so the next call tries again
    shared.catch(() => { shared = undefined; });
  }
  return shared;
}

async function insertNew(collection, docs) {
  try {
    await collection.insertMany(docs, { ordered: false });
  } catch (error) {
    const onlyDuplicates = error.writeErrors?.length && error.writeErrors.every(w => w.code === 11000);
    if (!onlyDuplicates) throw error;
  }
  return docs.length;
}

module.exports = { getDb, insertNew };
