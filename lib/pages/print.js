// The printable plan: a fridge page per week, shopping list, recipe cards and prep sheets as one HTML page for screen and
// letter paper (public/print.css). Plain functions from the saved plan to HTML; the print drops calories and grams.

const { DAYS, MEALS } = require('../plan/profile');
const { allSlots } = require('../plan/days');
const { countUnit, storeWeight } = require('../plan/shopping');
const { batchCards, daysText } = require('./cards');
const { cardSheets, cardNotes } = require('./card-pages');
const { shoppingSheets, shortFood, GENERIC } = require('./shop-pages');
const { orderedGroups } = require('./prep-order');
const { pagePictures, cardPicture, approvedArt } = require('./pictures');
const { calText } = require('./cal-text');
const { esc } = require('./html');
const { shortTitle, themeName } = require('../../public/display-title');
const KINDS = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };

// the plan's recipes, each once, in the order they're first eaten: id -> "R1", "R2", …
function recipeCodes(plan) {
  const codes = new Map();
  for (const { slot: s } of allSlots(plan)) {
    if (s.fill?.type === 'recipe' && !codes.has(s.fill.recipeId)) codes.set(s.fill.recipeId, `R${codes.size + 1}`);
  }
  return codes;
}

// ---------- the fridge page ----------

// A short food name from a USDA name: a group word first ("Nuts, almonds") gives way to the second part; a group naming
// the food's kind keeps it after ("Rice, white" -> "white rice"); else the first part ("Carrots, baby" -> "carrots").
const KIND_AFTER = /^(seeds|beans|peppers|squash|lettuce|rice|pasta|bread|yogurt|milk|cheese|onions|mushrooms|cabbage|oil|vinegar|beef|pork|lamb|turkey)$/i;
const GROUP_START = /^(cereals|snacks|candies|beverages|soups?|sweets|fast foods)\b/i;
function plainFood(name) {
  const [first = '', second] = String(name || '').replace(/\s*\(.*?\)/g, '').split(/,\s*/).map(p => p.trim()).filter(Boolean);
  let words = first.toLowerCase();
  if (second && (GENERIC.test(first) || GROUP_START.test(first))) {
    const what = second.split(/\s+(?:and|or|with)\b/)[0].split(/\s+/).slice(0, 2).join(' ');
    const stem = first.toLowerCase().replace(/s$/, '');
    words = KIND_AFTER.test(first) && !what.toLowerCase().includes(stem) ? `${what} ${first.toLowerCase()}` : what;
  }
  // never the same word twice in a row
  return words.split(/\s+/).filter((w, i, all) => i === 0 || w.toLowerCase() !== all[i - 1].toLowerCase()).join(' ');
}
const upperFirst = t => t.charAt(0).toUpperCase() + t.slice(1);

// a recipe's few words for a fridge cell: shortTitle in public/display-title.js, shared with the week grid

// a plate is named by its first two foods ("Chicken and apples"): the first alone said too little. The rest go on
// the detail line. Kept in step with week-view.js shortName (drift test).
function plateName(items) {
  const names = (items || []).slice(0, 2).map(i => plainFood(i?.name)).filter(Boolean);
  // the same food twice is said once ("Egg and eggs")
  if (names.length === 2 && names[0].replace(/s$/, '') === names[1].replace(/s$/, '')) names.pop();
  return upperFirst(names.join(' and '));
}

// the short name on a fridge cell, for any fill (code: a recipe's code, for a title that trims to nothing)
function shortDish(fill, code) {
  if (!fill) return '';
  if (fill.type === 'recipe') return shortTitle(fill.title) || code || 'Recipe';
  if (fill.type === 'plate') return plateName(fill.items);
  if (fill.type === 'food') return fill.name;
  return fill.label || 'Out';
}

// the small line under it: "R3 · 1.5 servings", "+ sweet potato, broccoli", "1.5 × 1 cup", "estimate"
function cellDetail(fill, codes) {
  if (fill.type === 'recipe') return `${codes.get(fill.recipeId)} · ${fill.portion} serving${fill.portion === 1 ? '' : 's'}`;
  if (fill.type === 'plate') return (fill.items || []).length > 2 ? `+ ${fill.items.slice(2).map(i => plainFood(i.name)).join(', ')}` : '';
  if (fill.type === 'food') return fill.servings === 1 ? fill.serving : `${fill.servings} × ${fill.serving}`;
  return 'estimate';
}

