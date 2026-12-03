// Print ("Your plan is ready"): pick page kinds, see counts and drawings, open the printable pages in a new tab. Row
// logic is print-model.js; counts come from GET /api/plans/:id/print-summary, refetched as the plan changes.
import { h, heading } from './dom.js';
import { SAVED_NOTE } from './saved-note.js';
import { askNewPlan } from './dialog.js';

const pm = window.printModel;

let ui = { planId: null, ticks: {}, noPictures: false };

export function render({ store, api, planView, screen, setFooter, isCurrent, signal }) {
  const p0 = store.plan;
  if (!p0.id) { store.go('ready'); return {}; }
  if (ui.planId !== p0.id) ui = { planId: p0.id, ticks: {}, noPictures: false };

  let summary = null;
  let summaryError = '';
  let closeBox = null;

  const newPlan = h('button', { type: 'button', class: 'link new-plan' }, 'Make a new plan');
  newPlan.addEventListener('click', () => { closeBox = askNewPlan({ opener: newPlan, onConfirm: () => store.newPlan() }); });
  const head = heading(pm.heading(p0, null));
  const title = h('div', { class: 'print-head' }, head, newPlan);
  const saved = h('div', { class: 'warn-box saved-note', role: 'note', hidden: true }, h('p', {}, SAVED_NOTE));
  const lead = h('p', { class: 'lead' }, 'Pick the pages you want. You\'ll see them all before anything prints.');
  const draft = h('p', { class: 'help print-draft', hidden: true }, 'Weeks you haven\'t approved yet print as drafts.');
  const countError = h('p', { class: 'note warn', role: 'status', hidden: true });
  // the summary answers 404 during the first week's build, so there is nothing to count yet
  const countWait = h('p', { class: 'help print-wait', hidden: true });
  const list = h('fieldset', { class: 'print-rows' }, h('legend', { class: 'sr-only' }, 'Pages to print'));
  const nothing = h('p', { class: 'note warn print-nothing', role: 'status', hidden: true }, 'Pick at least one kind of page.');
  screen.append(title, saved, lead, draft, countWait, countError, list, nothing);

  // the footer's own box: "Print without pictures" (it also hides the drawings beside the rows)
  const noPictures = h('input', { type: 'checkbox', checked: ui.noPictures });
  const picturesBox = h('label', { class: 'print-plain' }, noPictures, h('span', {}, 'Print without pictures'));
  noPictures.addEventListener('change', () => { ui.noPictures = noPictures.checked; update(); });

  // the counts to show: none while the first week is still being built (the server counts the empty weeks then, and
  // "no recipes" would turn the recipe cards off)
  const counted = () => (pm.countsWait(store.plan) ? null : summary);
  const sections = () => pm.chosen(pm.rows(store.plan, counted()), ui.ticks);
  const href = (picked, extra = {}) => pm.printHref(store.plan.id, picked, { pictures: !ui.noPictures, ...extra });
  // the printable pages in a tab of their own, where they can be looked over and printed (or saved as a PDF)
  const openPages = extra => {
    const picked = sections();
    if (picked.length) window.open(href(picked, extra), '_blank', 'noopener');
  };

  // one row per kind of page: its tick box (a real checkbox with its words as the label), its drawings, the page
  // count and its own Preview link. A row that can't print says why in place of its description.
  function drawRows() {
    const rows = pm.rows(store.plan, counted());
    list.classList.toggle('no-pictures', ui.noPictures);
    list.replaceChildren(list.firstChild, ...rows.map(r => {
      const id = `print-${r.id}`;
      const box = h('input', { type: 'checkbox', id, name: 'sections', value: r.id, checked: !r.disabled && (ui.ticks[r.id] ?? r.on), disabled: r.disabled });
      box.addEventListener('change', () => { ui.ticks[r.id] = box.checked; update(); });
      return h('div', { class: `print-row${r.disabled ? ' off' : ''}${box.checked ? ' on' : ''}` },
        h('label', { for: id, class: 'print-pick' }, box,
          h('span', { class: 'print-words' }, h('b', {}, r.label), h('span', { class: 'print-about' }, r.reason || r.about))),
        r.pictures.length ? h('span', { class: 'print-thumbs', 'aria-hidden': 'true' }, r.pictures.map(src => h('img', { src, alt: '', width: 40, height: 40, loading: 'lazy' }))) : null,
        h('span', { class: 'print-pages' }, r.pages),
        r.disabled ? null : h('a', { class: 'link preview', href: href([r.id]), target: '_blank', rel: 'noopener', 'aria-label': `Preview ${r.label.toLowerCase()}` }, 'Preview'));
    }));
  }

  function update() {
    const p = store.plan;
    const words = pm.heading(p, counted());
    const h1 = head.querySelector('h1');
    if (h1.textContent !== words) h1.textContent = words;
    saved.hidden = !p.saved;
    draft.hidden = p.done || (p.approved || []).length >= (p.count || p.weeks.length);
    const wait = pm.countsWait(p);
    countWait.hidden = !wait;
    countWait.textContent = wait || '';
    countError.hidden = !summaryError || !!wait;
    countError.textContent = summaryError;
    // the focus stays on the box that was just ticked: the rows are drawn again, and the footer (with the pictures
    // box in it) is put back
    const was = document.activeElement;
    drawRows();
    nothing.hidden = !!sections().length;
    if (drawn) setFooter(footer());
    if (was?.isConnected) { if (document.activeElement !== was) was.focus(); } else if (was?.id?.startsWith('print-')) document.getElementById(was.id)?.focus();
  }

  // Back goes to the week being asked about, else the last week; nothing ticked turns both go buttons off
  function footer() {
    const p = store.plan;
    const none = !sections().length;
    const week = p.question ? p.question.week + 1 : Math.max(1, p.count || p.weeks.length);
    return {
      back: { label: '‹ Back to review', onClick: () => store.go(`review-${week}`) },
      extra: picturesBox,
      others: [{ label: 'Save as PDF', onClick: () => openPages({ pdf: true }), disabled: none }],
      primary: { label: 'Preview and print', onClick: () => openPages(), disabled: none }
    };
  }

  // the counts: fetched now, and again when what they depend on changes (the newest answer wins)
  let asked = 0;
  let key = null;
  async function fetchSummary() {
    key = pm.summaryKey(store.plan);
    const n = ++asked;
    const r = await api.printSummary(store.plan.id, { signal });
    if (!isCurrent() || r.aborted || n !== asked) return;
    if (r.ok) { summary = r.data; summaryError = ''; }
    else summaryError = `The page counts couldn't be worked out: ${planView.serverText(r.data?.error || 'try again in a moment.')}`;
    update();
  }
  const off = store.on('plan', () => {
    if (!store.plan.id) return;
    if (pm.summaryKey(store.plan) !== key) fetchSummary();
    else update();
  });
  // (the footer is the one returned below until the screen is drawn; after that update() sets it)
  let drawn = false;
  update();
  fetchSummary();
  drawn = true;
  return { ...footer(), cleanup: () => { off(); closeBox?.(); } };
}
