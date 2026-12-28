// Lead pages: the browser tab shows the client's name (e.g. "Allyson Gelnett") instead of
// "Lead Details", so you can tell your lead tabs apart. Leaving the lead puts the CRM's title back.
// Leads list: the tab names the section you're on ("PQ sent - Leads", "Follow up - Leads"…).
(() => {
  'use strict';
  if (window.__flxTabTitle) return;
  window.__flxTabTitle = true;

  const LEAD_PAGE = /^\/leads\/\d+\/?$/;
  const LEADS_LIST = /^\/leads\/?$/;
  const SECTIONS = {
    'active-leads': 'Active leads',
    'pq-not-sent': 'PQ not sent',
    'pq-sent': 'PQ sent',
    'pq-sold': 'PQ sold',
    'pq-sold-closed': 'PQ sold and closed',
    'closed-expired': 'Closed (expired)',
    followup: 'Follow up',
    'follow-up': 'Follow up',
  };
  // The section from the address (?view=pq-sent); a new one the CRM adds later gets a readable name.
  function sectionTitle() {
    const view = new URLSearchParams(location.search).get('view') || '';
    if (!view) return 'Leads';
    const name = SECTIONS[view] || view.replace(/[-_]+/g, ' ').replace(/^pq\b/i, 'PQ').replace(/^./, (c) => c.toUpperCase());
    return `${name} - Leads`;
  }
  let crmTitle = null; // the CRM's own title, to put back
  let shown = null; // the name we put in the tab

  function clientName() {
    // The name under the client's picture (the CRM's markup), or the one FLE found for Read aloud.
    const heading = document.querySelector('.fs-3.text-gray-800.fw-bold');
    let name = heading ? heading.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!name) {
      const row = document.querySelector('[data-flx-name-actions][data-name], [data-flx-phone-actions][data-name]');
      name = row ? row.getAttribute('data-name').trim() : '';
    }
    return name.length >= 2 && name.length <= 80 ? name : '';
  }

  function update() {
    let wanted = '';
    if (LEAD_PAGE.test(location.pathname)) wanted = clientName();
    else if (LEADS_LIST.test(location.pathname)) wanted = sectionTitle();
    if (wanted) {
      if (document.title === wanted) return;
      if (document.title !== shown) crmTitle = document.title;
      shown = wanted;
      document.title = wanted;
    } else if (shown) {
      if (document.title === shown && crmTitle) document.title = crmTitle;
      shown = null;
    }
  }

  let timer = null;
  const soon = () => {
    if (timer === null) timer = setTimeout(() => { timer = null; update(); }, 150);
  };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  setInterval(update, 1000); // moving between leads without a page load
  update();
})();
