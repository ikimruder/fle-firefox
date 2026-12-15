// Lead tabs that never finish loading (the right side stays on a spinning icon until you refresh):
// when you switch to a lead tab, FLE watches for a few seconds and reloads it ONCE if it's still
// stuck. Failsafes:
//   - a lead that loaded is never touched (only a spinner that stays 4+ seconds, with no lead
//     content beside the left card);
//   - never while you have unsaved text (any box you typed in still holds text): a bar offers
//     Refresh instead;
//   - one automatic try per lead every 2 minutes; still stuck after that → "Lead didn't load –
//     Retry" bar, never a loop.
(() => {
  'use strict';
  if (window.__flxLeadUnstick) return;
  window.__flxLeadUnstick = true;

  const LEAD = /^\/leads\/\d+\/?$/;
  const TRIED_KEY = 'flxUnstickTried';
  const WAIT_MS = 4000;
  const RETRY_GAP_MS = 120000;

  const shown = (el) => {
    if (!el || !el.getClientRects().length) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && Number(style.opacity) > 0.05;
  };

  // A spinning loader in the page's main area: animated, roughly square, 16–120 px, not inside a
  // button or FLE's own parts.
  function spinner() {
    const candidates = document.querySelectorAll(
      '[class*="spinner" i], [class*="loader" i], [class*="loading" i], [role="progressbar"], svg, i, span, div',
    );
    for (const el of candidates) {
      if (el.closest('button, a, [role="button"], [id^="flx-"], [class*="flx-"]')) continue;
      const style = getComputedStyle(el);
      if (!style.animationName || style.animationName === 'none') continue;
      const box = el.getBoundingClientRect();
      if (box.width < 16 || box.width > 120 || Math.abs(box.width - box.height) > 8) continue;
      if (box.left < 330 || !shown(el)) continue; // the left card (client details) isn't the stuck part
      return el;
    }
    return null;
  }

  // Lead content beside the left card: real text right of it (comments, quotes, logs…).
  function contentBeside() {
    let text = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node && text < 120; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('header, nav, [id^="flx-"], [class*="flx-"]') || !node.nodeValue.trim()) continue;
      const box = parent.getBoundingClientRect();
      if (box.left >= 330 && box.top > 80 && shown(parent)) text += node.nodeValue.trim().length;
    }
    return text >= 120;
  }

  function unsavedText() {
    for (const el of document.querySelectorAll('[data-flx-typed]')) {
      const value = 'value' in el ? el.value : el.textContent;
      if (String(value || '').trim()) return true;
    }
    return false;
  }

  function tried() {
    try {
      const all = JSON.parse(sessionStorage.getItem(TRIED_KEY) || '{}');
      return all[location.pathname] || 0;
    } catch (_error) {
      return 0;
    }
  }
  function markTried() {
    try {
      const all = JSON.parse(sessionStorage.getItem(TRIED_KEY) || '{}');
      all[location.pathname] = Date.now();
      sessionStorage.setItem(TRIED_KEY, JSON.stringify(all));
    } catch (_error) {
      // no record: the bar shows instead of a second automatic try
    }
  }

  function bar(message) {
    let box = document.getElementById('flx-unstick-bar');
    if (box) return;
    box = document.createElement('div');
    box.id = 'flx-unstick-bar';
    box.style.cssText =
      'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;' +
      'padding:9px 10px 9px 16px;border-radius:999px;background:#1f2329;color:#fff;font:500 13px/1.2 Arial,Helvetica,sans-serif;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.28)';
    box.textContent = message;
    const retry = document.createElement('button');
    retry.textContent = 'Retry';
    retry.style.cssText = 'all:unset;cursor:pointer;padding:6px 14px;border-radius:999px;background:#fff;color:#1f2329;font-weight:700';
    retry.addEventListener('click', () => location.reload());
    const close = document.createElement('button');
    close.textContent = '✕';
    close.title = 'Close';
    close.style.cssText = 'all:unset;cursor:pointer;padding:4px 8px;opacity:.7';
    close.addEventListener('click', () => box.remove());
    box.append(retry, close);
    document.body.appendChild(box);
  }

  let checking = false;
  async function check() {
    if (checking || document.visibilityState !== 'visible' || !LEAD.test(location.pathname)) return;
    checking = true;
    try {
      const path = location.pathname;
      // Stuck = a spinner and no lead content, still true after WAIT_MS (checked twice).
      for (let i = 0; i < 2; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, WAIT_MS / 2));
        if (location.pathname !== path || document.visibilityState !== 'visible') return;
        if (!spinner() || contentBeside()) return;
      }
      if (unsavedText()) {
        bar('This lead didn’t finish loading. You have unsaved text, so FLE didn’t refresh it.');
        return;
      }
      if (Date.now() - tried() < RETRY_GAP_MS) {
        bar('This lead didn’t load.');
        return;
      }
      markTried();
      location.reload();
    } finally {
      checking = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      const old = document.getElementById('flx-unstick-bar');
      if (old) old.remove();
      check();
    }
  }, 500);
  check();
})();