// a day's cell: the short name in bold and one detail line. A meal out says "Out", with its own label under it when
// it has one
const PLAIN_OUT = /^\s*(?:(?:breakfast|lunch|dinner|snack)\s+)?out\s*$/i;
function cell(slot, codes) {
  if (!slot.fill) return '<td><span class="dd">nothing planned</span></td>';
  if (slot.fill.type === 'out') {
    const label = slot.fill.label && !PLAIN_OUT.test(slot.fill.label) ? `<span class="dd">${esc(slot.fill.label)}</span>` : '';
    return `<td class="out"><b class="dish">Out</b>${label}</td>`;
  }
  const detail = cellDetail(slot.fill, codes);
  return `<td><b class="dish">${esc(shortDish(slot.fill, codes.get(slot.fill.recipeId)))}</b>${detail ? `<span class="dd">${esc(detail)}</span>` : ''}</td>`;
}

// one row per meal kind (snacks last); every day has its own cell, so a meal eaten Mon–Thu is written in each of the
// four. Two slots of a kind on the same day take a second row.
const ROW_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];
function gridRows(w, codes) {
  const rows = [];
  const kinds = [...ROW_ORDER.filter(k => MEALS.includes(k)), ...MEALS.filter(k => !ROW_ORDER.includes(k))];
  for (const kind of kinds) {
    const lanes = [];
    for (const slot of w.slots.filter(s => s.kind === kind)) {
      let lane = lanes.find(l => slot.days.every(d => !l.has(d)));
      if (!lane) lanes.push(lane = new Map());
      for (const d of slot.days) lane.set(d, slot);
    }
    lanes.forEach((lane, n) => {
      const cells = DAYS.map(d => (lane.has(d) ? cell(lane.get(d), codes) : '<td class="empty"></td>')).join('');
      const th = n === 0 ? `<th scope="row"${lanes.length > 1 ? ` rowspan="${lanes.length}"` : ''}>${KINDS[kind] || kind}</th>` : '';
      rows.push(`<tr>${th}${cells}</tr>`);
    });
  }
  return rows;
}

// the jobs of a prep day: "roast R1, R3; boil eggs (6 large)"
const VERBS = { grill: 'grill', oven: 'roast', stovetop: 'cook', counter: 'prep' };
// the food a prep row is about, for a store-unit amount instead of grams
const foodNamed = (foods, name) => Object.values(foods).find(f => f?.name === name);
// "eggs (5 large)": the name takes a plural for a count of more than one
const pluralName = (name, n) => (n > 1 && !/s$/i.test(name) ? `${name}${/o$/i.test(name) ? 'es' : 's'}` : name);
function prepJob(i, codes, foods) {
  return `${prepItem(i, codes, foods)}${i.freeze ? ' (freeze)' : ''}`;
}
function prepItem(i, codes, foods) {
  if (i.recipeId) return codes.get(i.recipeId) || shortTitle(i.item) || i.item;
  // the amount in store units; a row without raw grams just names the food
  const count = i.rawGrams > 0 ? countUnit(foodNamed(foods, i.item), i.rawGrams) : null;
  const amount = count || (i.rawGrams > 0 ? storeWeight(i.rawGrams) : null);
  const name = pluralName(plainFood(i.item), count ? parseInt(count, 10) : 1);
  return `${name}${amount ? ` (${amount})` : ''}`;
}
// session.day: 0 is the Sunday before the week, 1–7 Mon–Sun
const prepDay = s => (s.day === 0 ? 'Sun' : s.day === 7 ? 'This Sun' : DAYS[s.day - 1] || s.label);

function prepFooter(sheet, codes, foods) {
  if (!sheet) return '<p class="prepline muted">Prep comes after the week is approved.</p>';
  const sessions = sheet.sessions || [];
  if (sheet.error && !sessions.length) return `<p class="prepline muted">Prep couldn't be planned this week (${esc(calText(sheet.error))}): cook each meal fresh.</p>`;
  const note = sheet.note ? `<p class="prepline muted">${esc(calText(sheet.note))}</p>` : '';
  const lines = sessions.map(s => `<p class="prepline"><b>${esc(prepDay(s))}:</b> ${(s.groups || []).map(g => `${esc(VERBS[g.method] || g.method)} ${(g.items || []).map(i => esc(prepJob(i, codes, foods))).join(', ')}`).join('; ')}</p>`);
  const fresh = [...new Set((sheet.cookFresh || []).map(c => (c.recipeId ? codes.get(c.recipeId) || shortTitle(c.item) || 'Recipe' : plainFood(c.item))))];
  if (fresh.length) lines.push(`<p class="prepline"><b>Cook fresh:</b> ${fresh.map(esc).join(', ')}</p>`);
  return note + (lines.join('') || '<p class="prepline muted">Nothing to prep ahead this week.</p>');
}

