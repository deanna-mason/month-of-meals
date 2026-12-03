// The shell: sidebar, screen and footer, redrawn per step. A step renders into the screen (a <form>) and returns its
// footer { back?, others?, primary?, cleanup? }; signal aborts and cleanup runs when the step changes.
import { store } from './store.js';
import * as api from './api.js';
import { h, warnBox } from './dom.js';
import { renderSidebar } from './sidebar.js';
import { renderFooter } from './footer.js';
import * as build from './build.js';
import * as printStep from './print-step.js';
import * as review from './review.js';
import { groupOf, reviewWeek } from './steps.js';
import * as targets from './steps/targets.js';
import * as foodsAvoid from './steps/foods-avoid.js';
import * as foodsHave from './steps/foods-have.js';
import * as workOut from './steps/work-out.js';
import * as ready from './steps/ready.js';
import * as yourWeek from './steps/your-week.js';
import * as cooking from './steps/cooking.js';
import * as taste from './steps/taste.js';
import * as health from './steps/health.js';

const model = window.intakeModel;
const planView = window.planView;

const SCREENS = {
  targets: targets.render,
  avoid: foodsAvoid.render,
  have: foodsHave.render,
  week: yourWeek.render,
  cooking: cooking.render,
  taste: taste.render,
  health: health.render,
  'work-1': workOut.about,
  'work-2': workOut.day,
  ready: ready.render
};

Object.assign(SCREENS, { build: build.render, review: review.render, print: printStep.render });
const screenFor = step => SCREENS[step] || (reviewWeek(step) ? SCREENS.review : null);

const sidebar = document.getElementById('sidebar');
// the sidebar lists Review's weeks, so it's drawn again when the plan's week count changes (a rebuild can change it
// after the screen has already moved to Build)
const weekCount = () => store.plan.count || store.plan.weeks.length || store.settings.weeks;
let sidebarWeeks = null;
function drawSidebar(step) {
  sidebarWeeks = weekCount();
  renderSidebar(sidebar, { step, weeks: sidebarWeeks, canOpen: g => ['targets', 'details'].includes(g.id) || !!store.plan.id });
}
const screen = document.getElementById('screen-form');
const footer = document.getElementById('footer');
let config = {};
// while a plan's settings are edited (store.editing), each settings step gets the edit line at the top and its Save
// is held while the save is on its way or the sodium question waits
let editLine = null;
let editDrawn = '';
const editKey = () => JSON.stringify([store.editing?.busy, planView.editBlock(store.plan), store.plan.question?.week, (store.plan.approved || []).length]);
const editingHere = step => !!store.editing && ['targets', 'details'].includes(groupOf(step)?.id);
function shown(cfg) {
  if (!editingHere(store.step) || !cfg.primary) return cfg;
  const held = store.editing.busy || !!planView.editBlock(store.plan);
  return { ...cfg, primary: { ...cfg.primary, disabled: cfg.primary.disabled || held, label: store.editing.busy ? 'Saving…' : cfg.primary.label } };
}

// the edit line: what saving does, the approved weeks, and a way back without saving; amber when the sodium
// question has to be answered first
function drawEditLine() {
  if (!editLine) return;
  const p = store.plan;
  const blocked = planView.editBlock(p);
  const q = p.question;
  editLine.replaceChildren(...[ // (replaceChildren would write null as text)
    h('p', {}, planView.editNote((p.approved || []).length), store.editing?.restored ? ' Your unsaved changes are back.' : '', ' ',
      h('button', { type: 'button', class: 'link', onclick: () => store.backToPlan() }, 'Back to your plan without saving')),
    blocked ? h('p', { class: 'note warn', role: 'status' }, blocked, ' ',
      h('a', { class: 'link', href: `#review-${q.week + 1}` }, `Go to week ${q.week + 1}`)) : null].filter(Boolean));
}
// each draw is numbered: a screen's late work (a fetch that answers after the person moved on) checks isCurrent(),
// its fetches get the draw's signal (aborted when the step changes), and its cleanup runs before the next draw
let drawn = 0;
let current = { abort: null, cleanup: null };

function draw(step) {
  current.abort?.abort();
  try { current.cleanup?.(); } catch (error) { console.error(error); }
  const id = ++drawn;
  const controller = new AbortController();
  current = { abort: controller, cleanup: null };
  const isCurrent = () => id === drawn;

  drawSidebar(step);

  screen.replaceChildren();
  screen.dataset.step = step;
  editLine = editingHere(step) ? h('div', { class: 'edit-line', role: 'note' }) : null;
  if (editLine) { editDrawn = editKey(); drawEditLine(); screen.append(editLine); }
  if (store.notice?.step === step) screen.append(h('p', { class: 'notice', role: 'status' }, store.notice.text));
  if (store.flash?.step === step) screen.append(warnBox(store.flash.lines));
  // footer changes from a screen (a button turned off while it waits) count only while that screen is showing
  const setFooter = patch => { if (isCurrent()) { config = { ...config, ...patch }; renderFooter(footer, shown(config)); } };
  const setPrimary = patch => { if (isCurrent()) setFooter({ primary: { ...config.primary, ...patch } }); };
  const ctx = { store, model, api, planView, screen, setPrimary, setFooter, isCurrent, signal: controller.signal };
  const { cleanup, ...footerConfig } = screenFor(step)?.(ctx) || {};
  current.cleanup = cleanup || null;
  config = footerConfig;
  renderFooter(footer, shown(config));

  const title = screen.querySelector('h1')?.textContent;
  document.title = title ? `${title} · Month of Meals` : 'Month of Meals';
  // focus the first box when the screen asks for it, else the heading, so a screen reader hears the new step
  const first = screen.querySelector('[autofocus]');
  const h1 = screen.querySelector('h1');
  if (h1) h1.tabIndex = -1;
  (first || h1)?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

screen.addEventListener('submit', event => {
  event.preventDefault();
  if (config.primary && !config.primary.disabled) config.primary.onClick();
});

store.on('step', draw);
store.on('plan', () => {
  if (weekCount() !== sidebarWeeks) drawSidebar(store.step);
  // editing: the save's progress, a sodium question that came or went, a week approved meanwhile. Drawn again only
  // when one of those changed (a build sends many events; redrawing would take the focus off a footer button)
  if (editingHere(store.step)) {
    const key = editKey();
    if (key !== editDrawn) { editDrawn = key; drawEditLine(); renderFooter(footer, shown(config)); }
  }
});
window.addEventListener('hashchange', () => store.show(location.hash.slice(1)));
// (groupOf: an unknown address starts at Targets.) A plan link (?plan=id) opens on the step the plan is at; without
// one, Build, Review and Print have nothing to show (and Build would start a plan), so the visit starts at Ready.
const PLAN_STEPS = ['build', 'review', 'print'];
(async () => {
  const planId = new URLSearchParams(location.search).get('plan');
  const asked = groupOf(location.hash.slice(1)) ? location.hash.slice(1) : 'targets';
  if (planId) return store.go(await store.resume(planId));
  if (PLAN_STEPS.includes(groupOf(asked)?.id)) store.go('ready');
  else store.show(asked);
})();
