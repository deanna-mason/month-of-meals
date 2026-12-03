// fill_block may make many tool calls in one reply. Code makes it exactly one usable call per slot.
const { ToolMessage } = require('@langchain/core/messages');
const { searchRecipesTool, buildPlateTool, repickTool, changeMealsTool } = require('./tools');
const { slotLabel } = require('./days');
const { shortTitle } = require('../../public/display-title');

const SLOT_TOOLS = ['search_recipes', 'build_plate'];
const FIX_TOOLS = ['repick', 'build_plate'];
// the model's args are checked against the tool's own schema before anything uses them
const SCHEMAS = Object.fromEntries([searchRecipesTool, buildPlateTool, repickTool].map(t => [t.name, t.schema]));

// The model may name a slot by id ("w1-lunch-2") or by kind ("lunch"), but a kind only when exactly one slot of it
// is listed. A fixed slot doesn't count: "dinner" next to Sat's dinner out is the dinner the planner fills.
function slotFor(slots, name, byKind) {
  const byId = slots.find(s => s.id === name);
  if (byId || !byKind) return byId;
  const ofKind = slots.filter(s => !s.fixed && s.kind === String(name || '').toLowerCase().trim());
  return ofKind.length === 1 ? ofKind[0] : undefined;
}

// The first usable call per slot, keyed by slot id; the rest are skipped with a reason.
function onePerSlot(toolCalls, slots, tools, byKind) {
  const bySlot = new Map();
  const skipped = {};
  const notes = [];
  const skip = (call, why) => { skipped[call.id] = why; notes.push(`${call.name} ${call.args?.slot ?? ''}: ${why}`.replace(/\s+:/, ':')); };
  for (const call of toolCalls || []) {
    if (!tools.includes(call.name)) { skip(call, 'not a slot tool'); continue; }
    const parsed = SCHEMAS[call.name].safeParse(call.args ?? {});
    if (!parsed.success) { skip(call, `bad arguments (${parsed.error.issues.map(i => i.path.join('.') || 'args').join(', ')})`); continue; }
    const slot = slotFor(slots, call.args?.slot, byKind);
    if (!slot) { skip(call, 'no such slot'); continue; }
    if (slot.kind === 'snack') { skip(call, 'the snack is built by code'); continue; }
    // a fixed meal is the person's ("Sat dinner out"); the planner never changes it
    if (slot.fixed) { skip(call, 'a fixed meal'); continue; }
    if (bySlot.has(slot.id)) { skip(call, 'this slot already has a call'); continue; }
    bySlot.set(slot.id, { ...call, args: { ...parsed.data, slot: slot.id } });
  }
  return { bySlot, skipped, notes };
}

// For fill_block: the model may make many calls, code keeps one usable call per non-snack slot; a skipped slot gets
// a search in its own theme. -> { calls, skipped: { [callId]: why }, notes }
function checkSlotCalls(toolCalls, slots) {
  const { bySlot, skipped, notes } = onePerSlot(toolCalls, slots, SLOT_TOOLS, true);
  const calls = [];
  for (const slot of slots) {
    if (slot.kind === 'snack' || slot.fixed) continue;
    if (bySlot.has(slot.id)) { calls.push(bySlot.get(slot.id)); continue; }
    const query = [slot.theme, slot.kind].filter(Boolean).join(' ');
    calls.push({ name: 'search_recipes', args: { slot: slot.id, query }, id: `auto-${slot.id}`, type: 'tool_call' });
    notes.push(`${slot.id}: no call, searched "${query}"`);
  }
  return { calls, skipped, notes };
}

// For fix_week (repick / build_plate). slots are the whole week's, where "lunch" is several slots, so only ids
// count. Slots it left alone keep what they have. kept: { slotId: why } meals the reviewer chose, never changed.
function checkFixCalls(toolCalls, slots, kept = {}) {
  const { bySlot, skipped, notes } = onePerSlot(toolCalls, slots, FIX_TOOLS, false);
  for (const [id, call] of bySlot) {
    if (!kept[id]) continue;
    bySlot.delete(id);
    const why = `kept ${slotLabel(slots.find(s => s.id === id))}: you ${kept[id]}`;
    skipped[call.id] = why;
    notes.push(why);
  }
  return { calls: [...bySlot.values()], skipped, notes };
}

