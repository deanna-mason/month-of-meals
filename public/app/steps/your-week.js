// "Your week": weeks, how often each meal repeats (or Don't plan), and meals out on set days. The rules are
// intake-model's.
import { h, heading, pillGroup, numberField, setNote } from '../dom.js';
import { detailFooter } from '../steps.js';
import { checkPills, removablePill } from '../controls/pills.js';
import { segmented } from '../controls/segmented.js';

const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
const MEAL_ROWS = ['breakfast', 'lunch', 'dinner'];

export function render({ store, model, screen }) {
  const s = store.settings;
  const save = () => store.save();
  const doctor = s.sodium.mode === 'doctor';
  // on a plan being edited, the weeks already approved can't be planned away
  const approved = store.editing ? (store.plan.approved || []).length : 0;

  let dropNote = null;
  // the "+ Add one" box: its values while open, else null
  let draft = null;

  const body = h('div', {});

  // redrawn after each change, since one choice can turn others off; the focused control gets focus back
  function draw(focusSel) {
    body.replaceChildren(weeksField(), repeatBox(), fixedSection());
    if (focusSel) body.querySelector(focusSel)?.focus();
  }

  function weeksField() {
    return pillGroup({
      legend: 'Plan for', name: 'weeks', value: s.weeks,
      options: model.weekPills(approved),
      help: approved ? `${approved} week${approved === 1 ? ' is' : 's are'} approved already, so the plan can't be shorter.` : null,
      onChange: v => { s.weeks = v; save(); }
    });
  }

  function repeatBox() {
    const lastMeal = MEAL_ROWS.find(m => !model.canDropMeal(s, m) && s.meals.includes(m));
    const row = (meal, options, help) => {
      const value = model.mealChoice(s, meal);
      return segmented({
        label: meal === 'snack' ? 'Snacks' : cap(meal), name: `repeat-${meal}`, value, help,
        muted: value === 'none',
        options: options.map(o => ({ ...o, disabled: o.value === 'none' && meal === lastMeal })),
        onChange: v => {
          const r = model.chooseMeal(s, meal, v);
          if (!r.ok) return draw();
          dropNote = r.note;
          save();
          draw(`input[name="repeat-${meal}"][value="${v}"]`);
        }
      });
    };
    const choices = model.REPEAT_CHOICES.map(c => ({ label: c.label, value: c.value }));
    return h('section', { class: 'repeat-box', 'aria-labelledby': 'repeat-q' },
      h('h2', { class: 'big-q', id: 'repeat-q' }, 'How many days in a row do you want to eat the same meal?'),
      h('p', { class: 'help' }, 'More days means less cooking and a shorter shopping list.'),
      h('div', { class: 'repeat-rows' },
        MEAL_ROWS.map(m => row(m, choices)),
        // snacks are sized to follow the other meals (lib/plan/month.js snackGroups), so only on or off
        row('snack', [{ label: 'Plan snacks', value: 'plan' }, { label: 'Don\'t plan', value: 'none' }], 'Snacks are sized to fill each day\'s gap.')),
      lastMeal ? h('p', { class: 'note warn' }, `${cap(lastMeal)} is the only meal left, so it stays planned.`) : null);
  }

  function fixedSection() {
    const list = s.fixedMeals.map((f, i) => {
      const text = model.fixedMealText(f);
      const pill = removablePill({ text, onRemove: () => { s.fixedMeals.splice(i, 1); dropNote = null; save(); draw('.fixed-list .token-x, .add-one'); } });
      const w = f.what || {};
      const fallback = model.outSodiumDefault(s);
      const sodium = w.sodium != null && w.sodium !== '' ? `${model.formatNumber(w.sodium)} mg sodium` : fallback === null ? 'sodium needed' : `${model.formatNumber(fallback)} mg sodium`;
      pill.title = `${model.formatNumber(w.kcal ?? 650)} cal · ${model.formatNumber(w.protein ?? 30)} g protein${doctor ? ` · ${sodium}` : ''} (estimate)`;
      return pill;
    });
    // typed foods eaten as a meal that's no longer planned: their row on Foods you have says so
    const stranded = s.myFoods.filter(f => model.useProblem(f, s));
    const outs = doctor ? s.fixedMeals.map((f, i) => ((f.what?.type ?? 'out') === 'out' ? i : -1)).filter(i => i >= 0) : [];
    return h('section', { class: 'field fixed-meals' },
      h('h2', { class: 'field-title' }, 'Meals you don\'t plan on certain days'),
      h('p', { class: 'help' }, 'Eating out, or a meal someone else makes. That spot stays open and your estimate counts toward the day.'),
      list.length ? h('div', { class: 'fixed-list' }, list) : null,
      outs.length ? h('div', { class: 'out-sodium' }, outs.map(outSodiumField)) : null,
      dropNote ? h('p', { class: 'note warn', role: 'status' }, dropNote) : null,
      stranded.length ? h('p', { class: 'note warn' },
        `${stranded.map(f => f.name).join(', ')} ${stranded.length === 1 ? 'is' : 'are'} used as a meal or snack you don't plan now: `,
        h('a', { class: 'link', href: '#have' }, 'pick how on Foods you have'), '.') : null,
      draft ? addBox() : h('button', { type: 'button', class: 'link add-one', onclick: () => { draft = model.fixedMealDraft(s); draw('.fixed-box input:checked'); } }, '+ Add one'));
  }

  // each meal out's sodium under a doctor's limit, so a missing or guessed one can be set
  function outSodiumField(i) {
    const f = s.fixedMeals[i];
    const given = f.what?.sodium != null && f.what.sodium !== '';
    const fallback = model.outSodiumDefault(s);
    const help = given ? 'Your estimate. It counts toward the day\'s sodium limit.'
      : fallback === null ? `Needs an estimate: ${model.formatNumber(model.DOCTOR_DEFAULT_MG)} mg would use your whole daily limit.`
        : `You have a sodium limit. Without an estimate it counts as ${model.formatNumber(fallback)} mg.`;
    const field = numberField({
      label: `Sodium for ${model.fixedMealText(f)}`, unit: 'mg', width: '6ch', value: given ? model.formatNumber(f.what.sodium) : '', help,
      onInput: v => {
        const n = model.toNumber(v);
        const ok = n !== null && !Number.isNaN(n) && n >= 0 && n <= 10000;
        if (ok) f.what = { ...f.what, sodium: Math.round(n) };
        else if (f.what) delete f.what.sodium;
        setNote(field.note, v.trim() && !ok ? 'Sodium goes from 0 to 10,000 mg.' : '');
        save();
      }
    });
    return field.el;
  }

  function addBox() {
    const d = draft;
    const kinds = model.foodMealKinds(s);
    if (!kinds.includes(d.kind)) d.kind = kinds[0];
    const taken = model.fixedTaken(s, d.kind);
    d.days = d.days.filter(x => !taken.includes(x));
    const err = h('p', { class: 'note warn form-error', role: 'status', hidden: true });
    const num = (label, key, unit) => numberField({ label, unit, width: '6ch', value: d[key], onInput: v => { d[key] = v; } }).el;
    const labelId = 'fixed-label';

    function submit() {
      const { fixed, error } = model.makeFixedMeal(s, d);
      setNote(err, error);
      if (error) return;
      s.fixedMeals.push(fixed);
      draft = null;
      dropNote = null;
      save();
      draw('.add-one');
    }
    const cancel = () => { draft = null; draw('.add-one'); };

    return h('div', {
      class: 'fixed-box', role: 'group', 'aria-label': 'Add a meal you don\'t plan',
      // Enter in a box adds the meal; it never does the screen's Next
      onkeydown: e => {
        if (e.key === 'Escape') { e.preventDefault(); return cancel(); }
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (e.target.tagName === 'INPUT' && e.target.type === 'text') submit();
      }
    },
    segmented({
      label: 'Which meal', name: 'fixed-kind', value: d.kind,
      options: kinds.map(k => ({ label: cap(k), value: k })),
      onChange: v => { d.kind = v; draw(`input[name="fixed-kind"][value="${v}"]`); }
    }),
    checkPills({
      legend: 'Which days', small: true, values: d.days,
      options: model.DAYS.map(x => ({ label: x, value: x, disabled: taken.includes(x) })),
      help: taken.length ? `${taken.join(', ')} ${d.kind} already ${taken.length === 1 ? 'has' : 'have'} a fixed meal.` : null,
      onChange: v => { d.days = v; }
    }),
    h('div', { class: 'field' },
      h('label', { for: labelId }, 'Label ', h('span', { class: 'muted' }, '(optional)')),
      h('input', { id: labelId, type: 'text', class: 'text-box', maxlength: 60, autocomplete: 'off', value: d.label, placeholder: `${cap(d.kind)} out`, oninput: e => { d.label = e.target.value; } })),
    h('div', { class: 'field-row' }, num('Calories', 'kcal', 'cal'), num('Protein', 'protein', 'g'), doctor ? num('Sodium', 'sodium', 'mg') : null),
    h('p', { class: 'help estimate-help' }, doctor
      ? 'A guess is fine: these are estimates. With your doctor\'s limit, the sodium counts too.'
      : 'A guess is fine: these are estimates.'),
    err,
    h('div', { class: 'food-form-actions' },
      h('button', { type: 'button', class: 'btn outline small', onclick: submit }, 'Add this meal'),
      h('button', { type: 'button', class: 'link muted-link', onclick: cancel }, 'Cancel')));
  }

  draw();
  screen.append(
    heading('Your week'),
    h('p', { class: 'lead' }, 'How long to plan, which meals, and how much variety.'),
    body);

  return detailFooter('week', store);
}
