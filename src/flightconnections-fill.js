// flightconnections.com map view opened from a lead (?iata=jfk&iata_des=mxp): FlightConnections fills
// From itself; FLE fills To the way a person would (click To, type the code, pick that airport).
// Failsafes: only for pages opened with both codes; only picks the suggestion whose code matches
// exactly; never touches a To box that's already filled; gives up quietly after 25 seconds.
(() => {
  'use strict';
  if (window.__fleFcFill) return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('fc-fill'); // fle-selfcheck.js
  window.__fleFcFill = true;

  // Read now (document_start): the site soon rewrites the address to /flights-from-….
  const params = new URLSearchParams(location.search);
  const CODE = /^[a-z]{3}$/i;
  const from = (params.get('iata') || '').toUpperCase();
  const to = (params.get('iata_des') || '').toUpperCase();
  if (location.pathname !== '/' || !CODE.test(from) || !CODE.test(to) || from === to) return;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (selector) => ((document.querySelector(selector) || {}).textContent || '').trim();
  const hasCode = (value, code) => new RegExp(`\\(${code}\\)\\s*$`).test(value);

  async function waitFor(check, until) {
    while (Date.now() < until) {
      const value = check();
      if (value) return value;
      await sleep(250);
    }
    return null;
  }

  async function fill() {
    const until = Date.now() + 25000;
    // The map has set From (and drawn the route) before To is touched.
    if (!(await waitFor(() => hasCode(text('#from .input-value'), from) && document.querySelector('#to-input'), until))) {
      // The map loaded but FLE can't find its From / To boxes: FlightConnections changed its page.
      if (document.querySelector('#map_canvas, .leaflet-container') && globalThis.FlyAlarm) {
        globalThis.FlyAlarm.show('FlightConnections To box', `Couldn’t find From ${from} / the To box`);
      }
      return;
    }
    await sleep(600);
    if (text('#to .input-value')) return; // already filled (by the site or by hand)

    document.querySelector('#to').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(300);
    const input = document.querySelector('#to-input');
    input.focus();
    input.value = to;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: to.slice(-1), keyCode: to.charCodeAt(2) }));

    // Suggestions shown for 3 s without this exact code: give up (never pick a near match).
    let shownSince = 0;
    const pick = await waitFor(() => {
      const items = [...document.querySelectorAll('#to-popup .location-autocomplete-item')];
      const exact = items.find((item) => String(item.dataset.code || '').toUpperCase() === to);
      if (exact) return exact;
      if (items.length && !shownSince) shownSince = Date.now();
      return shownSince && Date.now() - shownSince > 3000 ? 'none' : null;
    }, until).then((found) => (found === 'none' ? null : found));
    if (!pick) {
      input.value = '';
      input.blur();
      return;
    }
    pick.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  const start = () => fill().catch(() => {});
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
