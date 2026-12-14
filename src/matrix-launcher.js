(function matrixLauncherBootstrap(root, factory) {
  'use strict';

  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root && root.document && root.location) {
    api.start(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function matrixLauncherFactory() {
  'use strict';

  const MATRIX_HOST = 'matrix.itasoftware.com';
  const AUTO_MARKER = 'mlbAuto';
  const VERSION_MARKER = 'mlbVersion';
  const EXTENSION_VERSION = '1.0.6';
  const MAX_WAIT_MS = 15000;
  const RANGE_OPEN_GRACE_POLLS = 8;
  const RANGE_OPEN_STALE_POLLS = 20;
  const RANGE_SELECTION_SETTLE_POLLS = 3;

  function decodePayload(encoded) {
    if (typeof encoded !== 'string' || !encoded || encoded.length > 12000) {
      return null;
    }

    try {
      const decoded =
        typeof atob === 'function'
          ? atob(encoded)
          : Buffer.from(encoded, 'base64').toString('utf8');
      return JSON.parse(decoded);
    } catch (_error) {
      return null;
    }
  }

  function isSafePayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return false;
    }
    if (Object.hasOwn(payload, 'solution') || Object.hasOwn(payload, 'session')) {
      return false;
    }
    if (!['one-way', 'round-trip', 'multi-city'].includes(payload.type)) {
      return false;
    }
    if (!Array.isArray(payload.slices) || payload.slices.length < 1 || payload.slices.length > 8) {
      return false;
    }

    return payload.slices.every((slice) => {
      const dates = slice && slice.dates;
      return (
        Array.isArray(slice && slice.origin) &&
        slice.origin.length === 1 &&
        /^[A-Z]{3}$/.test(slice.origin[0]) &&
        Array.isArray(slice.dest) &&
        slice.dest.length === 1 &&
        /^[A-Z]{3}$/.test(slice.dest[0]) &&
        dates &&
        /^\d{4}-\d{2}-\d{2}$/.test(dates.departureDate || '')
      );
    });
  }

  function findSearchButton(documentObject) {
    return Array.from(
      documentObject.querySelectorAll(
        'form button[type="submit"], button[value="Search"]',
      ),
    ).find(
      (button) => {
        const label =
          typeof button.querySelector === 'function'
            ? button.querySelector('.mdc-button__label')
            : null;
        const isMatrixSearch =
          button.getAttribute('value') === 'Search' ||
          normalizedText(label) === 'Search' ||
          normalizedText(button) === 'Search';

        return (
          isMatrixSearch &&
          isVisible(button) &&
          !button.disabled &&
          button.getAttribute('aria-disabled') !== 'true'
        );
      },
    ) || null;
  }

  function normalizedText(element) {
    return String(element && element.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isVisible(element) {
    if (!element || element.hidden) return false;
    if (typeof element.getClientRects === 'function') {
      return element.getClientRects().length > 0;
    }
    return true;
  }

  function findVisibleByRole(documentObject, role, text) {
    return Array.from(documentObject.querySelectorAll(`[role="${role}"]`)).find(
      (element) => isVisible(element) && normalizedText(element) === text,
    ) || null;
  }

  function hasVisibleExpandedCombobox(documentObject) {
    return Array.from(documentObject.querySelectorAll('[role="combobox"]')).some(
      (element) =>
        isVisible(element) &&
        typeof element.getAttribute === 'function' &&
        element.getAttribute('aria-expanded') === 'true',
    );
  }

  function clickSelectTrigger(control) {
    const selectTrigger =
      control && typeof control.querySelector === 'function'
        ? control.querySelector('.mat-mdc-select-trigger')
        : null;
    (selectTrigger || control).click();
  }

  function isMarkedSearchPage(root) {
    try {
      const currentUrl = new URL(root.location.href);
      return (
        currentUrl.pathname === '/search' &&
        currentUrl.searchParams.get(AUTO_MARKER) === '1' &&
        currentUrl.searchParams.get(VERSION_MARKER) === EXTENSION_VERSION
      );
    } catch (_error) {
      return false;
    }
  }

  function submitSearch(root, button) {
    button.click();

    // Native click is the primary Matrix path. Angular Material normally
    // navigates immediately; requestSubmit is a one-time fallback if that
    // click did not reach the owning form in this browser build.
    root.setTimeout(() => {
      if (!isMarkedSearchPage(root)) return;
      const form = button.form;
      if (form && typeof form.requestSubmit === 'function') {
        form.requestSubmit(button);
      }
    }, 1200);
  }

  function start(root) {
    let pageUrl;
    try {
      pageUrl = new URL(root.location.href);
    } catch (_error) {
      return false;
    }

    if (
      pageUrl.protocol !== 'https:' ||
      pageUrl.hostname !== MATRIX_HOST ||
      pageUrl.pathname !== '/search' ||
      pageUrl.searchParams.get(AUTO_MARKER) !== '1' ||
      pageUrl.searchParams.get(VERSION_MARKER) !== EXTENSION_VERSION ||
      !isSafePayload(decodePayload(pageUrl.searchParams.get('search')))
    ) {
      return false;
    }

    let finished = false;
    let waitingForRangeOption = false;
    let pendingRangeControl = null;
    let pendingRangePolls = 0;
    let rangeSelectionSettlePolls = 0;
    const startedAt = Date.now();

    function schedule() {
      if (!finished && Date.now() - startedAt < MAX_WAIT_MS) {
        root.setTimeout(advance, 150);
      }
    }

    function advance() {
      if (finished) return;

      // Give Angular time to commit the selected label before looking for the
      // next exact-date control. Without this grace a slow one-way form can
      // briefly expose the old label and be opened a second time.
      if (rangeSelectionSettlePolls > 0) {
        rangeSelectionSettlePolls -= 1;
        schedule();
        return;
      }

      // Matrix v5 must receive actual UI change events for every date-range
      // control. Loading an equivalent modifier from the URL alone can leave
      // a round-trip search without a newly created server-side solution.
      const expandedComboboxVisible = hasVisibleExpandedCombobox(root.document);
      const rangeOption =
        waitingForRangeOption || expandedComboboxVisible
          ? findVisibleByRole(root.document, 'option', '+/- 2 days')
          : null;
      if (rangeOption) {
        rangeOption.click();
        waitingForRangeOption = false;
        pendingRangeControl = null;
        pendingRangePolls = 0;
        rangeSelectionSettlePolls = RANGE_SELECTION_SETTLE_POLLS;
        schedule();
        return;
      }

      if (waitingForRangeOption) {
        // Matrix can render a one-way form before its Angular Material select
        // is ready to receive the first click. Allow a short asynchronous open
        // window, then retry only when the control still confirms it is closed.
        if (pendingRangeControl && pendingRangeControl.isConnected === false) {
          waitingForRangeOption = false;
          pendingRangeControl = null;
          pendingRangePolls = 0;
          schedule();
          return;
        }

        const menuIsOpen =
          pendingRangeControl &&
          typeof pendingRangeControl.getAttribute === 'function' &&
          pendingRangeControl.getAttribute('aria-expanded') === 'true';
        pendingRangePolls += 1;

        if (!menuIsOpen && pendingRangePolls >= RANGE_OPEN_GRACE_POLLS) {
          waitingForRangeOption = false;
          pendingRangeControl = null;
          pendingRangePolls = 0;
        } else if (menuIsOpen && pendingRangePolls >= RANGE_OPEN_STALE_POLLS) {
          // A visible select with no visible options is stale. Close it once;
          // the expanded-control guard below prevents Search while Angular is
          // still completing that close.
          clickSelectTrigger(pendingRangeControl);
          waitingForRangeOption = false;
          pendingRangeControl = null;
          pendingRangePolls = 0;
        }
        schedule();
        return;
      }

      const exactDateControl = findVisibleByRole(root.document, 'combobox', 'This day only');
      if (exactDateControl) {
        waitingForRangeOption = true;
        pendingRangeControl = exactDateControl;
        pendingRangePolls = 0;
        // The menu may have finished opening between a grace-window reset and
        // this retry pass. Reattach to it without toggling it closed.
        if (
          typeof exactDateControl.getAttribute !== 'function' ||
          exactDateControl.getAttribute('aria-expanded') !== 'true'
        ) {
          clickSelectTrigger(exactDateControl);
        }
        schedule();
        return;
      }

      // Never press Search through an Angular overlay that opened late after
      // a grace-window retry. A visible option will be picked up above.
      if (expandedComboboxVisible) {
        schedule();
        return;
      }

      const button = findSearchButton(root.document);
      if (!button) {
        schedule();
        return;
      }

      finished = true;
      submitSearch(root, button);
    }

    advance();
    return true;
  }

  return Object.freeze({
    decodePayload,
    isSafePayload,
    findSearchButton,
    findVisibleByRole,
    hasVisibleExpandedCombobox,
    clickSelectTrigger,
    isMarkedSearchPage,
    submitSearch,
    start,
  });
});
