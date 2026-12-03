// "Your daily targets": two typed numbers, or "Work them out for me". A new plan opens on the landing (the two boxes in
// one sentence); editing a plan's targets keeps the plain two-box form. In edit mode the filled button saves and
// rebuilds. After "Make a new plan" a banner says the settings came from last time (store.fromLast).
import { h, heading, numberField, setNote } from '../dom.js';

const SAVE = 'Save and rebuild the weeks you haven\'t approved';

export function render({ store, model, screen }) {
  const s = store.settings;
  const editing = !!store.editing;
  const suggestion = () => model.suggestedProtein(s.targets.kcal);
  // numbers worked out from body stats (carried from the last plan, or this plan's): both boxes blank do that again
  const fromBody = s.mode === 'work' && (editing || store.fromLast);
  const proteinHelp = () => {
    const g = suggestion();
    if (fromBody && !String(s.targets.kcal ?? '').trim()) return 'Leave both boxes blank to work it out from your body stats again.';
    return g ? `Leave it blank to use about ${g} g, from your calories.` : 'Leave it blank and we suggest one from your calories.';
  };

  // carried forward from a plan worked out from body stats: the boxes are blank on purpose (left blank, they're
  // worked out again), so no sample number that could read as a suggested target
  const blankOnPurpose = !editing && store.fromLast && s.mode === 'work';
  const kcal = numberField({
    label: 'Calories (cal a day)', value: s.targets.kcal, big: true, placeholder: blankOnPurpose ? '' : '1,800', autofocus: true,
    onInput: v => {
      s.targets.kcal = v;
      store.save();
      protein.input.placeholder = suggestion() ? String(suggestion()) : '';
      protein.el.querySelector('.help').textContent = proteinHelp();
      setNote(kcal.note, '');
    }
  });
  const protein = numberField({
    label: 'Protein (grams a day)', value: s.targets.protein, big: true, placeholder: suggestion() ? String(suggestion()) : '',
    help: proteinHelp(),
    onInput: v => { s.targets.protein = v; store.save(); setNote(protein.note, ''); }
  });

  // a plan worked out from body stats has no typed numbers: the boxes are blank, and this says what it uses now
  const t = store.plan.targets;
  // (left out while an earlier edit waits to go in: the plan's numbers are about to change)
  const worked = editing && !store.editing.pending && s.mode === 'work' && t
    ? h('p', { class: 'help plan-uses' }, `This plan currently uses ${model.formatNumber(t.kcal)} cal and ${model.formatNumber(t.protein)} g protein a day, worked out from your body stats. Type numbers here to use your own instead.`)
    : null;

  // carried forward from the last plan: the banner, and (when that plan's numbers were worked out from body stats,
  // so the boxes are blank) what leaving them blank does
  const carried = !editing && store.fromLast;
  const banner = carried ? h('div', { class: 'banner', role: 'note' },
    h('p', {}, 'New plan. Your targets, foods and preferences are filled in from last time.'),
    h('button', { type: 'button', class: 'link', onclick: () => store.startFromScratch() }, 'Start from scratch')) : null;
  const fromStats = carried && s.mode === 'work'
    ? h('p', { class: 'help plan-uses' }, 'Your last plan worked these out from your body stats. Leave the boxes blank to do that again, or type your own numbers.')
    : null;
  // a plan from an older version of the app (410, the amber line above): its settings can start a new plan
  const old = !editing && store.oldPlan?.profile ? h('div', { class: 'notice old-plan' },
    h('p', {}, 'You can start a new plan with that plan\'s targets, foods and preferences.'),
    h('button', { type: 'button', class: 'btn outline small', onclick: () => store.newPlanWith(store.oldPlan.profile) }, 'Start a new plan with these')) : null;

  if (editing) {
    screen.append(...[
      heading('Your daily targets'),
      h('p', { class: 'lead' }, 'Per day. You can change these any time.'),
      worked,
      h('div', { class: 'stack' }, kcal.el, protein.el)].filter(Boolean));
  } else {
    // the landing: one sentence with the two boxes in it, the three steps, and a shelf of dishes
    screen.append(...[banner, old, landing({ kcal, protein, fromStats, onWorkOut: () => store.go('work-1'), onFoods: () => next('avoid') })].filter(Boolean));
  }

  // the typed numbers, checked: false (with the amber line and the cursor on the box) when one needs a fix
  const checked = () => {
    const bad = model.checkTargets(s);
    setNote(kcal.note, bad.kcal);
    setNote(protein.note, bad.protein);
    if (bad.kcal || bad.protein) { (bad.kcal ? kcal : protein).input.focus(); return false; }
    return true;
  };
  const workOut = { label: 'Work them out for me', onClick: () => store.go('work-1') };
  // Next (to Ready) and "Picky eater?" (to the food steps) both keep the numbers first
  const next = to => {
    // worked-out numbers carried from the last plan, boxes left blank: worked out again on Ready
    const blank = !String(s.targets.kcal ?? '').trim() && !String(s.targets.protein ?? '').trim();
    if (carried && s.mode === 'work' && blank) return store.go(to);
    if (!checked()) return;
    s.mode = 'typed';
    store.save();
    store.go(to);
  };

  if (editing) {
    return {
      back: { label: '‹ Back to your plan', onClick: () => store.backToPlan() },
      others: [workOut],
      primary: {
        label: SAVE,
        onClick: () => {
          // worked-out numbers with both boxes left blank stay worked out; typed ones win over the formula anyway
          const blank = !String(s.targets.kcal ?? '').trim() && !String(s.targets.protein ?? '').trim();
          if (!(s.mode === 'work' && blank) && !checked()) return;
          if (s.mode !== 'work') s.mode = 'typed';
          store.emit('save-settings', 'targets');
        }
      }
    };
  }

  return {
    primary: { label: 'Next', inScreen: true, onClick: () => next('ready') }
  };
}

