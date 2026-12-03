// Short food names for the shopping list, from USDA names (shared by the list and its printed pages).

// "Chicken, broilers or fryers, breast, meat only, cooked, roasted" -> "Chicken, breast"
const DESCRIPTORS = /^(breast|thigh|thighs|drumstick|wing|leg|ground|loin|tenderloin|fillet|whole|plain|greek|cheddar|feta|mozzarella|cottage|parmesan|white|brown|wild|black|red|green|yellow|sweet|baby|cherry|romaine|nonfat|lowfat|low-fat|extra virgin|rolled|steel cut|canned|frozen|dried|smoked)\b/i;
const GENERIC = /^(seeds|nuts|beans|fish|cheese|peppers|squash|lettuce|cereals|spices|oil|vinegar|beverages|crustaceans|mollusks|game meat|cabbage|onions|mushrooms|rice|pasta|bread|yogurt|milk|beef|pork|lamb|turkey|snacks)$/i;
function shortFood(name) {
  const parts = String(name || '').replace(/\s*\(.*?\)/g, '').split(/,\s*/).filter(Boolean);
  if (!parts.length) return '';
  // a generic first word needs the next part to say what it is: "Seeds, pumpkin", "Nuts, almonds", "Fish, salmon"
  const generic = GENERIC.test(parts[0]) && parts[1] ? [parts[1].split(/\s+(?:and|or|with)\b/)[0].split(/\s+/).slice(0, 2).join(' ')] : [];
  const extras = parts.slice(1 + generic.length).filter(p => DESCRIPTORS.test(p)).slice(0, 2 - generic.length);
  return [parts[0], ...generic, ...extras].join(', ');
}
// a longer name when two different foods would shorten to the same words ("Rice, white" x 4)
const longFood = name => String(name || '').replace(/\s*\(.*?\)/g, '').split(/,\s*/).slice(0, 4).join(', ');

module.exports = { shortFood, longFood, GENERIC };
