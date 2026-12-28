// FTQ (1.7): the first time call question, asked once in every lead's conversation. A blank circle next to the
// client's name; pressing it slides two choices out, email or call. The picked one takes the circle's place,
// with a small tick. Pressing that opens the choices again; "FTQ" then makes it blank (with Undo).
// Kept per lead and synced to your Drive like Later On (template-sync.js). contact-links.js says where the name is.
(() => {
  'use strict';
  if (globalThis.FlyFtq || typeof document === 'undefined') return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('ftq'); // fle-selfcheck.js
  const KEY = 'flxFtq'; // { lead: { how: 'email' | 'call', at: ms } }
  const LEAD = /^\/leads\/(\d{4,12})\/?$/;
  const ICONS = Object.freeze({
    email: 'M3.5 6h17v12h-17z M4 6.500l8 6.5 8-6.5',
    call: 'M5 4h4l1.5 4.5-2.3 1.600a11 11 0 0 0 5.7 5.700l1.6-2.300L20 15v4a1.5 1.5 0 0 1-1.5 1.500A15 15 0 0 1 3.5 5.5 1.5 1.5 0 0 1 5 4z',
    tick: 'M5.5 12.500l4 4L18.5 8',
  });
  const HOW = Object.freeze({ email: 'by email', call: 'on a call' });
  let all = {};
  let ready = false;
  let open = false;
  let el = null;
  let lead = '';

  function icon(d) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.9', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }
  const known = () => (all[lead] && HOW[all[lead].how] ? all[lead] : null);
  const when = (at) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'Africa/Cairo' }).format(at);

  // The whole list is read again right before writing, so another tab's marks stay.
  function write(id, value) {
    return chrome.storage.local.get(KEY).then((got) => {
      const next = { ...(got[KEY] || {}) };
      if (value) next[id] = value;
      else delete next[id];
      all = next;
      draw();
      return chrome.storage.local.set({ [KEY]: next });
    }).catch(() => window.alert('FTQ could not be saved. Please try again.'));
  }
  function pick(how) {
    const id = lead;
    const was = known();
    if (!open) {
      show(true); // a finished one was pressed: choose again
      return;
    }
    show(false);
    if (!was || was.how !== how) void write(id, { how, at: Date.now() });
  }
  function blank() {
    if (!open) {
      show(true);
      return;
    }
    const id = lead;
    const was = known();
    show(false);
    if (!was) return;
    void write(id, null).then(() => {
      if (globalThis.FlyUndo) globalThis.FlyUndo.show('FTQ is blank again', () => write(id, was));
    });
  }
  function show(value) {
    open = value;
    draw();
  }

  function build() {
    const box = document.createElement('div');
    box.className = 'flx-ftq';
    const make = (name, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.how = name;
      b.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
      box.append(b);
      return b;
    };
    make('blank', blank).textContent = 'FTQ';
    make('email', () => pick('email')).append(icon(ICONS.email));
    make('call', () => pick('call')).append(icon(ICONS.call));
    const tick = document.createElement('span');
    tick.append(icon(ICONS.tick));
    box.append(tick);
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      show(false);
    });
    return box;
  }
  function draw() {
    if (!el) return;
    const done = known();
    const state = open ? 'open' : done ? done.how : 'blank';
    if (el.dataset.state !== state) el.dataset.state = state;
    const said = done ? `First time call question asked ${HOW[done.how]}, ${when(done.at)}` : '';
    const words = {
      blank: open ? (done ? 'Make it blank again' : 'Close') : 'First time call question: press when you’ve asked it',
      email: open ? 'Asked by email' : `${said}. Press to change`,
      call: open ? 'Asked on a call' : `${said}. Press to change`,
    };
    for (const b of el.querySelectorAll('button')) {
      const how = b.dataset.how;
      const usable = open || how === state;
      if (b.title !== words[how]) {
        b.title = words[how];
        b.setAttribute('aria-label', how === 'blank' ? `FTQ. ${words[how]}` : words[how]);
      }
      if (b.tabIndex !== (usable ? 0 : -1)) b.tabIndex = usable ? 0 : -1;
      b.toggleAttribute('data-off', !usable);
      if (open && done) b.setAttribute('aria-pressed', String(how === done.how));
      else b.removeAttribute('aria-pressed');
    }
  }

  // spot: { left, top } = just after the name, its middle (inside <body>), or null when there's no lead on screen.
  function place(spot) {
    const id = (LEAD.exec(location.pathname) || [])[1] || '';
    if (!spot || !id || !ready) {
      if (el) el.remove();
      el = null;
      open = false;
      return;
    }
    if (id !== lead) {
      lead = id;
      open = false;
    }
    if (!el || !el.isConnected) {
      el = build();
      document.body.append(el);
    }
    const [left, top] = [`${Math.round(spot.left)}px`, `${Math.round(spot.top)}px`];
    if (el.style.left !== left) el.style.left = left;
    if (el.style.top !== top) el.style.top = top;
    draw();
  }

  document.addEventListener('pointerdown', (event) => {
    if (open && el && !el.contains(event.target)) show(false);
  }, true);
  chrome.storage.local.get(KEY).then((got) => {
    all = got[KEY] || {};
    ready = true;
    window.dispatchEvent(new CustomEvent('flx-ftq')); // contact-links.js: put it next to the name
  }).catch(() => null);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY]) return;
    all = changes[KEY].newValue || {};
    draw();
  });
  globalThis.FlyFtq = Object.freeze({ place });
})();
