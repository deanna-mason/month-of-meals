const express = require('express');
const path = require('path');
const { randomUUID } = require('crypto');
const { Command } = require('@langchain/langgraph');
const { ZodError } = require('zod');
const { friendlyError } = require('./errors');
const { normalizeProfile, profileErrors } = require('./plan/profile');
const { makeTargets } = require('./plan/targets');
const { BusyError } = require('./graph/runs');
const { loadPlanFile: defaultLoadPlanFile, isOldPlan, OLD_PLAN, BadPlanFileError, BAD_PLAN } = require('./plan/saved-plans');
const { savedStatus } = require('./plan/saved-status');
const { renderPrint, printSummary, parseSections, recipeCodes } = require('./pages/print');
const { printPictures } = require('./pages/print-pictures');
const { cardFor } = require('./pages/cards');
const { allSlots } = require('./plan/days');
const { resolveFoods, toFoodsToInclude, nameMatches } = require('./plan/plate');
const { dislikeOf, dishName, dishKey, dislikedKeys, withDislikes } = require('./plan/dislikes');
const { weekOf } = require('./plan/swaps');

const MAX_MATCH_NAMES = 30;
const MAX_MATCH_CHARS = 80;

// planner: makeRuns(graph); plan routes exist only when it's given. getRecipes(ids) and getFoods(ids) feed the
// printable plan; loadPlanFile(id) reads saved plans (tests and the fake server give their own).
function createApp({ searchFoods, planner, getRecipes = async () => ({}), getFoods = async () => ({}), loadPlanFile = defaultLoadPlanFile }) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/foods/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'Say what food to look for (q).' });
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 5));
    try {
      res.json({ results: await searchFoods(q, { limit }) });
    } catch (error) {
      console.error(error);
      res.status(503).json({ error: friendlyError(error) });
    }
  });

  // confirm step for foods to include and the pantry: { names } -> each name's food, or fdcId null when nothing is
  // close (same matcher as the planner)
  app.post('/api/foods/match', async (req, res) => {
    const raw = req.body?.names;
    const names = Array.isArray(raw) && raw.every(n => typeof n === 'string') ? raw.map(n => n.trim()) : null;
    if (!names || !names.length || names.length > MAX_MATCH_NAMES || names.some(n => !n || n.length > MAX_MATCH_CHARS)) {
      return res.status(400).json({ error: `Send names: 1 to ${MAX_MATCH_NAMES} foods, each up to ${MAX_MATCH_CHARS} characters.` });
    }
    try {
      res.json({ matches: await nameMatches(toFoodsToInclude(await resolveFoods(names, searchFoods)), getFoods) });
    } catch (error) {
      console.error(error);
      res.status(503).json({ error: friendlyError(error) });
    }
  });

  // the form -> the full profile and its numbers, before any plan is built
  app.post('/api/intake/preview', (req, res) => {
    try {
      const profile = normalizeProfile(req.body);
      res.json({ profile, targets: makeTargets(profile) });
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ error: 'Some answers need a fix.', details: profileErrors(error) });
      console.error(error);
      res.status(500).json({ error: friendlyError(error) });
    }
  });

  if (planner) addPlanRoutes(app, planner, { getRecipes, getFoods, loadPlanFile });
  app.use(lastErrors);
  return app;
}

// Last stop for any error a route didn't answer: JSON, never Express's HTML page with a stack trace. A 4xx from
// Express itself (a body that isn't JSON) keeps its code.
function lastErrors(error, req, res, next) {
  if (res.headersSent) return next(error);
  const code = Number(error?.status || error?.statusCode);
  if (code >= 400 && code < 500) return res.status(code).json({ error: code === 400 ? 'That request couldn\'t be read. Send JSON.' : 'That request can\'t be done.' });
  console.error(error);
  res.status(500).json({ error: error instanceof BadPlanFileError ? BAD_PLAN : friendlyError(error) });
}

const HEARTBEAT_MS = 15000;
const MAX_REPLY = 2000;
// plan ids are randomUUID()s; anything else is an unknown plan
const PLAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SLOT_ID = /^w\d{1,2}-[a-z]{1,12}-\d{1,3}$/;

