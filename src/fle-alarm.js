// "FLE couldn't read this page – Report": shown when a site FLE works on seems to have changed its
// layout (FLE found the part it reads, but couldn't make sense of it). Report starts a Gmail draft
// to Evan with what failed and where, so a broken site is noticed before the whole team hits it.
// Once per page and kind of problem; the ✕ hides it.
(() => {
  'use strict';
  if (globalThis.FlyAlarm) return;
  const shownFor = new Set();

  function show(where, detail) {
    const key = `${location.pathname}|${where}`;
    if (shownFor.has(key) || !document.body) return;
    shownFor.add(key);
    // Also to Evan's People list (once a day per problem), without anyone pressing Report.
    try {
      chrome.runtime.sendMessage({ type: 'flx-report', kind: 'page', site: location.hostname, detail: `${String(where).slice(0, 80)}: ${String(detail).slice(0, 200)}` }, () => void chrome.runtime.lastError);
    } catch (_error) {
      // FLE was reloaded: this page still runs the old copy
    }
    let box = document.getElementById('flx-alarm');
    if (box) box.remove();
    box = document.createElement('div');
    box.id = 'flx-alarm';
    box.setAttribute('role', 'status');
    box.style.cssText =
      'position:fixed;left:16px;bottom:16px;z-index:2147483647;display:flex;align-items:center;gap:10px;max-width:460px;' +
      'padding:8px 8px 8px 14px;border-radius:10px;background:#3b2a00;color:#ffe7b0;font:500 13px/1.3 Arial,Helvetica,sans-serif;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.28)';
    const text = document.createElement('span');
    text.textContent = 'FLE couldn’t read this page.';
    text.title = `${where}: ${detail}`;
    const report = document.createElement('button');
    report.textContent = 'Report';
    report.style.cssText = 'all:unset;cursor:pointer;padding:5px 12px;border-radius:999px;background:#ffe7b0;color:#3b2a00;font-weight:700';
    report.addEventListener('click', () => {
      try {
        chrome.runtime.sendMessage({
          type: 'flx-report-page',
          where: String(where).slice(0, 80),
          detail: String(detail).slice(0, 400),
          page: `${location.origin}${location.pathname}`.slice(0, 300),
        }, () => void chrome.runtime.lastError);
        text.textContent = 'Thanks – a Gmail draft to Evan is open.';
        report.remove();
      } catch (_error) {
        text.textContent = 'FLE was updated. Refresh this page, then report it if it happens again.';
      }
    });
    const close = document.createElement('button');
    close.textContent = '✕';
    close.title = 'Hide';
    close.style.cssText = 'all:unset;cursor:pointer;padding:2px 6px;opacity:.75';
    close.addEventListener('click', () => box.remove());
    box.append(text, report, close);
    document.body.appendChild(box);
  }

  globalThis.FlyAlarm = Object.freeze({ show });
})();
