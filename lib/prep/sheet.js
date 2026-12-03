// Accepted batches -> the week's prep sheet: sessions by prep day, grouped by method.
const { dayWord } = require('./check');

function buildSheet({ week, accepted, cookFresh, unplanned, components }) {
  const byId = Object.fromEntries(components.map(c => [c.id, c]));
  const sessions = [];
  for (const batch of [...accepted].sort((a, b) => a.day - b.day)) {
    let session = sessions.find(s => s.day === batch.day);
    if (!session) sessions.push(session = { day: batch.day, label: batch.day === 0 ? `Sunday before week ${week + 1}` : `Week ${week + 1} ${dayWord(batch.day)}`, minutes: 0, groups: [] });
    let group = session.groups.find(g => g.method === batch.method);
    if (!group) session.groups.push(group = { method: batch.method, rawGrams: 0, items: [], reasons: [] });

    for (const id of batch.componentIds) {
      const c = byId[id];
      const freeze = batch.frozenIds.includes(id);
      // the same food cooked the same way is ONE job ("roast the chicken once"), used in several meals
      let row = c.kind === 'food' ? group.items.find(i => i.kind === 'food' && i.item === c.item && i.freeze === freeze) : null;
      if (!row) {
        row = { id, kind: c.kind, item: c.item, recipeId: c.recipeId ?? null, servings: c.servings ?? null, rawGrams: 0, minutes: 0, freeze, thaw: null, uses: [] };
        group.items.push(row);
      }
      if (c.note) row.note = c.note;
      row.rawGrams += c.rawGrams;
      row.minutes += c.handsOn;
      row.uses.push({ id, dish: c.dish, eatDays: c.eatDays.map(dayWord) });
      if (freeze) row.thaw = dayWord(Math.min(...c.eatDays) - 1) === 'the Sunday before' ? 'Sunday night' : `${dayWord(Math.min(...c.eatDays) - 1)} night`;
      group.rawGrams += c.rawGrams;
      session.minutes += c.handsOn;
    }
    if (batch.reason) group.reasons.push(batch.reason);
  }
  for (const s of sessions) s.groups.sort((a, b) => a.method.localeCompare(b.method));
  // anything the planner didn't get to is cooked fresh too, so nothing drops off the sheet
  const notPlanned = unplanned.map(id => ({ componentId: id, reason: 'Not planned ahead: the planner stopped before it got to this one.' }));
  return {
    week,
    sessions,
    cookFresh: [...cookFresh, ...notPlanned].map(f => ({ ...byId[f.componentId], reason: f.reason }))
  };
}

module.exports = { buildSheet };
