// The order a prep session's jobs are printed in: the oven first (it takes longest), the stovetop while it roasts.

const METHOD_ORDER = ['oven', 'grill', 'slow-cooker', 'pressure-cooker', 'stovetop', 'counter'];
const methodRank = m => (METHOD_ORDER.includes(m) ? METHOD_ORDER.indexOf(m) : METHOD_ORDER.length);
const orderedGroups = session => (session.groups || []).filter(g => (g.items || []).length).sort((a, b) => methodRank(a.method) - methodRank(b.method));

module.exports = { orderedGroups, methodRank };
