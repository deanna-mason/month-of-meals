const MODEL_DOWN = "Can't reach the model server. Is it running, and is LLM_BASE_URL right?";
const DB_DOWN = "Can't reach the recipe database right now. Try again in a minute.";

function friendlyError(error) {
  const message = String(error?.message || error);
  if (/Mongo|querySrv|Server selection|authentication/i.test(message) || error?.name?.startsWith?.('Mongo')) return DB_DOWN;
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|fetch failed|Connection error|timed out/i.test(message)) return MODEL_DOWN;
  return 'Something went wrong. Check the server log.';
}
module.exports = { friendlyError, MODEL_DOWN, DB_DOWN };
