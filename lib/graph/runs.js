// Runs the planner for the API: one LangGraph thread per plan, one run at a time. Events: step, week, approved,
// interrupt { id, kind, week }, done (the route sends start). A reply carries the interrupt's id.

const { Command } = require('@langchain/langgraph');
const { getDeps } = require('./deps');
const { allSlots } = require('../plan/days');
const { settledWeeks } = require('./helpers');
const { findSlot } = require('../plan/month');
const { swapFill, weekOf } = require('../plan/swaps');
const { withDislikes, dislikedKeys, dishKey } = require('../plan/dislikes');
const { changeFinishedSlot, STALE_NOTE, OLD_SHEET_NOTE } = require('../plan/finished');
const { friendlyError } = require('../errors'); // user-safe words for a failure (same as the stream's error event)

class BusyError extends Error {}

// What's waiting from the page for a week's review, in the order it goes in: edited preferences (a rebuild drops the
// rest), swaps, disliked meals, then disliked snacks. -> { take() -> the resume value } or null
const SIDE = [
  { has: (d, id) => d.pendingProfiles?.has(id), take: (d, id) => ({ rebuild: d.pendingProfiles.take(id) }) },
  { has: (d, id, week) => d.swaps?.has(id, week), take: () => ({ swap: true }) },
  { has: (d, id, week) => d.changes?.has(id, week, 'change'), take: (d, id, week) => ({ change: d.changes.take(id, week, 'change').map(([slot, c]) => ({ slot, ask: c.ask, key: c.key })) }) },
  { has: (d, id, week) => d.changes?.has(id, week, 'snack'), take: (d, id, week) => { d.changes.take(id, week, 'snack'); return { snack: true }; } }
];
function sideResume(threadId, week) {
  const deps = getDeps();
  const kind = SIDE.find(k => k.has(deps, threadId, week));
  return kind ? { take: () => kind.take(deps, threadId, week) } : null;
}

