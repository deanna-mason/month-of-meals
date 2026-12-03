// A planner like makeRuns(graph) with no LLM, Atlas or model server: replays a saved plan fixture as the real events, with swaps,
// dislikes and edits in the real stores. fake.set({ slow, sodium, conflict (one-shot 409), fail (true | 'setup'), prepWaitMs,
// prepMs, prepFail, askChange, fixRound }); fake.seed(id, { stage, week }). Ignores profile meals/repeat/weeks and reply wording.

const { createHash } = require('crypto');
const { BusyError } = require('../../lib/graph/runs');
const { friendlyError } = require('../../lib/errors');
const { makeSwaps, swapFill, weekOf } = require('../../lib/plan/swaps');
const { makeDislikes, makeChanges, withDislikes, dislikedKeys, dishKey, dishName, dislikeOf } = require('../../lib/plan/dislikes');
const { makePendingProfiles } = require('../../lib/plan/profile');
const { makeTargets } = require('../../lib/plan/targets');
const { findSlot } = require('../../lib/plan/month');
const { allSlots, slotLabel } = require('../../lib/plan/days');
const { STALE_NOTE } = require('../../lib/plan/finished');
const { EARLIER } = require('../../lib/graph/nodes/rebuild-weeks');

const clone = x => JSON.parse(JSON.stringify(x));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const WEEK_STEPS = [
  ['draft_week', 'themes picked for the week'],
  ['fill_block', null],
  ['retrieve', 'recipes found'],
  ['pick_recipes', null],
  ['build_plate', 'plates built'],
  ['close_gaps', 'snacks sized to the day'],
  ['check_week', 'the week fits']
];

// the same week as setup_month makes it before it is built: no themes or anchors, slots with no theme or fill
// (a fixed meal is filled from the start)
const blankWeek = week => ({
  ...clone(week), themes: [], anchors: [], warnings: [],
  slots: week.slots.map(s => ({ ...clone(s), theme: null, fill: s.fixed ? clone(s.fill) : null }))
});

