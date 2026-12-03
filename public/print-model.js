// The Print step's decisions, apart from the DOM: which page kinds can be ticked (and why not), counts and drawings
// from GET /api/plans/:id/print-summary, and the printable pages' address. Also required by tests.
(function (root) {
  const SECTIONS = [
    { id: 'fridge', label: 'Fridge pages', about: 'One per week. Short meal names and prep reminders.', on: true },
    { id: 'shopping', label: 'Shopping lists', about: 'A first trip, then a short list each week.', on: true },
    { id: 'recipes', label: 'Recipe cards', about: 'Ingredients and instructions, two cards to a page.', on: true },
    { id: 'prep', label: 'Prep sheets', about: 'Step-by-step order for each prep day.', on: false }
  ];
  const ROW_PICTURES = 3;

  const WHY = {
    shoppingLater: 'Comes once every week is approved.',
    noList: 'This plan has no shopping list.',
    listUnfinished: 'The shopping list wasn\'t finished before the app restarted.',
    noWeeks: 'No weeks are planned yet.',
    noRecipes: 'No recipes in this plan: every meal is a plate.',
    prepLater: 'Prep sheets come as each week\'s prep is planned.',
    noPrep: 'No prep sessions in this plan.'
  };

  const pagesText = n => `${n} page${n === 1 ? '' : 's'}`;

  // more prep sheets are still coming: a week's prep is being planned, or weeks are still to be approved (each
  // approved week gets its sheet). A plan read back after a restart (saved) can't continue: nothing more comes.
  function prepPending(p) {
    if (!p || p.saved) return false;
    const count = p.count || (p.weeks || []).length;
    if (!p.done && (p.approved || []).length < count) return true;
    return Object.values(p.prep || {}).some(s => s === 'waiting' || s === 'running');
  }

  // p: the plan as the screens know it (store.plan); summary: the print summary, or null while it's on its way
  // (or couldn't be had). -> [{ id, label, about, on, count, pages, disabled, reason, pictures }]
  function rows(p, summary) {
    const pending = prepPending(p);
    return SECTIONS.map(s => {
      const count = summary && Number.isFinite(summary[s.id]) ? summary[s.id] : null;
      let reason = null;
      if (s.id === 'shopping' && !p.done && !p.saved) reason = WHY.shoppingLater;
      else if (count === 0) reason = { fridge: WHY.noWeeks, shopping: p.saved && p.done ? WHY.listUnfinished : WHY.noList, recipes: WHY.noRecipes, prep: pending ? WHY.prepLater : WHY.noPrep }[s.id];
      const soFar = s.id === 'prep' && pending && count > 0;
      return {
        // (a row that can't print shows its reason, not "0 pages")
        ...s, count, pages: count === null || reason ? '' : `${pagesText(count)}${soFar ? ' so far' : ''}`,
        disabled: !!reason, reason, pictures: (summary?.pictures?.[s.id] || []).slice(0, ROW_PICTURES)
      };
    });
  }

  // ticks: { sectionId: true|false } the person changed; a row not changed keeps its default. A turned-off row is
  // never printed (the server would print its default pages for a section list it can't use).
  const chosen = (list, ticks) => list.filter(r => !r.disabled && (ticks[r.id] ?? r.on)).map(r => r.id);

  function printHref(planId, sections, { pictures = true, pdf = false } = {}) {
    const q = [`sections=${sections.join(',')}`, `pictures=${pictures ? 1 : 0}`];
    if (pdf) q.push('pdf=1');
    return `/plans/${encodeURIComponent(planId)}/print?${q.join('&')}`;
  }

  // what the counts depend on: they're fetched again when this changes (a prep sheet done, a week approved, the end,
  // a week landing during a build, a meal swapped or picked again)
  const fills = p => (p.weeks || []).map(w => (w?.slots || []).map(s => s.fill?.recipeId || s.fill?.type || '').join(','));
  const summaryKey = p => JSON.stringify([!!p.done, !!p.saved, (p.approved || []).length, p.count || 0, p.prep || {}, (p.weeks || []).length, fills(p)]);

  // while the plan's first week is still being built the server has nothing to count (the summary 404s then): this
  // line shows in place of the counts. A week is built once it's there and none of its meals is still empty.
  const weekBuilt = w => !!w && (w.slots || []).every(s => s.fill);
  // (not p.running: after a reload during week 1 nothing streams, yet the weeks are still empty)
  const countsWait = p => (p && !p.done && !p.saved && !(p.weeks || []).some(weekBuilt) ? 'Counts come once the first week is built.' : null);

  // "ready" only with its list: a restart while finishing saves the plan approved but without one
  const heading = (p, summary) => ((p.done || p.saved) && !(p.saved && summary?.shopping === 0) ? 'Your plan is ready' : 'Your plan so far');

  const api = { heading, SECTIONS, rows, chosen, printHref, pagesText, prepPending, summaryKey, countsWait };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.printModel = api;
})(this);
