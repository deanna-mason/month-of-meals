// The "Make a new plan?" modal, the app's only pop-up (it guards the step that closes a plan). A real <dialog>: Tab
// stays inside, Esc is Go back, focus returns to the opener.
import { h } from './dom.js';

const TEXT = 'This plan will close. If you want to keep it, go back and print or save it as a PDF first.';
let open = null;

// opener: the button or link that opened it; onConfirm: called after "Make a new plan" (may be async: the button
// waits for it). Returns a function that closes the box (a step's cleanup calls it).
export function askNewPlan({ opener, onConfirm }) {
  if (open) return open.close;
  const make = h('button', { type: 'button', class: 'btn outline' }, 'Make a new plan');
  const back = h('button', { type: 'button', class: 'btn primary' }, 'Go back');
  const box = h('dialog', { class: 'new-plan-box', 'aria-modal': 'true', 'aria-labelledby': 'new-plan-title', 'aria-describedby': 'new-plan-text' },
    h('h2', { id: 'new-plan-title', class: 'hand' }, 'Make a new plan?'),
    h('p', { id: 'new-plan-text' }, TEXT),
    h('div', { class: 'dialog-actions' }, make, back));

  // focus goes back to the opener only when the box closes without making a plan (a new plan draws Targets)
  function close({ refocus = true } = {}) {
    if (open?.box !== box) return;
    open = null;
    document.documentElement.classList.remove('dialog-open');
    if (box.open) box.close();
    box.remove();
    if (refocus && opener?.isConnected) opener.focus();
  }

  back.addEventListener('click', () => close());
  // Esc: the browser's cancel, taken over so it closes the same way as Go back
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
    if (event.key !== 'Tab') return;
    const first = make;
    const last = back;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    else if (!box.contains(document.activeElement)) { event.preventDefault(); back.focus(); }
  });
  make.addEventListener('click', async () => {
    make.disabled = true;
    back.disabled = true;
    make.textContent = 'Closing this plan…';
    // a new plan draws Targets (nothing to give the focus back to); if it fails, the box closes as Go back does
    try {
      await onConfirm();
      close({ refocus: false });
    } catch (error) {
      console.error(error);
      close();
    }
  });

  document.body.append(box);
  open = { box, close: () => close() };
  // the page behind stays where it is (a modal makes it inert, but a wheel or swipe would still scroll it)
  document.documentElement.classList.add('dialog-open');
  box.showModal();
  back.focus();
  return open.close;
}
