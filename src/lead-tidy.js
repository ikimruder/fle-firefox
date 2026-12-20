// Lead page: uses the empty space under the avatar. The status badge ("Assigned no PQ"…) and the
// client's name are drawn 14 px higher and the email 7 px higher; the phone row and everything
// below stay exactly where they are. It's only a nudge of how they're drawn (position: relative),
// so the CRM's layout doesn't change and the email is still clickable where it shows.
// FLE's own icons (the speaker on the name's line…) are placed again right after.
// Failsafes: only the badge right above the client's name and the email right under it; if anything
// doesn't move as expected, all of it is put back as it was.
(() => {
  'use strict';
  if (window.__flxLeadTidy) return;
  window.__flxLeadTidy = true;

  const LEAD = /^\/leads\/\d+\/?$/;
  const MARK = 'data-flx-nudge';
  const UP_TOP = 14; // badge and name
  const UP_EMAIL = 7;

  const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const textTop = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().top;
  };

  // The client's name: the text FLE's speaker icon reads (contact-links.js puts it on its row).
  function nameElement() {
    const row = document.querySelector('[data-flx-name-actions]');
    const name = row && clean(row.getAttribute('data-name'));
    if (!name) return null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('[data-flx-name-actions], [data-flx-phone-actions], [id^="flx-"]')) continue;
      if (clean(node.nodeValue) === name && parent.getClientRects().length) return parent;
    }
    return null;
  }

  // The badge right above the name: short text on its own coloured background, left-aligned with it.
  function badgeAbove(name) {
    const nameBox = name.getBoundingClientRect();
    let best = null;
    let scope = name.parentElement;
    for (let depth = 0; scope && depth < 3 && !best; depth += 1, scope = scope.parentElement) {
      for (const el of scope.querySelectorAll('span, div, p, small, a')) {
        if (el.contains(name) || el.closest('[id^="flx-"], [data-flx-name-actions], [data-flx-phone-actions]')) continue;
        const text = clean(el.textContent);
        if (!text || text.length > 30 || el.children.length > 1) continue;
        const bg = getComputedStyle(el).backgroundColor;
        if (!bg || bg === 'transparent' || /rgba\(\d+, \d+, \d+, 0\)/.test(bg)) continue;
        const box = el.getBoundingClientRect();
        if (!box.height || box.height > 32 || box.bottom > nameBox.top + 2 || nameBox.top - box.bottom > 30) continue;
        if (Math.abs(box.left - nameBox.left) > 30) continue;
        if (!best || box.bottom > best.getBoundingClientRect().bottom) best = el;
      }
    }
    return best;
  }

  // The email right under the name (contact-links.js marks it as a mailto: link).
  function emailUnder(name) {
    const nameBox = name.getBoundingClientRect();
    return [...document.querySelectorAll('[data-flx-contact^="mailto:"]')].find((el) => {
      const box = el.getBoundingClientRect();
      return box.height && box.top >= nameBox.bottom - 2 && box.top - nameBox.bottom < 30 && Math.abs(box.left - nameBox.left) < 30;
    }) || null;
  }

  // Does the element draw anything itself? Wrappers without a background (the avatar's box, a link
  // around the pencil) are often taller than what shows, so only painted things count.
  function painted(el) {
    if (/^(IMG|SVG|CANVAS|VIDEO|PICTURE)$/i.test(el.tagName)) return true;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return 0; const v = m[1].split(/[ ,/]+/).filter(Boolean); return v.length > 3 ? parseFloat(v[3]) : 1; };
    if (alpha(cs.backgroundColor) > 0 || cs.backgroundImage !== 'none') return true;
    return ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(cs[`border${side}Width`]) > 0 && alpha(cs[`border${side}Color`]) > 0);
  }

  // Would the badge, once higher, touch anything drawn above it (the avatar, the pencil, Custom email…)? 3 px of air.
  function overlaps(badge) {
    const b = badge.getBoundingClientRect();
    const card = badge.parentElement && badge.parentElement.parentElement;
    if (!card) return 'no card';
    for (const el of card.querySelectorAll('*')) {
      if (badge.contains(el) || el.contains(badge) || el.closest('[id^="flx-"], [data-flx-name-actions], [data-flx-phone-actions], [data-flx-nudge]')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.top >= b.top) continue; // only things above the badge
      if (r.left < b.right && r.right > b.left && r.bottom + 3 > b.top && painted(el)) return `touches ${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : ''}`;
    }
    return '';
  }

  function nudge(el, up) {
    el.setAttribute(MARK, '');
    el.style.setProperty('position', 'relative', 'important');
    el.style.setProperty('top', `-${up}px`, 'important');
  }
  function undo(el) {
    el.removeAttribute(MARK);
    el.style.removeProperty('position');
    el.style.removeProperty('top');
  }

  // Why the nudge was left out, once per reason, in the console ([FLE] lead nudge…).
  let lastSkip = '';
  function skip(reason) {
    if (reason !== lastSkip) console.info(`[FLE] lead nudge skipped: ${reason}`);
    lastSkip = reason;
  }

  function tidy() {
    if (!LEAD.test(location.pathname)) return;
    // Already done (all three still on the page): nothing to do. A partial leftover (the CRM redrew
    // part of the card): undo it and start again.
    const done = [...document.querySelectorAll(`[${MARK}]`)];
    if (done.length === 3) return;
    done.forEach(undo);
    const name = nameElement();
    const badge = name && badgeAbove(name);
    const email = name && emailUnder(name);
    if (!badge || !email) return skip(!name ? 'no name' : !badge ? 'no badge above the name' : 'no email under the name');
    // Nothing that's already positioned on its own (the CRM's layout would be different from expected).
    if ([badge, name, email].some((el) => getComputedStyle(el).position !== 'static')) return skip('already positioned');
    const before = { badge: badge.getBoundingClientRect().top, name: textTop(name), email: email.getBoundingClientRect().top };
    nudge(badge, UP_TOP);
    nudge(name, UP_TOP);
    nudge(email, UP_EMAIL);
    const moved = {
      badge: before.badge - badge.getBoundingClientRect().top,
      name: before.name - textTop(name),
      email: before.email - email.getBoundingClientRect().top,
    };
    const off = Math.abs(moved.badge - UP_TOP) > 1 || Math.abs(moved.name - UP_TOP) > 1 || Math.abs(moved.email - UP_EMAIL) > 1;
    const hit = off ? '' : overlaps(badge);
    if (off || hit) {
      [badge, name, email].forEach(undo);
      return skip(off ? `didn't move as expected ${JSON.stringify(moved)}` : hit);
    }
    lastSkip = '';
    window.dispatchEvent(new Event('resize')); // contact-links.js / client-time.js place their icons again
  }

  let timer = null;
  const soon = () => {
    if (timer === null) timer = setTimeout(() => {
      timer = null;
      tidy();
    }, 250);
  };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(soon, 1000); // moving between leads without a page load
  soon();
})();
