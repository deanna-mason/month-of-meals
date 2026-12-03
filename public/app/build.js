// Build: the wait while the plan builds (a bar per week, a food tip, "Your plan so far", the kitchen row). After the
// last approval it shows the finishing wait. Everything comes from store.plan.
import { h, heading, warnBox } from './dom.js';
import { traceDetails } from './trace.js';
import { SAVED_NOTE } from './saved-note.js';

const weekView = window.weekView;
const dishArt = window.dishArt;
const ingredientArt = window.ingredientArt;
const tips = window.tips;

const TURN_MS = 13000;
const POP_MS = 420;

// the drawings' list, fetched once for the whole visit (a failed fetch leaves the tips without "in your plan")
let manifest = null;
const manifestReady = fetch('/art/manifest.json').then(r => (r.ok ? r.json() : null)).then(m => { manifest = m; return m; }).catch(() => null);
// a dish drawing's empty space underneath, as a share of its height (scripts/art-pad.js; missing: 0): the shelf
// shifts the drawing down by it so the plate stands on the plank instead of floating above it
const dishPad = dish => manifest?.dishes.find(d => d.name === dish)?.padBottom || 0;
const ingredientFile = name => manifest?.ingredients.find(i => i.name === name)?.file || `/art/ingredients/${name}.webp`;

// the tips seen this visit, shared by every visit to the step (so coming back doesn't start the list over)
const seen = new Set();
const tipNumber = new Map();

const planView = window.planView;
const landed = p => p.weeks.filter(w => planView.weekBuilt(w));

export function render({ store, screen, setFooter, signal }) {
  const pv = planView;
  if (!store.plan.id && !store.plan.running) store.startPlan();

  const bar = h('ol', { class: 'week-bar', 'aria-hidden': 'true' });
  const status = h('p', { class: 'build-status', role: 'status' });
  const word = h('p', { class: 'build-word muted' });
  const failed = h('div', { class: 'build-failed' });
  const saved = h('div', { class: 'warn-box saved-note', role: 'note', hidden: true }, h('p', {}, SAVED_NOTE));
  const progress = h('section', { class: 'build-progress' }, bar, status, word);

  const tip = tipCard(store);
  const shelf = shelfSection(store);
  const kitchen = kitchenSection();
  const trace = traceDetails(store.plan);

  screen.append(heading('Building your plan'), saved, failed, progress, tip.el, shelf.el, kitchen.el, trace.el);

  function update() {
    const p = store.plan;
    const built = pv.builtCount(p.weeks);
    const count = p.count || p.weeks.length || Number(store.settings.weeks) || 4;
    bar.hidden = p.finishing;
    saved.hidden = !p.saved;
    progress.hidden = p.saved;
    bar.replaceChildren(...Array.from({ length: count }, (_, i) => {
      const state = p.approved.includes(i) ? 'done' : pv.weekBuilt(p.weeks[i]) ? 'built' : i === built && !p.failed ? 'current' : 'future';
      return h('li', { class: state });
    }));
    // the finishing wait: its usual time, and the prep plans ready so far (the poll reads them meanwhile)
    const fin = pv.finishingLines(p.prep, count);
    const line = p.failed ? 'Stopped.'
      : p.done ? 'Your plan is ready.'
      : p.finishing ? fin.line
      : p.question ? `Week ${p.question.week + 1} is ready for you.`
      : weekView.buildStatus(count, built, p.approved.length);
    // a status line is read out when it changes: only set it then, so the same words aren't announced again
    if (status.textContent !== line) status.textContent = line;
    word.textContent = p.failed || p.done || p.question ? '' : p.finishing ? fin.word : p.word || 'Planning your meals…';
    failed.replaceChildren(...(p.failed ? [warnBox([p.failed, pv.retryLine(p)])] : []));
    shelf.update(p);
    kitchen.update(p, count);
    tip.planChanged(p);
    trace.update(p);
    setFooter(footerFor(store));
  }

  const off = store.on('plan', update);
  manifestReady.then(() => { if (!signal.aborted) update(); });
  update();
  return { ...footerFor(store), cleanup: () => { off(); tip.stop(); shelf.stop(); } };
}

