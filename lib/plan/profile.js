// The intake form -> one profile object with every default filled in. Code, not the model: fast and exact.
const { z } = require('zod');
const { EQUIPMENT } = require('../vocab');
const { ACTIVITY, SODIUM_MODES, DOCTOR_DEFAULT_MG, lbToKg, inToCm } = require('./targets');

const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// how often each meal repeats: a new one every day, every 2 days, twice a week, or the same all week
const REPEATS = ['daily', 'pairs', 'halves', 'week'];
const EFFORTS = ['none', 'little', 'any'];
const EFFORT_MEALS = ['breakfast', 'lunch', 'dinner'];
const PREP_ORDER = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const wordList = z.array(z.string()).default([])
  .transform(list => [...new Set(list.map(w => w.toLowerCase().trim()).filter(Boolean))]);
const ordered = (all, values) => z.array(z.enum(all)).min(1).default(values).transform(list => all.filter(x => list.includes(x)));
// "Instant Pot" and "Slow cooker" -> the vocab's words
const equipmentWord = w => {
  const v = String(w).toLowerCase().trim().replace(/\s+/g, '-');
  return v === 'instant-pot' ? 'pressure-cooker' : v;
};

const about = z.object({
  sex: z.enum(['female', 'male']).default('female'),
  age: z.number().int().min(18).max(100),
  // the cm and kg ranges are a hair wider than the inch and pound ones converted (47 in = 119.38 cm, 91 in = 231.14 cm,
  // 77 lb = 34.93 kg), so a profile from the edge of one range is accepted again (edited plans come back in cm and kg)
  heightCm: z.number().min(119).max(232).optional(),
  heightIn: z.number().min(47).max(91).optional(),
  weightKg: z.number().min(34).max(300).optional(),
  weightLb: z.number().min(77).max(660).optional(),
  goalWeightKg: z.number().min(34).max(300).optional(),
  goalWeightLb: z.number().min(77).max(660).optional(),
  activity: z.enum(Object.keys(ACTIVITY)).default('light'),
  goal: z.enum(['lose', 'keep', 'gain']).default('keep')
})
  .refine(a => a.heightCm !== undefined || a.heightIn !== undefined, { message: 'Give a height (heightCm or heightIn)', path: ['heightCm'] })
  .refine(a => a.weightKg !== undefined || a.weightLb !== undefined, { message: 'Give a weight (weightKg or weightLb)', path: ['weightKg'] });

// A meal the planner never touches ("Saturday dinner out"), in every week of the plan.
// what.type says what fills it; another kind of fixed meal is one more entry here.
const OUT_DEFAULTS = { kcal: 650, protein: 30, sodium: 1500 };
const fixedWhat = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('out'),
    label: z.string().trim().max(60).optional(),
    kcal: z.number().int().min(0).max(3000).default(OUT_DEFAULTS.kcal),
    protein: z.number().int().min(0).max(300).default(OUT_DEFAULTS.protein),
    sodium: z.number().int().min(0).max(10000).optional()
  }),
  // a food the person typed in (profile.myFoods), eaten as typed: made from "use: meal" by normalizeProfile
  z.object({ type: z.literal('food'), foodId: z.string().min(1) })
]);
const fixedMeal = z.object({
  kind: z.enum(MEALS),
  days: z.array(z.enum(DAYS)).min(1).transform(list => DAYS.filter(d => list.includes(d))),
  what: fixedWhat.prefault({ type: 'out' })
});

// A food the person typed, with numbers per serving. use: a fixed meal, a snack, or a swap for some meals.
// have: already in the kitchen, so the shopping list doesn't say to buy it.
const myFood = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(60),
  serving: z.string().trim().max(40).default('1 serving').transform(s => s || '1 serving'),
  kcal: z.number().min(0).max(3000),
  protein: z.number().min(0).max(300),
  sodium: z.number().int().min(0).max(10000).optional(),
  use: z.discriminatedUnion('as', [
    z.object({ as: z.literal('meal'), kinds: z.array(z.enum(MEALS)).min(1), days: z.array(z.enum(DAYS)).min(1).transform(list => DAYS.filter(d => list.includes(d))) }),
    z.object({ as: z.literal('snack') }),
    z.object({ as: z.literal('swap'), kinds: z.array(z.enum(MEALS.filter(m => m !== 'snack'))).min(1).transform(list => MEALS.filter(m => list.includes(m))) })
  ]),
  have: z.boolean().default(false)
});

