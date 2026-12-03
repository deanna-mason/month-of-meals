// Is a typed food word one the recipe data knows? Apart from the DOM so tests can check it; also required by the
// server.
(function (root) {
  // lowercase, accents folded (jalapeño -> jalapeno), spaces collapsed
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  function forms(w) {
    const out = new Set([w]);
    if (w.endsWith('ies') && w.length > 4) out.add(w.slice(0, -3) + 'y');
    if (w.endsWith('es') && w.length > 3) out.add(w.slice(0, -2));
    if (w.endsWith('s') && w.length > 2) out.add(w.slice(0, -1));
    if (w.endsWith('y') && w.length > 2) out.add(w.slice(0, -1) + 'ies');
    // only a plausible English plural: es after s/x/z/ch/sh/o, s otherwise (berry -> berries is handled above)
    if (/(s|x|z|ch|sh|o)$/.test(w)) out.add(w + 'es');
    else if (!w.endsWith('y')) out.add(w + 's');
    return out;
  }

  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }

  // built once per data object (the page checks on every Enter). data is { known, suggest, respell } from
  // known-foods.json, or a plain array used as both lists.
  const cache = new WeakMap();
  function indexOf(data) {
    let ix = cache.get(data);
    if (ix) return ix;
    const knownList = Array.isArray(data) ? data : data.known || [];
    const suggestList = Array.isArray(data) ? data : data.suggest || [];
    const phrases = new Set(), words = new Set(), byLen = new Map(), seen = new Set();
    for (const raw of knownList) {
      const p = norm(raw);
      if (!p || phrases.has(p)) continue;
      phrases.add(p);
      for (const w of p.split(' ')) words.add(w);
    }
    const add = p => { if (seen.has(p)) return; seen.add(p); if (!byLen.has(p.length)) byLen.set(p.length, []); byLen.get(p.length).push(p); };
    const sWords = new Set();
    for (const raw of suggestList) {
      const p = norm(raw);
      if (!p) continue;
      add(p);
      for (const w of p.split(' ')) sWords.add(w);
    }
    for (const w of sWords) add(w);
    ix = { phrases, words, byLen };
    cache.set(data, ix);
    return ix;
  }

  const inKnown = (ix, w) => { for (const f of forms(w)) if (ix.words.has(f) || ix.phrases.has(f)) return true; return false; };

  function checkFood(word, data) {
    const w = norm(word);
    const none = { known: false, suggestion: null };
    if (!w) return none;
    const ix = indexOf(data || []);
    const yes = { known: true, suggestion: null };
    // a well-known misspelling (jalepeno, tomatoe): nudged even though some recipes spell it that way, and
    // checked first because the plural rules below would otherwise read "tomatoe" + s as "tomatoes"
    const respell = (!Array.isArray(data) && data && data.respell) || {};
    const parts0 = w.split(' ');
    const fixed = parts0.map(p => (Object.prototype.hasOwnProperty.call(respell, p) ? respell[p] : p));
    if (fixed.some((f, i) => f !== parts0[i])) return { known: false, suggestion: fixed.join(' ') };
    const spellings = new Set();
    for (const f of forms(w)) spellings.add(f);
    // a multi-word phrase: also its last word's other form ("black beans" -> "black bean")
    const parts = w.split(' ');
    if (parts.length > 1) for (const f of forms(parts[parts.length - 1])) spellings.add([...parts.slice(0, -1), f].join(' '));
    for (const s of spellings) if (ix.phrases.has(s)) return yes;
    // a whole word inside a known phrase ("spinach" in "baby spinach"), only for a one-word entry
    if (parts.length === 1) for (const s of spellings) if (ix.words.has(s)) return yes;
    // several words, each known on its own ("oat milk")
    if (parts.length > 1 && parts.every(p => inKnown(ix, p))) return yes;

    // fuzzy: nothing under 4 letters; one slip for 4-5 letters, two for 6+. Only from the suggestion list; the
    // shorter one wins a tie.
    if (w.length < 4) return none;
    const max = w.length >= 6 ? 2 : 1;
    let best = null, bestD = max + 1;
    for (let len = w.length - max; len <= w.length + max; len++) {
      if (len < 4) continue;
      for (const p of ix.byLen.get(len) || []) {
        const dist = distance(w, p, max);
        if (dist < bestD || (dist === bestD && best !== null && p.length < best.length)) { best = p; bestD = dist; }
      }
    }
    return { known: false, suggestion: best };
  }

  const api = { checkFood };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.foodCheck = api;
})(this);
