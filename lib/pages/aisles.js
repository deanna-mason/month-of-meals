// Which store aisle a fresh food is bought in, from its USDA food group. Anything the groups don't place goes to
// "Other".

const AISLES = ['Produce', 'Meat and fish', 'Dairy and eggs', 'Bread and tortillas', 'Other'];

const MEAT = /^(poultry|beef|pork|lamb|finfish|shellfish|sausages)/i;
const NATIVE_MEAT = /\b(fish|salmon|trout|cod|whitefish|char|herring|seal|walrus|whale|caribou|moose|elk|deer|reindeer|bison|buffalo|beef|pork|lamb|goose|duck|ptarmigan|rabbit|meat)\b/i;
// fresh legumes (green beans, edamame, snap and snow peas, sprouts) are produce; mature seeds, dried, split,
// peanuts, meal and flour are pantry food. Tofu, tempeh and hummus are shelved with produce.
const CHILLED_SOY = /\b(tofu|tempeh|hummus)\b/i;
const FRESH_LEGUME = /\b(sprouts?|sprouted|edamame|snap|snow|edible-podded|green|fresh)\b/i;
const PANTRY_LEGUME = /\b(mature seeds|dried|dry|split|peanuts?|meal|flour|canned)\b/i;

function aisleOf(food) {
  const group = String(food?.group || '');
  const name = String(food?.name || '');
  // tortillas sit in more than one USDA group; chips, flour, mixes and oil are not the tortillas on the bread shelf
  if (/tortilla/i.test(name) && !/chips|flour|mix|oil/i.test(name) && !/^(fast foods|snacks)/i.test(group)) return 'Bread and tortillas';
  if (/^(vegetables|fruits)/i.test(group)) return 'Produce';
  if (/^legumes/i.test(group)) {
    if (CHILLED_SOY.test(name)) return 'Produce';
    if (/\bsprout/i.test(name)) return 'Produce';
    return !PANTRY_LEGUME.test(name) && FRESH_LEGUME.test(name) ? 'Produce' : 'Other';
  }
  if (/^spices and herbs/i.test(group)) return /\bfresh\b/i.test(name) ? 'Produce' : 'Other';
  if (/^american indian/i.test(group)) return NATIVE_MEAT.test(name) ? 'Meat and fish' : 'Other';
  if (MEAT.test(group)) return 'Meat and fish';
  if (/^dairy and egg/i.test(group)) return 'Dairy and eggs';
  if (/^baked products/i.test(group)) return 'Bread and tortillas';
  return 'Other';
}

module.exports = { aisleOf, AISLES };
