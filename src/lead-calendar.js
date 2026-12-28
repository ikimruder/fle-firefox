// Lead page: pressing a date in Request Details opens a small calendar under the dates, with the lead's own
// days in colour: green = the day they leave, amber = the day they come back, blue = flights in between
// (multi-city), the days between softly tinted. One month; a month for each when the dates are in different
// months, so every date is in sight. Pressing a date again, Esc or a press anywhere else closes it.
// Nothing is added to the page until a date is pressed, and the CRM's own text is never changed.
(() => {
  'use strict';
  const ID = 'flx-cal';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY = 86400000;
  const MOST_MONTHS = 3;
  const JUST_PASSED = 60; // days

  // ---- dates (no page needed) ----
  // "May 19", "May 09", "Sep 26, 2027" → { month, day, year | null }
  function parseDay(text) {
    const m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(String(text || '').trim());
    if (!m) return null;
    const month = MONTHS.findIndex((name) => name.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3)));
    const day = Number(m[2]);
    if (month < 0 || !MONTHS[month].toLowerCase().startsWith(m[1].toLowerCase().replace(/^sept$/, 'sep')) || day < 1 || day > 31) return null;
    return { month, day, year: m[3] ? Number(m[3]) : null };
  }
  const real = (year, d) => {
    const t = Date.UTC(year, d.month, d.day);
    return new Date(t).getUTCMonth() === d.month ? t : null; // not Feb 29 in a common year
  };
  function onOrAfter(d, floor) {
    if (d.year) return real(d.year, d);
    const from = new Date(floor).getUTCFullYear();
    for (let y = from; y <= from + 8; y += 1) {
      const t = real(y, d);
      if (t !== null && t >= floor) return t;
    }
    return null;
  }
  // The CRM leaves the year out. The next such day from today, as FLE's search buttons read it. Unless that
  // day was in the last 60 days and after the lead was created: then the trip has just gone, not next year's.
  // created, today: UTC midnights (created may be null) → the days as UTC midnights, or null
  function resolve(texts, created, today) {
    const parsed = texts.map(parseDay);
    if (!parsed.length || parsed.includes(null)) return null;
    const next = onOrAfter(parsed[0], today);
    const since = created === null || created === undefined ? null : onOrAfter(parsed[0], created);
    const out = [since !== null && since < today && today - since <= JUST_PASSED * DAY ? since : next];
    for (const d of parsed.slice(1)) out.push(out[out.length - 1] === null ? null : onOrAfter(d, out[out.length - 1]));
    return out.includes(null) || out.some((t, i) => i && t < out[i - 1]) ? null : out;
  }
  // Months to show, as year * 12 + month.
  function monthsOf(days) {
    const all = [...new Set(days.map((t) => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth()))];
    return all.slice(0, MOST_MONTHS);
  }
  const short = (t) => {
    const d = new Date(t);
    return `${WEEK[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`;
  };
  // legs: [{ from, to, day }] → each with its role: 'out', 'back' or 'mid'
  function roles(legs) {
    const last = legs.length - 1;
    const back = last > 0 && (legs[last].to === legs[0].from || last === 1 && legs[1].from === legs[0].to && sameCity(legs[1].to, legs[0].from));
    return legs.map((leg, i) => Object.assign({ role: i === 0 ? 'out' : i === last && back ? 'back' : 'mid' }, leg));
  }
  // Home to the city's other airport (EWR out, JFK back) is a return too.
  function sameCity(a, b) {
    const data = globalThis.FlyAirports && (globalThis.FlyAirports.data || globalThis.FlyAirports);
    const near = { EWR: 'New York', LGA: 'New York', JFK: 'New York', NYC: 'New York' };
    const city = (code) => near[code] || (data && data[code] && data[code].slice(0, 2).join()) || code;
    return city(a) === city(b);
  }
  function lengthText(days) {
    const n = Math.round((days[days.length - 1] - days[0]) / DAY);
    return n === 0 ? 'Same day' : n === 1 ? '1 day' : `${n} days`;
  }

  const api = { parseDay, resolve, monthsOf, roles, lengthText, short };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined' || globalThis.FlyLeadCalendar) return;
  globalThis.FlyLeadCalendar = api;

  // ---- the page ----
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const clean = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();
  const onLead = () => /^\/leads\/\d+\/?$/.test(location.pathname);

  function created() {
    for (const row of document.querySelectorAll('.lead-detail-row')) {
      if (!row.getClientRects().length || !/^created at$/i.test(clean(row.querySelector('.lead-detail-label')))) continue;
      const m = /^(\d{1,2})-(\d{1,2})-(\d{4})/.exec(clean(row.querySelector('.lead-detail-value')));
      if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
    }
    return null;
  }
  // The request the pressed date is in → { segments, legs } or null
  function read(segment) {
    const card = segment.parentElement;
    const segments = card ? [...card.querySelectorAll('.request-segment')] : [];
    const now = new Date();
    const days = resolve(segments.map((s) => clean(s.querySelector('.request-date'))), created(), Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    if (!days) return null;
    const legs = segments.map((s, i) => {
      const codes = clean(s.querySelector('.request-route')).match(/\b[A-Z]{3}\b/g) || ['', ''];
      return { from: codes[0], to: codes[1] || '', day: days[i] };
    });
    return { segments, legs: roles(legs) };
  }

  let open = null; // { box, segment, trip, shift, watch }
  const signature = (trip) => trip.legs.map((l) => `${l.from}${l.to}${l.day}`).join();

  function monthGrid(index, trip, side) {
    const year = Math.floor(index / 12);
    const month = index % 12;
    const part = make('div', 'flx-cal-month');
    const head = make('div', 'flx-cal-head');
    const arrow = (by) => {
      const b = make('button', 'flx-cal-arrow', by < 0 ? '‹' : '›');
      b.type = 'button';
      b.setAttribute('aria-label', by < 0 ? 'Earlier' : 'Later');
      b.dataset.by = by;
      return b;
    };
    head.append(side.first ? arrow(-1) : make('span', 'flx-cal-arrow'), make('b', '', `${MONTHS[month]} ${year}`), side.last ? arrow(1) : make('span', 'flx-cal-arrow'));
    const grid = make('div', 'flx-cal-days');
    for (const name of WEEK) grid.append(make('i', '', name.slice(0, 2)));
    const blanks = new Date(Date.UTC(year, month, 1)).getUTCDay();
    for (let i = 0; i < blanks; i += 1) grid.append(make('span'));
    const first = trip.legs[0].day;
    const last = trip.legs[trip.legs.length - 1].day;
    for (let d = 1; d <= new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); d += 1) {
      const t = Date.UTC(year, month, d);
      const cell = make('span');
      const here = trip.legs.filter((leg) => leg.day === t);
      if (last > first && t >= first && t <= last) cell.dataset.in = t === first ? 'start' : t === last ? 'end' : 'mid';
      if (here.length) {
        const mark = make('b', '', String(d));
        mark.dataset.role = here[0].role;
        if (here.length > 1 && here[here.length - 1].role !== here[0].role) mark.dataset.also = here[here.length - 1].role;
        mark.title = here.map((leg) => `${leg.from} → ${leg.to}`).join('\n');
        cell.append(mark);
      } else {
        cell.textContent = String(d);
      }
      grid.append(cell);
    }
    part.append(head, grid);
    return part;
  }

  function footer(trip) {
    const foot = make('div', 'flx-cal-foot');
    const line = (role, text) => {
      const el = make('span');
      const dot = make('i');
      dot.dataset.role = role;
      el.append(dot, text);
      foot.append(el);
    };
    const plain = trip.legs.every((leg) => leg.role !== 'mid');
    for (const leg of trip.legs) line(leg.role, plain ? `${leg.role === 'out' ? 'Leaves' : 'Returns'} ${short(leg.day)}` : `${leg.from} → ${leg.to} ${short(leg.day)}`);
    if (trip.legs.length > 1) foot.append(make('span', 'flx-cal-length', lengthText(trip.legs.map((leg) => leg.day))));
    return foot;
  }

  function draw() {
    const { box, trip, shift } = open;
    const months = monthsOf(trip.legs.map((leg) => leg.day));
    const row = make('div', 'flx-cal-months');
    months.forEach((index, i) => row.append(monthGrid(index + shift, trip, { first: i === 0, last: i === months.length - 1 })));
    box.replaceChildren(row, footer(trip));
    box.dataset.months = months.length;
  }

  // Under the last date, its right edge on the dates' right edge; above them only when it doesn't fit below.
  function place() {
    const { box, trip } = open;
    const top = trip.segments[0].getBoundingClientRect();
    const low = trip.segments[trip.segments.length - 1].getBoundingClientRect();
    box.style.left = '0px'; // its full width, wherever it was
    const h = box.offsetHeight;
    const above = low.bottom + 6 + h > window.innerHeight && top.top - 6 - h > 80;
    const left = Math.min(Math.max(10, low.right - box.offsetWidth), document.documentElement.clientWidth - box.offsetWidth - 10);
    box.style.left = `${Math.round(Math.max(10, left) + window.scrollX)}px`;
    box.style.top = `${Math.round((above ? top.top - 6 - h : low.bottom + 6) + window.scrollY)}px`;
  }

  function close() {
    if (!open) return;
    const { box, watch } = open;
    clearInterval(watch);
    open = null;
    const M = globalThis.FlyMotion;
    box.removeAttribute('id');
    box.style.pointerEvents = 'none';
    if (M) M.leave(box, () => box.remove());
    else box.remove();
  }

  function show(segment, trip) {
    const box = make('div', 'flx-cal');
    box.id = ID;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Trip dates');
    open = { box, segment, trip, shift: 0 };
    draw();
    document.body.append(box);
    place();
    const M = globalThis.FlyMotion;
    if (M) M.grow(box, segment.querySelector('.request-date'));
    // The CRM can redraw the lead or go to another one while it's open.
    open.watch = setInterval(() => {
      const now = open && open.segment.isConnected && open.segment.getClientRects().length && onLead() ? read(open.segment) : null;
      if (!now) close();
      else if (signature(now) !== signature(open.trip)) {
        Object.assign(open, { trip: now, shift: 0 });
        draw();
        place();
      } else {
        place();
      }
    }, 500);
  }

  // The date is a small target: its end of the row counts too.
  function pressed(event) {
    const el = event.target && event.target.closest ? event.target.closest('.request-segment') : null;
    const date = el && el.querySelector('.request-date');
    return date && event.clientX >= date.getBoundingClientRect().left - 8 ? el : null;
  }

  document.addEventListener('click', (event) => {
    if (open && open.box.contains(event.target)) {
      const arrow = event.target.closest('button[data-by]');
      if (!arrow) return;
      const by = Number(arrow.dataset.by);
      open.shift += by;
      draw();
      open.box.querySelector(`button[data-by="${by}"]`).focus({ preventScroll: true });
      return;
    }
    const segment = onLead() && !event.button ? pressed(event) : null;
    const was = Boolean(open);
    close();
    if (!segment || was) return;
    const trip = read(segment);
    if (trip) show(segment, trip);
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close();
    }
  }, true);
  window.addEventListener('resize', () => open && place());

  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('lead-calendar'); // fle-selfcheck.js
})();
