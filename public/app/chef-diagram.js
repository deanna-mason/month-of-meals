// The Chef's diagram: the dish drawing with up to 4 labels on leader lines; hover, tap or focus explodes it into its
// ingredient drawings (reduced motion: a still layout). chefDiagram({ slot, fill, manifest }) -> element, or null.
import { h } from './dom.js';

const ingredientArt = window.ingredientArt;
const dishArt = window.dishArt;

// the art list, fetched once for the page (the browser caches it; the Build screen reads the same file)
let manifest = null;
export const manifestReady = fetch('/art/manifest.json')
  .then(r => (r.ok ? r.json() : null)).then(m => { manifest = m; return m; }).catch(() => null);
export const artManifest = () => manifest;

const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
// one short pen line from beside the word to its end on the food: level, or slanting in when the word stepped
// up or down (shift, px). The box is drawn from the line's end upward or downward by |shift|.
const LEAD_W = 22;
function leader(side, shift) {
  const h = Math.abs(shift) + 2;
  const svg = svgEl('svg', { class: `cd-lead cd-${side}`, viewBox: `0 0 ${LEAD_W} ${h}`, width: LEAD_W, height: h });
  const wordY = shift < 0 ? 1 : h - 1;
  const endY = shift < 0 ? h - 1 : 1;
  const [wordX, endX] = side === 'l' ? [0, LEAD_W] : [LEAD_W, 0];
  svg.append(svgEl('line', { x1: wordX, y1: wordY, x2: endX, y2: endY }));
  svg.style.top = `calc(var(--end) + ${Math.min(shift, 0) - 1}px)`;
  return svg;
}

// The empty plate under the exploded dish. The approved plate-empty.webp is really a bowl of parfait, so the plate case
// draws a plain plate here (a 3/4-view ellipse in the drawings' navy). To use the drawing instead, set this to false.
const DRAWN_PLATE = true;
function drawnPlate() {
  const svg = svgEl('svg', { class: 'cd-under cd-drawn-plate', viewBox: '0 0 124 124', width: 124, height: 124, 'aria-hidden': 'true' });
  svg.append(
    svgEl('ellipse', { class: 'cd-plate-shadow', cx: 62, cy: 99, rx: 57, ry: 19 }),
    svgEl('ellipse', { class: 'cd-plate-rim', cx: 62, cy: 94, rx: 60, ry: 22 }),
    svgEl('ellipse', { class: 'cd-plate-well', cx: 62, cy: 94, rx: 48, ry: 15 }));
  return svg;
}

// a word wider than its side of the stage ("PUMPKIN") is set smaller, so the stage's edge doesn't cut it off
function fitWords(stage) {
  for (const word of stage.querySelectorAll('.cd-label .cd-word')) {
    word.style.fontSize = '';
    word.style.overflowWrap = '';
    for (let px = 19; word.scrollWidth > word.clientWidth + 1 && px >= 13; px--) word.style.fontSize = `${px}px`;
    if (word.scrollWidth > word.clientWidth + 1) word.style.overflowWrap = 'anywhere';
  }
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const canHover = () => window.matchMedia?.('(hover: hover)').matches;

export function chefDiagram({ slot, fill, manifest: m = manifest }) {
  if (!m || !fill || fill.type === 'out') return null;
  const items = ingredientArt.forFill(fill, m);
  if (!items.length) return null;
  const dish = dishArt.dishFor(slot.kind, fill);
  const under = ingredientArt.plateOrBowl(dish, fill.title);
  const art = name => m.dishes.find(d => d.name === name) || {};
  const layout = ingredientArt.diagramLayout(items.length, art(dish));
  const { labels, spots } = layout;
  const pad = name => m.ingredients.find(i => i.name === name)?.padBottom || 0;
  const named = items.filter(i => i.name !== 'spices').concat(items.filter(i => i.name === 'spices')).slice(0, labels.length);

  // a flat drawing (a plate seen from the side: much blank space above) is wide for its food: cd-flat gives it a
  // bigger size by leaving the labels a narrower gutter
  const flat = (art(dish).padTop || 0) >= 0.3;
  const stage = h('span', { class: `cd-stage${flat ? ' cd-flat' : ''}`, 'aria-hidden': 'true', style: `--mid:${layout.mid};--fh:${layout.food.h};--fw:${layout.food.w}` },
    under === 'plate-empty' && DRAWN_PLATE ? drawnPlate()
      : h('img', { class: 'cd-under', src: dishArt.src(under), alt: '', width: 124, height: 124, decoding: 'async' }),
    h('img', { class: 'cd-dish', src: dishArt.src(dish), alt: '', width: 150, height: 150, decoding: 'async' }),
    // a label: its line ends `at` down the dish drawing (in the middle of the food); the word sits on its side,
    // `shift` px above or below that end
    labels.map(({ side, at, shift }, i) => h('span', { class: 'cd-label', style: `--at:${at}` },
      leader(side, shift),
      h('span', { class: `cd-word hand cd-${side}`, style: `top:calc(var(--end) + ${shift}px)` }, named[i].label))),
    items.map((it, i) => h('span', {
      class: 'cd-item', style: `--x:${spots[i].x}%;--y:${spots[i].y}%;--i:${i};--pad:${pad(it.name)}`, 'data-last': i === items.length - 1 ? '' : null
    },
    h('img', { src: it.file, alt: '', width: 50, height: 50, loading: 'lazy' }),
    h('span', { class: 'cd-word hand' }, it.label))));

  // measured once laid out, and again when the panel's width changes (a phone turned)
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitWords(stage)).observe(stage);

  const el = h('button', {
    type: 'button', class: 'chef-diagram',
    'aria-label': `What's in it: ${items.map(i => i.label).join(', ')}`
  }, stage);

  // full motion: one play at a time, to its end. Reduced motion: the exploded layout while hovered or focused, and
  // on a touch screen a tap turns it on and off (a tap also sends a mouseenter and a focus: those are skipped)
  const play = from => {
    if (reduced()) {
      el.classList.remove('playing');
      if (canHover()) el.classList.add('open');
      else if (from === 'click') el.classList.toggle('open');
      return;
    }
    if (!el.classList.contains('playing')) el.classList.add('playing');
  };
  const rest = () => el.classList.remove('open');
  // done when the last drawing is back (or its animation was cut off, e.g. reduced motion turned on mid-play)
  const done = e => { if (e.target.matches?.('.cd-item[data-last]')) el.classList.remove('playing'); };
  stage.addEventListener('animationend', done);
  stage.addEventListener('animationcancel', done);
  el.addEventListener('mouseenter', () => play('hover'));
  el.addEventListener('mouseleave', () => { if (canHover() && document.activeElement !== el) rest(); });
  el.addEventListener('focus', () => play('focus'));
  el.addEventListener('blur', rest);
  el.addEventListener('click', () => play('click'));

  const hint = h('p', { class: 'cd-hint' }, canHover() ? 'Hover over the dish to see what\'s in it' : 'Tap the dish to see what\'s in it');
  return h('figure', { class: 'cd' }, el, hint);
}
