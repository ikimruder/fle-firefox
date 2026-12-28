// Leads list (/leads): a cleaner "Request details" column, a 🔥 on leads departing within 20 days,
// a dimmed ☠️ on leads whose departure date has passed, a dot by each call button (green: 9 AM–8 PM
// for the client), "⏳ No follow-up" on PQ sent leads whose PQ went out 3+ days ago without a
// follow-up date, and what the FLE menu's "Today" list needs (client names, 🔥 leads with no PQ),
// and a "Rushed" switch next to Filter (shows only those 🔥 leads). The switch starts off on every
// page load. A small person-with-a-star left of "Reached" once an expert was asked ("Ask an
// Expert"): grey = asked, nobody took it yet, amber = an expert is on it, green = the expert is
// done and there are PQs left to price, nothing = never asked, or all priced (expert-live.js finds out).
//   "22-Dec-26 SEA-MRS-SEA (Ax1)"  →  "🔥 Dec 22 · SEA ⇄ MRS · 1 pax"
// And left of the ID, the number of each lead of this month by "Assigned on" (oldest = 1), with the month
// and the total on top.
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

  // → { date: {y, m, d}, days, hot, past, route, pax, text } or null when it doesn't look like a request.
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
    const past = days < 0;
    const withYear = days < 0 || days > 366;
    const dateText = `${MONTHS[month - 1]} ${day}${withYear ? `, ${year}` : ''}`;
    const mark = hot ? '🔥 ' : past ? '☠️ ' : '';
    return { date: { y: year, m: month, d: day }, days, hot, past, route, pax, dateText, text: `${mark}${dateText} · ${route} · ${pax} pax` };
  }

  function departsIn(days) {
    if (days === 0) return 'Departs today';
    if (days === 1) return 'Departs tomorrow';
    return `Departs in ${days} days`;
  }

  function start(root) {
    (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('leads-list'); // fle-selfcheck.js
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
    const own = (el) => el.closest && el.closest('.flx-req, .flx-hot-only, .flx-call-dot, .flx-stale, .flx-expert, .flx-month, .flx-follow, .flx-age, .flx-split');
    // FLE's own "Later On" list (saved leads) sits on this page too: the CRM-list tools below leave it alone.
    const inLater = (el) => Boolean(el && el.closest && el.closest('#fle-later-pane'));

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
      } else if (info.past) {
        const skull = document.createElement('span');
        skull.className = 'flx-req-past';
        skull.textContent = '☠️';
        skull.title = info.days === -1 ? 'Departure date was yesterday' : `Departure date was ${-info.days} days ago`;
        mine.append(skull, ' ');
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
          const M = root.FlyMotion;
          if (M) M.filter(() => new Map(leadRows().map(({ row, id }) => [id, row])), refresh);
          else refresh();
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


    // ---- Rows, columns, the view ----
    // Since 28 Dec 2026 the CRM has one "Active leads" page (?view=active-leads, or no view at all) instead of
    // "PQ not sent" and "PQ sent": there, each lead's Status says which of the two it is.
    const listView = () => new URLSearchParams(root.location.search).get('view') || 'active-leads';
    const ACTIVE = 'active-leads';
    const withPq = (row) => (listView() === ACTIVE ? /with pq/i.test(cellText(row, columnsOf(row).status)) : listView() === 'pq-sent');
    const noPq = (row) => (listView() === ACTIVE ? /no pq/i.test(cellText(row, columnsOf(row).status)) : listView() === 'pq-not-sent');
    const firstPage = () => {
      const on = [...document.querySelectorAll('.pagination .page-item.active')].find((el) => el.getClientRects().length);
      return !on || (on.textContent || '').trim() === '1';
    };
    function leadRows() {
      const out = [];
      for (const row of document.querySelectorAll('tbody tr')) {
        if (inLater(row)) continue;
        const link = row.querySelector('a[href^="/leads/"]');
        const m = link && /^\/leads\/(\d{4,12})\/?$/.exec(link.getAttribute('href') || '');
        if (m) out.push({ row, id: m[1] });
      }
      return out;
    }
    // A column's name without the arrow the CRM puts there when the list is sorted by it ("Status ↑").
    const headText = (h) => (h.textContent || '').replace(/[↑↓▲▼]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const columns = new WeakMap(); // table → { client, status, assigned }
    function columnsOf(row) {
      const table = row.closest('table');
      if (!table) return {};
      const heads = [...table.querySelectorAll('thead th')].map(headText);
      const key = heads.join('|');
      const known = columns.get(table);
      if (known && known.key === key) return known;
      const found = { key, client: heads.indexOf('client'), status: heads.indexOf('status'), assigned: heads.indexOf('assigned on'), reached: heads.indexOf('reached'), calls: heads.indexOf('calls / pq'), profit: heads.indexOf('profit') };
      columns.set(table, found);
      return found;
    }
    const cellText = (row, index) => (index >= 0 && row.cells[index] ? (row.cells[index].innerText || row.cells[index].textContent || '').replace(/\s+/g, ' ').trim() : '');

    // ---- Good time to call: a dot by each row's call button (Client timezone switch in the menu) ----
    const DOT = 'flx-call-dot';
    const CALLS = 'data-flx-calls';
    function hourIn(zone, at) {
      try {
        return Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(at)) % 24;
      } catch (_error) {
        return null;
      }
    }
    function callDots(rows, now) {
      const clock = root.FlyClientTime;
      const on = Boolean(clock) && (!root.FlFeatures || root.FlFeatures.on('clientTime'));
      for (const { row } of rows) {
        const tel = row.querySelector('a[href^="tel:"]');
        let dot = row.querySelector(`.${DOT}`);
        let zone = null;
        if (on && tel) {
          try {
            zone = clock.lookup(tel.getAttribute('href')).zone;
          } catch (_error) {
            zone = null;
          }
        }
        // The CRM's own holder of the call button and the PQ count: laid out in columns, so the buttons
        // line up in every row whatever the counts are.
        const holder = tel && tel.parentElement && tel.parentElement.matches('div.d-flex') ? tel.parentElement : null;
        if (holder && holder.hasAttribute(CALLS) !== on) holder.toggleAttribute(CALLS, on);
        if (!on || !tel) {
          if (dot) dot.remove();
          continue;
        }
        // No phone number, or no time zone for it: an unseen dot keeps the place, so the button stays in line.
        const hour = zone ? hourIn(zone, now) : null;
        const good = hour === null ? 'none' : String(hour >= 9 && hour < 20);
        const title = hour === null ? '' : `${clock.timeText(zone, now)} for the client: ${good === 'true' ? 'a good time to call' : hour < 9 ? 'too early to call' : 'late to call'}`;
        if (!dot) {
          dot = document.createElement('span');
          dot.className = DOT;
        }
        if (dot.getAttribute('data-good') !== good) dot.setAttribute('data-good', good);
        if (dot.title !== title) {
          dot.title = title;
          if (title) {
            dot.setAttribute('role', 'img');
            dot.setAttribute('aria-label', title);
          } else {
            dot.removeAttribute('role');
            dot.removeAttribute('aria-label');
            dot.removeAttribute('title');
          }
        }
        if (dot.nextElementSibling !== tel) tel.before(dot);
      }
    }

    // ---- "Ask an Expert": who has the lead (expert-live.js asks the CRM and keeps the answers) ----
    const EXPERT = 'flx-expert';
    const EXPERT_KEY = 'flx-experts'; // { lead number: [status, expert's name, asked at, PQs without a price] }
    const EXPERT_OLD_MS = 30 * 60000; // an answer this old isn't shown any more
    // Person with a star (Tabler Icons, MIT)
    const EXPERT_ICON = ['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h.5', 'M17.8 20.817l-2.172 1.138a.392 .392 0 0 1 -.568 -.41l.415 -2.411l-1.757 -1.707a.389 .389 0 0 1 .217 -.665l2.428 -.352l1.086 -2.193a.392 .392 0 0 1 .702 0l1.086 2.193l2.428 .352a.39 .39 0 0 1 .217 .665l-1.757 1.707l.414 2.41a.39 .39 0 0 1 -.567 .411l-2.172 -1.138'];
    let expertRaw = '';
    let experts = {};
    function readExperts() {
      let raw = '';
      try {
        raw = root.localStorage.getItem(EXPERT_KEY) || '';
      } catch (_error) {
        raw = '';
      }
      if (raw === expertRaw) return;
      expertRaw = raw;
      try {
        const value = JSON.parse(raw || '{}');
        experts = value && typeof value === 'object' ? value : {};
      } catch (_error) {
        experts = {};
      }
    }
    function expertMark() {
      const mark = document.createElement('span');
      mark.className = EXPERT; // no width of its own, so "Reached" stays where it is
      const tile = document.createElement('span');
      tile.setAttribute('role', 'img');
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
      for (const d of EXPERT_ICON) {
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('d', d);
        svg.append(path);
      }
      tile.append(svg);
      mark.append(tile);
      return mark;
    }
    function expertMarks(rows, now) {
      readExperts();
      for (const { row, id } of rows) {
        const cell = row.cells[columnsOf(row).reached] || null;
        const known = Array.isArray(experts[id]) ? experts[id] : null;
        const status = known && now.getTime() - known[2] < EXPERT_OLD_MS ? known[0] : null;
        const unpriced = status === 2 ? Number(known[3]) || 0 : 0;
        let mark = row.querySelector(`.${EXPERT}`);
        if (!cell || (status !== 0 && status !== 1 && !unpriced)) {
          if (mark) mark.remove();
          continue;
        }
        if (!mark) mark = expertMark();
        const tile = mark.firstElementChild;
        const name = String(known[1] || '').trim();
        const text = status === 1 ? `${name || 'An expert'} is working on it` : status === 2 ? `${name || 'The expert'} is done. ${unpriced} PQ${unpriced === 1 ? '' : 's'} to price` : 'You asked an expert. Nobody has taken it yet';
        if (mark.getAttribute('data-on') !== String(status)) mark.setAttribute('data-on', String(status));
        if (tile.title !== text) {
          tile.title = text;
          tile.setAttribute('aria-label', text);
        }
        // Right before the cell's text, inside the element that holds it.
        const walker = document.createTreeWalker(cell, root.NodeFilter.SHOW_TEXT);
        let words = walker.nextNode();
        while (words && !words.nodeValue.trim()) words = walker.nextNode();
        const place = words ? words.parentElement : cell;
        if (words ? mark.nextSibling !== words : mark.parentElement !== cell) place.insertBefore(mark, words || cell.firstChild);
      }
    }

    // ---- The number of each lead this month, left of the ID column (expert-live.js counts them) ----
    // Outside the CRM's card, in the empty strip on its left, so nothing in the table moves. On top: the
    // month and how many leads so far ("DEC 80").
    const MONTH = 'flx-month';
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const STRIP_MIN = 22; // no room (small windows): no numbers
    let monthRaw = '';
    let month = null;
    function readMonth() {
      let raw = '';
      try {
        raw = root.localStorage.getItem(MONTH) || '';
      } catch (_error) {
        raw = '';
      }
      if (raw === monthRaw) return;
      monthRaw = raw;
      try {
        const value = JSON.parse(raw || 'null');
        month = value && value.n && /^\d{6}$/.test(value.month) && Number.isInteger(value.total) ? value : null;
      } catch (_error) {
        month = null;
      }
    }
    function monthLayer(card) {
      let layer = card.querySelector(`:scope > .${MONTH}`);
      if (!layer) {
        layer = document.createElement('div');
        layer.className = MONTH;
        const head = document.createElement('div');
        head.className = 'flx-month-head';
        head.append(document.createElement('small'), document.createElement('b'));
        layer.append(head);
        card.append(layer);
      }
      return layer;
    }
    function monthNumbers(rows) {
      readMonth();
      const used = new Set();
      const first = rows.find(({ row }) => columnsOf(row).assigned >= 0 && row.offsetHeight);
      const table = first ? first.row.closest('table') : null;
      const card = table ? table.closest('.card') : null;
      if (month && card && root.getComputedStyle(card).position !== 'static') {
        const box = card.getBoundingClientRect();
        const holder = card.parentElement.closest('.app-container') || card.parentElement;
        const strip = Math.min(40, Math.floor(box.left - holder.getBoundingClientRect().left));
        if (strip >= STRIP_MIN) {
          const layer = monthLayer(card);
          used.add(layer);
          if (layer.style.width !== `${strip}px`) layer.style.width = `${strip}px`;
          const name = MONTHS[Number(month.month.slice(4)) - 1] || '';
          const head = layer.firstElementChild;
          const place = (el, target) => {
            const at = target.getBoundingClientRect();
            const top = `${Math.round(at.top + at.height / 2 - box.top - card.clientTop)}px`;
            if (el.style.top !== top) el.style.top = top;
          };
          const top = table.querySelector('thead');
          if (top) place(head, top);
          const words = [name.slice(0, 3), String(month.total)];
          words.forEach((word, i) => { if (head.children[i].textContent !== word) head.children[i].textContent = word; });
          const title = `${month.total} lead${month.total === 1 ? '' : 's'} assigned to you in ${name}`;
          if (head.title !== title) head.title = title;
          const marks = [...layer.children].slice(1);
          let i = 0;
          for (const { row, id } of rows) {
            const n = month.n[id];
            if (!n || !row.offsetHeight || row.closest('table') !== table) continue;
            const mark = marks[i] || layer.appendChild(document.createElement('span'));
            i += 1;
            if (mark.textContent !== String(n)) mark.textContent = String(n);
            place(mark, row);
          }
          marks.slice(i).forEach((mark) => mark.remove());
        }
      }
      for (const layer of document.querySelectorAll(`.${MONTH}`)) if (!used.has(layer)) layer.remove();
    }
    try {
      document.addEventListener(MONTH, () => soon());
      root.addEventListener('storage', (event) => { if (event.key === MONTH) soon(); });
      root.addEventListener('resize', () => soon());
    } catch (_error) {
      // no numbers
    }

    try {
      document.documentElement.setAttribute('data-flx-experts', ''); // expert-live.js only asks while this is here
      document.addEventListener(EXPERT_KEY, () => soon());
      root.addEventListener('storage', (event) => { if (event.key === EXPERT_KEY) soon(); });
    } catch (_error) {
      // no marks
    }

    // ---- Saved data: follow-up dates, PQ dates, client names, 🔥 leads with no PQ ----
    const FOLLOW_PREFIX = 'fleSentFollowOn:'; // fle-sent-follow-trial.js
    const PQ_DATE_PREFIX = 'flxPqDate:'; // crm-extras.js (newest PQ date seen on the lead)
    const NAMES_KEY = 'flxLeadNames'; // { id: client name } for the menu's Today list
    const NO_PQ_KEY = 'flxTodayNoPq'; // { day, at, items } 🔥 rows last seen on PQ not sent
    const STALE_DAYS = 3;
    let store = null;
    try {
      store = root.chrome && root.chrome.storage && root.chrome.storage.local ? root.chrome.storage.local : null;
    } catch (_error) {
      store = null;
    }
    const saved = { follow: new Map(), pqDate: new Map(), done: {} };
    // "⏳ No follow-up" clicked: { leadId: 'YYYY-MM-DD' } — hidden for STALE_DAYS from that day, as if followed up.
    const DONE_KEY = 'flxStaleDone';
    if (store) store.get(DONE_KEY).then((items) => { saved.done = (items && items[DONE_KEY]) || {}; soon(); }).catch(() => null);
    const asking = new Set();
    function fetchSaved(ids) {
      if (!store) return;
      const keys = [];
      for (const id of ids) {
        if (!saved.follow.has(id) && !asking.has(FOLLOW_PREFIX + id)) keys.push(FOLLOW_PREFIX + id);
        if (!saved.pqDate.has(id) && !asking.has(PQ_DATE_PREFIX + id)) keys.push(PQ_DATE_PREFIX + id);
      }
      if (!keys.length) return;
      keys.forEach((k) => asking.add(k));
      store.get(keys).then((items) => {
        for (const k of keys) {
          const value = typeof items[k] === 'string' ? items[k] : '';
          if (k.startsWith(FOLLOW_PREFIX)) saved.follow.set(k.slice(FOLLOW_PREFIX.length), value);
          else saved.pqDate.set(k.slice(PQ_DATE_PREFIX.length), value);
        }
      }).catch(() => null).finally(() => {
        keys.forEach((k) => asking.delete(k));
        soon();
      });
    }
    try {
      root.chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        let touched = false;
        for (const [k, v] of Object.entries(changes)) {
          const value = v && typeof v.newValue === 'string' ? v.newValue : '';
          if (k.startsWith(FOLLOW_PREFIX)) { saved.follow.set(k.slice(FOLLOW_PREFIX.length), value); touched = true; }
          if (k.startsWith(PQ_DATE_PREFIX)) { saved.pqDate.set(k.slice(PQ_DATE_PREFIX.length), value); touched = true; }
          if (k === DONE_KEY) { saved.done = (v && v.newValue) || {}; touched = true; }
          if (k === 'fleLaterOnV1') touched = true; // a Later On reminder moved: "No follow-up" may come or go
        }
        if (touched) soon();
      });
    } catch (_error) {
      // no storage events (FLE was updated): marks update on the next change
    }

    let names = null; // loaded once, then merged
    let namesWritten = '';
    function saveNames(rows) {
      if (!store) return;
      const seen = {};
      for (const { row, id } of rows) {
        const name = cellText(row, columnsOf(row).client).slice(0, 60);
        if (name) seen[id] = name;
      }
      if (!Object.keys(seen).length) return;
      if (names === null) {
        names = {};
        store.get(NAMES_KEY).then((got) => {
          names = Object.assign({}, (got && got[NAMES_KEY]) || {}, names);
          saveNames(rows);
        }).catch(() => null);
        return;
      }
      let changed = false;
      for (const [id, name] of Object.entries(seen)) {
        if (names[id] !== name) {
          delete names[id];
          names[id] = name; // newest last
          changed = true;
        }
      }
      if (!changed) return;
      const ids = Object.keys(names);
      if (ids.length > 800) for (const id of ids.slice(0, ids.length - 800)) delete names[id];
      const text = JSON.stringify(names);
      if (text === namesWritten) return;
      namesWritten = text;
      store.set({ [NAMES_KEY]: names }).catch(() => null);
    }

    const cairoDay = (at) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day}`;
    };
    let noPqWritten = '';
    // The 🔥 leads without a PQ (on the page you're looking at), for the menu's Today list. Leads without a PQ
    // come first in the list, so a later page with none of them says nothing about the first.
    function saveNoPq(rows, infoOf, now) {
      if (!store || ![ACTIVE, 'pq-not-sent'].includes(listView()) || !rows.length) return;
      const open = rows.filter(({ row }) => noPq(row));
      if (!open.length && !firstPage()) return;
      const items = [];
      for (const { row, id } of open) {
        const info = infoOf.get(row);
        if (!info || !info.hot) continue;
        items.push({ id, name: cellText(row, columnsOf(row).client).slice(0, 60), when: info.dateText, route: info.route, days: info.days });
      }
      const day = cairoDay(now);
      const text = JSON.stringify([day, items]);
      if (text === noPqWritten) return;
      noPqWritten = text;
      store.set({ [NO_PQ_KEY]: { day, at: now.getTime(), items } }).catch(() => null);
    }

    // ---- "⏳ No follow-up": PQ sent 3+ days ago, no follow-up date ----
    const STALE = 'flx-stale';
    function isoDayNumber(iso) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
      return m ? dayNumber(Number(m[1]), Number(m[2]), Number(m[3])) : null;
    }
    function assignedDayNumber(text) {
      const m = /^(\d{1,2})-(\d{1,2})-(\d{4})\b/.exec(text || ''); // 20-12-2026 16:17 (day first)
      return m ? dayNumber(Number(m[3]), Number(m[2]), Number(m[1])) : null;
    }
    // On Later On with a reminder that hasn't come round yet (e.g. "call me on May 23"): no "No follow-up"
    // until that day (on the reminder's own clock).
    function laterWaits(id) {
      try {
        const later = root.FleLaterOn && root.FleLaterOn.reminderOf ? root.FleLaterOn.reminderOf(id) : null;
        const RT = root.FlyRemindTime;
        return Boolean(later && later.item && later.date && RT && RT.status(later.item).order >= 1);
      } catch (_error) {
        return false;
      }
    }
    function markFollowedUp(id) {
      if (!store || !/^\d{4,12}$/.test(id || '')) return;
      const now = new Date();
      const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const today = dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
      const next = {};
      for (const [lead, at] of Object.entries(saved.done)) if (today - isoDayNumber(at) < 30) next[lead] = at; // keep a month
      const before = saved.done[id];
      next[id] = day;
      saved.done = next;
      store.set({ [DONE_KEY]: next }).then(() => {
        // Undo (fle-undo.js): the tag comes back.
        const U = root.FlyUndo;
        if (U) U.show('Marked as followed up', () => {
          const back = { ...saved.done };
          if (before) back[id] = before; else delete back[id];
          saved.done = back;
          soon();
          return store.set({ [DONE_KEY]: back });
        });
      }).catch(() => null);
    }
    // inColumn: the Follow-up column says it (below), so no tag under the status. Returns Map(lead → why).
    function staleMarks(rows, now, inColumn) {
      const why = new Map();
      const sent = new Set(rows.filter(({ row }) => withPq(row)).map(({ id }) => id));
      if (sent.size) fetchSaved([...sent]);
      const today = dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
      for (const { row, id } of rows) {
        let mark = row.querySelector(`.${STALE}`);
        let title = '';
        if (sent.has(id) && saved.follow.has(id) && saved.pqDate.has(id) && !saved.follow.get(id)) {
          const cols = columnsOf(row);
          const pq = isoDayNumber(saved.pqDate.get(id));
          const from = pq !== null ? pq : assignedDayNumber(cellText(row, cols.assigned));
          const age = from === null ? null : today - from;
          const done = isoDayNumber(saved.done[id]);
          const followedUp = done !== null && today - done < STALE_DAYS;
          if (age !== null && age >= STALE_DAYS && !followedUp && !laterWaits(id)) {
            title = pq !== null
              ? `PQ sent ${age} days ago and no follow-up date set`
              : `Assigned ${age} days ago and no follow-up date set (open the lead once so FLE sees the PQ's date)`;
          }
        }
        if (title) why.set(id, title);
        const cell = title && !inColumn ? row.cells[columnsOf(row).status] || row.cells[row.cells.length - 1] : null;
        if (!cell) {
          if (mark) mark.remove();
          continue;
        }
        if (!mark) {
          mark = document.createElement('span');
          mark.className = STALE;
          mark.textContent = '⏳ No follow-up';
          mark.setAttribute('role', 'button');
          mark.tabIndex = 0;
          const dismiss = (event) => {
            event.preventDefault();
            event.stopPropagation();
            markFollowedUp(mark.dataset.lead);
            mark.remove();
          };
          mark.addEventListener('click', dismiss);
          mark.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') dismiss(event); });
        }
        mark.dataset.lead = id;
        title = `${title} · Click once you’ve followed up (or it can wait): hidden for ${STALE_DAYS} days`;
        if (mark.title !== title) mark.title = title;
        if (mark.parentElement !== cell) cell.append(mark);
      }
      return why;
    }

    // ---- "Active leads extras" (a switch in the menu; off = the CRM's own list) ----
    const extras = () => !root.FlFeatures || root.FlFeatures.on('leadsExtras');
    const NO_PROFIT = 'data-flx-no-profit';
    const FOLLOW_ON = 'data-flx-follow-on';
    const ZERO_PQ = 'data-flx-zero-pq';
    const SPLIT = 'flx-split';
    const AGE = 'flx-age';
    const FOLLOW = 'flx-follow';
    function plainList() {
      for (const name of [NO_PROFIT, FOLLOW_ON, ZERO_PQ, 'data-flx-profit', 'data-flx-follow-cell']) {
        for (const el of document.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
      }
      for (const el of document.querySelectorAll(`.${SPLIT}, .${AGE}, .${FOLLOW}`)) el.remove();
    }
    // Profit only where something was sold; on Active leads its place goes to Follow-up. No PQ yet = a red 0.
    function tidyColumns(rows) {
      const sold = /^pq-sold/.test(listView());
      const active = listView() === ACTIVE;
      for (const table of new Set(rows.map(({ row }) => row.closest('table')).filter(Boolean))) {
        table.toggleAttribute(NO_PROFIT, !sold && !active);
        table.toggleAttribute(FOLLOW_ON, active);
        for (const th of table.querySelectorAll('thead th')) th.toggleAttribute('data-flx-profit', headText(th) === 'profit');
      }
      for (const { row } of rows) {
        const cell = row.cells[columnsOf(row).calls];
        // the count is the CRM's own text next to the clipboard, after the call button
        const count = cell && [...cell.querySelectorAll('svg')].map((svg) => svg.parentElement).find((el) => !el.closest('a, button'));
        if (count) count.toggleAttribute(ZERO_PQ, /^0?$/.test((count.textContent || '').trim()));
      }
    }
    // The reminder on Later On (it can have a time), else the plain follow-up date.
    function reminderOn(id) {
      const later = root.FleLaterOn && root.FleLaterOn.reminderOf ? root.FleLaterOn.reminderOf(id) : null;
      return later && later.item && later.date ? later.item : { reminderDate: saved.follow.get(id) || '' };
    }
    function zoneIn(row) {
      try {
        const tel = row.querySelector('a[href^="tel:"]');
        return (tel && root.FlyClientTime && root.FlyClientTime.lookup(tel.getAttribute('href')).zone) || '';
      } catch (_error) {
        return '';
      }
    }
    // The Follow-up column: when it is, on your clock; pressing it opens the panel (follow-panel.js).
    function followCells(rows, stale, now) {
      const RT = root.FlyRemindTime;
      if (!RT) return;
      for (const { row, id } of rows) {
        const cell = row.cells[columnsOf(row).profit];
        let mark = row.querySelector(`.${FOLLOW}`);
        if (!cell || listView() !== ACTIVE) {
          if (mark) mark.remove();
          if (cell) cell.removeAttribute('data-flx-follow-cell');
          continue;
        }
        if (!mark) {
          mark = document.createElement('button');
          mark.type = 'button';
          mark.className = FOLLOW;
          mark.append(document.createElement('b'), document.createElement('span'));
          mark.setAttribute('aria-haspopup', 'dialog');
          mark.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const line = event.currentTarget.closest('tr');
            if (root.FlyFollowPanel) root.FlyFollowPanel.open({ id: event.currentTarget.dataset.lead, name: cellText(line, columnsOf(line).client), zone: zoneIn(line), anchor: event.currentTarget });
          });
        }
        const item = reminderOn(id);
        const b = RT.brief(item, now.getTime());
        const why = b.state === 'none' ? stale.get(id) : '';
        const state = why ? 'missing' : b.state;
        const text = why ? ['⏳ No follow-up', ''] : b.state === 'none' ? ['+ Set', ''] : [b.day, b.time];
        const c = RT.clocks(item);
        const title = why ? `${why}. Click to set one` : b.state === 'none' ? 'Set a follow-up' : [`${c.mine}${c.theirs ? ' for you' : ''}`, c.theirs && `${c.theirs} for the client (${c.zone})`, RT.noteOf(item)].filter(Boolean).join(' · ');
        mark.dataset.lead = id;
        if (mark.dataset.state !== state) mark.dataset.state = state;
        const was = mark.textContent;
        [...mark.children].forEach((el, i) => {
          if (el.textContent !== text[i]) el.textContent = text[i];
        });
        if (was && mark.textContent !== was && !/\d (min|h)$/.test(text[1]) && root.FlyMotion) root.FlyMotion.rise(mark, 5);
        if (mark.title !== title) mark.title = title;
        if (mark.parentElement !== cell) cell.append(mark);
        if (!cell.hasAttribute('data-flx-follow-cell')) cell.setAttribute('data-flx-follow-cell', '');
      }
    }
    // How long a lead has been yours without a PQ, under its status ("2d without PQ"; amber from the second day).
    function ages(rows, now) {
      const today = dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate());
      for (const { row } of rows) {
        const cols = columnsOf(row);
        const from = listView() === ACTIVE && noPq(row) ? assignedDayNumber(cellText(row, cols.assigned)) : null;
        const days = from === null ? 0 : today - from;
        const cell = days >= 1 ? row.cells[cols.status] : null;
        let mark = row.querySelector(`.${AGE}`);
        if (!cell) {
          if (mark) mark.remove();
          continue;
        }
        if (!mark) {
          mark = document.createElement('span');
          mark.className = AGE;
        }
        const text = `${days}d without PQ`;
        if (mark.textContent !== text) mark.textContent = text;
        mark.toggleAttribute('data-late', days >= 2);
        if (mark.parentElement !== cell) cell.append(mark);
      }
    }
    // A thin line with "With PQ" above the first lead that has one. Only while the list really is in those two
    // groups (as the CRM sorts it): sorted by another column there's nothing to divide.
    function splitLine(rows) {
      const first = rows.length ? rows[0].row.closest('tbody') : null;
      const mine = first ? rows.filter(({ row }) => row.parentElement === first) : [];
      const kinds = mine.map(({ row }) => (withPq(row) ? 'with' : noPq(row) ? 'without' : '?'));
      const turns = kinds.map((kind, i) => (i && kind !== kinds[i - 1] ? i : 0)).filter(Boolean);
      const at = listView() === ACTIVE && turns.length === 1 && !kinds.includes('?') ? mine[turns[0]].row : null;
      let line = document.querySelector(`tr.${SPLIT}`);
      if (!at) {
        if (line) line.remove();
        return;
      }
      if (!line) {
        line = document.createElement('tr');
        line.className = SPLIT;
        const cell = document.createElement('td');
        const box = document.createElement('div');
        box.append(document.createElement('span'));
        cell.append(box);
        line.append(cell);
      }
      const span = line.querySelector('span');
      const text = kinds[turns[0]] === 'with' ? 'With PQ' : 'Without PQ';
      if (span.textContent !== text) span.textContent = text;
      if (line.firstElementChild.colSpan !== at.cells.length) line.firstElementChild.colSpan = at.cells.length;
      if (line.nextElementSibling !== at) at.before(line);
    }

    function refresh() {
      if (!onList()) {
        const button = document.querySelector('.flx-hot-only');
        if (button) button.remove();
        document.querySelectorAll(`.${MONTH}`).forEach((layer) => layer.remove());
        return;
      }
      const today = new Date();
      const hotRows = new Set();
      const infoOf = new Map();
      for (const { row, cell } of requestCells()) {
        const source = originalText(cell);
        const info = parseRequest(source, today);
        if (!info) {
          undo(cell);
          continue;
        }
        render(cell, info, source);
        infoOf.set(row, info);
        if (info.hot) hotRows.add(row);
      }
      const rows = leadRows();
      callDots(rows, today);
      const more = extras();
      if (more) fetchSaved(rows.map(({ id }) => id));
      const stale = staleMarks(rows, today, more && listView() === ACTIVE);
      expertMarks(rows, today);
      if (more) {
        tidyColumns(rows);
        followCells(rows, stale, today);
        ages(rows, today);
        splitLine(rows);
      } else plainList();
      monthNumbers(rows);
      saveNames(rows);
      saveNoPq(rows, infoOf, today);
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
    root.setInterval(refresh, 60000); // the 🔥 follows the date when the list stays open past midnight; dots follow the clock
    root.addEventListener('flx-features', soon); // Client timezone, Active leads extras switched on / off
    root.addEventListener('flx-later', soon); // a reminder's time came in or changed (fle-later-on.js)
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
