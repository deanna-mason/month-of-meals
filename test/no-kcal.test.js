// The unit a person reads is "cal", never "kcal": checked in the front end's string literals and HTML text (names
// and ${...} code skipped), and in what is served (GET / and the printed month plan).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../lib/app');
const { renderPrint } = require('../lib/pages/print');
const { makeFakePlanner } = require('./helpers/fake-planner');

const PUBLIC = path.join(__dirname, '..', 'public');
const KCAL = /\bkcal\b/i;

const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);

// The string literals of a JS file, comments skipped. Template literals give their text parts (not ${...}).
// A '/' starts a regex when the code before it can't end a value.
function stringLiterals(src) {
  const out = [];
  let i = 0;
  let last = ''; // last non-space code character
  const stack = []; // open template literals, each with its ${ brace depth
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2) + 2; if (i < 2) break; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out.push(src.slice(i + 1, j));
      i = j + 1; last = c; continue;
    }
    if (c === '`' || (c === '}' && stack.length && stack[stack.length - 1] === 0)) {
      if (c === '}') stack.pop();
      let j = i + 1;
      let text = '';
      while (j < src.length && src[j] !== '`' && !(src[j] === '$' && src[j + 1] === '{')) {
        if (src[j] === '\\') { text += src.slice(j, j + 2); j += 2; } else text += src[j++];
      }
      out.push(text);
      if (src[j] === '$') { stack.push(0); i = j + 2; last = '{'; } else { i = j + 1; last = '`'; }
      continue;
    }
    if (c === '/' && (!last || '(,=:[!&|?{};+-*%<>~^'.includes(last) || /\b(return|typeof|case)\s*$/.test(src.slice(Math.max(0, i - 8), i)))) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && (inClass || src[j] !== '/') && src[j] !== '\n') {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        j++;
      }
      i = j + 1; last = '/'; continue;
    }
    if (stack.length) {
      if (c === '{') stack[stack.length - 1]++;
      else if (c === '}') stack[stack.length - 1]--;
    }
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return out;
}

// a literal that is only a name or a key path ('kcal', 'macros.kcal', 'kcal_target') is code, not words
const isName = s => /^[\w$.-]+$/.test(s);

const htmlText = html => html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<[^>]*>/g, ' ');

test('stringLiterals: finds words in strings and templates, skips comments, ${...} code and regexes', () => {
  const src = "// kcal in a comment\nconst a = 'one kcal';\n/* kcal */ const b = `x ${f.kcal} y kcal`;\nconst r = /kcal/g; const c = \"cal\";";
  assert.deepEqual(stringLiterals(src), ['one kcal', 'x ', ' y kcal', 'cal']);
  assert.ok(isName('macros.kcal') && isName('kcal') && !isName('300 kcal'));
});

test('no kcal anywhere the user reads: front-end source (public/*.html, public/*.js, public/app/**)', () => {
  const files = [
    ...fs.readdirSync(PUBLIC).filter(f => /\.(html|js)$/.test(f)).map(f => path.join(PUBLIC, f)),
    ...walk(path.join(PUBLIC, 'app')).filter(f => f.endsWith('.js')),
  ];
  assert.ok(files.some(f => f.endsWith('index.html')), 'public/index.html is checked');
  const found = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const texts = file.endsWith('.html') ? [htmlText(src)] : stringLiterals(src).filter(s => !isName(s));
    for (const t of texts) if (KCAL.test(t)) found.push(`${path.relative(PUBLIC, file)}: ${t.trim().slice(0, 80)}`);
  }
  assert.deepEqual(found, []);
});

test('no kcal anywhere the user reads: the served page and the printed plan', async () => {
  const month = JSON.parse(JSON.stringify(require('./fixtures/plan-month.json')));
  assert.doesNotMatch(htmlText(renderPrint(month)), KCAL);
  const server = createApp({ searchFoods: async () => [], planner: makeFakePlanner({ saved: month }) }).listen(0);
  try {
    const res = await fetch(`http://localhost:${server.address().port}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /<nav id="sidebar"/, 'GET / is the stepped app');
    assert.doesNotMatch(htmlText(html), KCAL);
  } finally { server.close(); }
});