// Server-sent events: each event is one "event:/data:" block.
function openEvents(res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  // send headers now: the first step can be slow
  res.flushHeaders();
  const open = () => !res.writableEnded && !res.destroyed;
  // keep-alive comment so a quiet connection (a long draft_week) isn't dropped
  const beat = setInterval(() => { if (open()) res.write(': still working\n\n'); }, HEARTBEAT_MS);
  res.on('close', () => clearInterval(beat));
  // a closed tab doesn't stop the run; its events just go nowhere
  const send = (event, data) => { if (open()) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  send.close = () => { clearInterval(beat); res.end(); };
  return send;
}

// A failure's words come from the planner (status().error). A BusyError isn't a failure: another run has the plan,
// so the page checks where it is.
async function streamRun(res, planner, threadId, input) {
  const send = openEvents(res);
  send('start', { threadId });
  try {
    await planner.run(threadId, input, send);
  } catch (error) {
    if (error instanceof BusyError) {
      send('error', { threadId, error: error.message, busy: true });
    } else {
      console.error(error);
      send('error', { threadId, error: friendlyError(error) });
    }
  }
  send.close();
}

// A reply is { id, text } for a week's review, or { id, answer: 'ok' | 'lower' } for the sodium question.
// The id ties it to one question, so a late or doubled reply can't answer a newer one.
function resumeValue(waitingFor, body) {
  if (waitingFor.kind === 'sodium') {
    const answer = typeof body?.answer === 'string' ? body.answer.toLowerCase() : '';
    return waitingFor.options.includes(answer) ? { answer } : null;
  }
  const text = typeof body?.text === 'string' ? body.text.trim().slice(0, MAX_REPLY) : '';
  return text ? { text } : null;
}

async function findPlan(planner, req, res) {
  const now = PLAN_ID.test(req.params.threadId) ? await planner.status(req.params.threadId) : null;
  if (!now) res.status(404).json({ error: 'No plan with that id.' });
  return now;
}

const STILL_WORKING = 'This plan is still working. Your reply can go in when it asks.';

// A plan saved before slots (its weeks have blocks) can't be shown: 410 with its profile so the page can offer a new
// plan. saved: the plan as found; true when the 410 was sent.
function goneIfOld(saved, res) {
  if (!isOldPlan(saved)) return false;
  res.status(410).json({ error: OLD_PLAN, profile: saved.profile ?? null });
  return true;
}
const listOf = p => ({ recipes: p.dislikedRecipes || [], foods: p.dislikedFoods || [] });

function addPlanRoutes(app, planner, { getRecipes, getFoods, loadPlanFile }) {
  // recipes and foods the fills need: plate foods, plus recipe-line foods (USDA portions give the kitchen measures)
  async function lookUp(allFills, moreFoodIds = []) {
    const fills = allFills.filter(Boolean);
    const recipeIds = [...new Set(fills.filter(f => f.type === 'recipe').map(f => f.recipeId))];
    const foodIds = [...new Set([...fills.filter(f => f.type === 'plate').flatMap(f => f.items.map(i => i.fdcId)),
      ...fills.filter(f => f.type === 'recipe').flatMap(f => (f.lines || []).map(l => l.fdcId)), ...moreFoodIds].filter(id => id != null))];
    const [recipes, foods] = await Promise.all([getRecipes(recipeIds), getFoods(foodIds)]);
    return { recipes, foods };
  }
  const shopIds = list => [...(list?.monthly || []), ...(list?.staples || []), ...(list?.weeks || []).flatMap(w => w.fresh || [])].map(r => r.fdcId);
  const savedFile = threadId => (PLAN_ID.test(threadId) ? loadPlanFile(threadId) : null);
  app.get('/plans/:threadId/print', async (req, res) => {
    const view = PLAN_ID.test(req.params.threadId) ? await planner.planView(req.params.threadId, loadPlanFile) : null;
    if (!view) return res.status(404).type('text').send('No plan with that id.');
    if (goneIfOld(view, res)) return;
    let looked;
    // only lookups are an outage (503); a bug in the page is a plain 500
    try {
      looked = await lookUp(view.plan.weeks.flatMap(w => w.slots.map(s => s.fill)), shopIds(view.shoppingList));
    } catch (error) {
      console.error(error);
      return res.status(503).type('text').send(friendlyError(error));
    }
    const { recipes, foods } = looked;
    // ?sections=fridge,shopping,recipes,prep (unknown names ignored); ?slot=<slotId> prints just that meal's card
    const slot = SLOT_ID.test(String(req.query.slot ?? '')) ? req.query.slot : null;
    const sections = parseSections(req.query.sections ?? (slot ? 'recipes' : undefined));
    res.type('html').send(renderPrint(view, { recipes, foods, sections, slot, pictures: req.query.pictures !== '0', pdf: req.query.pdf === '1' }));
  });

  // pages per printable section, plus the drawings on them: { fridge, shopping, recipes, prep, pictures: { fridge:
  // [file], … } }
  app.get('/api/plans/:threadId/print-summary', async (req, res) => {
    const view = PLAN_ID.test(req.params.threadId) ? await planner.planView(req.params.threadId, loadPlanFile) : null;
    if (!view) return res.status(404).json({ error: 'No plan with that id.' });
    if (goneIfOld(view, res)) return;
    let looked;
    try {
      // aisles decide the shopping list's page breaks, so the count needs them
      looked = await lookUp(view.plan.weeks.flatMap(w => w.slots.map(s => s.fill)), shopIds(view.shoppingList));
    } catch (error) {
      console.error(error);
      return res.status(503).json({ error: friendlyError(error) });
    }
    res.json({ ...printSummary(view, looked), pictures: printPictures(view, looked) });
  });

  // the recipe card for one slot (a queued swap's dish when one waits)
  app.get('/api/plans/:threadId/cards/:slotId', async (req, res) => {
    const { threadId, slotId } = req.params;
    const view = PLAN_ID.test(threadId) && SLOT_ID.test(slotId) ? await planner.planView(threadId, loadPlanFile) : null;
    if (!view) return res.status(404).json({ error: 'No plan or meal with that id.' });
    if (goneIfOld(view, res)) return;
    const found = allSlots(view.plan).find(x => x.slot.id === slotId);
    if (!found) return res.status(404).json({ error: 'No plan or meal with that id.' });
    let fill = found?.slot.fill;
    let looked;
    try {
      const swap = (await Promise.resolve().then(() => planner.status(threadId)).catch(() => null))?.swaps?.[slotId]?.fill;
      fill = swap || fill;
      if (fill?.type !== 'recipe') return res.status(404).json({ error: 'That meal has no recipe card.' });
      looked = await lookUp([fill]);
    } catch (error) {
      console.error(error);
      return res.status(503).json({ error: friendlyError(error) });
    }
    // codes come from the whole plan; a swapped-in dish not in it takes the code of the dish it replaces, else the
    // next free one
    const codes = recipeCodes(view.plan);
    const code = codes.get(fill.recipeId) ?? codes.get(found.slot.fill?.recipeId) ?? `R${codes.size + 1}`;
    res.json(cardFor(found.slot, found.weekIndex, fill, code, looked.recipes, looked.foods));
  });

  app.post('/api/plans', async (req, res) => {
    let profile;
    try {
      profile = normalizeProfile(req.body);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ error: 'Some answers need a fix.', details: profileErrors(error) });
      console.error(error);
      return res.status(500).json({ error: friendlyError(error) });
    }
    await streamRun(res, planner, randomUUID(), { profile });
  });

  // the reply to the pending question; events out until the next question or the end
  app.post('/api/plans/:threadId/reply', async (req, res) => {
    const { threadId } = req.params;
    const now = await findPlan(planner, req, res);
    if (!now) return;
    if (now.running) return res.status(409).json({ error: STILL_WORKING });
    if (!now.waitingFor) {
      const why = now.done ? 'This plan is finished.' : now.failed ? 'A step didn\'t finish. Press Try again on the Build step.' : 'This plan isn\'t waiting for a reply.';
      return res.status(409).json({ error: why });
    }
    if (req.body?.id !== now.waitingFor.id) return res.status(409).json({ error: 'That reply is for a question this plan isn\'t asking now.' });
    const resume = resumeValue(now.waitingFor, req.body);
    if (!resume) return res.status(400).json({ error: now.waitingFor.kind === 'sodium' ? `Answer one of: ${now.waitingFor.options.join(', ')}.` : 'Say what you think of the week (text).' });
    // re-checked with no await before the run claims the thread, so two quick replies can't both resume
    if (planner.isRunning(threadId)) return res.status(409).json({ error: STILL_WORKING });
    await streamRun(res, planner, threadId, new Command({ resume }));
  });

  app.post('/api/plans/:threadId/retry', async (req, res) => {
    const { threadId } = req.params;
    const now = await findPlan(planner, req, res);
    if (!now) return;
    if (!now.failed) return res.status(409).json({ error: now.running ? STILL_WORKING : 'Nothing to retry.' });
    if (planner.isRunning(threadId)) return res.status(409).json({ error: STILL_WORKING });
    await streamRun(res, planner, threadId, null);
  });

  app.get('/api/plans/:threadId/prep/:week', async (req, res) => {
    const week = Number(req.params.week) - 1;
    if (!PLAN_ID.test(req.params.threadId) || !Number.isInteger(week) || week < 0 || week > 3) return res.status(404).json({ error: 'No such plan or week (weeks are 1–4).' });
    if (goneIfOld(savedFile(req.params.threadId), res)) return;
    const now = await planner.status(req.params.threadId);
    const finished = !!now?.done;
    // a plan can be under four weeks (length 0: the first step isn't done)
    const length = now?.weeks.length ?? loadPlanFile(req.params.threadId)?.plan?.weeks?.length;
    if (length && week >= length) return res.status(404).json({ error: `No such week: this plan has ${length} (weeks are 1–${length}).` });
    const out = await planner.prepSheet(req.params.threadId, week, loadPlanFile);
    if (!out) return res.status(404).json({ error: 'That week isn\'t approved yet, so it has no prep sheet.' });
    if (out.status === 'ready') return res.json(out.sheet);
    if (out.status === 'failed') {
      // a finished plan has no end of the review to run it again at
      const then = finished ? 'Try changing the meal again, or cook it fresh.' : 'It runs again at the end of the review.';
      return res.status(503).json({ error: `The prep planner failed for week ${week + 1}: ${out.error}. ${then}` });
    }
    res.status(202).json({ status: out.status });
  });

  app.get('/api/plans/:threadId/shopping', async (req, res) => {
    if (!PLAN_ID.test(req.params.threadId)) return res.status(404).json({ error: 'No plan with that id.' });
    if (goneIfOld(savedFile(req.params.threadId), res)) return;
    const list = await planner.shoppingList(req.params.threadId, loadPlanFile);
    if (!list) {
      const known = (await planner.status(req.params.threadId)) || loadPlanFile(req.params.threadId);
      return known ? res.status(409).json({ error: 'The shopping list comes once every week is approved.' }) : res.status(404).json({ error: 'No plan with that id.' });
    }
    res.json(list);
  });

  // swap a meal for an "Also good" pick: { slotId, recipeId } or { slotId, foodId }, never both. Goes in at the
  // start of that week's review, at once if the plan is asking about that week or is finished (200).
  app.post('/api/plans/:threadId/swaps', async (req, res) => {
    const { threadId } = req.params;
    const now = await findPlan(planner, req, res);
    if (!now) return;
    const { recipeId, foodId } = req.body || {};
    const given = [recipeId, foodId].filter(x => x != null && x !== '');
    if (given.length !== 1) return res.status(400).json({ error: 'Say which recipe (recipeId) or which of your foods (foodId) to swap in, one of them.' });
    const pick = foodId != null && foodId !== '' ? { foodId: String(foodId) } : { recipeId: String(recipeId) };
    // a finished plan: changed at once by plain code, its week's prep and the shopping list redone, nothing marked
    // disliked (200)
    if (now.done) {
      const slotId = String(req.body?.slotId ?? '');
      let out;
      try {
        out = await planner.changeFinished(threadId, slotId, pick);
      } catch (error) {
        if (error instanceof BusyError) return res.status(409).json({ error: error.message });
        console.error(error);
        return res.status(503).json({ error: friendlyError(error) });
      }
      if (out.error) return res.status(400).json({ error: out.error });
      return res.json({ slotId, week: out.week, fill: out.fill, plan: (await planner.status(threadId))?.weeks[out.week] ?? null, message: out.message });
    }
    const out = await planner.checkSwap(threadId, req.body?.slotId, pick);
    if (out.error) return res.status(400).json({ error: out.error });
    const fresh = await planner.status(threadId);
    // no awaits from here on: the plan's state can't change under these checks
    const running = planner.isRunning(threadId);
    // that week is being changed or approved right now: a swap could miss it
    if (running && fresh.phase === 'review' && fresh.week === out.week) return res.status(409).json({ error: 'That week is being updated. Try the swap again when it asks you about it.' });
    planner.keepSwap(threadId, req.body.slotId, pick, out.fill);
    // asking about that week: the swap goes in at once (a sodium question waits for its answer)
    const asking = !running && fresh.waitingFor?.kind === 'review' && fresh.waitingFor.week === out.week;
    if (asking) return streamRun(res, planner, threadId, new Command({ resume: { swap: true } }));
    res.status(202).json({ slotId: req.body.slotId, fill: out.fill });
  });

  // "Didn't like it": { slotId }. The dish is remembered and swapped out. Queued (202) unless asked about now (in at
  // once) or finished (200); an approved week only remembers it.
  app.post('/api/plans/:threadId/dislike', async (req, res) => {
    const { threadId } = req.params;
    const now = await findPlan(planner, req, res);
    if (!now) return;
    const slotId = String(req.body?.slotId ?? '');
    const week = weekOf(slotId);
    const slot = week >= 0 && week < now.weeks.length ? now.weeks[week].slots.find(s => s.id === slotId) : null;
    if (slot?.fixed) return res.status(400).json({ error: 'That meal is fixed: you set it in your preferences.' });
    if (!slot?.fill) return res.status(400).json({ error: 'No meal in that slot yet.' });
    // a queued swap is the meal the page shows, so that's the one they didn't like
    const shown = now.swaps?.[slotId]?.fill || slot.fill;
    const entry = dislikeOf(shown);
    if (!entry) return res.status(400).json({ error: 'That meal can\'t be marked.' });
    const dislikes = () => listOf(withDislikes({ dislikedRecipes: now.dislikes?.recipes, dislikedFoods: now.dislikes?.foods }, [entry]));

    if (now.done) {
      let out;
      try {
        out = await planner.changeFinished(threadId, slotId);
      } catch (error) {
        if (error instanceof BusyError) return res.status(409).json({ error: error.message });
        console.error(error);
        return res.status(503).json({ error: friendlyError(error) });
      }
      if (out.error) return res.status(400).json({ error: out.error });
      return res.json({ slotId, week: out.week, fill: out.fill, plan: (await planner.status(threadId))?.weeks[out.week] ?? null, message: out.message, dislikes: dislikes() });
    }
    let swap = null;
    if (slot.kind !== 'snack' && !now.approved.includes(week)) {
      const disliked = dislikedKeys(withDislikes({ dislikedRecipes: now.dislikes?.recipes, dislikedFoods: now.dislikes?.foods }, [entry]));
      for (const a of (slot.fill.alsoGood || []).filter(x => !disliked.has(`recipe:${x.recipeId}`))) {
        const out = await planner.checkSwap(threadId, slotId, { recipeId: a.recipeId });
        if (!out.error) { swap = { pick: { recipeId: a.recipeId }, fill: out.fill }; break; }
      }
    }
    const fresh = await planner.status(threadId);
    // no awaits from here on: the plan's state can't change under these checks
    if (fresh.done) return res.status(409).json({ error: 'The plan just finished. Try again.' });
    if (fresh.approved.includes(week)) {
      planner.keepDislike(threadId, entry);
      return res.status(202).json({ noted: true, message: `Noted: it won't be planned again. Week ${week + 1} is approved, so this meal stays.` });
    }
    const running = planner.isRunning(threadId);
    // that week is being changed or approved right now: a change could miss it
    if (running && fresh.phase === 'review' && fresh.week === week) return res.status(409).json({ error: 'That week is being updated. Try again when it asks you about it.' });
    const asking = !running && fresh.waitingFor?.kind === 'review' && fresh.waitingFor.week === week;
    const later = `when week ${week + 1} is reviewed`;
    planner.keepDislike(threadId, entry);

    // what goes in: a swap, a repick or the snacks made again
    let resume;
    let queued;
    if (slot.kind === 'snack') {
      if (asking) resume = { snack: true };
      else { planner.keepChange(threadId, slotId, { snack: true }); queued = { message: `Noted: the snack will be made again ${later}.` }; }
    } else {
      if (fresh.swaps?.[slotId]) planner.removeSwap(threadId, slotId);
      if (swap) {
        planner.keepSwap(threadId, slotId, swap.pick, swap.fill);
        if (asking) resume = { swap: true };
        else queued = { fill: swap.fill, message: `${dishName(swap.fill)} will be swapped in ${later}.` };
      } else {
        // key: the meal in the slot now, so a meal that changes before the review isn't picked again
        const change = { ask: `something different from ${dishName(shown)}`, key: dishKey(slot.fill) };
        if (asking) resume = { change: [{ slot: slotId, ...change }] };
        else { planner.keepChange(threadId, slotId, change); queued = { message: `Noted: a different meal will be picked ${later}.` }; }
      }
    }
    if (resume) return streamRun(res, planner, threadId, new Command({ resume }));
    res.status(202).json({ slotId, ...queued, dislikes: dislikes() });
  });

  // "Your preferences" edited mid-plan: { profile }, checked like a new plan's. Approved weeks stay, the rest rebuild.
  // Asking now: rebuild at once. Building: kept for the next review question (202). Sodium question or finished: 409.
  app.put('/api/plans/:threadId/profile', async (req, res) => {
    const { threadId } = req.params;
    const now = await findPlan(planner, req, res);
    if (!now) return;
    const allApproved = now.approved.length > 0 && now.approved.length === now.weeks.length;
    if (now.done || allApproved) return res.status(409).json({ error: 'This plan is finished. Start a new plan with these preferences.' });
    if (!now.running && now.waitingFor?.kind === 'sodium') return res.status(409).json({ error: 'Answer the sodium question first.' });
    // the last week is being reviewed and its reply is running (or failed, waiting for Retry): if it approves, no
    // review question is left for an edit, so don't keep it
    const lastLeft = now.phase === 'review' && now.weeks.length > 0 && now.approved.length === now.weeks.length - 1 && !now.approved.includes(now.week);
    if (lastLeft && (now.running || now.failed)) return res.status(409).json({ error: 'This plan is finishing. Start a new plan with these preferences.' });
    let profile;
    try {
      profile = normalizeProfile(req.body?.profile);
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({ error: 'Some answers need a fix.', details: profileErrors(error) });
      console.error(error);
      return res.status(500).json({ error: friendlyError(error) });
    }
    const n = now.approved.length;
    if (profile.weeks < n) return res.status(400).json({ error: `You've approved ${n} weeks, so the plan can't be shorter than that.` });
    // no awaits from here on: the plan's state can't change under these checks
    const asking = !planner.isRunning(threadId) && now.waitingFor?.kind === 'review';
    if (asking) return streamRun(res, planner, threadId, new Command({ resume: { rebuild: profile } }));
    planner.keepProfile(threadId, profile);
    res.status(202).json({ message: now.failed ? 'Applies when your weeks are ready (press Try again first)' : 'Applies when your weeks are ready' });
  });

  app.delete('/api/plans/:threadId/swaps/:slotId', async (req, res) => {
    const now = await findPlan(planner, req, res);
    if (!now) return;
    if (!planner.removeSwap(req.params.threadId, req.params.slotId)) return res.status(404).json({ error: 'No swap waiting for that meal.' });
    res.json({ removed: req.params.slotId });
  });

  app.get('/api/recipes/:id', async (req, res) => {
    if (!/^[\w-]{1,80}$/.test(req.params.id)) return res.status(404).json({ error: 'No recipe with that id.' });
    let recipes;
    try {
      recipes = await getRecipes([req.params.id]);
    } catch (error) {
      console.error(error);
      return res.status(503).json({ error: friendlyError(error) });
    }
    const recipe = recipes[req.params.id];
    if (!recipe) return res.status(404).json({ error: 'No recipe with that id.' });
    res.json(recipe);
  });

  // where a plan is now: its weeks, what's approved, and what it's waiting for
  app.get('/api/plans/:threadId', async (req, res) => {
    const now = PLAN_ID.test(req.params.threadId) ? await planner.status(req.params.threadId) : null;
    if (now) return res.json(now);
    // not running here: an older saved plan gets its 410; a current one is shown read-only (its review state went
    // with the restart); anything else a 404
    const saved = savedFile(req.params.threadId);
    if (goneIfOld(saved, res)) return;
    if (saved?.plan?.weeks) return res.json(savedStatus(req.params.threadId, saved));
    res.status(404).json({ error: 'No plan with that id.' });
  });
}

module.exports = { createApp };
