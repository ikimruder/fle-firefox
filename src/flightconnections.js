// Lead page: a FlightConnections button at the end of the "1 Adult · Business class" line in Request
// Details, showing FlightConnections' logo. It opens the route on flightconnections.com for the trip's airports only (no dates),
// e.g. EWR → MAA opens the map with From EWR and To MAA; a city code opens its main airport (NYC → TYO
// opens JFK → HND). A round trip uses the way out; a multi-city trip uses its first flight. Coloured like the other lead buttons: FlightConnections blue, or the
// CRM's green when "Colored buttons" is off in the FLE menu (brand.css).
(() => {
  'use strict';
  if (window.__flxFlightConnections) return;
  window.__flxFlightConnections = true;

  const MARK = 'data-flx-flightconnections';
  const LEAD_PAGE = /^\/leads\/\d+\/?$/;
  const REQUEST = '.request-details-card, .request-details';
  const ROUTE = /\b([A-Z]{3})\s*(?:→|->|–|—)\s*([A-Z]{3})\b/;
  const PEOPLE = /\b\d+\s*(?:Adults?|Child(?:ren)?|Infants?)\b/i;
  // FlightConnections' main logo (the one in their site's header), then their site icon.
  const LOGO_URLS = [
    'https://cdn.flightconnections.com/img/FLC_fullcolor_34px_BIG.svg',
    'https://www.google.com/s2/favicons?domain=www.flightconnections.com&sz=64',
  ];
  const ICON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="10.5" cy="13.5" r="7.5"/><ellipse cx="10.5" cy="13.5" rx="3.2" ry="7.5"/><path d="M3.3 11h14.4M3.3 16h14.4"/>' +
    '<path d="M15.5 3.8l5.2 1.9M20.7 5.7l-1.1 3.1M17.4 4.5l-1.3-2"/></svg>';

  function requestDetails() {
    const all = [...document.querySelectorAll(REQUEST)].filter((el) => el.getClientRects().length);
    return all[all.length - 1] || null;
  }

  // The smallest element in Request Details that holds the passengers / cabin line.
  function metaLine(request) {
    let best = null;
    for (const el of request.querySelectorAll('div, p, span, small')) {
      if (el.closest(`[${MARK}]`) || !PEOPLE.test(el.textContent)) continue;
      if (!best || best.contains(el)) best = el;
    }
    return best;
  }

  // FlightConnections only has pages for airports, so a city code (NYC, TYO, LON...) goes to that
  // city's main airport. Each was checked on flightconnections.com: the city code is a 404 there.
  const MAIN_AIRPORT = {
    NYC: 'JFK', WAS: 'IAD', CHI: 'ORD', DTT: 'DTW', QDF: 'DFW', QHO: 'IAH', ORL: 'MCO',
    YTO: 'YYZ', YMQ: 'YUL', YEA: 'YEG', BUE: 'EZE', SAO: 'GRU', RIO: 'GIG', BHZ: 'CNF',
    LON: 'LHR', PAR: 'CDG', MIL: 'MXP', ROM: 'FCO', STO: 'ARN', MOW: 'SVO', BUH: 'OTP',
    REK: 'KEF', TCI: 'TFS', EAP: 'BSL', MMA: 'MMX',
    TYO: 'HND', OSA: 'KIX', SPK: 'CTS', SEL: 'ICN', BJS: 'PEK', JKT: 'CGK',
  };
  const airport = (code) => MAIN_AIRPORT[code] || code;

  function routeUrl(request) {
    const match = ROUTE.exec(String(request.innerText || request.textContent).replace(/\s+/g, ' '));
    if (!match) return null;
    const from = airport(match[1]);
    const to = airport(match[2]);
    if (from === to) return null;
    // The main map view (not the route page), with From filled by FlightConnections itself and To by
    // FLE (flightconnections-fill.js), like picking both by hand.
    return { url: `https://www.flightconnections.com/?iata=${from.toLowerCase()}&iata_des=${to.toLowerCase()}`, from, to };
  }

  // Line the icon's right edge up with the last date in the flight rows ("Sep 26").
  const DATE = /^[A-Z][a-z]{2}\s\d{1,2}$/;
  function alignUnderDate(request, line, button) {
    let last = null;
    const walker = document.createTreeWalker(request, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (DATE.test(node.nodeValue.trim()) && !line.contains(node)) last = node;
    }
    let gap = 0;
    if (last) {
      const range = document.createRange();
      range.selectNodeContents(last);
      const dateRight = range.getBoundingClientRect().right;
      const lineRight = line.getBoundingClientRect().right - parseFloat(getComputedStyle(line).paddingRight || 0);
      if (dateRight && lineRight) gap = Math.max(0, Math.min(40, Math.round(lineRight - dateRight)));
    }
    const value = `${gap}px`;
    if (button.style.marginRight !== value) button.style.marginRight = value;
    // Centre it on the passengers line's text (like the icons on the phone row).
    const words = document.createRange();
    const first = [...line.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (first) {
      words.selectNodeContents(first);
      const textBox = words.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const current = parseFloat(button.style.marginTop) || 0;
      const shift = Math.round(current + (textBox.top + textBox.height / 2) - (box.top + box.height / 2));
      const top = `${Math.max(-12, Math.min(12, shift))}px`;
      if (Math.abs(shift - current) >= 1 && button.style.marginTop !== top) button.style.marginTop = top;
    }
  }

  function place() {
    const old = [...document.querySelectorAll(`a[${MARK}]`)];
    const request = LEAD_PAGE.test(location.pathname) ? requestDetails() : null;
    const route = request && routeUrl(request);
    const line = route && metaLine(request);
    if (!line) {
      old.forEach((el) => el.remove());
      return;
    }
    let button = old.find((el) => el.parentElement === line);
    old.filter((el) => el !== button).forEach((el) => el.remove());
    if (!button) {
      button = document.createElement('a');
      button.setAttribute(MARK, 'v1');
      button.className = 'flx-fc-button';
      button.target = '_blank';
      button.rel = 'noopener noreferrer';
      // FlightConnections' own logo, loaded from the web; the next one if it can't load, then the globe.
      const logo = document.createElement('img');
      let next = 0;
      logo.alt = '';
      logo.decoding = 'async';
      logo.referrerPolicy = 'no-referrer';
      logo.addEventListener('error', () => {
        if (next < LOGO_URLS.length) logo.src = LOGO_URLS[next++];
        else button.innerHTML = ICON;
      });
      logo.src = LOGO_URLS[next++];
      button.append(logo);
      button.addEventListener('click', (event) => event.stopPropagation());
      line.append(button);
    }
    if (button.href !== route.url) button.href = route.url;
    alignUnderDate(request, line, button);
    const label = `See ${route.from} to ${route.to} on FlightConnections`;
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  }

  let timer = null;
  const soon = () => {
    if (timer === null) timer = setTimeout(() => { timer = null; place(); }, 200);
  };
  new MutationObserver((records) => {
    if (records.every((r) => r.target.closest && r.target.closest(`[${MARK}]`))) return;
    soon();
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(place, 1500); // moving between leads without a page load
  window.addEventListener('resize', soon);
  place();
})();
