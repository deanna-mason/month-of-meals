// The planner's state: what every node reads, and how each node's return value is merged in.
const { Annotation } = require('@langchain/langgraph');

const PlannerState = Annotation.Root({
  messages: Annotation({
    default: () => [],
    reducer: (a, b) => a.concat(b)
  }),
  toolCalls: Annotation({
    default: () => [],
    reducer: (a, b) => a.concat(b)
  }),
  trace: Annotation({
    default: () => [],
    reducer: (a, b) => a.concat(b)
  }),
  profile: Annotation(),
  targets: Annotation(),
  plan: Annotation(),
  week: Annotation(),
  // which part of the week fill_block is on (0-3: Mon+Tue, Wed+Thu, Fri+Sat, Sun)
  part: Annotation(),
  mode: Annotation(),
  requests: Annotation(),
  plates: Annotation(),
  candidates: Annotation(),
  problems: Annotation(),
  tries: Annotation(),

  // the review (Part 4)
  phase: Annotation(),
  reply: Annotation(),
  decision: Annotation(),
  reviews: Annotation({
    default: () => [],
    reducer: (a, b) => a.concat(b)
  }),
  approved: Annotation({
    default: () => [],
    reducer: (a, b) => b
  }),
  allowOverSodium: Annotation({
    default: () => ({}),
    reducer: (a, b) => b
  }),
  // lines for the week's warnings at its next check_week, which shows and clears them
  // (a "didn't like it" change that couldn't go in, a repick that found nothing)
  notes: Annotation({
    default: () => [],
    reducer: (a, b) => b
  }),
  // the person's edited preferences, from ask_review to rebuild_weeks (which clears it)
  rebuildWith: Annotation(),

  // the outputs (Part 5)
  prep: Annotation(),
  shoppingList: Annotation(),
});

module.exports = { PlannerState };
