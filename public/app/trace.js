// "How it decided": the planner's steps, collapsed under Build and Review (server text goes through serverText so it
// says "cal"). const t = traceDetails(store.plan); screen.append(t.el); t.update(store.plan) after each 'step'
import { h } from './dom.js';

const planView = window.planView;

function row({ node, decision, why }) {
  // when its plan wasn't used (no call, or the wrong shape), the reasoning is still shown, labeled as such
  const fellBack = /used the profile's cuisines/.test(decision || '');
  const reasoning = typeof why === 'string' && why.trim()
    ? h('details', { class: 'why' }, h('summary', {}, fellBack ? 'What it was thinking (its plan wasn\'t used)' : 'Why these cuisines'), h('p', {}, planView.serverText(why.trim())))
    : null;
  return h('li', {}, h('b', {}, node === 'you' ? 'you' : node), h('span', {}, planView.traceText(node, decision), reasoning));
}

// notes: plain lines about the week on screen (Review: the foods it planned around that no meal uses), above the
// steps
export function traceDetails(plan) {
  const list = h('ol', { class: 'trace-rows' });
  const noteList = h('ul', { class: 'trace-rows trace-notes', hidden: true });
  const empty = h('p', { class: 'muted trace-empty' }, 'Its steps show here as it works. (A plan opened from a link starts this list fresh.)');
  const el = h('details', { class: 'trace' }, h('summary', {}, 'How it decided'), noteList, empty, list);
  let shown = 0;
  let notesKey = '';
  function update(p, notes = []) {
    if (p.trace.length < shown) { list.replaceChildren(); shown = 0; }
    for (; shown < p.trace.length; shown++) list.append(row(p.trace[shown]));
    if (notes.join('|') !== notesKey) {
      notesKey = notes.join('|');
      noteList.replaceChildren(...notes.map(t => h('li', {}, h('b', {}, 'this week'), h('span', {}, t))));
    }
    noteList.hidden = !notes.length;
    empty.hidden = shown > 0;
  }
  update(plan);
  return { el, update };
}