// the dishes along the landing's shelf (public/art/dishes)
const SHELF = ['overnight-oats', 'mediterranean-bowl', 'tacos', 'salmon-rice-broccoli', 'cottage-cheese-berries', 'curry', 'smoothie', 'roast-chicken-thighs'];

// "I want about [ ] calories and [ ] g of protein a day." The boxes are the same fields as the edit form (labels kept
// for screen readers, hidden on screen), so the checks and amber notes work the same.
function landing({ kcal, protein, fromStats, onWorkOut, onFoods }) {
  for (const f of [kcal, protein]) f.el.classList.add('inline-num');
  return h('div', { class: 'landing' },
    h('header', { class: 'screen-head landing-head' },
      h('h1', { class: 'hand' }, 'What should you eat ', h('em', {}, 'this month?'))),
    h('p', { class: 'lead' }, 'Two numbers to start. We plan it, you review it, then print it.'),
    h('div', { class: 'sentence' },
      h('span', {}, 'I want about'), kcal.el, h('span', {}, 'calories and'), protein.el, h('span', {}, 'g of protein a day.')),
    fromStats,
    // Next sits right under the sentence (the footer leaves it out: inScreen), so it's next to the boxes
    h('div', { class: 'landing-next' }, h('button', { type: 'submit', class: 'btn primary' }, 'Next')),
    h('p', { class: 'help work-out' }, 'Not sure what to type? ',
      h('button', { type: 'button', class: 'link', onclick: onWorkOut }, 'Work them out from my age, height and weight')),
    h('p', { class: 'help work-out' }, 'Picky eater? ',
      h('button', { type: 'button', class: 'link', onclick: onFoods }, 'Tell us the foods you love and the ones you won’t eat')),
    h('ol', { class: 'landing-steps' },
      h('li', {}, h('b', {}, '1'), 'Your numbers'),
      h('li', {}, h('b', {}, '2'), 'We plan, you review'),
      h('li', {}, h('b', {}, '3'), 'Fridge pages and a shopping list')),
    h('div', { class: 'landing-shelf', 'aria-hidden': 'true' }, SHELF.map(name => h('img', { src: `/art/dishes/${name}.webp`, alt: '' }))));
}
