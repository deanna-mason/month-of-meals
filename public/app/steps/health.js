// "Health and shopping": how closely to watch sodium, and the "Keep my shopping list short" switch.
import { h, heading, pillGroup, numberField, setNote } from '../dom.js';
import { detailFooter } from '../steps.js';

export function render({ store, model, screen }) {
  const s = store.settings;
  const save = () => store.save();

  const help = h('p', { class: 'help sodium-mode-help', id: 'sodium-help' });
  const limit = numberField({
    label: 'Daily limit', unit: 'mg', width: '7ch', value: s.sodium.mg,
    onInput: v => { s.sodium.mg = v; save(); check(); }
  });
  limit.el.classList.add('sodium-limit');
  // typed foods and meals out without their sodium: with a doctor's limit each one needs it
  const missing = h('p', { class: 'note warn sodium-missing', role: 'status' });
  const missingOut = h('p', { class: 'note warn sodium-missing-out', role: 'status' });

  function check() {
    setNote(limit.note, model.checkSodium(s).mg || '');
  }
  function drawMode() {
    const doctor = s.sodium.mode === 'doctor';
    help.textContent = model.sodiumHelp(s.sodium.mode);
    limit.el.hidden = !doctor;
    const names = model.missingSodium(s).map(i => s.myFoods[i].name);
    missing.hidden = !names.length;
    missing.replaceChildren(...(names.length ? [
      `${names.join(', ')} ${names.length === 1 ? 'needs its' : 'need their'} sodium: `,
      h('a', { class: 'link', href: '#have' }, 'add it on Foods you have'), '.'] : []));
    const outs = model.missingOutSodium(s).map(i => model.fixedMealText(s.fixedMeals[i]));
    missingOut.hidden = !outs.length;
    missingOut.replaceChildren(...(outs.length ? [
      `${outs.join(', ')} ${outs.length === 1 ? 'needs its' : 'need their'} sodium: `,
      h('a', { class: 'link', href: '#week' }, 'add it on Your week'), '.'] : []));
    if (doctor) check();
  }

  const sodium = pillGroup({
    legend: 'Sodium', name: 'sodium-mode', value: s.sodium.mode, options: model.SODIUM_PILLS,
    onChange: v => { s.sodium.mode = v; save(); drawMode(); }
  });
  sodium.setAttribute('aria-describedby', 'sodium-help');
  sodium.append(limit.el, help, missing, missingOut);
  drawMode();

  const switchId = 'short-list';
  const shortList = h('fieldset', { class: 'field' },
    h('legend', {}, 'Shopping'),
    h('label', { class: 'switch', for: switchId },
      h('input', { id: switchId, type: 'checkbox', role: 'switch', checked: !!s.shortList, 'aria-describedby': 'short-list-help', onchange: e => { s.shortList = e.target.checked; save(); } }),
      h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch-text' },
        h('b', {}, 'Keep my shopping list short'),
        h('span', { id: 'short-list-help' }, 'We reuse ingredients across meals so you buy fewer things. Meals may feel a bit more alike.'))));

  screen.append(
    heading('Health and shopping'),
    h('p', { class: 'lead' }, 'Last step. Skip it if neither applies.'),
    sodium, shortList);

  // a daily limit the server wouldn't take (300, "lots") stops Make my plan (or the edit-mode save) here, with the
  // amber line under the box and the cursor in it, rather than coming back as a server error
  const footer = detailFooter('health', store);
  const go = footer.primary.onClick;
  footer.primary = {
    ...footer.primary,
    onClick: () => {
      const problem = model.checkSodium(s).mg;
      if (!problem) return go();
      setNote(limit.note, problem);
      limit.input.scrollIntoView({ block: 'center' });
      limit.input.focus();
    }
  };
  return footer;
}
