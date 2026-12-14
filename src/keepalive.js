// Keeps FLE working in tabs that sit open for a long time.
//
// 1. If this page's copy of the extension has gone stale (the extension was
//    updated, reloaded or re-enabled while the tab was open), the page
//    refreshes itself the next time you switch to it. If you're looking at it,
//    or you've typed something in it, a small bar offers a Refresh instead.
// 2. CRM pages that sat in the background for 30 minutes or more refresh when
//    you come back to them (fresh data, and the extension's buttons are back).
//    Never while you have unsaved text on the page.
(() => {
  'use strict';
  if (window.__flxKeepalive) return;
  window.__flxKeepalive = true;

  const IS_CRM = location.hostname === 'crm.flyluxury.com';
  const STALE_AFTER_MS = 30 * 60 * 1000;
  const CHECK_EVERY_MS = 15000;
  let hiddenSince = document.visibilityState === 'hidden' ? Date.now() : null;

  function extensionAlive() {
    try {
      return Boolean(chrome && chrome.runtime && chrome.runtime.id);
    } catch (_error) {
      return false;
    }
  }

  // Marks the CRM text boxes you type in, so "Sleep tabs" (background.js) never puts a tab with
  // unsaved text to sleep. It's an attribute on the box, so it still counts after FLE is updated.
  if (IS_CRM) {
    document.addEventListener('input', (event) => {
      const field = event.target;
      if (event.isTrusted && field && field.setAttribute) field.setAttribute('data-flx-typed', '');
    }, true);
  }

  // Unsaved text: a visible text box or editable area with something in it.
  function hasTyping() {
    const fields = document.querySelectorAll(
      'textarea, input[type="text"], input[type="search"], input[type="email"], input:not([type]), [contenteditable="true"], [contenteditable=""]',
    );
    for (const field of fields) {
      if (!field.getClientRects().length) continue;
      const value = field.value != null ? field.value : field.textContent;
      if (String(value || '').trim()) return true;
    }
    return false;
  }

  function showBar(message) {
    if (document.getElementById('flx-refresh-bar')) return;
    const box = document.createElement('div');
    box.id = 'flx-refresh-bar';
    box.style.cssText =
      'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;' +
      'padding:9px 10px 9px 16px;border-radius:999px;background:#1f2329;color:#fff;font:500 13px/1.2 Arial,Helvetica,sans-serif;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.28)';
    box.textContent = message;
    const refresh = document.createElement('button');
    refresh.textContent = 'Refresh';
    refresh.style.cssText = 'all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;background:#2e6b55;color:#fff;font-weight:700';
    refresh.addEventListener('click', () => location.reload());
    const close = document.createElement('button');
    close.textContent = '✕';
    close.title = 'Dismiss';
    close.style.cssText = 'all:unset;cursor:pointer;padding:0 6px;opacity:.7';
    close.addEventListener('click', () => box.remove());
    box.append(refresh, close);
    (document.body || document.documentElement).appendChild(box);
  }

  function onVisible() {
    const awayFor = hiddenSince ? Date.now() - hiddenSince : 0;
    hiddenSince = null;
    if (!extensionAlive()) {
      if (hasTyping()) showBar('FLE was updated. Refresh this page to turn it back on.');
      else location.reload();
      return;
    }
    if (IS_CRM && awayFor >= STALE_AFTER_MS && !hasTyping()) location.reload();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenSince = Date.now();
    else onVisible();
  });

  // While you're on the page: if the extension goes stale, just offer a Refresh.
  const timer = setInterval(() => {
    if (document.visibilityState !== 'visible' || extensionAlive()) return;
    clearInterval(timer);
    showBar('FLE was updated. Refresh this page to turn it back on.');
  }, CHECK_EVERY_MS);
})();
