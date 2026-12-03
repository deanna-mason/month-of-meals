// One function per API call (lib/app.js). Each returns { ok, status, data } (or { stream } for server-sent events); a
// dead server is { ok: false, status: 0 }, so a screen never catches. A last { signal } cancels: { aborted: true }.

const NO_SERVER = 'The planner isn\'t answering. Is the server running?';
const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function call(url, { method = 'GET', body, signal } = {}) {
  const cut = () => ({ ok: false, status: 0, aborted: true, data: null });
  let res;
  try {
    res = await fetch(url, { method, signal, headers: body === undefined ? undefined : JSON_HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    return signal?.aborted ? cut() : { ok: false, status: 0, data: { error: NO_SERVER } };
  }
  if (res.ok && (res.headers.get('Content-Type') || '').includes('text/event-stream')) return { ok: true, status: res.status, stream: res };
  const data = await res.json().catch(() => (res.ok ? null : { error: `The server said ${res.status}.` }));
  if (signal?.aborted) return cut();
  return { ok: res.ok, status: res.status, data };
}

const id = planId => encodeURIComponent(planId);

// the profile and the day targets it gives: { profile, targets }; 400 { error, details[] }
export const preview = (profile, { signal } = {}) => call('/api/intake/preview', { method: 'POST', body: profile, signal });
// typed food words -> { matches: [{ text, fdcId | null, name }] } (1 to 30 names, each up to 80 characters)
export const matchFoods = (names, { signal } = {}) => call('/api/foods/match', { method: 'POST', body: { names }, signal });
export const startPlan = (profile, { signal } = {}) => call('/api/plans', { method: 'POST', body: profile, signal });
export const reply = (planId, body, { signal } = {}) => call(`/api/plans/${id(planId)}/reply`, { method: 'POST', body, signal });
export const retry = (planId, { signal } = {}) => call(`/api/plans/${id(planId)}/retry`, { method: 'POST', signal });
// { slotId, recipeId } or { slotId, foodId }: events, 202 { slotId, fill } or 200 { slotId, week, fill, plan,
// message }
export const swap = (planId, body, { signal } = {}) => call(`/api/plans/${id(planId)}/swaps`, { method: 'POST', body, signal });
// 404 means it's already gone
export const unswap = (planId, slotId, { signal } = {}) => call(`/api/plans/${id(planId)}/swaps/${encodeURIComponent(slotId)}`, { method: 'DELETE', signal });
export const dislike = (planId, slotId, { signal } = {}) => call(`/api/plans/${id(planId)}/dislike`, { method: 'POST', body: { slotId }, signal });
export const putProfile = (planId, profile, { signal } = {}) => call(`/api/plans/${id(planId)}/profile`, { method: 'PUT', body: { profile }, signal });
// one meal's recipe card, sized to its batch (the queued swap's dish when one waits): 404 when it has none
export const card = (planId, slotId, { signal } = {}) => call(`/api/plans/${id(planId)}/cards/${encodeURIComponent(slotId)}`, { signal });
// how many sheets each printable section is, and the drawings on them: { fridge, shopping, recipes, prep, pictures }
export const printSummary = (planId, { signal } = {}) => call(`/api/plans/${id(planId)}/print-summary`, { signal });
export const printUrl = (planId, params = {}) => {
  const q = new URLSearchParams(params).toString();
  return `/plans/${id(planId)}/print${q ? `?${q}` : ''}`;
};

// the first step sends only a few keys, so fill the rest
const STATUS_DEFAULTS = {
  approved: [], targets: null, weeks: [], waitingFor: null, failed: null, done: false, prep: {},
  swaps: {}, changes: {}, swapFoods: [], dislikes: { recipes: [], foods: [] }, profile: null, pendingProfile: null
};
// 404 unknown plan, 410 { error, profile } a plan from an older version
export async function getPlan(planId, { signal } = {}) {
  const r = await call(`/api/plans/${id(planId)}`, { signal });
  if (r.ok && r.data) r.data = { ...STATUS_DEFAULTS, ...r.data };
  return r;
}

// "event: x / data: {...}" blocks until the stream ends; ":" lines are heartbeats; one bad block is skipped. A
// dropped connection just ends the read: the plan keeps going on the server and a GET catches up.
export async function readEvents(res, onEvent) {
  try {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        if (block.startsWith(':')) continue;
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        let parsed;
        try { parsed = JSON.parse(data); } catch { continue; }
        if (event) {
          try { onEvent(event, parsed); } catch (error) { console.error(error); }
        }
      }
    }
  } catch {
  }
}
