// Day targets from intake: Mifflin-St Jeor for calories, body weight for protein, and the sodium mode.
const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };
const GOAL_KCAL = { lose: -500, keep: 0, gain: 300 };
const KCAL_FLOOR = { female: 1200, male: 1500 };
const PROTEIN_PER_KG = 1.6;
const PROTEIN_CAP = 180;
const SODIUM_MODES = ['none', 'reasonable', 'doctor'];
const DOCTOR_DEFAULT_MG = 1500;
// "Keep it reasonable": a scaled serving over this is dropped from search; over SALT_NOTE_MG gets a salt note
const SERVING_SODIUM_CAP = 1500;
const SALT_NOTE_MG = 800;

const lbToKg = lb => Math.round(lb * 0.45359237 * 10) / 10;
const inToCm = inches => Math.round(inches * 2.54 * 10) / 10;
const roundTo = (x, step) => Math.round(x / step) * step;

function bmr({ sex, age, heightCm, weightKg }) {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

// 27% of calories at 4 cal per gram
const suggestProtein = kcal => Math.round(kcal * 0.27 / 4);

// profile = the normalized intake (about + sodium); overrides are the numbers the person typed over ours. They are
// laid over the profile's own key by key, so passing only { protein } keeps the typed calories.
function makeTargets(profile, explicit = {}) {
  const { about, sodium = {} } = profile;
  const overrides = { ...(profile.overrides || {}) };
  for (const [key, value] of Object.entries(explicit || {})) if (value != null) overrides[key] = value;
  let base = null, tdee = null, kcal, protein;
  if (about) {
    base = bmr(about);
    tdee = base * ACTIVITY[about.activity];
    const floor = KCAL_FLOOR[about.sex] ?? KCAL_FLOOR.female;
    kcal = Math.max(floor, roundTo(tdee + GOAL_KCAL[about.goal], 50));
    const refKg = about.goalWeightKg ?? about.weightKg;
    protein = Math.min(PROTEIN_CAP, roundTo(PROTEIN_PER_KG * refKg, 5));
  } else {
    // no body stats: the typed calories are the target (normalizeProfile guarantees them); null, never NaN, if a
    // caller skips normalizing
    kcal = overrides.kcal ?? null;
    protein = kcal === null ? null : suggestProtein(kcal);
  }
  const sodiumMode = SODIUM_MODES.includes(sodium.mode) ? sodium.mode : 'reasonable';
  return {
    kcal: overrides.kcal ?? kcal,
    protein: overrides.protein ?? protein,
    bmr: base === null ? null : Math.round(base),
    tdee: tdee === null ? null : Math.round(tdee),
    sodiumMode,
    // only the doctor's limit is a day limit; the other modes never fail a day on sodium
    sodiumMax: sodiumMode === 'doctor' ? sodium.mg ?? DOCTOR_DEFAULT_MG : null
  };
}

module.exports = {
  bmr, makeTargets, suggestProtein, lbToKg, inToCm,
  ACTIVITY, GOAL_KCAL, KCAL_FLOOR, PROTEIN_CAP, SODIUM_MODES, DOCTOR_DEFAULT_MG, SERVING_SODIUM_CAP, SALT_NOTE_MG
};