// the week's dates under its title, from the plan's start date (a Monday) when it has one: "Mon 16 to Sun 22
// November"
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function weekDates(start, week) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(start || ''));
  if (!m) return '';
  const mon = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 7 * week));
  const sun = new Date(mon.getTime() + 6 * 864e5);
  const same = mon.getUTCMonth() === sun.getUTCMonth();
  return `Mon ${mon.getUTCDate()}${same ? '' : ` ${MONTHS[mon.getUTCMonth()]}`} to Sun ${sun.getUTCDate()} ${MONTHS[sun.getUTCMonth()]}`;
}

const picture = file => (file ? `<img class="pic" src="${esc(file)}" alt="">` : '');

function fridgePage(week, w, ctx) {
  const { prep, codes, foods, approved, pics, start } = ctx;
  const rows = gridRows(w, codes);
  const dates = weekDates(start, week);
  // "middle-eastern" -> "Middle Eastern"
  const themes = (w.themes || []).map(themeName).filter(Boolean);
  return `<article class="page fridge" id="week${week + 1}" data-week="${week + 1}">${picture(pics?.fridge[week])}
  <header class="wh"><h2>Week ${week + 1}${dates ? ` <small class="dates">${dates}</small>` : ''}${approved && !approved.includes(week) ? ' <em>draft: not approved yet</em>' : ''}${w.note ? ` <em>${esc(calText(w.note))}</em>` : ''}</h2>${themes.length ? `<span class="wt">${esc(themes.join(' · '))}</span>` : ''}</header>
  <table class="grid" style="--rows:${rows.length}"><thead><tr><td></td>${DAYS.map(d => `<th>${d}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('\n')}</tbody></table>
  <footer class="prep"><b class="tw">This week</b><div>${prepFooter(prep?.[week], codes, foods)}</div></footer>
