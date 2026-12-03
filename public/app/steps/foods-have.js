// "Foods you have": pantry words matched to foods (POST /api/foods/match, a few seconds), and ready-made foods with
// label numbers and use.
import { h, heading, numberField, setNote } from '../dom.js';
import { detailFooter } from '../steps.js';
import { checkPills } from '../controls/pills.js';
import { segmented } from '../controls/segmented.js';
import { tokenInput } from '../controls/token-input.js';

// pantry entries whose lookup is still out. Kept across draws: a lookup that answers after the person left and came
// back still lands, and the showing screen redraws its pills (liveRefresh).
const checking = new WeakSet();
let liveRefresh = null;

const USES = [
  { label: 'A meal on set days', value: 'meal' },
  { label: 'A snack', value: 'snack' },
  { label: 'A swap for meals', value: 'swap' }
];
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);

export function render({ store, model, api, screen }) {
  const s = store.settings;
  const save = () => store.save();
  const doctor = s.sodium.mode === 'doctor';

  const pantry = tokenInput({
    label: 'Already in your pantry or freezer',
    help: 'Type what you have. We match each one to a food we know.',
    placeholder: 'Type a food, then Enter',
    values: s.pantry,
    makeItem: text => ({ text }),
    format: p => ({ text: model.pantryText(p, checking.has(p)), busy: checking.has(p) }),
    onChange: save,
    onAdd: items => lookUp(items),
    autofocus: true
  });
  liveRefresh = pantry.refresh;

  // one call for the words just added (newPantryWords keeps it to 30); a failed call leaves them as typed, and
  // they're sent as { text }. Not cut off by a step change: the match still belongs in the settings.
  async function lookUp(items) {
    const list = s.pantry;
    items.forEach(p => checking.add(p));
    pantry.refresh();
    const batches = [];
    for (let i = 0; i < items.length; i += 30) batches.push(items.slice(i, i + 30));
    await Promise.all(batches.map(async batch => {
      const r = await api.matchFoods(batch.map(p => p.text));
      batch.forEach(p => checking.delete(p));
      // the settings were cleared meanwhile ("Start from scratch"): nothing to put it in
      if (store.settings !== s) return;
      model.applyPantryMatches(list, batch, r.ok ? r.data?.matches : null);
      save();
      liveRefresh?.();
    }));
  }

  // ---- ready-made foods ----
  // which form is open: null, 'new', or the index of the food being changed; focus: the box to put the cursor in
  let open = null;
  let focus = null;
  const rows = h('div', { class: 'food-rows' });
  const addLink = h('button', { type: 'button', class: 'link add-food', onclick: () => openForm('new') }, '+ Add a food');

  function openForm(which, box = null) {
    open = which;
    focus = box;
    drawFoods();
  }

  function drawFoods() {
    const missing = new Set(model.missingSodium(s));
    const has = i => missing.has(i);
    const list = s.myFoods.map((f, i) => {
      const problem = model.useProblem(f, s);
      const row = h('div', { class: `food-row${open === i ? ' open' : ''}` },
        h('div', { class: 'food-main' },
          h('b', { class: 'food-name' }, f.name),
          h('span', { class: 'food-line' }, model.myFoodLine(f, s), ' ', h('span', { class: 'tag' }, 'your numbers')),
          doctor && has(i)
            ? h('button', { type: 'button', class: 'warn-link', onclick: () => openForm(i, 'sodium') }, 'add sodium') : null,
          problem ? h('p', { class: 'note warn use-problem' }, problem) : null),
        h('label', { class: 'check have' },
          h('input', { type: 'checkbox', checked: !!f.have, onchange: e => { f.have = e.target.checked; save(); } }),
          h('span', {}, 'I already have it')),
        h('button', {
          type: 'button', class: 'link use-link', 'aria-expanded': String(open === i),
          onclick: () => openForm(open === i ? null : i)
        }, h('span', { class: 'use-kicker' }, 'How it\'s used'), h('span', {}, `${model.useText(f.use)} ›`)));
      return open === i ? [row, foodForm(i)] : row;
    });
    rows.replaceChildren(...list.flat());
    if (open === 'new') rows.append(foodForm('new'));
    addLink.hidden = open === 'new';
    const box = focus && rows.querySelector(`[data-box="${focus}"]`);
    if (box) box.focus();
  }

  function foodForm(which) {
    const index = which === 'new' ? -1 : which;
    const d = model.myFoodDraft(index >= 0 ? s.myFoods[index] : null, s);
    const kinds = model.foodMealKinds(s);
    const err = h('p', { class: 'note warn form-error', role: 'status', hidden: true });

    const text = (label, key, attrs = {}) => {
      const id = `food-${key}-${index}`;
      return h('div', { class: 'field' },
        h('label', { for: id }, label),
        h('input', { id, type: 'text', class: 'text-box', value: d[key], 'data-box': key, autocomplete: 'off', oninput: e => { d[key] = e.target.value; }, ...attrs }));
    };
    const num = (label, key, unit) => {
      const f = numberField({ label, unit, width: '6ch', value: d[key], onInput: v => { d[key] = v; } });
      f.input.dataset.box = key;
      return f.el;
    };

    const useBox = h('div', { class: 'use-choices' });
    function drawUse() {
      const parts = [];
      if (d.as === 'meal') {
        if (!kinds.includes(d.kind)) d.kind = kinds[0];
        parts.push(
          segmented({ label: 'Which meal', options: kinds.map(k => ({ label: cap(k), value: k })), value: d.kind, onChange: v => { d.kind = v; } }),
          checkPills({ legend: 'Which days', small: true, options: model.DAYS.map(x => ({ label: x, value: x })), values: d.days, onChange: v => { d.days = v; } }));
      }
      if (d.as === 'swap') {
        parts.push(checkPills({
          legend: 'Offered as a swap for', small: true, options: kinds.map(k => ({ label: cap(k), value: k })), values: d.swapKinds,
          help: 'It shows under "Also good" for those meals, so you can swap it in.',
          onChange: v => { d.swapKinds = v; }
        }));
      }
      useBox.replaceChildren(...parts);
    }
    drawUse();

    const snackPlanned = s.meals.includes('snack');
    function submit() {
      const { food, error } = model.makeMyFood(s, d, index);
      setNote(err, error);
      if (error) return;
      if (index >= 0) s.myFoods[index] = food; else s.myFoods.push(food);
      save();
      openForm(null);
      addLink.focus();
    }

    const form = h('div', {
      class: 'food-form', role: 'group', 'aria-label': index >= 0 ? `Change ${d.name}` : 'Add a food',
      // Enter never does the screen's main action from in here (that would leave the step and lose the form);
      // in a text or number box it saves this food, on a pill or checkbox it does nothing
      onkeydown: e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (e.target.tagName === 'INPUT' && e.target.type === 'text') submit();
      }
    },
    h('div', { class: 'field-row name-row' }, text('Food', 'name', { maxlength: 60, placeholder: 'Oikos Triple Zero yogurt' }), text('Serving', 'serving', { maxlength: 40, placeholder: '1 cup' })),
    h('div', { class: 'field-row' }, num('Calories', 'kcal', 'cal'), num('Protein', 'protein', 'g'), doctor ? num('Sodium', 'sodium', 'mg') : null),
    doctor ? h('p', { class: 'help sodium-help' }, 'Your doctor\'s limit counts every meal, so each food needs its sodium from the label.') : null,
    segmented({
      label: 'How it\'s used', wide: true, options: USES.map(u => ({ ...u, disabled: (u.value === 'snack' && !snackPlanned) || (u.value !== 'snack' && !kinds.length) })), value: d.as,
      help: snackPlanned ? null : 'Snacks aren\'t planned (Your week), so it can\'t be a snack.',
      onChange: v => { d.as = v; drawUse(); }
    }),
    useBox,
    h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: d.have, onchange: e => { d.have = e.target.checked; } }),
      h('span', {}, 'I already have it ', h('span', { class: 'muted' }, '(it stays off your shopping list)'))),
    err,
    h('div', { class: 'food-form-actions' },
      h('button', { type: 'button', class: 'btn outline small', onclick: submit }, index >= 0 ? 'Save this food' : 'Add this food'),
      index >= 0 ? h('button', { type: 'button', class: 'link', onclick: () => { s.myFoods.splice(index, 1); save(); openForm(null); addLink.focus(); } }, 'Remove it') : null,
      h('button', { type: 'button', class: 'link muted-link', onclick: () => { openForm(null); addLink.focus(); } }, 'Cancel')));
    if (!focus && which === 'new') focus = 'name';
    return form;
  }

  // a food whose meal Your week stopped planning (or the server refused: myFoods.N.use.kind) opens on its form
  const firstProblem = s.myFoods.findIndex(f => model.useProblem(f, s));
  if (firstProblem >= 0) open = firstProblem;
  drawFoods();

  screen.append(
    heading('Foods you have'),
    h('p', { class: 'lead' }, 'We use these first and leave them off your shopping list.'),
    pantry.el,
    h('section', { class: 'field ready-made' },
      h('h2', { class: 'field-title' }, 'Foods you buy ready-made'),
      h('p', { class: 'help' }, 'Things like a favorite yogurt or protein bar. Add their numbers from the label.'),
      rows,
      addLink));

  return { ...detailFooter('have', store), cleanup: () => { liveRefresh = null; } };
}
