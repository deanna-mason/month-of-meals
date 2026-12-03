// Small DOM builders the screens share, so every pill group, number box and note looks and behaves the same.

// h('p', { class: 'lead' }, 'text', otherNode): attributes starting with "on" are listeners; false/null are skipped
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

let uid = 0;
const nextId = name => `${name}-${++uid}`;

// a hand-lettered step heading, with "Step 1 of 2" above it when given
export function heading(text, { kicker } = {}) {
  return h('header', { class: 'screen-head' },
    kicker ? h('p', { class: 'kicker' }, kicker) : null,
    h('h1', { class: 'hand' }, text));
}

// a choice of one: real radio buttons drawn as pills. options [{ label, value, disabled? }]; onChange(value)
export function pillGroup({ legend, name, options, value, onChange, help }) {
  const helpId = help ? nextId('help') : null;
  return h('fieldset', { class: 'field pills', 'aria-describedby': helpId },
    h('legend', {}, legend),
    h('div', { class: 'pill-row' }, options.map(o => h('label', { class: 'pill' },
      h('input', { type: 'radio', name, value: String(o.value), checked: String(o.value) === String(value), disabled: !!o.disabled, onchange: () => onChange(o.value) }),
      h('span', {}, o.label)))),
    help ? h('p', { class: 'help', id: helpId }, help) : null);
}

// a number box: typed as text so "1,500" works; the amber note under it is filled by setNote
export function numberField({ label, value, onInput, placeholder, big, unit, width, help, autofocus }) {
  const id = nextId('f');
  const noteId = `${id}-note`;
  const helpId = help ? `${id}-help` : null;
  const input = h('input', {
    id, type: 'text', inputmode: 'numeric', autocomplete: 'off', value: value ?? '', placeholder,
    'aria-describedby': [helpId, noteId].filter(Boolean).join(' '), autofocus,
    style: width ? `--w:${width}` : null,
    oninput: e => onInput(e.target.value)
  });
  const note = h('p', { class: 'note warn', id: noteId, role: 'status', hidden: true });
  const wrap = h('div', { class: `field num${big ? ' big' : ''}` },
    h('label', { for: id }, label),
    h('div', { class: 'num-box' }, input, unit ? h('span', { class: 'unit', 'aria-hidden': 'true' }, unit) : null),
    help ? h('p', { class: 'help', id: helpId }, help) : null,
    note);
  return { el: wrap, input, note };
}

export function setNote(note, text) {
  note.textContent = text || '';
  note.hidden = !text;
  note.closest('.field')?.classList.toggle('has-warn', !!text);
}

export function warnBox(lines) {
  const list = (Array.isArray(lines) ? lines : [lines]).filter(Boolean);
  return h('div', { class: 'warn-box', role: 'alert' }, list.map(l => h('p', {}, l)));
}
