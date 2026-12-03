const test = require('node:test');
const assert = require('node:assert/strict');
const { totalMinutes, handsOnMinutes, keepsFromMakeAhead } = require('../../lib/prep/recipe-facts');

test('totalMinutes: the first time given, before any comma or "plus …" wait', () => {
  assert.equal(totalMinutes('About 1 hour 15 minutes, mostly hands-on; one pot'), 75);
  assert.equal(totalMinutes('About 2 hrs, 45 min hands-on; one Dutch oven'), 120);
  assert.equal(totalMinutes('About 1 hour plus 6+ hours brining; mostly hands-off'), 60);
  assert.equal(totalMinutes('About 2.5 hours with chilling, 1 hour hands-on'), 150);
  assert.equal(totalMinutes('About 3h30 plus overnight soak'), 210);
  assert.equal(totalMinutes('Overnight marinade; drying needs a dehydrator'), null);
  assert.equal(totalMinutes('About 1½ hours; one pot'), 90);
});

test('handsOnMinutes: the number when given; otherwise a share of the total by how hands-on it says it is', () => {
  assert.equal(handsOnMinutes('About 30 min; 10 min hands-on; one sheet pan'), 10);
  assert.equal(handsOnMinutes('35 minutes; 20 hands-on; one pot'), 20);
  assert.equal(handsOnMinutes('About 2.5 hours with chilling, 1 hour hands-on, several dishes'), 60);
  assert.equal(handsOnMinutes('About 2+ weeks fermenting, 15 minutes hands-on; no cooking.'), 15);
  assert.equal(handsOnMinutes('About 3 hours, 1 hour 15 minutes hands-on'), 75);
  assert.equal(handsOnMinutes('About 1½ hours, mostly hands-off'), 23);
  assert.equal(handsOnMinutes('15 minutes, all hands-on, one bowl'), 15);
  assert.equal(handsOnMinutes('About 25 minutes, all active; quick grill'), 25);
  assert.equal(handsOnMinutes('10 minutes, no cooking, one bowl'), 10);
  assert.equal(handsOnMinutes('About 1 hour 15 minutes, mostly hands-on; one pot'), 56);
  assert.equal(handsOnMinutes('About 1 hour, mostly hands-off baking'), 15);
  assert.equal(handsOnMinutes('About 45 minutes, sauce can be made ahead; one pan'), 23);
  assert.equal(handsOnMinutes('Restaurant recipe; multiple components'), 30);
  assert.equal(handsOnMinutes(undefined), 30);
});

test('keepsFromMakeAhead: fridge days, whether it freezes and for how long', () => {
  assert.deepEqual(keepsFromMakeAhead('Keeps 4 days and reheats well; freezes 2 months.'), { fridgeDays: 4, freezes: true, freezerDays: 60 });
  assert.deepEqual(keepsFromMakeAhead('Fridge 5 days, freezes well 3 months; reheats well.'), { fridgeDays: 5, freezes: true, freezerDays: 90 });
  assert.deepEqual(keepsFromMakeAhead('Keeps 1 week refrigerated; shake before using.'), { fridgeDays: 7, freezes: null, freezerDays: null });
  assert.deepEqual(keepsFromMakeAhead('Keep 5 days at room temperature. Do not freeze.'), { fridgeDays: 5, freezes: false, freezerDays: null });
  assert.deepEqual(keepsFromMakeAhead('Keeps 4 days in the fridge. Freezing can make it grainy.'), { fridgeDays: 4, freezes: false, freezerDays: null });
  assert.deepEqual(keepsFromMakeAhead('Best within 2 days as cucumbers soften. Not freezable.'), { fridgeDays: 2, freezes: false, freezerDays: null });
  assert.equal(keepsFromMakeAhead('Best fresh; the crust goes soft.').fridgeDays, 0);
  assert.equal(keepsFromMakeAhead("The dressed salad doesn't keep.").fridgeDays, 0);
  assert.equal(keepsFromMakeAhead('Keeps several weeks in the fridge.').fridgeDays, 14);
  assert.deepEqual(keepsFromMakeAhead(''), { fridgeDays: null, freezes: null, freezerDays: null });
  // the many ways of saying "don't freeze it", and one that only means part of it
  for (const t of ['Not ideal frozen.', 'Freezing not recommended.', 'Not freezer-friendly.', 'Not great frozen; the sauce splits.', 'Avoid freezing.']) assert.equal(keepsFromMakeAhead(t).freezes, false, t);
  assert.equal(keepsFromMakeAhead('Freezes OK but not the dressing.').freezes, true);
});