// words that say nothing about which dish it is
const PLAIN_WORDS = new Set(['with', 'and', 'the', 'from', 'easy', 'best', 'quick', 'simple', 'healthy', 'style', 'recipe', 'meal', 'meals', 'homemade', 'classic', 'perfect', 'favorite']);
const wordsOf = text => String(text || '').toLowerCase().match(/[a-z]+/g) || [];
const oneOf = w => w.replace(/s$/, '');
const DAY_NAMES = { Mon: 'monday', Tue: 'tuesday', Wed: 'wednesday', Thu: 'thursday', Fri: 'friday', Sat: 'saturday', Sun: 'sunday' };

// Does the reply name the slot's meal? Any case: the dish's short name, or all of its main words ("the pork chop"
// names "Pork Chops"; "more pork" doesn't), or one of its days with its kind ("Mon dinner", "Monday's dinner").
function namesMeal(reply, slot) {
  const fill = slot?.fill;
  if (!fill || !reply) return false;
  const said = new Set(wordsOf(reply).map(oneOf));
  const name = fill.type === 'recipe' ? shortTitle(fill.title) || fill.title : fill.type === 'plate' ? fill.items.map(i => i.name).join(' ') : fill.name || fill.label;
  const phrase = String(name || '').toLowerCase().trim();
  if (phrase && String(reply).toLowerCase().includes(phrase)) return true;
  const main = wordsOf(name).filter(w => w.length > 2 && !PLAIN_WORDS.has(w));
  if (main.length && main.every(w => said.has(oneOf(w)))) return true;
  const day = (slot.days || []).some(d => said.has(d.toLowerCase()) || said.has(DAY_NAMES[d]));
  return day && said.has(slot.kind);
}

// For read_review on one week's slots. -> { decision: 'approve' | 'change' | 'unclear', changes: [{ slot, ask }],
// notes }. A change beats an approval in the same reply. A meal the reviewer picked ("Use this") is changed only
// when the reply names that meal.
function checkReviewCalls(toolCalls, slots, reply = '') {
  const notes = [];
  const bySlot = new Map();
  let approved = false;
  let kept = 0;
  for (const call of toolCalls || []) {
    if (call.name === 'approve_week') { approved = true; continue; }
    if (call.name !== 'change_meals') { notes.push(`${call.name}: not a review tool`); continue; }
    const parsed = changeMealsTool.schema.safeParse(call.args ?? {});
    if (!parsed.success) { notes.push(`change_meals: bad arguments (${parsed.error.issues.map(i => i.path.join('.') || 'args').join(', ')})`); continue; }
    for (const change of parsed.data.changes) {
      // ids only: "lunch" is several slots in a week
      const slot = slots.find(s => s.id === change.slot);
      if (!slot) { notes.push(`${change.slot}: no such slot this week`); continue; }
      if (slot.kind === 'snack') { notes.push(`${slot.id}: the snack is built by code`); continue; }
      if (slot.fixed) { notes.push(`${slot.id}: a fixed meal`); continue; }
      if (bySlot.has(slot.id)) { notes.push(`${slot.id}: already changing`); continue; }
      if (slot.fill?.pickedBy === 'you' && !namesMeal(reply, slot)) { kept++; notes.push(`kept ${slotLabel(slot)}: you picked it`); continue; }
      bySlot.set(slot.id, { slot: slot.id, ask: change.ask, cuisine: change.cuisine || null });
    }
  }
  const changes = [...bySlot.values()];
  // a change wanted only on the reviewer's own picks is never read as an approval: they are asked again
  const decision = changes.length ? 'change' : approved && !kept ? 'approve' : 'unclear';
  return { decision, changes, notes };
}

// Every call the model made gets an answer, or the next model call fails. results: { [callId]: string | object }
// Pass the AIMessage's own tool_calls, not checkSlotCalls' calls: the "auto-" calls were never made by the model.
function toolMessagesFor(toolCalls, results = {}) {
  return (toolCalls || []).map(call => {
    const r = Object.hasOwn(results, call.id) ? results[call.id] : 'ok';
    return new ToolMessage({ tool_call_id: call.id, name: call.name, content: typeof r === 'string' ? r : JSON.stringify(r) });
  });
}

module.exports = { checkSlotCalls, checkFixCalls, checkReviewCalls, toolMessagesFor };
