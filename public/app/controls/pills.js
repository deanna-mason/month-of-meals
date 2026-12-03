// Pills you can tick several of: real checkboxes drawn as pills (dom.js pillGroup is the choice of one).
//   checkPills({ legend, options: [{ label, value, disabled? }], values, onChange(values), help, small })
import { h } from '../dom.js';

let uid = 0;

export function checkPills({ legend, options, values = [], onChange, help, small, hideLegend }) {
  const helpId = help ? `pills-help-${++uid}` : null;
  const ticked = new Set(values);
  const boxes = options.map(o => h('label', { class: `pill${small ? ' small' : ''}` },
    h('input', {
      type: 'checkbox', value: String(o.value), checked: ticked.has(o.value), disabled: !!o.disabled,
      onchange: e => {
        if (e.target.checked) ticked.add(o.value); else ticked.delete(o.value);
        onChange(options.map(x => x.value).filter(v => ticked.has(v)));
      }
    }),
    h('span', {}, o.label)));
  return h('fieldset', { class: 'field pills', 'aria-describedby': helpId },
    h('legend', { class: hideLegend ? 'sr-only' : null }, legend),
    h('div', { class: 'pill-row' }, boxes),
    help ? h('p', { class: 'help', id: helpId }, help) : null);
}

// a pill with ×: a word on a token list, a disliked dish. onRemove runs when × is clicked.
//   removablePill({ text, onRemove, warn, title })
export function removablePill({ text, onRemove, warn, busy }) {
  return h('span', { class: `token${warn ? ' warn' : ''}${busy ? ' busy' : ''}` },
    h('span', { class: 'token-text' }, text),
    h('button', { type: 'button', class: 'token-x', 'aria-label': `Remove ${text}`, onclick: onRemove }, '×'));
}
