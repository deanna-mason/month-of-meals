// A segmented row: a choice of one as joined radio segments. wide: long labels stack one per line on a phone.
//   segmented({ label, name, options: [{ label, value, disabled? }], value, onChange(value), help, muted, wide })
import { h } from '../dom.js';

let uid = 0;

export function segmented({ label, name, options, value, onChange, help, muted, wide }) {
  const group = name || `seg-${++uid}`;
  const labelId = `${group}-label`;
  const helpId = help ? `${group}-help` : null;
  return h('div', { class: `segmented-field${muted ? ' muted-row' : ''}` },
    h('span', { class: 'seg-label', id: labelId }, label),
    h('div', { class: `segmented${wide ? ' wide' : ''}`, role: 'radiogroup', 'aria-labelledby': labelId, 'aria-describedby': helpId },
      options.map(o => h('label', { class: 'seg' },
        h('input', { type: 'radio', name: group, value: String(o.value), checked: String(o.value) === String(value), disabled: !!o.disabled, onchange: () => onChange(o.value) }),
        h('span', {}, o.label)))),
    help ? h('p', { class: 'help', id: helpId }, help) : null);
}
