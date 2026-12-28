// Inside a PQ window on a lead (Copy PQ / Add PQ): OB and IB buttons next to "*IA" that copy Sabre
// availability entries for the PQ's flights ("115MARDFWCDG1015PLHR-160¥BA¥BA"), so an older PQ can be
// checked again (same booking class still open). Nothing is added anywhere else on the page.
// Reads the window's *IA and VI* boxes (gds-format.js: fromStarIA + pqDirections); a trip with more
// or other legs gets a button per leg, named by its cities. Failsafes: no buttons when the flights
// can't be read or don't add up (a note says why instead); a past date still copies, with a warning.
// Next to them: the trip warnings (trip-warn.js), small red and amber labels, details on hover. The hover over
// OB / IB also says which cabin each booking class is (booking-classes.js).
(() => {
  'use strict';
  if (window.__flxPqAvail) return;
  window.__flxPqAvail = true;
  if (globalThis.FlyGds) (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('pq-avail'); // fle-selfcheck.js

  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const BOX = 'flx-pq-avail';
  const COPIED_MS = 1400;
  const text = (el) => String((el && el.textContent) || '').replace(/\s+/g, ' ').trim();

  const style = document.createElement('style');
  style.textContent = `
.${BOX}{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px;margin-left:10px;vertical-align:middle;font:600 11.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
.${BOX} button{all:unset;box-sizing:border-box;cursor:pointer;padding:4px 10px;border-radius:999px;border:1px solid var(--flx-green-text,#2e6b55);color:var(--flx-green-text,#2e6b55);background:var(--flx-surface,#fff);letter-spacing:.2px}
.${BOX} button:hover{background:var(--flx-green-soft,#eef6f2)}
.${BOX} button[data-copied]{background:#2e6b55;color:#fff}
.${BOX} button:focus-visible{outline:2px solid #2e6b55;outline-offset:2px}
.${BOX} .flx-pq-avail-note{font-weight:500;color:var(--flx-amber-text,#a15c00);max-width:520px;white-space:normal;line-height:1.3}
.${BOX} .flx-pq-avail-note[data-kind="problem"]{color:var(--flx-warn-text,#b3261e)}
.${BOX} .flx-trip-warn{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:999px;white-space:nowrap;cursor:default;background:var(--flx-amber-soft,#fff4dc);color:var(--flx-amber-text,#8a5200)}
.${BOX} .flx-trip-warn[data-level="red"]{background:var(--flx-red-soft,#fde8e6);color:var(--flx-red-text,#b3261e)}
.${BOX} .flx-trip-warn svg{width:13px;height:13px;flex:none;fill:none;stroke:currentColor;stroke-width:2.3;stroke-linecap:round;stroke-linejoin:round}`;
  (document.head || document.documentElement).appendChild(style);

  const CLOCK = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2';
  const ICONS = {
    tight: CLOCK,
    long: CLOCK,
    airport: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
    overnight: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
    mixed: 'M6 4v9.5A2.5 2.5 0 0 0 8.5 16H16a2 2 0 0 1 2 2v2M8 20h10M10 11h6',
    train: 'M7 3h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM5 10h14M9 17l-2.5 4M15 17l2.5 4M9 13.5h.01M15 13.5h.01',
    bus: 'M6 4h12a2 2 0 0 1 2 2v11H4V6a2 2 0 0 1 2-2zM4 11h16M7 17v3M17 17v3M8 14h.01M16 14h.01',
  };
  function warnLabel(warning) {
    const label = document.createElement('span');
    label.className = 'flx-trip-warn';
    label.setAttribute('data-level', warning.level);
    label.setAttribute('data-kind', warning.kind);
    label.title = warning.title;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', ICONS[warning.kind]);
    svg.append(shape);
    label.append(svg, warning.label);
    return label;
  }

  // The *IA / *VI label in a PQ window, and its box (the label sits right above it in the same row).
  function field(modal, name) {
    const label = Array.from(modal.querySelectorAll('label')).find((l) => {
      const own = l.querySelector('span.required') || l;
      return text(own).replace(/\*/g, '').toUpperCase() === name;
    });
    const box = label && label.parentElement && label.parentElement.querySelector('textarea');
    return label && box ? { label, box } : null;
  }

  function copyText(value) {
    const fallback = () => {
      const area = document.createElement('textarea');
      area.value = value;
      area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_error) {
        ok = false;
      }
      area.remove();
      return ok;
    };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(value).then(() => true, () => fallback());
    return Promise.resolve(fallback());
  }

  const cityOf = (code) => {
    const data = globalThis.FlyAirports && (globalThis.FlyAirports.data || globalThis.FlyAirports);
    const entry = data && data[code];
    return entry ? `${entry[0]}|${entry[1]}` : code;
  };

  // Reading the trip's warnings must never cost the OB / IB buttons.
  function tripWarnings(segments, vi, dirs) {
    try {
      const roundTrip = dirs.labels.join() === 'OB,IB';
      return globalThis.FlyTrip.warnings(segments, vi, (i) => (!roundTrip ? '' : dirs.groups[1].includes(segments[i]) ? 'On the way back' : 'On the way out'));
    } catch (_error) {
      return [];
    }
  }
  function classText(group, vi) {
    try {
      return globalThis.FlyTrip.classLines(group, vi).join('\n');
    } catch (_error) {
      return '';
    }
  }

  // What the buttons should be for this *IA / VI*: { buttons: [{ label, line, title }], warnings, note, kind }
  function plan(ia, vi) {
    const gds = globalThis.FlyGds;
    if (!gds || !gds.fromStarIA) return null;
    if (!String(ia || '').trim()) return { buttons: [], note: '' };
    const read = gds.fromStarIA(ia, vi, new Date());
    if (!read.segments.length) return { buttons: [], note: read.problem || 'No flights found in the *IA.', kind: 'problem' };
    const dirs = gds.pqDirections(read.segments, cityOf);
    const problem = read.problem || dirs.problem;
    if (problem) return { buttons: [], note: problem, kind: 'problem' };
    const warning = gds.dateWarning ? gds.dateWarning({ segments: read.segments }, new Date()) : null;
    const buttons = dirs.groups.map((group, i) => ({ label: dirs.labels[i], line: gds.formatAvailability(group), title: dirs.titles[i], classes: classText(group, vi) }));
    return { buttons, warnings: tripWarnings(read.segments, vi, dirs), note: warning ? `⚠ ${warning}` : '', kind: 'warning' };
  }

  function render(modal) {
    const ia = field(modal, 'IA');
    let box = modal.querySelector(`.${BOX}`);
    if (!ia) {
      if (box) box.remove();
      return;
    }
    const vi = field(modal, 'VI');
    const signature = `${ia.box.value}\u0000${vi ? vi.box.value : ''}`;
    if (box && box.getAttribute('data-sig') === signature && box.parentElement === ia.label) return;
    const result = plan(ia.box.value, vi ? vi.box.value : '');
    if (!result) return;
    if (!box) {
      box = document.createElement('span');
      box.className = BOX;
    }
    box.setAttribute('data-sig', signature);
    box.textContent = '';
    for (const item of result.buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.label;
      button.title = [item.title, item.classes, `Copies: ${item.line}`].filter(Boolean).join('\n');
      button.setAttribute('data-line', item.line);
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        copyText(item.line).then((ok) => {
          button.textContent = ok ? 'Copied ✓' : 'Couldn’t copy';
          if (ok) button.setAttribute('data-copied', '');
          setTimeout(() => {
            button.textContent = item.label;
            button.removeAttribute('data-copied');
          }, COPIED_MS);
        });
      });
      box.append(button);
    }
    for (const warning of result.warnings || []) box.append(warnLabel(warning));
    if (result.note) {
      const note = document.createElement('span');
      note.className = 'flx-pq-avail-note';
      note.setAttribute('data-kind', result.kind || 'warning');
      note.textContent = result.note;
      box.append(note);
    }
    if (box.parentElement !== ia.label) ia.label.append(box);
    // It sits in the *IA box's <label>, and a press on a label presses the first button in it (OB): not from
    // a warning, the note or the word "*IA" itself.
    if (!ia.label.__flxNoPress) {
      ia.label.__flxNoPress = true;
      ia.label.addEventListener('click', (event) => {
        if (!event.target.closest('button') && ia.label.control && ia.label.control.closest(`.${BOX}`)) event.preventDefault();
      });
    }
  }

  // Only open PQ windows ("*IA" and "*VI" boxes inside a shown modal) on a lead page.
  function tick() {
    if (!LEAD_PATH.test(location.pathname)) return;
    for (const modal of document.querySelectorAll('.modal')) {
      const shown = modal.classList.contains('show') && modal.getClientRects().length > 0;
      if (shown) render(modal);
      else {
        const box = modal.querySelector(`.${BOX}`);
        if (box) box.remove();
      }
    }
  }
  // The CRM fills the boxes itself when a window opens (no input event), and you can edit them: check often.
  setInterval(tick, 600);
  document.addEventListener('input', (event) => {
    if (event.target && event.target.tagName === 'TEXTAREA' && event.target.closest('.modal')) setTimeout(tick, 50);
  }, true);
  tick();
})();