function makeRuns(graph) {
  const running = new Set();
  // each plan's last failure as the person reads it (plan id -> words), so a reload can show it; in memory like the
  // plans
  const lastErrors = new Map();
  const configFor = threadId => ({ configurable: { thread_id: threadId } });

  // input: the first state ({ profile }), a Command({ resume }) for a reply, or null to retry a failed step
  async function run(threadId, input, send) {
    if (running.has(threadId)) throw new BusyError('This plan is still working.');
    running.add(threadId);
    lastErrors.delete(threadId); // a new run starts clean (after the busy check: a BusyError keeps the words)
    try {
      let values = null;
      let next = input;
      // a review question for a week with something waiting isn't asked yet: the run goes on with that,
      // then asks about the week again
      const waiting = value => (value?.kind === 'review' ? sideResume(threadId, value.week) : null);
      for (;;) {
        const stream = await graph.stream(next, { ...configFor(threadId), streamMode: ['updates', 'values'] });
        for await (const [mode, chunk] of stream) {
          // the whole state after each step; an update arrives before its step's values
          // (after a pause the last values chunk holds only the interrupt: keep the state from before it)
          if (mode === 'values') { if (!chunk.__interrupt__) values = chunk; continue; }
          if (chunk.__interrupt__) {
            const { id, value } = chunk.__interrupt__[0];
            if (!waiting(value)) send('interrupt', { threadId, id, ...value, plan: values?.plan?.weeks[value.week] ?? null });
            continue;
          }
          for (const [node, update] of Object.entries(chunk)) {
            const row = update?.trace?.at(-1);
            send('step', { node, decision: row?.decision ?? null, ...(row?.why ? { why: row.why } : {}) });
            // a week is built when the graph moves on to the next week or to the review; values is still that week
            if ((node === 'next_week' || node === 'start_review') && values?.plan) send('week', { week: values.week, plan: values.plan.weeks[values.week] });
            if (node === 'approve') send('approved', { week: values?.week ?? null });
          }
        }
        // (checked again here: a swap or a dislike can come in while the run is finishing. No await from this check
        // to the end of the run, so it's either seen here or sees the plan stopped and resumes it itself)
        const state = await graph.getState(configFor(threadId));
        const paused = state.tasks.flatMap(t => t.interrupts || [])[0];
        const side = waiting(paused?.value);
        if (side) { next = new Command({ resume: side.take() }); continue; }
        if (!state.next.length) {
          getDeps().pendingProfiles?.take(threadId);
          send('done', { threadId, approved: state.values.approved || [] });
        }
        break;
      }
    } catch (error) { // any failure of this run (model server, Atlas, a bug) passes through here
      lastErrors.set(threadId, friendlyError(error)); // keep the words for status() (never a stack)
      throw error;
    } finally {
      running.delete(threadId);
    }
  }

  async function status(threadId) {
    const state = await graph.getState(configFor(threadId));
    if (!state.values?.plan) { // no plan yet: first step running, failed, or unknown id
      const early = { threadId, running: true, phase: 'build', week: 0, approved: [], targets: null, weeks: [], waitingFor: null, failed: false, done: false, prep: {} }; // the short status, shared by the cases below
      if (running.has(threadId)) return early;
      // the first step failed: the checkpoint has the profile but no plan and a step still to run.
      // That's a failed plan, so POST /retry runs setup_month again from it
      if (state.values?.profile && state.next.length) return { ...early, running: false, failed: true, ...errorOf(threadId) };
      return null;
    }
    const v = state.values;
    const isRunning = running.has(threadId);
    const pending = state.tasks.flatMap(t => t.interrupts || [])[0];
    const waitingFor = pending && !isRunning ? { id: pending.id, ...pending.value } : null;
    const done = !state.next.length;
    // stopped with work left and no question: a step failed (model server or Atlas down); POST /retry runs it again
    const failed = !done && !waitingFor && !isRunning;
    // each approved week's prep runs in the background: { 0: 'ready', 1: 'running', … } (the page polls this).
    // A week not approved yet may still change, so it isn't listed
    const settled = settledWeeks(v, state.next);
    const prep = Object.fromEntries(Object.entries(getDeps().prepJobs.status(threadId)).filter(([w]) => settled.includes(Number(w))));
    // swaps picked but not in the plan yet: { slotId: { recipeId?, foodId?, fill } } (never for an approved week)
    const swaps = Object.fromEntries(Object.entries(getDeps().swaps.all(threadId)).filter(([id]) => !(v.approved || []).includes(weekOf(id))));
    // the person's typed swap foods, offered under "Also good" on the meals they're for
    const swapFoods = (v.profile?.myFoods || []).filter(f => f.use?.as === 'swap')
      .map(f => ({ id: f.id, name: f.name, serving: f.serving, kcal: f.kcal, protein: f.protein, kinds: f.use.kinds }));
    // changes waiting for their week's review (a meal or snack the person didn't like): { slotId: { ask } | { snack:
    // true } }
    const changes = Object.fromEntries(Object.entries(getDeps().changes?.all(threadId) || {}).filter(([id]) => !(v.approved || []).includes(weekOf(id))));
    // what "Your preferences" opens with: an edit still waiting for the next review question (so a second save
    // builds on it), else the plan's own
    const waitingEdit = getDeps().pendingProfiles?.peek?.(threadId) ?? null;
    const profile = waitingEdit ?? v.profile;
    // every dish the person didn't like so far: that profile's and the ones made while this plan runs
    const all = withDislikes(profile, getDeps().dislikes?.all(threadId) || []);
    const dislikes = { recipes: all.dislikedRecipes || [], foods: all.dislikedFoods || [] };
    return { threadId, running: isRunning, phase: v.phase || 'build', week: v.week, approved: v.approved || [], targets: v.targets, weeks: v.plan.weeks, waitingFor, failed, done, prep, swaps, changes, swapFoods, dislikes, profile, pendingProfile: !!waitingEdit, ...(failed ? errorOf(threadId) : {}) }; // the words, only while failed
  }
  // { error } with the last failure's words, or {} (so the key is left out)
  const errorOf = threadId => (lastErrors.has(threadId) ? { error: lastErrors.get(threadId) } : {});

  // the outputs, from graph state once collected, the job store during review, or the saved plan file (survives a
  // restart). A finished plan's changed week keeps its old sheet, marked stale, until the new one is ready
  async function prepSheet(threadId, week, loadSaved) {
    const state = await graph.getState(configFor(threadId));
    const kept = state.values?.prep?.[week] ?? loadSaved(threadId)?.prep?.[week];
    if (kept?.stale) {
      const job = getDeps().prepJobs.result(threadId, week);
      if (job) return job.ok ? { status: 'ready', sheet: job.sheet } : { status: 'failed', error: job.error };
      // a job still waiting or running is replanning it; with none (a restart lost it) the sheet is just old
      const planning = !!getDeps().prepJobs.status(threadId)[week];
      return { status: 'ready', sheet: { ...kept, note: planning ? STALE_NOTE : OLD_SHEET_NOTE } };
    }
    if (kept) return { status: 'ready', sheet: kept };
    if (!settledWeeks(state.values || {}, state.next).includes(week)) return null;
    const job = getDeps().prepJobs.result(threadId, week);
    if (job) return job.ok ? { status: 'ready', sheet: job.sheet } : { status: 'failed', error: job.error };
    const pending = getDeps().prepJobs.status(threadId)[week];
    return pending ? { status: pending } : null;
  }

  async function shoppingList(threadId, loadSaved) {
    const state = await graph.getState(configFor(threadId));
    return state.values?.shoppingList ?? loadSaved(threadId)?.shoppingList ?? null;
  }

  // everything the printable plan shows: from the graph's state (with any prep sheets already done), or the saved
  // file
  async function planView(threadId, loadSaved) {
    const state = await graph.getState(configFor(threadId));
    const v = state.values;
    if (!v?.plan) {
      // (after a restart: a changed week's old sheet says it's being planned again)
      const saved = loadSaved(threadId);
      if (!saved?.prep) return saved;
      return { ...saved, prep: Object.fromEntries(Object.entries(saved.prep).map(([w, sheet]) => [w, sheet?.stale ? { ...sheet, note: OLD_SHEET_NOTE } : sheet])) };
    }
    const prep = { ...(v.prep || {}) };
    const settled = settledWeeks(v, state.next);
    for (let week = 0; week < v.plan.weeks.length; week++) {
      const job = getDeps().prepJobs.result(threadId, week);
      // an approved week's finished sheet, or its failure (it's retried at the end of the review);
      // a week not approved yet may still change, so its sheet waits
      if ((!prep[week] || prep[week].stale) && job && settled.includes(week)) prep[week] = job.ok ? job.sheet : { week, sessions: [], cookFresh: [], error: job.error };
      else if (prep[week]?.stale) prep[week] = { ...prep[week], note: getDeps().prepJobs.status(threadId)[week] ? STALE_NOTE : OLD_SHEET_NOTE };
    }
    return { profile: v.profile, targets: v.targets, plan: v.plan, approved: v.approved || [], prep, shoppingList: v.shoppingList ?? null };
  }

  // a swap from "Also good", checked against the plan now -> { week, fill } or { error }.
  // pick: { recipeId } or { foodId }. keepSwap keeps it until that week's review.
  async function checkSwap(threadId, slotId, pick) {
    const v = (await graph.getState(configFor(threadId))).values;
    const week = weekOf(String(slotId));
    const slot = v?.plan && week >= 0 && week < v.plan.weeks.length ? findSlot(v.plan, slotId)?.slot : null;
    // a fixed meal ("Sat dinner out") is changed in the preferences, never by a swap
    if (slot?.fixed) return { error: 'That meal is fixed: you set it in your preferences.' };
    if (!slot?.fill) return { error: 'No meal in that slot yet.' };
    if ((v.approved || []).includes(week)) return { error: `Week ${week + 1} is approved, so its meals are set.` };
    const fill = swapFill(slot, pick, v.profile);
    if (!fill) return { error: pick?.foodId != null ? 'That food isn\'t one of your swap foods for this meal.' : 'That recipe isn\'t one of this meal\'s "Also good" picks.' };
    // a dish the person didn't like never goes back in
    if (dislikedKeys(withDislikes(v.profile, getDeps().dislikes?.all(threadId) || [])).has(dishKey(fill))) return { error: 'You marked that one as didn\'t like.' };
    // a recipe already somewhere in the plan would be eaten twice (a typed food may repeat)
    const used = fill.type === 'recipe' && allSlots(v.plan).some(({ slot }) => slot.id !== slotId && slot.fill?.recipeId === fill.recipeId);
    if (used) return { error: 'That recipe is already in your plan.' };
    return { week, fill };
  }
  const keepSwap = (threadId, slotId, pick, fill) => getDeps().swaps.add(threadId, slotId, pick, fill);

  const removeSwap = (threadId, slotId) => getDeps().swaps.remove(threadId, slotId);

  // preferences edited while the plan runs: kept (a newer edit replaces it) until its next review question
  const keepProfile = (threadId, profile) => getDeps().pendingProfiles.set(threadId, profile);

  // "didn't like it" while the plan runs: the dish is remembered at once; a change waits for its week's review.
  // A waiting edit gets it too: the rebuild takes the edited profile as the whole truth
  function keepDislike(threadId, entry) {
    const { dislikes, pendingProfiles } = getDeps();
    dislikes.add(threadId, entry);
    if (entry && pendingProfiles?.has(threadId)) pendingProfiles.set(threadId, withDislikes(pendingProfiles.take(threadId), [entry]));
  }
  const keepChange = (threadId, slotId, change) => getDeps().changes.add(threadId, slotId, change);

  // "didn't like it" or a swap on a finished plan: plain code (finished.js), then the graph state is updated as the
  // shopping node would, so status, prep, print and shopping see the new plan. -> { week, fill, message } or { error }
  async function changeFinished(threadId, slotId, pick = null) {
    if (running.has(threadId)) throw new BusyError('This plan is still working.');
    running.add(threadId);
    try {
      const config = configFor(threadId);
      const state = await graph.getState(config);
      if (state.next.length || !state.values?.plan) return { error: 'This plan isn\'t finished.' };
      const out = await changeFinishedSlot({ state: state.values, slotId, threadId, deps: getDeps(), pick });
      if (out.error) return out;
      const { plan, profile, prep, shoppingList, allowOverSodium } = out;
      await graph.updateState(config, { plan, profile, prep, shoppingList, allowOverSodium }, 'shopping');
      // the week's new prep sheet goes into the plan when it's ready (not awaited: the page polls for it)
      if (out.prepStarted) keepPrepWhenReady(threadId, out.week);
      return { week: out.week, fill: out.fill, message: out.message };
    } finally {
      running.delete(threadId);
    }
  }

  // A finished plan's week whose prep reran: wait for it (a failure is retried once), then put the sheet, or an empty one
  // with the error, into the state and saved plan. A newer change replaces the job; ensure then waits for that one.
  async function keepPrepWhenReady(threadId, week) {
    try {
      const { prepJobs, savePlan } = getDeps();
      const result = await prepJobs.ensure(threadId, week, () => { throw new Error('no prep job for that week'); });
      const sheet = result.ok ? result.sheet : { week, sessions: [], cookFresh: [], error: result.error };
      // nothing in between: the state is read and written with no await between
      while (running.has(threadId)) await new Promise(resolve => setTimeout(resolve, 20));
      running.add(threadId);
      try {
        const config = configFor(threadId);
        const v = (await graph.getState(config)).values;
        // a newer run for this week has started since: that one writes its own sheet
        if (getDeps().prepJobs.result(threadId, week) !== result) return;
        const prep = { ...(v.prep || {}), [week]: sheet };
        await graph.updateState(config, { prep }, 'shopping');
        const { profile, targets, plan, approved, reviews, allowOverSodium, shoppingList } = v;
        savePlan(threadId, { profile, targets, plan, approved, reviews, allowOverSodium, prep, shoppingList });
      } finally {
        running.delete(threadId);
      }
    } catch (error) {
      console.error(error);
    }
  }

  return { run, status, prepSheet, shoppingList, planView, checkSwap, keepSwap, removeSwap, keepProfile, keepDislike, keepChange, changeFinished, isRunning: threadId => running.has(threadId) };
}

module.exports = { makeRuns, BusyError };
