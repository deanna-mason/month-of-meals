// What GET /api/plans/:id answers for a plan the app no longer holds (after a restart only data/plans/<id>.json is
// left): the runs.status() keys plus saved: true. It can't continue, so it has no question, swaps or changes.
function savedStatus(threadId, saved) {
  const { plan, targets } = saved;
  // null-safe: a destructuring default doesn't cover null
  const profile = saved.profile ?? {};
  const approved = saved.approved ?? [];
  const prep = saved.prep ?? {};
  return {
    threadId, running: false, phase: 'review', week: 0, approved, targets, weeks: plan.weeks,
    waitingFor: null, failed: false,
    done: plan.weeks.length > 0 && approved.length === plan.weeks.length,
    prep: Object.fromEntries(Object.keys(prep).filter(w => prep[w]).map(w => [w, 'ready'])),
    swaps: {}, changes: {},
    swapFoods: (profile.myFoods || []).filter(f => f.use?.as === 'swap')
      .map(f => ({ id: f.id, name: f.name, serving: f.serving, kcal: f.kcal, protein: f.protein, kinds: f.use.kinds })),
    dislikes: { recipes: profile.dislikedRecipes || [], foods: profile.dislikedFoods || [] },
    profile, pendingProfile: false, saved: true
  };
}

module.exports = { savedStatus };
