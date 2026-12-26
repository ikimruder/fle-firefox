// Runs inside the CRM page itself (not the extension's sandbox) so it can use the CRM's own data.
// Leads list: finds out which leads an expert has right now ("Ask an Expert"). The list doesn't say, so
// this asks the CRM for a lead the way its own page does (getLeadByNumber) and reads assistance_status:
//   0 = asked, no expert has taken it yet; 1 = an expert is on it; 2 = done; empty = never asked.
// (Not the dimmed button: the CRM also dims it with fewer than 2 price quotes or when sold and closed.)
// leads-list.js draws the mark next to "Reached". It only reads; it never asks for or ends anything.
// Easy on the CRM: one lead at a time, only rows on screen in the tab you're looking at, about 30 a
// minute at most, answers kept and shared between tabs. Leads with an expert are asked about again
// every minute, the others every 10 minutes. A lead you open (or ask an expert on) is noted for free.
(() => {
  'use strict';
  if (window.__flxExpertLiveV1__) return;
  window.__flxExpertLiveV1__ = true;

  const SWITCH_ATTR = 'data-flx-experts'; // set by leads-list.js while FLE runs here
  const CACHE_KEY = 'flx-experts'; // { lead number: [status, expert's name, asked at] }
  const LOCK_KEY = 'flx-experts-lock';
  const EVENT = 'flx-experts';
  const TICK_MS = 500;
  const BUSY_AGAIN_MS = 60000;
  const REST_AGAIN_MS = 10 * 60000;
  const KEEP_MS = 24 * 3600000;
  const KEEP_MAX = 400;
  const BURST = 10; // the first screenful quickly, then one every REFILL_MS
  const REFILL_MS = 2000;
  const TAB_ID = 'flx-' + Math.random().toString(36).slice(2);

  let running = false;
  let pausedUntil = 0;
  let troubles = 0;
  let tokens = BURST;
  let filledAt = Date.now();
  const numberOf = new Map(); // the CRM's inner id → lead number

  function pinia() {
    try {
      const app = document.getElementById('app');
      return (app && app.__vue_app__ && app.__vue_app__.config.globalProperties.$pinia) || null;
    } catch (_error) {
      return null;
    }
  }
  function leadsStore() {
    try {
      const store = pinia()._s.get('leads');
      return store && typeof store.getLeadByNumber === 'function' ? store : null;
    } catch (_error) {
      return null;
    }
  }
  // People who can't ask an expert (experts themselves) have no use for the mark.
  function mayAsk() {
    try {
      const list = pinia()._s.get('auth').permissions;
      if (!Array.isArray(list) || !list.length) return true;
      return list.some((p) => String((p && p.name) || p) === 'ask an expert');
    } catch (_error) {
      return true;
    }
  }

  function readJSON(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (_error) {
      return {};
    }
  }
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_error) {
      // storage full or blocked: the marks just don't show
    }
  }

  function save(number, status, name) {
    const now = Date.now();
    const all = readJSON(CACHE_KEY);
    all[number] = [status, name, now];
    let entries = Object.entries(all).filter(([, v]) => Array.isArray(v) && now - v[2] < KEEP_MS);
    if (entries.length > KEEP_MAX) entries = entries.sort((a, b) => b[1][2] - a[1][2]).slice(0, KEEP_MAX);
    writeJSON(CACHE_KEY, Object.fromEntries(entries));
    document.dispatchEvent(new Event(EVENT));
  }
  // What a lead's data says. Anything unexpected counts as "no expert": no mark.
  function note(number, lead) {
    const id = String(number);
    if (!/^\d{4,12}$/.test(id)) return;
    const s = lead && typeof lead === 'object' && String(lead.number) === id ? lead.assistance_status : null;
    const status = s === 0 || s === 1 || s === 2 ? s : null;
    if (lead && lead.id !== undefined) numberOf.set(lead.id, id);
    save(id, status, status === 1 ? String(lead.current_expert_name || '').trim().slice(0, 60) : '');
  }

  // Leads the CRM loads or changes by itself: opening a lead, "Ask an Expert", "Assistance completed".
  let watched = null;
  function watch(store) {
    if (watched === store || typeof store.$onAction !== 'function') return;
    watched = store;
    try {
      store.$onAction(({ name, args, after }) => {
        if (name === 'getLeadByNumber') {
          after((lead) => {
            try {
              if (lead && lead.number !== undefined) note(args[0], lead);
            } catch (_error) { /* only a mark */ }
          });
        } else if (name === 'updateAssistanceStatus') {
          after(() => {
            try {
              const number = numberOf.get(args[0]);
              if (number && (args[1] === 0 || args[1] === 2)) save(number, args[1], '');
            } catch (_error) { /* only a mark */ }
          });
        }
      }, true);
    } catch (_error) {
      // an older or newer store: the list still asks by itself
    }
  }

  // The rows on screen whose table has a "Reached" column (where the mark goes), top to bottom.
  function numbersOnScreen() {
    const out = [];
    for (const row of document.querySelectorAll('tbody tr')) {
      if (row.closest('#fle-later-pane')) continue;
      const link = row.querySelector('a[href^="/leads/"]');
      const m = link && /^\/leads\/(\d{4,12})\/?$/.exec(link.getAttribute('href') || '');
      if (!m) continue;
      const box = row.getBoundingClientRect();
      if (!box.height || box.bottom < 0 || box.top > window.innerHeight) continue;
      const table = row.closest('table');
      if (!table || ![...table.querySelectorAll('thead th')].some((h) => /^\s*reached\s*$/i.test(h.textContent || ''))) continue;
      out.push(m[1]);
    }
    return out;
  }
  function next(now) {
    const known = readJSON(CACHE_KEY);
    let busy = null;
    let rest = null;
    for (const number of numbersOnScreen()) {
      const v = Array.isArray(known[number]) ? known[number] : null;
      if (!v) return number; // never asked about: first
      const age = now - v[2];
      if ((v[0] === 0 || v[0] === 1) && age > BUSY_AGAIN_MS) busy = busy || number;
      else if (age > REST_AGAIN_MS) rest = rest || number;
    }
    return busy || rest;
  }

  async function tick() {
    const store = leadsStore();
    if (store) watch(store);
    const now = Date.now();
    const fill = Math.floor((now - filledAt) / REFILL_MS);
    if (fill > 0) {
      tokens = Math.min(BURST, tokens + fill);
      filledAt += fill * REFILL_MS;
    }
    if (!store || running || tokens < 1 || now < pausedUntil || document.hidden) return;
    if (!document.documentElement.hasAttribute(SWITCH_ATTR)) return;
    if (!/^\/leads\/?$/.test(location.pathname)) return;
    if (/sold|closed|expired/i.test(new URLSearchParams(location.search).get('view') || '')) return;
    if (!mayAsk()) return;
    const number = next(now);
    if (!number) return;
    const lock = readJSON(LOCK_KEY);
    if (lock.tab && lock.tab !== TAB_ID && now - lock.at < 2500) return; // another window is asking right now
    writeJSON(LOCK_KEY, { tab: TAB_ID, at: now });

    running = true;
    tokens -= 1;
    try {
      const lead = await store.getLeadByNumber(number);
      if (watched !== store) note(number, lead); // otherwise watch() has just noted it
      troubles = 0;
    } catch (error) {
      const status = error && error.response && error.response.status;
      if (status === 403 || status === 404) {
        save(number, null, ''); // not a lead we may see: no mark, asked again in 10 minutes
      } else {
        troubles += 1;
        pausedUntil = Date.now() + Math.min(300000, (status === 429 ? 60000 : 15000) * troubles);
      }
    } finally {
      running = false;
    }
  }

  setInterval(tick, TICK_MS);
})();