// the footer follows the plan: Try again when it stopped, the question's week when it's asking, the plan when done
function footerFor(store) {
  const p = store.plan;
  const back = { label: '‹ Back', onClick: () => store.go('ready') };
  if (p.saved) return { back, primary: { label: 'See your plan', onClick: () => store.go(planView.resumeStep(p)) } };
  if (p.failed && p.id) return { back, primary: { label: 'Try again', onClick: () => store.retry(), disabled: p.running } };
  if (p.question) return { back, primary: { label: `Go to week ${p.question.week + 1}`, onClick: () => store.go(`review-${p.question.week + 1}`) } };
  if (p.done) return { back, primary: { label: 'See your plan', onClick: () => store.go('print') } };
  return { back };
}

// One tip at a time: the drawing big with its name on a leader line, the kind ("Prep tip · it's in your plan"), the
// text, and ‹ n of 59 ›. It turns every 13 s, and waits while the pointer or focus is on it.
function tipCard(store) {
  const pv = planView;
  const img = h('img', { class: 'tip-img', alt: '', width: 220, height: 220, decoding: 'async' });
  const label = h('span', { class: 'tip-label hand' });
  const art = h('figure', { class: 'tip-art' }, img, label);
  const kind = h('p', { class: 'tip-kind hand' });
  const body = h('p', { class: 'tip-body' });
  const count = h('span', { class: 'tip-count' });
  const prev = h('button', { type: 'button', class: 'tip-turn', 'aria-label': 'Previous tip', onclick: () => go(-1) }, '‹');
  const next = h('button', { type: 'button', class: 'tip-turn', 'aria-label': 'Next tip', onclick: () => go(1) }, '›');
  const words = h('div', { class: 'tip-words', 'aria-live': 'off' }, kind, body, h('div', { class: 'tip-nav' }, prev, count, next));
  const el = h('section', { class: 'tip-card', 'aria-label': 'A food tip while you wait' }, art, words);

  const shown = [];
  let at = -1;
  let turn = 0;
  let paused = false;
  let foods = new Set();
  let weeksLanded = 0;

  function nextItem() {
    turn++;
    if (manifest && pv.planCardTurn(turn, weeksLanded)) {
      const card = weekView.fromYourPlanCard(landed(store.plan), manifest, Math.floor(turn / 4) - 1);
      if (card) return { card };
    }
    const t = tips.pickTip(foods, seen);
    if (!tipNumber.has(t.id)) tipNumber.set(t.id, tipNumber.size + 1);
    return { tip: t };
  }

  function draw() {
    const item = shown[at];
    if (item.card) {
      img.src = item.card.file;
      label.textContent = pv.foodLabel(item.card.name);
      kind.textContent = 'From your plan';
      body.textContent = item.card.text;
      count.textContent = `${item.card.at} of ${item.card.total}`;
    } else {
      img.src = ingredientFile(item.tip.food);
      label.textContent = pv.foodLabel(item.tip.food);
      kind.textContent = pv.tipKind(item.tip, foods, tips.KIND_LABELS);
      body.textContent = item.tip.text;
      count.textContent = `${tipNumber.get(item.tip.id)} of ${tips.TIPS.length}`;
    }
    el.classList.toggle('from-plan', !!item.card);
    prev.disabled = at === 0;
    // the soft float-in (reduced motion: the base CSS turns animations off, so it's a plain swap)
    el.classList.remove('turning');
    void el.offsetWidth;
    el.classList.add('turning');
  }

  function go(step, { auto = false } = {}) {
    if (step < 0 && at > 0) at--;
    else if (step > 0) { if (at === shown.length - 1) shown.push(nextItem()); at++; }
    else return;
    // a turn the person asked for is read out; an automatic one isn't
    words.setAttribute('aria-live', auto ? 'off' : 'polite');
    draw();
    if (!auto) restart();
  }

  let timer = null;
  const restart = () => { clearInterval(timer); timer = setInterval(() => { if (!paused && !document.hidden) go(1, { auto: true }); }, TURN_MS); };
  const hold = on => () => { paused = on || el.matches(':hover') || el.contains(document.activeElement); };
  el.addEventListener('mouseenter', hold(true));
  el.addEventListener('mouseleave', hold(false));
  el.addEventListener('focusin', hold(true));
  el.addEventListener('focusout', () => setTimeout(hold(false)));

  function planChanged(p) {
    const weeks = landed(p);
    weeksLanded = weeks.length;
    foods = manifest ? new Set(ingredientArt.forPlan(weeks, manifest).map(x => x.name)) : new Set();
    if (at < 0) { go(1, { auto: true }); restart(); } else if (!shown[at].card) kind.textContent = pv.tipKind(shown[at].tip, foods, tips.KIND_LABELS);
  }

  return { el, planChanged, stop: () => clearInterval(timer) };
}

