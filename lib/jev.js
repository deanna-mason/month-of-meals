// JEV (TypeSafe's decision model) picks one recipe per slot. Any failure falls back to search's #1.
const { JEV_URL, JEV_MODEL, JEV_TIMEOUT_MS } = require('./config');

const ALSO_GOOD = 2;   // runners-up kept per slot for the one-tap "Also good" swap

const optionText = c => `${c.line} | main: ${(c.names || []).slice(0, 8).join(', ')}`;

// slots: [{ id, kind, label, theme, ask, budget, candidates }], candidates from retrieve, best first.
// Only slots with 2+ candidates are asked; keys are q1, q2… (a fix may ask two lunches at once).
function buildRequest(slots, profile = {}) {
  const questions = {};
  slots.forEach((s, i) => {
    const criteria = {};
    s.candidates.forEach((c, n) => { criteria[`r${n + 1}`] = optionText(c); });
    const where = [s.label, s.kind].filter(Boolean).join(' ');
    const theme = s.theme ? `, in a ${s.theme} part of the week` : '';
    questions[`q${i + 1}`] = { type: 'choice', instructions: `Which recipe best fits ${where}, asked for "${s.ask || s.kind}"${theme}, for this person?`, criteria };
  });
  const state = {
    person: { likes: profile.likes || [], dislikes: profile.dislikes || [], cuisines: profile.cuisines || [], goal: profile.about?.goal },
    slots: slots.map(s => ({ meal: s.kind, days: s.label, theme: s.theme, ask: s.ask, kcal: s.budget?.kcal, protein: s.budget?.protein }))
  };
  return { model: JEV_MODEL, state, questions };
}

// One answer -> the candidates ranked by JEV's probabilities, its choice first; null when unusable.
function rankByAnswer(answer, candidates) {
  const chosen = Number(String(answer?.choice || '').replace(/^r/, '')) - 1;
  if (!Number.isInteger(chosen) || !candidates[chosen]) return null;
  const p = answer.probabilities || {};
  const rest = candidates.map((c, n) => ({ candidate: c, p: Number(p[`r${n + 1}`]) || 0, n })).filter(r => r.n !== chosen);
  rest.sort((a, b) => b.p - a.p || a.n - b.n);
  return [{ candidate: candidates[chosen], p: Number(p[`r${chosen + 1}`]) || null }, ...rest.map(({ candidate, p }) => ({ candidate, p }))];
}

// search order with no probabilities: the fallback ranking
const bySearch = candidates => candidates.map(candidate => ({ candidate, p: null }));

// The live sender: one POST with the .env key and a timeout; throws on any failure.
function makeSend({ apiKey = process.env.TYPESAFE_API_KEY, url = JEV_URL, timeoutMs = JEV_TIMEOUT_MS, fetch = globalThis.fetch } = {}) {
  return async body => {
    if (!apiKey) throw new Error('no TYPESAFE_API_KEY in .env');
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`JEV ${res.status}: ${JSON.stringify(data).slice(0, 200)}`);
    return data;
  };
}

// -> { picks: { [slotId]: { candidate, confidence, source, alsoGood: [{ candidate, p }] } }, notes, ms, usage }
// source: 'jev' | 'only' (one candidate, JEV not asked) | 'none' (no candidates) | 'fallback' (search's #1)
async function pickRecipes(slots, { profile, send = makeSend() } = {}) {
  const picks = {};
  const notes = [];
  const asked = slots.filter(s => s.candidates?.length > 1);
  const rankings = {};
  let ms = 0;
  let usage = null;

  if (asked.length) {
    const started = Date.now();
    try {
      const body = await send(buildRequest(asked, profile));
      usage = body.usage || null;
      asked.forEach((s, i) => {
        const answer = body.answers?.[`q${i + 1}`];
        const ranked = rankByAnswer(answer, s.candidates);
        if (ranked) rankings[s.id] = { ranked, confidence: answer.confidence ?? null, source: 'jev' };
        else notes.push(`${s.id}: JEV gave no usable answer, took search's #1`);
      });
    } catch (error) {
      const why = error.name === 'TimeoutError' ? 'timed out' : error.message;
      notes.push(`JEV ${why}: took search's #1 for ${asked.map(s => s.id).join(', ')}`);
    }
    ms = Date.now() - started;
  }

  // the same recipe can't fill two slots: a later slot walks down its list to the next one not taken
  const taken = new Set();
  const lists = {};
  for (const s of slots) {
    const cands = s.candidates || [];
    if (!cands.length) { picks[s.id] = { candidate: null, confidence: null, source: 'none', alsoGood: [] }; continue; }
    const r = rankings[s.id] || { ranked: bySearch(cands), confidence: null, source: cands.length === 1 ? 'only' : 'fallback' };
    const free = r.ranked.filter(x => !taken.has(x.candidate.recipeId));
    if (!free.length) { picks[s.id] = { candidate: null, confidence: null, source: 'none', alsoGood: [] }; notes.push(`${s.id}: every candidate was already picked`); continue; }
    if (free[0] !== r.ranked[0]) notes.push(`${s.id}: first choice already picked, took the next`);
    taken.add(free[0].candidate.recipeId);
    lists[s.id] = free;
    picks[s.id] = { candidate: free[0].candidate, confidence: free[0] === r.ranked[0] ? r.confidence : null, source: r.source, alsoGood: [] };
  }
  // runners-up last, so none of them is a recipe another slot just took
  for (const [id, free] of Object.entries(lists)) picks[id].alsoGood = free.slice(1).filter(x => !taken.has(x.candidate.recipeId)).slice(0, ALSO_GOOD);
  return { picks, notes, ms, usage };
}

module.exports = { pickRecipes, makeSend, buildRequest, rankByAnswer, optionText, ALSO_GOOD };
