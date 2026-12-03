// Builds lib/pages/step-end-words.json: words that end a step with a full stop at least 3 times in
// data/recipes.json. A last step ending on any other word looks cut off (see lib/pages/steps.js).
const fs = require('fs');
const path = require('path');
const recipes = require('../data/recipes.json');
const ends = new Map();
for (const r of recipes) {
  for (const d of r.directions || []) {
    for (const m of String(d).matchAll(/([A-Za-z]+)[.!?](?=\s|$)/g)) {
      const w = m[1].toLowerCase();
      ends.set(w, (ends.get(w) || 0) + 1);
    }
  }
}
const words = [...ends].filter(([, n]) => n >= 3).map(([w]) => w).sort();
fs.writeFileSync(path.join(__dirname, '../lib/pages/step-end-words.json'), JSON.stringify(words));
console.log(words.length, 'words');