</article>`;
}

// ---------- the prep pages: one per prep session ----------

const METHOD_NAMES = { oven: 'Oven', grill: 'Grill', 'slow-cooker': 'Slow cooker', 'pressure-cooker': 'Pressure cooker', stovetop: 'Stovetop', counter: 'Counter' };
const methodName = m => METHOD_NAMES[m] || upperFirst(String(m).replace(/-/g, ' '));
const PREP_VERBS = { grill: 'Grill', oven: 'Roast', 'slow-cooker': 'Slow-cook', 'pressure-cooker': 'Pressure-cook', stovetop: 'Cook', counter: 'Prep' };
const DAY_WORDS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// "Mon+Tue lunch" -> "lunch"; eatDays are full names ("Monday") and the line says "Mon"
const mealWord = dish => (String(dish || '').trim().split(/\s+/).at(-1) || '').toLowerCase();
const dayAbbr = d => { const a = String(d).slice(0, 3); return DAYS.includes(a) ? a : d; };

// "for Fri and Sat breakfast (2 meals)": built from each use's eat days and its slot label's meal word
function usedFor(uses) {
  return (uses || []).map(u => {
    const days = [...new Set((u.eatDays || []).map(dayAbbr))];
    const kind = mealWord(u.dish);
    const n = (u.eatDays || []).length;
    const known = days.length && days.every(d => DAYS.includes(d));
    const text = known ? daysText(days) : days.join(' and ');
    return `for ${[text, MEALS.includes(kind) ? kind : ''].filter(Boolean).join(' ')} (${n} meal${n === 1 ? '' : 's'})`;
  }).join('; ');
}

const jobName = (i, codes, foods) => (i.recipeId ? shortTitle(i.item) || i.item : prepItem(i, codes, foods));

function prepJobRow(i, method, codes, foods) {
  const what = jobName(i, codes, foods);
  const card = i.recipeId && codes.get(i.recipeId) ? `, recipe card ${esc(codes.get(i.recipeId))}` : '';
  const forText = usedFor(i.uses);
  return `<li><label><input type="checkbox"> <span class="job"><b>${esc(PREP_VERBS[method] || upperFirst(method))} ${esc(what)}</b>${card}${forText ? `<span class="w">${esc(forText)}</span>` : ''}${i.note ? `<span class="w">${esc(i.note)}</span>` : ''}</span>${i.freeze ? ' <span class="tag">freeze</span>' : ''}</label></li>`;
}

// 110 -> "about 1 hour 50 minutes", 45 -> "about 45 minutes", 60 -> "about 1 hour"
function aboutTime(minutes) {
  const m = Math.round(minutes || 0);
  const h = Math.floor(m / 60);
  const r = m % 60;
  const parts = [h ? `${h} hour${h === 1 ? '' : 's'}` : '', r || !h ? `${r} minute${r === 1 ? '' : 's'}` : ''].filter(Boolean);
  return `about ${parts.join(' ')}`;
}

// A session's time adds up each dish's hands-on minutes, so it runs high when steps overlap. The header says so on
// one line when it fits (about 95 characters at its size); else "less if you overlap" goes under the title.
const HEADER_FITS = 95;
function prepTimeText(label, minutes, order) {
  const time = `${aboutTime(minutes)} hands-on`;
  const full = [label, `${time}, less if you overlap steps`, order].filter(Boolean).join(' · ');
  if (full.length <= HEADER_FITS) return { head: full, under: null };
  return { head: [label, time, order].filter(Boolean).join(' · '), under: 'Less if you overlap steps.' };
}

function prepPage(session, week, n, sheet, ctx, last) {
  const { codes, foods, pics } = ctx;
  const groups = orderedGroups(session);
  const names = groups.map(g => methodName(g.method).toLowerCase());
  const order = names.includes('oven') && names.includes('stovetop') ? 'oven first, then the stovetop while it roasts' : names.join(', then ');
  const jobs = groups.flatMap(g => g.items || []);
  const thaw = jobs.filter(i => i.thaw);
  const freezing = jobs.filter(i => i.freeze);
  const secs = groups.map(g => {
    const mins = Math.round((g.items || []).reduce((t, i) => t + (i.minutes || 0), 0));
    return `<section class="prepsec"><header><h3>${esc(methodName(g.method))}</h3><span class="count">${aboutTime(mins)} hands-on</span></header><ul class="jobs">${(g.items || []).map(i => prepJobRow(i, g.method, codes, foods)).join('')}</ul></section>`;
  }).join('\n');
  const fresh = last ? [...new Set((sheet.cookFresh || []).map(c => (c.recipeId ? codes.get(c.recipeId) || shortTitle(c.item) || 'Recipe' : plainFood(c.item))))] : [];
  const day = session.day === 0 ? 'Sunday' : DAY_WORDS[session.day] || session.label;
  const time = prepTimeText(session.label, session.minutes, order);
  return `<article class="page prepday" id="prep-w${week + 1}-${n + 1}" data-week="${week + 1}">${picture(pics?.prep[`${week + 1}-${n + 1}`])}
  <header class="wh"><h2>Prep: ${esc(day)}</h2><span class="wt">${esc(time.head)}</span></header>
  ${time.under ? `<p class="prepline overlap">${esc(time.under)}</p>` : ''}
  ${sheet.note && n === 0 ? `<p class="prepline muted">${esc(calText(sheet.note))}</p>` : ''}
  ${secs}
  <aside class="box"><h3>Before you're done</h3><ul><li>Put each dish in its own container and label it with the dish and the day it is eaten.</li>${freezing.map(i => `<li>Label and freeze: ${esc(jobName(i, codes, foods))}.</li>`).join('')}</ul>
  ${thaw.length ? `<h3>Thaw reminders</h3><ul>${thaw.map(i => `<li>Thaw ${esc(i.recipeId ? jobName(i, codes, foods) : plainFood(i.item))} in the fridge ${esc(i.thaw)}.</li>`).join('')}</ul>` : ''}
  ${fresh.length ? `<h3>Cook fresh this week</h3><p>${fresh.map(esc).join(', ')}</p>` : ''}</aside>
</article>`;
}

// every ready week's sessions; a sheet with an error and no sessions gets one page saying so.
// Sheets still being planned ('waiting' / 'running') print nothing.
function prepPages(prep, ctx) {
  const pages = [];
  for (const [key, sheet] of Object.entries(prep || {}).sort((a, b) => a[0] - b[0])) {
    if (!sheet || typeof sheet !== 'object') continue;
    const week = Number(key);
    const sessions = sheet.sessions || [];
    if (!sessions.length) {
      if (sheet.error) pages.push(`<article class="page prepday" id="prep-w${week + 1}-1" data-week="${week + 1}"><header class="wh"><h2>Prep: week ${week + 1}</h2></header><p class="prepline">Prep couldn't be planned this week: cook each meal fresh.</p>${sheet.note ? `<p class="prepline muted">${esc(calText(sheet.note))}</p>` : ''}</article>`);
      continue;
    }
    sessions.forEach((s, n) => pages.push(prepPage(s, week, n, sheet, ctx, n === sessions.length - 1)));
  }
  return pages;
}

