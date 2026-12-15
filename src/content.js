(function attachFlyLeadButtons(globalScope, factory) {
  'use strict';

  const api = factory();
  const isCommonJs =
    typeof module === 'object' && module !== null && module.exports;

  if (isCommonJs) {
    module.exports = api;
  }

  if (globalScope) {
    globalScope.FlyLeadButtons = api;
  }

  // Chrome loads this after lead-core.js. Requiring it from a test has no side effects.
  if (!isCommonJs && globalScope && globalScope.document && globalScope.location) {
    api.autoInit(globalScope);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi() {
  'use strict';

  // Buttons added to the Request Details header, in this order after Kayak
  // (and after Matrix when the Matrix Lead Button extension is installed).
  const BUTTONS = Object.freeze([
    {
      id: 'google',
      label: 'Google',
      site: 'Google Flights',
      build: (core, parsed) => core.buildGoogleFlightsUrl(parsed),
      allowedUrl: (url) =>
        url.protocol === 'https:' &&
        url.hostname === 'www.google.com' &&
        url.pathname === '/travel/flights/search' &&
        /^[A-Za-z0-9_-]+$/.test(url.searchParams.get('tfs') || ''),
    },
    {
      id: 'basis',
      label: 'Basis',
      site: 'Basis',
      build: (core, parsed) => core.buildBasisUrl(parsed),
      allowedUrl: (url) =>
        url.protocol === 'https:' &&
        url.hostname === 'agentsearch.vercel.app' &&
        url.pathname === '/search' &&
        Boolean(url.searchParams.get('s')) &&
        url.searchParams.get('blb') === '1',
    },
  ]);

  const BUTTON_MARKER = 'data-flx-lead-button';
  const BUTTON_SELECTOR = `[${BUTTON_MARKER}]`;
  const HOST_MARKER = 'data-flx-lead-host';
  const HOST_SELECTOR = `[${HOST_MARKER}]`;
  const COMPACT_MARKER = 'data-flx-compact';
  const BUTTON_CLASS = 'flx-lead-button';
  // Button added by the separate Matrix Lead Button extension, if installed.
  const MATRIX_BUTTON_MARKER = 'data-matrix-lead-button';
  const REQUEST_SELECTOR = '.request-details-card, .request-details';
  const LEAD_PATH_PATTERN = /^\/leads\/\d+\/?$/;
  const DEFAULT_DEBOUNCE_MS = 150;
  const DEFAULT_PATH_POLL_MS = 500;
  const AUTO_CONTROLLER_KEY = '__flyLeadButtonsControllerV1__';

  function titles(site) {
    return Object.freeze({
      ready: `Open this request in ${site}`,
      missingRequest: `${site} unavailable: request details were not found.`,
      coreUnavailable: `${site} unavailable: the search module is not ready.`,
      invalidRoute: `${site} unavailable: the route format is not supported.`,
      invalidDates: `${site} unavailable: the dates do not match the route.`,
      invalidPassengers: `${site} unavailable: the passenger format is not supported.`,
      invalidCabin: `${site} unavailable: the cabin is not supported.`,
      unsupportedRequest: `${site} unavailable: this request format is not supported.`,
      tripType: `${site} supports one-way, round trip and two-city trips only.`,
      invalidSearch: `${site} unavailable: the search could not be prepared.`,
    });
  }

  function isEligibleLeadPath(pathname) {
    return typeof pathname === 'string' && LEAD_PATH_PATTERN.test(pathname);
  }

  function collapseWhitespace(value) {
    return String(value == null ? '' : value)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isElementHidden(element, view) {
    if (!element || element.nodeType !== 1) {
      return true;
    }

    if (
      element.hidden ||
      element.getAttribute('aria-hidden') === 'true' ||
      element.closest('[hidden], [aria-hidden="true"]')
    ) {
      return true;
    }

    if (view && typeof view.getComputedStyle === 'function') {
      const style = view.getComputedStyle(element);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) {
        return true;
      }
    }

    return false;
  }

  function findRequestDetails(documentObject, view) {
    if (!documentObject || typeof documentObject.querySelectorAll !== 'function') {
      return null;
    }

    const matches = Array.from(documentObject.querySelectorAll(REQUEST_SELECTOR));
    const visibleMatches = matches.filter(
      (element) => element.isConnected !== false && !isElementHidden(element, view),
    );

    // SPA views can briefly keep the previous lead; the newest visible one is last.
    return visibleMatches.at(-1) || matches.at(-1) || null;
  }

  function readPassengers(metaText) {
    const adultMatch = metaText.match(/(\d+)\s*Adults?\b/i);
    const childMatch = metaText.match(/(\d+)\s*(?:Child(?:ren)?|Kids?)\b/i);
    const seatInfantMatch = metaText.match(/(\d+)\s*Infants?\s+(?:in|with)\s+(?:a\s+)?seat\b/i);
    const lapInfantMatch = metaText.match(/(\d+)\s*(?:Lap\s+)?Infants?\b(?!\s+(?:in|with)\s+(?:a\s+)?seat)/i);

    const parts = [];
    if (adultMatch) parts.push(`(Ax${adultMatch[1]})`);
    if (childMatch) parts.push(`(Cx${childMatch[1]})`);
    if (lapInfantMatch) parts.push(`(Ix${lapInfantMatch[1]})`);
    if (seatInfantMatch) parts.push(`(Sx${seatInfantMatch[1]})`);
    return parts.join(' ');
  }

  function readRequestDetails(requestElement) {
    if (!requestElement) {
      return '';
    }

    // Current FlyLuxury CRM layout: one .request-segment per leg (route + date),
    // passengers and cabin in .request-meta. Build the 4-line request format.
    if (
      typeof requestElement.querySelectorAll === 'function' &&
      typeof requestElement.querySelector === 'function'
    ) {
      const segments = Array.from(requestElement.querySelectorAll('.request-segment'));
      const routePairs = segments.map((segment) => {
        const routeElement = segment.querySelector('.request-route');
        const dateElement = segment.querySelector('.request-date');
        const routeText = collapseWhitespace(routeElement && routeElement.textContent)
          .replace(/[→➔]/g, '-')
          .replace(/\s*-\s*/g, ' - ');
        const dateText = collapseWhitespace(dateElement && dateElement.textContent);
        const match = routeText.match(/^([A-Z]{3})\s*-\s*([A-Z]{3})$/);
        return match && dateText ? { origin: match[1], dest: match[2], date: dateText } : null;
      });
      const validPairs = routePairs.filter(Boolean);
      const metaElement = requestElement.querySelector('.request-meta');
      const metaText = collapseWhitespace(metaElement && metaElement.textContent);

      if (validPairs.length && validPairs.length === segments.length && metaText) {
        const routeGroups = [];
        let currentGroup = [validPairs[0].origin, validPairs[0].dest];
        for (let index = 1; index < validPairs.length; index += 1) {
          const previous = validPairs[index - 1];
          const current = validPairs[index];
          if (previous.dest === current.origin) {
            currentGroup.push(current.dest);
          } else {
            routeGroups.push(currentGroup.join(' - '));
            currentGroup = [current.origin, current.dest];
          }
        }
        routeGroups.push(currentGroup.join(' - '));

        const passengers = readPassengers(metaText);
        const cabinMatch = metaText.match(
          /(Premium\s+Economy|Business|First|Economy|Coach)(?:\s+Class)?/i,
        );
        if (passengers && cabinMatch) {
          return [
            routeGroups.join(' / '),
            validPairs.map((pair) => pair.date).join(' - '),
            passengers,
            `${cabinMatch[1]} class`,
          ].join('\n');
        }
      }
    }

    // Older CRM layout fallback.
    const renderedText = requestElement.innerText;
    const source =
      typeof renderedText === 'string' ? renderedText : requestElement.textContent;
    return typeof source === 'string' ? source.trim() : '';
  }

  function getElementLabel(element) {
    if (!element || element.nodeType !== 1) {
      return '';
    }

    const candidates = [
      element.textContent,
      element.value,
      element.getAttribute('aria-label'),
      element.getAttribute('title'),
    ];

    for (const candidate of candidates) {
      const normalized = collapseWhitespace(candidate);
      if (normalized) {
        return normalized;
      }
    }

    return '';
  }

  function isKayakElement(element) {
    return (
      Boolean(element) &&
      !element.hasAttribute(BUTTON_MARKER) &&
      !element.hasAttribute(MATRIX_BUTTON_MARKER) &&
      /^kayak$/i.test(getElementLabel(element))
    );
  }

  function elementAndInteractiveDescendants(scope) {
    if (!scope || scope.nodeType !== 1) {
      return [];
    }

    const candidates = [];
    const interactiveSelector =
      'button, a, .btn, [role="button"], input[type="button"], input[type="submit"]';
    if (scope.matches(interactiveSelector)) {
      candidates.push(scope);
    }
    candidates.push(...scope.querySelectorAll(interactiveSelector));
    return candidates;
  }

  function isBefore(referenceElement, candidate) {
    if (
      !referenceElement ||
      !candidate ||
      typeof referenceElement.compareDocumentPosition !== 'function'
    ) {
      return true;
    }

    const precedingFlag =
      typeof Node !== 'undefined' ? Node.DOCUMENT_POSITION_PRECEDING : 2;
    return Boolean(referenceElement.compareDocumentPosition(candidate) & precedingFlag);
  }

  function findKayakElement(requestElement, view) {
    if (!requestElement || requestElement.nodeType !== 1) {
      return null;
    }

    // Current CRM: Kayak sits inside the request-details-card header.
    const inCardKayak = elementAndInteractiveDescendants(requestElement).find(
      (element) => isKayakElement(element) && !isElementHidden(element, view),
    );
    if (inCardKayak) {
      return inCardKayak;
    }

    // Older CRM: header (with Kayak) just before the request-details block.
    let sibling = requestElement.previousElementSibling;
    for (let checked = 0; sibling && checked < 4; checked += 1) {
      const candidate = elementAndInteractiveDescendants(sibling).find(
        (element) => isKayakElement(element) && !isElementHidden(element, view),
      );
      if (candidate) {
        return candidate;
      }
      sibling = sibling.previousElementSibling;
    }

    let scope = requestElement.parentElement;
    for (let depth = 0; scope && depth < 4; depth += 1) {
      const candidates = elementAndInteractiveDescendants(scope).filter(
        (element) =>
          isKayakElement(element) &&
          !isElementHidden(element, view) &&
          isBefore(requestElement, element),
      );
      if (candidates.length) {
        return candidates.at(-1);
      }
      scope = scope.parentElement;
    }

    return null;
  }

  // Place after the Matrix button when it sits right after Kayak, else after Kayak.
  function findAnchor(kayakElement) {
    const next = kayakElement.nextElementSibling;
    if (next && typeof next.hasAttribute === 'function' && next.hasAttribute(MATRIX_BUTTON_MARKER)) {
      return next;
    }
    return kayakElement;
  }

  function extractErrorCode(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (typeof value.code === 'string') return value.code;
    if (value.error && typeof value.error.code === 'string') return value.error.code;
    return '';
  }

  function safeFailureTitle(value, site) {
    const text = titles(site);
    const code = extractErrorCode(value).toUpperCase();

    if (/TRIP_TYPE/.test(code)) return text.tripType;
    if (/DATE|YEAR|CARDINALITY/.test(code)) return text.invalidDates;
    if (/ROUTE|IATA|AIRPORT|SLICE/.test(code)) return text.invalidRoute;
    if (/PAX|PASSENGER|ADULT|CHILD|INFANT/.test(code)) return text.invalidPassengers;
    if (/CABIN|CLASS/.test(code)) return text.invalidCabin;
    if (/REQUEST|FORMAT|PARSE|LINE|UNKNOWN/.test(code)) return text.unsupportedRequest;
    return text.invalidSearch;
  }

  // Parse once, then build one result per button: { [id]: {ok, url, title} }.
  function resolveSearches(core, requestText, now) {
    const results = {};
    if (!requestText) {
      for (const button of BUTTONS) {
        results[button.id] = { ok: false, title: titles(button.site).missingRequest };
      }
      return results;
    }
    if (!core || typeof core.parseRequestDetails !== 'function') {
      for (const button of BUTTONS) {
        results[button.id] = { ok: false, title: titles(button.site).coreUnavailable };
      }
      return results;
    }

    let parsed;
    try {
      parsed = core.parseRequestDetails(requestText, now);
    } catch (error) {
      parsed = { ok: false, code: extractErrorCode(error) };
    }

    for (const button of BUTTONS) {
      if (!parsed || parsed.ok !== true) {
        results[button.id] = { ok: false, title: safeFailureTitle(parsed, button.site) };
        continue;
      }
      try {
        const url = button.build(core, parsed.value);
        const valid = typeof url === 'string' && button.allowedUrl(new URL(url));
        const pax = parsed.value && parsed.value.passengers;
        const seats = pax ? (pax.adults || 0) + (pax.children || 0) + (pax.infantsInSeat || 0) : null;
        results[button.id] = valid
          ? { ok: true, url, title: titles(button.site).ready, seats }
          : { ok: false, title: titles(button.site).invalidSearch };
      } catch (error) {
        results[button.id] = { ok: false, title: safeFailureTitle(error, button.site) };
      }
    }
    return results;
  }

  function createButton(documentObject, definition, clickHandler) {
    const button = documentObject.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.setAttribute(BUTTON_MARKER, definition.id);
    button.setAttribute('aria-label', `Open this request in ${definition.site}`);
    button.textContent = definition.label;
    button.addEventListener('click', clickHandler);
    return button;
  }

  function applyButtonState(button, result) {
    const isReady = Boolean(result && result.ok);
    const title = (result && result.title) || 'Unavailable';
    const state = isReady ? 'ready' : 'disabled';

    if (button.disabled !== !isReady) button.disabled = !isReady;
    // No hover pop-up: the reason is kept in an attribute instead of title.
    if (button.hasAttribute('title')) button.removeAttribute('title');
    if (button.getAttribute('data-flx-reason') !== title) button.setAttribute('data-flx-reason', title);
    if (button.getAttribute('data-flx-lead-state') !== state) {
      button.setAttribute('data-flx-lead-state', state);
    }
  }

  function createController(options) {
    const settings = options || {};
    const root = settings.root || (typeof globalThis !== 'undefined' ? globalThis : null);
    const documentObject = settings.document || (root && root.document);
    const view = settings.view || (documentObject && documentObject.defaultView) || root;
    const debounceMs = Number.isFinite(settings.debounceMs) ? settings.debounceMs : DEFAULT_DEBOUNCE_MS;
    const pathPollMs = Number.isFinite(settings.pathPollMs) ? settings.pathPollMs : DEFAULT_PATH_POLL_MS;
    const setTimeoutFunction =
      settings.setTimeout || (root && root.setTimeout && root.setTimeout.bind(root));
    const clearTimeoutFunction =
      settings.clearTimeout || (root && root.clearTimeout && root.clearTimeout.bind(root));
    const setIntervalFunction =
      settings.setInterval || (root && root.setInterval && root.setInterval.bind(root));
    const clearIntervalFunction =
      settings.clearInterval || (root && root.clearInterval && root.clearInterval.bind(root));
    const MutationObserverConstructor =
      settings.MutationObserver || (root && root.MutationObserver);

    let observer = null;
    let debounceTimer = null;
    let pathTimer = null;
    let started = false;
    let lastPathname = '';

    function currentPathname() {
      const locationObject = settings.location || (root && root.location);
      return locationObject && typeof locationObject.pathname === 'string'
        ? locationObject.pathname
        : '';
    }

    function currentCore() {
      return settings.core || (root && root.FlyLeadCore);
    }

    function allInjectedButtons() {
      if (!documentObject || typeof documentObject.querySelectorAll !== 'function') return [];
      return Array.from(documentObject.querySelectorAll(BUTTON_SELECTOR));
    }

    function removeInjectedButtons(keep) {
      const kept = new Set(keep || []);
      for (const button of allInjectedButtons()) {
        if (!kept.has(button)) button.remove();
      }

      const retainedHosts = new Set([...kept].map((button) => button.parentElement));
      for (const host of documentObject.querySelectorAll(HOST_SELECTOR)) {
        if (!retainedHosts.has(host)) {
          host.removeAttribute(HOST_MARKER);
          host.removeAttribute(COMPACT_MARKER);
        }
      }
    }

    function evaluateRequest(requestElement) {
      return resolveSearches(currentCore(), readRequestDetails(requestElement), new Date());
    }

    // The lead's passenger count, for searches opened from this lead (background.js asks when a tab
    // opens from here), so *I and OB / IB can warn when the search has a different number.
    try {
      const runtime = root && root.chrome && root.chrome.runtime && root.chrome.runtime.id ? root.chrome.runtime : null;
      if (runtime && runtime.onMessage && documentObject) {
        runtime.onMessage.addListener((message, _sender, sendResponse) => {
          if (!message || message.type !== 'flx-current-lead-pax') return false;
          let seats = null;
          try {
            if (LEAD_PATH_PATTERN.test(currentPathname())) {
              const requestElement = findRequestDetails(documentObject, view);
              const any = requestElement && Object.values(evaluateRequest(requestElement)).find((r) => r && r.ok && Number.isInteger(r.seats));
              if (any) seats = any.seats;
            }
          } catch (_error) {
            seats = null;
          }
          sendResponse({ pax: seats });
          return false;
        });
      }
    } catch (_error) {
      // extension reloaded / tests
    }

    function openSearch(url) {
      if (typeof settings.openWindow === 'function') {
        return settings.openWindow(url, '_blank', 'noopener');
      }
      if (root && typeof root.open === 'function') {
        const openedWindow = root.open(url, '_blank', 'noopener');
        if (openedWindow) {
          try {
            openedWindow.opener = null;
          } catch (_error) {
            // noopener is already requested.
          }
        }
        return openedWindow;
      }
      return null;
    }

    function handleButtonClick(event) {
      event.preventDefault();
      event.stopPropagation();

      const clickedButton = event.currentTarget;
      const id = clickedButton.getAttribute(BUTTON_MARKER);
      const definition = BUTTONS.find((candidate) => candidate.id === id);
      const pathname = currentPathname();
      if (pathname !== lastPathname) {
        lastPathname = pathname;
        removeInjectedButtons();
        scheduleReconcile(0);
        return;
      }
      if (!definition || !isEligibleLeadPath(pathname)) {
        removeInjectedButtons();
        return;
      }

      // Re-read the live DOM on every click; nothing from a previous lead is kept.
      const requestElement = findRequestDetails(documentObject, view);
      const kayakElement = findKayakElement(requestElement, view);
      if (!requestElement || !kayakElement || clickedButton.parentNode !== kayakElement.parentNode) {
        applyButtonState(clickedButton, { ok: false, title: titles(definition.site).missingRequest });
        scheduleReconcile(0);
        return;
      }

      const result = evaluateRequest(requestElement)[id];
      applyButtonState(clickedButton, result);
      if (result.ok) openSearch(result.url);
    }

    function ensureButtonsAfter(kayakElement) {
      const existing = allInjectedButtons();
      const placed = [];
      let anchor = findAnchor(kayakElement);

      for (const definition of BUTTONS) {
        let button =
          existing.find(
            (candidate) =>
              candidate.getAttribute(BUTTON_MARKER) === definition.id &&
              candidate.parentNode === anchor.parentNode &&
              candidate.previousElementSibling === anchor,
          ) ||
          existing.find((candidate) => candidate.getAttribute(BUTTON_MARKER) === definition.id) ||
          createButton(documentObject, definition, handleButtonClick);

        if (button.parentNode !== anchor.parentNode || button.previousElementSibling !== anchor) {
          anchor.parentNode.insertBefore(button, anchor.nextSibling);
        }
        placed.push(button);
        anchor = button;
      }

      const host = kayakElement.parentElement;
      if (kayakElement.getAttribute('data-flx-brand') !== 'kayak') {
        kayakElement.setAttribute('data-flx-brand', 'kayak'); // coloured by brand.css
      }
      if (kayakElement.hasAttribute('title')) kayakElement.removeAttribute('title'); // no hover pop-up
      if (host.getAttribute(HOST_MARKER) !== 'v1') host.setAttribute(HOST_MARKER, 'v1');
      removeInjectedButtons(placed);
      return { host, buttons: placed };
    }

    // If the header row can't fit all buttons, tighten button padding (twice at most).
    function fitHost(host) {
      if (!host || typeof host.scrollWidth !== 'number' || !host.clientWidth) return;
      const level = Number(host.getAttribute(COMPACT_MARKER) || 0);
      if (level < 2 && host.scrollWidth > host.clientWidth + 1) {
        host.setAttribute(COMPACT_MARKER, String(level + 1));
        if (setTimeoutFunction) setTimeoutFunction(() => fitHost(host), 0);
      }
    }

    function reconcile() {
      debounceTimer = null;

      const pathname = currentPathname();
      if (!lastPathname) lastPathname = pathname;

      if (!documentObject || !isEligibleLeadPath(pathname)) {
        removeInjectedButtons();
        return null;
      }

      const requestElement = findRequestDetails(documentObject, view);
      const kayakElement = findKayakElement(requestElement, view);
      if (!requestElement || !kayakElement || !kayakElement.parentNode) {
        removeInjectedButtons();
        return null;
      }

      const { host, buttons } = ensureButtonsAfter(kayakElement);
      const results = evaluateRequest(requestElement);
      for (const button of buttons) {
        applyButtonState(button, results[button.getAttribute(BUTTON_MARKER)]);
      }
      fitHost(host);
      return buttons;
    }

    function scheduleReconcile(delay) {
      if (!setTimeoutFunction) return reconcile();
      if (debounceTimer !== null && clearTimeoutFunction) clearTimeoutFunction(debounceTimer);
      debounceTimer = setTimeoutFunction(reconcile, Number.isFinite(delay) ? delay : debounceMs);
      return null;
    }

    function mutationIsOnlyOurs(mutation) {
      if (mutation.type === 'attributes') {
        return Boolean(mutation.target && mutation.target.closest && mutation.target.closest(BUTTON_SELECTOR));
      }
      if (mutation.type !== 'childList') return false;

      const changedNodes = [
        ...Array.from(mutation.addedNodes || []),
        ...Array.from(mutation.removedNodes || []),
      ];
      return (
        changedNodes.length > 0 &&
        changedNodes.every(
          (node) =>
            node.nodeType === 1 &&
            (node.matches(BUTTON_SELECTOR) || (node.closest && node.closest(BUTTON_SELECTOR))),
        )
      );
    }

    function handleMutations(mutations) {
      if (mutations.length && mutations.every(mutationIsOnlyOurs)) return;
      scheduleReconcile();
    }

    function handlePathPoll() {
      const pathname = currentPathname();
      if (pathname !== lastPathname) {
        lastPathname = pathname;
        removeInjectedButtons();
        reconcile();
      }
    }

    function start() {
      if (started || !documentObject) return controller;
      started = true;
      lastPathname = currentPathname();

      if (MutationObserverConstructor && documentObject.documentElement) {
        observer = new MutationObserverConstructor(handleMutations);
        observer.observe(documentObject.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
      if (root && typeof root.addEventListener === 'function') {
        root.addEventListener('pageshow', scheduleReconcile);
        root.addEventListener('popstate', handlePathPoll);
      }
      if (setIntervalFunction) pathTimer = setIntervalFunction(handlePathPoll, pathPollMs);

      reconcile();
      return controller;
    }

    function stop() {
      if (!started) return;
      started = false;
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (debounceTimer !== null && clearTimeoutFunction) {
        clearTimeoutFunction(debounceTimer);
        debounceTimer = null;
      }
      if (pathTimer !== null && clearIntervalFunction) {
        clearIntervalFunction(pathTimer);
        pathTimer = null;
      }
      if (root && typeof root.removeEventListener === 'function') {
        root.removeEventListener('pageshow', scheduleReconcile);
        root.removeEventListener('popstate', handlePathPoll);
      }
      removeInjectedButtons();
    }

    const controller = Object.freeze({ start, stop, reconcile, scheduleReconcile, handlePathPoll });
    return controller;
  }

  function autoInit(root) {
    if (!root || !root.document) return null;
    if (root[AUTO_CONTROLLER_KEY]) return root[AUTO_CONTROLLER_KEY];
    const controller = createController({ root });
    root[AUTO_CONTROLLER_KEY] = controller;
    controller.start();
    return controller;
  }

  return Object.freeze({
    BUTTONS,
    BUTTON_MARKER,
    BUTTON_SELECTOR,
    HOST_MARKER,
    REQUEST_SELECTOR,
    isEligibleLeadPath,
    findRequestDetails,
    readRequestDetails,
    findKayakElement,
    safeFailureTitle,
    resolveSearches,
    createController,
    autoInit,
  });
});