function makeFakePlanner({ saved, script } = {}) {
  const flags = { fail: false, slow: 0, sodium: false, prepWaitMs: 0, prepMs: 0, prepFail: false, askChange: false, fixRound: false };
  let conflictArmed = false;
  let prepEpoch = 0;
  const takeConflict = () => { const was = conflictArmed; conflictArmed = false; return was; };
  const threads = new Map();
  const running = new Set();
  const lastErrors = new Map();
  const errorOf = threadId => (lastErrors.has(threadId) ? { error: lastErrors.get(threadId) } : {});
  const swaps = makeSwaps();
  const dislikes = makeDislikes();
  const changes = makeChanges();
  const pendingProfiles = makePendingProfiles();
  let questions = 0;
  const newId = threadId => createHash('md5').update(`${threadId}:${++questions}`).digest('hex');

  function newThread(threadId, profile) {
    const t = {
      threadId, profile: clone(profile), targets: clone(saved.targets), full: clone(saved.plan.weeks), built: 0, approved: [], prepFrom: {}, restarted: {},
      phase: 'build', week: 0, waiting: null, failed: false, done: false, firstStep: true, sodiumAsked: false, last: null, askedKind: null
    };
    t.full = t.full.slice(0, Math.min(profile.weeks || t.full.length, t.full.length));
    threads.set(threadId, t);
    return t;
  }

  const weeksOf = t => t.full.map((w, i) => (i < t.built ? w : blankWeek(w)));
  const settled = t => (t.done ? t.full.map((_, i) => i) : t.approved);

  // a week's prep job: waiting, then running, then ready (or failed)
  function prepState(t, w) {
    const elapsed = Date.now() - Math.max(t.prepFrom[w] ?? 0, prepEpoch);
    if (elapsed < flags.prepWaitMs) return 'waiting';
    if (elapsed < flags.prepWaitMs + flags.prepMs) return 'running';
    return flags.prepFail ? 'failed' : 'ready';
  }
  const prepStatus = t => Object.fromEntries(settled(t).map(w => [w, prepState(t, w)]));

  // ---- reading ----

  async function status(threadId) {
    const t = threads.get(threadId);
    if (!t) return null;
    const isRunning = running.has(threadId);
    if (t.firstStep) {
      const early = { threadId, running: true, phase: 'build', week: 0, approved: [], targets: null, weeks: [], waitingFor: null, failed: false, done: false, prep: {} };
      return t.failed && !isRunning ? { ...early, running: false, failed: true, ...errorOf(threadId) } : early;
    }
    const waitingFor = t.waiting && !isRunning ? { id: t.waiting.id, ...t.waiting.value } : null;
    const profile = pendingProfiles.peek(threadId) ?? t.profile;
    const all = withDislikes(profile, dislikes.all(threadId));
    return {
      threadId, running: isRunning, phase: t.phase, week: t.week, approved: [...t.approved], targets: t.targets, weeks: weeksOf(t), waitingFor,
      failed: t.failed && !isRunning, done: t.done,
      prep: prepStatus(t),
      swaps: Object.fromEntries(Object.entries(swaps.all(threadId)).filter(([id]) => !t.approved.includes(weekOf(id)))),
      swapFoods: (t.profile.myFoods || []).filter(f => f.use?.as === 'swap').map(f => ({ id: f.id, name: f.name, serving: f.serving, kcal: f.kcal, protein: f.protein, kinds: f.use.kinds })),
      changes: Object.fromEntries(Object.entries(changes.all(threadId)).filter(([id]) => !t.approved.includes(weekOf(id)))),
      dislikes: { recipes: all.dislikedRecipes || [], foods: all.dislikedFoods || [] },
      profile, pendingProfile: pendingProfiles.has(threadId),
      ...(t.failed && !isRunning ? errorOf(threadId) : {})
    };
  }

  async function prepSheet(threadId, week, loadSaved) {
    const t = threads.get(threadId);
    const sheet = (t ? saved : loadSaved(threadId))?.prep?.[week];
    if (!t) return sheet ? { status: 'ready', sheet: clone(sheet) } : null;
    if (!settled(t).includes(week)) return null;
    const state = prepState(t, week);
    if (t.restarted[week] && sheet && state !== 'ready' && state !== 'failed') return { status: 'ready', sheet: { ...clone(sheet), stale: true, note: STALE_NOTE } };
    if (state === 'failed') return { status: 'failed', error: 'the prep planner stopped (made-up failure)' };
    if (state !== 'ready') return { status: state };
    return sheet ? { status: 'ready', sheet: clone(sheet) } : null;
  }

  async function shoppingList(threadId, loadSaved) {
    const t = threads.get(threadId);
    if (t) return t.done ? clone(saved.shoppingList) : null;
    return loadSaved(threadId)?.shoppingList ?? null;
  }

  async function planView(threadId, loadSaved) {
    const t = threads.get(threadId);
    if (!t) return loadSaved(threadId);
    // as the real planner: an approved week's sheet once its prep job is done (a failed job is an error sheet)
    const sheetOf = w => {
      const state = prepState(t, w);
      if (state === 'failed') return { week: w, sessions: [], cookFresh: [], error: 'the prep planner stopped (made-up failure)' };
      if (state !== 'ready') return t.restarted[w] && saved.prep?.[w] ? { ...clone(saved.prep[w]), stale: true, note: STALE_NOTE } : null;
      return saved.prep?.[w];
    };
    const prep = Object.fromEntries(settled(t).map(w => [w, sheetOf(w)]).filter(([, s]) => s));
    return { profile: t.profile, targets: t.targets, plan: { weeks: weeksOf(t) }, approved: [...t.approved], prep, shoppingList: t.done ? clone(saved.shoppingList) : null };
  }

  // ---- swaps and "didn't like it" (the real stores) ----

  async function checkSwap(threadId, slotId, pick) {
    const t = threads.get(threadId);
    const week = weekOf(String(slotId));
    const slot = t && week >= 0 && week < t.full.length ? findSlot({ weeks: weeksOf(t) }, slotId)?.slot : null;
    if (slot?.fixed) return { error: 'That meal is fixed: you set it in your preferences.' };
    if (!slot?.fill) return { error: 'No meal in that slot yet.' };
    if (t.approved.includes(week)) return { error: `Week ${week + 1} is approved, so its meals are set.` };
    const fill = swapFill(slot, pick, t.profile);
    if (!fill) return { error: pick?.foodId != null ? 'That food isn\'t one of your swap foods for this meal.' : 'That recipe isn\'t one of this meal\'s "Also good" picks.' };
    if (dislikedKeys(withDislikes(t.profile, dislikes.all(threadId))).has(dishKey(fill))) return { error: 'You marked that one as didn\'t like.' };
    const used = fill.type === 'recipe' && allSlots({ weeks: t.full }).some(({ slot: s }) => s.id !== slotId && s.fill?.recipeId === fill.recipeId);
    if (used) return { error: 'That recipe is already in your plan.' };
    return { week, fill };
  }
  const keepSwap = (threadId, slotId, pick, fill) => swaps.add(threadId, slotId, pick, fill);
  const removeSwap = (threadId, slotId) => swaps.remove(threadId, slotId);
  const keepProfile = (threadId, profile) => pendingProfiles.set(threadId, profile);
  function keepDislike(threadId, entry) {
    dislikes.add(threadId, entry);
    if (entry && pendingProfiles.has(threadId)) pendingProfiles.set(threadId, withDislikes(pendingProfiles.take(threadId), [entry]));
  }
  const keepChange = (threadId, slotId, change) => changes.add(threadId, slotId, change);

  // a week's slot as it is in the plan (the full week, never the blank one)
  const slotOf = (t, slotId) => t.full[weekOf(slotId)]?.slots.find(s => s.id === slotId);

  // a meal the person didn't like: its first "Also good" pick that isn't disliked or already in the plan, else it
  // stays
  function repick(t, slot) {
    const disliked = dislikedKeys(withDislikes(t.profile, dislikes.all(t.threadId)));
    for (const a of slot.fill?.alsoGood || []) {
      const fill = swapFill(slot, { recipeId: a.recipeId }, t.profile);
      if (!fill || disliked.has(dishKey(fill))) continue;
      if (allSlots({ weeks: t.full }).some(({ slot: s }) => s.id !== slot.id && s.fill?.recipeId === fill.recipeId)) continue;
      return fill;
    }
    return null;
  }

  // on a finished plan: changed at once -> { week, fill, message } or { error }
  async function changeFinished(threadId, slotId, pick = null) {
    if (running.has(threadId) || takeConflict()) throw new BusyError('This plan is still working.');
    const t = threads.get(threadId);
    if (!t?.done) return { error: 'This plan isn\'t finished.' };
    const slot = slotOf(t, slotId);
    if (!slot?.fill) return { error: 'No meal in that slot yet.' };
    if (slot.fixed) return { error: 'That meal is fixed: you set it in your preferences.' };
    let fill;
    let message;
    if (pick) {
      fill = swapFill(slot, pick, t.profile);
      if (!fill) return { error: pick.foodId != null ? 'That food isn\'t one of your swap foods for this meal.' : 'That recipe isn\'t one of this meal\'s "Also good" picks.' };
      if (dislikedKeys(withDislikes(t.profile, dislikes.all(threadId))).has(dishKey(fill))) return { error: 'You marked that one as didn\'t like.' };
      if (fill.type === 'recipe' && allSlots({ weeks: t.full }).some(({ slot: s }) => s.id !== slotId && s.fill?.recipeId === fill.recipeId)) return { error: 'That recipe is already in your plan.' };
      message = `Swapped in ${dishName(fill)}.`;
    } else if (slot.kind === 'snack') {
      dislikes.add(threadId, dislikeOf(slot.fill));
      fill = slot.fill;
      message = 'Noted: no other snack fits those days.';
    } else {
      dislikes.add(threadId, dislikeOf(slot.fill));
      fill = repick(t, slot);
      message = fill ? `Swapped in ${dishName(fill)}.` : 'Noted: it won\'t be planned again, but nothing else fits this meal right now, so it stays.';
      fill ??= slot.fill;
    }
    slot.fill = fill;
    // that week's prep is planned again
    t.prepFrom[weekOf(slotId)] = Date.now();
    t.restarted[weekOf(slotId)] = true;
    return { week: weekOf(slotId), fill, message };
  }

  // ---- the run ----

  async function run(threadId, input, send) {
    if (running.has(threadId) || takeConflict()) throw new BusyError('This plan is still working.');
    running.add(threadId);
    lastErrors.delete(threadId);
    const emit = async (event, data) => {
      await send(event, data);
      await sleep(flags.slow || 0);
    };
    try {
      // a retry (null) goes again with whatever the failed run was given
      const action = input ?? threads.get(threadId)?.last ?? null;
      let t = threads.get(threadId);
      const start = !!action?.profile;
      if (start) t = newThread(threadId, action.profile);
      if (!t) throw new Error('No plan with that id.');
      t.failed = false;
      t.last = action;
      const failing = flags.fail === 'setup' && !start ? false : flags.fail;
      if (failing) flags.fail = false;
      if (start) await build(t, emit, failing);
      else await resume(t, action?.resume, emit, failing === true);
    } catch (error) {
      lastErrors.set(threadId, friendlyError(error));
      throw error;
    } finally {
      running.delete(threadId);
    }
  }

  const failure = t => { t.failed = true; t.waiting = null; return new Error('The planner stopped: the language model did not answer (made-up failure).'); };
  const steps = () => script?.steps ?? WEEK_STEPS;

  // weeks `from` to the end are built, one after the other: a week event for each, the way the graph sends them
  async function buildWeeks(t, from, emit, failing) {
    for (let w = from; w < t.full.length; w++) {
      t.week = w;
      for (const [node, decision] of steps()) {
        await emit('step', { node, decision, ...(node === 'draft_week' ? { why: `Week ${w + 1}: a mix of ${(t.full[w].themes || []).join(', ') || 'meals'}` } : {}) });
        if (failing && w === from && node === 'draft_week') throw failure(t);
      }
      t.built = w + 1;
      const last = w === t.full.length - 1;
      if (last) { t.phase = 'review'; t.week = 0; }
      await emit('step', { node: last ? 'start_review' : 'next_week', decision: last ? 'every week is built: review starts' : `week ${w + 2}` });
      await emit('week', { week: w, plan: t.full[w] });
    }
    await emit('step', { node: 'start_prep', decision: `prep started for week ${t.approved.length + 1}` });
  }

  async function build(t, emit, failing) {
    t.firstStep = true;
    t.built = 0;
    // (fail: 'setup') setup_month throws, so its step is never sent
    if (failing === 'setup') throw failure(t);
    await emit('step', { node: 'setup_month', decision: `${t.full.length} weeks planned from your preferences` });
    t.firstStep = false;
    await buildWeeks(t, 0, emit, failing === true);
    await reach(t, 0, emit);
  }

  // the plan is at week w's review: check_week runs, then the sodium question or the review question is asked (what
  // waits from the page for that week goes in first, like runs.js: the question is not asked until it has)
  async function reach(t, w, emit) {
    t.week = w;
    t.phase = 'review';
    await emit('step', { node: 'check_week', decision: 'the week fits' });
    if (flags.sodium && !t.sodiumAsked && w === 1) {
      t.sodiumAsked = true;
      return ask(t, w, { kind: 'sodium', week: w, days: [{ day: 'Tue', message: 'Tue is 340 mg over the sodium limit' }], options: ['ok', 'lower'] }, emit);
    }
    const side = takeSide(t, w);
    if (side) return review(t, side, emit);
    return ask(t, w, { kind: 'review', week: w, warnings: t.full[w].warnings || [] }, emit);
  }

  // what waits for a week, in runs.js's order: edited preferences, swaps, changes, snacks -> the resume value, or
  // null
  function takeSide(t, w) {
    const id = t.threadId;
    if (pendingProfiles.has(id)) return { rebuild: pendingProfiles.take(id) };
    if (swaps.has(id, w)) return { swap: true };
    if (changes.has(id, w, 'change')) return { change: changes.take(id, w, 'change').map(([slot, c]) => ({ slot, ask: c.ask, key: c.key })) };
    if (changes.has(id, w, 'snack')) { changes.take(id, w, 'snack'); return { snack: true }; }
    return null;
  }

  async function ask(t, w, value, emit) {
    const id = newId(t.threadId);
    t.waiting = { id, value };
    await emit('interrupt', { threadId: t.threadId, id, ...value, plan: t.full[w] });
  }

  // an answer to a week's review question: ask_review and read_review finish, then what the answer says. None of it
  // sends a week event: the changed week comes with the next question (interrupt.plan)
  async function review(t, value, emit) {
    const w = t.week;
    await emit('step', { node: 'ask_review', decision: null });
    const typed = value.text !== undefined && flags.askChange && !/^looks good/i.test(value.text);
    // (fixRound) a dinner kept because you picked it, said as read_review and fix_week say it
    const keptDinner = typed && flags.fixRound ? t.full[w].slots.find(s => s.kind === 'dinner' && !s.fixed && s.fill) : null;
    const kept = keptDinner ? `kept ${slotLabel(keptDinner)}: you picked it` : null;
    await emit('step', { node: 'read_review', decision: value.text !== undefined ? (typed ? ['change', kept].filter(Boolean).join(' | ') : 'approve') : Object.keys(value)[0] });
    if (value.text !== undefined && !typed) return approve(t, w, emit);
    if (value.text !== undefined) {
      // (askChange) a typed change: one lunch picked again, and close_gaps sizes the snacks to the day
      for (const [node, decision] of [['retrieve', 'recipes found'], ['pick_recipes', null], ['close_gaps', 'snacks sized to the day']]) await emit('step', { node, decision });
      const lunch = t.full[w].slots.find(s => s.kind === 'lunch' && !s.fixed && s.fill?.type === 'recipe' && repick(t, s));
      if (lunch) lunch.fill = repick(t, lunch);
      const snack = t.full[w].slots.find(s => s.kind === 'snack' && s.fill?.macros);
      if (snack) snack.fill = { ...snack.fill, macros: { ...snack.fill.macros, kcal: Math.round(snack.fill.macros.kcal * 1.1) } };
      // (fixRound) check_week finds the change left a day short; fix_week picks again and keeps your dinner (reach checks again)
      if (flags.fixRound) {
        for (const [node, decision] of [['check_week', 'a day is short on protein'], ['fix_week', `try 1: ${[lunch && `${lunch.id} repick`, kept].filter(Boolean).join(' | ') || 'no changes'}`],
          ['retrieve', 'recipes found'], ['pick_recipes', null]]) await emit('step', { node, decision });
      }
      return reach(t, w, emit);
    }
    if (value.swap) {
      for (const [slotId, s] of swaps.take(t.threadId, w)) { const slot = slotOf(t, slotId); if (slot) slot.fill = s.fill; }
    } else if (value.snack) {
      await emit('step', { node: 'close_gaps', decision: 'snacks made again' });
    } else if (value.change) {
      for (const [node, decision] of [['retrieve', 'recipes found'], ['pick_recipes', null], ['build_plate', 'plates built']]) await emit('step', { node, decision });
      for (const { slot: slotId } of value.change) {
        const slot = slotOf(t, slotId);
        const fill = slot && repick(t, slot);
        if (fill) slot.fill = fill;
      }
    } else if (value.rebuild) {
      return rebuild(t, value.rebuild, emit);
    }
    return reach(t, w, emit);
  }

  async function approve(t, w, emit) {
    t.approved.push(w);
    t.prepFrom[w] = Date.now();
    changes.drop(t.threadId, w);
    await emit('step', { node: 'approve', decision: `week ${w + 1} approved` });
    await emit('approved', { week: w });
    await emit('step', { node: 'start_prep', decision: `prep started for week ${w + 1}` });
    if (t.approved.length >= t.full.length) return finish(t, emit);
    return reach(t, w + 1, emit);
  }

  // edited preferences: weeks not approved are made again; an approved week keeps its note and targets, and the
  // run's side store for old weeks is dropped (as nodes/rebuild-weeks.js)
  async function rebuild(t, profile, emit) {
    const oldTargets = t.targets;
    t.profile = clone(profile);
    t.targets = makeTargets(profile);
    dislikes.take(t.threadId);
    for (let w = 0; w < t.full.length; w++) {
      if (t.approved.includes(w)) continue;
      swaps.take(t.threadId, w);
      changes.drop(t.threadId, w);
    }
    const count = Math.max(Math.min(profile.weeks || saved.plan.weeks.length, saved.plan.weeks.length), t.approved.length);
    const kept = w => ({ ...t.full[w], note: EARLIER, targets: t.full[w].targets ?? oldTargets });
    t.full = Array.from({ length: count }, (_, w) => (t.approved.includes(w) ? kept(w) : clone(saved.plan.weeks[w])));
    t.built = t.approved.length;
    t.phase = 'build';
    await emit('step', { node: 'rebuild_weeks', decision: 'weeks made again with your new preferences' });
    if (t.approved.length >= count) return finish(t, emit);
    await buildWeeks(t, t.approved.length, emit, false);
    return reach(t, t.approved.length, emit);
  }

  async function finish(t, emit) {
    // collect_prep waits for each week's prep job
    while (t.full.some((_, w) => !['ready', 'failed'].includes(prepState(t, w)))) await sleep(100);
    await emit('step', { node: 'collect_prep', decision: `all ${t.full.length} prep sheets ready` });
    await emit('step', { node: 'shopping', decision: `${saved.shoppingList.monthly.length} monthly buys` });
    pendingProfiles.take(t.threadId);
    t.profile = withDislikes(t.profile, dislikes.take(t.threadId));
    t.done = true;
    t.waiting = null;
    await emit('done', { threadId: t.threadId, approved: [...t.approved] });
  }

  async function resume(t, value, emit, failing) {
    const kind = t.waiting?.value.kind ?? t.askedKind;
    t.askedKind = kind;
    t.waiting = null;
    if (kind === 'sodium') {
      await emit('step', { node: 'confirm_sodium', decision: value?.answer ?? null });
      if (failing) throw failure(t);
      if (value?.answer === 'lower') await emit('step', { node: 'fix_week', decision: 'sodium lowered' });
      return reach(t, t.week, emit);
    }
    if (failing) { await emit('step', { node: 'ask_review', decision: null }); throw failure(t); }
    return review(t, value ?? {}, emit);
  }

  // a plan that already exists, for tests and the dev server: asking about week `week` (0-based), or finished
  function seed(threadId, { stage = 'review', week = 0, profile = saved.profile } = {}) {
    const t = newThread(threadId, profile);
    t.firstStep = false;
    t.built = t.full.length;
    t.phase = 'review';
    if (stage === 'done') {
      t.approved = t.full.map((_, i) => i);
      t.week = t.full.length - 1;
      t.done = true;
    } else {
      t.approved = Array.from({ length: week }, (_, i) => i);
      t.week = week;
      t.waiting = { id: newId(threadId), value: { kind: 'review', week, warnings: t.full[week].warnings || [] } };
    }
    return t;
  }

  const set = ({ conflict, ...rest } = {}) => {
    if (conflict !== undefined) conflictArmed = !!conflict;
    if (['prepWaitMs', 'prepMs', 'prepFail'].some(k => k in rest)) prepEpoch = Date.now();
    Object.assign(flags, rest);
  };

  return {
    run, status, isRunning: threadId => running.has(threadId) || takeConflict(), planView, prepSheet, shoppingList,
    checkSwap, keepSwap, removeSwap, keepDislike, keepChange, keepProfile, changeFinished,
    set, seed, flags
  };
}

module.exports = { makeFakePlanner };
