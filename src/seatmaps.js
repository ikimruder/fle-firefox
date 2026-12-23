// Offer pages (booking.flyluxury.com/offer/…): a seat icon after each flight's aircraft. Click it for
// photos of the seats (Google Images: operating airline, plane and cabin). Hover it for the rest:
// the airline's own page for that aircraft, its seat map on seatmaps.com, the aircraft's
// seatmaps.com page (all airlines), and a Google search. For agents (on a call); clients don't have FLE, so they never
// see it.
(() => {
  'use strict';
  if (window.__flxSeatmapsV1__) return;
  window.__flxSeatmapsV1__ = true;
  const S = globalThis.FlSeatmapsCore;
  if (!S) return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('seatmaps'); // fle-selfcheck.js

  const SEAT_ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.35 5.64c-.9-.64-1.12-1.88-.49-2.79.63-.9 1.88-1.12 2.79-.49.9.64 1.12 1.88.49 2.79-.64.9-1.88 1.12-2.79.49zM16 19H8.93c-1.48 0-2.74-1.08-2.96-2.54L4 7H2l1.99 9.76C4.37 19.2 6.47 21 8.94 21H16v-2zm.23-4h-4.88l-1.03-4.1c1.58.89 3.28 1.54 5.15 1.22V9.99c-1.63.31-3.44-.27-4.69-1.25L9.14 7.47c-.23-.18-.49-.3-.76-.38-.32-.09-.66-.12-.99-.06h-.02c-1.23.22-2.05 1.39-1.84 2.61l1.35 5.92C7.16 16.98 8.39 18 9.83 18h6.85l3.82 3 1.5-1.5-5.77-4.5z"/></svg>';
  const FLIGHT_NUMBER = /^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/;
  let timer = null;

  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  // the element's own text, without our icon
  const ownText = (element) => clean(Array.from(element.childNodes).filter((node) => node.nodeType === 3).map((node) => node.nodeValue).join(''));

  // Each flight: the airline logo, with the aircraft under it; the flight number, cabin and
  // "Operated by" next to it.
  function flights() {
    const found = [];
    for (const logo of document.querySelectorAll('img.img-airline, img[src*="/images/airlines/"]')) {
      const column = logo.parentElement;
      if (!column) continue;
      const ours = (element) => element.closest('.flx-seatmap-wrap');
      const leaf = (element) => Array.from(element.children).every((child) => child.classList.contains('flx-seatmap-wrap'));
      const aircraftLine = Array.from(column.querySelectorAll('p, span, div')).find((element) => element !== logo && !ours(element) && leaf(element) && ownText(element));
      const label = aircraftLine || Array.from(column.querySelectorAll('p')).find((element) => !ours(element) && ownText(element));
      if (!label) continue;
      const row = column.closest('.row') || column.parentElement;
      const texts = Array.from(row.querySelectorAll('p, span')).filter((element) => !ours(element)).map(ownText).filter(Boolean);
      found.push({
        label,
        aircraft: ownText(label),
        flightNumber: texts.find((text) => FLIGHT_NUMBER.test(text)) || '',
        operatedBy: texts.find((text) => /^operated\s+by\b/i.test(text)) || '',
        cabin: texts.find((text) => /^(first|business|premium|economy|premium economy)\b/i.test(text)) || '',
        logoCode: (/\/airlines\/([A-Z0-9]{2})\.(?:png|svg|jpe?g|webp)/i.exec(logo.getAttribute('src') || '') || [])[1] || '',
      });
    }
    return found;
  }

  function scan() {
    timer = null;
    for (const flight of flights()) {
      const key = [flight.aircraft, flight.operatedBy, flight.logoCode, flight.flightNumber, flight.cabin].join('|');
      let wrap = flight.label.querySelector(':scope > .flx-seatmap-wrap');
      if (wrap && wrap.dataset.key === key) continue;
      const target = S.seatMapFor(flight);
      if (!target) {
        if (wrap) wrap.remove();
        continue;
      }
      if (!wrap) {
        wrap = document.createElement('span');
        wrap.className = 'flx-seatmap-wrap';
        flight.label.appendChild(wrap);
      }
      wrap.dataset.key = key;
      wrap.textContent = '';
      const link = newLink('flx-seatmap', target);
      link.innerHTML = SEAT_ICON;
      wrap.appendChild(link);
      // The other choices, shown when you hover the icon
      if (target.options.length > 1) {
        const menu = document.createElement('span');
        menu.className = 'flx-seatmap-menu';
        menu.setAttribute('role', 'menu');
        for (const option of target.options) {
          const item = newLink('flx-seatmap-item', option);
          item.setAttribute('role', 'menuitem');
          item.textContent = option.label;
          menu.appendChild(item);
        }
        wrap.appendChild(menu);
      }
    }
  }

  function newLink(className, option) {
    const link = document.createElement('a');
    link.className = className;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.href = option.url;
    link.title = option.label;
    link.setAttribute('aria-label', option.label);
    link.dataset.kind = option.kind;
    return link;
  }

  function schedule() {
    if (timer === null) timer = setTimeout(scan, 200);
  }

  new MutationObserver((records) => {
    if (records.every((record) => record.target.closest && record.target.closest('.flx-seatmap-wrap'))) return;
    schedule();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  schedule();
})();
