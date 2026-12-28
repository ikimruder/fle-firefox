// Runs inside the CRM page itself (not the extension's sandbox) so it can use the CRM's own data.
// Leads list: finds out which leads an expert has right now ("Ask an Expert"). The list doesn't say, so
// this asks the CRM for a lead the way its own page does (getLeadByNumber) and reads assistance_status:
//   0 = asked, no expert has taken it yet; 1 = an expert is on it; 2 = done; empty = never asked.
// For a lead the expert is done with, it also counts the PQs still without a price (the red $0.00 on the
// lead, hidden PQs left out): the mark stays green until they're all priced.
// (Not the dimmed button: the CRM also dims it with fewer than 2 price quotes or when sold and closed.)
// Also numbers your leads of this month (see "the number of each lead this month" below).
// leads-list.js draws the mark next to "Reached". It only reads; it never asks for or ends anything.
// Easy on the CRM: one lead at a time, only rows on screen in the tab you're looking at, about 30 a
// minute at most, answers kept and shared between tabs. Leads with an expert are asked about again
// every minute, the others every 10 minutes. A lead you open (or ask an expert on) is noted for free.
(() => {
  'use strict';
  if (window.__flxExpertLiveV1__) return;
  window.__flxExpertLiveV1__ = true;

  const SWITCH_ATTR = 'data-flx-experts'; // set by leads-list.js while FLE runs here
  const CACHE_KEY = 'flx-experts'; // { lead number: [status, expert's name, asked at, PQs without a price (status 2 only)] }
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

  function save(number, status, name, unpriced) {
    const now = Date.now();
    const all = readJSON(CACHE_KEY);
    all[number] = status === 2 && Number.isInteger(unpriced) ? [status, name, now, unpriced] : [status, name, now];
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
    const expert = status === 2 && !lead.current_expert_name && Array.isArray(lead.experts) ? lead.experts[lead.experts.length - 1] : null;
    const name = status === 1 || status === 2 ? String(lead.current_expert_name || (expert && expert.name) || '').trim().slice(0, 60) : '';
    const before = readJSON(CACHE_KEY)[id];
    save(id, status, name, Array.isArray(before) && before[0] === 2 ? before[3] : undefined);
  }

  // ---- PQs without a price, for leads the expert is done with ----
  function countUnpriced(quotes) {
    return Array.isArray(quotes) ? quotes.filter((q) => q && !q._isParent && q.is_collapsed !== true && Number(q.selling_price) === 0).length : null;
  }
  function savePrices(number, quotes) {
    const v = readJSON(CACHE_KEY)[number];
    const unpriced = countUnpriced(quotes);
    if (Array.isArray(v) && v[0] === 2 && unpriced !== null) save(number, 2, v[1], unpriced);
  }
  // The CRM's own way of asking its server, from the script the page has already loaded.
  let crmApi = null;
  async function findApi() {
    if (crmApi) return crmApi;
    for (const script of document.querySelectorAll('script[type="module"][src]')) {
      if (new URL(script.src).origin !== location.origin) continue;
      const parts = Object.values(await import(script.src));
      crmApi = parts.find((part) => typeof part === 'function' && ['get', 'post', 'put', 'setHeader', 'vueInstance'].every((name) => Object.prototype.hasOwnProperty.call(part, name))) || null;
      if (crmApi) return crmApi;
    }
    return null;
  }
  async function askPrices(number, id) {
    let quotes = []; // can't be read: counts as priced, so no mark, asked again in 10 minutes
    try {
      const api = await findApi();
      if (api && id !== undefined && id !== null) {
        tokens -= 1;
        const answer = await api.get(`leads/${encodeURIComponent(id)}/price-quotes`);
        quotes = (answer && answer.data && answer.data.data) || [];
      }
    } catch (error) {
      const status = error && error.response && error.response.status;
      if (status && status !== 403 && status !== 404) throw error; // tick() waits a while
    }
    savePrices(number, Array.isArray(quotes) ? quotes : []);
  }
  // A lead that's open: its page loads and saves PQs by itself, so a new price is noted for free.
  let watchedQuotes = null;
  function watchQuotes(store) {
    if (!store || watchedQuotes === store || typeof store.$onAction !== 'function') return;
    watchedQuotes = store;
    try {
      store.$onAction(({ name, args, after }) => {
        const lead = name === 'getPriceQuotes' || name === 'toggleCollapsed' ? args[0] : name === 'savePriceQuote' ? args[1] : null;
        if (lead === null) return;
        after(() => setTimeout(() => {
          try {
            const number = numberOf.get(lead);
            if (number && location.pathname.replace(/\/$/, '') === `/leads/${number}`) savePrices(number, store.priceQuotes);
          } catch (_error) { /* only a mark */ }
        }, 300));
      }, true);
    } catch (_error) {
      // an older or newer store: the list still asks by itself
    }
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
      if (!table || ![...table.querySelectorAll('thead th')].some((h) => /^\s*reached\s*[↑↓▲▼]?\s*$/i.test(h.textContent || ''))) continue;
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
      if (v[0] === 2 && v[3] === undefined && age > 5000) return number; // done, but its prices aren't known yet
      if ((v[0] === 0 || v[0] === 1 || v[3] > 0) && age > BUSY_AGAIN_MS) busy = busy || number;
      else if (age > REST_AGAIN_MS) rest = rest || number;
    }
    return busy || rest;
  }

  async function tick() {
    const store = leadsStore();
    if (store) {
      watch(store);
      watchQuotes(pinia()._s.get('price_quotes'));
    }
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
    writeJSON(LOCK_KEY, { ...lock, tab: TAB_ID, at: now });

    running = true;
    tokens -= 1;
    try {
      const lead = await store.getLeadByNumber(number);
      if (watched !== store) note(number, lead); // otherwise watch() has just noted it
      const noted = readJSON(CACHE_KEY)[number];
      if (Array.isArray(noted) && noted[0] === 2) await askPrices(number, lead && lead.id);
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

  // ---- The number of each lead this month (leads-list.js draws it left of the ID) ----
  // Counts the leads assigned to you ("Assigned on") in the current month, oldest = 1, whatever tab of the
  // list they're on: asks the CRM for your leads the way the list does (100 at a time, newest first), every
  // 10 minutes while you're on a list, or when a new lead shows up. Kept and shared between tabs.
  const MONTH_KEY = 'flx-month'; // { user, month: '202612', at, day, total, n: { lead number: its number } }
  const MONTH_AGAIN_MS = 10 * 60000;
  const MONTH_SOONEST_MS = 20000;
  const PAGE_SIZE = 100;
  const PAGES_ALWAYS = 5; // read in full; beyond that, only until a page has no lead of this month
  const PAGES_MAX = 20; // once a day all of them, for old leads that were given to you this month
  let counting = false;
  let monthTriedAt = 0;

  // "27-12-2026 12:16" -> "202612271216" (sorts as time); '' when there's none
  function assignedKey(text) {
    const m = /^(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(String(text || '').trim());
    return m ? `${m[3]}${m[2]}${m[1]}${m[4] || '00'}${m[5] || '00'}` : '';
  }
  function thisMonth() {
    const now = new Date();
    return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  function me() {
    try {
      const user = pinia()._s.get('auth').user;
      return user && user.id !== undefined && user.name ? { id: user.id, name: String(user.name).trim() } : null;
    } catch (_error) {
      return null;
    }
  }
  // Leads on screen assigned this month that aren't counted yet.
  function hasNewLead(known, month) {
    for (const table of document.querySelectorAll('table')) {
      if (table.closest('#fle-later-pane')) continue;
      const at = [...table.querySelectorAll('thead th')].findIndex((h) => /^\s*assigned on\s*[↑↓▲▼]?\s*$/i.test(h.textContent || ''));
      if (at < 0) continue;
      for (const row of table.querySelectorAll('tbody tr')) {
        const link = row.querySelector('a[href^="/leads/"]');
        const m = link && /^\/leads\/(\d{4,12})\/?$/.exec(link.getAttribute('href') || '');
        if (m && row.cells[at] && assignedKey(row.cells[at].textContent).slice(0, 6) === month && !known.n[m[1]]) return true;
      }
    }
    return false;
  }
  async function readMonth(user, known, deep) {
    const api = await findApi();
    if (!api) return null;
    const mine = new Map(); // lead number -> [assigned, created]
    let last = 1;
    let own = {};
    let any = false;
    let stopped = false;
    for (let page = 1; page <= last && page <= PAGES_MAX; page += 1) {
      if (page > 1) await new Promise((r) => setTimeout(r, 700));
      let answer = await api.get('leads', { page, per_page: PAGE_SIZE, ...own });
      let list = (answer && answer.data && answer.data.data) || [];
      if (page === 1 && list.some((lead) => String(lead.agent || '').trim() !== user.name)) {
        own = { agent_id: user.id }; // supervisors see everyone's leads: only their own count
        answer = await api.get('leads', { page, per_page: PAGE_SIZE, ...own });
        list = (answer && answer.data && answer.data.data) || [];
      }
      last = Number(answer.data.meta && answer.data.meta.last_page) || 1;
      let fresh = 0;
      for (const lead of list) {
        if (String(lead.agent || '').trim() !== user.name) continue;
        any = true;
        const key = assignedKey(lead.assigned_at);
        if (!key) continue;
        if (key.slice(0, 6) >= thisMonth()) fresh += 1;
        mine.set(String(lead.number), [key, assignedKey(lead.created_at)]);
      }
      if (!deep && page >= PAGES_ALWAYS && !fresh && page < last) {
        stopped = true;
        break;
      }
    }
    // The CRM's clock can be ahead of this computer's: the newest month there counts.
    let month = thisMonth();
    for (const [key] of mine.values()) if (key.slice(0, 6) > month) month = key.slice(0, 6);
    const list = [...mine.entries()].filter(([, v]) => v[0].slice(0, 6) === month);
    if (stopped && known.month === month && known.old) for (const [number, v] of Object.entries(known.old)) if (!mine.has(number)) list.push([number, v]);
    list.sort((a, b) => (a[1][0] === b[1][0] ? (a[1][1] < b[1][1] ? -1 : 1) : a[1][0] < b[1][0] ? -1 : 1));
    const n = {};
    list.forEach(([number], i) => { n[number] = i + 1; });
    // Old leads given to you this month, found by the daily full look: kept for the quick ones.
    const oldest = `${month}010000`;
    const old = last > PAGES_ALWAYS ? Object.fromEntries(list.filter(([, v]) => v[1] < oldest)) : undefined;
    return { user: user.id, month, at: Date.now(), total: any ? list.length : null, n, old };
  }
  async function monthTick() {
    if (counting || document.hidden || Date.now() < pausedUntil || Date.now() - monthTriedAt < 5000) return;
    if (!document.documentElement.hasAttribute(SWITCH_ATTR) || !/^\/leads\/?$/.test(location.pathname)) return;
    const user = me();
    if (!user) return;
    let known = readJSON(MONTH_KEY);
    if (known.user !== user.id || !known.n) known = { n: {}, at: 0 };
    const age = Date.now() - known.at;
    const due = known.month < thisMonth() ? age > MONTH_SOONEST_MS * 3 : age > MONTH_AGAIN_MS || (age > MONTH_SOONEST_MS && hasNewLead(known, known.month));
    if (known.at && !due) return;
    const lock = readJSON(LOCK_KEY);
    if (lock.monthTab && lock.monthTab !== TAB_ID && Date.now() - lock.monthAt < 15000) return; // another tab is counting
    writeJSON(LOCK_KEY, { ...lock, monthTab: TAB_ID, monthAt: Date.now() });
    counting = true;
    monthTriedAt = Date.now();
    try {
      const day = new Date().toDateString();
      const found = await readMonth(user, known, known.day !== day);
      if (found) {
        writeJSON(MONTH_KEY, { ...found, day });
        document.dispatchEvent(new Event(MONTH_KEY));
      } else monthTriedAt = Date.now() + 60000;
    } catch (error) {
      const status = error && error.response && error.response.status;
      monthTriedAt = Date.now() + (status === 429 ? 120000 : 60000);
    } finally {
      counting = false;
      const { monthTab, monthAt, ...rest } = readJSON(LOCK_KEY); // done: another tab may count
      writeJSON(LOCK_KEY, rest);
    }
  }

  setInterval(tick, TICK_MS);
  setInterval(monthTick, 1000);
})();
