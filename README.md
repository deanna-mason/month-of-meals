# Month of Meals

**An AI agent that plans up to a month of meals around your calories and protein. Code checks every week, you approve it, and you get fridge pages, prep sheets and a shopping list.**

![Month of Meals: the first screen asks for two numbers, daily calories and protein](docs/landing.jpg)

Planning a month of meals that hits your calories and protein, with make-ahead prep and one shopping list, takes hours by hand. Month of Meals hands that job to a LangGraph agent. It builds a plan of one to four weeks and reviews it with you a week at a time. It batches the cooking into your prep days and plans around how long food keeps.

It's a solo project, front end to back end, built during my M.S. in Software Development at Utah Tech University. I direct Claude Code to do most of the coding (see [How I built it](#how-i-built-it-with-ai-agents)).

- **20,504 recipes** searched by vector search, with nutrition from **8,029 USDA foods**
- **A 19-node LangGraph agent** with 6 tools, 7 routing decisions and 2 points where it stops and waits for you, plus a smaller agent that plans the prep
- **995 automated tests** (up from 561 during the redesign) that run in about 16 seconds

▶ [Watch the 3-minute walkthrough](https://youtu.be/urLNayrxRNw). There is no hosted demo yet, but you can run the whole interface locally with a fake planner in one command (see [Running it](#running-it)).

## Why I built it

Three things went into this project. One was a month of meals I once planned by hand in a spreadsheet. Another was what I learned years ago when a dietitian planned my meals. The last was a month of meals I asked Claude Code to plan for me in October 2026. That plan hit the numbers on paper, but much of it was awkward to live with: clumsy prep, messy shopping lists and odd portion sizes. To reach one day's numbers, it even added extra milk to an overnight oats recipe, and the oats came out thin and gross. Claude Code was careful and looked things up as it went, but I was surprised that it still couldn't give me a plan I'd actually use. It had no rules for what makes a plan easy to live with, so I built an agent that does.

That's why Month of Meals reaches your targets by changing portions and pairings, never by changing what's in a recipe. It's also why each prep sheet groups the cooking by station (grill, oven, stovetop, counter), starting with the oven because it takes longest, so the stovetop work happens while things roast. And it's why the shopping list decides whether a food is bought once or fresh each week, so what keeps goes on the first trip and later trips are shorter.

## What it does

1. **Targets.** You type your daily calories and protein, or let it work them out from your age, height, weight, activity and goal.
2. **More details (optional).** Tell it about foods to avoid (allergies and dislikes) and foods you already eat or have at home, including packaged foods with their label numbers. Set how the weeks run: how many weeks, how often a meal repeats, meals you don't plan (like a dinner out), how much cooking each meal can take, and your prep days and kitchen tools. You can also pick cuisines, set a doctor's sodium limit, or ask for a short shopping list.
3. **Build.** A few minutes. Each finished week shows up as it's done, and **How it decided** shows every step the agent took.
4. **Review.** One week at a time, as a grid of days and meals. Open a meal to see the recipe and **Also good** alternatives, swap it, mark it **Didn't like it** (it never plans that dish again), or ask for a change in your own words ("something lighter for Wed lunch").
5. **Print.** A fridge page per week, recipe cards with amounts for the whole batch, prep sheets, and the shopping list. Everything goes through an on-screen preview first.

![Reviewing a week: every day is on target, one dinner is open, and hovering over its dish drawing spreads out the ingredients](docs/screenshots/review-hover.jpg)

More screens: [Targets](docs/screenshots/targets.png) · [a detail step](docs/screenshots/details.png) · [Build](docs/screenshots/build.png) · [Review](docs/screenshots/review.png) · [Print](docs/screenshots/print.png) · [a fridge page](docs/screenshots/fridge.png)

## How it works

The planner is a LangGraph graph in three parts: it builds each week, reviews it with you, then makes the prep sheets and shopping list.

- **One state object** ([`lib/graph/state.js`](lib/graph/state.js)) tracks the plan, the problems the checks found, the fix tries, your reviews, the model's tool calls, and a trace of every step.
- **Building.** For each week the model picks cuisine themes and ingredients to reuse (`draft_week`), then fills the week a few days at a time. Each meal is either a recipe found by vector search (`retrieve`) or a simple plate of whole foods (`build_plate`). Snacks close each day's calorie and protein gap.
- **Checking a week.** `check_week` is plain code. It checks calories, protein, allergies, repeats, portion sizes and sodium. When something fails, the model gets up to three fix rounds with its own tools (`repick`, `build_plate`). If a problem is still there after three rounds, the week goes on and the problem shows as a warning in review.
- **Picking the best recipe.** Vector search returns candidates. TypeSafe AI's typed-decision model, Jev, picks the best one for each meal, and the runners-up become **Also good**. Jev is optional: without a key, or if it fails, the meal gets the search's top result.
- **Human in the loop.** `ask_review` and `confirm_sodium` call LangGraph's `interrupt()`. A checkpointer keeps each plan's state by id, so you can close the tab mid-plan and the review waits for you. Your reply comes back as a `Command` that resumes the graph.
- **Two RAG searches.** One over recipes, and one over USDA foods that turns a food name ("deli ham", "1% milk") into a real food with real numbers.
- **Prep planner.** A second, smaller graph ([`lib/prep/graph.js`](lib/prep/graph.js)) runs in the background while you review. The model batches dishes into sessions on your prep days. Code checks every batch (cooked before it's eaten, keeps until it's eaten, fits the oven, fits your time), and the model fixes what fails.
- **Shopping list.** Storage times from USDA FoodKeeper decide whether a food is bought once or fresh each week. Amounts are in store units ("3 breasts", "1 bunch"), with cooked weights converted to what you buy raw.

**The whole graph:**

![The planner graph in three parts: building the weeks, reviewing them with you, and the outputs](docs/graph.svg)

<details>
<summary>Exact wiring, drawn from the code</summary>

This diagram is generated from the graph itself (`npm run graph:draw`), and a test fails if it drifts. [`docs/graph.md`](docs/graph.md) explains each node and edge.

<!-- graph:start (written by npm run graph:draw) -->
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
<!-- graph:end -->

</details>

## Tech stack

- **Back end:** Node.js 20, Express 5, LangGraph.js, LangChain, Zod
- **AI:** open-weight Qwen models (Qwen3.8-Flash-Next for chat, Qwen3-Embedding-8B for embeddings) behind an OpenAI-compatible API, and TypeSafe AI's Jev for recipe picks
- **Data:** MongoDB Atlas with Atlas Vector Search
- **Front end:** plain JavaScript ES modules, no build step
- **Tests:** Node's built-in test runner, GitHub Actions CI

## Key decisions

- **Code decides what's correct, and the model decides what's good.** The model never grades its own week. Calories, protein, allergies and food-safety rules are checked in plain code, and the model only gets to fix what the code flags.
- **The model is replaceable.** Every model call goes through an OpenAI-compatible API set by `LLM_BASE_URL`. I ran it on a local open-weight model. Moving to a hosted model is a config change, not a rewrite.
- **Smaller vectors.** Search uses the first 1,024 numbers of each 4,096-number Qwen3 embedding, rescaled. In a side-by-side test, it kept 8.8 of the full-size top 10 results on average, at a quarter of the storage.
- **Clicks skip the model.** A swap, a "didn't like it" or edited preferences go straight to the right graph node. Only a request typed in your own words goes through the model.
- **Failures stop cleanly.** If the model server or the database is down, the plan stops at that step with a plain message, and `POST /api/plans/:id/retry` picks up from the last checkpoint.
- **Testable without the outside world.** Pure logic lives in plain modules, so `node --test` covers it without any outside services.

## How I built it with AI agents

Claude Code and I worked on this together through a lot of back and forth. Claude laid out options, I chose or asked for something different, and I pushed back when a result wasn't what I meant. Each piece went through the same steps:

1. **Spec.** Before code, I worked out design docs with Claude: one for the features (repeating meals, fixed meals, "Didn't like it", printables) and one for the interface redesign, with goals, non-goals and anti-goals. These design docs and plans are kept privately.
2. **Plan.** Each spec became a written plan of small tasks. The interface redesign plan had 21 tasks, with global rules every task had to follow (for example: no graph-core changes, one primary button per screen, nothing prints without a preview).
3. **Build.** Each task was one branch and one pull request, built by a Claude Code agent from a written brief.
4. **Review and test.** Before a merge, each pull request got an agent code review, a check against the task's contract, and a browser check, and `npm test` had to pass.

**My part and Claude's.** I decided what to build and why, and Claude Code did most of the coding. Each feature answered a problem from that October plan. For each one, I explained the outcome I wanted and my reasoning, and we went back and forth until the design matched it. Claude laid out the options and I chose between them. For example, I chose to rebuild the plan's data into a simpler shape even though it touched about 25 files. I approved each design before any code was written, and I worked through the agent's core (its state, nodes and routing) one piece at a time while Claude explained each change.

The record: **321 commits and 80 merged pull requests** between October 12 and December 2, 2026. The test suite grew from 561 tests at the start of the redesign to 995 at the end.

## Running it

### See the interface (no setup)

Node 20.6 or newer.

```
npm install
npm run dev:fake
```

Open http://localhost:4100. A fake planner replays a real recorded plan, so you can click through review, swaps and printing with no database, model or keys.

### Run the real agent

The real app needs three things: a MongoDB Atlas cluster with the recipe and food data and its two vector indexes, an OpenAI-compatible model server, and (optionally) a TypeSafe API key.

1. `npm install`
2. Copy `.env.example` to `.env`. Set `MONGODB_URI` and `LLM_API_KEY`, plus `LLM_BASE_URL` if your model server isn't at `localhost:8080`, and `TYPESAFE_API_KEY` if you have one. The server names a missing required variable at startup.
3. `npm start` and open http://localhost:4000.

The full API (server-sent events while a plan builds, replies, swaps, retries, print pages) is in a Postman collection in [`docs/postman/`](docs/postman/).

The recipe and food data are not in this repo. The scripts in [`scripts/`](scripts/) rebuild them (`usda:fetch`, `usda:foods`, `usda:embed`, `names:match`, `recipes:build`, `upload`, then `storage:build` and `storage:add`), and the vector index definitions are in `docs/vector-index-*.json`. The recipe step starts from a cleaned RecipeNLG subset made in an earlier project of mine (`RECIPE_SOURCE_DIR`).

## Tests

```
npm test
```

That runs `NODE_ENV=test node --test`: **995 tests in about 16 seconds**, with no database, model server or API keys. The model, database and Jev are replaced by fakes, and the fake planner replays recorded plans.

In a fresh clone on a Mac, 989 tests pass and 6 are skipped. Those 6 check files that live outside the repo: data rebuilt locally (for example, the full recipe set) and the folder where I reviewed the drawings. With those in place, all 995 pass. CI runs the suite on every push and pull request.

## Data and credits

- **Recipes:** RecipeNLG dataset (Bień et al., "RecipeNLG: A Cooking Recipes Dataset for Semi-Structured Text Generation," INLG 2020). Used for non-commercial research and educational purposes, under its terms. The recipe titles in the test fixtures come from it.
- **Nutrition:** USDA FoodData Central, public domain. U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2019 (SR Legacy) and 2026 (Foundation). [fdc.nal.usda.gov](https://fdc.nal.usda.gov)
- **Storage times:** USDA Food Safety and Inspection Service, FoodKeeper data (CC0). [fsis.usda.gov](https://www.fsis.usda.gov)
- **Prep tips:** each tip shown while a plan builds was checked against a published source. The list is in [`docs/tips-sources.md`](docs/tips-sources.md).
- **Drawings:** the dish and ingredient drawings in `public/art/` were made for this project with an image model (Gemini 3.1 Flash Lite Image, through OpenRouter).

## License

MIT for the code (see [LICENSE](LICENSE)). The data sources above keep their own terms.
