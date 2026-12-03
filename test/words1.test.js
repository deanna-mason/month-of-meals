// WORDS1: the prep time says it's hands-on (an upper estimate), the progress text during a review fix round, and
// the line saying which picked meals were kept.
const test = require('node:test');
const assert = require('node:assert/strict');
const { renderPrint, prepTimeText } = require('../lib/pages/print');
const pv = require('../public/plan-view');
const { startState } = require('./helpers/graph-fixtures');

test('prepTimeText: one line when it fits', () => {
  assert.deepEqual(prepTimeText('Week 1 Wednesday', 171, 'stovetop'), {
    head: 'Week 1 Wednesday · about 2 hours 51 minutes hands-on, less if you overlap steps · stovetop', under: null
  });
});

test('prepTimeText: too long for the header, "less if you overlap steps" goes under the title once', () => {
  assert.deepEqual(prepTimeText('Sunday before week 1', 50, 'oven first, then the stovetop while it roasts'), {
    head: 'Sunday before week 1 · about 50 minutes hands-on · oven first, then the stovetop while it roasts',
    under: 'Less if you overlap steps.'
  });
});

function prepView() {
  const { plan, targets, profile } = startState();
  const item = (id, minutes) => ({ id, kind: 'food', item: 'Chicken, thigh, raw', fdcId: 1, recipeId: null, rawGrams: 400, minutes, uses: [] });
  const session = { day: 3, label: 'Week 1 Wednesday', minutes: 171, groups: [{ method: 'stovetop', items: [item('a', 100), item('b', 71)] }] };
  return { plan, targets, profile, prep: { 0: { week: 0, sessions: [session], cookFresh: [] } }, shoppingList: null };
}

test('print prep page: the header says hands-on and less if you overlap; the group line says hands-on only', () => {
  const html = renderPrint(prepView(), { recipes: {}, foods: {}, sections: ['prep'] });
  assert.match(html, /<span class="wt">Week 1 Wednesday · about 2 hours 51 minutes hands-on, less if you overlap steps · stovetop<\/span>/);
  assert.match(html, /<span class="count">about 2 hours 51 minutes hands-on<\/span>/);
  assert.equal(html.match(/overlap steps/gi).length, 1);
});

test('replyWords: reading, then fixing once fix_week runs (and it stays fixing)', () => {
  assert.equal(pv.READING, 'Reading your reply…');
  assert.equal(pv.FIXING, 'Fixing what the change left short…');
  assert.equal(pv.replyWords(pv.READING, 'read_review'), pv.READING);
  assert.equal(pv.replyWords(pv.READING, 'check_week'), pv.READING);
  assert.equal(pv.replyWords(pv.READING, 'fix_week'), pv.FIXING);
  assert.equal(pv.replyWords(pv.FIXING, 'retrieve'), pv.FIXING);
  assert.equal(pv.replyWords(pv.FIXING, 'check_week'), pv.FIXING);
  // other busy words are left alone
  assert.equal(pv.replyWords('Updating the week…', 'fix_week'), 'Updating the week…');
  assert.equal(pv.replyWords(null, 'fix_week'), null);
});

test('keptLine: one kept meal, several, and none', () => {
  const rows = [
    { node: 'you', decision: 'swap Mon dinner' },
    { node: 'read_review', decision: 'w1-lunch-1: more fish | kept Mon dinner: you picked it' }
  ];
  assert.equal(pv.keptLine(rows), 'Kept Mon dinner: you picked it.');
  rows.push({ node: 'fix_week', decision: 'try 1: w1-lunch-1 repick | kept Mon dinner: you picked it | kept Wed lunch: you picked it' });
  assert.equal(pv.keptLine(rows), 'Kept Mon dinner and Wed lunch: you picked them.');
  rows.push({ node: 'fix_week', decision: 'try 2: kept Thu+Fri lunch: you picked it' });
  assert.equal(pv.keptLine(rows), 'Kept Mon dinner, Wed lunch and Thu+Fri lunch: you picked them.');
  assert.equal(pv.keptLine([{ node: 'read_review', decision: 'approve' }]), null);
  assert.equal(pv.keptLine([]), null);
});

