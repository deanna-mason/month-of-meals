// The prep planner's checking code: all arithmetic is here, never in the model. A batch must fall on a prep day and
// each prep day must fit the session time (OVER_TIME).

const KITCHEN = require('./kitchen.json').equipment;

// a day as the model gives it: 3, "3", "day 3", or a name ("Wednesday", "Sun"; Sunday is the prep day before the
// week)
const DAY_BY_NAME = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
function parseDay(day) {
  const n = Number(day);
  if (day !== null && day !== '' && Number.isFinite(n)) return n;
  const digits = String(day ?? '').match(/\d+/);
  if (digits) return Number(digits[0]);
  const name = String(day ?? '').toLowerCase().replace(/^the\s+/, '').trim().slice(0, 3);
  return DAY_BY_NAME[name] ?? NaN;
}

// ProposeBatch args -> a batch
function batchFromProposal(args = {}) {
  return {
    componentIds: [...new Set(args.component_ids || [])],
    day: parseDay(args.day),
    method: String(args.method || '').toLowerCase().trim(),
    frozenIds: [],
    keepAsIs: false,
    reason: args.reason || ''
  };
}

const DAY_WORDS = ['the Sunday before', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayWord = day => DAY_WORDS[day] ?? `day ${day}`;

function componentProblem(c, day, frozen) {
  const firstEaten = Math.min(...c.eatDays);
  const lastEaten = Math.max(...c.eatDays);
  const problem = (code, message) => ({ code, componentId: c.id, advisory: false, message });

  if (day > firstEaten) {
    return problem('COOK_AFTER_EAT', `${c.id} (${c.item}) is first eaten ${dayWord(firstEaten)}, before the cook day (${dayWord(day)}).`);
  }
  if (frozen && !c.freezes) {
    return problem('CANT_FREEZE', `${c.id} (${c.item}) does not freeze well, so it cannot be frozen.`);
  }
  const keeps = frozen ? c.freezerDays : c.keepDays;
  const age = lastEaten - day;
  if (age > keeps) {
    const how = frozen ? 'frozen' : 'in the fridge';
    const hint = !frozen && c.freezes ? ' It does freeze.' : '';
    return problem('TOO_OLD', `${c.id} (${c.item}) cooked ${dayWord(day)} is eaten ${dayWord(lastEaten)}, ${age} days later; it keeps ${keeps} days ${how}.${hint}`);
  }
  return null;
}

const minutesOn = (day, accepted, byId) => accepted.filter(b => b.day === day).flatMap(b => b.componentIds).reduce((s, id) => s + (byId[id]?.handsOn || 0), 0);

function checkBatch(batch, { components, unplanned, accepted = [], tries = 0, prepDays, sessionMinutes, kitchen = KITCHEN }) {
  const byId = Object.fromEntries(components.map(c => [c.id, c]));
  const problems = [];

  if (!batch.componentIds.length) {
    return [{ code: 'EMPTY_BATCH', componentId: null, advisory: false, message: 'The batch has no components in it.' }];
  }

  if (!prepDays.includes(batch.day)) {
    return [{ code: 'NOT_A_PREP_DAY', componentId: batch.componentIds[0], advisory: false, message: `Day ${batch.day} isn't a prep day. Cook on ${prepDays.map(d => `${d} (${dayWord(d)})`).join(' or ')}.` }];
  }

  const valid = [];
  for (const id of batch.componentIds) {
    const c = byId[id];
    if (!c) {
      problems.push({ code: 'UNKNOWN_COMPONENT', componentId: id, advisory: false, message: `${id} is not a component in this week. Use ids exactly as listed.` });
    } else if (!unplanned.includes(id)) {
      problems.push({ code: 'ALREADY_PLANNED', componentId: id, advisory: false, message: `${id} (${c.item}) is already planned.` });
    } else if (c.method !== batch.method) {
      problems.push({ code: 'WRONG_METHOD', componentId: id, advisory: false, message: `${id} (${c.item}) is cooked by ${c.method}, not ${batch.method || 'nothing'}. A batch uses one method.` });
    } else {
      valid.push(c);
      const p = componentProblem(c, batch.day, batch.frozenIds.includes(id));
      if (p) problems.push(p);
    }
  }

  const equipment = kitchen[batch.method];
  let used = 0;
  let capacity = Infinity;
  if (equipment && valid.length) {
    capacity = equipment.maxRawGramsPerLoad * equipment.maxLoads;
    const already = accepted.filter(b => b.day === batch.day && b.method === batch.method).flatMap(b => b.componentIds).map(id => byId[id]).filter(Boolean);
    used = [...valid, ...already].reduce((sum, c) => sum + c.rawGrams, 0);
    if (used > capacity) {
      const heaviest = valid.reduce((a, b) => (b.rawGrams > a.rawGrams ? b : a));
      problems.push({
        code: 'OVER_CAPACITY', componentId: heaviest.id, advisory: false,
        message: `${dayWord(batch.day)}'s ${batch.method} would hold ${Math.round(used)} g raw; the limit is ${capacity} g (${equipment.maxLoads} loads). The heaviest is ${heaviest.id} (${heaviest.item}).`
      });
    }
  }

  // time: the whole prep day, all methods, must fit one session
  let minutes = minutesOn(batch.day, accepted, byId) + valid.reduce((s, c) => s + c.handsOn, 0);
  if (valid.length && minutes > sessionMinutes) {
    const longest = valid.reduce((a, b) => (b.handsOn > a.handsOn ? b : a));
    problems.push({
      code: 'OVER_TIME', componentId: longest.id, advisory: false,
      message: `${dayWord(batch.day)} would take ${minutes} minutes hands-on; a prep session is ${sessionMinutes}. The longest is ${longest.id} (${longest.item}, ${longest.handsOn} min).`
    });
  }

  if (problems.length || tries > 0 || batch.keepAsIs) return problems;

  const mates = [];
  const freezeIds = [];
  for (const c of components) {
    if (!unplanned.includes(c.id) || batch.componentIds.includes(c.id) || c.method !== batch.method) continue;
    const fresh = !componentProblem(c, batch.day, false);
    const frozenOk = !fresh && !componentProblem(c, batch.day, true);
    if (!fresh && !frozenOk) continue;
    if (used + c.rawGrams > capacity || minutes + c.handsOn > sessionMinutes) continue;
    used += c.rawGrams;
    minutes += c.handsOn;
    mates.push(c);
    if (frozenOk) freezeIds.push(c.id);
  }
  if (mates.length) {
    const list = mates.map(c => `${c.id} (${c.item}, eaten ${c.eatDays.map(dayWord).join(' and ')}${freezeIds.includes(c.id) ? ', would need freezing' : ''})`).join('; ');
    problems.push({
      code: 'MISSED_BATCHMATE', componentId: batch.componentIds[0], advisory: true,
      mateIds: mates.map(c => c.id), freezeIds,
      message: `The ${batch.method} is on anyway ${dayWord(batch.day)}. These also use it and would fit in this batch and the session: ${list}.`
    });
  }
  return problems;
}

function applyRevision(batch, toolCall) {
  const args = toolCall.args || {};
  const next = { ...batch, componentIds: [...batch.componentIds], frozenIds: [...batch.frozenIds] };

  if (toolCall.name === 'SplitBatch') {
    next.componentIds = next.componentIds.filter(id => (args.keep_ids || []).includes(id));
  } else if (toolCall.name === 'FreezeSome') {
    next.frozenIds = [...new Set([...next.frozenIds, ...(args.freeze_ids || [])])];
  } else if (toolCall.name === 'MoveDay') {
    const day = parseDay(args.day);
    if (Number.isFinite(day)) next.day = day;
  } else if (toolCall.name === 'AddToBatch') {
    next.componentIds = [...new Set([...next.componentIds, ...(args.add_ids || [])])];
    next.frozenIds = [...new Set([...next.frozenIds, ...(args.freeze_ids || [])])];
  } else if (toolCall.name === 'KeepAsIs') {
    next.keepAsIs = true;
  }
  next.frozenIds = next.frozenIds.filter(id => next.componentIds.includes(id));
  return next;
}

// give_up's question: which ONE component is taken off the list, and why?
// Always answers with an id that is still unplanned, so every give-up makes progress.
function whichToCookFresh(state) {
  const problem = state.problems[0] || {};
  const batchIds = state.currentBatch ? state.currentBatch.componentIds : [];
  const componentId = [problem.componentId, ...batchIds, ...state.unplanned].find(id => state.unplanned.includes(id));
  const reason = `Still failing after ${state.tries} tries: ${problem.message || 'no usable batch'}`;
  return { componentId, reason };
}

module.exports = { batchFromProposal, checkBatch, componentProblem, applyRevision, whichToCookFresh, dayWord, parseDay };
