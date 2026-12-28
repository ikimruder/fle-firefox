// FLE's animations in one place: quick off the mark, then a soft landing, about 0.2 s (Evan's curve,
// faster than on his Mac apps because people use FLE all day). Rules:
//  - the page is already in its final state when a move starts, so a click never waits for one;
//  - only how things are drawn moves (translate, scale, opacity, clip), never the layout;
//  - people who switched on "reduce motion" get a short fade at most;
//  - without this file everything still works, just without the movement.
(() => {
  'use strict';
  if (globalThis.FlyMotion || typeof document === 'undefined') return;
  const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
  const MS = 200;
  const OUT_MS = 100;
  const calm = () => {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_error) {
      return false;
    }
  };

  function play(el, frames, options) {
    try {
      return el && el.animate ? el.animate(frames, Object.assign({ duration: MS, easing: EASE }, options)) : null;
    } catch (_error) {
      return null;
    }
  }

  // Something that comes up (a note, the Undo bar): from a little below, fading in.
  const leaving = new WeakMap(); // element → { timer, move }
  function stay(el) {
    const now = leaving.get(el);
    if (!now) return false;
    clearTimeout(now.timer);
    if (now.move) now.move.cancel();
    leaving.delete(el);
    return true;
  }
  function rise(el, y = 8, options) {
    stay(el);
    return play(el, calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, translate: `0 ${y}px` }, { opacity: 1, translate: '0 0' }], options);
  }
  // …and goes: a short fade, then done() takes it away. Shown again meanwhile (rise/stay): it stays.
  function leave(el, done) {
    if (!el || leaving.has(el)) return;
    const move = play(el, [calm() ? { opacity: 0 } : { opacity: 0, translate: '0 6px' }], { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' });
    const timer = setTimeout(() => {
      leaving.delete(el);
      done();
      if (move) move.cancel();
    }, OUT_MS);
    leaving.set(el, { timer, move });
  }

  const near = (r) => r.bottom > -200 && r.top < window.innerHeight + 200;

  // items(): Map of key → element, asked before and after change(). Whatever changed place slides there
  // from where it was on screen (also halfway through another move). Returns the new ones.
  function flip(items, change) {
    if (calm()) {
      change();
      return [];
    }
    const before = new Map();
    for (const [key, el] of items()) before.set(key, el.getBoundingClientRect());
    change();
    const added = [];
    for (const [key, el] of items()) {
      const was = before.get(key);
      if (!was) {
        added.push(el);
        continue;
      }
      const is = el.getBoundingClientRect();
      const dy = was.top - is.top;
      if (Math.abs(dy) >= 1 && (near(was) || near(is))) slide(el, dy);
    }
    return added;
  }
  // A filter over rows: what stays slides together, what comes back fades in. rows(): Map of key → row (all).
  function filter(rows, change) {
    const seen = () => new Map([...rows()].filter(([, el]) => el.getClientRects().length));
    for (const el of flip(seen, change)) play(el, [{ opacity: 0 }, { opacity: 1 }]);
  }
  function slide(el, dy) {
    return calm() ? null : play(el, [{ translate: `0 ${Math.round(dy)}px` }, { translate: '0 0' }]);
  }

  // A window that grows out of the button that opened it.
  function grow(el, from) {
    if (calm()) return play(el, [{ opacity: 0 }, { opacity: 1 }]);
    const r = el.getBoundingClientRect();
    const b = from && from.getClientRects().length ? from.getBoundingClientRect() : null;
    if (b) el.style.transformOrigin = `${Math.round(b.left + b.width / 2 - r.left)}px ${Math.round(b.top + b.height / 2 - r.top)}px`;
    return play(el, [{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }]);
  }

  // A card that opens or closes in a list: its lower edge and everything under it slide together.
  function fold(card, change) {
    if (calm() || !card.isConnected || !card.getClientRects().length) {
      change();
      return;
    }
    const parts = [card];
    for (let el = card.nextElementSibling; el; el = el.nextElementSibling) parts.push(el);
    for (let el = card.parentElement.nextElementSibling; el; el = el.nextElementSibling) parts.push(el);
    const map = new Map(parts.map((el) => [el, el]));
    const was = card.getBoundingClientRect().height;
    for (const old of card.querySelectorAll(':scope > .flx-fold')) old.remove();
    flip(() => map, change);
    const is = card.getBoundingClientRect().height;
    const less = Math.round(Math.abs(is - was));
    if (less < 2) return;
    if (is > was) {
      play(card, [{ clipPath: `inset(-4px -44px ${less}px -44px)` }, { clipPath: 'inset(-4px -44px 0px -44px)' }]);
      return;
    }
    // Closing: the open card's empty shape shrinks up behind the one-line row.
    const shape = document.createElement('span');
    shape.className = 'flx-fold';
    shape.setAttribute('aria-hidden', 'true');
    shape.style.cssText = `position:absolute;z-index:-1;left:-1px;right:-1px;top:-1px;height:${Math.round(was)}px;box-sizing:border-box;border:1px solid var(--line,#e3e6ea);border-radius:12px;background:var(--card,#fff);pointer-events:none`;
    card.style.isolation = 'isolate';
    card.append(shape);
    play(shape, [{ clipPath: 'inset(0 0 0px 0 round 12px)', opacity: 1 }, { clipPath: `inset(0 0 ${less}px 0 round 12px)`, opacity: 0 }], { fill: 'forwards' });
    setTimeout(() => {
      shape.remove();
      if (!card.querySelector(':scope > .flx-fold')) card.style.isolation = '';
    }, MS);
  }

  globalThis.FlyMotion = Object.freeze({ EASE, MS, OUT_MS, calm, play, rise, stay, leave, flip, filter, slide, grow, fold });
})();
