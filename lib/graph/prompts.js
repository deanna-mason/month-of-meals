// The words each LLM node sends. Each returns [SystemMessage, HumanMessage] built from state.
const { SystemMessage, HumanMessage } = require('@langchain/core/messages');
const { PARTS, weekSlots, slotLabel, dayLabel } = require('../plan/days');
const { outLabel } = require('../plan/profile');
const { keptSlots } = require('./helpers');

const list = xs => (xs?.length ? xs.join(', ') : 'none');

function aboutPerson(profile, targets) {
  const lean = profile.moreOf?.length || profile.lessOf?.length ? `More of: ${list(profile.moreOf)}. Less of: ${list(profile.lessOf)}.` : null;
  return [
    `Goal: ${profile.about?.goal || 'keep'} weight. Day targets: ${targets.kcal} kcal, ${targets.protein} g protein.`,
    `Likes: ${list(profile.likes)}. Dislikes: ${list(profile.dislikes)}. Allergies: ${list(profile.allergies)}.`,
    `Cuisines they enjoy: ${list(profile.cuisines)}. Foods they want included: ${list((profile.foodsToInclude || []).map(f => f.text))}.`,
    profile.avoidCuisines?.length ? `Cuisines they don't want: ${list(profile.avoidCuisines)}.` : null,
    lean
  ].filter(Boolean).join('\n');
}

// what a filled slot is, in one line (a typed food: "Oikos Triple Zero (1 × 1 cup)")
const fillText = fill => (!fill ? 'empty' : fill.type === 'plate' ? `plate: ${fill.items.map(i => i.name).join(' + ')}` : fill.type === 'out' ? fill.label : fill.type === 'food' ? `${fill.name} (${fill.servings} × ${fill.serving})` : fill.title);

// the week's fixed meals, context only: "Fixed: Sat dinner out (650 kcal, estimate)", "Fixed: Mon–Fri Oikos Triple
// Zero (100 kcal, your numbers)". Only the default label ("Dinner out") is lowercased; a typed label stays as typed
const fixedName = s => (s.fill.type === 'food' ? s.fill.name : s.fill.label === outLabel(s.kind) ? s.fill.label.toLowerCase() : fillText(s.fill));
const fixedLines = w => weekSlots(w).filter(s => s.fixed)
  .map(s => `Fixed: ${dayLabel(s.days)} ${fixedName(s)} (${Math.round(s.fill.macros.kcal)} kcal${s.fill.estimate ? ', estimate' : s.fill.typed ? ', your numbers' : ''})`);
const fixedBlock = w => { const lines = fixedLines(w); return lines.length ? `Meals the person set themselves (not yours to fill or change):\n${lines.join('\n')}` : null; };

function draftWeekPrompt({ profile, targets, plan, week }) {
  const earlier = plan.weeks.slice(0, week).map(w => `Week ${w.index + 1}: themes ${list(w.themes?.filter(Boolean))}; anchors ${list(w.anchors.map(a => a.name))}`);
  const anchors = profile.shortList ? 'Pick 3 fresh, perishable anchor ingredients that several of the week\'s meals can share, so the shopping list stays short and less food goes to waste.' : 'Pick 3-4 fresh, perishable anchor ingredients that several of the week\'s meals can share, so less food goes to waste.';
  return [
    new SystemMessage(`You plan one week of a ${plan.weeks.length}-week meal plan. Call set_week_plan once. Pick four different cuisines, one per part of the week (Mon+Tue, Wed+Thu, Fri+Sat, Sun), that suit the person and differ from earlier weeks where you can. ${anchors}`),
    new HumanMessage([
      aboutPerson(profile, targets),
      // the pantry: foods to pick as anchors first, so they get used up
      profile.pantry?.length ? `Already in their kitchen (use first): ${list(profile.pantry.map(f => f.text))}.` : null,
      `Planning week ${week + 1}.`,
      earlier.length ? `Earlier weeks:\n${earlier.join('\n')}` : 'This is the first week.'
    ].filter(Boolean).join('\n\n'))
  ];
}

