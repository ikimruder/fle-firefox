// Split view: drag a lead (its name or ID on the leads list, or any CRM link) from one half and drop
// it on a CRM page in the other half, and that half opens it. Chrome would normally do this, but the
// CRM's pages don't let links be dropped on them.
// Not taken over: drops on a text box (the link goes in as text, as usual), files, and drops on the
// same page the drag started from.
(() => {
  'use strict';
  if (window.__flxLeadDropV1__) return;
  window.__flxLeadDropV1__ = true;

  const LINK_TYPE = 'text/uri-list';
  const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
  let draggingFromHere = false;

  function crmLink(raw) {
    const line = String(raw || '')
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part && !part.startsWith('#'));
    if (!line) return null;
    try {
      const url = new URL(line, location.href);
      return url.origin === location.origin && url.protocol === 'https:' ? url : null;
    } catch (_error) {
      return null;
    }
  }

  const carriesLink = (transfer) => {
    const types = Array.from((transfer && transfer.types) || []);
    return types.includes(LINK_TYPE) && !types.includes('Files');
  };

  const onField = (target) => Boolean(target && target.closest && target.closest(FIELDS));

  // Text you've typed on this page and not saved (marked by keepalive.js as you type).
  function unsavedTyping() {
    for (const field of document.querySelectorAll('[data-flx-typed]')) {
      if (!field.isConnected || !field.getClientRects().length) continue;
      const value = field.value != null ? field.value : field.textContent;
      if (String(value || '').trim()) return true;
    }
    return false;
  }

  const elementOf = (target) => (target && target.nodeType === 1 ? target : target && target.parentElement);

  document.addEventListener('dragstart', () => { draggingFromHere = true; }, true);
  document.addEventListener('dragend', () => { draggingFromHere = false; }, true);
  // (if the dragged element was redrawn away, dragend never comes: the next click resets it)
  document.addEventListener('mousedown', () => { draggingFromHere = false; }, true);

  window.addEventListener('dragover', (event) => {
    if (draggingFromHere || !carriesLink(event.dataTransfer) || onField(elementOf(event.target))) return;
    event.preventDefault(); // this page accepts the drop
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'link';
  }, true);

  window.addEventListener('drop', (event) => {
    if (draggingFromHere || !carriesLink(event.dataTransfer) || onField(elementOf(event.target))) return;
    const url = crmLink(event.dataTransfer.getData(LINK_TYPE)) || crmLink(event.dataTransfer.getData('text/plain'));
    if (!url) return;
    event.preventDefault();
    event.stopPropagation();
    if (url.href === location.href) return;
    if (unsavedTyping() && !window.confirm('Open the lead you dropped here? What you typed on this page isn’t saved yet.')) return;
    location.assign(url.href);
  }, true);
})();
