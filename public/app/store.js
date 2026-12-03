// What the screens share: the draft settings, the plan once started, and the current step (kept in the address so
// Back walks steps). Screens change store.settings then store.save(); store.go(step) moves on.
import { isStep, groupOf } from './steps.js';
import * as api from './api.js';

const KEY = 'mealplan.settings';
const model = window.intakeModel;
const planView = window.planView;

export function emptyPlan() {
  return {
    id: null, weeks: [], approved: [], question: null, prep: {}, swaps: {}, changes: {},
    dislikes: { recipes: [], foods: [] }, swapFoods: [], targets: null, done: false, failed: null,
    // count: weeks; trace: "How it decided" rows; word: planner status; running: a stream is read; finishing: prep
    // and list after the last approval; saved: read back after a restart; notes; picks: trace meals
    count: 0, trace: [], picks: {}, word: '', running: false, finishing: false, saved: false, profile: null, notes: {}
  };
}

// the draft from this tab's last visit, over the defaults (so a draft saved by an older page still has every key);
// storage can be blocked or empty, and then the defaults are used
function loadSettings() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') return mergeDraft(model.defaults(), saved);
  } catch { /* blocked storage or a broken draft: start fresh */ }
  return model.defaults();
}

// the object fields are merged a key at a time, so a draft missing one key (about.exact, sodium.mg) still has it
const OBJECT_KEYS = ['targets', 'about', 'sodium', 'repeat', 'effort', 'overrides', 'carried'];
const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
function mergeDraft(base, saved) {
  const out = { ...base, ...saved };
  for (const k of OBJECT_KEYS) if (isObject(base[k]) || isObject(saved[k])) out[k] = { ...(isObject(base[k]) ? base[k] : {}), ...(isObject(saved[k]) ? saved[k] : {}) };
  return out;
}

const listeners = {};

