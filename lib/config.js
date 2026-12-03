// Model names and the server in one place. LLM_API_KEY lives in .env (never commit it).
// Any OpenAI-compatible server works (a local open-source model, or a hosted one).
module.exports = {
  LLM_BASE_URL: process.env.LLM_BASE_URL || 'http://localhost:8080/v1',
  // without a key the server answers 401; the placeholder keeps the test suite runnable offline
  LLM_API_KEY: process.env.LLM_API_KEY || 'set-LLM_API_KEY-in-.env',
  CHAT_MODEL: process.env.LLM_CHAT_MODEL || 'Qwen3.8-Flash-Next',
  EMBED_MODEL: process.env.LLM_EMBED_MODEL || 'Qwen3-Embedding-8B',
  DIMS: 1024,
  // JEV (TypeSafe) picks the recipes; its key lives in .env as TYPESAFE_API_KEY
  JEV_URL: 'https://api.typesafe.ai/v1/systemone',
  JEV_MODEL: 'jev-latest',
  JEV_TIMEOUT_MS: 5000,
  DB_NAME: 'mealplan'
};
