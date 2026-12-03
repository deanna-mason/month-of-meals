// The settings the step screens fill in, and the profile the API takes (lib/plan/profile.js). Every profile is made here
// so tests can run it through the real normalizeProfile; settings keep the profile's own values so they round-trip.
(function (root) {
  const MEALS = ['breakfast', 'lunch', 'snack', 'dinner'];
  const EFFORT_MEALS = ['breakfast', 'lunch', 'dinner'];

  // "How many days in a row do you want to eat the same meal?" -> profile.repeat; Don't plan takes the meal out
  const REPEAT_CHOICES = [
    { value: 'never', label: 'Never', repeat: 'daily' },
    { value: '2', label: '2 days', repeat: 'pairs' },
    { value: '3-4', label: '3–4 days', repeat: 'halves' },
    { value: 'week', label: 'All week', repeat: 'week' },
    { value: 'none', label: 'Don\'t plan', repeat: null }
  ];
  // time for each prep day, in minutes ("2 hours+" is 180)
  const PREP_MINUTES = [
    { value: 30, label: '30 min' },
    { value: 60, label: '1 hour' },
    { value: 90, label: '1½ hours' },
    { value: 180, label: '2 hours+' }
  ];
  // the 17 most common cuisines in data/recipes.json, in count order. values: the stored cuisines a pill stands for
  // (Tex-Mex is Mexican); a test checks each is in the data. "american" never takes another country's variant.
  const CUISINE_PILLS = [
    { label: 'American', values: ['american', 'southern-american', 'american-southern', 'american-southwestern'] },
    { label: 'Italian', values: ['italian', 'italian-american'] },
    { label: 'French', values: ['french', 'french-canadian'] },
    { label: 'Mexican', values: ['mexican', 'tex-mex', 'mexican-american', 'mexican-inspired', 'new-mexican'] },
    { label: 'Mediterranean', values: ['mediterranean'] },
    { label: 'Chinese', values: ['chinese', 'chinese-american', 'american-chinese', 'chinese-inspired'] },
    { label: 'Indian', values: ['indian', 'indian-inspired', 'indian-american'] },
    { label: 'Middle Eastern', values: ['middle-eastern'] },
    { label: 'Thai', values: ['thai', 'thai-inspired', 'thai-american'] },
    { label: 'Japanese', values: ['japanese', 'japanese-american', 'american-japanese', 'japanese-inspired'] },
    { label: 'Spanish', values: ['spanish'] },
    { label: 'Greek', values: ['greek', 'greek-american'] },
    { label: 'Cajun and Creole', values: ['cajun', 'creole'] },
    { label: 'Vietnamese', values: ['vietnamese', 'vietnamese-american'] },
    { label: 'Korean', values: ['korean', 'korean-american', 'korean-inspired'] },
    { label: 'Moroccan', values: ['moroccan'] },
    { label: 'Caribbean', values: ['caribbean'] }
  ];
  // exactly OPTIONAL_EQUIPMENT in lib/plan/retrieve.js (a stovetop and microwave are assumed)
  const TOOL_PILLS = [
    { label: 'Oven', value: 'oven' },
    { label: 'Grill', value: 'grill' },
    { label: 'Slow cooker', value: 'slow-cooker' },
    { label: 'Instant Pot', value: 'pressure-cooker' },
    { label: 'Air fryer', value: 'air-fryer' }
  ];
  const SODIUM_PILLS = [
    { label: 'No limit', value: 'none' },
    { label: 'Keep it lower', value: 'reasonable' },
    { label: 'My doctor gave me a limit', value: 'doctor' }
  ];
  const SEX_PILLS = [{ label: 'Female', value: 'female' }, { label: 'Male', value: 'male' }];
  const ACTIVITY_PILLS = [
    { label: 'Mostly sitting', value: 'sedentary' },
    { label: 'Some walking', value: 'light' },
    { label: 'On my feet a lot', value: 'moderate' },
    { label: 'Very active', value: 'active' }
  ];
  const GOAL_PILLS = [{ label: 'Lose weight', value: 'lose' }, { label: 'Keep my weight', value: 'keep' }, { label: 'Gain weight', value: 'gain' }];

  // the ranges the server takes (lib/plan/profile.js), checked here so a screen can say so before Next. The server's
  // cm and kg ranges are a little wider than these converted, so a profile made at an edge is taken again in cm/kg
  const RANGES = {
    kcal: [1000, 6000], protein: [20, 400], sodiumMg: [500, 5000],
    age: [18, 100], weightLb: [77, 660], heightIn: [47, 91]
  };
  const DOCTOR_DEFAULT_MG = 1500;

  const clone = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const formatNumber = n => Math.round(n).toLocaleString('en-US');

  // "1,500" -> 1500, " 165.6 " -> 166 (the server takes whole numbers); blank -> null; not a number -> NaN
  function toNumber(text) {
    if (typeof text === 'number') return Number.isFinite(text) ? Math.round(text) : NaN;
    const t = String(text ?? '').replace(/[,\s]/g, '');
    if (!t) return null;
    return /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t)) : NaN;
  }

  const isNumber = n => typeof n === 'number' && !Number.isNaN(n);

  function defaults() {
    return {
      // 'typed': the person typed their targets (no body stats are sent); 'work': worked out from about
      mode: 'typed',
      targets: { kcal: '', protein: '' },
      // as typed into the boxes; exact keeps a saved profile's own body numbers until the person changes that box,
      // so a weight saved in kg doesn't drift through a pounds round trip
      about: { sex: 'female', age: '', weightLb: '', heightFt: '', heightIn: '', activity: 'light', goal: 'keep', exact: {} },
      // always sent, so health notes never preset it
      sodium: { mode: 'reasonable', mg: formatNumber(DOCTOR_DEFAULT_MG) },
      weeks: 4,
      meals: [...MEALS],
      repeat: { breakfast: 'pairs', lunch: 'pairs', snack: 'pairs', dinner: 'pairs' },
      effort: { breakfast: 'any', lunch: 'any', dinner: 'any' },
      allergies: [], dislikes: [], likes: [], moreOf: [], lessOf: [],
      pantry: [], myFoods: [], fixedMeals: [],
      cuisines: [], avoidCuisines: [],
      equipment: [],
      prepDays: ['Sun', 'Wed'],
      prepMinutes: 180,
      shortList: false,
      dislikedRecipes: [], dislikedFoods: [],
      // words typed on a food list that no recipe has, which the person chose to keep ("Keep it anyway"): screen
      // only, kept in the draft so a reload doesn't nudge again; never sent (toProfile doesn't copy it)
      keptWords: [],
      // no control on any screen, kept so nothing is lost when a profile is edited
      carried: { healthNotes: '', foodsToInclude: [] }
    };
  }

  const LIST_KEYS = ['allergies', 'dislikes', 'likes', 'moreOf', 'lessOf', 'pantry', 'myFoods', 'cuisines', 'avoidCuisines', 'equipment', 'prepDays', 'dislikedRecipes', 'dislikedFoods'];

  // settings -> the profile input POST /api/intake/preview and POST /api/plans take
  function toProfile(s) {
    const profile = {};
    if (s.mode === 'work') profile.about = aboutInput(s.about);
    const overrides = {};
    const kcal = toNumber(s.targets?.kcal);
    const protein = toNumber(s.targets?.protein);
    // a blank protein isn't sent: the server suggests one from the calories. A box that isn't a number isn't sent
    // either (the Next checks catch it; JSON would turn NaN into null)
    if (isNumber(kcal)) overrides.kcal = kcal;
    if (isNumber(protein)) overrides.protein = protein;
    profile.overrides = overrides;
    const sodium = { mode: s.sodium.mode };
    if (s.sodium.mode === 'doctor') {
      const mg = toNumber(s.sodium.mg);
      if (isNumber(mg)) sodium.mg = mg;
    }
    profile.sodium = sodium;
    profile.healthNotes = s.carried?.healthNotes ?? '';
    profile.foodsToInclude = clone(s.carried?.foodsToInclude ?? []);
    profile.weeks = s.weeks;
    profile.meals = [...s.meals];
    profile.repeat = { ...s.repeat };
    profile.effort = { ...s.effort };
    for (const k of LIST_KEYS) profile[k] = clone(s[k] ?? []);
    profile.fixedMeals = clone((s.fixedMeals || []).filter(f => f.what?.type !== 'food'));
    profile.prepMinutes = s.prepMinutes;
    profile.shortList = !!s.shortList;
    return profile;
  }

  // the about boxes -> profile.about (the saved numbers when that box wasn't changed)
  function aboutInput(a) {
    const exact = a.exact || {};
    const out = { sex: a.sex, age: toNumber(a.age), activity: a.activity, goal: a.goal };
    if (exact.heightCm !== undefined || exact.heightIn !== undefined) {
      if (exact.heightCm !== undefined) out.heightCm = exact.heightCm;
      if (exact.heightIn !== undefined) out.heightIn = exact.heightIn;
    } else {
      out.heightIn = totalInches(a);
    }
    if (exact.weightKg !== undefined || exact.weightLb !== undefined) {
      if (exact.weightKg !== undefined) out.weightKg = exact.weightKg;
      if (exact.weightLb !== undefined) out.weightLb = exact.weightLb;
    } else {
      out.weightLb = toNumber(a.weightLb);
    }
    for (const k of ['goalWeightKg', 'goalWeightLb']) if (exact[k] !== undefined) out[k] = exact[k];
    // zod treats a null number as a wrong type: leave blanks out so the error says "fill this in"
    for (const k of Object.keys(out)) if (out[k] === null || (typeof out[k] === 'number' && !isNumber(out[k]))) delete out[k];
    return out;
  }

  // 5 ft + 6 in -> 66; blank feet -> null
  function totalInches(a) {
    const ft = toNumber(a.heightFt);
    const inches = toNumber(a.heightIn);
    if (ft === null) return null;
    if (Number.isNaN(ft) || Number.isNaN(inches)) return NaN;
    return ft * 12 + (inches ?? 0);
  }

  function setAbout(s, field, value) {
    s.about[field] = value;
    const exact = s.about.exact || (s.about.exact = {});
    if (field === 'weightLb') { delete exact.weightKg; delete exact.weightLb; }
    if (field === 'heightFt' || field === 'heightIn') { delete exact.heightCm; delete exact.heightIn; }
  }

  // a profile (saved, from GET /api/plans/:id, or normalized) -> settings. dislikes: a plan status's { recipes,
  // foods }: status.profile lacks the ones made during the run, and a rebuild drops what it leaves out
  function fromProfile(profile, dislikes) {
    const p = profile || {};
    const s = defaults();
    const a = p.about;
    if (a) {
      s.mode = 'work';
      const exact = {};
      for (const k of ['heightCm', 'heightIn', 'weightKg', 'weightLb', 'goalWeightKg', 'goalWeightLb']) if (a[k] !== undefined && a[k] !== null) exact[k] = a[k];
      const lb = a.weightLb ?? (a.weightKg !== undefined ? a.weightKg / 0.45359237 : undefined);
      const inches = a.heightIn ?? (a.heightCm !== undefined ? a.heightCm / 2.54 : undefined);
      const totalIn = inches === undefined ? undefined : Math.round(inches);
      s.about = {
        sex: a.sex || 'female',
        age: a.age === undefined || a.age === null ? '' : String(a.age),
        weightLb: lb === undefined ? '' : String(Math.round(lb)),
        heightFt: totalIn === undefined ? '' : String(Math.floor(totalIn / 12)),
        heightIn: totalIn === undefined ? '' : String(totalIn % 12),
        activity: a.activity || 'light',
        goal: a.goal || 'keep',
        exact
      };
    }
    const o = p.overrides || {};
    s.targets = { kcal: o.kcal === undefined ? '' : formatNumber(o.kcal), protein: o.protein === undefined ? '' : String(o.protein) };
    if (p.sodium?.mode) s.sodium.mode = p.sodium.mode;
    if (p.sodium?.mg !== undefined) s.sodium.mg = formatNumber(p.sodium.mg);
    s.carried = { healthNotes: p.healthNotes ?? '', foodsToInclude: clone(p.foodsToInclude ?? []) };
    if (p.weeks !== undefined) s.weeks = p.weeks;
    if (Array.isArray(p.meals) && p.meals.length) s.meals = [...p.meals];
    s.repeat = { ...s.repeat, ...(p.repeat || {}) };
    s.effort = { ...s.effort, ...(p.effort || {}) };
    for (const k of LIST_KEYS) if (Array.isArray(p[k])) s[k] = clone(p[k]);
    // the typed foods' fixed meals are made again by the server from myFoods
    s.fixedMeals = clone((p.fixedMeals || []).filter(f => f.what?.type !== 'food'));
    if (p.prepMinutes !== undefined) s.prepMinutes = p.prepMinutes;
    s.shortList = !!p.shortList;
    if (dislikes) {
      s.dislikedRecipes = mergeBy(s.dislikedRecipes, dislikes.recipes, 'recipeId');
      s.dislikedFoods = mergeBy(s.dislikedFoods, dislikes.foods, 'key');
    }
    return s;
  }

  // "Your preferences" settings from GET /api/plans/:id: the pending edit if one waits, with dishes disliked during
  // the run merged in so a save never drops them. null when there's nothing to edit.
  const forEdit = status => (status?.profile ? fromProfile(status.profile, status.dislikes) : null);

  // a draft set aside without saving, brought back: it takes in dishes disliked since (they live in the status, not
  // the profile; a rebuild drops any the profile lacks); one the draft removed that is in the fresh list returns.
  function withFreshDislikes(draft, fresh) {
    return {
      ...draft,
      dislikedRecipes: mergeBy(draft.dislikedRecipes, fresh?.dislikedRecipes, 'recipeId'),
      dislikedFoods: mergeBy(draft.dislikedFoods, fresh?.dislikedFoods, 'key')
    };
  }

  const mergeBy = (list, more, key) => {
    const out = clone(list || []);
    for (const x of more || []) if (!out.some(y => y[key] === x[key])) out.push(clone(x));
    return out;
  };

  // ---------- meals and prep days ----------

  // a meal's row on Your week: a REPEAT_CHOICES value ('none' when it isn't planned; snacks: 'plan')
  function mealChoice(s, meal) {
    if (!s.meals.includes(meal)) return 'none';
    if (meal === 'snack') return 'plan';
    return REPEAT_CHOICES.find(c => c.repeat === s.repeat[meal])?.value ?? '2';
  }
  const canDropMeal = (s, meal) => meal === 'snack' || s.meals.some(m => m !== meal && m !== 'snack');
  function setMealChoice(s, meal, choice) {
    if (choice === 'none') {
      if (!canDropMeal(s, meal)) return false;
      s.meals = s.meals.filter(m => m !== meal);
      return true;
    }
    if (!s.meals.includes(meal)) s.meals = MEALS.filter(m => m === meal || s.meals.includes(m));
    const c = REPEAT_CHOICES.find(x => x.value === choice);
    if (c?.repeat) s.repeat[meal] = c.repeat;
    return true;
  }
  const effortMeals = s => EFFORT_MEALS.filter(m => s.meals.includes(m));
  const canUntickPrepDay = (s, day) => !(s.prepDays.length === 1 && s.prepDays[0] === day);

  // ---------- cuisines ----------

  // the Taste pills -> profile fields: All on (or every pill off) = any cuisine; some off = avoid just those; "+
  // Other" typed = a list to theme from (ticked pills and typed words)
  function cuisineChoice(tickedLabels, otherWords) {
    // a typed word that is one of the pills counts as ticking it, so a cuisine is never both themed and avoided
    const sorted = sortOtherCuisines(otherWords);
    const labels = tickedLabels.length ? [...tickedLabels, ...sorted.pills] : tickedLabels;
    const ticked = labels.length ? CUISINE_PILLS.filter(p => labels.includes(p.label)) : CUISINE_PILLS;
    const avoidCuisines = CUISINE_PILLS.filter(p => !ticked.includes(p)).flatMap(p => p.values);
    const other = sorted.other;
    // one value per ticked pill (its first, the cuisine's own name): the week's themes come from this list. The
    // variants only matter for leaving a cuisine out, so they go to avoidCuisines alone.
    const cuisines = other.length ? [...ticked.map(p => p.values[0]), ...other] : [];
    return { cuisines, avoidCuisines };
  }
  // a typed cuisine -> the pill it is ("thai", "Tex-Mex", "middle eastern"), or null
  const cuisineKey = w => String(w ?? '').toLowerCase().trim().replace(/\s+/g, '-');
  function cuisinePill(word) {
    const k = cuisineKey(word);
    return CUISINE_PILLS.find(p => p.values.includes(k) || cuisineKey(p.label) === k)?.label ?? null;
  }
  // the "+ Other" words -> the pills they name (to tick) and the rest (kept under Other, lowercased)
  function sortOtherCuisines(words) {
    const pills = [];
    const other = [];
    for (const w of words || []) {
      const label = cuisinePill(w);
      const word = String(w).toLowerCase().trim();
      if (label) { if (!pills.includes(label)) pills.push(label); } else if (word && !other.includes(word)) other.push(word);
    }
    return { pills, other };
  }
  // profile fields -> which pills are lit and the "+ Other" words
  function cuisineTicks({ cuisines = [], avoidCuisines = [] }) {
    const avoided = p => p.values.some(v => avoidCuisines.includes(v));
    const known = new Set(CUISINE_PILLS.flatMap(p => p.values));
    const ticked = CUISINE_PILLS.filter(p => !avoided(p) && (!cuisines.length || p.values.some(v => cuisines.includes(v))));
    return { ticked: ticked.map(p => p.label), other: cuisines.filter(c => !known.has(c)) };
  }

  // ---------- checks before Next (amber lines under the fields) ----------

  function rangeProblem(value, [lo, hi], { blank, unit = '' }) {
    if (value === null) return blank || null;
    if (Number.isNaN(value)) return `Type a number${unit ? `, in ${unit}` : ''}.`;
    if (value < lo || value > hi) return `Use a number from ${formatNumber(lo)} to ${formatNumber(hi)}${unit ? ` ${unit}` : ''}.`;
    return null;
  }
  const problems = entries => Object.fromEntries(entries.filter(([, v]) => v));

  function checkTargets(s) {
    return problems([
      ['kcal', rangeProblem(toNumber(s.targets.kcal), RANGES.kcal, { blank: 'Type your calories, or have them worked out for you.', unit: 'cal' })],
      ['protein', rangeProblem(toNumber(s.targets.protein), RANGES.protein, { unit: 'grams' })]
    ]);
  }
  function checkAbout(s) {
    const a = s.about;
    const exact = a.exact || {};
    const weight = exact.weightKg !== undefined || exact.weightLb !== undefined ? null
      : rangeProblem(toNumber(a.weightLb), RANGES.weightLb, { blank: 'Type your weight.', unit: 'lb' });
    const inches = toNumber(a.heightIn);
    const height = exact.heightCm !== undefined || exact.heightIn !== undefined ? null
      : totalInches(a) === null ? 'Type your height.'
        : inches !== null && !Number.isNaN(inches) && inches > 11 ? 'Inches go from 0 to 11.'
        : Number.isNaN(totalInches(a)) ? 'Type a number.'
          : rangeProblem(totalInches(a), RANGES.heightIn, { unit: 'inches' }) && 'Use a height from 3 ft 11 in to 7 ft 7 in.';
    return problems([
      ['age', rangeProblem(toNumber(a.age), RANGES.age, { blank: 'Type your age.', unit: 'years' })],
      ['weight', weight],
      ['height', height]
    ]);
  }
  function checkSodium(s) {
    if (s.sodium.mode !== 'doctor') return {};
    return problems([['mg', rangeProblem(toNumber(s.sodium.mg), RANGES.sodiumMg, { unit: 'mg' })]]);
  }
  // typed foods that need their sodium (a doctor's limit counts every meal's)
  // (their places on the list: two foods can share a name)
  const missingSodium = s => (s.sodium.mode === 'doctor'
    ? (s.myFoods || []).map((f, i) => (f.sodium === undefined || f.sodium === null || f.sodium === '' ? i : -1)).filter(i => i >= 0) : []);

  // meals out with no sodium estimate (a doctor's limit counts it: the server would use 1,500 mg)
  const missingOutSodium = s => (s.sodium.mode === 'doctor'
    ? (s.fixedMeals || []).map((f, i) => ((f.what?.type ?? 'out') === 'out' && (f.what?.sodium === undefined || f.what?.sodium === null || f.what?.sodium === '') ? i : -1)).filter(i => i >= 0) : []);
  // the sodium a meal out's box starts with: none when the default alone would fill the daily limit
  function outSodiumDefault(s) {
    const limit = toNumber(s.sodium?.mg);
    return s.sodium?.mode === 'doctor' && isNumber(limit) && DOCTOR_DEFAULT_MG >= limit ? null : DOCTOR_DEFAULT_MG;
  }

  // [{ step, line }]: server 400s caught early, plus our rule (not the server's) on meal outs the default would fill
  function localProblems(s) {
    const out = [];
    for (const f of s.myFoods || []) {
      const problem = f.use?.as === 'meal' ? useProblem(f, s) : null;
      if (problem) out.push({ step: 'have', line: `${f.name}: ${problem}.` });
    }
    for (const i of missingSodium(s)) out.push({ step: 'have', line: `Give the sodium for ${s.myFoods[i].name}: you have a sodium limit.` });
    if (outSodiumDefault(s) === null) {
      const whole = toNumber(s.sodium.mg) < DOCTOR_DEFAULT_MG ? 'more than' : 'all of';
      for (const i of missingOutSodium(s)) out.push({ step: 'week', line: `${fixedMealText(s.fixedMeals[i])} needs a sodium estimate. Without one it counts as ${formatNumber(DOCTOR_DEFAULT_MG)} mg, ${whole} your daily limit.` });
    }
    return out;
  }

  // whether any "More details" setting differs from a fresh start (Ready stops asking for them then)
  const DETAIL_KEYS = ['weeks', 'meals', 'repeat', 'effort', 'allergies', 'dislikes', 'likes', 'moreOf', 'lessOf', 'pantry', 'myFoods', 'fixedMeals', 'cuisines', 'avoidCuisines', 'equipment', 'prepDays', 'prepMinutes', 'shortList', 'dislikedRecipes', 'dislikedFoods'];
  function hasDetails(s) {
    const base = defaults();
    const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    if (DETAIL_KEYS.some(k => !same(s[k], base[k]))) return true;
    return (s.sodium?.mode || 'reasonable') !== base.sodium.mode;
  }

  // the protein a blank box gets: about 27% of calories, at 4 cal a gram (lib/plan/targets.js suggestProtein)
  function suggestedProtein(kcalText) {
    const kcal = toNumber(kcalText);
    return kcal && !Number.isNaN(kcal) ? Math.round(kcal * 0.27 / 4) : null;
  }

  // ---------- Foods you don't eat, Foods you have ----------

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  // the allergy pills: each value is a word lib/plan/allergens.js expands (peanut, "tree nut" -> almond, walnut…)
  const ALLERGY_PILLS = [
    { label: 'Peanuts', value: 'peanut' },
    { label: 'Tree nuts', value: 'tree nut' },
    { label: 'Shellfish', value: 'shellfish' },
    { label: 'Fish', value: 'fish' },
    { label: 'Dairy', value: 'dairy' },
    { label: 'Eggs', value: 'egg' },
    { label: 'Gluten', value: 'gluten' },
    { label: 'Soy', value: 'soy' },
    { label: 'Sesame', value: 'sesame' }
  ];

  // a token box's text -> its words: split on commas, trimmed, lowercased (the server lowercases too), no repeats,
  // each at most 80 characters (what /api/foods/match takes)
  const splitWords = text => [...new Set(String(text ?? '').split(',').map(w => w.trim().toLowerCase().slice(0, 80)).filter(Boolean))];

  // the nudge under an amber pill: the word isn't in any recipe, so it can't change the plan
  const unknownFoodNote = (word, suggestion) =>
    `We don't see '${word}' in any recipe, so it wouldn't change your plan.${suggestion ? ` Did you mean ${suggestion}?` : ''}`;

  // "Dishes you said you didn't like": recipes first, then the other dishes (plates, snack sets, typed foods), in
  // the order the pills show them
  const dislikedDishes = s => [...(s.dislikedRecipes || []).map(r => r.title || 'A recipe'), ...(s.dislikedFoods || []).map(f => f.name || 'A dish')];
  function removeDislikedDish(s, i) {
    const recipes = s.dislikedRecipes || [];
    if (i < recipes.length) recipes.splice(i, 1);
    else (s.dislikedFoods || []).splice(i - recipes.length, 1);
  }

  const newPantryWords = (text, list) => splitWords(text)
    .filter(w => !(list || []).some(p => String(p.text).toLowerCase() === w)).slice(0, 30);
  // a matched food's name, cut to its first three parts ("Spinach, frozen, chopped or leaf, unprepared" -> 3)
  const shortFoodName = name => String(name).split(',').slice(0, 3).join(',').trim();
  // a pantry pill: "black beans · checking…", "frozen spinach → Spinach, frozen", no match, or the words alone when
  // the lookup failed (then it's sent as { text })
  function pantryText(p, checking = false) {
    if (checking) return `${p.text} · checking…`;
    if (p.fdcId) return `${p.text} → ${shortFoodName(p.name || `food ${p.fdcId}`)}`;
    if (p.fdcId === null) return `${p.text} · no match, so it won't count as a food you have`;
    return p.text;
  }
  // a /api/foods/match answer -> the list: each added entry swapped for its match where it still is (one removed
  // while it was checked stays removed). matches null (the lookup failed) or the wrong length leaves the words.
  function applyPantryMatches(list, added, matches) {
    if (!Array.isArray(matches) || matches.length !== added.length) return list;
    added.forEach((p, n) => {
      const i = list.indexOf(p);
      const m = matches[n];
      if (i >= 0 && m && m.fdcId !== undefined) list[i] = { text: m.text ?? p.text, fdcId: m.fdcId, name: m.name ?? null };
    });
    return list;
  }

  const hasNumber = v => v !== undefined && v !== null && v !== '';
  const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
  const orList = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`);

  // a ready-made food's numbers: "1 cup · 100 cal · 15 g protein", plus its sodium with a doctor's limit
  function myFoodLine(f, s) {
    const parts = [f.serving || '1 serving', `${formatNumber(f.kcal)} cal`, `${formatNumber(f.protein)} g protein`];
    if (s.sodium.mode === 'doctor') parts.push(hasNumber(f.sodium) ? `${formatNumber(f.sodium)} mg sodium` : 'sodium not given');
    return parts.join(' · ');
  }
  // how it's used: "Lunch on Fri", "A snack", "A swap for lunch or dinner"
  function useText(use) {
    if (use.as === 'snack') return 'A snack';
    if (use.as === 'swap') return `A swap for ${orList(use.kinds)}`;
    const days = DAYS.filter(d => use.days.includes(d));
    return `${cap(use.kinds[0])} ${days.length === 7 ? 'every day' : `on ${days.join(', ')}`}`;
  }

  // the meals a typed food can be: one meal (on set days), or several to swap into; never the snack
  const foodMealKinds = s => MEALS.filter(m => m !== 'snack' && s.meals.includes(m));
  // the "+ Add a food" form's values, as typed (a saved food when editing one)
  function myFoodDraft(f, s) {
    const text = v => (hasNumber(v) ? String(v) : '');
    if (!f) return { name: '', serving: '', kcal: '', protein: '', sodium: '', as: !s || s.meals.includes('snack') ? 'snack' : 'meal', kind: (s ? foodMealKinds(s)[0] : null) || 'lunch', days: [], swapKinds: [], have: false };
    const u = f.use || { as: 'snack' };
    return {
      // the id stays: a running plan's swaps and fills point at it
      ...(f.id ? { id: f.id } : {}),
      name: f.name, serving: f.serving || '', kcal: text(f.kcal), protein: text(f.protein), sodium: text(f.sodium),
      as: u.as, kind: u.as === 'meal' ? u.kinds[0] : u.as === 'swap' ? u.kinds[0] : (s ? foodMealKinds(s)[0] : null) || 'lunch',
      days: u.as === 'meal' ? [...u.days] : [], swapKinds: u.as === 'swap' ? [...u.kinds] : [], have: !!f.have
    };
  }
  // the form -> { food, error }: the same rules as the server (lib/plan/profile.js myFood and its fixed-meal
  // checks), said plainly. index: the food being edited, so it doesn't clash with itself.
  function makeMyFood(s, d, index = -1) {
    const fail = error => ({ food: null, error });
    const name = String(d.name ?? '').trim().slice(0, 60);
    if (!name) return fail('Say what the food is.');
    const kcal = toNumber(d.kcal);
    const protein = toNumber(d.protein);
    if (!isNumber(kcal) || !isNumber(protein)) return fail('Give its calories and protein per serving.');
    if (kcal > 3000) return fail('Calories go from 0 to 3,000 a serving.');
    if (protein > 300) return fail('Protein goes from 0 to 300 g a serving.');
    const sodium = toNumber(d.sodium);
    if (Number.isNaN(sodium) || (sodium !== null && sodium > 10000)) return fail('Sodium goes from 0 to 10,000 mg a serving.');
    if (s.sodium.mode === 'doctor' && sodium === null) return fail(`Give the sodium for ${name}: you have a sodium limit.`);
    let use;
    if (d.as === 'meal') {
      const days = DAYS.filter(x => (d.days || []).includes(x));
      if (!d.kind) return fail('Pick the meal it is.');
      if (!s.meals.includes(d.kind)) return fail(`${cap(d.kind)} isn't planned, so pick another meal.`);
      if (!days.length) return fail('Pick at least one day.');
      const taken = [
        ...(s.fixedMeals || []).map(f => ({ kind: f.kind, days: f.days })),
        ...(s.myFoods || []).filter((f, i) => i !== index && f.use?.as === 'meal').map(f => ({ kind: f.use.kinds[0], days: f.use.days }))
      ];
      const clash = days.find(x => taken.some(f => f.kind === d.kind && f.days.includes(x)));
      if (clash) return fail(`${clash} ${d.kind} already has a fixed meal.`);
      use = { as: 'meal', kinds: [d.kind], days };
    } else if (d.as === 'swap') {
      const kinds = MEALS.filter(m => m !== 'snack' && (d.swapKinds || []).includes(m));
      if (!kinds.length) return fail('Tick the meals it can swap into.');
      use = { as: 'swap', kinds };
    } else {
      if (!s.meals.includes('snack')) return fail('Snacks aren\'t planned, so it can\'t be a snack. Pick how it\'s used.');
      use = { as: 'snack' };
    }
    const food = { ...(d.id ? { id: d.id } : {}), name, serving: String(d.serving ?? '').trim().slice(0, 40) || '1 serving', kcal, protein };
    if (sodium !== null) food.sodium = sodium;
    food.use = use;
    food.have = !!d.have;
    return { food, error: null };
  }

  // a food used as a meal (or snack) that Your week no longer plans: "Lunch isn't planned — pick how it's used".
  // (The server refuses a typed food's meal that isn't planned: myFoods.N.use.kind.)
  function useProblem(f, s) {
    const u = f.use || {};
    const andList = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
    if (u.as === 'snack') return s.meals.includes('snack') ? null : 'Snacks aren\'t planned — pick how it\'s used';
    if (u.as === 'meal' && !s.meals.includes(u.kinds[0])) return `${cap(u.kinds[0])} isn't planned — pick how it's used`;
    if (u.as === 'swap' && !u.kinds.some(k => s.meals.includes(k))) return `${cap(andList(u.kinds))} ${u.kinds.length === 1 ? 'isn\'t' : 'aren\'t'} planned — pick how it's used`;
    return null;
  }

  // ---------- Your week, Cooking, Taste, Health and shopping ----------

  // "Plan for" 1–4 weeks. approved: weeks already approved on a plan being edited, which a shorter plan
  // would lose, so the counts below it are turned off
  const weekPills = (approved = 0) => [1, 2, 3, 4].map(n => ({ label: `${n} week${n === 1 ? '' : 's'}`, value: n, disabled: n < approved }));

  // a Your week row's choice. Don't plan also takes that meal's fixed meals out (the server refuses one whose meal
  // isn't planned) and says so. -> { ok, dropped, note }
  function chooseMeal(s, meal, choice) {
    if (!setMealChoice(s, meal, choice)) return { ok: false, dropped: [], note: null };
    const dropped = (s.fixedMeals || []).filter(f => !s.meals.includes(f.kind));
    if (!dropped.length) return { ok: true, dropped, note: null };
    s.fixedMeals = s.fixedMeals.filter(f => s.meals.includes(f.kind));
    const names = dropped.map(fixedMealText);
    const note = names.length === 1
      ? `${cap(meal)} isn't planned now, so ${names[0]} came off.`
      : `${cap(meal)} isn't planned now, so these came off: ${names.join(', ')}.`;
    return { ok: true, dropped, note };
  }

  const andDays = days => { const d = DAYS.filter(x => days.includes(x)); return d.length < 2 ? d.join('') : `${d.slice(0, -1).join(', ')} and ${d[d.length - 1]}`; };
  // a meal out's pill: "Sat dinner out", "Fri and Sat dinner out", or its own label as typed ("Wed lunch: Team
  // lunch")
  function fixedMealText(f) {
    const label = f.what?.label;
    const own = label && label.toLowerCase() !== `${f.kind} out`;
    return `${andDays(f.days)} ${f.kind}${own ? `: ${label}` : ' out'}`;
  }
  function fixedTaken(s, kind) {
    const days = [
      ...(s.fixedMeals || []).filter(f => f.kind === kind).flatMap(f => f.days),
      ...(s.myFoods || []).filter(f => f.use?.as === 'meal' && f.use.kinds[0] === kind).flatMap(f => f.use.days)
    ];
    return DAYS.filter(d => days.includes(d));
  }
  // the "+ Add one" box as it opens: dinner when it's planned, the server's estimates (lib/plan/profile.js
  // OUT_DEFAULTS); sodium is only shown with a doctor's limit
  function fixedMealDraft(s) {
    const kinds = foodMealKinds(s);
    const sodium = outSodiumDefault(s);
    return { days: [], kind: kinds.includes('dinner') ? 'dinner' : kinds[0] || 'dinner', label: '', kcal: '650', protein: '30', sodium: sodium === null ? '' : formatNumber(sodium) };
  }
  // the box -> { fixed, error }: the server's rules (one fixed meal of a kind a day, never the snack), said plainly.
  // A blank number box takes the estimate it opened with.
  function makeFixedMeal(s, d) {
    const fail = error => ({ fixed: null, error });
    if (!EFFORT_MEALS.includes(d.kind)) return fail('Pick breakfast, lunch or dinner.');
    if (!s.meals.includes(d.kind)) return fail(`${cap(d.kind)} isn't planned, so pick another meal.`);
    const days = DAYS.filter(x => (d.days || []).includes(x));
    if (!days.length) return fail('Pick at least one day.');
    const taken = fixedTaken(s, d.kind);
    const clash = days.find(x => taken.includes(x));
    if (clash) return fail(`${clash} ${d.kind} already has a fixed meal.`);
    const num = (v, fallback) => { const n = toNumber(v); return n === null ? fallback : n; };
    const kcal = num(d.kcal, 650);
    const protein = num(d.protein, 30);
    if (!isNumber(kcal) || kcal > 3000) return fail('Give a calorie estimate from 0 to 3,000.');
    if (!isNumber(protein) || protein > 300) return fail('Protein goes from 0 to 300 g.');
    const what = { type: 'out', label: String(d.label ?? '').trim().slice(0, 60) || `${cap(d.kind)} out`, kcal, protein };
    if (s.sodium.mode === 'doctor') {
      const fallback = outSodiumDefault(s);
      if (toNumber(d.sodium) === null && fallback === null) {
        const whole = toNumber(s.sodium.mg) < DOCTOR_DEFAULT_MG ? 'more than' : 'all of';
        return fail(`Give a sodium estimate: without one a meal out counts as ${formatNumber(DOCTOR_DEFAULT_MG)} mg, ${whole} your daily limit.`);
      }
      const sodium = num(d.sodium, fallback);
      if (!isNumber(sodium) || sodium > 10000) return fail('Sodium goes from 0 to 10,000 mg.');
      what.sodium = sodium;
    }
    return { fixed: { kind: d.kind, days, what }, error: null };
  }

  function sodiumHelp(mode) {
    if (mode === 'none') return 'We don\'t watch sodium. Salty recipes can come up.';
    if (mode === 'doctor') return `Every meal counts toward your daily limit. Foods you add need their sodium from the label, and a meal out counts as ${formatNumber(DOCTOR_DEFAULT_MG)} mg unless you give an estimate.`;
    return 'We skip the saltiest recipes and note the salty ones.';
  }

  // ---------- server errors ----------

  // each profile key -> the step where it's set
  const STEP_OF = {
    overrides: 'targets',
    allergies: 'avoid', dislikes: 'avoid', dislikedRecipes: 'avoid', dislikedFoods: 'avoid',
    pantry: 'have', myFoods: 'have', foodsToInclude: 'have',
    weeks: 'week', meals: 'week', repeat: 'week', fixedMeals: 'week',
    effort: 'cooking', prepDays: 'cooking', prepMinutes: 'cooking', equipment: 'cooking',
    likes: 'taste', moreOf: 'taste', lessOf: 'taste', cuisines: 'taste', avoidCuisines: 'taste',
    sodium: 'health', shortList: 'health', healthNotes: 'health'
  };
  // "about.age: Too small…" (lib/plan/profile.js profileErrors) -> the step to go back to
  function stepForError(line) {
    const path = String(line ?? '').split(': ')[0].split('.');
    if (path[0] === 'about') {
      if (path.length === 1) return 'targets';
      return path[1] === 'activity' || path[1] === 'goal' ? 'work-2' : 'work-1';
    }
    return STEP_OF[path[0]] || 'targets';
  }

  // "about.age: Too small: expected number to be >=18" -> "Age: that's too small."
  const FIELD_NAMES = {
    'about.age': 'Age', 'about.heightCm': 'Height', 'about.heightIn': 'Height', 'about.weightKg': 'Weight', 'about.weightLb': 'Weight',
    'overrides.kcal': 'Calories', 'overrides.protein': 'Protein', 'sodium.mg': 'Sodium limit',
    prepMinutes: 'Time for each prep day', meals: 'Meals', prepDays: 'Prep days', about: 'Targets'
  };
  function errorText(line) {
    const text = typeof line === 'string' ? line : `${line?.path ?? ''}: ${line?.message ?? ''}`;
    const [path, ...rest] = text.split(': ');
    const name = FIELD_NAMES[path] || (path.startsWith('fixedMeals') ? 'Meals you don\'t plan'
      : /^(myFoods|pantry)/.test(path) ? 'Foods you have' : path.startsWith('foodsToInclude') ? 'Foods to include' : path);
    const why = rest.join(': ');
    if (!why) return name;
    if (/received undefined/.test(why)) return `${name}: fill this in.`;
    if (/Too small/i.test(why)) return `${name}: that's too small.`;
    if (/Too big/i.test(why)) return `${name}: that's too big.`;
    return path === 'about' || path === 'profile' ? why : `${name}: ${why}`;
  }

  const api = {
    defaults, toProfile, fromProfile, forEdit, withFreshDislikes, setAbout, toNumber, formatNumber,
    mealChoice, setMealChoice, canDropMeal, effortMeals, canUntickPrepDay,
    cuisineChoice, cuisineTicks, cuisinePill, sortOtherCuisines,
    checkTargets, checkAbout, checkSodium, missingSodium, missingOutSodium, outSodiumDefault, localProblems, hasDetails, suggestedProtein,
    stepForError, errorText,
    splitWords, unknownFoodNote, dislikedDishes, removeDislikedDish, newPantryWords, pantryText, applyPantryMatches,
    myFoodLine, useText, useProblem, foodMealKinds, myFoodDraft, makeMyFood,
    weekPills, chooseMeal, fixedMealText, fixedTaken, fixedMealDraft, makeFixedMeal, sodiumHelp, DOCTOR_DEFAULT_MG,
    MEALS, EFFORT_MEALS, DAYS, ALLERGY_PILLS, REPEAT_CHOICES, PREP_MINUTES, CUISINE_PILLS, TOOL_PILLS, SODIUM_PILLS, SEX_PILLS, ACTIVITY_PILLS, GOAL_PILLS, RANGES
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.intakeModel = api;
})(this);
