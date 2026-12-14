// Lead pages: the browser tab shows the client's name (e.g. "Allyson Gelnett") instead of
// "Lead Details", so you can tell your lead tabs apart. Leaving the lead puts the CRM's title back.
(() => {
  'use strict';
  if (window.__flxTabTitle) return;
  window.__flxTabTitle = true;

  const LEAD_PAGE = /^\/leads\/\d+\/?$/;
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
    if (LEAD_PAGE.test(location.pathname)) {
      const name = clientName();
      if (!name || document.title === name) return;
      if (document.title !== shown) crmTitle = document.title;
      shown = name;
      document.title = name;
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