const wholeFood = z.preprocess(
  v => (typeof v === 'string' ? { text: v } : v),
  z.object({ text: z.string().trim().min(1), fdcId: z.number().int().nullish(), name: z.string().nullish() })
);
// blanks ("  ") are dropped before they're checked
const wholeFoods = z.preprocess(v => (Array.isArray(v) ? v.filter(x => !(typeof x === 'string' && !x.trim())) : v), z.array(wholeFood).default([]));

const schema = z.object({
  about: about.nullish(),
  healthNotes: z.string().max(2000).default(''),
  sodium: z.object({ mode: z.enum(SODIUM_MODES).optional(), mg: z.number().int().min(500).max(5000).optional() }).prefault({}),
  overrides: z.object({ kcal: z.number().int().min(1000).max(6000).optional(), protein: z.number().int().min(20).max(400).optional() }).prefault({}),
  weeks: z.number().int().min(1).max(4).default(4),
  meals: ordered(MEALS, MEALS),
  // the snack's is kept so the form can be uniform, but the plan sizes snacks to follow the other meals
  repeat: z.object(Object.fromEntries(MEALS.map(m => [m, z.enum(REPEATS).default('pairs')]))).prefault({}),
  likes: wordList,
  dislikes: wordList,
  allergies: wordList,
  moreOf: wordList,
  lessOf: wordList,
  effort: z.object(Object.fromEntries(EFFORT_MEALS.map(m => [m, z.enum(EFFORTS).default('any')]))).prefault({}),
  shortList: z.boolean().default(false),
  foodsToInclude: z.array(wholeFood).default([]),
  // whole foods already in the kitchen: used first, and never on the shopping list
  pantry: wholeFoods,
  myFoods: z.array(myFood).default([]),
  cuisines: wordList,
  // exact stored cuisine values to leave out (never expanded: 'american' must not hide 'italian-american')
  avoidCuisines: wordList.transform(list => list.map(w => w.replace(/\s+/g, '-'))),
  equipment: z.array(z.preprocess(equipmentWord, z.enum(EQUIPMENT))).default([]).transform(list => [...new Set(list)]),
  prepDays: ordered(PREP_ORDER, ['Sun', 'Wed']),
  prepMinutes: z.number().int().min(15).max(600).default(120),
  fixedMeals: z.array(fixedMeal).default([]),
  // "didn't like it": exact dishes never planned again (a recipe; a plate, snack set or typed food by its key)
  dislikedRecipes: z.array(z.object({ recipeId: z.string().min(1), title: z.string().default(''), at: z.string().optional() })).default([]),
  dislikedFoods: z.array(z.object({ key: z.string().min(1), name: z.string().default(''), at: z.string().optional() })).default([])
}).superRefine((p, ctx) => {
  if (!p.about && p.overrides.kcal === undefined) ctx.addIssue({ code: 'custom', message: 'Give your calories, or your age, height and weight', path: ['about'] });
  // a fixed meal is one of the person's meals (never the snack: that's sized to close the day's gap),
  // and one meal of a kind a day; a typed food eaten as a meal is a fixed meal too
  const taken = new Set();
  const fixed = [
    ...p.fixedMeals.map((f, i) => (f.what.type === 'food' ? null : { kind: f.kind, days: f.days, path: ['fixedMeals', i] })).filter(Boolean),
    ...p.myFoods.map((f, i) => (f.use.as === 'meal' ? { kind: f.use.kinds[0], days: f.use.days, path: ['myFoods', i, 'use'] } : null)).filter(Boolean)
  ];
  for (const f of fixed) {
    if (f.kind === 'snack' || !p.meals.includes(f.kind)) ctx.addIssue({ code: 'custom', message: 'A fixed meal has to be one of your meals', path: [...f.path, 'kind'] });
    for (const d of f.days) {
      if (taken.has(`${d} ${f.kind}`)) ctx.addIssue({ code: 'custom', message: `Two fixed meals on ${d} ${f.kind}`, path: [...f.path, 'days'] });
      taken.add(`${d} ${f.kind}`);
    }
  }
  // Doctor's limit mode counts every meal's sodium, so a typed food needs its own
  if (sodiumMode(p) === 'doctor') {
    p.myFoods.forEach((f, i) => {
      if (f.sodium === undefined) ctx.addIssue({ code: 'custom', message: `Give the sodium for ${f.name}: you have a sodium limit`, path: ['myFoods', i, 'sodium'] });
    });
  }
});

