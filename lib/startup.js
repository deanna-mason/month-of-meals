// The .env check at startup: env in -> { errors, warnings }. Only names are said, never values.
const NEEDED = ['MONGODB_URI', 'LLM_API_KEY'];
const NO_JEV = "TYPESAFE_API_KEY not set: JEV is off, so each pick uses the search's top result";

const isSet = v => typeof v === 'string' && v.trim() !== '';

function checkEnv(env) {
  const errors = NEEDED.filter(name => !isSet(env[name])).map(name => `${name} is missing from .env: see README, Running it`);
  // JEV is optional: without its key every pick falls back to the search's #1 (lib/jev.js)
  const warnings = isSet(env.TYPESAFE_API_KEY) ? [] : [NO_JEV];
  return { errors, warnings };
}

module.exports = { checkEnv };
