// The footer every screen has: Back link left, outlined pills, one filled navy primary on the right.
// renderFooter(el, { back, others, primary, extra }); the primary submits the screen's form, so Enter works.
import { h } from './dom.js';

export function renderFooter(el, { back, others = [], primary, extra } = {}) {
  // nothing to show (the landing draws its own Next): no empty bar
  el.classList.toggle('empty', !back && !others.length && !extra && !(primary && !primary.inScreen));
  el.replaceChildren(
    h('div', { class: 'footer-inner' },
      back ? h('button', { type: 'button', class: 'link back', onclick: back.onClick }, back.label || '‹ Back') : h('span'),
      h('div', { class: 'footer-actions' },
        extra || null,
        others.map(o => h('button', { type: 'button', class: 'btn outline', onclick: o.onClick, disabled: !!o.disabled }, o.label)),
        // a screen that draws its own primary button (inScreen) still submits through it; the footer leaves it out
        primary && !primary.inScreen ? h('button', { type: 'submit', form: 'screen-form', class: 'btn primary', disabled: !!primary.disabled }, primary.label) : null)));
}
