// "Work them out for me": two screens of body stats for the formula, then Ready.
import { h, heading, pillGroup, numberField, setNote } from '../dom.js';

export function about({ store, model, screen }) {
  const s = store.settings;
  const set = (field, v) => { model.setAbout(s, field, v); store.save(); };

  const age = numberField({ label: 'Age', unit: 'years', width: '5ch', value: s.about.age, autofocus: true, onInput: v => { set('age', v); setNote(age.note, ''); } });
  const weight = numberField({ label: 'Weight', unit: 'lb', width: '6ch', value: s.about.weightLb, onInput: v => { set('weightLb', v); setNote(weight.note, ''); } });
  const feet = numberField({ label: 'Height', unit: 'ft', width: '3ch', value: s.about.heightFt, onInput: v => { set('heightFt', v); setNote(feet.note, ''); } });
  const inches = numberField({ label: 'Inches', unit: 'in', width: '3ch', value: s.about.heightIn, onInput: v => { set('heightIn', v); setNote(feet.note, ''); } });
  inches.el.querySelector('label').classList.add('sr-only');
  // and its problems show under the feet box, which the inches box points at instead of a note of its own
  inches.note.remove();
  inches.input.setAttribute('aria-describedby', feet.note.id);

  screen.append(
    heading('About you', { kicker: 'Step 1 of 2' }),
    h('p', { class: 'lead' }, 'Just enough for the formula to work out your calories and protein.'),
    pillGroup({
      legend: 'Body type for the formula', name: 'sex', options: model.SEX_PILLS, value: s.about.sex,
      help: 'The formula shifts about 165 cal between the two.',
      onChange: v => { s.about.sex = v; store.save(); }
    }),
    h('div', { class: 'field-row' }, age.el, weight.el, h('div', { class: 'height' }, feet.el, inches.el)));

  return {
    back: { label: '‹ I know my numbers', onClick: () => store.go('targets') },
    primary: {
      label: 'Next',
      onClick: () => {
        const bad = model.checkAbout(s);
        setNote(age.note, bad.age);
        setNote(weight.note, bad.weight);
        setNote(feet.note, bad.height);
        const first = bad.age ? age : bad.weight ? weight : bad.height ? feet : null;
        if (first) return first.input.focus();
        store.go('work-2');
      }
    }
  };
}

export function day({ store, model, screen }) {
  const s = store.settings;
  screen.append(
    heading('Your day and your goal', { kicker: 'Step 2 of 2' }),
    pillGroup({ legend: 'How active are you?', name: 'activity', options: model.ACTIVITY_PILLS, value: s.about.activity, onChange: v => { s.about.activity = v; store.save(); } }),
    pillGroup({ legend: 'Your goal', name: 'goal', options: model.GOAL_PILLS, value: s.about.goal, onChange: v => { s.about.goal = v; store.save(); } }));

  return {
    back: { label: '‹ Back', onClick: () => store.go('work-1') },
    primary: {
      // in edit mode this saves the plan's settings and rebuilds; otherwise on to Ready
      label: store.editing ? 'Save and rebuild the weeks you haven\'t approved' : 'Next',
      onClick: () => {
        s.mode = 'work';
        s.targets = { kcal: '', protein: '' };
        store.save();
        if (store.editing) store.emit('save-settings', 'work-2');
        else store.go('ready');
      }
    }
  };
}
