// pick_recipes (code + JEV): JEV picks one recipe per searched slot, and each pick fills its slot.

const { findSlot } = require('../../plan/month');
const { pickRecipes } = require('../../jev');
const { getDeps } = require('../deps');
const { slotsToPick, fillFromPick, traceRow } = require('../helpers');
const { slotLabel } = require('../../plan/days');

async function pickRecipesNode(state) {
  const { jev } = getDeps();
  const slots = slotsToPick(state.plan, state.requests, state.candidates);
  const { picks, notes, ms } = await pickRecipes(slots, { profile: state.profile, send: jev });

  const plan = structuredClone(state.plan);
  const done = [];
  // a change the review asked for that found nothing: the week says so (the meal stays)
  const weekNotes = [];
  for (const s of slots) {
    const fill = fillFromPick(picks[s.id]);
    //no pick: while building the slot stays empty; in a fix it keeps the meal it had
    if (fill) {
      findSlot(plan, s.id).slot.fill = fill;
      done.push(`${s.id}: ${fill.title} (${fill.pickedBy})`);
    } else {
      done.push(`${s.id}: nothing to pick`);
      const { slot } = findSlot(plan, s.id);
      if (state.mode === 'change' && slot.fill) weekNotes.push(`Nothing else fit for ${slotLabel(slot)}; it stays as it was`);
    }
  }

  // ms is 0 when JEV wasn't asked (every slot had one candidate or none)
  const decision = done.concat(notes, ms ? [`JEV ${ms} ms`] : []).join(' | ');
  return {
    plan,
    ...(weekNotes.length ? { notes: [...(state.notes || []), ...weekNotes] } : {}),
    trace: [traceRow('pick_recipes', decision)]
  };
}

module.exports = { pickRecipesNode };
