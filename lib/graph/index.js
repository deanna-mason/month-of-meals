// The planner graph: its nodes, the edges between them, compiled once and exported.
const { StateGraph, MemorySaver, START, END } = require('@langchain/langgraph');
const { PlannerState } = require('./state');
const { setupMonthNode } = require('./nodes/setup-month');
const { draftWeekNode } = require('./nodes/draft-week');
const { fillBlockNode } = require('./nodes/fill-block');
const { retrieveNode } = require('./nodes/retrieve');
const { buildPlateNode } = require('./nodes/build-plate');
const { pickRecipesNode } = require('./nodes/pick-recipes');
const { closeGapsNode } = require('./nodes/close-gaps');
const { checkWeekNode } = require('./nodes/check-week');
const { fixWeekNode } = require('./nodes/fix-week');
const { nextWeekNode } = require('./nodes/next-week');
const { startReviewNode } = require('./nodes/start-review');
const { askReviewNode } = require('./nodes/ask-review');
const { readReviewNode } = require('./nodes/read-review');
const { approveNode } = require('./nodes/approve');
const { confirmSodiumNode } = require('./nodes/confirm-sodium');
const { startPrepNode } = require('./nodes/start-prep');
const { collectPrepNode } = require('./nodes/collect-prep');
const { shoppingNode } = require('./nodes/shopping');
const { rebuildWeeksNode } = require('./nodes/rebuild-weeks');
const { routeAfterFill, routeAfterPlate, routeAfterCheck, routeAfterSodium, routeAfterReview, routeAfterRebuild, routeAfterApprove } = require('./routing');

const workflow = new StateGraph(PlannerState);
workflow.addNode("setup_month", setupMonthNode);
workflow.addNode("draft_week", draftWeekNode);
workflow.addNode("fill_block", fillBlockNode);
workflow.addNode("retrieve", retrieveNode);
workflow.addNode("build_plate", buildPlateNode);
workflow.addNode("pick_recipes", pickRecipesNode);
workflow.addNode("close_gaps", closeGapsNode);
workflow.addNode("check_week", checkWeekNode);
workflow.addNode("fix_week", fixWeekNode);
workflow.addNode("next_week", nextWeekNode);
workflow.addNode("start_review", startReviewNode);
workflow.addNode("ask_review", askReviewNode);
workflow.addNode("read_review", readReviewNode);
workflow.addNode("approve", approveNode);
workflow.addNode("confirm_sodium", confirmSodiumNode);
workflow.addNode("start_prep", startPrepNode);
workflow.addNode("collect_prep", collectPrepNode);
workflow.addNode("shopping", shoppingNode);
workflow.addNode("rebuild_weeks", rebuildWeeksNode);

workflow.addEdge(START, "setup_month");
workflow.addEdge("setup_month", "draft_week");
workflow.addEdge("draft_week", "fill_block");
workflow.addConditionalEdges("fill_block", routeAfterFill, ["retrieve", "build_plate"]);
workflow.addEdge("retrieve", "pick_recipes");
workflow.addEdge("pick_recipes", "build_plate");
workflow.addConditionalEdges("build_plate", routeAfterPlate, ["fill_block", "close_gaps"]);
workflow.addEdge("close_gaps", "check_week");
workflow.addConditionalEdges("check_week", routeAfterCheck, ["fix_week", "next_week", "start_review", "confirm_sodium", "ask_review"]);
workflow.addConditionalEdges("fix_week", routeAfterFill, ["retrieve", "build_plate"]);
workflow.addEdge("next_week", "draft_week");

// the review (Part 4)
workflow.addEdge("start_review", "start_prep");
workflow.addEdge("ask_review", "read_review");
workflow.addConditionalEdges("read_review", routeAfterReview, ["approve", "retrieve", "check_week", "close_gaps", "rebuild_weeks", "ask_review"]);
// edited preferences: the weeks not approved are made again, then built like the first time (start_prep if none is left)
workflow.addConditionalEdges("rebuild_weeks", routeAfterRebuild, ["draft_week", "start_prep"]);
workflow.addEdge("approve", "start_prep");
workflow.addConditionalEdges("start_prep", routeAfterApprove, ["check_week", "collect_prep"]);
workflow.addConditionalEdges("confirm_sodium", routeAfterSodium, ["fix_week", "check_week"]);

// the outputs (Part 5): each week's prep runs in the background from the end of the build; the end collects it
workflow.addEdge("collect_prep", "shopping");
workflow.addEdge("shopping", END);

// a whole build can take 155 steps (every fix round used), under 200 but past LangGraph's default limit of 25;
// the checkpointer keeps each plan's state between replies, by thread id
const graph = workflow.compile({ checkpointer: new MemorySaver() }).withConfig({ recursionLimit: 200 });

module.exports = { graph };
