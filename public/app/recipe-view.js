// The recipe, opened in the dish panel: the printed card (GET /api/plans/:id/cards/:slotId) sized to the batch, with
// a print preview link. panel.append(recipeView({ api, planId, slot, fill, signal, onBack }))
import { h } from './dom.js';

const planView = window.planView;

// the cards seen this visit, by meal, its days, dish and portion (a queued swap's dish, or a reply that resized
// the meal, has a card of its own)
const cache = new Map();

export function recipeView({ api, planId, slot, fill, signal, onBack }) {
  const slotId = slot.id;
  const body = h('div', { class: 'recipe-body', 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Loading the recipe…'));
  const el = h('div', { class: 'recipe-view' },
    h('button', { type: 'button', class: 'link back-to-dish', onclick: onBack }, '‹ Back to the dish'),
    body);

  const key = planView.cardKey(planId, slot, fill);
  const got = cache.has(key) ? Promise.resolve(cache.get(key)) : api.card(planId, slotId, { signal });
  got.then(r => {
    if (r.aborted || signal?.aborted) return;
    body.removeAttribute('aria-busy');
    if (!r.ok) {
      body.replaceChildren(h('p', { class: 'note warn' }, cardError(r)));
      return;
    }
    cache.set(key, r);
    body.replaceChildren(...cardParts(api, planId, slotId, r.data).filter(Boolean));
  });
  return el;
}

// a 404: a meal with no card, or a plan or meal the server no longer has
function cardError(r) {
  if (r.status !== 404) return planView.serverText(r.data?.error || 'The recipe couldn\'t be loaded right now.');
  return /no recipe card/i.test(r.data?.error || '') ? 'This meal has no recipe card.' : 'That meal isn\'t in the plan anymore.';
}

function cardParts(api, planId, slotId, card) {
  const source = /^https?:\/\//i.test(card.source?.url || '')
    ? h('p', { class: 'recipe-source' }, 'From ', h('a', { href: card.source.url, target: '_blank', rel: 'noopener' }, card.source.site || card.source.url))
    : null;
  return [
    h('h2', { class: 'hand dish-name' }, card.title),
    h('p', { class: 'dish-facts' }, [card.enoughFor, card.minutes ? `${card.minutes} min` : null].filter(Boolean).join(' · ')),
    h('h3', {}, 'Ingredients'),
    h('ul', { class: 'recipe-ingredients' }, (card.ingredients || []).map(i => h('li', {}, i.amount ? h('b', {}, i.amount) : null, i.amount ? ' ' : null, i.name))),
    (card.instructions || []).length ? h('h3', {}, 'Instructions') : null,
    (card.instructions || []).length ? h('ol', { class: 'recipe-steps' }, card.instructions.map(t => h('li', {}, t))) : null,
    source && card.stepsCutOff ? h('p', { class: 'recipe-source recipe-cutoff' }, 'The steps stop early in the source; see the full recipe there.') : null,
    source,
    h('p', { class: 'recipe-print' },
      h('a', { class: 'btn outline small', href: api.printUrl(planId, { sections: 'recipes', slot: slotId }), target: '_blank', rel: 'noopener' }, 'Print this recipe')),
    h('p', { class: 'help' }, 'All your recipes also print with your plan at the last step.')
  ];
}
