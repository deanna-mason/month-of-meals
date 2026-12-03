// Raw vector score below this is "no match": an unmatched line lowers coverage rather than adding wrong macros.
// Tuned on 12,367 names: Qwen3 scores bunch between 0.55 and 0.75; most matches under 0.58 were wrong (toothpicks ->
// dried cranberries), most from 0.60 up were right or close. Real foods that score low (salt, honey) get pins.
const MIN_SCORE = 0.6;
const COOKED = /cooked|canned|dried|frozen|roasted|smoked|fried|boiled|toasted/i;
const BAD_GROUPS = ['Baby Foods', 'Fast Foods', 'Restaurant Foods', 'Meals, Entrees, and Side Dishes'];

function pickFood(name, candidates) {
  if (!name || !candidates.length) return null;
  const ranked = candidates.slice(0, 5).map(({ food, score }) => {
    let adj = score;
    if (/\braw\b/i.test(food.name) && !COOKED.test(name)) adj += 0.03;
    if (BAD_GROUPS.includes(food.group)) adj -= 0.06;
    adj -= 0.02 * Math.max(0, food.name.split(',').length - 3);
    // "roasted chicken" is the meat: skin on its own only when asked for, and "skinless" never with the skin
    if (/\bskin only\b/i.test(food.name) && !/\bskin\b/i.test(name)) adj -= 0.05;
    if (/\bskinless\b/i.test(name) && /\bmeat and skin\b/i.test(food.name)) adj -= 0.05;
    return { food, score, adj };
  }).sort((a, b) => b.adj - a.adj);
  const best = ranked[0];
  return best.score < MIN_SCORE ? null : { fdcId: best.food.fdcId, score: Math.round(best.score * 1000) / 1000 };
}

module.exports = { pickFood, MIN_SCORE };
