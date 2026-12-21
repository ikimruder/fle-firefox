// Kayak flight results (www.kayak.com / kayak.com):
//  - ticks "Airlines only" under Booking sites once per search, after the results finish loading,
//    so online travel agencies drop out. Untick it and FLE leaves that search alone.
//  - hides the ad cards Kayak puts between the results (anything marked "Ad" or "Sponsored").
// The ad networks Kayak loads are blocked in fc-block-rules.json.
(() => {
  'use strict';
  if (window.__flxKayakTidy) return;
  window.__flxKayakTidy = true;

  const RESULTS_PATH = /^\/flights\/[A-Za-z0-9,]+-[A-Za-z0-9,]+\//; // /flights/JFK-LAX/2027-02-10…
  const DONE_KEY = 'flxKayakAirlinesOnly'; // sessionStorage: searches already set
  const ONLY_ID = 'valueSetFilter-vertical-providers-ONLY_DIRECT';
  const LOADING = /comparing flight sites/i;
  const RESULT_ITEM = '[class*="result-item-container"]';
  const AD_LABEL = /^(ad|sponsored)$/i;
  const AD_ATTR = 'data-flx-kayak-ad';
  const MAX_WAIT_MS = 60000;
  const STABLE_MS = 5000; // Kayak can leave "Comparing flight sites…" up: no new results for this long counts as loaded
  const SETTLE_MS = 1500;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const text = (element) => String((element && element.textContent) || '').replace(/\s+/g, ' ').trim();

  // ---------- ads ----------
  const style = document.createElement('style');
  style.textContent = `[${AD_ATTR}]{display:none!important}`;
  (document.head || document.documentElement).appendChild(style);

  function hasAdBadge(item) {
    for (const node of item.querySelectorAll('span,div')) {
      if (node.childElementCount === 0 && AD_LABEL.test(text(node))) return true;
    }
    return false;
  }

  function hideAds() {
    for (const item of document.querySelectorAll(RESULT_ITEM)) {
      if (hasAdBadge(item)) item.setAttribute(AD_ATTR, '');
      else if (item.hasAttribute(AD_ATTR)) item.removeAttribute(AD_ATTR); // Kayak reused it for a flight
    }
  }

  let adTimer = null;
  new MutationObserver(() => {
    if (adTimer === null) adTimer = setTimeout(() => { adTimer = null; hideAds(); }, 250);
  }).observe(document.documentElement, { childList: true, subtree: true });
  hideAds();

  // ---------- "Airlines only" ----------
  const searchKey = () => location.pathname;
  function doneSet() {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(DONE_KEY) || '[]'));
    } catch (_error) {
      return new Set();
    }
  }
  function markDone(key) {
    const done = doneSet();
    done.add(key);
    try {
      sessionStorage.setItem(DONE_KEY, JSON.stringify(Array.from(done).slice(-50)));
    } catch (_error) {
      // storage off: it may tick again on reload, nothing breaks
    }
  }
  // A Booking sites choice is already in the address (yours, or Kayak's own link).
  const providersChosen = () => /(?:^|[?&])fs=[^&]*providers/i.test(decodeURIComponent(location.search));

  async function waitFor(find, ms) {
    for (const until = Date.now() + ms; Date.now() < until; ) {
      const found = find();
      if (found) return found;
      await sleep(200);
    }
    return null;
  }

  const pricedCount = () =>
    Array.from(document.querySelectorAll(RESULT_ITEM)).filter((item) => !item.hasAttribute(AD_ATTR) && /\$\s?[\d,]+/.test(item.innerText || '')).length;

  // Results are in: Kayak says it's done comparing, or no new results came for a few seconds.
  async function waitForResults() {
    let last = -1;
    let stableSince = Date.now();
    for (const until = Date.now() + MAX_WAIT_MS; Date.now() < until; ) {
      const count = pricedCount();
      if (count !== last) {
        last = count;
        stableSince = Date.now();
      }
      const comparing = LOADING.test(document.body ? document.body.innerText : '');
      if (count > 0 && (!comparing || Date.now() - stableSince >= STABLE_MS)) return true;
      await sleep(500);
    }
    return pricedCount() > 0;
  }

  const onlyLabel = () => document.getElementById(`${ONLY_ID}-label`) || document.querySelector(`label[for="${ONLY_ID}"]`);

  async function tickAirlinesOnly() {
    // Wide window: "Booking sites" in the left filters (opens, then the tick applies at once).
    const title = Array.from(document.querySelectorAll('[role="button"][aria-expanded]')).find((b) => /^booking sites$/i.test(text(b)));
    if (title) {
      if (title.getAttribute('aria-expanded') === 'false') title.click();
      const input = await waitFor(() => document.getElementById(ONLY_ID), 4000);
      const label = onlyLabel();
      if (!input || !label) return false;
      if (!input.checked) label.click();
      return true;
    }
    // Narrow window: the "Booking sites" button opens a panel with Apply.
    const chip = document.getElementById('chip_providers-section');
    if (!chip) return false;
    chip.click();
    const label = await waitFor(onlyLabel, 4000);
    const input = document.getElementById(ONLY_ID);
    if (!label || !input) return false;
    if (!input.checked) label.click();
    await sleep(300);
    const panel = label.closest('[role="dialog"]') || document;
    const apply = Array.from(panel.querySelectorAll('button,[role="button"]')).find((b) => /^apply$/i.test(text(b)));
    if (apply) apply.click();
    return true;
  }

  let running = false;
  async function run() {
    if (running || !RESULTS_PATH.test(location.pathname)) return;
    const key = searchKey();
    if (doneSet().has(key)) return;
    if (providersChosen()) {
      markDone(key);
      return;
    }
    running = true;
    try {
      const loaded = await waitForResults();
      if (!loaded || searchKey() !== key) return;
      await sleep(SETTLE_MS); // let the last booking sites come in
      if (searchKey() !== key || providersChosen()) return;
      if (await tickAirlinesOnly()) markDone(key);
    } finally {
      running = false;
    }
  }

  // Kayak changes searches without reloading the page: check again when the address changes.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      run();
    }
  }, 1000);
  run();
})();
