// The chat model on the OpenAI-compatible model server. Thinking is off unless a node asks for it (it's slower and the picks don't need it).
const { ChatOpenAI } = require('@langchain/openai');
const { LLM_BASE_URL, LLM_API_KEY, CHAT_MODEL } = require('./config');

// Qwen3's chat template reads enable_thinking; it's sent through as an extra request field.
const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } };
// A busy model server once held a call for 3 minutes; healthy calls took up to 8 s (42 s thinking),
// so a stalled call gives up and retries.
const TIMEOUT_MS = 30000;
const THINKING_TIMEOUT_MS = 90000;
const MAX_RETRIES = 2;

function makeModel({ thinking = false } = {}) {
  return new ChatOpenAI({
    configuration: { baseURL: LLM_BASE_URL },
    model: CHAT_MODEL,
    apiKey: LLM_API_KEY,
    modelKwargs: thinking ? {} : NO_THINKING,
    timeout: thinking ? THINKING_TIMEOUT_MS : TIMEOUT_MS,
    maxRetries: MAX_RETRIES
  });
}

module.exports = { makeModel, NO_THINKING, TIMEOUT_MS, THINKING_TIMEOUT_MS };
