// Self-check: a few seconds after a page FLE works on has loaded, FLE checks that each of its parts for
// that site actually started (each part marks itself in FlyStarted once what it needs is there). Any that
// didn't are reported to Evan's People list (background: flx-report), e.g. "Firefox 1.5.2 · crm.flyluxury.com
// · didn't start: templates, emails". Nothing shows on the page. The same problem is reported once a day.
(() => {
  'use strict';
  if (window.top !== window || globalThis.FlySelfCheck) return;
  globalThis.FlySelfCheck = true;
  const host = location.hostname;
  const path = location.pathname;
  const EXPECT = [
    [/^crm\.flyluxury\.com$/, null, ['templates', 'emails', 'contact-links', 'ftq', 'client-time', 'airport-hover', 'crm-extras', 'lead-calendar', 'leads-list', 'later-on', 'follow-panel', 'remind-bar', 'compare-quotes', 'trip-warn', 'pq-avail', 'pq-send']],
    [/^(www\.)?kayak\.com$|^matrix\.itasoftware\.com$|^agentsearch\.vercel\.app$/, null, ['gds']],
    [/^www\.google\.com$/, /^\/travel\/flights/, ['gds']],
    [/^srw\.sabre\.com$/, null, ['sabre-send']],
    [/^(www\.)?flightconnections\.com$/, null, ['fc-fill']],
    [/^booking\.flyluxury\.com$/, /^\/offer\//, ['seatmaps']],
  ];
  const rule = EXPECT.find(([h, p]) => h.test(host) && (!p || p.test(path)));
  if (!rule) return;

  function check() {
    const started = globalThis.FlyStarted || new Set();
    const missing = rule[2].filter((part) => !started.has(part));
    if (!missing.length) return;
    try {
      chrome.runtime.sendMessage({ type: 'flx-report', kind: 'selfcheck', site: host, detail: `didn’t start: ${missing.join(', ')}` }, () => void chrome.runtime.lastError);
    } catch (_error) {
      // FLE was reloaded: this page still runs the old copy
    }
  }
  const later = () => setTimeout(check, 5000);
  if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
})();
