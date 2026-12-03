const { OpenAIEmbeddings } = require('@langchain/openai');
const { LLM_BASE_URL, LLM_API_KEY, EMBED_MODEL, DIMS } = require('./config');

// Qwen3 queries carry an instruction; documents don't.
const INSTRUCTIONS = {
  recipe: 'Instruct: Given a meal request, find recipes that fit it\nQuery: ',
  food: 'Instruct: Given a recipe ingredient or food name, find the matching USDA food\nQuery: '
};

// Qwen3 vectors can be cut short: keep the first numbers, rescale to length 1
function shorten(vector, dims = DIMS) {
  const v = vector.slice(0, dims);
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n === 0 ? v.map(() => 0) : v.map(x => x / n);
}

function defaultBase() {
  return new OpenAIEmbeddings({ configuration: { baseURL: LLM_BASE_URL }, model: EMBED_MODEL, apiKey: LLM_API_KEY });
}

// a typo'd kind would otherwise embed "undefined..." and quietly return poor matches
function instruction(kind) {
  if (!Object.hasOwn(INSTRUCTIONS, kind)) throw new Error(`Unknown embedding kind: ${kind}`);
  return INSTRUCTIONS[kind];
}

function makeEmbedder(base = defaultBase()) {
  return {
    query: async (text, kind) => shorten(await base.embedQuery(instruction(kind) + text)),
    // many asks at once: one round trip instead of one per ask
    queries: async (texts, kind) => { const ins = instruction(kind); return (await base.embedDocuments(texts.map(t => ins + t))).map(v => shorten(v)); },
    documents: async texts => (await base.embedDocuments(texts)).map(v => shorten(v))
  };
}

module.exports = { INSTRUCTIONS, shorten, makeEmbedder };
