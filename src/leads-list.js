// Leads list (/leads): a cleaner "Request details" column, a 🔥 on leads departing within 20 days,
// and a "Rushed" switch next to Filter (shows only those 🔥 leads). The switch starts off on every
// page load.
//   "22-Dec-26 SEA-MRS-SEA (Ax1)"  →  "🔥 Dec 22 · SEA ⇄ MRS · 1 pax"
// ⇄ round trip, → one-way (and each leg of a multi-city trip); no year unless the date is in the past
// or more than a year away (likely a typo); 2+ passengers in red. Hover shows the CRM's original text.
// Failsafes: the CRM's own text stays in the page (hidden, never changed); a cell that doesn't match
// the usual pattern is left exactly as it is.
(function attachLeadsList(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.FlyLeadsList = api;
  if (typeof document !== 'undefined' && root.location && /(^|\.)crm\.flyluxury\.com$/.test(root.location.hostname)) api.start(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function createLeadsList() {
  'use strict';

  const HOT_DAYS = 20;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const REQUEST = /^(\d{1,2})-([A-Za-z]{3})-(\d{2})\s+([A-Z]{3}(?:-[A-Z]{3})+)\s*\(([^)]*)\)$/;

  function dayNumber(y, m, d) {
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }

  // → { date: {y, m, d}, days, hot, route, pax, text } or null when it doesn't look like a request.
  function parseRequest(text, today) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    const m = REQUEST.exec(clean);
    if (!m) return null;
    const month = MONTHS.findIndex((name) => name.toLowerCase() === m[2].toLowerCase()) + 1;
    const day = Number(m[1]);
    const year = 2000 + Number(m[3]);
    if (!month || day < 1 || day > 31) return null;
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCMonth() !== month - 1) return null; // e.g. 31-Feb

    const codes = m[4].split('-');
    let route;
    if (codes.length === 3 && codes[0] === codes[2]) route = `${codes[0]} ⇄ ${codes[1]}`;
    else route = codes.join(' → ');

    let pax = 0;
    const parts = m[5].split(/[\s,]+/).filter(Boolean);
    for (const part of parts) {
      const p = /^([A-Za-z])x(\d{1,2})$/.exec(part);
      if (!p) return null; // unknown passenger format: leave the cell alone
      pax += Number(p[2]);
    }
    if (!pax) return null;

    const now = today instanceof Date ? today : new Date();
    const days = dayNumber(year, month, day) - dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
    const hot = days >= 0 && days <= HOT_DAYS;
    const withYear = days < 0 || days > 366;
    const dateText = `${MONTHS[month - 1]} ${day}${withYear ? `, ${year}` : ''}`;
    return { date: { y: year, m: month, d: day }, days, hot, route, pax, dateText, text: `${hot ? '🔥 ' : ''}${dateText} · ${route} · ${pax} pax` };
  }

  function departsIn(days) {
    if (days === 0) return 'Departs today';
    if (days === 1) return 'Departs tomorrow';
    return `Departs in ${days} days`;
  }

  function start(root) {
    const document = root.document;
    const ATTR = 'data-flx-req';
    const ROW_COLD = 'data-flx-cold';
    const ONLY_KEY = 'flxHotOnly';
    let hotOnly = false;
    // A full page reload starts with the Rushed filter off (this content script runs once per
    // real page load; switching PQ sections is an SPA change and keeps it on in memory).
    hotOnly = false;
    try {
      root.sessionStorage.removeItem(ONLY_KEY);
    } catch (_error) {
      // sessionStorage may be unavailable; nothing to clear
    }

    const onList = () => /^\/leads\/?$/.test(root.location.pathname);
    const own = (el) => el.closest && el.closest('.flx-req, .flx-hot-only, .flx-pq-guard');
    // FLE's own "Later On" list (saved leads) sits on this page too: the CRM-list tools below leave it alone.
    const inLater = (el) => Boolean(el && el.closest && el.closest('#fle-later-pane'));

    // ---- "PQ not sent" failsafe ----
    // A CRM glitch once dropped leads of every status into the "PQ not sent" list. A lead only
    // belongs there while its status (far-right column) still reads "Assigned no PQ". On that list,
    // FLE hides any row whose status says something else, and shows a small count of what it hid, so
    // a miscategorised lead can't be worked by mistake. Fail open: a row whose status can't be read
    // is left visible.
    const WRONG_PQ = 'data-flx-wrongpq';
    const onPqNotSent = () => {
      const view = new URLSearchParams(root.location.search).get('view');
      return !view || view === 'pq-not-sent'; // the default landing list is PQ not sent
    };
    // The Status column, found by its header (the far-right "Status"). No such header → the failsafe
    // stays off, so it never hides a row on a page whose columns it can't read.
    function statusColumnIndex() {
      const heads = [...document.querySelectorAll('thead th, thead td, [role="columnheader"]')].filter((h) => !inLater(h));
      for (let i = 0; i < heads.length; i += 1) {
        if (/^status$/i.test((heads[i].textContent || '').replace(/\s+/g, ' ').trim())) return i;
      }
      return -1;
    }
    function statusText(row, index) {
      const cells = row.children ? [...row.children] : [];
      const cell = index >= 0 && index < cells.length ? cells[index] : null;
      return cell ? (cell.textContent || '').replace(/\s+/g, ' ').trim() : '';
    }
    function guardPqNotSent() {
      const rows = [...document.querySelectorAll('tbody tr, [role="row"]')].filter((row) => !inLater(row) && row.querySelector && row.querySelector('a[href^="/leads/"]'));
      const index = statusColumnIndex();
      const guarding = onPqNotSent() && index >= 0;
      let hidden = 0;
      for (const row of rows) {
        const wrong = guarding && (() => {
          const status = statusText(row, index);
          return status && !/^assigned no pq$/i.test(status);
        })();
        if (wrong) {
          hidden += 1;
          if (!row.hasAttribute(WRONG_PQ)) row.setAttribute(WRONG_PQ, '');
        } else if (row.hasAttribute(WRONG_PQ)) {
          row.removeAttribute(WRONG_PQ);
        }
      }
      banner(hidden);
    }
    function banner(hidden) {
      let bar = document.querySelector('.flx-pq-guard');
      if (!hidden) {
        if (bar) bar.remove();
        return;
      }
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'flx-pq-guard';
        bar.setAttribute('role', 'status');
      }
      const text = `FLE hid ${hidden} lead${hidden === 1 ? '' : 's'} here that ${hidden === 1 ? "isn't" : "aren't"} “Assigned no PQ”. Reload or check another list to see ${hidden === 1 ? 'it' : 'them'}.`;
      if (bar.textContent !== text) bar.textContent = text;
      const anchor = [...document.querySelectorAll('table, [role="table"], tbody')].filter((t) => !inLater(t))[0];
      if (anchor && anchor.parentElement && bar.parentElement !== anchor.parentElement) anchor.parentElement.insertBefore(bar, anchor);
      else if (!bar.parentElement) document.body.appendChild(bar);
    }

    // The smallest element in a table row whose whole text is a request ("22-Dec-26 SEA-MRS-SEA (Ax1)").
    function requestCells() {
      const found = [];
      for (const row of document.querySelectorAll('tbody tr, [role="row"]')) {
        if (inLater(row)) continue;
        let best = null;
        for (const el of row.querySelectorAll('td, div, span, p')) {
          if (own(el)) continue;
          const text = (el.getAttribute(ATTR) !== null ? el.getAttribute(ATTR) : el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!REQUEST.test(text)) continue;
          if (!best || best.contains(el)) best = el;
        }
        if (best) found.push({ row, cell: best });
      }
      return found;
    }

    function originalText(cell) {
      // The CRM's own text: every text node of the cell that isn't ours.
      let text = '';
      const walker = document.createTreeWalker(cell, root.NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!own(node.parentElement)) text += node.nodeValue;
      }
      return text.replace(/\s+/g, ' ').trim();
    }

    function render(cell, info, source) {
      let mine = cell.querySelector(':scope > .flx-req');
      const key = `${source}|${info.text}`;
      if (mine && mine.getAttribute('data-key') === key) return;
      if (!cell.hasAttribute('data-flx-req-size')) {
        const size = root.getComputedStyle(cell).fontSize;
        cell.setAttribute('data-flx-req-size', '');
        cell.style.setProperty('--flx-req-size', size);
      }
      if (!mine) {
        mine = document.createElement('span');
        mine.className = 'flx-req';
        cell.append(mine);
      }
      mine.setAttribute('data-key', key);
      mine.title = source;
      mine.textContent = '';
      if (info.hot) {
        const fire = document.createElement('span');
        fire.className = 'flx-req-fire';
        fire.textContent = '🔥';
        fire.title = departsIn(info.days);
        mine.append(fire, ' ');
      }
      mine.append(`${info.dateText} · ${info.route} · `);
      const pax = document.createElement('span');
      pax.className = info.pax > 1 ? 'flx-req-pax flx-req-many' : 'flx-req-pax';
      pax.textContent = `${info.pax} pax`;
      mine.append(pax);
      cell.setAttribute(ATTR, source);
    }

    // Copying from the list copies what's on screen: in a reformatted Request details cell the CRM's
    // hidden original ("17-Feb-27 BOM-BOS-BOM (Ax1)") is left out, so a copy gives just
    // "Feb 17 · BOM ⇄ BOS · 1 pax". Copies that don't touch such a cell are left alone.
    document.addEventListener('copy', (event) => {
      const sel = root.getSelection && root.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount || !event.clipboardData) return;
      const range = sel.getRangeAt(0);
      const common = range.commonAncestorContainer;
      const base = common.nodeType === 1 ? common : common.parentElement;
      const inCell = base && base.closest && base.closest(`[${ATTR}]`);
      let text = '';
      if (inCell) {
        const mine = inCell.querySelector(':scope > .flx-req');
        if (!mine) return;
        const part = document.createRange();
        part.selectNodeContents(mine);
        if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
        text = part.toString();
      } else {
        if (![...document.querySelectorAll(`[${ATTR}]`)].some((cell) => range.intersectsNode(cell))) return;
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:-99999px;top:0;white-space:pre-wrap;';
        box.append(range.cloneContents());
        for (const cell of box.querySelectorAll(`[${ATTR}]`)) {
          for (const node of [...cell.childNodes]) if (!(node.nodeType === 1 && node.classList.contains('flx-req'))) node.remove();
          cell.style.setProperty('font-size', 'inherit', 'important');
        }
        document.body.append(box);
        text = box.innerText;
        box.remove();
      }
      text = text.replace(/\s+\n/g, '\n').trim();
      if (!text) return;
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    }, true);

    function undo(cell) {
      const mine = cell.querySelector(':scope > .flx-req');
      if (mine) mine.remove();
      cell.removeAttribute(ATTR);
    }

    function hotButton() {
      let button = document.querySelector('.flx-hot-only');
      const filter = [...document.querySelectorAll('button, a, [role="button"]')].find(
        (el) => !own(el) && /^filter$/i.test((el.textContent || '').trim()),
      );
      const filterHeight = filter ? filter.getBoundingClientRect().height : 0;
      const anchor = filter || [...document.querySelectorAll('button, a')].find((el) => !own(el) && /add lead/i.test(el.textContent || ''));
      if (!anchor) {
        if (button) button.remove();
        return null;
      }
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'flx-hot-only';
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          hotOnly = !hotOnly;
          try {
            root.sessionStorage.setItem(ONLY_KEY, hotOnly ? '1' : '0');
          } catch (_error) {
            // kept for this page only
          }
          refresh();
        });
      }
      // Same look as the CRM's Filter button next to it (size, font, colours, corners), copied from how
      // it's drawn, not its classes (so the CRM's own scripts never mistake this for its Filter).
      const look = filter ? 'flx-hot-only flx-hot-styled' : 'flx-hot-only';
      if (button.className !== look) button.className = look;
      if (filter) {
        const f = root.getComputedStyle(filter);
        const copy = {
          height: `${filterHeight}px`, 'padding-left': f.paddingLeft, 'padding-right': f.paddingRight,
          'font-family': f.fontFamily, 'font-size': f.fontSize, 'font-weight': f.fontWeight, 'line-height': f.lineHeight,
          'border-radius': f.borderRadius, border: f.border, 'background-color': f.backgroundColor, color: f.color,
        };
        for (const [key, value] of Object.entries(copy)) {
          if (button.style.getPropertyValue(key) !== value) button.style.setProperty(key, value);
        }
      }
      if (button.nextElementSibling !== anchor) anchor.before(button);
      return button;
    }

    function refresh() {
      if (!onList()) {
        const button = document.querySelector('.flx-hot-only');
        if (button) button.remove();
        const bar = document.querySelector('.flx-pq-guard');
        if (bar) bar.remove();
        for (const row of document.querySelectorAll(`[${WRONG_PQ}]`)) row.removeAttribute(WRONG_PQ);
        return;
      }
      guardPqNotSent();
      const today = new Date();
      const hotRows = new Set();
      for (const { row, cell } of requestCells()) {
        const source = originalText(cell);
        const info = parseRequest(source, today);
        if (!info) {
          undo(cell);
          continue;
        }
        render(cell, info, source);
        if (info.hot) hotRows.add(row);
      }
      // Every lead row that isn't departing within 20 days (or whose details can't be read) is "cold".
      for (const row of document.querySelectorAll('tbody tr, [role="row"]')) {
        if (inLater(row) || !row.querySelector('a[href^="/leads/"]')) continue;
        if (hotRows.has(row)) row.removeAttribute(ROW_COLD);
        else if (!row.hasAttribute(ROW_COLD)) row.setAttribute(ROW_COLD, '');
      }
      const hot = hotRows.size;
      document.documentElement.toggleAttribute('data-flx-hot-only', hotOnly);
      const button = hotButton();
      if (button) {
        const label = `Rushed${hotOnly ? ` (${hot})` : ''}`;
        if (button.textContent !== label) button.textContent = label;
        button.setAttribute('aria-pressed', String(hotOnly));
        button.title = hotOnly
          ? 'Showing only leads departing within 20 days on this page. Click to show all.'
          : 'Show only leads departing within 20 days (on this page)';
      }
    }

    let timer = null;
    const soon = () => {
      if (timer === null) timer = root.setTimeout(() => {
        timer = null;
        refresh();
      }, 150);
    };
    new root.MutationObserver((records) => {
      if (records.every((r) => r.target.nodeType === 1 ? own(r.target) : own(r.target.parentElement || document.body))) return;
      soon();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    root.setInterval(refresh, 60000); // the 🔥 follows the date when the list stays open past midnight
    let lastPath = root.location.pathname;
    root.setInterval(() => {
      if (root.location.pathname !== lastPath) {
        lastPath = root.location.pathname;
        refresh();
      }
    }, 500); // moving between the list and a lead without a page load
    refresh();
  }

  return { parseRequest, departsIn, HOT_DAYS, start };
});
