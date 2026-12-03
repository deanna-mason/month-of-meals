// The step list and the "More details" footer (public/app/steps.js), shared by the six optional steps.
const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../public/app/steps.js');
const fakeStore = () => {
  const went = [];
  const emitted = [];
  return { went, emitted, go: id => went.push(id), emit: (e, d) => emitted.push([e, d]) };
};

test('detailFooter: Back, Make my plan outlined, Next: <step> filled', async () => {
  const { detailFooter } = await load();
  const store = fakeStore();
  const f = detailFooter('avoid', store);
  assert.equal(f.back.label, '‹ Back');
  assert.deepEqual(f.others.map(o => o.label), ['Make my plan']);
  assert.equal(f.primary.label, 'Next: Foods you have');
  f.back.onClick();
  f.primary.onClick();
  f.others[0].onClick();
  assert.deepEqual(store.went, ['ready', 'have', 'build']);
});

test('detailFooter: on the last step Make my plan is the filled one', async () => {
  const { detailFooter } = await load();
  const store = fakeStore();
  const f = detailFooter('health', store);
  assert.deepEqual(f.others || [], []);
  assert.equal(f.primary.label, 'Make my plan');
  f.back.onClick();
  assert.deepEqual(store.went, ['taste']);
});

test('detailFooter: edit mode saves and rebuilds instead (never Make my plan)', async () => {
  const { detailFooter } = await load();
  for (const step of ['avoid', 'taste', 'health']) {
    const store = fakeStore();
    const f = detailFooter(step, store, { editing: true });
    assert.equal(f.primary.label, 'Save and rebuild the weeks you haven\'t approved');
    assert.ok(![...(f.others || []), f.primary].some(b => b.label === 'Make my plan'), step);
    f.primary.onClick();
    assert.deepEqual(store.emitted, [['save-settings', step]]);
  }
  const f = detailFooter('avoid', fakeStore(), { editing: true });
  assert.deepEqual(f.others.map(o => o.label), ['Next: Foods you have']);
});

test('detailFooter: edit mode comes from store.editing, and the first step\'s Back goes back to the plan', async () => {
  const { detailFooter } = await load();
  const store = { ...fakeStore(), editing: { from: 'review-2' }, back: 0, backToPlan() { this.back++; } };
  const f = detailFooter('avoid', store);
  assert.equal(f.primary.label, 'Save and rebuild the weeks you haven\'t approved');
  assert.equal(f.back.label, '‹ Back to your plan');
  f.back.onClick();
  assert.equal(store.back, 1);
  const g = detailFooter('taste', store);
  assert.equal(g.back.label, '‹ Back');
  g.back.onClick();
  assert.deepEqual(store.went, ['cooking']);
});
