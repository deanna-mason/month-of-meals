// The dish panel: right of the week (bottom sheet on a phone): name, numbers, Chef's diagram, Recipe, Didn't like
// it, swap/Undo, "Also good". Reads store.plan; actions are review.js's. dishPanel({ store, api, signal, actions })
import { h } from './dom.js';
import { recipeView } from './recipe-view.js';
import { chefDiagram, manifestReady, artManifest } from './chef-diagram.js';

const planView = window.planView;
const weekView = window.weekView;
const dishArt = window.dishArt;
const cleanTitle = window.cleanTitle;

// the name in Amatic: a recipe's whole title (no "Cook the Book:" or "From …"), a typed food's own name, a plate's
// first foods, a meal out's label
const fullName = fill => weekView.longName(fill);

export function dishPanel({ store, api, signal, ui, actions }) {
  const body = h('div', { class: 'dish-body' });
  const close = h('button', { type: 'button', class: 'dish-close', 'aria-label': 'Close the meal', onclick: () => actions.select(null) }, '×');
  const el = h('aside', { class: 'dish-panel', 'aria-label': 'The meal', hidden: true }, close, body);
  // on a phone the panel is a sheet over the week: a light tint behind it, and a tap there closes it like ×
  const backdrop = h('div', { class: 'sheet-backdrop', 'aria-hidden': 'true', onclick: () => actions.select(null) });
  let drawn = '';
  // the diagram needs the art list: draw again once it's here (the plain drawing shows until then)
  manifestReady.then(() => { if (!signal?.aborted) { drawn = ''; update(); } });

  function update() {
    const p = store.plan;
    const found = ui.slotId ? planView.findSlot(p.weeks, ui.slotId) : null;
    el.hidden = !found;
    document.body.classList.toggle('sheet-open', !!found);
    if (!found) { drawn = ''; body.replaceChildren(); return; }
    const { slot, week } = found;
    const fill = planView.shownFill(p.swaps, slot);
    // redraw only when something it shows changed (a redraw mid-click would lose the button's focus)
    const key = JSON.stringify([ui.view, !!artManifest(), slot, p.swaps[slot.id], p.notes[slot.id], ui.errors[slot.id], ui.busy, p.dislikes, p.swapFoods, p.approved, p.done, p.saved, p.running, p.targets?.sodiumMode]);
    if (key === drawn) return;
    drawn = key;
    if (ui.view === 'recipe' && fill?.type === 'recipe') {
      body.replaceChildren(recipeView({ api, planId: p.id, slot, fill, signal, onBack: () => actions.showDish() }));
    } else {
      // (replaceChildren would write a null as the word "null")
      body.replaceChildren(...dishParts(p, slot, week, fill).filter(Boolean));
    }
  }

  function dishParts(p, slot, week, fill) {
    const readOnly = p.saved;
    const busy = ui.busy || p.running;
    const doctor = p.targets?.sodiumMode === 'doctor';
    const queued = p.swaps[slot.id];
    const note = p.notes[slot.id];
    const error = ui.errors[slot.id];
    const canDislike = !readOnly && !slot.fixed && !!fill && fill.type !== 'out';
    const buttons = [
      fill?.type === 'recipe' ? h('button', { type: 'button', class: 'btn outline small', onclick: () => actions.showRecipe() }, 'Recipe') : null,
      canDislike ? h('button', { type: 'button', class: 'btn outline small quiet', disabled: busy, onclick: () => actions.dislike(slot, week) }, 'Didn\'t like it') : null
    ].filter(Boolean);
    const foods = planView.foodList(fill);
    const offers = readOnly ? [] : weekView.alsoGoodOffered(slot, fill, { weeks: p.weeks.filter(Boolean), swaps: p.swaps }, p.dislikes, p.swapFoods, { approved: p.approved, done: p.done });
    const locked = !p.done && p.approved.includes(week) && (fill?.type === 'recipe' || fill?.type === 'food') && !slot.fixed;
    return [
      h('p', { class: 'dish-when' }, planView.slotHeading(slot)),
      h('h2', { class: 'hand dish-name', tabindex: '-1' }, fill ? fullName(fill) : 'Picking…'),
      fill ? h('p', { class: 'dish-facts' }, planView.mealFacts(fill, { doctor })) : null,
      fill && fill.type !== 'out' ? chefDiagram({ slot, fill }) || h('img', { class: 'dish-art', src: dishArt.src(dishArt.dishFor(slot.kind, fill)), alt: '', width: 180, height: 180, decoding: 'async' }) : null,
      fill?.type === 'out' ? h('p', { class: 'help' }, 'A meal you set: your estimate, nothing to cook.') : null,
      foods.length ? h('ul', { class: 'dish-foods' }, foods.map(f => h('li', {}, h('b', {}, f.amount), ' ', f.name))) : null,
      buttons.length ? h('div', { class: 'dish-actions' }, buttons) : null,
      // a dislike's note already says when its swap goes in: one line with the Undo
      queued ? h('p', { class: 'dish-queued' }, `${note || planView.queuedLine(week)} · `,
        h('button', { type: 'button', class: 'link', disabled: busy, onclick: () => actions.undo(slot) }, 'Undo')) : null,
      note && !queued ? h('p', { class: 'dish-note', role: 'status' }, note) : null,
      error ? h('p', { class: 'note warn', role: 'alert' }, error) : null,
      locked && !note ? h('p', { class: 'help' }, `Week ${week + 1} is approved, so its meals stay as they are.`) : null,
      offers.length ? alsoGood(slot, week, offers, busy) : null
    ];
  }

  function alsoGood(slot, week, offers, busy) {
    return h('section', { class: 'also-good' },
      h('h3', {}, 'Also good'),
      h('ul', {}, offers.map(o => {
        const name = o.kind === 'recipe' ? cleanTitle(o.title) : o.name;
        const sub = o.kind === 'recipe'
          ? `${Math.round(o.macros?.kcal || 0)} cal · ${Math.round(o.macros?.protein || 0)} g protein`
          : `${o.serving || '1 serving'} · ${Math.round(o.kcal || 0)} cal · ${Math.round(o.protein || 0)} g protein · your numbers`;
        const pick = o.kind === 'recipe' ? { recipeId: o.recipeId } : { foodId: o.id };
        const dish = dishArt.dishFor(slot.kind, o.kind === 'recipe' ? { type: 'recipe', title: o.title } : { type: 'food', name: o.name });
        return h('li', {},
          h('img', { src: dishArt.src(dish), alt: '', width: 44, height: 44, loading: 'lazy' }),
          h('span', { class: 'also-name' }, name, h('small', {}, sub)),
          h('button', { type: 'button', class: 'btn outline small', disabled: busy, 'aria-label': `Use ${name}`, onclick: () => actions.use(slot, week, pick, name) }, 'Use this'));
      })));
  }

  return { el, backdrop, update, focus: () => body.querySelector('h2')?.focus({ preventScroll: true }) };
}
