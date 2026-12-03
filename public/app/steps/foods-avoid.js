// "Foods you don't eat": allergy pills, a token input for dislikes, and dishes marked "Didn't like it" earlier.
import { h, heading } from '../dom.js';
import { detailFooter } from '../steps.js';
import { checkPills, removablePill } from '../controls/pills.js';
import { tokenInput, foodCheck } from '../controls/token-input.js';

export function render({ store, model, screen }) {
  const s = store.settings;
  const save = () => store.save();

  // words already on the list that aren't one of the pills (typed earlier: "nut", "mustard") stay, as
  // pills of their own, so unticking is the only way one goes
  const extra = s.allergies.filter(a => !model.ALLERGY_PILLS.some(p => p.value === a));
  const allergies = checkPills({
    legend: 'Allergies',
    options: [...model.ALLERGY_PILLS, ...extra.map(a => ({ label: a, value: a }))],
    values: s.allergies,
    help: 'Any recipe with one of these is left out, including the foods in it (tree nuts covers almonds, walnuts, pesto…).',
    onChange: v => { s.allergies = v; save(); }
  });

  const dislikes = tokenInput({
    label: 'Foods you don\'t like',
    help: 'They never show up in your plan.',
    placeholder: 'Type a food, then Enter',
    values: s.dislikes,
    check: foodCheck,
    kept: s.keptWords || (s.keptWords = []),
    onChange: save,
    autofocus: true
  });

  const dishes = h('section', { class: 'field disliked-dishes' });
  function drawDishes() {
    const names = model.dislikedDishes(s);
    dishes.hidden = !names.length;
    dishes.replaceChildren(
      h('h2', { class: 'field-title' }, 'Dishes you said you didn\'t like'),
      h('p', { class: 'help' }, 'These aren\'t planned again. Take one off with × to let it come back.'),
      h('div', { class: 'token-pills' }, names.map((name, i) => removablePill({
        text: name,
        onRemove: () => { model.removeDislikedDish(s, i); save(); drawDishes(); (dishes.hidden ? dislikes.input : dishes.querySelector('.token-x')).focus(); }
      }))));
  }
  drawDishes();

  screen.append(
    heading('Foods you don\'t eat'),
    h('p', { class: 'lead' }, 'Every step is optional: skip ahead with Next, or click any step on the left.'),
    allergies,
    dislikes.el,
    dishes);

  return detailFooter('avoid', store);
}
