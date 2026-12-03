// "Taste": nudges, not rules. Foods you like, more of and less of, and cuisine pills (cuisineChoice in
// intake-model).
import { h, heading } from '../dom.js';
import { detailFooter } from '../steps.js';
import { tokenInput, foodCheck } from '../controls/token-input.js';

export function render({ store, model, screen }) {
  const s = store.settings;
  const save = () => store.save();
  const kept = s.keptWords || (s.keptWords = []);
  const words = (label, key, placeholder, extra = {}) => tokenInput({ label, placeholder, values: s[key], check: foodCheck, kept, onChange: save, ...extra });

  const likes = words('Foods you like', 'likes', 'Type a food, then Enter', { autofocus: true });
  const more = words('More of', 'moreOf', 'Type a food or kind of food, then Enter');
  const less = words('Less of', 'lessOf', 'Type a food or kind of food, then Enter');

  // ---- cuisines ----
  // the pills lit on screen; settings hold the profile's values, so a draft with every pill unticked comes back as All
  const start = model.cuisineTicks(s);
  const ticked = new Set(start.ticked);
  const other = [...start.other];
  let showOther = other.length > 0;
  const labels = model.CUISINE_PILLS.map(p => p.label);

  const cuisines = h('fieldset', { class: 'field pills cuisines' });
  function apply() {
    Object.assign(s, model.cuisineChoice(labels.filter(l => ticked.has(l)), other));
    save();
  }
  // a typed cuisine that is one of the pills ("thai") ticks that pill instead, and says so
  let moved = '';
  function otherChanged() {
    const r = model.sortOtherCuisines(other);
    if (!r.pills.length) return apply();
    r.pills.forEach(l => ticked.add(l));
    other.splice(0, other.length, ...r.other);
    moved = `${r.pills.join(', ')} ${r.pills.length === 1 ? 'is a pill above, so it\'s ticked' : 'are pills above, so they\'re ticked'}.`;
    apply();
    drawCuisines();
    moved = '';
    cuisines.querySelector('.token-field input')?.focus();
  }
  function drawCuisines(focusValue) {
    const all = ticked.size === labels.length;
    const pill = (label, value, checked, onchange, cls = '') => h('label', { class: `pill small${cls}` },
      h('input', { type: 'checkbox', value, checked, onchange }),
      h('span', {}, label));
    const otherBox = showOther ? tokenInput({
      label: 'Other cuisines', placeholder: 'Type a cuisine, then Enter', values: other,
      help: 'Weeks can be themed on these, along with the cuisines ticked above.',
      onChange: otherChanged
    }) : null;
    cuisines.replaceChildren(...[ // (replaceChildren would write null as text)
      h('legend', {}, 'Cuisines you enjoy'),
      h('div', { class: 'pill-row' },
        pill('All', '__all', all, e => { if (e.target.checked) labels.forEach(l => ticked.add(l)); else ticked.clear(); apply(); drawCuisines('__all'); }, ' all-pill'),
        labels.map(l => pill(l, l, ticked.has(l), e => { if (e.target.checked) ticked.add(l); else ticked.delete(l); apply(); drawCuisines(l); })),
        showOther ? null : h('button', { type: 'button', class: 'pill-add', onclick: () => { showOther = true; drawCuisines(); cuisines.querySelector('.token-field input')?.focus(); } }, '+ Other')),
      ticked.size ? null : h('p', { class: 'note warn', role: 'status' }, 'No cuisines picked: any cuisine can come up.'),
      h('p', { class: 'help' }, 'Untick one to leave it out. Cuisines not on the list still come up.'),
      otherBox ? otherBox.el : null,
      moved ? h('p', { class: 'help moved-note', role: 'status' }, moved) : null].filter(Boolean));
    if (focusValue) cuisines.querySelector(`input[value="${CSS.escape(focusValue)}"]`)?.focus();
  }
  drawCuisines();

  screen.append(
    heading('Taste'),
    h('p', { class: 'lead' }, 'Nudges, not rules. We\'ll lean this way when we can.'),
    likes.el, more.el, less.el, cuisines);

  return detailFooter('taste', store);
}
