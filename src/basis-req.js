(function basisReqButton(root, factory) {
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

  // Button shown in the Comments header, just left of "Save". Edit label / link here.
  const LINK = Object.freeze({
    label: 'Basis Req.',
    href: 'https://docs.google.com/forms/d/e/1FAIpQLSfw7ev6vrk7pJDRoDZQwtF1DOWQatDrjcn9IykdOqptqp__JA/viewform',
  });

  const ROW_ATTR = 'data-flx-basis-req';
  const ROW_SELECTOR = `[${ROW_ATTR}="v1"]`;
  const GAP_X = 6; // space between Basis Req. and Save
  const POLL_MS = 600;
  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const INTERACTIVE =
    'button, a, .btn, [role="button"], input[type="button"], input[type="submit"]';
  const STARTED_KEY = '__flyBasisReqV1__';

  // Copied from the Save button so Basis Req. matches its size and font.
  // Its colours come from brand.css (Basis blue) while "Colored buttons" is on.
  const COPIED_STYLES = Object.freeze([
    ['border-width', 'borderTopWidth'],
    ['border-style', 'borderTopStyle'],
    ['border-radius', 'borderTopLeftRadius'],
    ['font-family', 'fontFamily'],
    ['font-size', 'fontSize'],
    ['font-weight', 'fontWeight'],
    ['padding-left', 'paddingLeft'],
    ['padding-right', 'paddingRight'],
  ]);

  // With "Colored buttons" off, Basis Req. also takes the Save button's colours (light or dark theme).
  const COPIED_COLOURS = Object.freeze([
    ['background-color', 'backgroundColor'],
    ['background-image', 'backgroundImage'],
    ['color', 'color'],
    ['border-top-color', 'borderTopColor'],
    ['border-right-color', 'borderRightColor'],
    ['border-bottom-color', 'borderBottomColor'],
    ['border-left-color', 'borderLeftColor'],
    ['box-shadow', 'boxShadow'],
  ]);

  function collapse(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function labelOf(element) {
    for (const value of [element.textContent, element.value, element.getAttribute('aria-label')]) {
      const text = collapse(value);
      if (text) return text;
    }
    return '';
  }

  function isShown(view, element) {
    if (!element || !element.isConnected) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = view.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  // The "Save" button that sits in the same header as the "Comments" title.
  function findCommentsSave(view) {
    const documentObject = view.document;
    const walker = documentObject.createTreeWalker(documentObject.body, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (collapse(node.nodeValue).toLowerCase() !== 'comments') continue;
      const title = node.parentElement;
      if (!title || title.closest(ROW_SELECTOR) || !isShown(view, title)) continue;

      let scope = title.parentElement;
      for (let depth = 0; scope && depth < 3; depth += 1) {
        const save = Array.from(scope.querySelectorAll(INTERACTIVE)).find(
          (element) =>
            !element.closest(ROW_SELECTOR) &&
            /^save$/i.test(labelOf(element)) &&
            isShown(view, element),
        );
        if (save) return save;
        scope = scope.parentElement;
      }
    }
    return null;
  }

  function createRow(documentObject) {
    const row = documentObject.createElement('div');
    row.setAttribute(ROW_ATTR, 'v1');
    const anchor = documentObject.createElement('a');
    anchor.href = LINK.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.textContent = LINK.label;
    row.appendChild(anchor);
    return row;
  }

  function setStyle(element, property, value, priority) {
    if (
      element.style.getPropertyValue(property) !== value ||
      element.style.getPropertyPriority(property) !== (priority || '')
    ) {
      element.style.setProperty(property, value, priority || '');
    }
  }

  function copyLook(view, source, target) {
    // Skip while Save shows a hover / focus / pressed state, so we copy its resting look.
    try {
      if (source.matches(':hover') || source.matches(':focus-visible') || source.matches(':active')) {
        return;
      }
    } catch (_error) {
      // Older selector support: copy anyway.
    }
    const style = view.getComputedStyle(source);
    for (const [property, key] of COPIED_STYLES) {
      if (style[key]) setStyle(target, property, style[key], 'important');
    }
    const plain = target.ownerDocument.documentElement.hasAttribute('data-flx-plain-buttons');
    for (const [property, key] of COPIED_COLOURS) {
      if (plain) {
        if (style[key]) setStyle(target, property, style[key], 'important');
      } else if (target.style.getPropertyValue(property)) {
        target.style.removeProperty(property); // brand.css (Basis blue) takes over again
      }
    }
  }

  function px(value) {
    return `${Math.round(value * 100) / 100}px`;
  }

  function start(root) {
    if (!root || !root.document || root[STARTED_KEY]) return null;
    root[STARTED_KEY] = true;

    const documentObject = root.document;
    let frame = null;
    let cachedSave = null;

    function removeRow() {
      for (const row of documentObject.querySelectorAll(ROW_SELECTOR)) row.remove();
    }

    function currentSave() {
      if (cachedSave && isShown(root, cachedSave)) return cachedSave;
      cachedSave = findCommentsSave(root);
      return cachedSave;
    }

    function update() {
      frame = null;

      const switchedOff = root.FlFeatures && !root.FlFeatures.on('basisReq');
      if (switchedOff || !LEAD_PATH.test(root.location.pathname) || !documentObject.body) {
        removeRow();
        return;
      }

      const save = currentSave();
      if (!save) {
        removeRow();
        return;
      }

      let row = documentObject.querySelector(ROW_SELECTOR);
      if (!row) {
        row = createRow(documentObject);
        documentObject.body.appendChild(row);
      }

      // Overlaid at the end of <body>, so the CRM's own layout is never changed.
      const body = documentObject.body;
      let originLeft;
      let originTop;
      if (root.getComputedStyle(body).position === 'static') {
        originLeft = -root.scrollX;
        originTop = -root.scrollY;
      } else {
        const bodyRect = body.getBoundingClientRect();
        originLeft = bodyRect.left + body.clientLeft;
        originTop = bodyRect.top + body.clientTop;
      }

      const link = row.firstElementChild;
      copyLook(root, save, link);
      const saveRect = save.getBoundingClientRect();
      setStyle(link, 'height', px(saveRect.height));

      const width = link.getBoundingClientRect().width;
      setStyle(row, 'left', px(saveRect.left - GAP_X - width - originLeft));
      setStyle(row, 'top', px(saveRect.top - originTop));
    }

    function schedule() {
      if (frame !== null) return;
      frame = typeof root.requestAnimationFrame === 'function'
        ? root.requestAnimationFrame(update)
        : root.setTimeout(update, 16);
    }

    function onlyOurs(mutation) {
      const target = mutation.target;
      if (target && target.nodeType === 1 && target.closest && target.closest(ROW_SELECTOR)) {
        return true;
      }
      const nodes = [
        ...Array.from(mutation.addedNodes || []),
        ...Array.from(mutation.removedNodes || []),
      ];
      return nodes.length > 0 && nodes.every((node) => node.nodeType === 1 && node.matches(ROW_SELECTOR));
    }

    if (typeof root.MutationObserver === 'function') {
      new root.MutationObserver((mutations) => {
        if (!mutations.every(onlyOurs)) schedule();
      }).observe(documentObject.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    root.addEventListener('resize', schedule);
    root.addEventListener('scroll', schedule, true);
    root.addEventListener('popstate', schedule);
    root.addEventListener('pageshow', schedule);
    root.addEventListener('flx-features', schedule); // switched on/off in the menu
    root.setInterval(schedule, POLL_MS);
    update();
    return { update };
  }

  return Object.freeze({ LINK, ROW_SELECTOR, findCommentsSave, start });
});
