// Templates page: drag a template by the grip on its left (⠿) to put it somewhere else in the list,
// for Texts and for Emails. The grip also moves with the arrow keys. The new order is what the
// lead's template menu and Preview Email show, and it syncs like the rest of your templates.
// While one is dragged, the others slide out of its way; let go, and it settles into its place.
// attach(list, onReorder): list holds .card[data-id] cards; onReorder(ids) gets the new order.
(() => {
  'use strict';
  if (globalThis.FlyTplReorder) return;
  const STYLE = `
    .flx-reorder .card[data-id] { position: relative; }
    .flx-grip { position: absolute; left: -30px; top: 50%; transform: translateY(-50%); width: 22px; height: 34px; display: flex; align-items: center; justify-content: center;
      border-radius: 6px; color: var(--faint, #9aa3ab); cursor: grab; font: 700 15px/1 Arial, Helvetica, sans-serif; user-select: none; touch-action: none; opacity: .55; }
    .flx-reorder .card[data-id]:hover .flx-grip, .flx-grip:focus-visible { opacity: 1; }
    .flx-grip:hover { background: var(--line-soft, rgba(0,0,0,.06)); color: var(--text, #263749); }
    .flx-grip:focus-visible { outline: 2px solid var(--accent, #335b4e); }
    .flx-reorder.flx-dragging { cursor: grabbing; }
    .flx-reorder .card.flx-drag { opacity: .85; box-shadow: 0 8px 24px rgba(0,0,0,.18); position: relative; z-index: 2; }
    .flx-reorder.flx-dragging .card[data-id] { transition: none; }`;

  function style() {
    if (document.getElementById('flx-reorder-style')) return;
    const css = document.createElement('style');
    css.id = 'flx-reorder-style';
    css.textContent = STYLE;
    document.head.append(css);
  }
  const cardsOf = (list) => [...list.querySelectorAll(':scope > .card[data-id]')];
  const idsOf = (list) => cardsOf(list).map((card) => card.dataset.id);

  function attach(list, onReorder) {
    style();
    list.classList.add('flx-reorder');
    const cards = cardsOf(list);
    if (cards.length < 2) {
      for (const card of cards) card.querySelector(':scope > .flx-grip')?.remove();
      return;
    }
    cards.forEach((card, index) => {
      if (card.querySelector(':scope > .flx-grip')) return;
      const grip = document.createElement('span');
      grip.className = 'flx-grip';
      grip.textContent = '⠿';
      grip.tabIndex = 0;
      grip.setAttribute('role', 'button');
      grip.title = 'Drag to move this template (or use the arrow keys)';
      grip.setAttribute('aria-label', `Move template ${index + 1} of ${cards.length}`);
      grip.addEventListener('pointerdown', (event) => drag(event, list, card, onReorder));
      grip.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const before = idsOf(list);
        const at = before.indexOf(card.dataset.id);
        const to = at + (event.key === 'ArrowUp' ? -1 : 1);
        if (to < 0 || to >= before.length) return;
        const after = before.slice();
        after.splice(to, 0, after.splice(at, 1)[0]);
        onReorder(after, card.dataset.id);
      });
      card.prepend(grip);
    });
  }

  function drag(event, list, card, onReorder) {
    if (event.button !== 0) return;
    event.preventDefault();
    const grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);
    const before = idsOf(list).join();
    const M = globalThis.FlyMotion; // fle-motion.js
    // Where a card belongs right now, whatever is still sliding (offsetTop doesn't see moves).
    const top = (el) => list.getBoundingClientRect().top + (el.offsetParent === list ? el.offsetTop + list.clientTop : el.offsetTop - list.offsetTop);
    const startY = event.clientY;
    const startTop = card.getBoundingClientRect().top;
    list.classList.add('flx-dragging');
    card.classList.add('flx-drag');
    const move = (e) => {
      // The card follows the pointer; it changes places when its middle passes another card's middle.
      const want = startTop + (e.clientY - startY);
      const height = card.offsetHeight;
      for (const other of cardsOf(list)) {
        if (other === card) continue;
        const at = top(other);
        const middle = at + other.offsetHeight / 2;
        const mine = top(card);
        const up = want + height / 2 < middle && mine > at;
        const down = want + height / 2 > middle && mine < at;
        if (!up && !down) continue;
        const was = other.getBoundingClientRect().top; // on screen, maybe halfway through a slide
        if (up) other.before(card);
        else other.after(card);
        if (M) M.slide(other, was - top(other));
        break;
      }
      card.style.transform = `translateY(${Math.round(want - top(card))}px)`;
    };
    const end = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      list.classList.remove('flx-dragging');
      card.classList.remove('flx-drag');
      const was = card.getBoundingClientRect().top;
      card.style.transform = '';
      if (M) M.slide(card, was - top(card));
      const after = idsOf(list);
      if (after.join() !== before) onReorder(after, null);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  }
  globalThis.FlyTplReorder = Object.freeze({ attach });
})();
