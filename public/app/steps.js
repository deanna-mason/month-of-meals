// Every step of the app, in order, and the five groups the sidebar shows them under. Step ids: targets, work-1,
// work-2, ready, avoid, have, week, cooking, taste, health, build, review-<n>, print.

// the six optional "More details" steps, with the names the sidebar and the "Next: <name>" buttons use
export const DETAIL_STEPS = [
  { id: 'avoid', name: 'Foods you don\'t eat' },
  { id: 'have', name: 'Foods you have' },
  { id: 'week', name: 'Your week' },
  { id: 'cooking', name: 'Cooking' },
  { id: 'taste', name: 'Taste' },
  { id: 'health', name: 'Health and shopping' }
];

export function groups(weeks) {
  return [
    { id: 'targets', name: 'Targets', steps: [{ id: 'targets' }, { id: 'work-1' }, { id: 'work-2' }, { id: 'ready' }] },
    { id: 'details', name: 'More details', steps: DETAIL_STEPS, sub: true },
    { id: 'build', name: 'Build', steps: [{ id: 'build' }] },
    { id: 'review', name: 'Review', steps: Array.from({ length: weeks }, (_, i) => ({ id: `review-${i + 1}`, name: `Week ${i + 1}` })), sub: true },
    { id: 'print', name: 'Print', steps: [{ id: 'print' }] }
  ];
}

// the group a step is in ("review-3" -> review)
export function groupOf(stepId, weeks = 4) {
  return groups(Math.max(weeks, reviewWeek(stepId) || 0)).find(g => g.steps.some(s => s.id === stepId)) || null;
}

export function reviewWeek(stepId) {
  const m = /^review-([1-9]\d?)$/.exec(stepId);
  return m ? Number(m[1]) : null;
}

export const isStep = stepId => !!groupOf(stepId);

export function nextDetail(stepId) {
  const i = DETAIL_STEPS.findIndex(s => s.id === stepId);
  return i >= 0 ? DETAIL_STEPS[i + 1] || null : null;
}

// Footer of each "More details" step: ‹ Back, Make my plan (outlined), "Next: <step>" (filled; on the last step Make
// my plan is). Edit mode: the filled button saves and rebuilds ('save-settings' in store) and Back leaves unsaved.
export function detailFooter(stepId, store, { editing = !!store.editing } = {}) {
  const i = DETAIL_STEPS.findIndex(s => s.id === stepId);
  const next = nextDetail(stepId);
  const back = i > 0 ? { label: '‹ Back', onClick: () => store.go(DETAIL_STEPS[i - 1].id) }
    : editing ? { label: '‹ Back to your plan', onClick: () => store.backToPlan() }
      : { label: '‹ Back', onClick: () => store.go('ready') };
  const nextButton = next && { label: `Next: ${next.name}`, onClick: () => store.go(next.id) };
  if (editing) {
    return { back, others: nextButton ? [nextButton] : [], primary: { label: 'Save and rebuild the weeks you haven\'t approved', onClick: () => store.emit('save-settings', stepId) } };
  }
  const make = { label: 'Make my plan', onClick: () => store.go('build') };
  return next ? { back, others: [make], primary: nextButton } : { back, others: [], primary: make };
}
