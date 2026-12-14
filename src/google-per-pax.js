// Google Flights shows the TOTAL for all passengers. When the search has 2+ passengers, every
// price gets the per-passenger amount under it, e.g. "$16,181" → "2,697/pax".
// Built in (no switch in the menu). Leaves the date grid / price graph pop-ups alone (no room).
(() => {
  'use strict';
  if (window.__flxPerPaxV1__) return;
  window.__flxPerPaxV1__ = true;

  const TAG_CLASS = 'flx-per-pax';
  // Google labels each price for screen readers with the plain amount: "16181 US dollars".
  const AMOUNT_LABEL = /^(\d+(?:\.\d+)?)\s+\p{L}[\p{L} .'’-]*$/u;
  const MONEY = /\p{Sc}|\b[A-Z]{3}\b/u; // $, €, £, EGP …

  function passengerCount() {
    for (const button of document.querySelectorAll('button[aria-label*="passenger" i]')) {
      const match = /^(\d+)\s+passengers?\b/i.exec((button.getAttribute('aria-label') || '').trim());
      if (match) return Number(match[1]);
    }
    return 0;
  }

  function scan() {
    const pax = passengerCount();
    const kept = new Set();
    if (pax > 1) {
      const locale = document.documentElement.lang || 'en-US';
      for (const price of document.querySelectorAll('[aria-label]')) {
        if (price.childElementCount || price.classList.contains(TAG_CLASS)) continue;
        const match = AMOUNT_LABEL.exec((price.getAttribute('aria-label') || '').trim());
        if (!match) continue;
        const text = (price.textContent || '').trim();
        if (text.length > 24 || !/\d/.test(text) || !MONEY.test(text)) continue;
        if (price.closest('[role="dialog"]')) continue;
        const label = `${Math.round(Number(match[1]) / pax).toLocaleString(locale)}/pax`;
        let tag = price.nextElementSibling;
        if (!tag || !tag.classList.contains(TAG_CLASS)) {
          tag = document.createElement('span');
          tag.className = TAG_CLASS;
          price.after(tag);
        }
        if (tag.textContent !== label) tag.textContent = label;
        const title = `Total ÷ ${pax} passengers`;
        if (tag.title !== title) tag.title = title;
        kept.add(tag);
      }
    }
    for (const tag of document.querySelectorAll(`.${TAG_CLASS}`)) {
      if (!kept.has(tag)) tag.remove();
    }
  }

  let timer = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      scan();
    }, 200);
  };
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label'],
  });
  scan();
})();
