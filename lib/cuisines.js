// Cuisine spellings in the data are split (indian / indian-american, argentine / argentinian).
// One cuisine asked for -> every stored spelling that shares its word.

function expandCuisine(ask, all) {
  const wanted = String(ask || '').toLowerCase().trim().replace(/\s+/g, '-');
  if (!wanted) return [];
  // First 6 letters catches argentine/argentinian/argentinean; "middle-eastern" -> "middle".
  const stem = wanted.split('-')[0].slice(0, 6);
  return all.filter(value => value.toLowerCase().split(/[-\s]+/).some(word => word.startsWith(stem)));
}

module.exports = { expandCuisine };