function fillBlockPrompt({ profile, targets, plan, week, part }) {
  const w = plan.weeks[week];
  const mine = weekSlots(w).filter(s => s.part === part && s.kind !== 'snack' && !s.fixed);
  const tag = s => ({ none: ' (no-cook)', little: ' (quick)' }[profile.effort?.[s.kind]] || '');
  const slots = mine.map(s => `- ${s.id} (${slotLabel(s)})${tag(s)}: about ${s.budget.kcal} kcal, ${s.budget.protein} g protein`);
  const noCook = mine.some(s => tag(s));
  const sofar = weekSlots(w).filter(s => s.part < part && s.fill && s.kind !== 'snack' && !s.fixed).map(s => `${slotLabel(s)}: ${fillText(s.fill)}`);
  return [
    new SystemMessage(`You fill one part of a week\'s meal plan. For every slot listed, call exactly one tool: search_recipes to find a cooked dish (describe it in plain words: main ingredient, flavor, technique), or build_plate for a simple meal of whole foods that needs no recipe. A slot is eaten on the days in brackets. Use the part\'s cuisine and the week\'s anchor ingredients where they fit. The snack is made for you; leave it out. Fixed meals are set by the person; leave them out too.${noCook ? ' A slot marked (no-cook) is a meal with no cooking: build_plate fits it best, or a recipe that is made ahead. A slot marked (quick) should take little hands-on time.' : ''}`),
    new HumanMessage([
      aboutPerson(profile, targets),
      `Part ${dayLabel(PARTS[part])}, cuisine: ${mine[0]?.theme ?? 'any'}. This week's anchors: ${list(w.anchors.map(a => a.name))}.`,
      sofar.length ? `Already planned this week:\n${sofar.join('\n')}` : null,
      fixedBlock(w),
      `Slots to fill:\n${slots.join('\n')}`
    ].filter(Boolean).join('\n\n'))
  ];
}

function fixWeekPrompt(state) {
  const { profile, targets, plan, week, problems } = state;
  const w = plan.weeks[week];
  // in the review, meals the person asked for or picked are marked, so the model leaves them
  const kept = keptSlots(state);
  const slots = weekSlots(w).filter(s => s.kind !== 'snack' && !s.fixed).map(s => `- ${s.id} (${slotLabel(s)}, ${s.theme ?? 'any'}): ${fillText(s.fill)}${s.fill?.macros ? `, ${s.fill.macros.kcal} kcal ${s.fill.macros.protein} g protein` : ''}${kept[s.id] ? ` (keep: the person ${kept[s.id]})` : ''}`);
  return [
    new SystemMessage('You fix problems in one week of a meal plan. Change as few meals as you can. For each meal to change, call repick with its slot id and a search aimed at the problem (e.g. "high-protein chicken salad" when a day is short on protein), or build_plate for a simple meal of whole foods. A problem about a whole day can be fixed by changing any meal on that day. Snacks are made for you; leave them out. Fixed meals are set by the person and can\'t change, but they count in their day. A meal marked keep was chosen by the person; leave it too.'),
    new HumanMessage([aboutPerson(profile, targets), `Problems:\n${problems.map(p => `- ${p.message}${p.slotId ? ` (${p.slotId})` : ''}`).join('\n')}`, `The week:\n${slots.join('\n')}`, fixedBlock(w)].filter(Boolean).join('\n\n'))
  ];
}

function reviewPrompt({ plan, week, reply }) {
  const w = plan.weeks[week];
  const slots = weekSlots(w).filter(s => s.kind !== 'snack' && !s.fixed).map(s => `- ${s.id} (${slotLabel(s)}): ${fillText(s.fill)}`);
  return [
    new SystemMessage('You read a person\'s reply about one week of their meal plan. If they are happy with the week, call approve_week. If they want meals changed, call change_meals once, with one entry per meal: its slot id from the list and what they want instead, in their words. A wish to change a whole day or a kind of meal ("lighter lunches", "no pasta on Friday") means one entry per matching slot. A wish for more of something ("more fish", "more vegetarian meals") means changing only a few meals, about 2-4 a week, where it fits naturally: prefer lunches and dinners, leave breakfasts alone unless the reply names them, and skip meals that already have it. If the reply is unclear, call no tool. Snacks are made for them; leave them out. Fixed meals are set in their preferences, not here; leave them out too.'),
    new HumanMessage([
      `Week ${week + 1}:\n${slots.join('\n')}`,
      fixedBlock(w),
      w.warnings?.length ? `Warnings shown to them: ${w.warnings.join('; ')}` : null,
      `Their reply: "${reply}"`
    ].filter(Boolean).join('\n\n'))
  ];
}

module.exports = { draftWeekPrompt, fillBlockPrompt, fixWeekPrompt, reviewPrompt, fillText };
