# Planner graph

Drawn from `lib/graph/index.js` by `npm run graph:draw`. Solid lines always go on; dotted lines are a routing function's choices (`lib/graph/routing.js`).

- `setup_month` (daily targets and an empty plan) → `draft_week` (the week's cuisines and anchor ingredients) → `fill_block`.
- `fill_block` / `fix_week` → `retrieve` when any slot needs a recipe search, else straight to `build_plate`.
- `retrieve` (vector search) → `pick_recipes` (JEV picks) → `build_plate`.
- `build_plate` → `fill_block` for the next part of the week while building (4 parts: Mon+Tue, Wed+Thu, Fri+Sat, Sun), else `close_gaps`.
- `close_gaps` (snacks for each day's calorie and protein gap) → `check_week`.
- `check_week`, building: `fix_week` while there are problems and tries left (3), else `next_week` (the next week not approved), or `start_review` after the last one.
- `next_week` → `draft_week` to build that week.
- `check_week`, reviewing: `confirm_sodium` for days over a doctor's sodium limit; `fix_week` when a review change left problems and tries are left (3); else `ask_review`.
- `ask_review` and `confirm_sodium` pause the graph for the person's reply (`interrupt`).
- `read_review` → `approve`, `retrieve` (change meals: the same pick path as fixes; a meal the person didn't like comes this way too, with no model call), `check_week` (a swap from "Also good", or a "didn't like it" change that couldn't go in: the week says so), `close_gaps` (a snack the person didn't like: the week's snacks are made again), `rebuild_weeks` (the person edited their preferences) or `ask_review` (unclear).
- `rebuild_weeks` keeps the approved weeks (noted "approved with your earlier settings") and makes every other week again, empty, with the new preferences → `draft_week` to build them like the first time; `start_review` then reviews from the first week not approved. With no week left to build (the plan was cut to the weeks already approved) → `start_prep`.
- `approve` → `start_prep`, which starts that week's prep (the prep planner, run in the background; at the end of a build or rebuild it starts every week not approved) → `check_week` for the next week's review, or `collect_prep` once every week is approved → `shopping` → the end.
- `confirm_sodium` → `fix_week` (one lower-salt try) or `check_week`.
- `start_review` → `start_prep` (every week's prep starts) → `check_week` to review the first week not approved.
- A step that fails (model server or Atlas down) stops the run where it is; `POST /api/plans/:id/retry` runs that step again from the last checkpoint, the first step (`setup_month`) included (`lib/graph/runs.js`).

```mermaid
%%{init: {'flowchart': {'curve': 'linear'}}}%%
graph TD;
	__start__([<p>__start__</p>]):::first
	setup_month(setup_month)
	draft_week(draft_week)
	fill_block(fill_block)
	retrieve(retrieve)
	build_plate(build_plate)
	pick_recipes(pick_recipes)
	close_gaps(close_gaps)
	check_week(check_week)
	fix_week(fix_week)
	next_week(next_week)
	start_review(start_review)
	ask_review(ask_review)
	read_review(read_review)
	approve(approve)
	confirm_sodium(confirm_sodium)
	start_prep(start_prep)
	collect_prep(collect_prep)
	shopping(shopping)
	rebuild_weeks(rebuild_weeks)
	__end__([<p>__end__</p>]):::last
	__start__ --> setup_month;
	approve --> start_prep;
	ask_review --> read_review;
	close_gaps --> check_week;
	collect_prep --> shopping;
	draft_week --> fill_block;
	next_week --> draft_week;
	pick_recipes --> build_plate;
	retrieve --> pick_recipes;
	setup_month --> draft_week;
	shopping --> __end__;
	start_review --> start_prep;
	fill_block -.-> retrieve;
	fill_block -.-> build_plate;
	build_plate -.-> fill_block;
	build_plate -.-> close_gaps;
	check_week -.-> fix_week;
	check_week -.-> next_week;
	check_week -.-> start_review;
	check_week -.-> confirm_sodium;
	check_week -.-> ask_review;
	fix_week -.-> retrieve;
	fix_week -.-> build_plate;
	read_review -.-> approve;
	read_review -.-> retrieve;
	read_review -.-> check_week;
	read_review -.-> close_gaps;
	read_review -.-> rebuild_weeks;
	read_review -.-> ask_review;
	rebuild_weeks -.-> draft_week;
	rebuild_weeks -.-> start_prep;
	start_prep -.-> check_week;
	start_prep -.-> collect_prep;
	confirm_sodium -.-> fix_week;
	confirm_sodium -.-> check_week;
	classDef default fill:#f2f0ff,line-height:1.2;
	classDef first fill-opacity:0;
	classDef last fill:#bfb6fc;
```
