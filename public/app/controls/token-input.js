// A token input: a word plus Enter or comma makes a pill with ×. values is the settings list, changed in place.
// check(word) -> { known, suggestion } ambers an unknown word; makeItem/format/onAdd serve the pantry.
import { h } from '../dom.js';
import { removablePill } from './pills.js';

const model = window.intakeModel;
let uid = 0;

// The recipes' ingredient words (/known-foods.json, built by scripts/build-known-foods.js), fetched once for the
// whole visit. A list that can't be fetched checks nothing (every word counts as known: no nudge beats a wrong one).
let known;
export function foodCheck(word) {
  known ??= fetch('/known-foods.json').then(r => (r.ok ? r.json() : null)).catch(() => null);
  return known.then(data => (data && window.foodCheck ? window.foodCheck.checkFood(word, data) : { known: true, suggestion: null }));
}

export function tokenInput({ label, help, placeholder = 'Type a food, then Enter', values, onChange = () => {}, check, kept = [], makeItem = w => w, format, onAdd, autofocus }) {
  const id = `tok-${++uid}`;
  const helpId = help ? `${id}-help` : null;
  const notesId = `${id}-notes`;
  // word -> its check result (only for words checked this visit)
  const results = new Map();
  const typedOf = item => String(item?.text ?? item).toLowerCase();

  const input = h('input', {
    id, type: 'text', autocomplete: 'off', placeholder, autofocus,
    'aria-describedby': [helpId, notesId].filter(Boolean).join(' '),
    onkeydown: e => {
      // Enter adds the word here; it doesn't do the screen's main action
      if (e.key === 'Enter') { e.preventDefault(); addTyped(); }
      if (e.key === 'Backspace' && !input.value && values.length) { e.preventDefault(); remove(values[values.length - 1]); }
    },
    oninput: () => { if (input.value.includes(',')) addTyped(); },
    onblur: () => addTyped()
  });
  const pills = h('span', { class: 'token-pills' });
  const box = h('div', { class: 'token-box', onclick: e => { if (e.target === box || e.target === pills) input.focus(); } }, pills, input);
  const notes = h('div', { class: 'token-notes', id: notesId, 'aria-live': 'polite' });
  const said = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const el = h('div', { class: 'field token-field' },
    h('label', { for: id }, label),
    help ? h('p', { class: 'help', id: helpId }, help) : null,
    box, notes, said);

  const isWarn = word => check && !kept.includes(word) && results.get(word)?.known === false;

  function addTyped() {
    const words = model.splitWords(input.value);
    input.value = '';
    const fresh = words.filter(w => !values.some(v => typedOf(v) === w));
    if (!fresh.length) return;
    const items = fresh.map(makeItem);
    values.push(...items);
    onChange();
    refresh();
    if (check) for (const w of fresh) runCheck(w);
    onAdd?.(items);
  }

  async function runCheck(word) {
    const r = await check(word);
    results.set(word, r);
    if (values.includes(word)) refresh();
  }

  function remove(item) {
    const i = values.indexOf(item);
    if (i >= 0) values.splice(i, 1);
    said.textContent = `Removed ${format ? format(item).text : item}.`;
    onChange();
    refresh();
    input.focus();
  }

  // the suggestion in place of the typed word (where it was on the list; once, if it's there already)
  function useSuggestion(word, suggestion) {
    const i = values.indexOf(word);
    if (i < 0) return;
    if (values.includes(suggestion)) values.splice(i, 1);
    else values.splice(i, 1, suggestion);
    results.set(suggestion, { known: true, suggestion: null });
    onChange();
    refresh();
    input.focus();
  }

  function refresh() {
    pills.replaceChildren(...values.map(item => {
      const f = format ? format(item) : { text: String(item) };
      return removablePill({ text: f.text, busy: f.busy, warn: isWarn(item), onRemove: () => remove(item) });
    }));
    notes.replaceChildren(...values.filter(isWarn).map(word => {
      const { suggestion } = results.get(word);
      return h('div', { class: 'token-note' },
        h('p', {}, model.unknownFoodNote(word, suggestion)),
        h('div', { class: 'token-note-actions' },
          suggestion ? h('button', { type: 'button', class: 'btn outline small', onclick: () => useSuggestion(word, suggestion) }, suggestion) : null,
          h('button', { type: 'button', class: 'btn outline small', onclick: () => { if (!kept.includes(word)) kept.push(word); onChange(); refresh(); input.focus(); } }, 'Keep it anyway')));
    }));
  }

  refresh();
  // words already on the list (a saved draft) are checked too, so an old typo still shows
  if (check) for (const w of values) if (typeof w === 'string' && !kept.includes(w)) runCheck(w);
  return { el, input, refresh };
}
