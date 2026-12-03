// "Cooking": hands-on effort per meal, prep days and their time, and the kitchen tools recipes are filtered on.
import { h, heading, pillGroup } from '../dom.js';
import { detailFooter } from '../steps.js';
import { checkPills } from '../controls/pills.js';
import { segmented } from '../controls/segmented.js';

const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
const EFFORTS = [{ label: 'Any', value: 'any' }, { label: 'A little', value: 'little' }, { label: 'None', value: 'none' }];

export function render({ store, model, screen }) {
  const s = store.settings;
  const save = () => store.save();

  // only the meals being planned get a row (a meal set to Don't plan on Your week isn't asked about again)
  const effort = h('fieldset', { class: 'field effort-rows' },
    h('legend', {}, 'Effort per meal'),
    model.effortMeals(s).map(m => segmented({
      label: cap(m), name: `effort-${m}`, value: s.effort[m] || 'any', options: EFFORTS,
      onChange: v => { s.effort[m] = v; save(); }
    })),
    h('p', { class: 'help' }, '"None" means grab and go: no cooking, just assembly.'));

  // the last prep day ticked can't come off (a plan needs one); the amber line says why
  const prep = h('div', { class: 'prep-days' });
  function drawPrep() {
    const only = s.prepDays.length === 1 ? s.prepDays[0] : null;
    prep.replaceChildren(...[ // (replaceChildren would write null as text)
      checkPills({
        legend: 'Prep days', values: s.prepDays, help: 'One is fine.',
        options: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => ({ label: d, value: d, disabled: d === only })),
        onChange: v => { s.prepDays = v; save(); drawPrep(); }
      }),
      only ? h('p', { class: 'note warn prep-note' }, `${only} is your only prep day, so it stays. Tick another day to change it.`) : null].filter(Boolean));
  }
  drawPrep();
  prep.addEventListener('change', e => { const v = e.target.value; queueMicrotask(() => prep.querySelector(`input[value="${v}"]`)?.focus()); });

  // an old plan's 2-hour days (120) match no pill: none is lit, and 120 is kept until one is picked
  const time = pillGroup({
    legend: 'Time for each prep day', name: 'prep-minutes', value: s.prepMinutes, options: model.PREP_MINUTES,
    onChange: v => { s.prepMinutes = v; save(); }
  });

  // none ticked means "didn't say": the server rules nothing out then (lib/plan/retrieve.js)
  const tools = checkPills({
    legend: 'Kitchen tools you have', options: model.TOOL_PILLS, values: s.equipment,
    help: 'We assume a stovetop and microwave. Leave these all off and no recipe is ruled out.',
    onChange: v => { s.equipment = v; save(); }
  });

  screen.append(
    heading('Cooking'),
    h('p', { class: 'lead' }, 'How much work you want each meal to be, and when you want to prep.'),
    effort, prep, time, tools);

  return detailFooter('cooking', store);
}
