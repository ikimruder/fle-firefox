// Lead page: the client's local time next to their phone number, from the area code (US / Canada)
// or the country code (e.g. "847 → 6:05 PM CST"), so nobody calls at 2 AM. "Client timezone" in the
// FLE menu turns it off. Also a phone check: a number that looks wrong (no such area code, a US
// number that can't exist, an unknown country code) gets an amber "Check number", and Call / Text /
// a text template ask for a second click before using it.
// Failsafes: no time is shown when the zone isn't certain (a country with several time zones);
// "~" marks area codes split between two zones (the time most of their people use).
(function attachClientTime(root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.FlyClientTime = api;
  if (typeof document !== 'undefined' && root.location && /(^|\.)crm\.flyluxury\.com$/.test(root.location.hostname)) api.start(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function createClientTime(root) {
  'use strict';

  function data() {
    return root.FlyClientTimeData || { nanp: {}, approx: [], prefixes: {} };
  }

  function offsetMinutes(zone, at) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(at);
      const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || '';
      const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name);
      return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
    } catch (_error) {
      return null;
    }
  }

  // "tel:+18472269126" → { zone, approx, where, problem } (zone null when not certain).
  function lookup(tel, at) {
    const D = data();
    const digits = String(tel || '').replace(/\D/g, '');
    const plus = /^tel:\+/.test(String(tel || '')) || String(tel || '').trim().startsWith('+');
    if (!digits) return { zone: null, problem: 'No number' };
    if (digits.length === 11 && digits[0] === '1') {
      const area = digits.slice(1, 4);
      const exchange = digits[4];
      if (!/[2-9]/.test(area[0]) || !/[2-9]/.test(exchange)) return { zone: null, problem: `${digits.slice(1, 4)}-${digits.slice(4, 7)} can’t be a US / Canada number` };
      const zone = D.nanp[area];
      if (!zone) return { zone: null, problem: `${area} isn’t a US / Canada area code` };
      return { zone, approx: D.approx.includes(area), where: `area code ${area}` };
    }
    if (digits[0] === '1') return { zone: null, problem: `A US / Canada number has 10 digits after +1 (this one has ${digits.length - 1})` };
    if (!plus) return { zone: null, problem: 'No country code' };
    if (digits.length < 8 || digits.length > 15) return { zone: null, problem: `${digits.length} digits is too ${digits.length < 8 ? 'short' : 'long'} for a phone number` };
    // Longest matching prefix (country code, or a region inside it).
    for (let len = Math.min(digits.length, 8); len >= 1; len -= 1) {
      const zones = D.prefixes[digits.slice(0, len)];
      if (!zones) continue;
      const known = zones.filter(Boolean);
      const now = at || new Date();
      const offsets = new Set(known.map((zone) => offsetMinutes(zone, now)));
      if (known.length && offsets.size === 1) return { zone: known[0], approx: known.length > 1, where: `+${digits.slice(0, len)}` };
      return { zone: null, where: `+${digits.slice(0, len)}` }; // several time zones: don't guess
    }
    return { zone: null, problem: `+${digits.slice(0, 3)}… isn’t a known country code` };
  }

  function clockText(zone, at) {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(at || new Date());
    } catch (_error) {
      return '';
    }
  }

  function timeText(zone, at) {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(at || new Date());
    } catch (_error) {
      return '';
    }
  }

  function start(root) {
    (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('client-time'); // fle-selfcheck.js
    const document = root.document;
    const LEAD = /^\/leads\/\d+\/?$/;
    const FEATURE = 'clientTime';
    const MARK = 'data-flx-contact';
    let confirmUntil = 0;

    const on = () => !root.FlFeatures || root.FlFeatures.on(FEATURE);

    function phoneElement() {
      return [...document.querySelectorAll(`[${MARK}^="tel:"]`)].find((el) => el.getClientRects().length) || null;
    }

    function label() {
      let box = document.getElementById('flx-client-time');
      if (!box) {
        box = document.createElement('span');
        box.id = 'flx-client-time';
        document.body.appendChild(box);
      }
      return box;
    }

    function remove() {
      const box = document.getElementById('flx-client-time');
      if (box) box.remove();
    }

    let current = { tel: null, info: null };
    function update() {
      const phone = LEAD.test(root.location.pathname) ? phoneElement() : null;
      if (!phone) {
        current = { tel: null, info: null };
        return remove();
      }
      const tel = phone.getAttribute(MARK);
      const now = new Date();
      const info = lookup(tel, now);
      current = { tel, info };
      const wantTime = on() && info.zone;
      if (!wantTime && !info.problem) return remove();

      const box = label();
      const asking = Date.now() < confirmUntil;
      const text = info.problem ? (asking ? '⚠ Check number · click again' : '⚠ Check number') : `${info.approx ? '~' : ''}${clockText(info.zone, now)}`;
      if (box.textContent !== text) box.textContent = text;
      box.className = info.problem ? 'flx-ct-problem' : '';
      box.title = info.problem
        ? `${info.problem}. Call and Text ask for a second click.`
        : `Client’s local time: ${timeText(info.zone, now)} (${info.zone.replace(/_/g, ' ')}), from the ${info.where}${info.approx ? '; this area spans two time zones, so it’s the one most people there use' : ''}.`;

      // Same font, size and line as the number (so it sits on the number's baseline), grouped with
      // the Call / Text icons: right-aligned just before Call. No room → hidden (it's on Call's tooltip too).
      const range = document.createRange();
      range.selectNodeContents(phone);
      const text1 = range.getBoundingClientRect();
      const style = root.getComputedStyle(phone);
      box.style.fontFamily = style.fontFamily;
      box.style.fontSize = style.fontSize;
      box.style.fontWeight = '400';
      box.style.lineHeight = `${text1.height}px`;
      box.style.height = `${text1.height}px`;
      box.style.top = `${Math.round(text1.top + root.scrollY)}px`;
      const actions = document.querySelector('[data-flx-phone-actions]');
      const call = actions && actions.querySelector('[data-flx-action="call"]');
      if (call) call.title = info.zone && on() ? `Call with RingCentral · ${timeText(info.zone, now)} there` : 'Call with RingCentral';
      const icons = actions ? [...actions.querySelectorAll('[data-flx-action]')].map((el) => el.getBoundingClientRect()).filter((r) => r.width && Math.abs((r.top + r.bottom) / 2 - (text1.top + text1.bottom) / 2) < 14) : [];
      let right = text1.right;
      for (const r of icons) if (r.left < right + 14) right = Math.max(right, r.right); // the template icon after the number
      const after = icons.filter((r) => r.left >= right).map((r) => r.left);
      const limit = after.length ? Math.min(...after) - 10 : null; // 10 px: the same gap as between the icons
      box.style.visibility = 'hidden';
      const width = box.getBoundingClientRect().width;
      box.style.left = `${Math.round((limit !== null ? limit - width : right + 10) + root.scrollX)}px`;
      const fits = limit === null || limit - width >= right + 10;
      if (!fits && asking) {
        // The first-click warning always shows (briefly): under the number, never over the icons.
        box.style.left = `${Math.round(text1.left + root.scrollX)}px`;
        box.style.top = `${Math.round(text1.bottom + 9 + root.scrollY)}px`;
      }
      box.style.visibility = fits || asking ? 'visible' : 'hidden';
    }

    // A number that looks wrong: Call / Text / template ask for a second click (within 6 s).
    document.addEventListener('click', (event) => {
      const button = event.target && event.target.closest && event.target.closest('[data-flx-phone-actions] [data-flx-action]');
      if (!button || !current.info || !current.info.problem) return;
      if (Date.now() < confirmUntil) {
        confirmUntil = 0;
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      confirmUntil = Date.now() + 6000;
      const box = label();
      update();
      root.setTimeout(update, 6100);
    }, true);

    let frame = null;
    const soon = () => {
      if (frame === null) frame = root.setTimeout(() => {
        frame = null;
        update();
      }, 150);
    };
    new root.MutationObserver((records) => {
      if (records.every((r) => (r.target.id || '') === 'flx-client-time' || (r.target.parentElement && r.target.parentElement.id === 'flx-client-time'))) return;
      soon();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    root.addEventListener('resize', soon);
    root.addEventListener('scroll', soon, true);
    root.addEventListener('flx-features', update);
    root.setInterval(update, 30000); // the clock moves on
    update();
  }

  return { lookup, timeText, clockText, start };
});