// One shelf per week, newest on top and in full; older weeks fold to one row. Meals named in the trace show as
// picked and are replaced by the week's real meals when it lands (a week still filling shows only picks).
function shelfSection(store) {
  const pv = planView;
  const rows = h('div', { class: 'shelves' });
  const detail = h('div', { class: 'shelf-detail', role: 'status' });
  const el = h('section', { class: 'plan-shelf', hidden: true },
    h('h2', { class: 'hand section-title' }, 'Your plan so far'), rows, detail);
  const items = new Map(); // key -> li
  const folds = new Map(); // week -> its <details> (kept, so one opened stays open)
  const queue = [];
  let popping = null;
  let selected = null;
  let detailKey = '';

  function wanted(p) {
    const weeks = p.weeks.filter(pv.weekBuilt);
    const real = weekView.pickedDishes(weeks).map(d => ({ ...d, landed: true }));
    const inWeeks = new Set(weeks.flatMap(w => (w.slots || []).map(s => s.id)));
    // the trace's picks, and after a reload the meals the status already has in the week being filled
    const early = pv.earlyPicks(p.weeks, p.picks)
      .filter(({ slotId }) => !inWeeks.has(slotId))
      .map(({ slotId, kind, fill }) => ({ slotId, week: Number(/^w(\d+)/.exec(slotId)[1]) - 1, dish: dishArt.dishFor(kind, fill), title: weekView.shortName(fill), recipeId: fill.recipeId, foodId: fill.foodId, landed: false }));
    return [...early, ...real].map(d => ({ ...d, key: `${d.slotId}:${d.dish}` }));
  }

  function popNext() {
    const li = queue.shift();
    if (!li) { popping = null; return; }
    li.classList.add('pop');
    popping = setTimeout(popNext, POP_MS);
  }

  function slotOf(p, slotId) {
    for (const w of p.weeks) for (const s of w?.slots || []) if (s.id === slotId) return { slot: s, week: w.index ?? p.weeks.indexOf(w) };
    return null;
  }

  // the line under the shelf for the dish picked; redrawn only when what it says changes (it's a status line)
  function showDetail(p) {
    if (!selected || !items.has(selected.key)) { detailKey = ''; detail.replaceChildren(); return; }
    const found = selected.landed ? slotOf(p, selected.slotId) : null;
    const note = p.notes[selected.slotId];
    const canDislike = !!(found && found.slot.fill && !found.slot.fixed && p.id && !p.saved);
    const key = JSON.stringify([selected.key, selected.title, !!found, canDislike, note || '']);
    if (key === detailKey) return;
    detailKey = key;
    const button = canDislike ? h('button', { type: 'button', class: 'btn outline small', onclick: () => dislike(button) }, 'Didn\'t like it') : null;
    // (replaceChildren would write a null as the word "null")
    detail.replaceChildren(...[
      h('p', { class: 'shelf-name' }, h('b', {}, selected.title), ` · week ${selected.week + 1}`),
      button,
      !found ? h('p', { class: 'help' }, 'Still being picked. Once its week is ready you can mark it "Didn\'t like it".') : null,
      note ? h('p', { class: 'note' }, note) : null].filter(Boolean));
  }

  async function dislike(button) {
    const pick = selected;
    button.disabled = true;
    const out = await store.dislike(pick.slotId);
    if (out.lost) return;
    if (out.error) store.plan.notes[pick.slotId] = out.error;
    // an update in between replaces selected with a new object for the same dish: compare by key
    if (selected?.key === pick.key) { detailKey = ''; showDetail(store.plan); }
  }

  function select(d) {
    selected = d;
    for (const [key, li] of items) li.querySelector('button').setAttribute('aria-pressed', String(key === d.key));
    showDetail(store.plan);
  }

  function dishLi(d) {
    let li = items.get(d.key);
    if (!li) {
      li = h('li', { class: 'shelf-dish' },
        h('button', { type: 'button', 'aria-pressed': 'false', 'aria-label': `${d.title}, week ${d.week + 1}`, onclick: () => select(items.get(d.key).dish) },
          h('img', { src: dishArt.src(d.dish), alt: '', width: 64, height: 64, loading: 'lazy', decoding: 'async' }),
          h('span', { class: 'dish-tag', 'aria-hidden': 'true' }, d.title)));
      // once settled it stays still (moving rows or opening its week doesn't replay it)
      li.addEventListener('animationend', () => li.classList.add('settled'));
      items.set(d.key, li);
      queue.push(li);
    }
    li.dish = d;
    // set on every update: the manifest may arrive after the dish was first drawn
    li.querySelector('img').style.setProperty('--pad', dishPad(d.dish));
    return li;
  }

  // an older week, folded: "Week 1 · 15 meals" and its first drawings on a plank; open, its full shelf
  function foldFor(g, lis) {
    let fold = folds.get(g.week);
    if (!fold) {
      fold = h('details', { class: 'shelf-fold' }, h('summary', {}), h('ol', { class: 'shelf' }));
      folds.set(g.week, fold);
    }
    fold.querySelector('summary').replaceChildren(
      h('span', { class: 'fold-name' }, g.summary),
      h('span', { class: 'fold-art', 'aria-hidden': 'true' }, g.preview.map(dish => h('img', { src: dishArt.src(dish), alt: '', width: 30, height: 30, loading: 'lazy', style: `--pad:${dishPad(dish)}` }))));
    fold.querySelector('ol').replaceChildren(...lis);
    return fold;
  }

  function update(p) {
    const groups = pv.shelfWeeks(wanted(p));
    const list = groups.flatMap(g => g.dishes);
    el.hidden = !list.length;
    const keep = new Set(list.map(d => d.key));
    for (const [key, li] of items) if (!keep.has(key)) { li.remove(); items.delete(key); }
    // a dish that went (a rebuild) doesn't wait to pop
    const live = new Set(items.values());
    for (let i = queue.length - 1; i >= 0; i--) if (!live.has(queue[i])) queue.splice(i, 1);
    for (const week of folds.keys()) if (!groups.some(g => g.folded && g.week === week)) folds.delete(week);
    rows.replaceChildren(...groups.map(g => {
      const lis = g.dishes.map(dishLi);
      if (!g.folded) return h('div', { class: 'shelf-row' }, h('p', { class: 'shelf-week' }, `Week ${g.week + 1}`), h('ol', { class: 'shelf' }, lis));
      // a folded week's dishes don't wait their turn to pop: they're already there, just still
      for (const li of lis) {
        const at = queue.indexOf(li);
        if (at >= 0) queue.splice(at, 1);
        li.classList.add('pop', 'settled');
      }
      return foldFor(g, lis);
    }));
    if (selected) selected = items.get(selected.key)?.dish || null;
    if (!popping && queue.length) popNext();
    showDetail(p);
  }

  return { el, update, stop: () => clearTimeout(popping) };
}

function kitchenSection() {
  const row = h('ul', { class: 'kitchen-row' });
  const title = h('h2', { class: 'hand section-title' }, planView.kitchenTitle(4));
  const el = h('section', { class: 'kitchen', hidden: true }, title, row);
  let drawn = '';
  function update(p, count) {
    title.textContent = planView.kitchenTitle(count);
    const list = manifest ? weekView.kitchenRow(landed(p), manifest) : [];
    el.hidden = !list.length;
    const key = list.map(x => x.name).join();
    if (key === drawn) return;
    drawn = key;
    const before = new Set([...row.children].map(li => li.dataset.name));
    row.replaceChildren(...list.map(x => h('li', { class: before.has(x.name) ? '' : 'arrive', 'data-name': x.name },
      h('img', { src: x.file, alt: '', width: 56, height: 56, loading: 'lazy' }),
      h('span', {}, planView.foodLabel(x.name)))));
  }
  return { el, update };
}