export const store = {
  settings: loadSettings(),
  plan: emptyPlan(),
  step: 'targets',
  // a message for the next screen shown (a server error that sent the person back to a step): { step, lines }
  flash: null,
  // a plain (not amber) line for the next screen shown, e.g. "Your settings are saved…": { step, text }
  notice: null,
  // editing a plan's settings: { planId, from, then, keep (the new-plan draft), busy, base and start (settings as
  // JSON), restored, pending (an earlier edit waiting) }
  editing: null,
  unsavedEdit: null,
  // the settings were carried forward from the last plan ("Make a new plan", or an old plan's "Start a new plan with
  // these"): Targets shows the banner until the plan starts or "Start from scratch"
  fromLast: false,
  // the plan "Make a new plan" closed last (its old addresses lead to Ready)
  closedPlanId: null,

  save() {
    if (this.editing) return;
    try { sessionStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* the draft just isn't kept */ }
  },
  reset() {
    this.settings = model.defaults();
    this.save();
  },

  go(stepId) {
    const id = isStep(stepId) ? stepId : 'targets';
    if (location.hash.slice(1) === id) this.show(id);
    else location.hash = id;
  },
  // called when the address changes. A settings step on a plan that can still change opens in edit mode (the
  // plan's settings, fetched first); any other step ends edit mode without saving.
  show(stepId) {
    const id = isStep(stepId) ? stepId : 'targets';
    // Back into a plan closed by "Make a new plan": go to Ready so Build can't start a plan by itself. Only that
    // plan's addresses; any other ?plan (a failed resume) is left alone so Make my plan still works.
    if (isPlanStep(id) && !this.plan.id && !this.plan.running && this.closedPlanId
      && new URLSearchParams(location.search).get('plan') === this.closedPlanId) {
      history.replaceState(null, '', `${location.pathname}#ready`);
      return this.show('ready');
    }
    if (isSettingsStep(id) && !this.editing && planView.canEdit(this.plan)) return void editPreferences(id);
    if (this.editing && !isSettingsStep(id)) stopEditing();
    this.step = id;
    if (this.flash && this.flash.step !== this.step) this.flash = null;
    if (this.notice && this.notice.step !== this.step) this.notice = null;
    this.emit('step', this.step);
  },

  on(event, fn) {
    (listeners[event] ||= []).push(fn);
    return () => { listeners[event] = listeners[event].filter(f => f !== fn); };
  },
  emit(event, data) {
    for (const fn of listeners[event] || []) {
      try { fn(data); } catch (error) { console.error(error); }
    }
  }
};

// ---------- the plan: one handler for every stream, so each event changes the plan in one place ----------

const plan = () => store.plan;
const isPlanStep = id => ['build', 'review', 'print'].includes(groupOf(id)?.id);
const changed = what => store.emit('plan', what);
const NO_PLAN = 'That plan isn\'t on this computer anymore.';
// moves to a step unless it's already showing (the screen showing it updates itself on 'plan'). While the
// settings are being edited the screen stays put: the step is kept for when editing ends.
const goTo = step => {
  if (store.editing) store.editing.then = step;
  else if (store.step !== step) store.go(step);
};
// the same, but drawn again even when that step is showing (a new question)
const moveTo = step => {
  if (store.editing) store.editing.then = step;
  else store.go(step);
};

// the weeks array grows as weeks land; the gaps are null, never holes (so weeksDiffer compares like with like)
function setWeek(w, week) {
  const p = plan();
  while (p.weeks.length < w) p.weeks.push(null);
  p.weeks[w] = week;
  p.count = Math.max(p.count, p.weeks.length);
}

async function refreshSwapFoods() {
  const r = await api.getPlan(plan().id);
  if (r.ok && r.data.swapFoods) { plan().swapFoods = r.data.swapFoods; changed('swapFoods'); }
}

// after rebuild_weeks: approved weeks stay, the rest start over and the screen goes to Build; the GET then brings
// the new week count, swaps, changes and dislikes
async function onRebuilt() {
  const p = plan();
  p.weeks = p.weeks.map((w, i) => (p.approved.includes(i) ? w : null));
  Object.assign(p, { swaps: {}, changes: {}, notes: {}, picks: {}, question: null, finishing: false });
  goTo('build');
  changed('rebuild');
  const id = p.id;
  const r = await api.getPlan(id);
  if (!r.ok || plan().id !== id) return;
  const next = planView.rebuiltPlan(r.data);
  // a question that arrived while the GET was on its way stays
  if (plan().question) delete next.question;
  next.weeks = next.weeks.map((w, i) => w || plan().weeks[i] || null);
  Object.assign(plan(), next);
  changed('rebuild');
}

export function onEvent(event, data) {
  const p = plan();
  if (event === 'start') {
    p.id = data.threadId;
    history.replaceState(null, '', `?plan=${encodeURIComponent(p.id)}${location.hash}`);
  } else if (event === 'step') {
    p.trace.push({ node: data.node, decision: data.decision ?? null, why: data.why });
    p.word = planView.stepWords(data.node) || p.word;
    for (const pick of planView.picksFrom(data.node, data.decision)) p.picks[pick.slotId] = { kind: pick.kind, fill: pick.fill };
    // the profile is saved once setup_month is done: its swap foods are there for "Also good" at once
    if (data.node === 'setup_month') refreshSwapFoods();
    if (data.node === 'rebuild_weeks') onRebuilt();
    if (planView.finishing(data.node, p.approved.length, p.count) && !p.finishing) {
      p.finishing = true;
      p.question = null;
      goTo('build');
    }
  } else if (event === 'week') {
    setWeek(data.week, data.plan);
  } else if (event === 'approved') {
    if (Number.isInteger(data.week)) {
      if (!p.approved.includes(data.week)) p.approved = [...p.approved, data.week].sort((a, b) => a - b);
      p.prep[data.week] = p.prep[data.week] || 'waiting';
    }
  } else if (event === 'interrupt') {
    p.swaps = planView.dropApplied(p.swaps, data.week, data.plan);
    p.changes = planView.dropApplied(p.changes, data.week, data.plan, { all: true });
    // a question can arrive with plan null: the week the page has stays
    if (data.plan) setWeek(data.week, data.plan);
    p.question = { ...data, plan: data.plan || p.weeks[data.week] || null };
    p.finishing = false;
    p.failed = null;
    moveTo(`review-${data.week + 1}`);
  } else if (event === 'done') {
    p.done = true;
    p.question = null;
    p.finishing = false;
    // the weeks the server says were approved (counted here only when an older server leaves them out)
    p.approved = Array.isArray(data.approved) ? data.approved.slice() : Array.from({ length: p.count }, (_, w) => w);
    for (const w of p.approved) p.prep[w] = 'ready';
    goTo('print');
  } else if (event === 'error') {
    p.failed = planView.serverText(data.error || 'A step didn\'t finish.');
    p.question = null;
    p.finishing = false;
    goTo('build');
  }
  changed(event);
}

// reads a call's events through onEvent; the poll waits meanwhile. A stream that outlives "Make a new plan" is dropped.
// An error with busy: true isn't a failure (another run had the plan): the plan is read again to show where it is.
async function stream(r) {
  const owner = plan();
  let busy = false;
  owner.running = true;
  changed('running');
  try {
    await api.readEvents(r.stream, (event, data) => {
      if (plan() !== owner) return;
      if (event === 'error' && data?.busy) busy = true;
      else onEvent(event, data);
    });
  } finally {
    owner.running = false;
    if (plan() === owner) changed('running');
  }
  if (busy && plan() === owner) await poll();
}

// Make my plan: POST /api/plans with the settings. A 400 goes back to the step its first problem is on (with the
// problem in amber there), like the Ready screen's preview; any other answer before the stream, to Ready.
async function startPlan() {
  const p = plan();
  if (p.id || p.running) return;
  const local = localFlash(store.settings);
  // (after Build has finished drawing: this is called from its render)
  if (local) return void queueMicrotask(() => backTo(local));
  store.fromLast = false;
  store.unsavedEdit = null;
  store.plan = emptyPlan();
  plan().count = Number(store.settings.weeks) || 4;
  plan().running = true;
  plan().word = 'Planning your meals…';
  changed('starting');
  const r = await api.startPlan(model.toProfile(store.settings));
  if (r.stream) return stream(r);
  plan().running = false;
  const details = r.data?.details || [];
  if (r.status === 400 && details.length) {
    store.flash = { step: model.stepForError(details[0]), lines: details.map(d => planView.serverText(model.errorText(d))) };
  } else {
    store.flash = { step: 'ready', lines: [planView.serverText(r.data?.error || 'The plan couldn\'t start.')] };
  }
  backTo(store.flash);
}

// replaces Build in the address, so the browser's Back doesn't land on it and start the plan again
function backTo(flash) {
  store.flash = flash;
  history.replaceState(null, '', `${location.pathname}${location.search}#${flash.step}`);
  store.show(flash.step);
}

// model.localProblems as a flash on the first problem's step (every line shown there), or null
function localFlash(s) {
  const found = model.localProblems(s);
  return found.length ? { step: found[0].step, lines: found.map(x => x.line) } : null;
}

// Try again after a failed step: events, or the error text when it can't (another tab is running it, …)
async function retry() {
  const p = plan();
  if (!p.id || p.running) return;
  p.failed = null;
  p.word = 'Trying again…';
  // running now, so a poll already on its way doesn't bring the old failure back
  p.running = true;
  changed('retry');
  const r = await api.retry(p.id);
  if (r.stream) return stream(r);
  p.running = false;
  // a 404: the server may have restarted; the GET says how (gone, read back) or why it can't tell
  const check = r.status === 404 ? await api.getPlan(p.id) : null;
  if (check && lostPlan(p, check)) return;
  // another tab retried, or the plan is still working: not a failure (the poll brings any real one back)
  if (r.status === 409) {
    p.failed = null;
    changed('retry');
    return poll();
  }
  p.failed = planView.serverText((check ? check.data?.error : r.data?.error) || 'That didn\'t go through. Try again in a moment.');
  changed('failed');
}

// "Didn't like it" on a meal: events when the plan is asking about its week, else the server's answer.
// Returns { message } or { error } for the screen to show by the meal.
async function dislike(slotId) {
  const p = plan();
  const found = planView.findSlot(p.weeks, slotId);
  const before = found ? planView.shownFill(p.swaps, found.slot) : null;
  const r = await api.dislike(p.id, slotId);
  if (r.stream) {
    p.trace.push({ node: 'you', decision: 'didn\'t like a meal' });
    await stream(r);
    if (plan() === p && p.failed) return { error: p.failed };
    // as with a queued answer: the note by the meal, and what's now waiting on the server
    const message = planView.dislikeNote(before, { message: 'Noted: it won\'t be planned again.' }, found?.week);
    p.notes[slotId] = message;
    await syncQueued();
    changed('dislike');
    return { message };
  }
  const check = r.status === 404 ? await api.getPlan(p.id) : null;
  if (check && lostPlan(p, check)) return { lost: true };
  if (check) return { error: planView.serverText(check.data?.error || 'That didn\'t go through. Try again in a moment.') };
  if (!r.ok) return { error: planView.serverText(r.data?.error || 'That didn\'t go through. Try again in a moment.') };
  const out = r.data || {};
  if (out.dislikes) p.dislikes = out.dislikes;
  // a finished plan: changed now, and that week's prep is planned again
  if (r.status === 200 && out.plan && Number.isInteger(out.week)) { setWeek(out.week, out.plan); p.prep[out.week] = 'waiting'; }
  const message = planView.dislikeNote(before, out, found?.week, { queued: r.status === 202 });
  p.notes[slotId] = message;
  p.trace.push({ node: 'you', decision: 'didn\'t like a meal' });
  await syncQueued();
  changed('dislike');
  return { message };
}

// the swaps and changes waiting on the server (after a queued dislike or swap)
async function syncQueued() {
  const r = await api.getPlan(plan().id);
  if (!r.ok) return;
  Object.assign(plan(), { swaps: r.data.swaps, changes: r.data.changes, dislikes: r.data.dislikes });
}

// A plan link (?plan=id) picks up where it was. 200: the right step; 410: an old plan (its profile kept for
// "Start a new plan with these"); 404: gone (a restart with no saved file): Targets with an amber line.
async function resume(id) {
  store.fromLast = false;
  const r = await api.getPlan(id);
  const clearQuery = () => history.replaceState(null, '', location.pathname + location.hash);
  if (r.status === 410) {
    clearQuery();
    store.oldPlan = { error: r.data?.error, profile: r.data?.profile || null };
    store.flash = { step: 'targets', lines: [planView.serverText(r.data?.error || 'This plan was made with an older version of the app.')] };
    return 'targets';
  }
  if (r.status === 404) {
    clearQuery();
    store.flash = { step: 'targets', lines: [NO_PLAN] };
    return 'targets';
  }
  if (!r.ok) {
    // the server isn't answering: the link stays, so a reload tries again
    store.flash = { step: 'targets', lines: [planView.serverText(r.data?.error || 'The plan couldn\'t be loaded.')] };
    return 'targets';
  }
  store.plan = { ...emptyPlan(), ...planView.fromStatus(r.data, Number(store.settings.weeks) || 4) };
  return planView.resumeStep(r.data);
}

// Every 5 seconds, while no stream runs: prep progress, swaps, changes, dislikes, week count, and a question, failure or
// end missed after a reload. It moves the screen only from Build; while the last approval finishes, only prep is read.
async function poll() {
  const p = plan();
  if (!p.id || p.saved || (p.running && !p.finishing)) return;
  const r = await api.getPlan(p.id);
  if (plan() !== p || (p.running && !p.finishing)) return;
  if (lostPlan(p, r) || !r.ok) return;
  const s = r.data;
  let any = false;
  const set = (key, value) => { if (JSON.stringify(p[key]) !== JSON.stringify(value)) { p[key] = value; any = true; } };
  set('prep', { ...p.prep, ...s.prep });
  if (p.running) { if (any) changed('poll'); return; }
  set('swapFoods', s.swapFoods);
  set('swaps', s.swaps);
  set('changes', s.changes);
  set('dislikes', s.dislikes);
  if (s.targets) set('targets', s.targets);
  if (s.weeks.length) set('count', s.weeks.length);
  // an edit saved for later (202) went in at a review pause with no stream here to say so: the weeks not approved
  // are blank again, so the screen goes to Build for them (from Build or Review)
  const rebuilt = planView.rebuildSeen(p.weeks, s.weeks, s.approved);
  if (planView.weeksDiffer(p.weeks, s.weeks)) { p.weeks = s.weeks.slice(); any = true; }
  set('approved', s.approved);
  if (rebuilt) {
    Object.assign(p, { notes: {}, picks: {}, finishing: false });
    if (!s.waitingFor) p.question = null;
    if (store.step === 'build' || /^review-/.test(store.step)) goTo('build');
  }
  const onBuild = store.step === 'build';
  if (!p.question && s.waitingFor) {
    p.question = { ...s.waitingFor, plan: s.weeks[s.waitingFor.week] };
    p.failed = null;
    any = true;
    if (onBuild) store.go(`review-${s.waitingFor.week + 1}`);
  } else if (s.done && !p.done) {
    Object.assign(p, { done: true, question: null, finishing: false });
    any = true;
    if (onBuild) store.go('print');
  } else if (s.failed && !p.failed) {
    p.failed = planView.failedText(s);
    any = true;
  }
  if (any) changed('poll');
}
setInterval(() => { if (!document.hidden) poll(); }, 5000);

// After a restart the server no longer holds the plan: GET answers its saved file (saved: true) or 404s, other calls
// 404. Saved = read-only; 404 closes the plan on Targets. -> true when dealt with here, false for the caller to go on
function lostPlan(p, r) {
  if (plan() !== p) return false;
  if (r.status === 404) {
    stopEditing({ keepEdits: false });
    store.plan = emptyPlan();
    store.flash = { step: 'targets', lines: [NO_PLAN] };
    history.replaceState(null, '', `${location.pathname}#targets`);
    store.go('targets');
    return true;
  }
  if (!r.ok || !r.data?.saved) return false;
  Object.assign(p, planView.fromStatus(r.data, p.count), { question: null, failed: null, finishing: false });
  // Build would wait for weeks that never come: on to the saved plan (Review and Print show it where they are)
  if (store.step === 'build') goTo(planView.resumeStep(r.data));
  changed('saved');
  return true;
}

// ---------- editing a plan's settings (the filled button saves; leaving without saving drops the edit) ----------
// the new-plan draft is kept aside and comes back

const SETTINGS_GROUPS = ['targets', 'details'];
const isSettingsStep = id => SETTINGS_GROUPS.includes(groupOf(id)?.id);
const NO_PREFS = 'Your preferences couldn\'t be loaded right now. Try again in a moment.';

// the plan step to show: the one it was opened from, or where the plan moved meanwhile (a question, the end)
const planStep = () => store.editing?.then || store.editing?.from || 'build';

async function editPreferences(step = 'avoid') {
  if (store.editing) return store.go(step);
  const p = plan();
  if (!planView.canEdit(p)) return;
  const from = isSettingsStep(store.step) ? planView.resumeStep({ ...p, waitingFor: p.question }) : store.step;
  const r = await api.getPlan(p.id);
  if (plan() !== p || store.editing) return;
  if (r.status === 404) return void lostPlan(p, r);
  const s = r.ok ? r.data : null;
  const refuse = lines => {
    history.replaceState(null, '', `${location.search}#${from}`);
    store.flash = lines ? { step: from, lines } : null;
    return store.show(from);
  };
  // a plan the server lost on a restart (read back from its file) can't change: the plan step shows the
  // read-only note
  if (s?.saved) {
    p.saved = true;
    changed('saved');
    return refuse(null);
  }
  if (s?.done) return refuse(['This plan is finished, so its settings can\'t change now.']);
  // during the plan's first step the server has no settings to show yet
  // (when that first step failed, it has to be tried again first)
  if (s && !s.profile) return refuse([s.failed ? 'Press Try again first; your settings open once the plan\'s first step finishes.' : 'Your settings open once the plan\'s first step finishes, in a few seconds.']);
  const fresh = s ? model.forEdit(s) : null;
  if (!fresh) return refuse([NO_PREFS]);
  p.profile = s.profile;
  const base = JSON.stringify(s.profile);
  const kept = planView.restoreEdit(store.unsavedEdit, p.id, s.profile);
  store.unsavedEdit = null;
  const settings = kept ? model.withFreshDislikes(kept, fresh) : fresh;
  store.editing = { planId: p.id, from, then: null, keep: store.settings, busy: false, base, start: JSON.stringify(fresh), restored: !!kept, pending: !!s.pendingProfile };
  store.settings = settings;
  store.go(step);
}

// editing ends: the new-plan draft comes back. Unless it ended by a save or "Back to your plan without saving",
// changed settings are kept aside for the next time this plan's settings open.
function stopEditing({ keepEdits = true } = {}) {
  const e = store.editing;
  if (!e) return;
  store.editing = null;
  const changedHere = JSON.stringify(store.settings) !== e.start;
  store.unsavedEdit = keepEdits && changedHere ? { planId: e.planId, settings: store.settings, base: e.base } : null;
  store.settings = e.keep;
}

// "Back to your plan": nothing is saved, and the edits are let go. (Editing ends here, not when the address
// changes, so an event that arrives in between moves the screen as usual.)
function backToPlan() {
  const back = planStep();
  stopEditing({ keepEdits: false });
  store.go(back);
}

async function saveSettings() {
  const e = store.editing;
  const p = plan();
  if (!e || e.busy || e.planId !== p.id) return;
  const here = store.step;
  const blocked = planView.editBlock(p);
  if (blocked) {
    store.flash = { step: here, lines: [blocked] };
    return store.show(here);
  }
  const local = localFlash(store.settings);
  if (local) {
    store.flash = local;
    return store.go(local.step);
  }
  e.busy = true;
  changed('editing');
  const r = await api.putProfile(p.id, model.toProfile(store.settings));
  e.busy = false;
  const o = planView.editOutcome(r);
  if (o.kind === 'stream') {
    // the plan was asking about a week: the rebuild starts now, watched on Build (read even when the person left the
    // edit while the save was on its way: the settings went in)
    p.trace.push({ node: 'you', decision: 'changed your preferences' });
    Object.assign(p, { question: null, failed: null, word: planView.stepWords('rebuild_weeks') });
    if (store.editing === e) stopEditing({ keepEdits: false });
    store.unsavedEdit = null;
    store.go('build');
    return stream(r);
  }
  if (store.editing !== e) return;
  if (o.kind === 'queued') {
    p.trace.push({ node: 'you', decision: 'changed your preferences (they apply when your weeks are ready)' });
    const back = planStep();
    stopEditing({ keepEdits: false });
    store.notice = { step: back, text: o.note };
    return store.go(back);
  }
  if (o.kind === 'invalid') {
    store.flash = { step: model.stepForError(o.details[0]), lines: o.details.map(d => planView.serverText(model.errorText(d))) };
    return store.go(store.flash.step);
  }
  // a 409: the plan may have moved on (a question, the end, a failed reply) — catch up, then say why: on this step,
  // or on the plan when it has finished (nothing left to rebuild)
  if (o.recheck) await poll();
  if (store.editing !== e) return;
  const next = o.recheck ? planView.editRecheck(o, plan()) : { error: o.error, leave: false };
  if (next.leave) {
    const back = planStep();
    stopEditing({ keepEdits: false });
    store.flash = next.error ? { step: back, lines: [next.error] } : null;
    return store.go(back);
  }
  store.flash = { step: here, lines: [next.error] };
  store.show(here);
}
store.on('save-settings', () => { saveSettings(); });

// ---------- a new plan: it closes and its settings go to Targets, with disliked dishes merged in ----------
// the status is read first, else the plan's own copy; with neither, this tab's settings stay with no banner
async function newPlan() {
  const p = plan();
  const r = p.id ? await api.getPlan(p.id) : null;
  const s = r?.ok ? r.data : null;
  if (s?.profile) return newPlanWith(s.profile, s.dislikes);
  newPlanWith(p.profile, p.dislikes);
}

function newPlanWith(profile, dislikes) {
  stopEditing({ keepEdits: false });
  if (plan().id) store.closedPlanId = plan().id;
  store.plan = emptyPlan();
  Object.assign(store, { unsavedEdit: null, oldPlan: null, flash: null, notice: null, fromLast: !!profile });
  if (profile) store.settings = model.fromProfile(profile, dislikes);
  store.save();
  history.replaceState(null, '', `${location.pathname}#targets`);
  store.go('targets');
}

// the banner's "Start from scratch": everything back to the defaults
function startFromScratch() {
  store.fromLast = false;
  store.reset();
  store.go('targets');
}

Object.assign(store, { onEvent, stream, startPlan, retry, dislike, resume, poll, lostPlan, oldPlan: null, editPreferences, backToPlan, saveSettings, newPlan, newPlanWith, startFromScratch });
