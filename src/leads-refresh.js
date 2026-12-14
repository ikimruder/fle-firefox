// Any CRM page with the "Take a Lead" button: its count updates every 5 seconds
// WITHOUT reloading the page. The work is done by take-lead-live.js, which runs inside the page
// so it can use the CRM's own request; this part marks <html> so it knows FLE is running here.
// Always on (it used to be the "Auto-refresh" switch in the menu).
(() => {
  'use strict';
  if (window.__flxLeadsRefreshV2__) return;
  window.__flxLeadsRefreshV2__ = true;
  const root = document.documentElement;
  if (root) root.setAttribute('data-flx-live-take-lead', '');
})();
