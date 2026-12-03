// The progress sidebar: Targets · More details · Build · Review · Print on a dashed path; the current group opens
// its sub-steps. On a phone it is a bar across the top with a disclosure for sub-steps (css/sidebar.css).
import { h } from './dom.js';
import { groups, groupOf } from './steps.js';

const stateOf = (i, current) => (i < current ? 'done' : i === current ? 'current' : 'future');

export function renderSidebar(el, { step, weeks, canOpen }) {
  const list = groups(weeks);
  const current = list.indexOf(list.find(g => g.id === groupOf(step, weeks)?.id));
  el.replaceChildren(
    h('p', { class: 'app-name hand' }, 'Month of Meals'),
    h('ol', { class: 'path' }, list.map((g, i) => {
      const state = stateOf(i, current);
      const open = canOpen(g);
      const subIndex = g.steps.findIndex(x => x.id === step);
      const showSubs = g.sub && state === 'current' && g.steps.length;
      // aria-current goes on the most specific link: the sub-step's when its list is showing, else the group's
      const groupCurrent = state === 'current' && !(showSubs && subIndex >= 0) ? 'step' : null;
      const name = open
        ? h('a', { class: g.sub ? 'group-link wide-only' : 'group-link', href: `#${g.steps[0].id}`, 'aria-current': groupCurrent }, g.name)
        : h('span', { class: 'group-link', 'aria-current': groupCurrent }, g.name);
      const subs = showSubs
        ? h('ol', { class: 'sub' }, g.steps.map((s, j) => {
          const sub = stateOf(j, subIndex);
          return h('li', { class: `sub-step ${sub}` },
            h('a', { href: `#${s.id}`, 'aria-current': sub === 'current' ? 'step' : null }, s.name));
        }))
        : null;
      return h('li', { class: `step ${state}` }, h('span', { class: 'dot', 'aria-hidden': 'true' }), name,
        open && g.sub && g.steps.length ? phoneMenu(g, step) : null,
        h('span', { class: 'sr-only' }, state === 'done' ? ' (done)' : ''), subs);
    })));
}

function phoneMenu(g, step) {
  const id = `menu-${g.id}`;
  const menu = h('ol', { class: 'sub-menu', id, hidden: true }, g.steps.map(s =>
    h('li', {}, h('a', { href: `#${s.id}`, 'aria-current': s.id === step ? 'step' : null }, s.name))));
  const button = h('button', {
    type: 'button', class: 'group-link phone-only', 'aria-expanded': 'false', 'aria-controls': id,
    onclick: () => setOpen(button, menu, menu.hidden)
  }, g.name);
  return [button, menu];
}

function setOpen(button, menu, open) {
  if (open) document.querySelectorAll('.sidebar .sub-menu:not([hidden])').forEach(m => m !== menu && setOpen(document.querySelector(`[aria-controls="${m.id}"]`), m, false));
  menu.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
}

const closeAll = () => document.querySelectorAll('.sidebar .sub-menu:not([hidden])').forEach(m => setOpen(document.querySelector(`[aria-controls="${m.id}"]`), m, false));
document.addEventListener('click', e => { if (!e.target.closest('.sidebar .step')) closeAll(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('.sidebar .sub-menu:not([hidden])');
  if (!open) return;
  closeAll();
  document.querySelector(`[aria-controls="${open.id}"]`)?.focus();
});
