// Small decisions the plan page makes from what the server sent, apart from the DOM so tests can check them. Also
// required by tests.
(function (root) {
  // week-view.js loads first on the page (the Review cells' short names)
  const weekView = typeof module === 'object' && module.exports ? require('./week-view') : root.weekView;
  const titles = typeof module === 'object' && module.exports ? require('./display-title') : { displayTitle: root.displayTitle, themeName: root.themeName };

  // the person's typed swap foods to offer under "Also good" for a meal: ticked for its kind, not the food it is
  // now, and not one they marked as didn't like (dislikes.foods keys are food:<id>)
  function offeredSwapFoods(swapFoods, slot, fill, dislikes) {
    const disliked = new Set((dislikes?.foods || []).map(f => f.key));
    return (swapFoods || []).filter(x => x.kinds.includes(slot.kind) && !(fill?.type === 'food' && fill.foodId === x.id) && !disliked.has(`food:${x.id}`));
  }

  // whether the server's weeks differ from the page's (a rebuild with the same number of weeks still has new
  // meals); a week the page hasn't heard of yet is a difference
  function weeksDiffer(page, server) {
    if (!Array.isArray(server)) return false;
    return JSON.stringify(page || []) !== JSON.stringify(server);
  }

  // server-made text (check warnings, trace decisions, messages, errors) says "kcal"; everything the person reads
  // says "cal" (the same filter as lib/pages/cal-text.js on the server)
  const serverText = s => String(s ?? '').replace(/\bkcal\b/g, 'cal');

  // ---- the Build step and the shared event handling (public/app/store.js) ----

  const NODE_WORDS = {
    setup_month: 'Setting your numbers', draft_week: 'Choosing the week\'s cuisines', fill_block: 'Picking meals', retrieve: 'Searching recipes',
    pick_recipes: 'Choosing the best fit', build_plate: 'Building plates', close_gaps: 'Sizing snacks', check_week: 'Checking the week',
    fix_week: 'Fixing a problem', next_week: 'On to the next week', start_review: 'Ready for you', read_review: 'Reading your reply',
    approve: 'Week approved', rebuild_weeks: 'Rebuilding the weeks you haven\'t approved', start_prep: 'Planning the prep',
    collect_prep: 'Collecting the prep plans', shopping: 'Writing the shopping list'
  };
  const stepWords = node => (NODE_WORDS[node] ? `${NODE_WORDS[node]}…` : null);

  // the review's busy words while a reply runs: once fix_week runs the reply's change left something short, and
  // the words stay until the run ends (its retrieve, check_week, ... follow). Other busy words are left alone.
  const READING = 'Reading your reply…';
  const FIXING = 'Fixing what the change left short…';
  const replyWords = (busy, node) => (busy === READING && node === 'fix_week' ? FIXING : busy);

  // read_review and fix_week note the meals they kept ("kept Mon dinner: you picked it"): one line for the review
  // screen, the meals with the same reason joined ("Kept Mon dinner and Wed lunch: you picked them."). null: none.
  function keptLine(rows) {
    const byWhy = new Map();
    for (const r of rows || []) {
      if (r.node !== 'read_review' && r.node !== 'fix_week') continue;
      for (const m of String(r.decision || '').matchAll(/kept ([^|:]+): you (picked|asked for) it/g)) {
        const meals = byWhy.get(m[2]) || [];
        // "Every day breakfast" reads mid-sentence: "Kept every day breakfast"
        const meal = m[1].trim().replace(/^Every day\b/, 'every day');
        if (!meals.includes(meal)) meals.push(meal);
        byWhy.set(m[2], meals);
      }
    }
    const said = [...byWhy].map(([why, meals]) => {
      const list = meals.length > 1 ? `${meals.slice(0, -1).join(', ')} and ${meals.at(-1)}` : meals[0];
      return `Kept ${list}: you ${why} ${meals.length > 1 ? 'them' : 'it'}.`;
    });
    return said.length ? said.join(' ') : null;
  }

  // a week is built once every slot has a fill: while it builds (or rebuilds) the server sends it with fill null
  const weekBuilt = w => !!(w && Array.isArray(w.slots) && w.slots.length && w.slots.every(s => s.fill));
  const builtCount = weeks => (weeks || []).filter(weekBuilt).length;

  // the step a plan link (?plan=) opens on. A saved plan (the server restarted) never waits for anything and its
  // week is always 0, so it's checked first: finished -> Print, else week 1 read-only.
  function resumeStep(s) {
    if (s.saved) return s.done ? 'print' : 'review-1';
    if (s.done) return 'print';
    if (s.failed) return 'build';
    if (s.waitingFor) return `review-${s.waitingFor.week + 1}`;
    return 'build';
  }

  const FAILED = 'A step didn\'t finish.';
  // the line under a stopped plan's words: a plan whose first step failed (no weeks yet, setup_month never
  // finished) is started again with the same settings; any later step picks up where it stopped
  function retryLine(p) {
    const first = !(p?.weeks || []).length && !(p?.trace || []).some(r => r.node === 'setup_month');
    return first ? 'Try again starts the plan again with the same settings.' : 'Try again picks up from the last step it finished.';
  }
  // what the Build screen says for a stopped plan: the server's words when the status has them (an error string, or
  // failed sent as one), else the plain line; null when it didn't stop. (Today's server sends failed: true.)
  function failedText(s) {
    if (!s || !s.failed) return null;
    const words = typeof s.error === 'string' && s.error ? s.error : typeof s.failed === 'string' ? s.failed : '';
    return words ? serverText(words) : FAILED;
  }
  function fromStatus(s, count) {
    const weeks = s.weeks || [];
    return {
      id: s.threadId, count: weeks.length || count, weeks: weeks.slice(), approved: (s.approved || []).slice(),
      question: s.waitingFor ? { ...s.waitingFor, plan: weeks[s.waitingFor.week] } : null,
      prep: { ...(s.prep || {}) }, swaps: { ...(s.swaps || {}) }, changes: { ...(s.changes || {}) },
      dislikes: s.dislikes || { recipes: [], foods: [] }, swapFoods: s.swapFoods || [], targets: s.targets || null,
      profile: s.profile || null, done: !!s.done, failed: failedText(s), saved: !!s.saved,
      // every week approved and not done: the planner is finishing the prep and the list (a reload during the wait)
      finishing: !s.done && !s.failed && !s.saved && !s.waitingFor && weeks.length > 0 && (s.approved || []).length >= weeks.length
    };
  }

  // after rebuild_weeks (from a fresh GET): the approved weeks stay, the others start over, and the count can
  // change; new settings can bring new day targets (kept as they were when the status has none)
  function rebuiltPlan(s) {
    const approved = (s.approved || []).slice();
    const out = {
      count: (s.weeks || []).length, approved,
      weeks: (s.weeks || []).map((w, i) => (approved.includes(i) ? w : null)),
      swaps: { ...(s.swaps || {}) }, changes: { ...(s.changes || {}) }, notes: {},
      swapFoods: s.swapFoods || [], dislikes: s.dislikes || { recipes: [], foods: [] }, question: null
    };
    if (s.targets) out.targets = s.targets;
    return out;
  }

  // when the plan asks about a week, that week's queued swaps have gone in: drop the ones the week now has
  // (all: every entry of the week, for the didn't-like changes the review takes in)
  const weekOfSlot = id => Number(/^w(\d+)-/.exec(id)?.[1]) - 1;
  function dropApplied(map, week, weekPlan, { all = false } = {}) {
    const out = {};
    for (const [id, q] of Object.entries(map || {})) {
      if (weekOfSlot(id) !== week) { out[id] = q; continue; }
      if (all) continue;
      const fill = (weekPlan?.slots || []).find(s => s.id === id)?.fill;
      const inPlan = fill && ((q.recipeId && fill.recipeId === q.recipeId) || (q.foodId && fill.foodId === q.foodId));
      if (!inPlan) out[id] = q;
    }
    return out;
  }

  const finishing = (node, approvedCount, count) => ['start_prep', 'collect_prep', 'shopping'].includes(node) && count > 0 && approvedCount >= count;

  // what Build says during the finishing wait: the usual time, and how many weeks' prep plans are ready
  // (status().prep); a failed one isn't counted because the planner tries it again
  const FINISH_LINE = 'Finishing the prep plans and writing the shopping list, usually 3 to 5 minutes.';
  function finishingLines(prep, count) {
    const states = Object.values(prep || {});
    const ready = states.filter(x => x === 'ready').length;
    const again = states.filter(x => x === 'failed').length;
    let word;
    if (!states.length) word = 'Planning the prep for each week…';
    else if (count > 0 && ready >= count) word = count === 1 ? 'The prep plan is ready. Writing the shopping list…' : `All ${count} prep plans are ready. Writing the shopping list…`;
    else word = `Prep plans ready: ${ready} of ${count} week${count === 1 ? '' : 's'}${again ? ` (${again} being tried again)` : ''}.`;
    return { line: FINISH_LINE, word };
  }

  // the Build row of the plan's main ingredients: "this month" only when the plan is a month long
  const kitchenTitle = count => (count >= 4 ? 'In your kitchen this month' : 'In your kitchen');

  // a drawing's name as a label: 'bell-pepper' -> 'Bell pepper' (a hand-labeled version's suffix dropped)
  const foodLabel = name => { const t = String(name || '').replace(/-labeled$|-\d+$/, '').replace(/-/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
  const tipKind = (tip, planFoods, labels) => `${labels[tip.kind] || ''}${planFoods && planFoods.has(tip.food) ? ' · it\'s in your plan' : ''}`;
  // the tip card's turns count from 1; every 4th shows a food from the plan instead, once a week has landed
  const planCardTurn = (turn, weeksLanded) => weeksLanded > 0 && turn > 0 && turn % 4 === 0;

  // a trace row: "cal" for "kcal", and pick lines' recipe titles as the screens show them
  function traceText(node, decision) {
    const text = serverText(decision || '');
    if (node !== 'pick_recipes') return text;
    return text.split(' | ').map(part => part.replace(/^(w\d+-\w+-\d+: )(.+?)( \(\w+\))?$/, (m, id, title, tag) => (/^nothing/.test(title) ? m : `${id}${titles.displayTitle(title)}${tag || ''}`))).join(' | ');
  }

  // the meals in a step's trace line, so the shelf can show them as they're picked (before the week lands):
  // "w1-dinner-1: Thai Curry (jev) | w1-lunch-1: 150 g Rice, white + 120 g Chicken, breast (fits) | JEV 160 ms"
  function picksFrom(node, decision) {
    if (node !== 'pick_recipes' && node !== 'build_plate') return [];
    const out = [];
    for (const part of String(decision || '').split(' | ')) {
      const m = /^(w\d+-(\w+)-\d+): (.+)$/.exec(part);
      if (!m || /^nothing/.test(m[3]) || /left out \(you didn't like it\)$/.test(m[3])) continue;
      if (node === 'pick_recipes') out.push({ slotId: m[1], kind: m[2], fill: { type: 'recipe', title: m[3].replace(/ \(\w+\)$/, '') } });
      else {
        const items = m[3].replace(/ \([^()]*\)$/, '').split(' + ').map(x => ({ name: /^\d+ g (.+)$/.exec(x)?.[1] || x }));
        out.push({ slotId: m[1], kind: m[2], fill: { type: 'plate', items } });
      }
    }
    return out;
  }

  // meals picked so far in weeks still being filled, for the Build shelf: the trace's picks, and after a reload the fills
  // the status already has. Built weeks are already on the shelf; fixed meals aren't picks. -> [{ slotId, kind, fill }]
  function earlyPicks(weeks, picks) {
    const built = new Set();
    const out = new Map();
    for (const w of weeks || []) {
      if (!w) continue;
      if (weekBuilt(w)) { for (const s of w.slots) built.add(s.id); continue; }
      for (const s of w.slots || []) if (s.fill && !s.fixed && s.fill.type !== 'out') out.set(s.id, { slotId: s.id, kind: s.kind, fill: s.fill });
    }
    for (const [slotId, { kind, fill }] of Object.entries(picks || {})) if (!built.has(slotId) && !out.has(slotId)) out.set(slotId, { slotId, kind, fill });
    return [...out.values()];
  }

  // ---- Review: the week grid's cells, the dish panel, the reply and the sodium question ----
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const num = n => Math.round(Number(n) || 0).toLocaleString('en-US');
  const cap = t => (t ? t.charAt(0).toUpperCase() + t.slice(1) : '');

  // days in week order -> runs of days in a row (as runsOf in lib/plan/days.js)
  function runsOf(days) {
    const runs = [];
    for (const d of DAYS.filter(x => (days || []).includes(x))) {
      const last = runs.at(-1);
      if (last && DAYS.indexOf(d) === DAYS.indexOf(last.at(-1)) + 1) last.push(d);
      else runs.push([d]);
    }
    return runs;
  }
  // "Mon and Tue", "Mon–Thu" (3+ in a row), "Mon, Wed and Fri": the printed cards' words (lib/pages/cards.js
  // daysText; a copy, since the browser can't load lib/, kept in step by a test)
  function daysText(days) {
    const parts = runsOf(days).flatMap(run => (run.length >= 3 ? [`${run[0]}–${run.at(-1)}`] : run));
    return parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(' and ');
  }
  // the dish panel's first line: "Dinner · Mon and Tue"
  const slotHeading = slot => `${cap(slot.kind)} · ${daysText(slot.days)}`;
  // "Mon+Tue", "Mon–Thu", "Every day": the server's own slot labels (lib/plan/days.js dayLabel), used in the
  // suggested replies so they read like its warnings
  function dayLabel(days) {
    const idx = DAYS.map((d, i) => (days.includes(d) ? i : -1)).filter(i => i >= 0);
    if (idx.length === DAYS.length) return 'Every day';
    if (idx.length >= 3 && idx.every((n, i) => i === 0 || n === idx[i - 1] + 1)) return `${DAYS[idx[0]]}–${DAYS[idx.at(-1)]}`;
    return idx.map(i => DAYS[i]).join('+');
  }
  const slotLabel = s => `${dayLabel(s.days)} ${s.kind}`;

  // the week's cuisines as a small line: "Mediterranean · Mexican · Japanese · Indian" (a part with no theme
  // skipped)
  function themesLine(week) {
    const seen = [];
    for (const t of week?.themes || []) {
      const word = titles.themeName(t);
      if (word && !seen.includes(word)) seen.push(word);
    }
    return seen.join(' · ');
  }

  // the amber lines over the grid: the question's warnings for its week, else the week's own. Not "Red lentils isn't used
  // (check.js anchor-unused)": the planner chose that food, so it shows under "How it decided" instead (anchorNotes).
  const ANCHOR_UNUSED = /^\s*(.+?) isn't used this week\.?\s*$/i;
  function warningsOf(plan, week) {
    if (!week) return [];
    const q = plan?.question;
    return q && q.kind === 'review' && q.week === week.index ? q.warnings || [] : week.warnings || [];
  }
  const weekWarnings = (plan, week) => warningsOf(plan, week).filter(t => !ANCHOR_UNUSED.test(t)).map(t => cap(serverText(t)));
  // Review's amber banner: the week's warnings, the sodium question's days (said only here), then meal-out notes
  function bannerLines(plan, week) {
    const lines = weekWarnings(plan, week);
    const q = plan?.question;
    if (q && q.kind === 'sodium' && week && q.week === week.index) {
      for (const d of q.days || []) { const t = cap(serverText(d.message)); if (t && !lines.includes(t)) lines.push(t); }
    }
    return [...lines, ...outSodiumNotes(plan, week, lines)];
  }
  // the server fills in 1,500 mg for a meal out with none typed, so the note is worded true either way
  const OUT_DEFAULT_MG = 1500;
  const OVER = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) is [\d,]+ mg over the sodium limit/;
  function outSodiumNotes(plan, week, lines) {
    if (plan?.targets?.sodiumMode !== 'doctor' || !week) return [];
    const over = (lines || []).map(t => OVER.exec(t)?.[1]).filter(Boolean);
    const out = [];
    for (const day of DAYS.filter(d => over.includes(d))) {
      for (const slot of week.slots || []) {
        if (slot.fill?.type !== 'out' || !(slot.days || []).includes(day) || slot.fill.macros?.sodium !== OUT_DEFAULT_MG) continue;
        out.push(`${day}'s ${slot.kind} out counts as ${num(OUT_DEFAULT_MG)} mg (the estimate used when none is given); change it on Your week.`);
      }
    }
    return out;
  }
  // those anchor lines as plain sentences: "Planned around red lentils, but no meal this week uses them."
  function anchorNotes(plan, week) {
    return warningsOf(plan, week).map(t => ANCHOR_UNUSED.exec(t)?.[1]).filter(Boolean).map(name => {
      const food = name.trim().toLowerCase();
      return `Planned around ${food}, but no meal this week uses ${/s$/.test(food) ? 'them' : 'it'}.`;
    });
  }

  // what the Review screen of week w offers (0-based w). A saved plan is read-only, so it's checked first.
  function reviewMode(plan, w) {
    if (plan.saved) return 'saved';
    if (plan.done) return 'done';
    const q = plan.question;
    if (q && q.week === w) return q.kind === 'sodium' ? 'sodium' : 'asking';
    if (q) return 'other-week';
    if ((plan.approved || []).includes(w)) return 'approved';
    return 'building';
  }

  // the suggested replies: a lunch lighter, a different protein for the first dinner, the last dinner quicker
  // (each names a real meal of the week)
  function replyIdeas(week) {
    const of = kind => (week?.slots || []).filter(s => s.kind === kind);
    const lunch = of('lunch')[1] || of('lunch')[0];
    const [first, last] = [of('dinner')[0], of('dinner').at(-1)];
    return [
      lunch && `Swap ${slotLabel(lunch)} for something lighter`,
      first && `A different protein for ${slotLabel(first)}`,
      last && last !== first && `Make ${slotLabel(last)} quicker`
    ].filter(Boolean);
  }

  const approveLabel = (w, count) => (w + 1 >= count ? 'Looks good, finish' : 'Looks good, next week');
  const APPROVE_TEXT = 'Looks good, approve this week.';

  function cellText(fill) {
    if (!fill) return { name: 'Picking…', cal: null, tag: null, sub: '' };
    const cal = `${num(fill.macros?.kcal)} cal`;
    const out = (name, tag) => ({ name, cal, tag, sub: [cal, tag].filter(Boolean).join(' · ') });
    if (fill.type === 'out') return out(fill.label || 'Out', 'estimate');
    if (fill.type === 'food') return out(fill.name, 'your food · label numbers');
    return out(weekView.shortName(fill), null);
  }

  // the dish panel's numbers: "466 cal · 37 g protein · 40 min" (minutes from the effort sentence, when it has
  // them), sodium in doctor's-limit mode, and whose numbers they are for an estimate or a typed food
  function mealFacts(fill, { doctor = false } = {}) {
    const minutes = fill?.type === 'recipe' ? weekView.minutesOf(fill) : null;
    const sodium = weekView.sodiumText(fill?.macros?.sodium);
    return [
      `${num(fill?.macros?.kcal)} cal`, `${num(fill?.macros?.protein)} g protein`,
      minutes ? `${minutes} min` : null,
      doctor ? (sodium === 'not given' ? 'sodium not given' : `${sodium} sodium`) : null,
      fill?.type === 'out' ? 'estimate' : fill?.type === 'food' ? 'your numbers' : null
    ].filter(Boolean).join(' · ');
  }

  function foodList(fill) {
    // a plate's foods by their plain names ("hummus", not "Hummus, commercial"), as the diagram labels them
    if (fill?.type === 'plate') return (fill.items || []).map(i => ({ amount: `${num(i.grams)} g`, name: weekView.plainFood(i.name) || i.name }));
    if (fill?.type === 'food') return [{ amount: `${fill.servings ?? 1} × ${fill.serving || '1 serving'}`, name: fill.name }];
    return [];
  }

  function findSlot(weeks, slotId) {
    for (const [i, w] of (weeks || []).entries()) for (const s of w?.slots || []) if (s.id === slotId) return { slot: s, week: w.index ?? i };
    return null;
  }
  const shownFill = (swaps, slot) => swaps?.[slot.id]?.fill || slot.fill;
  const isUndo = (pick, fill) => !!fill && (pick.foodId ? fill.type === 'food' && fill.foodId === pick.foodId : !!pick.recipeId && fill.recipeId === pick.recipeId);

  // POST /swaps answered: events, queued (202), changed at once (200), or an amber line; a 409 or 404 means the plan
  // moved on or restarted, so the screen asks for the current question
  const TRY_AGAIN = 'That didn\'t go through. Try again in a moment.';
  function swapOutcome(r) {
    if (r.stream) return { kind: 'stream' };
    const d = r.data || {};
    if (r.status === 202) return { kind: 'queued', fill: d.fill };
    // (a finished plan's 200; its plan can be null, and then the week on screen stays)
    if (r.status === 200 && Number.isInteger(d.week)) return { kind: 'done', week: d.week, plan: d.plan || null, message: serverText(d.message || 'Swapped.') };
    return { kind: 'error', error: serverText(d.error || TRY_AGAIN), recheck: r.status === 409 || r.status === 404 };
  }

  // the note after the week came back from an update: what went in, and for "Didn't like it" what's remembered
  // (by the dishes' whole names: "Spicy Tomato Sauce with Lentils and Baked Eggs", not the grid's few words)
  function afterNote(kind, before, after) {
    const was = before ? weekView.longName(before) : 'it';
    const changed = after && before && weekView.longName(after) !== was;
    const now = changed ? `Swapped in ${weekView.longName(after)}.` : '';
    if (kind === 'dislike') return [`Noted: ${was} won't be planned again.`, now].filter(Boolean).join(' ');
    return now || 'The week came back without the swap.';
  }
  const queuedLine = w => `Will be swapped in when week ${w + 1} is reviewed`;
  // the "Didn't like it" note, by display titles: before is the fill shown, out the server's answer, w its week
  function dislikeNote(before, out, w, { queued = false } = {}) {
    const was = before ? weekView.longName(before) : null;
    if (out?.fill && queued && Number.isInteger(w)) return `Noted: ${was || 'it'} won't be planned again. ${weekView.longName(out.fill)} goes in when week ${w + 1} is reviewed.`;
    // a finished plan's 200 sends the slot's fill: a different dish only when one was swapped in
    if (out?.fill && !queued && before && dishOf(out.fill) !== dishOf(before)) return `Noted: ${was || 'it'} won't be planned again. Swapped in ${weekView.longName(out.fill)}.`;
    const msg = serverText(out?.message || 'Noted.');
    if (!was) return msg;
    if (/^Noted: it won't be planned again\b/.test(msg)) return msg.replace(/^Noted: it/, `Noted: ${was}`);
    if (/^Noted: /.test(msg)) return `Noted: ${was} won't be planned again. ${cap(msg.slice(7))}`;
    if (/^Swapped in /.test(msg)) return `Noted: ${was} won't be planned again. ${msg}`;
    return msg;
  }
  // after a swap answered with events: the error by the meal when the stream ended in one (the plan stopped),
  // else the note on what went in. p: the plan after the stream -> { error } or { note }
  const afterSwapStream = (p, before, after) => (p?.failed ? { error: p.failed } : { note: afterNote('swap', before, after) });

  // the note after "Ask for a change": meal by meal, a new dish says what it replaced; the same dish resized 5%+
  // says bigger or smaller. null when there's no week to compare.
  const dishOf = f => (!f ? '' : f.type === 'recipe' ? `r:${f.recipeId}` : f.type === 'food' ? `f:${f.foodId}` : f.type === 'plate' ? `p:${(f.items || []).map(i => i.fdcId ?? i.name).join('+')}` : `o:${f.label}`);
  function replyNote(before, after) {
    if (!before || !after) return null;
    const was = new Map((before.slots || []).map(s => [s.id, s.fill]));
    const lines = [];
    for (const slot of after.slots || []) {
      const a = slot.fill;
      const b = was.get(slot.id);
      if (!a || !b) continue;
      if (dishOf(a) !== dishOf(b)) { lines.push(`${slotLabel(slot)}: ${weekView.shortName(b)} → ${weekView.shortName(a)}`); continue; }
      const [k0, k1] = [Math.round(b.macros?.kcal || 0), Math.round(a.macros?.kcal || 0)];
      if (k0 > 0 && Math.abs(k1 - k0) / k0 >= 0.05) lines.push(`${slotLabel(slot)} is ${k1 > k0 ? 'bigger' : 'smaller'} (${num(k0)} → ${num(k1)} cal)`);
    }
    if (!lines.length) return 'Nothing in the week changed.';
    const shown = lines.length > 4 ? [...lines.slice(0, 3), `and ${lines.length - 3} more changes`] : lines;
    return `${shown.join('; ')}.`;
  }

  // after a 409 (or any failed change) the screen GETs the plan: where to go now, and whether to say the question
  // changed. Print only when the plan has just finished: on a plan already finished, the amber line stays on screen.
  function afterRecheck(local, s, w) {
    if (s.done) return { go: local.done ? null : 'print', flash: false };
    if (s.failed) return { go: 'build', flash: false };
    if (!s.waitingFor) return { go: null, flash: false };
    const flash = !!local.question && local.question.id !== s.waitingFor.id;
    return { go: s.waitingFor.week !== w ? `review-${s.waitingFor.week + 1}` : null, flash };
  }

  // DELETE a queued swap: a 404 "No swap waiting" means it's already gone (it went in, or another tab took it off);
  // any other 404 (no such plan) is an error to show
  const undoGone = r => !!r.ok || (r.status === 404 && /no swap waiting/i.test(r.data?.error || ''));

  // a recipe card is sized to its batch: a reply that changes the portion or the days makes a different card
  const cardKey = (planId, slot, fill) => [planId, slot.id, slot.days.join('+'), fill?.recipeId, fill?.portion].join(':');

  // a narrow cell can't fit "Mediterranean" and the browser skips hyphenating capitalized words, so add a soft
  // hyphen near the middle between two consonants (3+ before, 4+ after, not bl/st/ch); none if no good place
  const VOWEL = /[aeiouy]/i;
  const KEEP = /^(?:bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sk|sl|sm|sn|sp|st|sw|tr|tw|wr|ch|sh|th|ph|wh|ck|gh|qu)$/i;
  // A few compound or misspelled words split badly by that rule: a fixed break for each (null = none). Matched
  // case-insensitively; the word keeps its own case. Every other word goes by the rule.
  const BREAKS = {
    horseradish: 5, multigrains: 5, interchangeable: 5, pumpkinseed: 7, misshomemade: 4, cucumbercream: 8,
    skinnytaste: 6, broccoflower: 6, cheeseburgers: 6, macquechoux: 6, ladyfingers: 4, tortaburgers: 5,
    veggiecakes: 6, johnnycakes: 6, rhodeisland: 5
  };
  const softBreaks = text => String(text || '').replace(/[A-Za-z]{11,}/g, word => {
    const key = word.toLowerCase();
    const fixed = Object.hasOwn(BREAKS, key) ? BREAKS[key] : undefined;
    if (fixed !== undefined) return fixed ? `${word.slice(0, fixed)}\u00AD${word.slice(fixed)}` : word;
    const mid = word.length / 2;
    let at = 0;
    let best = Infinity;
    // at least 3 letters before the break and 4 after ("periwinkles" isn't "periwink-les")
    for (let i = 3; i <= word.length - 4; i++) {
      const a = word[i - 1], b = word[i];
      if (VOWEL.test(a) || VOWEL.test(b) || KEEP.test(a + b)) continue;
      // the part after it must start like a syllable (a consonant then a vowel, or bl/st/ch…): not "scrum-ptious",
      // "worthin-gton"; and a double letter isn't left hanging at the end of the first part ("gridd-le")
      if (!VOWEL.test(word[i + 1]) && !KEEP.test(b + word[i + 1])) continue;
      if (word[i - 2].toLowerCase() === a.toLowerCase()) continue;
      const score = Math.abs(i - mid) - (a.toLowerCase() === b.toLowerCase() ? 0.1 : 0);
      if (score < best) { best = score; at = i; }
    }
    return at ? `${word.slice(0, at)}\u00AD${word.slice(at)}` : word;
  });

  // "Your plan so far": dishes -> one shelf per week, newest first and full; older weeks fold to a row with up to 5
  // drawings. Each meal shows once per week (a repeat keeps its first slot, so "Didn't like it" has one to send)
  function shelfWeeks(dishes, { preview = 5 } = {}) {
    const byWeek = new Map();
    for (const d of dishes || []) {
      if (!byWeek.has(d.week)) byWeek.set(d.week, new Map());
      const meals = byWeek.get(d.week);
      // by what the fill is: a recipe or typed food by its id (the same recipe at lunch and dinner can get two
      // drawings: still one meal; two recipes with one short title stay two), else its drawing and title
      const key = d.recipeId ? `recipe:${d.recipeId}` : d.foodId ? `food:${d.foodId}` : `${d.dish}|${d.title}`;
      if (!meals.has(key)) meals.set(key, d);
    }
    return [...byWeek.keys()].sort((a, b) => b - a).map((week, i) => {
      const list = [...byWeek.get(week).values()];
      const n = list.length;
      return { week, dishes: list, folded: i > 0, summary: `Week ${week + 1} · ${n} meal${n === 1 ? '' : 's'}`, preview: [...new Set(list.map(x => x.dish))].slice(0, preview) };
    });
  }

  // ---- editing the settings of a plan being built or reviewed (public/app/store.js) ----

  // a plan whose settings can still change: started, and not finished, finishing (every week approved) or read back
  // after a restart. A failed plan can (the edit waits for Retry).
  function canEdit(p) {
    if (!p || !p.id || p.done || p.saved || p.finishing) return false;
    const count = p.count || (p.weeks || []).length;
    return !(count > 0 && (p.approved || []).length >= count);
  }

  // why Save can't go now (the server says the same with a 409), or null
  const editBlock = p => (p?.question?.kind === 'sodium' ? 'Answer the sodium question first.' : null);

  // the line at the top of each step while editing: what saving does, and the weeks that keep their settings
  function editNote(approvedCount) {
    const n = approvedCount || 0;
    const head = 'You\'re changing this plan\'s settings. Saving rebuilds weeks you haven\'t approved, including changes you asked for there.';
    if (!n) return head;
    const nums = Array.from({ length: n }, (_, i) => i + 1);
    const list = n === 1 ? 'Week 1' : `Weeks ${nums.slice(0, -1).join(', ')} and ${n}`;
    return `${head} ${list} ${n === 1 ? 'stays as it is' : 'stay as they are'}, approved with your earlier settings.`;
  }

  // PUT /api/plans/:id/profile's answer -> what the screen does: stream (rebuild starts now), queued (202, note),
  // invalid (400, back to the first problem's step), error (amber line; recheck on a 409)
  const AGAIN = 'That didn\'t go through. Try again in a moment.';
  function editOutcome(r) {
    if (r?.stream) return { kind: 'stream' };
    const data = r?.data || {};
    if (r?.status === 202) {
      const msg = serverText(data.message || 'Applies when your weeks are ready').replace(/\.$/, '');
      return { kind: 'queued', note: `Your settings are saved. ${msg.replace(/^Applies\b/, 'They apply')}.` };
    }
    if (r?.status === 400 && Array.isArray(data.details) && data.details.length) return { kind: 'invalid', details: data.details };
    // the last week's reply is still running: it may be a change rather than an approval, so the edit waits for it
    if (r?.status === 409 && /finishing/i.test(data.error || '')) return { kind: 'error', error: 'Wait for this reply to finish, then save again.', recheck: true, finishing: true };
    // (a 404: the server may have restarted; the recheck finds the plan read back from its file, or gone)
    return { kind: 'error', error: serverText(data.error || AGAIN), recheck: r?.status === 409 || r?.status === 404 };
  }

  // after a 409 and a fresh status (s): the amber line, and whether to leave edit mode. A "finishing" 409 can mean
  // the last reply failed (Retry first); a plan that can't change any more has nothing to rebuild.
  function editRecheck(o, s) {
    if (o.finishing && s?.failed) return { error: 'The last reply didn\'t finish. Press Try again on the Build step, then save again.', leave: false };
    if (s?.saved) return { error: null, leave: true };
    // finished, or every week approved while the prep is collected (the server says "finished" for both)
    return { error: o.error, leave: !canEdit(s) };
  }

  // edits left without saving (a link to the plan, the browser's Back): they come back when the same plan's settings
  // are opened again, unless those settings changed meanwhile (base: the profile the edit started from, as JSON)
  function restoreEdit(kept, planId, profile) {
    if (!kept || kept.planId !== planId || kept.base !== JSON.stringify(profile)) return null;
    return kept.settings;
  }

  // whether the server's weeks show a rebuild under way: a week not approved that the page had built is blank again
  // (not the week count: the page's array only grows as weeks land)
  function rebuildSeen(page, server, approved) {
    const before = page || [];
    const after = server || [];
    return before.some((w, i) => !(approved || []).includes(i) && weekBuilt(w) && !weekBuilt(after[i]));
  }

  const api = { READING, FIXING, replyWords, keptLine, dislikeNote, traceText, bannerLines, outSodiumNotes, retryLine, afterSwapStream, anchorNotes, finishingLines, kitchenTitle, earlyPicks, replyNote, slotLabel, canEdit, editBlock, editNote, editOutcome, editRecheck, restoreEdit, rebuildSeen, picksFrom, daysText, slotHeading, themesLine, weekWarnings, reviewMode, replyIdeas, approveLabel, APPROVE_TEXT, cellText, mealFacts, foodList, findSlot, shownFill, isUndo, swapOutcome, afterNote, queuedLine, softBreaks, afterRecheck, undoGone, cardKey, offeredSwapFoods, weeksDiffer, serverText, stepWords, weekBuilt, builtCount, resumeStep, fromStatus, rebuiltPlan, dropApplied, finishing, foodLabel, tipKind, planCardTurn, shelfWeeks, failedText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.planView = api;
})(this);
