(function basisLauncher(root, factory) {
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

  // Runs on Basis (agentsearch.vercel.app) only for pages opened by the CRM
  // Basis button (marker blb=1).
  //
  // 1. Search page: Basis has already filled its form from the link, keeping
  //    the agent's own saved programs. This ticks "Check hidden city and
  //    upgrade fares" when the link asks for it (Basis can't apply that from
  //    the link, because the checkbox appears only after the account loads),
  //    then presses Search once.
  // 2. Two-city leads (blbaf=DFW-VCE,FCO-DFW): once results load, it opens the
  //    Airports filter and leaves only the right airports ticked (outbound
  //    arrives at VCE, return leaves from FCO), then closes the filter. If
  //    anything there looks different from expected, it changes nothing.
  const MARKER = 'blb';
  const AIRPORT_PLAN_PARAM = 'blbaf';
  const PLAN_STORAGE_KEY = 'flxBasisAirportPlan';
  const MAX_WAIT_MS = 20000;
  const SETTLE_MS = 400;
  const HC_WAIT_MS = 4000; // how long to wait for the hidden-city checkbox to appear
  const HC_LABEL = /check hidden city/i;
  const FILTER_MAX_WAIT_MS = 120000; // results can take a while to stream in
  const FILTER_POLL_MS = 300;
  const DIALOG_WAIT_MS = 6000;
  const MAX_FILTER_CLICKS = 12;
  const RESULTS_READY = /showing\s+\d|no flights found/i;
  const SECTION_HEADING = /^(.+?)\s+to\s+(.+?)\s*-\s*(Departure|Arrival)$/i;

  function normalized(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function urlOf(locationObject) {
    try {
      return new URL(locationObject.href);
    } catch (_error) {
      return null;
    }
  }

  function isMarkedSearchPage(locationObject) {
    const url = urlOf(locationObject);
    return Boolean(
      url &&
        url.hostname === 'agentsearch.vercel.app' &&
        url.pathname === '/search' &&
        url.searchParams.get(MARKER) === '1' &&
        url.searchParams.get('s'),
    );
  }

  function wantsHiddenCity(locationObject) {
    try {
      const encoded = urlOf(locationObject).searchParams.get('s');
      const decoded = typeof atob === 'function'
        ? atob(encoded)
        : Buffer.from(encoded, 'base64').toString('utf8');
      return JSON.parse(decoded).enableHC === true;
    } catch (_error) {
      return false;
    }
  }

  // "DFW-VCE,FCO-DFW" -> [{origin:'DFW',dest:'VCE'},{origin:'FCO',dest:'DFW'}]
  function parseAirportPlan(value) {
    const match = /^([A-Z]{3})-([A-Z]{3}),([A-Z]{3})-([A-Z]{3})$/.exec(String(value || ''));
    if (!match) return null;
    return [
      { origin: match[1], dest: match[2] },
      { origin: match[3], dest: match[4] },
    ];
  }

  function isShown(element) {
    return typeof element.getClientRects !== 'function' || element.getClientRects().length > 0;
  }

  function findButtonByText(documentObject, text) {
    return (
      Array.from(documentObject.querySelectorAll('button, [role="button"]')).find(
        (button) =>
          normalized(button.textContent) === text &&
          !button.disabled &&
          button.getAttribute('aria-disabled') !== 'true' &&
          isShown(button),
      ) || null
    );
  }

  function findSearchButton(documentObject) {
    return findButtonByText(documentObject, 'Search');
  }

  function findHiddenCityCheckbox(documentObject) {
    for (const label of documentObject.querySelectorAll('label')) {
      if (!HC_LABEL.test(label.textContent || '')) continue;
      const box = label.querySelector('[role="checkbox"], input[type="checkbox"]');
      if (box && isShown(box)) return box;
    }
    return null;
  }

  function isChecked(box) {
    return (
      box.getAttribute('aria-checked') === 'true' ||
      box.getAttribute('data-state') === 'checked' ||
      box.checked === true
    );
  }

  function isDisabled(box) {
    return box.disabled === true || box.getAttribute('aria-disabled') === 'true' || box.hasAttribute('data-disabled');
  }

  function codesIn(text) {
    return normalized(text).match(/\b[A-Z]{3}\b/g) || [];
  }

  // Which airport a section heading should keep ticked, e.g.
  // "DFW to VCE, FCO - Arrival" -> 'VCE' for the plan DFW-VCE,FCO-DFW.
  function keptCodeForHeading(text, plan) {
    const match = SECTION_HEADING.exec(normalized(text));
    if (!match) return null;
    const from = codesIn(match[1]);
    const to = codesIn(match[2]);
    const isDeparture = /departure/i.test(match[3]);
    const [out, back] = plan;
    if (from.includes(out.origin) && to.includes(out.dest)) {
      return isDeparture ? out.origin : out.dest;
    }
    if (from.includes(back.origin) && to.includes(back.dest)) {
      return isDeparture ? back.origin : back.dest;
    }
    return null;
  }

  // The airport code of one checkbox row, e.g. "Fiumicino Airport - FCO".
  function rowCode(box, dialog) {
    const documentObject = box.ownerDocument;
    if (box.id) {
      const label = documentObject.querySelector(`label[for="${CSS.escape(box.id)}"]`);
      const code = label && /-\s*([A-Z]{3})\s*$/.exec(normalized(label.textContent));
      if (code) return code[1];
    }
    let element = box;
    for (let depth = 0; element && element !== dialog && depth < 5; depth += 1) {
      const text = normalized(element.textContent);
      const rows = text.match(/\s-\s[A-Z]{3}\b/g) || [];
      if (rows.length > 1) return null; // reached a container holding several rows
      const code = /-\s*([A-Z]{3})\s*$/.exec(text);
      if (code) return code[1];
      element = element.parentElement;
    }
    return null;
  }

  function findAirportsDialog(documentObject) {
    return (
      Array.from(documentObject.querySelectorAll('[role="dialog"], [role="alertdialog"]')).find(
        (dialog) => isShown(dialog) && /- (Departure|Arrival)/i.test(dialog.textContent || ''),
      ) || null
    );
  }

  // Checkboxes in the Airports dialog that need clicking to match the plan.
  function pendingAirportClicks(dialog, plan) {
    const headings = Array.from(dialog.querySelectorAll('*')).filter((element) => {
      if (!SECTION_HEADING.test(normalized(element.textContent))) return false;
      // deepest element holding the heading text
      return !Array.from(element.children).some((child) => SECTION_HEADING.test(normalized(child.textContent)));
    });
    if (!headings.length) return null;

    const boxes = Array.from(dialog.querySelectorAll('[role="checkbox"], input[type="checkbox"]'));
    const following = typeof Node !== 'undefined' ? Node.DOCUMENT_POSITION_FOLLOWING : 4;
    const sections = headings.map((heading, index) => ({
      index,
      kept: keptCodeForHeading(heading.textContent, plan),
      rows: [],
    }));

    for (const box of boxes) {
      let index = -1;
      headings.forEach((heading, i) => {
        if (heading.compareDocumentPosition(box) & following) index = i;
      });
      if (index === -1) continue;
      const code = rowCode(box, dialog);
      if (code) sections[index].rows.push({ box, code });
    }

    const clicks = [];
    for (const section of sections) {
      // Only touch a section we understand, and only if its kept airport is listed.
      if (!section.kept || !section.rows.some((row) => row.code === section.kept)) continue;
      for (const row of section.rows) {
        const shouldBeChecked = row.code === section.kept;
        if (isChecked(row.box) !== shouldBeChecked && !isDisabled(row.box)) {
          clicks.push({ ...row, key: `${section.index}:${row.code}` });
        }
      }
    }
    return { sectionCount: sections.length, clicks };
  }

  function closeDialog(root, dialog) {
    const close = Array.from(dialog.querySelectorAll('button')).find((button) => {
      const label = normalized(button.getAttribute('aria-label') || button.textContent);
      return /^(close|×|✕|x)$/i.test(label);
    });
    if (close) {
      close.click();
      return;
    }
    const escape = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true };
    dialog.dispatchEvent(new root.KeyboardEvent('keydown', escape));
    root.document.dispatchEvent(new root.KeyboardEvent('keydown', escape));
  }

  function storePlan(root, plan) {
    try {
      root.sessionStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify({ plan, at: Date.now() }));
    } catch (_error) {
      // Storage blocked: the in-page run still works.
    }
  }

  function takeStoredPlan(root) {
    try {
      const raw = root.sessionStorage.getItem(PLAN_STORAGE_KEY);
      root.sessionStorage.removeItem(PLAN_STORAGE_KEY);
      const saved = raw && JSON.parse(raw);
      return saved && Date.now() - saved.at < FILTER_MAX_WAIT_MS ? saved.plan : null;
    } catch (_error) {
      return null;
    }
  }

  function clearStoredPlan(root) {
    try {
      root.sessionStorage.removeItem(PLAN_STORAGE_KEY);
    } catch (_error) {
      // ignore
    }
  }

  // Phase 2: set the Airports filter on the results page.
  function filterAirports(root, plan) {
    const startedAt = Date.now();
    let step = 'results';
    let dialogWaitStart = 0;
    let clicks = 0;
    const clicked = new Set();
    let ownsDialog = false;

    function again(delay) {
      if (Date.now() - startedAt < FILTER_MAX_WAIT_MS) {
        root.setTimeout(tick, delay || FILTER_POLL_MS);
      } else {
        clearStoredPlan(root);
      }
    }

    function finish(dialog) {
      clearStoredPlan(root);
      if (dialog && ownsDialog) closeDialog(root, dialog);
    }

    function tick() {
      const documentObject = root.document;
      const onResults = root.location.pathname === '/flights';

      if (step === 'results') {
        const main = documentObject.querySelector('main') || documentObject.body;
        const text = onResults && main ? main.innerText || main.textContent || '' : '';
        if (/no flights found/i.test(text)) {
          finish(null);
          return;
        }
        if (!RESULTS_READY.test(text)) {
          again();
          return;
        }
        step = 'open';
      }

      if (step === 'open') {
        if (findAirportsDialog(documentObject)) {
          step = 'fix'; // already open (agent opened it)
        } else {
          const button = findButtonByText(documentObject, 'Airports');
          if (!button) {
            again();
            return;
          }
          button.click();
          ownsDialog = true;
          dialogWaitStart = Date.now();
          step = 'dialog';
          again(500);
          return;
        }
      }

      if (step === 'dialog') {
        if (!findAirportsDialog(documentObject)) {
          if (Date.now() - dialogWaitStart > DIALOG_WAIT_MS) {
            // Not the layout we expect: change nothing, close what we opened.
            const opened = Array.from(documentObject.querySelectorAll('[role="dialog"]')).find(isShown);
            finish(opened || null);
            return;
          }
          again();
          return;
        }
        step = 'fix';
      }

      if (step === 'fix') {
        const dialog = findAirportsDialog(documentObject);
        if (!dialog) {
          finish(null);
          return;
        }
        const pending = pendingAirportClicks(dialog, plan);
        // Each box is clicked at most once; if one didn't take, leave it.
        const next = pending && pending.clicks.find((row) => !clicked.has(row.key));
        if (!next || clicks >= MAX_FILTER_CLICKS) {
          finish(dialog);
          return;
        }
        clicked.add(next.key);
        clicks += 1;
        next.box.click();
        again(400); // let the filter apply, then re-read the dialog
      }
    }

    tick();
  }

  function start(root) {
    const url = urlOf(root.location);
    if (!url || url.hostname !== 'agentsearch.vercel.app') return false;

    // Results page loaded fresh (not via Basis's in-page navigation).
    if (url.pathname === '/flights') {
      const plan = takeStoredPlan(root);
      if (plan) {
        storePlan(root, plan);
        filterAirports(root, plan);
        return true;
      }
      return false;
    }

    if (!isMarkedSearchPage(root.location)) return false;

    const plan = parseAirportPlan(url.searchParams.get(AIRPORT_PLAN_PARAM));
    const startedAt = Date.now();
    let seenAt = 0;
    let hcDone = !wantsHiddenCity(root.location);

    function again() {
      if (Date.now() - startedAt < MAX_WAIT_MS) root.setTimeout(tick, 150);
    }

    function tick() {
      if (!isMarkedSearchPage(root.location)) return; // already moved on

      const button = findSearchButton(root.document);
      if (!button) {
        seenAt = 0;
        again();
        return;
      }

      // Basis renders the form only once it has the link's values; give its
      // state a moment to settle before touching anything.
      if (!seenAt) seenAt = Date.now();
      if (Date.now() - seenAt < SETTLE_MS) {
        again();
        return;
      }

      if (!hcDone) {
        const box = findHiddenCityCheckbox(root.document);
        if (box) {
          hcDone = true; // decided once, never toggled back
          if (!isChecked(box) && !isDisabled(box)) {
            box.click();
            seenAt = Date.now(); // let the tick register before searching
            again();
            return;
          }
        } else if (Date.now() - seenAt < HC_WAIT_MS) {
          again(); // the checkbox appears once the account has loaded
          return;
        } else {
          hcDone = true; // account can't use hidden city: search without it
        }
      }

      if (plan) storePlan(root, plan);
      button.click(); // Search, exactly once
      if (plan) filterAirports(root, plan);
    }

    tick();
    return true;
  }

  return Object.freeze({
    isMarkedSearchPage,
    wantsHiddenCity,
    parseAirportPlan,
    keptCodeForHeading,
    pendingAirportClicks,
    findSearchButton,
    findHiddenCityCheckbox,
    start,
  });
});
