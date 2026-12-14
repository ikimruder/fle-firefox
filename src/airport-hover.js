(function airportHover(root, factory) {
  'use strict';

  const api = factory();
  const isCommonJs = typeof module === 'object' && module !== null && module.exports;
  if (isCommonJs) {
    module.exports = api;
  } else if (root && root.document && root.location) {
    api.start(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi() {
  'use strict';

  // Hovering an airport code in Request Details (e.g. "CDG") shows a small
  // tooltip like the browser's own: "Paris, France". Clicking the code copies
  // that text ("Copied: Paris, France" shows for a moment). The CRM's text is never
  // changed; the code under the pointer is found by measuring the text.
  const SCOPE_SELECTOR = '.request-route';
  const FALLBACK_SCOPE_SELECTOR = '.request-details-card, .request-details';
  const TIP_ATTR = 'data-flx-airport-tip';
  const SHOW_DELAY_MS = 350;
  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const STARTED_KEY = '__flyAirportHoverV1__';
  const CODE_PATTERN = /\b[A-Z]{3}\b/g;
  const CLICKABLE_ATTR = 'data-flx-airport-clickable';
  const COPIED_MS = 1500; // how long the pop-up says "Copied" 

  // Shorter names than the standard ones for a few places.
  const COUNTRY_OVERRIDES = Object.freeze({
    HK: 'Hong Kong',
    MO: 'Macau',
    PS: 'Palestine',
    CI: 'Côte d’Ivoire',
    CD: 'DR Congo',
    CG: 'Republic of the Congo',
    MM: 'Myanmar',
    MK: 'North Macedonia',
    BA: 'Bosnia and Herzegovina',
    TL: 'Timor-Leste',
  });

  let regionNames = null;
  function countryName(code) {
    if (COUNTRY_OVERRIDES[code]) return COUNTRY_OVERRIDES[code];
    try {
      regionNames = regionNames || new Intl.DisplayNames(['en'], { type: 'region' });
      return regionNames.of(code) || code;
    } catch (_error) {
      return code;
    }
  }

  // Just the city ("New York"), which is what gets copied.
  function cityOf(data, code) {
    const entry = data && Object.prototype.hasOwnProperty.call(data, code) ? data[code] : null;
    return entry ? entry[0] : null;
  }

  function describe(data, code) {
    const entry = data && Object.prototype.hasOwnProperty.call(data, code) ? data[code] : null;
    if (!entry) return null;
    const [city, countryCode] = entry;
    const country = countryName(countryCode);
    return !country || city === country ? city : `${city}, ${country}`;
  }

  // Which known airport code (if any) is under the point (x, y) inside scope.
  function codeAtPoint(documentObject, scope, x, y, data) {
    const walker = documentObject.createTreeWalker(scope, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue || '';
      CODE_PATTERN.lastIndex = 0;
      let match;
      while ((match = CODE_PATTERN.exec(text)) !== null) {
        const code = match[0];
        if (!data[code]) continue;
        const range = documentObject.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + 3);
        for (const rect of range.getClientRects()) {
          if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) {
            return code;
          }
        }
      }
    }
    return null;
  }

  function start(root) {
    if (!root || !root.document || root[STARTED_KEY]) return null;
    root[STARTED_KEY] = true;

    const documentObject = root.document;
    let tip = null;
    let currentCode = null;
    let showTimer = null;
    let frame = null;
    let lastEvent = null;
    let copiedTimer = null;
    let pointerScope = null;

    function data() {
      return root.FlyAirports || null;
    }

    function ensureTip() {
      if (tip && tip.isConnected) return tip;
      tip = documentObject.createElement('div');
      tip.setAttribute(TIP_ATTR, 'v1');
      tip.setAttribute('role', 'tooltip');
      documentObject.body.appendChild(tip);
      return tip;
    }

    function hide() {
      if (showTimer !== null) {
        root.clearTimeout(showTimer);
        showTimer = null;
      }
      if (copiedTimer !== null) {
        root.clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      currentCode = null;
      if (tip) tip.style.display = 'none';
    }

    function show(code, x, y) {
      const text = describe(data(), code);
      if (text) showText(text, x, y);
    }

    function showText(text, x, y) {
      const element = ensureTip();
      element.textContent = text;
      element.style.display = 'block';
      element.style.left = '0px';
      element.style.top = '0px';

      // Below and slightly right of the pointer, kept inside the window.
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      let left = x + 10;
      let top = y + 20;
      if (left + width > root.innerWidth - 4) left = Math.max(4, root.innerWidth - width - 4);
      if (top + height > root.innerHeight - 4) top = Math.max(4, y - height - 8);
      element.style.left = `${Math.round(left)}px`;
      element.style.top = `${Math.round(top)}px`;
    }

    function check() {
      frame = null;
      const event = lastEvent;
      if (!event || !LEAD_PATH.test(root.location.pathname)) {
        hide();
        return;
      }

      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      const scope =
        (target && target.closest(SCOPE_SELECTOR)) ||
        (target && target.closest(FALLBACK_SCOPE_SELECTOR) ? target : null);
      const airports = data();
      const code = scope && airports
        ? codeAtPoint(documentObject, scope, event.clientX, event.clientY, airports)
        : null;

      setPointer(code ? scope : null);
      if (code === currentCode) return; // same code: leave the tip where it is
      hide();
      if (!code) return;

      currentCode = code;
      const { clientX, clientY } = event;
      showTimer = root.setTimeout(() => {
        showTimer = null;
        if (currentCode === code) show(code, clientX, clientY);
      }, SHOW_DELAY_MS);
    }

    function setPointer(scope) {
      if (pointerScope === scope) return;
      if (pointerScope) pointerScope.removeAttribute(CLICKABLE_ATTR);
      pointerScope = scope;
      if (scope) scope.setAttribute(CLICKABLE_ATTR, '');
    }

    function copyText(text) {
      const fallback = () => {
        const area = documentObject.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        documentObject.body.appendChild(area);
        area.select();
        let ok = false;
        try {
          ok = documentObject.execCommand('copy');
        } catch (_error) {
          ok = false;
        }
        area.remove();
        return ok;
      };
      const clipboard = root.navigator && root.navigator.clipboard;
      if (clipboard && typeof clipboard.writeText === 'function') {
        return clipboard.writeText(text).then(() => true, () => fallback());
      }
      return Promise.resolve(fallback());
    }

    // Clicking a code copies just the city ("New York") and says so in the pop-up.
    function onClick(event) {
      if (event.button !== 0 || !LEAD_PATH.test(root.location.pathname)) return;
      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      const scope =
        (target && target.closest(SCOPE_SELECTOR)) ||
        (target && target.closest(FALLBACK_SCOPE_SELECTOR) ? target : null);
      const airports = data();
      const code = scope && airports
        ? codeAtPoint(documentObject, scope, event.clientX, event.clientY, airports)
        : null;
      if (!code) return;
      const selection = root.getSelection && root.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim().length > 3) return; // selecting text
      const text = describe(airports, code);
      if (!text) return;
      const city = cityOf(airports, code) || text;

      const { clientX, clientY } = event;
      copyText(city).then((ok) => {
        hide();
        currentCode = code; // keep it shown while the pointer stays on this code
        showText(ok ? `Copied: ${city}` : text, clientX, clientY);
        copiedTimer = root.setTimeout(() => {
          copiedTimer = null;
          if (currentCode === code && tip && tip.style.display !== 'none') showText(text, clientX, clientY);
        }, COPIED_MS);
      });
    }

    function onMove(event) {
      lastEvent = event;
      if (frame === null) frame = root.requestAnimationFrame(check);
    }

    documentObject.addEventListener('mousemove', onMove, { capture: true, passive: true });
    documentObject.addEventListener('mousedown', hide, true);
    documentObject.addEventListener('click', onClick, true);
    documentObject.addEventListener('keydown', hide, true);
    documentObject.addEventListener('mouseleave', hide, true);
    root.addEventListener('scroll', hide, true);
    root.addEventListener('blur', hide);
    return { hide };
  }

  return Object.freeze({ describe, codeAtPoint, countryName, start });
});
