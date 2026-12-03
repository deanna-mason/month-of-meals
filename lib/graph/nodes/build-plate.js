// build_plate (code): every plate the model asked for, sized to its slot from USDA numbers.
// While the week is being built, this is the part's last step, so it moves on to the next part.
const { findSlot } = require('../../plan/month');
const { buildPlate, resolveFoods } = require('../../plan/plate');
const { allergyFilter } = require('../../plan/allergens');
const { dishKey, dislikedKeys, profileFor } = require('../../plan/dislikes');
const { getDeps } = require('../deps');
const { traceRow } = require('../helpers');

async function buildPlateNode(state, config) {
  const plan = structuredClone(state.plan);
  const plates = state.plates || [];
  const done = [];
  if (plates.length) {
    const { searchFoods, getFoods } = getDeps();
    const resolved = await Promise.all(plates.map(p => resolveFoods(p.foods.map(f => f.name), searchFoods)));
    const foods = await getFoods(resolved.flat().map(r => r.fdcId).filter(id => id != null));
    const hits = allergyFilter(state.profile);
    // a plate the person didn't like (the same foods) never goes back in, even when the model asks for it
    const disliked = dislikedKeys(profileFor(state.profile, getDeps().dislikes, config?.configurable?.thread_id));
    plates.forEach((p, i) => {
      const { slot } = findSlot(plan, p.slotId);
      const items = resolved[i].map((r, n) => ({ fdcId: r.fdcId, name: r.name, grams: p.foods[n].grams }));
      const plate = buildPlate(items, slot.budget, foods, { hits });
      if (plate.items.length && disliked.has(dishKey(plate))) {
        done.push(`${p.slotId}: ${plate.items.map(x => x.name).join(' + ')} left out (you didn't like it)`);
        return;
      }
      // a plate with nothing left on it keeps the slot as it was (check_week reports an empty one)
      if (plate.items.length) slot.fill = plate;
      done.push(`${p.slotId}: ${plate.items.length ? plate.items.map(x => `${x.grams} g ${x.name}`).join(' + ') : 'nothing usable'}${plate.warnings.length ? ` (${plate.warnings.join('; ')})` : ''}`);
    });
  }
  const update = { plan, plates: [], trace: [traceRow('build_plate', done.length ? done.join(' | ') : 'no plates')] };
  if (state.mode === 'build') update.part = state.part + 1;
  return update;
}

module.exports = { buildPlateNode };
