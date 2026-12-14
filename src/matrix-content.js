(function attachMatrixLeadInjector(globalScope, factory) {
  'use strict';

  const api = factory();
  const isCommonJs =
    typeof module === 'object' && module !== null && module.exports;

  if (isCommonJs) {
    module.exports = api;
  }

  if (globalScope) {
    globalScope.MatrixLeadInjector = api;
  }

  // Chrome loads this file after matrix-core.js. Requiring it from a test must
  // stay side-effect free, even when the test supplies a synthetic document.
  if (!isCommonJs && globalScope && globalScope.document && globalScope.location) {
    api.autoInit(globalScope);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi() {
  'use strict';

  const BUTTON_MARKER = 'data-matrix-lead-button';
  const BUTTON_MARKER_VALUE = 'v1';
  const BUTTON_SELECTOR = `[${BUTTON_MARKER}="${BUTTON_MARKER_VALUE}"]`;
  const HOST_MARKER = 'data-matrix-lead-host';
  const HOST_SELECTOR = `[${HOST_MARKER}="${BUTTON_MARKER_VALUE}"]`;
  const BUTTON_CLASS = 'matrix-lead-button';
  const REQUEST_SELECTOR = '.request-details-card, .request-details';
  const LEAD_PATH_PATTERN = /^\/leads\/\d+\/?$/;
  const DEFAULT_DEBOUNCE_MS = 150;
  const DEFAULT_PATH_POLL_MS = 500;
  const AUTO_CONTROLLER_KEY = '__matrixLeadButtonControllerV1__';

  const TITLES = Object.freeze({
    ready: 'Open this request in ITA Matrix',
    missingRequest: 'Matrix unavailable: request details were not found.',
    coreUnavailable: 'Matrix unavailable: the search module is not ready.',
    invalidRoute: 'Matrix unavailable: the route format is not supported.',
    invalidDates: 'Matrix unavailable: the dates do not match the route.',
    invalidPassengers:
      'Matrix unavailable: the passenger format is not supported.',
    invalidCabin: 'Matrix unavailable: the cabin is not supported.',
    unsupportedRequest:
      'Matrix unavailable: this request format is not supported.',
    invalidSearch: 'Matrix unavailable: the search could not be prepared.',
  });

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

    // SPA frameworks can briefly retain the previous view. The newest visible
    // match is normally appended last, so prefer it without reading any other
    // page content.
    return visibleMatches.at(-1) || matches.at(-1) || null;
  }

  function readRequestDetails(requestElement) {
    if (!requestElement) {
      return '';
    }

    // Current FlyLuxury CRM layout: each flight leg is a request-segment with
    // separate route/date spans, while passenger and cabin details live in
    // request-meta. Build the exact four-line format consumed by matrix-core.
    if (typeof requestElement.querySelectorAll === 'function' && typeof requestElement.querySelector === 'function') {
      const segments = Array.from(requestElement.querySelectorAll('.request-segment'));
      const routePairs = segments.map((segment) => {
        const routeElement = segment.querySelector('.request-route');
        const dateElement = segment.querySelector('.request-date');
        const routeText = collapseWhitespace(routeElement && routeElement.textContent)
          .replace(/[\u2192\u2794]/g, '-')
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

        const adultMatch = metaText.match(/(\d+)\s*Adults?/i);
        const childMatch = metaText.match(/(\d+)\s*Child(?:ren)?\b/i);
        const passengerParts = [];
        if (adultMatch) passengerParts.push(`(Ax${adultMatch[1]})`);
        if (childMatch) passengerParts.push(`(Cx${childMatch[1]})`);
        const cabinMatch = metaText.match(/(Premium\s+Economy|Business|First|Economy|Coach)(?:\s+Class)?/i);
        if (passengerParts.length && cabinMatch) {
          const cabin = `${cabinMatch[1]} class`;
          return [
            routeGroups.join(' / '),
            validPairs.map((pair) => pair.date).join(' - '),
            passengerParts.join(' '),
            cabin,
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

    // Current CRM places Kayak inside the request-details-card header.
    // Prefer that exact button before checking the legacy preceding-sibling layout.
    const inCardKayak = elementAndInteractiveDescendants(requestElement).find(
      (element) => isKayakElement(element) && !isElementHidden(element, view),
    );
    if (inCardKayak) {
      return inCardKayak;
    }

    // Older CRM builds placed the Request Details header (and Kayak)
    // immediately before the request-details content.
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

  function extractErrorCode(value) {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      return value;
    }

    if (typeof value.code === 'string') {
      return value.code;
    }

    if (value.error && typeof value.error.code === 'string') {
      return value.error.code;
    }

    return '';
  }

  function safeFailureTitle(value) {
    const code = extractErrorCode(value).toUpperCase();

    if (/ROUTE|IATA|AIRPORT|SLICE/.test(code)) {
      return TITLES.invalidRoute;
    }
    if (/DATE|YEAR|CARDINALITY/.test(code)) {
      return TITLES.invalidDates;
    }
    if (/PAX|PASSENGER|ADULT|CHILD/.test(code)) {
      return TITLES.invalidPassengers;
    }
    if (/CABIN|CLASS/.test(code)) {
      return TITLES.invalidCabin;
    }
    if (/REQUEST|FORMAT|PARSE|LINE|UNKNOWN/.test(code)) {
      return TITLES.unsupportedRequest;
    }
    return TITLES.invalidSearch;
  }

  function unwrapCoreResult(result) {
    if (typeof result === 'string') {
      return { ok: true, value: result };
    }

    if (!result || typeof result !== 'object') {
      return { ok: false, error: result };
    }

    if (result.ok === false) {
      return { ok: false, error: result.error || result };
    }

    if (result.ok === true && Object.hasOwn(result, 'value')) {
      return { ok: true, value: result.value };
    }

    if (typeof result.url === 'string') {
      return { ok: true, value: result.url };
    }

    if (typeof result.searchUrl === 'string') {
      return { ok: true, value: result.searchUrl };
    }

    return { ok: true, value: result };
  }

  function isAllowedMatrixUrl(value) {
    if (typeof value !== 'string') {
      return false;
    }

    try {
      const parsed = new URL(value);
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'matrix.itasoftware.com' &&
        parsed.pathname === '/search' &&
        parsed.searchParams.has('search') &&
        parsed.searchParams.get('mlbAuto') === '1' &&
        parsed.searchParams.get('mlbVersion') === '1.0.6'
      );
    } catch (_error) {
      return false;
    }
  }

  function resolveMatrixSearch(core, requestText, now) {
    if (!core || typeof core !== 'object') {
      return { ok: false, title: TITLES.coreUnavailable };
    }

    try {
      let urlResult;

      if (typeof core.parseAndBuild === 'function') {
        urlResult = unwrapCoreResult(core.parseAndBuild(requestText, now));
      } else if (
        typeof core.parseRequestDetails === 'function' &&
        typeof core.buildMatrixUrl === 'function'
      ) {
        const parsedResult = unwrapCoreResult(
          core.parseRequestDetails(requestText, now),
        );
        if (!parsedResult.ok) {
          return {
            ok: false,
            title: safeFailureTitle(parsedResult.error),
          };
        }
        urlResult = unwrapCoreResult(core.buildMatrixUrl(parsedResult.value));
      } else {
        return { ok: false, title: TITLES.coreUnavailable };
      }

      if (!urlResult.ok) {
        return { ok: false, title: safeFailureTitle(urlResult.error) };
      }

      if (!isAllowedMatrixUrl(urlResult.value)) {
        return { ok: false, title: TITLES.invalidSearch };
      }

      return { ok: true, url: urlResult.value, title: TITLES.ready };
    } catch (error) {
      return { ok: false, title: safeFailureTitle(error) };
    }
  }

  function createButton(documentObject, clickHandler) {
    const button = documentObject.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.setAttribute(BUTTON_MARKER, BUTTON_MARKER_VALUE);
    button.setAttribute('aria-label', 'Open this request in ITA Matrix');
    button.textContent = 'Matrix';
    button.addEventListener('click', clickHandler);
    return button;
  }

  function applyButtonState(button, result) {
    const isReady = Boolean(result && result.ok);
    const title = result && result.title ? result.title : TITLES.invalidSearch;
    const state = isReady ? 'ready' : 'disabled';

    if (button.disabled !== !isReady) {
      button.disabled = !isReady;
    }
    // No hover pop-up: the reason is kept in an attribute instead of title.
    if (button.hasAttribute('title')) {
      button.removeAttribute('title');
    }
    if (button.getAttribute('data-matrix-reason') !== title) {
      button.setAttribute('data-matrix-reason', title);
    }
    if (button.getAttribute('data-matrix-lead-state') !== state) {
      button.setAttribute('data-matrix-lead-state', state);
    }
  }

  function createController(options) {
    const settings = options || {};
    const root = settings.root ||
      (typeof globalThis !== 'undefined' ? globalThis : null);
    const documentObject = settings.document || (root && root.document);
    const view = settings.view || (documentObject && documentObject.defaultView) || root;
    const debounceMs = Number.isFinite(settings.debounceMs)
      ? settings.debounceMs
      : DEFAULT_DEBOUNCE_MS;
    const pathPollMs = Number.isFinite(settings.pathPollMs)
      ? settings.pathPollMs
      : DEFAULT_PATH_POLL_MS;
    const setTimeoutFunction =
      settings.setTimeout || (root && root.setTimeout && root.setTimeout.bind(root));
    const clearTimeoutFunction =
      settings.clearTimeout ||
      (root && root.clearTimeout && root.clearTimeout.bind(root));
    const setIntervalFunction =
      settings.setInterval ||
      (root && root.setInterval && root.setInterval.bind(root));
    const clearIntervalFunction =
      settings.clearInterval ||
      (root && root.clearInterval && root.clearInterval.bind(root));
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
      return settings.core || (root && root.MatrixLeadCore);
    }

    function allInjectedButtons() {
      if (!documentObject || typeof documentObject.querySelectorAll !== 'function') {
        return [];
      }
      return Array.from(documentObject.querySelectorAll(BUTTON_SELECTOR));
    }

    function removeInjectedButtons(exceptButton) {
      for (const button of allInjectedButtons()) {
        if (button !== exceptButton) {
          button.remove();
        }
      }

      if (documentObject && typeof documentObject.querySelectorAll === 'function') {
        const retainedHost = exceptButton && exceptButton.parentElement;
        for (const host of documentObject.querySelectorAll(HOST_SELECTOR)) {
          if (host !== retainedHost) {
            if (typeof host.removeAttribute === 'function') {
              host.removeAttribute(HOST_MARKER);
            } else if (host.attributes && typeof host.attributes.delete === 'function') {
              host.attributes.delete(HOST_MARKER);
            }
          }
        }
      }
    }

    function evaluateRequest(requestElement) {
      const requestText = readRequestDetails(requestElement);
      if (!requestText) {
        return { ok: false, title: TITLES.missingRequest };
      }
      return resolveMatrixSearch(currentCore(), requestText, new Date());
    }

    function openMatrix(url) {
      if (typeof settings.openWindow === 'function') {
        return settings.openWindow(url, '_blank', 'noopener');
      }
      if (root && typeof root.open === 'function') {
        const openedWindow = root.open(url, '_blank', 'noopener');
        if (openedWindow) {
          try {
            openedWindow.opener = null;
          } catch (_error) {
            // noopener is already requested in the window.open feature string.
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
      const pathname = currentPathname();
      if (pathname !== lastPathname) {
        lastPathname = pathname;
        removeInjectedButtons();
        scheduleReconcile(0);
        return;
      }
      if (!isEligibleLeadPath(pathname)) {
        removeInjectedButtons();
        return;
      }

      // Resolve the live DOM and parse it again inside the trusted user click.
      // No URL or request data from a previous lead is retained.
      const requestElement = findRequestDetails(documentObject, view);
      const kayakElement = findKayakElement(requestElement, view);
      if (
        !requestElement ||
        !kayakElement ||
        clickedButton.parentNode !== kayakElement.parentNode ||
        clickedButton.previousElementSibling !== kayakElement
      ) {
        applyButtonState(clickedButton, {
          ok: false,
          title: TITLES.missingRequest,
        });
        scheduleReconcile(0);
        return;
      }

      const result = evaluateRequest(requestElement);
      applyButtonState(clickedButton, result);
      if (result.ok) {
        openMatrix(result.url);
      }
    }

    function ensureButtonAfter(kayakElement) {
      const buttons = allInjectedButtons();
      let button = buttons.find(
        (candidate) =>
          candidate.parentNode === kayakElement.parentNode &&
          candidate.previousElementSibling === kayakElement,
      );

      if (!button) {
        button = buttons[0] || createButton(documentObject, handleButtonClick);
        kayakElement.parentNode.insertBefore(button, kayakElement.nextSibling);
      }

      kayakElement.parentElement.setAttribute(HOST_MARKER, BUTTON_MARKER_VALUE);
      removeInjectedButtons(button);
      return button;
    }

    function reconcile() {
      debounceTimer = null;

      const pathname = currentPathname();
      if (!lastPathname) {
        lastPathname = pathname;
      }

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

      const button = ensureButtonAfter(kayakElement);
      applyButtonState(button, evaluateRequest(requestElement));
      return button;
    }

    function scheduleReconcile(delay) {
      if (!setTimeoutFunction) {
        return reconcile();
      }

      if (debounceTimer !== null && clearTimeoutFunction) {
        clearTimeoutFunction(debounceTimer);
      }
      debounceTimer = setTimeoutFunction(
        reconcile,
        Number.isFinite(delay) ? delay : debounceMs,
      );
      return null;
    }

    function mutationIsOnlyOurs(mutation) {
      if (mutation.type === 'attributes') {
        return Boolean(
          mutation.target && mutation.target.closest &&
            mutation.target.closest(BUTTON_SELECTOR),
        );
      }

      if (mutation.type !== 'childList') {
        return false;
      }

      const changedNodes = [
        ...Array.from(mutation.addedNodes || []),
        ...Array.from(mutation.removedNodes || []),
      ];
      return (
        changedNodes.length > 0 &&
        changedNodes.every(
          (node) =>
            node.nodeType === 1 &&
            (node.matches(BUTTON_SELECTOR) ||
              (node.closest && node.closest(BUTTON_SELECTOR))),
        )
      );
    }

    function handleMutations(mutations) {
      if (mutations.length && mutations.every(mutationIsOnlyOurs)) {
        return;
      }
      scheduleReconcile();
    }

    function handlePathPoll() {
      const pathname = currentPathname();
      if (pathname !== lastPathname) {
        lastPathname = pathname;
        // Remove immediately so a button from lead A cannot be clicked during
        // the route transition, then reconcile against the live DOM only.
        removeInjectedButtons();
        reconcile();
      }
    }

    function start() {
      if (started || !documentObject) {
        return controller;
      }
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

      if (setIntervalFunction) {
        pathTimer = setIntervalFunction(handlePathPoll, pathPollMs);
      }

      reconcile();
      return controller;
    }

    function stop() {
      if (!started) {
        return;
      }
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

    const controller = Object.freeze({
      start,
      stop,
      reconcile,
      scheduleReconcile,
      handlePathPoll,
    });
    return controller;
  }

  function autoInit(root) {
    if (!root || !root.document) {
      return null;
    }

    if (root[AUTO_CONTROLLER_KEY]) {
      return root[AUTO_CONTROLLER_KEY];
    }

    const controller = createController({ root });
    root[AUTO_CONTROLLER_KEY] = controller;
    controller.start();
    return controller;
  }

  return Object.freeze({
    BUTTON_MARKER,
    BUTTON_MARKER_VALUE,
    BUTTON_SELECTOR,
    HOST_MARKER,
    HOST_SELECTOR,
    REQUEST_SELECTOR,
    TITLES,
    isEligibleLeadPath,
    findRequestDetails,
    readRequestDetails,
    findKayakElement,
    safeFailureTitle,
    isAllowedMatrixUrl,
    resolveMatrixSearch,
    createController,
    autoInit,
  });
});