// the sodium mode: the person's pick, else what the health notes suggest, else "reasonable"
const sodiumMode = p => p.sodium.mode ?? sodiumPreset(p.healthNotes) ?? 'reasonable';

// "Oikos Triple Zero" -> "f-oikos-triple-zero"
const slug = name => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'food';

// each typed food with an id unique in the list (made from its name when missing). Its sodium, when typed, is kept in
// every mode but only counted in Doctor's limit mode (month.js typedFill); otherwise it shows as "sodium not given"
function myFoodDefaults(myFoods) {
  const ids = new Set();
  const unique = base => {
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    return id;
  };
  // ids given first, so a made-up id never takes one a fixed meal already points at
  const given = myFoods.map(f => (f.id ? unique(f.id) : null));
  return myFoods.map((f, i) => {
    const { sodium, ...rest } = f;
    const out = { ...rest, id: given[i] ?? unique(`f-${slug(f.name)}`) };
    if (sodium !== undefined) out.sodium = sodium;
    return out;
  });
}

// a typed food eaten as a meal -> its fixed meal (one serving, on its days)
const foodMeals = myFoods => myFoods.filter(f => f.use.as === 'meal').map(f => ({ kind: f.use.kinds[0], days: f.use.days, what: { type: 'food', foodId: f.id } }));

// the label a meal out gets when none is given: "Dinner out"
const outLabel = kind => `${kind[0].toUpperCase()}${kind.slice(1)} out`;

// each fixed meal with its defaults: a label, and sodium only in Doctor's limit mode (an estimate when not given)
function fixedDefaults(fixedMeals, mode) {
  return fixedMeals.map(({ kind, days, what }) => {
    if (what.type !== 'out') return { kind, days, what };
    const { sodium, ...rest } = what;
    const out = { ...rest, label: what.label || outLabel(kind) };
    if (mode === 'doctor') out.sodium = sodium ?? OUT_DEFAULTS.sodium;
    return { kind, days, what: out };
  });
}

// Health notes only preselect the sodium mode; the app gives no medical advice.
function sodiumPreset(healthNotes) {
  return /blood pressure|hypertension|\bbp\b|sodium|\bsalt\b/i.test(healthNotes || '') ? 'doctor' : null;
}

function normalizeProfile(input) {
  const p = schema.parse(input ?? {});
  // no about = calories typed instead; kept as null so normalizing the result again changes nothing
  let a = null;
  if (p.about) {
    const { heightIn, weightLb, goalWeightLb, ...rest } = p.about;
    a = {
      ...rest,
      heightCm: rest.heightCm ?? inToCm(heightIn),
      weightKg: rest.weightKg ?? lbToKg(weightLb),
      goalWeightKg: rest.goalWeightKg ?? (goalWeightLb !== undefined ? lbToKg(goalWeightLb) : undefined)
    };
    if (a.goalWeightKg === undefined) delete a.goalWeightKg;
  }
  const mode = sodiumMode(p);
  const sodium = mode === 'doctor' ? { mode, mg: p.sodium.mg ?? DOCTOR_DEFAULT_MG } : { mode };
  const myFoods = myFoodDefaults(p.myFoods);
  // the typed meals' fixed meals are made here from myFoods each time (any already in fixedMeals are the old copies)
  const outs = fixedDefaults(p.fixedMeals.filter(f => f.what.type !== 'food'), mode);
  return { ...p, about: a, sodium, myFoods, fixedMeals: [...outs, ...foodMeals(myFoods)] };
}

// zod issues -> short lines a person can read ("about.age: Too small: expected number to be >=18")
const profileErrors = error => error.issues.map(i => `${i.path.join('.') || 'profile'}: ${i.message}`);

// A preferences edit made while the plan runs: kept (one per plan; a newer edit replaces it) until the plan's next
// review question, where the rebuild takes it (lib/graph/runs.js). In memory, like the plans.
function makePendingProfiles() {
  const plans = new Map();
  return {
    set(threadId, profile) { plans.set(threadId, profile); },
    has: threadId => plans.has(threadId),
    peek: threadId => plans.get(threadId) ?? null,
    take(threadId) { const out = plans.get(threadId) ?? null; plans.delete(threadId); return out; }
  };
}

const pendingProfiles = makePendingProfiles();

module.exports = { makePendingProfiles, pendingProfiles, normalizeProfile, sodiumPreset, profileErrors, MEALS, DAYS, REPEATS, EFFORTS, EFFORT_MEALS, OUT_DEFAULTS, outLabel };