// ---------- the shopping list (laid out in lib/pages/shop-pages.js) ----------

function shoppingPages(sheets, pics) {
  return sheets.map((sh, k) => `<article class="page shopping" id="${sh.id}" data-week="${sh.week + 1}">${picture(pics?.shopping[k])}
  <header class="wh"><h2>${esc(sh.title)}</h2><span class="wt">${sh.more ? 'continued' : esc(sh.sub)}</span></header>
  <div class="shoplist">${sh.cols.map(c => `<div class="col">${c.join('\n')}</div>`).join('')}</div>
</article>`);
}

// ---------- the recipe cards (laid out in lib/pages/card-pages.js) ----------

// one card, or one page of a long card (part: which ingredients and steps it holds); notes under the columns are the
// keeps line and the salt note (taste line, "Serve with" and source are app-only)
function noteHtml(c) {
  const parts = cardNotes(c).map(([label, text]) => `<b>${label}:</b> ${esc(calText(text))}`);
  const src = sourceHtml(c);
  return parts.length || src ? `<div class="rnotes">${parts.length ? `<p class="rn">${parts.join(' ')}</p>` : ''}${src}</div>` : '';
}

// the source at the foot of a card: the site, or, when the steps look cut off, where to read the rest
function sourceHtml(c) {
  if (!c.source) return '';
  const text = c.stepsCutOff
    ? `The steps stop early in the source; see the full recipe at ${c.source.short}.`
    : `From ${c.source.site}`;
  return `<p class="rsrc">${esc(text)}</p>`;
}

function cardHtml(c, part, pictures) {
  const pic = pictures && (!part || part.part === 1) ? picture(cardPicture(c, pictures)) : '';
  const ingredients = part ? part.ingredients : c.ingredients;
  const steps = part ? part.instructions : c.instructions;
  const notes = !part || part.notes;
  const more = part && part.part > 1;
  const id = more ? '' : ` id="${c.code}-${c.slotId}"`;
  return `<section class="recipe${c.long ? ' long' : ''}"${id}>${pic}
  <h3 class="rtitle"><span class="rc">${esc(c.code)}</span> ${esc(c.title)}${more ? ' <small>continued</small>' : ''}</h3>
  ${more ? `<p class="rw">page ${part.part} of ${part.of}</p>` : `<p class="rw"><b>${esc(c.enoughFor)}</b>${c.minutes ? ` · about ${c.minutes} minutes` : ''} · week ${c.week}${part && part.of > 1 ? ` · page 1 of ${part.of}` : ''}</p>`}
  <div class="rcols"><div>${ingredients.length ? `<h4>Ingredients</h4><ul class="rl">${ingredients.map(i => `<li>${i.amount ? `<b>${esc(i.amount)}</b> ` : ''}${esc(i.name)}</li>`).join('')}</ul>` : ''}</div>
  <div>${steps.length || !part ? `<h4>Instructions</h4><ol class="rd"${part && part.start > 1 ? ` start="${part.start}"` : ''}>${steps.map(d => `<li>${esc(d)}</li>`).join('') || '<li class="muted">No directions saved for this recipe.</li>'}</ol>` : ''}</div></div>
  ${notes ? noteHtml(c) : ''}
</section>`;
}

// cards for each batch (a recipe slot), in eating order (plates, typed foods and meals out have none):
// two to a page with a cut line, a long card on its own page(s)
function recipeBook(cards, onlySlot, pictures) {
  const sheets = cardSheets(cards);
  if (!sheets.length) return [`<article class="page cards" id="recipes"><p class="muted">${onlySlot ? 'No recipe card for this meal.' : 'No recipes in this plan: every meal is a plate.'}</p></article>`];
  return sheets.map((sh, k) => {
    const id = k === 0 ? ' id="recipes"' : '';
    if (sh.half) return `<article class="page cards"${id}>${sh.half.map(c => cardHtml(c, null, pictures)).join('<div class="cut" aria-hidden="true"><span>✂</span></div>')}</article>`;
    return `<article class="page cards full"${id}>${cardHtml(sh.card, sh.part, pictures)}</article>`;
  });
}

