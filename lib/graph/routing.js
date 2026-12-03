// The routing functions: after a node runs, each one reads the state and names the next node.
const { MAX_TRIES, weekCount, sodiumDays, nextUnapproved, firstUnapproved, reviewChanged } = require('./helpers');

// after fill_block: recipe searches go to retrieve first (build_plate follows the picks);
// a part with only plates goes straight to build_plate
function routeAfterFill(state) {
  if (state.requests.length > 0) {
    return 'retrieve';
  } else {
    return 'build_plate';
  }
}

// after build_plate: while building, the next part (part 3 is last); after the last part or any fix, the snacks and
// checks
function routeAfterPlate(state) {
  if (state.mode === 'build' && state.part < 4) {
    return 'fill_block';
  } else {
    return 'close_gaps';
  }
}

// after check_week. Reviewing: days over a doctor's sodium limit are asked about first; after a change from the
// reply, fix what it broke while tries remain (as the build does); then ask again.
// Building: fix while problems and tries remain; then the next unapproved week, or the review when none is left.
function routeAfterCheck(state) {
  if (state.phase === 'review') {
    if (sodiumDays(state.problems).length > 0) {
      return 'confirm_sodium';
    } else if (reviewChanged(state) && state.problems.length > 0 && state.tries < MAX_TRIES) {
      return 'fix_week';
    } else {
      return 'ask_review';
    }
  }
  if (state.problems.length > 0 && state.tries < MAX_TRIES) {
    return 'fix_week';
  } else if (nextUnapproved(state) !== null) {
    return 'next_week';
  } else {
    return 'start_review';
  }
}

// after confirm_sodium: one lower-salt try through fix_week; an OK goes back through check_week,
// so the week's warnings mark the OK'd days
function routeAfterSodium(state) {
  if (state.decision === 'lower') {
    return 'fix_week';
  } else {
    return 'check_week';
  }
}

// after read_review: approve; change meals; swap, redo snacks or a change that could not go in (all check again);
// rebuild unapproved weeks; or ask again
function routeAfterReview(state) {
  if (state.decision === 'approve') {
    return 'approve';
  } else if (state.decision === 'rebuild') {
    return 'rebuild_weeks';
  } else if (state.decision === 'change') {
    return 'retrieve';
  } else if (state.decision === 'swap' || state.decision === 'recheck') {
    return 'check_week';
  } else if (state.decision === 'snack') {
    return 'close_gaps';
  } else {
    return 'ask_review';
  }
}

// after rebuild_weeks: build the first unapproved week; with none left, on to start_prep (nothing to start) and the
// end
function routeAfterRebuild(state) {
  if (firstUnapproved(state) !== null) {
    return 'draft_week';
  } else {
    return 'start_prep';
  }
}

// after approve (and start_prep): the next week's check and review, or collecting the prep once every week is
// approved
function routeAfterApprove(state) {
  if (state.approved.length === weekCount(state)) {
    return 'collect_prep';
  } else {
    return 'check_week';
  }
}

module.exports = { routeAfterFill, routeAfterPlate, routeAfterCheck, routeAfterSodium, routeAfterReview, routeAfterRebuild, routeAfterApprove };

