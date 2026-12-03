// The shopping list on paper: the first trip (week 1 fresh, your foods, bought-once, pantry check), then a
// fresh-only list per week. Columns are filled here, not by the browser, so lists break pages at known places.

const { aisleOf, AISLES } = require('./aisles');
const { storeWeight } = require('../plan/shopping');

const { esc, num, items } = require('./html');
const { displayTitle } = require('../../public/display-title');
const S = require('./print-sizes');

const { shortFood, longFood, GENERIC } = require('./shop-food');
const { shopName } = require('../plan/shop-names');

const COLUMN = S.SHOP_COLUMN_PX;
const HEAD = S.SHOP_HEAD_PX;
const lines = (text, width) => Math.max(1, Math.ceil(String(text || '').length / width));
const subHeight = sub => (sub ? lines(sub, S.SHOP_SUB_CHARS) * S.SHOP_ROW_LINE_PX + S.SHOP_SUB_PAD_PX : 0);
const rowHeight = (name, note) => S.SHOP_ROW_PAD_PX + S.SHOP_ROW_LINE_PX * lines(name, S.SHOP_NAME_CHARS)
  + (note ? S.SHOP_NOTE_LINE_PX * lines(note, S.SHOP_NOTE_CHARS) : 0);


// a row: a checkbox, the name, the amount on the right, an optional note under it.
// food: what a page picture can come from (the row's name and food id)
const tick = (qty, name, note = '', food = null) => ({
  html: `<li><label><input type="checkbox"> <span class="n">${esc(name)}</span>${qty ? ` <span class="q">${esc(qty)}</span>` : ''}${note ? ` <i class="note">${esc(note)}</i>` : ''}</label></li>`,
  height: rowHeight(name, note), food
});
const section = (title, sub, rows, count = rows.length) => ({ title, sub, rows, count });

// the aisle sections of one week's fresh buys, in store order; "Other" only when something is in it
function aisleSections(rows, foods, row) {
  const by = new Map(AISLES.map(a => [a, []]));
  for (const r of rows) by.get(aisleOf(foods[r.fdcId] || { name: r.name }) || 'Other').push(r);
  return AISLES.filter(a => by.get(a).length).map(a => ({ ...section(a, '', by.get(a).map(row)), aisle: a }));
}

// the sections of every page of the list, before they are laid out: [{ week, id, title, sub, sections }]
function shoppingContent(list, foods = {}) {
  // no list until every week is approved: no page (the print screen says so beside its disabled row)
  if (!list) return [];
  const weeks = (list.weeks || []).map(w => w.fresh || []);
  const all = [...(list.monthly || []), ...(list.staples || []), ...weeks.flat()];
  // the row's plain name; a list saved before rows had one is named the same way from its USDA name
  const plain = r => r.shopName || shopName(foods[r.fdcId]?.name ? foods[r.fdcId] : { name: r.name });
  const ids = new Map();
  for (const r of all) ids.set(plain(r), new Set([...(ids.get(plain(r)) || []), r.fdcId]));
  const nameOf = r => (ids.get(plain(r)).size > 1 ? longFood(r.name) : plain(r));
  // store units ("3 large", "11 oz", "1 ¼ lb"); a list saved before they existed is worked out from its grams
  const row = r => tick(r.store || r.count || storeWeight(r.grams), nameOf(r), r.note, r);
  const typed = list.typed || [];
  const have = list.have || [];
  const check = (list.check || []).filter(c => String(c.name || '').trim());
  const weekSub = w => `bought the week it is eaten${list.counts?.[w] ? `; the week uses ${items(list.counts[w])} in all` : ''}`;
  const first = [
    ...(weeks.length ? [{ ...section('Week 1 fresh', weekSub(0), [], weeks[0].length), head: true, empty: !weeks[0].length }] : []),
    ...(weeks.length ? aisleSections(weeks[0], foods, row) : []),
    typed.length ? section('Your foods', 'in servings, as you buy them', typed.map(t => tick('', `${t.name}: ${t.servings} serving${t.servings === 1 ? '' : 's'} (${t.serving})`, t.weeks.map((n, w) => (n ? `Wk ${w + 1}: ${n}` : '')).filter(Boolean).join(', ')))) : null,
    section('Buy once, lasts the plan', 'bought once; keeps to its last use', (list.monthly || []).map(row)),
    section('Pantry: check first', 'oils, salt, dried spices: buy only what has run out', (list.staples || []).map(row)),
    have.length ? section('Already have: check it\'s there', '', have.map(h => tick('', h.name, `no need to buy${h.uses?.[0] ? `: ${h.uses[0]}` : ''}`))) : null,
    check.length ? section('Check the recipe', 'no amount given, or no USDA match: see the recipe', check.map(c => tick(c.grams ? `${num(c.grams)} g` : 'as listed', c.name, displayTitle(c.uses[0] || '')))) : null
  ].filter(Boolean);
  const pages = [{ week: 0, id: 'shopping', title: 'Shopping', sub: 'first trip: week 1 by aisle, then what lasts the plan', sections: first }];
  weeks.forEach((rows, w) => {
    if (w === 0 || !rows.length) return;
    pages.push({ week: w, id: `shopping-w${w + 1}`, title: `Week ${w + 1} fresh`, sub: weekSub(w), sections: aisleSections(rows, foods, row) });
  });
  return pages;
}


const headHtml = (s, more) => `<header><h3>${esc(s.title)}${more ? ' <span class="more">continued</span>' : ''}</h3>${more ? '' : `<span class="count">${items(s.count)}</span>`}</header>${!more && s.sub ? `<p class="sub">${esc(s.sub)}</p>` : ''}`;

// one content page's sections -> its printed sheets: [{ week, id, title, sub, more, cols: [[html]], foods }]
// (foods: the rows on the sheet with their aisle, for its picture)
function layOut(page) {
  const sheets = [];
  let sheet;
  let col;
  let room;
  const newSheet = () => {
    sheet = { week: page.week, id: sheets.length ? `${page.id}-${sheets.length + 1}` : page.id, title: page.title, sub: page.sub, more: sheets.length > 0, cols: [], foods: [] };
    sheets.push(sheet);
  };
  const newCol = () => {
    if (!sheet || sheet.cols.length === 2) newSheet();
    sheet.cols.push(col = []);
    room = COLUMN;
  };
  newCol();
  for (const s of page.sections) {
    const first = HEAD + subHeight(s.sub);
    const rows = s.rows.length ? s.rows : [{ html: '<li class="muted">Nothing to buy.</li>', height: 24 }];
    // the week's heading over its aisles: never alone at the foot of a column, it moves on with the first aisle
    if (s.head && !s.empty) {
      if (first + HEAD + 30 > room) newCol();
      col.push(`<section class="shop weekhead">${headHtml(s, false)}</section>`);
      room -= first;
      continue;
    }
    if (first + rows[0].height > room) newCol();
    let open = { more: false, rows: [] };
    room -= first;
    const close = () => col.push(`<section class="shop${s.head ? ' weekhead' : ''}">${headHtml(s, open.more)}<ul>${open.rows.join('')}</ul></section>`);
    for (const r of rows) {
      if (r.height > room && open.rows.length) {
        close();
        newCol();
        open = { more: true, rows: [] };
        room -= HEAD;
      }
      open.rows.push(r.html);
      if (r.food) sheet.foods.push({ ...r.food, aisle: s.aisle || null });
      room -= r.height;
    }
    close();
  }
  return sheets;
}

const shoppingSheets = (list, foods = {}) => shoppingContent(list, foods).flatMap(layOut);

module.exports = { shoppingSheets, shortFood, GENERIC };
