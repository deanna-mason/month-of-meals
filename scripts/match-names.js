const fs = require('fs'); const path = require('path'); const readline = require('readline');
const { makeEmbedder } = require('../lib/embeddings');
const { cosineTopK, loadF32 } = require('../lib/vectors');
const { pickFood } = require('../lib/ingredients/match');
const { DIMS } = require('../lib/config');
const PINS = require('../lib/ingredients/pins.json');

const dir = path.join(__dirname, '..', 'data');
// the earlier recipe-search project's data folder (profiled.jsonl, filtered.jsonl); only for rebuilding the data
const recipeSrc = process.env.RECIPE_SOURCE_DIR || path.join(__dirname, '..', '..', 'recipe-search', 'data');
const BATCH = 64;
const REVIEW_TOP = 300;

const isConnError = e => /ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|fetch failed|Connection error|timed out/i
  .test(`${e?.message} ${e?.code} ${e?.cause?.code} ${e?.cause?.message}`);

function fail(msg) { console.error(msg); process.exit(1); }

async function lines(file, fn) {
  for await (const line of readline.createInterface({ input: fs.createReadStream(file) })) if (line.trim()) fn(JSON.parse(line));
}

async function countNames() {
  const keep = new Set();
  await lines(path.join(recipeSrc, 'profiled.jsonl'), r => { if (r.keep) keep.add(r.id); });
  const counts = new Map();
  await lines(path.join(recipeSrc, 'filtered.jsonl'), r => {
    if (!keep.has(r.id)) return;
    for (const raw of r.names || []) {
      const n = String(raw).toLowerCase().trim();
      if (n) counts.set(n, (counts.get(n) || 0) + 1);
    }
  });
  console.log(`${keep.size} kept recipes, ${counts.size} unique names`);
  return counts;
}

// names.json lists the cached names in names.f32 row order, so a rerun only embeds new ones
async function embedNames(names) {
  const jsonFile = path.join(dir, 'names.json'); const f32File = path.join(dir, 'names.f32');
  let cached = fs.existsSync(jsonFile) && fs.existsSync(f32File) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')) : [];
  if (!cached.length) fs.writeFileSync(f32File, Buffer.alloc(0));
  // a crash between the two writes can leave extra rows in the f32 file; drop them
  fs.truncateSync(f32File, cached.length * DIMS * 4);
  const have = new Set(cached);
  const todo = names.filter(n => !have.has(n));
  console.log(`${cached.length} names cached, ${todo.length} to embed`);
  const embedder = makeEmbedder();
  for (let i = 0, b = 0; i < todo.length; i += BATCH, b++) {
    const batch = todo.slice(i, i + BATCH);
    const vectors = await embedder.queries(batch, 'food');
    const flat = new Float32Array(vectors.length * DIMS);
    vectors.forEach((v, r) => flat.set(v, r * DIMS));
    fs.appendFileSync(f32File, Buffer.from(flat.buffer));
    cached = cached.concat(batch);
    fs.writeFileSync(jsonFile, JSON.stringify(cached));
    if (b % 20 === 0) console.log(`${i + batch.length}/${todo.length} names embedded`);
  }
  const matrix = loadF32(f32File, DIMS);
  const row = new Map(cached.map((n, r) => [n, r]));
  return name => matrix.subarray(row.get(name) * DIMS, (row.get(name) + 1) * DIMS);
}

function checkPins(byId) {
  // null is allowed: it marks a junk name ("t", "nbsp", "ingredients") as never matching
  const bad = Object.entries(PINS).filter(([, id]) => id !== null && !byId.has(id));
  if (bad.length) fail(`pins.json has fdcIds that are not in data/foods.json:\n${bad.map(([n, id]) => `  ${n} -> ${id}`).join('\n')}`);
}

async function main() {
  const foods = JSON.parse(fs.readFileSync(path.join(dir, 'foods.json'), 'utf8'));
  const byId = new Map(foods.map(f => [f.fdcId, f]));
  checkPins(byId);

  const counts = await countNames();
  const names = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const vectorOf = await embedNames(names);

  const foodsFile = path.join(dir, 'foods.f32');
  if (!fs.existsSync(foodsFile)) fail('data/foods.f32 is missing. Run npm run usda:embed first.');
  const matrix = loadF32(foodsFile, DIMS);
  if (matrix.length / DIMS !== foods.length) fail(`data/foods.f32 has ${matrix.length / DIMS} rows but data/foods.json has ${foods.length} foods. Delete foods.f32 and rerun npm run usda:embed.`);

  const map = {}; const review = [];
  let matched = 0, total = 0, pinned = 0;
  for (const name of names) {
    const count = counts.get(name);
    const top = cosineTopK(matrix, DIMS, vectorOf(name), 5).map(({ index, score }) => ({ food: foods[index], score }));
    let pick = pickFood(name, top);
    if (PINS[name] !== undefined) { pick = PINS[name] === null ? null : { fdcId: PINS[name], score: 1, pinned: true }; pinned++; }
    map[name] = pick ? { ...pick, count } : { fdcId: null, count };
    total += count; if (pick) matched += count;
    if (review.length < REVIEW_TOP) review.push({ name, count, pick, top });
  }
  fs.writeFileSync(path.join(dir, 'name-map.json'), JSON.stringify(map));

  const rate = (100 * matched / total).toFixed(1);
  const fmt = c => `${c.food.name} (${c.score.toFixed(3)})`;
  const md = [`# Name review: top ${REVIEW_TOP} names`, '',
    `Match rate: ${rate}% of ${total} name occurrences have a food. Pins applied: ${pinned}.`, '',
    '| # | name | count | chosen food | score | other candidates |', '|---|---|---|---|---|---|',
    ...review.map((r, i) => {
      const chosen = r.pick ? byId.get(r.pick.fdcId).name + (r.pick.pinned ? ' **[pin]**' : '') : (PINS[r.name] === null ? '_no match_ **[pin]**' : '_no match_');
      const others = r.top.filter(c => !r.pick || c.food.fdcId !== r.pick.fdcId).slice(0, 4).map(fmt).join('; ');
      return `| ${i + 1} | ${r.name} | ${r.count} | ${chosen} | ${r.pick ? r.pick.score : r.top[0]?.score.toFixed(3)} | ${others} |`;
    })];
  fs.writeFileSync(path.join(dir, 'name-review.md'), md.join('\n') + '\n');
  console.log(`match rate ${rate}% (${matched}/${total} occurrences), ${pinned} pins; wrote data/name-map.json and data/name-review.md`);
}

main().catch(e => {
  if (isConnError(e)) fail("Can't reach the model server. Is it running, and is LLM_BASE_URL right?");
  console.error(e); process.exit(1);
});
