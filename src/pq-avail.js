// Inside a PQ window on a lead (Copy PQ / Add PQ): OB and IB buttons next to "*IA" that copy Sabre
// availability entries for the PQ's flights ("115MARDFWCDG1015PLHR-160¥BA¥BA"), so an older PQ can be
// checked again (same booking class still open). Nothing is added anywhere else on the page.
// Reads the window's *IA and VI* boxes (gds-format.js: fromStarIA + pqDirections); a trip with more
// or other legs gets a button per leg, named by its cities. Failsafes: no buttons when the flights
// can't be read or don't add up (a note says why instead); a past date still copies, with a warning.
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
.${BOX}{display:inline-flex;align-items:center;gap:6px;margin-left:10px;vertical-align:middle;font:600 11.5px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}
.${BOX} button{all:unset;box-sizing:border-box;cursor:pointer;padding:4px 10px;border-radius:999px;border:1px solid var(--flx-green-text,#2e6b55);color:var(--flx-green-text,#2e6b55);background:var(--flx-surface,#fff);letter-spacing:.2px}
.${BOX} button:hover{background:var(--flx-green-soft,#eef6f2)}
.${BOX} button[data-copied]{background:#2e6b55;color:#fff}
.${BOX} button:focus-visible{outline:2px solid #2e6b55;outline-offset:2px}
.${BOX} .flx-pq-avail-note{font-weight:500;color:var(--flx-amber-text,#a15c00);max-width:520px;white-space:normal;line-height:1.3}
.${BOX} .flx-pq-avail-note[data-kind="problem"]{color:var(--flx-warn-text,#b3261e)}`;
  (document.head || document.documentElement).appendChild(style);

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

  // What the buttons should be for this *IA / VI*: { buttons: [{ label, line, title }], note, kind }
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
    const buttons = dirs.groups.map((group, i) => ({ label: dirs.labels[i], line: gds.formatAvailability(group), title: dirs.titles[i] }));
    return { buttons, note: warning ? `⚠ ${warning}` : '', kind: 'warning' };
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
      button.title = `${item.title}\nCopies: ${item.line}`;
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
    if (result.note) {
      const note = document.createElement('span');
      note.className = 'flx-pq-avail-note';
      note.setAttribute('data-kind', result.kind || 'warning');
      note.textContent = result.note;
      box.append(note);
    }
    if (box.parentElement !== ia.label) ia.label.append(box);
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
