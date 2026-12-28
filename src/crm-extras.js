(function crmExtras(root, factory) {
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

  // Lead page:
  //  - The Lead ID is underlined; clicking it copies the lead's link
  //    (https://crm.flyluxury.com/leads/1379017).
  //  - Links written in Comments are underlined and open in a new tab. The
  //    CRM's text isn't touched: the underline is drawn with the browser's
  //    highlight API and clicks are matched to where the link text is.
  //  - 2+ passengers in Request details are red ("12 Adults, 5 Children"), like on the leads list
  //    and Google Flights, so a group isn't quoted as one person. Drawn with the highlight API too.
  // Leads list (/leads):
  //  - Clicking a client's name (or the lead ID) opens the lead in a new tab
  //    in the background (you stay on the list), like Ctrl/Cmd+click.
  //    "Lead in new tab" in the FLE menu turns this off.
  //  - "Reached" is shown in the CRM's green.
  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const LIST_PATH = /^\/leads\/?$/;
  const STARTED_KEY = '__flyCrmExtrasV1__';
  const LEAD_ID_ATTR = 'data-flx-lead-id';
  const PQ_ID_ATTR = 'data-flx-pq-id';
  const REACHED_ATTR = 'data-flx-reached';
  const HIGHLIGHT_NAME = 'flx-comment-links';
  const MANY_HIGHLIGHT = 'flx-pax-many';
  const REQUEST_SELECTOR = '.request-details-card, .request-details';
  const PEOPLE = /(\d+)\s*(?:Adults?|Child(?:ren)?|Kids?|(?:Lap\s+)?Infants?(?:\s+(?:in|on|with)\s+(?:a\s+)?(?:seat|lap))?)(?![A-Za-z])/gi;
  const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  const SCAN_DELAY_MS = 250;
  const FALLBACK_GREEN = '#2e6b55';
  const SKIP_TEXT = 'textarea, input, select, option, button, a, script, style, noscript, [contenteditable="true"], [contenteditable=""]';

  function normalized(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  // "https://prnt.sc/abc)." -> "https://prnt.sc/abc" (keeps balanced brackets).
  function trimUrl(raw) {
    let url = String(raw || '');
    for (;;) {
      const last = url.slice(-1);
      if (/[.,;:!?'"]/.test(last)) {
        url = url.slice(0, -1);
        continue;
      }
      const pairs = { ')': '(', ']': '[', '}': '{' };
      if (pairs[last] && url.split(pairs[last]).length - 1 < url.split(last).length - 1) {
        url = url.slice(0, -1);
        continue;
      }
      return url;
    }
  }

  function hrefOf(text) {
    return /^www\./i.test(text) ? `https://${text}` : text;
  }

  // Each link in a piece of text: [{ start, end, href }].
  function findUrls(text) {
    const found = [];
    URL_PATTERN.lastIndex = 0;
    for (let match = URL_PATTERN.exec(text); match; match = URL_PATTERN.exec(text)) {
      const url = trimUrl(match[0]);
      if (url.length < 8) continue;
      found.push({ start: match.index, end: match.index + url.length, href: hrefOf(url) });
    }
    return found;
  }

  // The passengers in "12 Adults, 5 Children · Business class": { count: 17, start, end } or null.
  function findPassengers(text) {
    let found = null;
    PEOPLE.lastIndex = 0;
    for (let match = PEOPLE.exec(text); match; match = PEOPLE.exec(text)) {
      if (!found) found = { count: 0, start: match.index, end: 0 };
      found.count += Number(match[1]);
      found.end = match.index + match[0].length;
    }
    return found;
  }

  function isShown(view, element) {
    if (!element || !element.isConnected) return false;
    if (!element.getClientRects().length) return false;
    const style = view.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function textWalker(documentObject, scope) {
    return documentObject.createTreeWalker(scope, 4 /* SHOW_TEXT */);
  }

  // The element showing the lead's number next to the "Lead ID" label (same row).
  function findLeadIdValue(view) {
    const documentObject = view.document;
    if (!documentObject.body) return null;
    const walker = textWalker(documentObject, documentObject.body);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/^lead\s*id:?$/i.test(normalized(node.nodeValue))) continue;
      const label = node.parentElement;
      if (!label || !isShown(view, label)) continue;
      const labelRect = label.getBoundingClientRect();
      let scope = label.parentElement;
      for (let depth = 0; scope && depth < 4; depth += 1, scope = scope.parentElement) {
        for (const element of scope.querySelectorAll('*')) {
          if (element.childElementCount || element === label) continue;
          const text = normalized(element.textContent);
          if (!/^\d{4,12}$/.test(text) || !isShown(view, element)) continue;
          const rect = element.getBoundingClientRect();
          const middle = rect.top + rect.height / 2;
          if (middle >= labelRect.top - 6 && middle <= labelRect.bottom + 6 && rect.left >= labelRect.left) {
            return { element, id: text };
          }
        }
      }
    }
    return null;
  }

  // Every "PQ ID 913489" on the Price Quotes page: the number element next to each "PQ ID" label.
  function findPqIdValues(view) {
    const documentObject = view.document;
    if (!documentObject.body) return [];
    const found = [];
    const seen = new Set();
    const walker = textWalker(documentObject, documentObject.body);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/^pq\s*id:?$/i.test(normalized(node.nodeValue))) continue;
      const label = node.parentElement;
      if (!label || !isShown(view, label)) continue;
      const labelRect = label.getBoundingClientRect();
      let scope = label.parentElement;
      let picked = null;
      for (let depth = 0; scope && depth < 4 && !picked; depth += 1, scope = scope.parentElement) {
        for (const element of scope.querySelectorAll('*')) {
          if (element.childElementCount || element === label || seen.has(element)) continue;
          const text = normalized(element.textContent);
          if (!/^\d{4,10}$/.test(text) || !isShown(view, element)) continue;
          const rect = element.getBoundingClientRect();
          const middle = rect.top + rect.height / 2;
          if (middle >= labelRect.top - 6 && middle <= labelRect.bottom + 6 && rect.left >= labelRect.left) {
            picked = { element, id: text };
            break;
          }
        }
      }
      if (picked) {
        seen.add(picked.element);
        found.push(picked);
      }
    }
    return found;
  }

  // The Comments box: from the "Comments" heading up to the block that also holds the message box.
  function findCommentsArea(view) {
    const documentObject = view.document;
    if (!documentObject.body) return null;
    const walker = textWalker(documentObject, documentObject.body);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (normalized(node.nodeValue) !== 'Comments') continue;
      let element = node.parentElement;
      for (let depth = 0; element && element !== documentObject.body && depth < 7; depth += 1, element = element.parentElement) {
        if (element.querySelector('textarea, [contenteditable="true"]')) return element;
      }
    }
    return null;
  }

  // Cells reading exactly "Reached" (not "Unreached", not the column heading).
  function findReachedCells(view) {
    const documentObject = view.document;
    const cells = [];
    if (!documentObject.body) return cells;
    const walker = textWalker(documentObject, documentObject.body);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (normalized(node.nodeValue) !== 'Reached') continue;
      const element = node.parentElement;
      if (!element || element.closest('thead, th, [role="columnheader"]')) continue;
      if (normalized(element.textContent) !== 'Reached') continue;
      if (view.getComputedStyle(element).textTransform === 'uppercase') continue; // a heading
      cells.push(element);
    }
    return cells;
  }

  function isGreenish(color) {
    const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(color || '');
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return false;
    const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return g > r + 12 && g >= b - 10 && g < 200;
  }

  // The CRM's own green: the "Add Lead" button, else a green call button.
  function pageGreen(view) {
    const documentObject = view.document;
    const buttons = Array.from(documentObject.querySelectorAll('button, a, [role="button"]'));
    const addLead = buttons.find((element) => /add lead/i.test(normalized(element.textContent)));
    const candidates = addLead ? [addLead, ...buttons] : buttons;
    for (const element of candidates.slice(0, 400)) {
      const color = view.getComputedStyle(element).backgroundColor;
      if (isGreenish(color)) return color;
    }
    return null;
  }

  function leadIdInRow(row) {
    for (const element of row.querySelectorAll('*')) {
      if (element.childElementCount) continue;
      const text = normalized(element.textContent);
      if (/^\d{5,10}$/.test(text)) return text;
    }
    return null;
  }

  function isUnderlined(view, element, stop) {
    for (let current = element; current && current !== stop.parentElement; current = current.parentElement) {
      if (/underline/.test(view.getComputedStyle(current).textDecorationLine || '')) return true;
    }
    return false;
  }

  function start(root) {
    (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('crm-extras'); // fle-selfcheck.js
    if (!root || !root.document || root[STARTED_KEY]) return null;
    root[STARTED_KEY] = true;

    const documentObject = root.document;
    let scanTimer = null;
    let links = []; // [{ range, href }]
    let hoverHost = null;
    let hoverFrame = null;
    let lastPoint = null;
    let toastTimer = null;
    let greenSet = false;

    function toast(text) {
      let box = documentObject.getElementById('flx-crm-toast');
      const M = globalThis.FlyMotion; // fle-motion.js
      const up = Boolean(box) && box.style.display === 'block' && !(M && M.stay(box)); // already showing: only its text changes
      if (!box) {
        box = documentObject.createElement('div');
        box.id = 'flx-crm-toast';
        documentObject.body.appendChild(box);
      }
      box.textContent = text;
      box.style.display = 'block';
      if (M && !up) M.rise(box);
      root.clearTimeout(toastTimer);
      const gone = () => { box.style.display = 'none'; };
      toastTimer = root.setTimeout(() => (M ? M.leave(box, gone) : gone()), 1800);
    }

    function copyText(text) {
      const fallback = () => {
        const area = documentObject.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        documentObject.body.appendChild(area);
        area.select();
        let ok = false;
        try {
          ok = documentObject.execCommand('copy');
        } catch (_error) {
          ok = false;
        }
        area.remove();
        return ok;
      };
      const clipboard = root.navigator && root.navigator.clipboard;
      if (clipboard && typeof clipboard.writeText === 'function') {
        return clipboard.writeText(text).then(() => true, () => fallback());
      }
      return Promise.resolve(fallback());
    }

    // ---- lead page ----

    function markLeadId(onLead) {
      const found = onLead ? findLeadIdValue(root) : null;
      for (const element of documentObject.querySelectorAll(`[${LEAD_ID_ATTR}]`)) {
        if (!found || element !== found.element) {
          element.removeAttribute(LEAD_ID_ATTR);
          element.removeAttribute('title');
        }
      }
      if (found && found.element.getAttribute(LEAD_ID_ATTR) !== found.id) {
        found.element.setAttribute(LEAD_ID_ATTR, found.id);
        found.element.setAttribute('title', 'Click to copy this lead’s link');
      }
    }

    function markPqIds(onLead) {
      const found = onLead ? findPqIdValues(root) : [];
      const wanted = new Map(found.map((f) => [f.element, f.id]));
      for (const element of documentObject.querySelectorAll(`[${PQ_ID_ATTR}]`)) {
        if (!wanted.has(element)) {
          element.removeAttribute(PQ_ID_ATTR);
          if (element.getAttribute('title') === 'Click to copy this PQ ID') element.removeAttribute('title');
        }
      }
      for (const [element, id] of wanted) {
        if (element.getAttribute(PQ_ID_ATTR) !== id) {
          element.setAttribute(PQ_ID_ATTR, id);
          element.setAttribute('title', 'Click to copy this PQ ID');
        }
      }
    }

    function scanLinks(onLead) {
      const area = onLead ? findCommentsArea(root) : null;
      const next = [];
      if (area) {
        const walker = textWalker(documentObject, area);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.nodeValue;
          if (!text || !/https?:\/\/|www\./i.test(text)) continue;
          const parent = node.parentElement;
          if (!parent || parent.closest(SKIP_TEXT)) continue;
          for (const url of findUrls(text)) {
            const range = documentObject.createRange();
            range.setStart(node, url.start);
            range.setEnd(node, url.end);
            next.push({ range, href: url.href, host: parent });
          }
        }
      }
      links = next;
      const highlights = root.CSS && root.CSS.highlights;
      if (highlights && typeof root.Highlight === 'function') {
        if (links.length) highlights.set(HIGHLIGHT_NAME, new root.Highlight(...links.map((link) => link.range)));
        else highlights.delete(HIGHLIGHT_NAME);
      }
    }

    // ---- 2+ passengers in red ----

    function markManyPassengers(onLead) {
      const highlights = root.CSS && root.CSS.highlights;
      if (!highlights || typeof root.Highlight !== 'function') return;
      const ranges = [];
      if (onLead) {
        for (const request of documentObject.querySelectorAll(REQUEST_SELECTOR)) {
          const line = request.querySelector('.request-meta') || request;
          if (!isShown(root, line)) continue;
          // The line's text can be in more than one piece: count over all of it.
          const pieces = [];
          let text = '';
          const walker = textWalker(documentObject, line);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement && node.parentElement.closest('button, a, script, style')) continue;
            pieces.push({ node, start: text.length });
            text += node.nodeValue;
          }
          const people = findPassengers(text);
          if (!people || people.count < 2) continue;
          const at = (offset) => {
            const piece = pieces.filter((item) => item.start <= offset).pop();
            return [piece.node, Math.min(offset - piece.start, piece.node.nodeValue.length)];
          };
          const range = documentObject.createRange();
          range.setStart(...at(people.start));
          range.setEnd(...at(people.end - 1).map((value, index) => (index ? value + 1 : value)));
          ranges.push(range);
        }
      }
      if (ranges.length) highlights.set(MANY_HIGHLIGHT, new root.Highlight(...ranges));
      else highlights.delete(MANY_HIGHLIGHT);
    }

    function linkAt(x, y) {
      for (const link of links) {
        if (!link.host.isConnected) continue;
        for (const rect of link.range.getClientRects()) {
          if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) return link;
        }
      }
      return null;
    }

    // ---- leads list ----

    function markReached(onList) {
      const cells = onList ? findReachedCells(root) : [];
      const keep = new Set(cells);
      for (const element of documentObject.querySelectorAll(`[${REACHED_ATTR}]`)) {
        if (!keep.has(element)) element.removeAttribute(REACHED_ATTR);
      }
      for (const element of cells) {
        if (!element.hasAttribute(REACHED_ATTR)) element.setAttribute(REACHED_ATTR, '');
      }
      if (onList && cells.length && !greenSet) {
        const green = pageGreen(root);
        if (green) {
          documentObject.documentElement.style.setProperty('--flx-green', green);
          greenSet = true;
        }
      }
    }

    // The newest PQ's date on a lead ("Date 12/18/2026 12:27 PM" under Price Quotes), kept per lead
    // so the PQ sent list can tell how long ago the PQ went out (leads-list.js: "No follow-up").
    let pqDateSaved = '';
    function recordPqDate(onLead) {
      if (!onLead) return;
      const id = (/^\/leads\/(\d+)/.exec(root.location.pathname) || [])[1];
      if (!id) return;
      let newest = '';
      for (const label of documentObject.querySelectorAll('.pq-id-meta-label')) {
        if (!/^date:?$/i.test(normalized(label.textContent))) continue;
        const value = label.nextElementSibling;
        const m = value && /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(value.textContent || '');
        if (!m) continue;
        const iso = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
        if (iso > newest) newest = iso;
      }
      const note = `${id}=${newest}`;
      if (!newest || pqDateSaved === note) return;
      pqDateSaved = note;
      try {
        root.chrome.storage.local.set({ [`flxPqDate:${id}`]: newest }).catch(() => null);
      } catch (_error) {
        // FLE was updated: nothing to save to
      }
    }

    function scan() {
      scanTimer = null;
      const path = root.location.pathname;
      const onLead = LEAD_PATH.test(path);
      markLeadId(onLead);
      markPqIds(onLead);
      recordPqDate(onLead);
      scanLinks(onLead);
      markManyPassengers(onLead);
      markReached(LIST_PATH.test(path));
    }

    function scheduleScan() {
      if (scanTimer === null) scanTimer = root.setTimeout(scan, SCAN_DELAY_MS);
    }

    // ---- clicks ----

    // Ask FLE's background script to open the lead without switching to it. If FLE was
    // updated since this page loaded (no answer), open it the normal way.
    function openInBackground(href) {
      try {
        root.chrome.runtime.sendMessage({ type: 'flx-open-lead', url: href }, (reply) => {
          if (root.chrome.runtime.lastError || !reply || !reply.ok) root.open(href, '_blank');
        });
      } catch (_error) {
        root.open(href, '_blank');
      }
    }

    function elementOf(target) {
      if (!target) return null;
      return target.nodeType === 1 ? target : target.parentElement;
    }

    function onClick(event) {
      if (event.button !== 0) return;
      const target = elementOf(event.target);
      if (!target) return;
      const path = root.location.pathname;

      // Lead ID: copy the lead's link.
      const idElement = LEAD_PATH.test(path) && target.closest(`[${LEAD_ID_ATTR}]`);
      if (idElement) {
        const selection = root.getSelection && root.getSelection();
        if (selection && !selection.isCollapsed && normalized(selection.toString())) return; // selecting the number
        event.preventDefault();
        event.stopPropagation();
        const link = `${root.location.origin}/leads/${idElement.getAttribute(LEAD_ID_ATTR)}`;
        copyText(link).then((ok) => toast(ok ? 'Copied lead link' : 'Couldn’t copy the link'));
        return;
      }

      // PQ ID: copy "PQ " + the id (e.g. PQ 913489).
      const pqElement = LEAD_PATH.test(path) && target.closest(`[${PQ_ID_ATTR}]`);
      if (pqElement) {
        const selection = root.getSelection && root.getSelection();
        if (selection && !selection.isCollapsed && normalized(selection.toString())) return;
        event.preventDefault();
        event.stopPropagation();
        copyText(`PQ ${pqElement.getAttribute(PQ_ID_ATTR)}`).then((ok) => toast(ok ? 'Copied PQ ID' : 'Couldn’t copy the PQ ID'));
        return;
      }

      // A link in Comments: open it in a new tab.
      if (links.length) {
        const link = linkAt(event.clientX, event.clientY);
        if (link) {
          const selection = root.getSelection && root.getSelection();
          if (selection && !selection.isCollapsed && normalized(selection.toString()).length > 2) return; // selecting text
          event.preventDefault();
          event.stopPropagation();
          root.open(link.href, '_blank', 'noopener');
          return;
        }
      }

      // Leads list: client name / lead ID opens the lead in a new tab ("Lead in new tab" switch;
      // off → the CRM opens the lead its own way).
      const leadInNewTab = !root.FlFeatures || root.FlFeatures.on('leadInNewTab');
      if (leadInNewTab && LIST_PATH.test(path)) {
        let href = null;
        const anchor = target.closest('a[href]');
        if (anchor) {
          try {
            const url = new URL(anchor.getAttribute('href'), root.location.href);
            if (url.origin === root.location.origin && LEAD_PATH.test(url.pathname)) href = url.href;
          } catch (_error) {
            href = null;
          }
          if (!href) return;
        } else {
          const row = target.closest('tr, [role="row"]');
          if (!row || target.closest('button, [role="button"], input, select, textarea, svg')) return;
          const cell = target.closest('td, [role="cell"], [role="gridcell"]') || target;
          if (!isUnderlined(root, target, cell)) return; // only the underlined name / ID
          const id = leadIdInRow(row);
          if (!id) return;
          href = `${root.location.origin}/leads/${id}`;
        }
        event.preventDefault();
        event.stopPropagation();
        if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
        openInBackground(href);
      }
    }

    // Pointer cursor over comment links.
    function updateHover() {
      hoverFrame = null;
      const link = lastPoint && links.length ? linkAt(lastPoint.x, lastPoint.y) : null;
      const host = link ? link.host : null;
      if (host === hoverHost) return;
      if (hoverHost) hoverHost.style.removeProperty('cursor');
      hoverHost = host;
      if (hoverHost) hoverHost.style.setProperty('cursor', 'pointer');
    }

    function onMove(event) {
      if (!links.length && !hoverHost) return;
      lastPoint = { x: event.clientX, y: event.clientY };
      if (hoverFrame === null) hoverFrame = root.requestAnimationFrame(updateHover);
    }

    documentObject.addEventListener('click', onClick, true);
    documentObject.addEventListener('mousemove', onMove, { passive: true });
    if (typeof root.MutationObserver === 'function') {
      new root.MutationObserver(scheduleScan).observe(documentObject.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    root.addEventListener('popstate', scheduleScan);
    root.setInterval(scheduleScan, 1000); // client-side navigation
    scan();
    return { scan };
  }

  return Object.freeze({ trimUrl, findUrls, findPassengers, findLeadIdValue, findCommentsArea, findReachedCells, isGreenish, start });
});