// the sections the page can hold, in page order; the first three are what a plain print holds
const SECTIONS = ['fridge', 'shopping', 'recipes', 'prep'];
const DEFAULT_SECTIONS = ['fridge', 'shopping', 'recipes'];

// "fridge,prep" -> ['fridge', 'prep'] in page order; unknown names are ignored; nothing usable (or no list) -> the
// default
function parseSections(text) {
  if (text == null) return DEFAULT_SECTIONS;
  const asked = String(text).split(',').map(x => x.trim().toLowerCase());
  const chosen = SECTIONS.filter(x => asked.includes(x));
  return chosen.length ? chosen : DEFAULT_SECTIONS;
}

// saved: the saved plan; recipes: { id: doc }; foods: { fdcId: { name, group, portions } }; sections: parts to print;
// slot: only that card; pictures: false drops page pictures; pdf: add the "Save as PDF" line; art: drawings to pick from
function renderPrint(saved, { recipes = {}, foods = {}, title = 'Meal plan', sections = DEFAULT_SECTIONS, pictures = true, slot = null, pdf = false, art = null } = {}) {
  const { plan, prep, shoppingList } = saved;
  const codes = recipeCodes(plan);
  const has = name => sections.includes(name);
  const manifest = art || approvedArt();
  // shopping sheets are laid out once for both pages and pictures (shopping pictures come after the fridge and prep
  // ones, so leaving the list out changes no other page's picture)
  const sheets = has('shopping') ? shoppingSheets(shoppingList, foods) : [];
  const pics = pictures ? pagePictures(plan, prep, sheets, foods, manifest) : null;
  const ctx = { prep, codes, foods, approved: saved.approved, pics, start: saved.startDate || plan.startDate };
  const shopPages = has('shopping') ? shoppingPages(sheets, pics) : [];
  const prepList = has('prep') ? prepPages(prep, ctx) : [];
  const cards = has('recipes') ? batchCards(plan, codes, recipes, foods).filter(c => !slot || c.slotId === slot) : [];
  const pages = [
    ...(has('fridge') ? plan.weeks.map((w, i) => fridgePage(i, w, ctx)) : []),
    ...shopPages,
    ...(has('recipes') ? recipeBook(cards, slot, pictures && manifest) : []),
    ...prepList
  ];
  const links = [...(has('fridge') ? plan.weeks.map((_, i) => `<a href="#week${i + 1}">Wk ${i + 1}</a>`) : []),
    ...(shopPages.length ? ['<a href="#shopping">Shopping</a>'] : []),
    ...(has('recipes') ? ['<a href="#recipes">Recipes</a>'] : []),
    ...(prepList.length ? [`<a href="#${prepList[0].match(/id="([^"]+)"/)[1]}">Prep</a>`] : [])];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="/art/dishes/yogurt-bowl.webp">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amatic+SC:wght@700&family=Karla:wght@400;700&display=swap">
<link rel="stylesheet" href="/print.css">
</head><body>
<header class="bar"><h1>${esc(title)} <em>${plan.weeks.length} week${plan.weeks.length === 1 ? '' : 's'}</em></h1><nav>
${links.join('')}
<button type="button" onclick="window.print()">Print</button></nav>${pdf ? '<p class="pdfhint">Choose Save as PDF as the destination, then Save.</p>' : ''}</header>
<main class="sheet">
${pages.join('\n')}
</main></body></html>`;
}

// how many sheets of paper each section is, from the same layouts the pages are printed with: a fridge page per
// week; the shopping sheets (none until every week is approved); the recipe card pages; a page per prep session
function printSummary(saved, { recipes = {}, foods = {} } = {}) {
  const { plan, prep, shoppingList } = saved;
  const cards = batchCards(plan, recipeCodes(plan), recipes, foods);
  const sheets = Object.values(prep || {}).filter(x => x && typeof x === 'object');
  return {
    fridge: plan.weeks.length,
    shopping: shoppingSheets(shoppingList, foods).length,
    recipes: cardSheets(cards).length,
    prep: sheets.reduce((t, x) => t + ((x.sessions || []).length || (x.error ? 1 : 0)), 0)
  };
}

module.exports = { renderPrint, printSummary, parseSections, shortFood, shortDish, plainFood, recipeCodes, prepTimeText };
