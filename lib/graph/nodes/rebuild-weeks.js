// rebuild_weeks (code): the person edited their preferences during the review. The weeks they approved stay as
// they are (that's the point of approving); every other week is made again, empty, with the new profile, and the
// normal build fills them from the first one. The edited profile is the whole truth: anything this plan kept on
// the side for the old weeks (dislikes not in the profile, swaps and changes waiting for a review) is dropped.
const { normalizeProfile } = require('../../plan/profile');
const { makeTargets } = require('../../plan/targets');
const { makeWeek } = require('../../plan/month');
const { getDeps } = require('../deps');
const { traceRow, firstUnapproved } = require('../helpers');
const { matchWholeFoods } = require('./setup-month');

const EARLIER = 'approved with your earlier settings';

async function rebuildWeeksNode(state, config) {
  const approved = state.approved || [];
  // (the API checked the profile before it got here)
  const { profile: matched, note } = await matchWholeFoods(normalizeProfile(state.rebuildWith));
  // never shorter than the weeks approved (the API refuses that; this covers an edit kept while an approval ran)
  const profile = { ...matched, weeks: Math.max(matched.weeks, approved.length ? Math.max(...approved) + 1 : 0) };
  const targets = makeTargets(profile);
  // approved weeks: kept, with a note (not checked again against the new targets); the rest made again; weeks past
  // the new count dropped (only unapproved ones can be)
  // (a kept week keeps the targets it was approved with, for the print and the week view; kept through later rebuilds too)
  const kept = w => ({ ...state.plan.weeks[w], note: EARLIER, targets: state.plan.weeks[w].targets ?? state.targets });
  const weeks = Array.from({ length: profile.weeks }, (_, w) => (approved.includes(w) ? kept(w) : makeWeek(profile, targets, w)));

  const id = config?.configurable?.thread_id;
  if (id) {
    const { dislikes, swaps, changes, prepJobs } = getDeps();
    dislikes?.take(id);
    for (let w = 0; w < state.plan.weeks.length; w++) {
      if (approved.includes(w)) continue;
      swaps?.take(id, w);
      changes?.drop(id, w);
      // its prep was for the old meals (or the week is gone); start_prep starts the rebuilt weeks again
      prepJobs?.drop(id, w);
    }
  }
  // the sodium OKs were for the old meals
  const allowOverSodium = Object.fromEntries(Object.entries(state.allowOverSodium || {}).filter(([w]) => approved.includes(Number(w))));

  const next = { ...state, plan: { ...state.plan, weeks }, approved };
  const week = firstUnapproved(next);
  const rebuilt = weeks.map((_, w) => w).filter(w => !approved.includes(w)).map(w => w + 1);
  const said = rebuilt.length ? `rebuilding week ${rebuilt.join(', ')} with your new preferences` : 'every week is approved; nothing to rebuild';
  return {
    profile, targets, plan: { ...state.plan, weeks },
    // nothing left to build: stay on the week being asked about, or the last week if the cut dropped it
    week: week ?? Math.min(state.week, weeks.length - 1), part: 0, mode: 'build', phase: 'build', tries: 0,
    problems: [], requests: [], plates: [], candidates: {}, notes: [], allowOverSodium, rebuildWith: null,
    trace: [traceRow('rebuild_weeks', `${said}; ${targets.kcal} kcal and ${targets.protein} g protein a day${note}`)]
  };
}

module.exports = { rebuildWeeksNode, EARLIER };
