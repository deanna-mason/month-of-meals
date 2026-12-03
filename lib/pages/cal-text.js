// Server-made sentences (check warnings, prep notes) say "kcal"; everything the person reads says "cal".
const calText = s => String(s ?? '').replace(/\bkcal\b/g, 'cal');

module.exports = { calText };
