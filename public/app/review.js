// Review step: one week's grid, the dish panel, and the reply box (or the sodium question). Reads store.plan; calls
// that answer with events go through store.stream.
import { h, heading, warnBox } from './dom.js';
import { reviewWeek } from './steps.js';
import { traceDetails } from './trace.js';
import { dishPanel } from './dish-panel.js';
import { SAVED_NOTE } from './saved-note.js';
import { askNewPlan } from './dialog.js';

const planView = window.planView;
const weekView = window.weekView;
const dishArt = window.dishArt;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const UPDATING = 'Updating the week…';
const READING = planView.READING;
const MOVED_ON = 'That question was already answered. Here is the one it\'s asking now.';

// What the screen remembers between draws (a stream's interrupt redraws the step): the meal open in the panel, the
// reply being typed (one draft per week), a call on its way, and the amber lines. Reset for a new plan.
let ui = fresh(null);
function fresh(planId) {
  return { planId, slotId: null, view: 'dish', drafts: {}, busy: null, replyError: null, errors: {}, flash: null, answering: false, lineWeek: null, replyNote: null, keptNote: null };
}

export function render(ctx) {
  const { store, api, screen, setFooter, signal } = ctx;
  if (ui.planId !== store.plan.id) ui = fresh(store.plan.id);
  const n = reviewWeek(store.step);
  const w = n - 1;
  if (ui.lineWeek !== w) Object.assign(ui, { replyError: null, flash: null, replyNote: null, keptNote: null, lineWeek: w });
  const emit = what => store.emit('plan', what);

  // ---- the parts drawn once; update() fills them ----
  const weekSwitch = h('nav', { class: 'week-switch', 'aria-label': 'Weeks' });
  const prefs = typeof store.editPreferences === 'function'
    ? h('button', { type: 'button', class: 'link prefs', onclick: () => store.editPreferences() }, 'Your preferences') : null;
  // on a finished plan (or one read back after a restart) nothing is left to rebuild: "Your preferences" gives way
  // to "Make a new plan", which keeps the settings, through the same box as on Print
  let closeBox = null;
  const newPlan = h('button', { type: 'button', class: 'link prefs', hidden: true }, 'Make a new plan');
  newPlan.addEventListener('click', () => { closeBox = askNewPlan({ opener: newPlan, onConfirm: () => store.newPlan() }); });
  const top = h('div', { class: 'review-top' }, heading(`Week ${n}`), weekSwitch, prefs, newPlan);
  const themes = h('p', { class: 'review-themes muted' });
  const saved = h('div', { class: 'warn-box saved-note', role: 'note', hidden: true }, h('p', {}, SAVED_NOTE));
  const weekNote = h('p', { class: 'review-note muted', hidden: true });
  const warnings = h('div', { class: 'review-warnings' });
  const grid = h('div', { class: 'week-grid', role: 'group', 'aria-label': `Week ${n} meals` });
  const targets = h('p', { class: 'review-targets help' });
  const ask = askSection();
  const trace = traceDetails(store.plan);
  const actions = { select, showRecipe, showDish, use, undo, dislike };
  const panel = dishPanel({ store, api, signal, ui, actions });
  const main = h('div', { class: 'review-main' }, top, themes, saved, weekNote, warnings, grid, targets, ask.el, trace.el);
  screen.append(h('div', { class: 'review' }, main, panel.backdrop, panel.el));

  // ---- the meal open in the panel ----
  function select(slotId) {
    ui.slotId = slotId;
    ui.view = 'dish';
    update();
    if (slotId) panel.focus();
    else grid.querySelector('.cell.sel')?.focus();
  }
  function showRecipe() { ui.view = 'recipe'; update(); }
  function showDish() { ui.view = 'dish'; update(); panel.focus(); }

  // The server decides by the plan's state: the week being asked about changes now (events); other unapproved or
  // building weeks queue it (202); a finished plan changes at once (200); otherwise an amber line.
  async function use(slot, week, pick, name) {
    const p = store.plan;
    if (p.swaps[slot.id] && planView.isUndo(pick, slot.fill)) return undo(slot);
    const before = planView.shownFill(p.swaps, slot);
    ui.busy = UPDATING;
    delete ui.errors[slot.id];
    emit('swap');
    const r = await api.swap(p.id, { slotId: slot.id, ...pick });
    const o = planView.swapOutcome(r);
    if (o.kind === 'stream') {
      p.trace.push({ node: 'you', decision: `swapped ${slot.kind} for ${name}` });
      await viaStream(r);
      // a stream that ended in an error (the plan stopped) says so by the meal, not "came back without the swap"
      const now = planView.findSlot(store.plan.weeks, slot.id)?.slot.fill;
      const after = planView.afterSwapStream(store.plan === p ? p : null, before, now);
      if (after.error) ui.errors[slot.id] = after.error;
      else store.plan.notes[slot.id] = after.note;
    } else if (o.kind === 'queued') {
      p.swaps[slot.id] = { ...pick, fill: o.fill };
      // the queued line speaks for it now (an older note would cover it)
      delete p.notes[slot.id];
    } else if (o.kind === 'done') {
      if (o.plan) p.weeks[o.week] = o.plan;
      p.prep[o.week] = 'waiting';
      delete p.swaps[slot.id];
      p.notes[slot.id] = o.message;
      p.trace.push({ node: 'you', decision: `swapped ${slot.kind} for ${name}` });
    } else {
      ui.errors[slot.id] = o.error;
      if (o.recheck) await recheck();
    }
    ui.busy = null;
    emit('swap');
  }

  // DELETE the queued swap; a 404 "No swap waiting" means it's already gone (planView.undoGone)
  async function undo(slot) {
    const p = store.plan;
    ui.busy = UPDATING;
    emit('swap');
    const r = await api.unswap(p.id, slot.id);
    if (planView.undoGone(r)) { delete p.swaps[slot.id]; delete p.notes[slot.id]; }
    else {
      ui.errors[slot.id] = planView.serverText(r.data?.error || 'That didn\'t go through. Try again in a moment.');
      if (r.status === 404) await recheck();
    }
    ui.busy = null;
    emit('swap');
  }

  // store.dislike reads every answer (events, queued, noted, done); when the plan was asking about this week the
  // week came back changed, so the note says what went in
  async function dislike(slot, week) {
    const p = store.plan;
    const before = planView.shownFill(p.swaps, slot);
    const q = p.question;
    const asked = q?.kind === 'review' && q.week === week;
    ui.busy = UPDATING;
    delete ui.errors[slot.id];
    if (asked) p.question = null;
    emit('dislike');
    const out = await store.dislike(slot.id);
    if (out.lost) {
      ui.busy = null;
      return emit('dislike');
    }
    if (out.error) {
      // the question comes back (as after a reply that didn't go through), then a GET shows where the plan is
      // (store.dislike keeps the status to itself, so whatever the reason)
      ui.errors[slot.id] = out.error;
      if (asked && !store.plan.question && store.plan === p) p.question = q;
      await recheck();
    } else if (asked) {
      const now = planView.findSlot(store.plan.weeks, slot.id)?.slot.fill;
      store.plan.notes[slot.id] = planView.afterNote('dislike', before, now);
    }
    ui.busy = null;
    emit('dislike');
  }

  // The question goes away at once so it can't be answered twice, and the poll waits (running) until the answer is
  // in; it comes back with the typed text if the reply doesn't go through.
  async function answer(body) {
    const p = store.plan;
    const q = p.question;
    if (!q || p.running || ui.busy) return;
    p.question = null;
    p.running = true;
    ui.busy = body.answer ? UPDATING : READING;
    ui.replyError = null;
    ui.flash = null;
    ui.replyNote = null;
    ui.keptNote = null;
    ui.answering = body.text === planView.APPROVE_TEXT || !!body.answer;
    const asked = !ui.answering;
    const before = p.weeks[q.week];
    emit('reply');
    const r = await api.reply(p.id, { id: q.id, ...body });
    if (r.stream) {
      if (asked) p.trace.push({ node: 'you', decision: body.text });
      delete ui.drafts[q.week];
      // the rows this reply's run adds: the meals it kept say why
      const from = p.trace.length;
      await viaStream(r);
      const now = store.plan;
      if (asked && now === p && !now.failed && now.question?.week === q.week) {
        ui.replyNote = planView.replyNote(before, now.weeks[q.week]);
        ui.keptNote = planView.keptLine(p.trace.slice(from));
      }
    } else {
      p.running = false;
      p.question = q;
      ui.replyError = planView.serverText(r.data?.error || 'That didn\'t go through. Try again in a moment.');
      // a 409: the plan moved on; a 404: the server may have restarted
      if (r.status === 409 || r.status === 404) await recheck();
    }
    ui.busy = null;
    ui.answering = false;
    emit('reply');
  }

  async function viaStream(r) {
    try { await store.stream(r); } finally { store.plan.running = false; }
  }

  // a 409 (or a change that failed): the plan may have moved on (another tab, a retry). Refresh, and show what it's
  // asking now; Print only when it has just finished (on a finished plan the amber line stays where it is).
  async function recheck() {
    const p = store.plan;
    const r = await api.getPlan(p.id);
    // the server restarted: read back from its file (read-only, the saved note says so: no amber lines), or gone
    if (store.lostPlan(p, r)) {
      Object.assign(ui, { replyError: null, flash: null, errors: {} });
      return;
    }
    if (!r.ok || store.plan !== p) return;
    const s = r.data;
    const next = planView.afterRecheck(p, s, w);
    if (planView.weeksDiffer(p.weeks, s.weeks)) p.weeks = s.weeks.slice();
    Object.assign(p, { approved: s.approved.slice(), swaps: s.swaps, changes: s.changes, dislikes: s.dislikes });
    if (next.flash) ui.flash = MOVED_ON;
    if (s.done) Object.assign(p, { done: true, question: null });
    else if (s.failed) Object.assign(p, { failed: planView.failedText(s), question: null });
    else p.question = s.waitingFor ? { ...s.waitingFor, plan: s.weeks[s.waitingFor.week] } : null;
    if (next.go && next.go.startsWith('review-')) { ui.replyError = null; ui.lineWeek = s.waitingFor.week; }
    if (next.go) store.go(next.go);
  }

  // ---- "Ask for a change", or the sodium question in its place ----
  function askSection() {
    const id = `ask-${n}`;
    const draft = () => ui.drafts[w] || '';
    const input = h('input', {
      id, type: 'text', class: 'ask-input', autocomplete: 'off', maxlength: 500, value: draft(),
      placeholder: 'e.g. "more fish" or "a bigger Thursday snack"',
      oninput: e => { ui.drafts[w] = e.target.value; send.disabled = !draft().trim() || !!ui.busy; },
      // Enter sends the change, never the approval (the screen's form would otherwise submit Looks good)
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); sendText(); } }
    });
    const send = h('button', { type: 'button', class: 'btn outline', onclick: () => sendText() }, 'Ask for this change');
    const chips = h('div', { class: 'ask-chips' });
    const help = h('p', { class: 'help', hidden: true }, 'Answer this first; then you can ask for changes.');
    const error = h('p', { class: 'note warn', role: 'alert', hidden: true });
    const status = h('p', { class: 'ask-status', role: 'status' });
    // after "Ask for a change": what it changed in the week
    const changedNote = h('p', { class: 'ask-note', role: 'status', hidden: true });
    // and the meals it kept because you picked them
    const keptNote = h('p', { class: 'ask-note kept-note', hidden: true });
    const waiting = h('p', { class: 'ask-waiting', hidden: true });
    const box = h('div', { class: 'ask-box' },
      h('label', { for: id }, 'Ask for a change'),
      h('div', { class: 'ask-row' }, input, send), chips, help);
    const el = h('section', { class: 'ask', 'aria-label': 'Your reply' }, waiting, changedNote, keptNote, box, error, status);
    let chipsFor = '';

    function sendText() {
      const text = draft().trim();
      if (!text || store.plan.question?.kind !== 'review') return;
      answer({ text });
    }

    function update(p, mode, week) {
      const busy = !!ui.busy || p.running;
      status.textContent = ui.busy || '';
      changedNote.hidden = !ui.replyNote || busy;
      if (changedNote.textContent !== (ui.replyNote || '')) changedNote.textContent = ui.replyNote || '';
      keptNote.hidden = !ui.keptNote || busy;
      keptNote.textContent = ui.keptNote || '';
      error.hidden = !(ui.replyError || ui.flash);
      error.textContent = [ui.replyError, ui.flash].filter(Boolean).join(' ');
      const q = p.question;
      waiting.hidden = mode !== 'other-week';
      if (mode === 'other-week') waiting.textContent = `Week ${q.week + 1} is waiting for you.`;
      box.hidden = !(mode === 'asking' || mode === 'sodium');
      input.disabled = mode === 'sodium' || busy;
      send.disabled = mode === 'sodium' || busy || !draft().trim();
      help.hidden = mode !== 'sodium';
      const ideas = mode === 'asking' ? planView.replyIdeas(week) : [];
      const key = ideas.join('|') + busy;
      if (key !== chipsFor) {
        chipsFor = key;
        chips.replaceChildren(...ideas.map(t => h('button', { type: 'button', class: 'chip', disabled: busy, onclick: () => { ui.drafts[w] = t; input.value = t; send.disabled = false; input.focus(); } }, t)));
      }
      el.hidden = mode === 'saved' || mode === 'done' || ((mode === 'approved' || mode === 'building') && !ui.busy && !ui.replyError && !ui.flash);
    }
    return { el, update };
  }

  // ---- the week grid ----
  let gridKey = '';
  function drawGrid(p, week) {
    const doctor = p.targets?.sodiumMode === 'doctor';
    const key = JSON.stringify([week, p.swaps, ui.slotId, doctor, p.saved]);
    if (key === gridKey) return;
    gridKey = key;
    // every kind the week has (after a preferences edit an approved week can keep a meal the profile dropped;
    // weekGrid skips kinds with no slots)
    const rows = weekView.weekGrid(week, null);
    const cells = [h('span', { class: 'grid-corner', 'aria-hidden': 'true' })];
    DAYS.forEach((d, i) => cells.push(h('span', { class: 'grid-day', style: `grid-column:${i + 2}`, 'aria-hidden': 'true' }, d)));
    rows.forEach((row, r) => {
      const line = r + 2;
      cells.push(h('span', { class: 'grid-kind hand', style: `grid-row:${line}` }, row.label));
      for (const c of row.cells) {
        const place = `grid-row:${line};grid-column:${c.start + 2} / span ${c.span}`;
        if (!c.slotId) { cells.push(h('span', { class: 'cell none', style: place, 'aria-hidden': 'true' })); continue; }
        const slot = week.slots.find(s => s.id === c.slotId);
        cells.push(cell(p, slot, place));
      }
    });
    const totalsRow = rows.length + 2;
    cells.push(h('span', { class: 'grid-kind total-label', style: `grid-row:${totalsRow}` }, 'Day total'));
    weekView.dayTotals(week, p.swaps).forEach((t, i) => cells.push(h('span', { class: 'day-total', style: `grid-row:${totalsRow};grid-column:${i + 2}` },
      h('span', { class: 'total-day' }, t.day), h('b', {}, t.kcal.toLocaleString('en-US')), ' cal', h('br'), `${t.protein} g`)));
    grid.replaceChildren(...cells);
  }

  function cell(p, slot, place) {
    const fill = planView.shownFill(p.swaps, slot);
    const t = planView.cellText(fill);
    const when = planView.daysText(slot.days);
    const kind = weekView.cellKind(fill);
    const queued = !!p.swaps[slot.id];
    const inner = [
      fill && kind !== 'out' ? h('img', { src: dishArt.src(dishArt.dishFor(slot.kind, fill)), alt: '', width: 44, height: 36, loading: 'lazy', decoding: 'async' }) : null,
      h('span', { class: 'cell-days' }, when),
      h('span', { class: 'cell-name' }, planView.softBreaks(t.name)),
      h('span', { class: 'cell-sub' }, t.sub),
      queued ? h('span', { class: 'cell-tag' }, 'swap queued') : null
    ];
    if (!fill) return h('span', { class: 'cell picking', style: place }, ...inner);
    const sel = ui.slotId === slot.id;
    return h('button', {
      type: 'button', class: `cell ${kind}${sel ? ' sel' : ''}`, style: place, 'aria-pressed': String(sel), 'data-slot': slot.id,
      'aria-label': `${planView.slotHeading(slot)}: ${t.name}, ${[t.cal, t.tag].filter(Boolean).join(', ')}${queued ? ', swap queued' : ''}`,
      onclick: () => select(sel ? null : slot.id)
    }, ...inner);
  }

  // ---- the whole screen, from store.plan ----
  function update() {
    const p = store.plan;
    const week = p.weeks[w] || null;
    const mode = planView.reviewMode(p, w);
    const count = p.count || p.weeks.length;
    weekSwitch.replaceChildren(...Array.from({ length: count }, (_, i) => {
      const ready = planView.weekBuilt(p.weeks[i]);
      return h('button', { type: 'button', class: `week-pill${i === w ? ' on' : ''}`, 'aria-current': i === w ? 'page' : null, disabled: !ready && i !== w, onclick: () => store.go(`review-${i + 1}`) }, `Week ${i + 1}`);
    }));
    if (prefs) prefs.hidden = !planView.canEdit(p);
    newPlan.hidden = !(p.done || p.saved);
    themes.textContent = week ? planView.themesLine(week) : '';
    saved.hidden = !p.saved;
    weekNote.hidden = !week?.note;
    // a week kept through a rebuild: "Approved with your earlier settings."
    const note = String(week?.note || '').replace(/\.$/, '');
    weekNote.textContent = note ? `${note.charAt(0).toUpperCase()}${note.slice(1)}.` : '';
    // the sodium question's days are said here, once (its buttons are in the footer)
    const lines = planView.bannerLines(p, week);
    warnings.replaceChildren(...(lines.length ? [h('div', { class: 'warn-box' }, lines.map(l => h('p', {}, l)))] : []));
    if (week) drawGrid(p, week);
    else { gridKey = ''; grid.replaceChildren(h('p', { class: 'lead' }, `Week ${n} isn't built yet.`)); }
    const tg = p.targets;
    targets.textContent = tg ? `Your targets: ${Math.round(tg.kcal).toLocaleString('en-US')} cal · ${Math.round(tg.protein)} g protein a day${tg.sodiumMode === 'doctor' && tg.sodiumMax ? ` · under ${weekView.sodiumText(tg.sodiumMax)} sodium` : ''}` : '';
    targets.hidden = !tg || !week;
    // the panel's meal must be in this week
    if (ui.slotId && !(week?.slots || []).some(s => s.id === ui.slotId)) { ui.slotId = null; ui.view = 'dish'; }
    ask.update(p, mode, week);
    panel.update();
    trace.update(p, planView.anchorNotes(p, week));
    setFooter(footerFor(p, mode, count));
  }

  // every key is given each time: setFooter merges into the footer it has
  function footerFor(p, mode, count) {
    const back = { label: '‹ Back', onClick: () => store.go(w > 0 ? `review-${w}` : 'build') };
    const none = { others: [], primary: null };
    const busy = !!ui.busy || p.running;
    if (mode === 'asking') return { ...none, back, primary: { label: planView.approveLabel(w, count), disabled: busy, onClick: () => answer({ text: planView.APPROVE_TEXT }) } };
    if (mode === 'sodium') {
      const q = p.question;
      return {
        ...none, back,
        others: (q.options || []).includes('lower') ? [{ label: 'Find lower-salt meals', disabled: busy, onClick: () => answer({ answer: 'lower' }) }] : [],
        primary: { label: 'OK, that\'s fine', disabled: busy, onClick: () => answer({ answer: 'ok' }) }
      };
    }
    if (mode === 'other-week') return { ...none, back, primary: { label: `Go to week ${p.question.week + 1}`, onClick: () => store.go(`review-${p.question.week + 1}`) } };
    if (mode === 'done' || mode === 'saved') return { ...none, back, primary: { label: 'See your plan', onClick: () => store.go('print') } };
    return { ...none, back };
  }

  // after an approval the next week builds: watch it on Build (the shared handler brings the screen back here)
  const off = store.on('plan', what => {
    // a reply's run that goes on to fix_week says so
    if (what === 'step') ui.busy = planView.replyWords(ui.busy, store.plan.trace.at(-1)?.node);
    if (what === 'approved' && ui.answering && !store.plan.done && store.plan.approved.includes(w)) {
      ui.answering = false;
      ui.busy = null;
      return store.go('build');
    }
    update();
  });
  const onKey = e => { if (e.key === 'Escape' && ui.slotId) select(null); };
  document.addEventListener('keydown', onKey);
  update();
  const p = store.plan;
  const first = footerFor(p, planView.reviewMode(p, w), p.count || p.weeks.length);
  return { ...first, cleanup: () => { off(); closeBox?.(); document.removeEventListener('keydown', onKey); document.body.classList.remove('sheet-open'); } };
}
