// "Ready to plan": the day targets from POST /api/intake/preview. A 400 goes back to the step of the first problem.
import { h, heading, warnBox } from '../dom.js';

const DRAWINGS = ['/art/dishes/yogurt-bowl.webp', '/art/dishes/green-smoothie.webp', '/art/dishes/overnight-oats.webp'];

export function render({ store, model, api, screen, planView, setPrimary, isCurrent, signal }) {
  const s = store.settings;
  const numbers = h('div', { class: 'targets-big', 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Working out your numbers…'));

  const editing = !!store.editing;
  const detailsIn = model.hasDetails(s);
  screen.append(...[
    heading(editing ? 'Your new targets' : 'Ready to plan'),
    numbers,
    h('a', { class: 'link', href: '#targets' }, 'Change targets'),
    editing ? null : h('section', { class: 'ready-question' }, ...(detailsIn
      ? [h('h2', {}, 'Your details are in'), h('p', {}, 'Make your plan now, or look over your details first.')]
      : [h('h2', {}, 'Any foods you don\'t eat?'), h('p', {}, 'Add them first, plus how often meals repeat and how much you want to cook. Every step is optional.')])),
    h('div', { class: 'plates', 'aria-hidden': 'true' }, DRAWINGS.map(src => h('img', { src, alt: '', width: 180, height: 180, loading: 'lazy' })))].filter(Boolean));

  (async () => {
    const r = await api.preview(model.toProfile(s), { signal });
    if (!isCurrent() || r.aborted) return;
    if (r.ok) {
      numbers.replaceChildren(...targetCells(r.data.targets, s, model));
      // Make my plan waits for the preview: settings it refuses would be refused by the plan too
      return setPrimary({ disabled: false });
    }
    const details = r.data?.details || [];
    if (r.status === 400 && details.length) {
      store.flash = { step: model.stepForError(details[0]), lines: details.map(d => planView.serverText(model.errorText(d))) };
      return store.go(store.flash.step);
    }
    numbers.replaceChildren(warnBox(planView.serverText(r.data?.error || 'The numbers couldn\'t be worked out.')));
    setPrimary({ disabled: true });
  })();

  if (editing) {
    return {
      back: { label: '‹ Back', onClick: () => store.go(s.mode === 'work' ? 'work-2' : 'targets') },
      others: [{ label: 'Change details', onClick: () => store.go('avoid') }],
      primary: { label: 'Save and rebuild the weeks you haven\'t approved', onClick: () => store.emit('save-settings', 'ready') }
    };
  }
  return {
    back: { label: '‹ Back', onClick: () => store.go(s.mode === 'work' ? 'work-2' : 'targets') },
    others: [{ label: detailsIn ? 'Change details' : 'Add details first', onClick: () => store.go('avoid') }],
    primary: { label: 'Make my plan', disabled: true, onClick: () => store.go('build') }
  };
}

// the big numbers, each marked as typed ("your numbers"), suggested, or worked out ("estimate"). A typed number is
// the target whatever the path (the server's overrides win over the formula), so it's always "your numbers".
function targetCells(t, s, model) {
  const isTyped = text => { const n = model.toNumber(text); return n !== null && !Number.isNaN(n); };
  const kcalTyped = isTyped(s.targets.kcal);
  const proteinTyped = isTyped(s.targets.protein);
  const fromCalories = s.mode === 'typed';
  const cell = (value, unit, tag) => h('div', { class: 'target' },
    h('b', {}, value), h('span', { class: 'unit' }, unit), h('span', { class: 'tag' }, tag));
  const cells = [
    cell(model.formatNumber(t.kcal), 'cal a day', kcalTyped ? 'your numbers' : 'estimate'),
    cell(`${model.formatNumber(t.protein)} g`, 'protein a day', proteinTyped ? 'your numbers' : fromCalories ? 'suggested from your calories' : 'estimate')
  ];
  if (t.sodiumMode === 'doctor') cells.push(cell(`${model.formatNumber(t.sodiumMax)} mg`, 'sodium at most', 'your doctor\'s limit'));
  return cells;
}