test('keptLine: meals kept because you asked for them say so apart', () => {
  const rows = [{ node: 'fix_week', decision: 'try 1: kept Mon dinner: you picked it | kept Tue lunch: you asked for it' }];
  assert.equal(pv.keptLine(rows), 'Kept Mon dinner: you picked it. Kept Tue lunch: you asked for it.');
  // a "kept" from some other node isn't one of these
  assert.equal(pv.keptLine([{ node: 'you', decision: 'kept Mon dinner: you picked it' }]), null);
});

test('fake planner: fixRound makes a typed change go on to fix_week, with kept notes the page reads', async () => {
  const { Command } = require('@langchain/langgraph');
  const { makeFakePlanner } = require('./helpers/fake-planner');
  const month = require('./fixtures/plan-month.json');
  const ID = '33333333-3333-4333-8333-333333333333';
  const fake = makeFakePlanner({ saved: { ...month, plan: { weeks: month.plan.weeks.slice(0, 1) } } });
  fake.set({ askChange: true, fixRound: true });
  const events = [];
  const send = (event, data) => events.push({ event, data });
  await fake.run(ID, { profile: { ...month.profile, weeks: 1 } }, send);
  const from = events.length;
  await fake.run(ID, new Command({ resume: { text: 'A lighter lunch on Wednesday, please.' } }), send);
  const steps = events.slice(from).filter(e => e.event === 'step').map(e => e.data);
  const nodes = steps.map(s => s.node);
  assert.ok(nodes.indexOf('fix_week') > nodes.indexOf('read_review'), nodes.join());
  assert.ok(nodes.lastIndexOf('check_week') > nodes.indexOf('fix_week'), nodes.join());
  let busy = pv.READING;
  for (const n of nodes) busy = pv.replyWords(busy, n);
  assert.equal(busy, pv.FIXING);
  assert.match(pv.keptLine(steps), /^Kept .+ dinner: you picked it\.$/);
  assert.equal((await fake.status(ID)).waitingFor.kind, 'review');
});

test('keptLine reads the notes slot-calls.js really writes, and says "every day" in lower case', () => {
  const { checkReviewCalls, checkFixCalls } = require('../lib/plan/slot-calls');
  const picked = { type: 'recipe', recipeId: 'r1', title: 'Grilled Salmon', pickedBy: 'you', macros: { kcal: 500 } };
  const slots = [
    { id: 'w1-dinner-0', kind: 'dinner', days: ['Mon'], fill: picked },
    { id: 'w1-breakfast-0', kind: 'breakfast', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], fill: { ...picked, title: 'Oats' } },
    { id: 'w1-lunch-0', kind: 'lunch', days: ['Wed'], fill: { ...picked, pickedBy: undefined, title: 'Soba Salad' } }
  ];
  const review = checkReviewCalls([{ name: 'change_meals', id: 'c1', args: { changes: [{ slot: 'w1-dinner-0', ask: 'more fish' }, { slot: 'w1-lunch-0', ask: 'lighter' }] } }], slots, 'a lighter lunch');
  const fix = checkFixCalls([{ name: 'repick', id: 'c2', args: { slot: 'w1-breakfast-0', query: 'more protein' } }], slots, { 'w1-breakfast-0': 'picked it' });
  const rows = [
    { node: 'read_review', decision: ['change', ...review.notes].join(' | ') },
    { node: 'fix_week', decision: `try 1: ${fix.notes.join(' | ')}` }
  ];
  assert.equal(pv.keptLine(rows), 'Kept Mon dinner and every day breakfast: you picked them.');
  assert.equal(pv.keptLine(rows.slice(1)), 'Kept every day breakfast: you picked it.');
});
