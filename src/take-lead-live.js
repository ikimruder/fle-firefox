// Runs inside the CRM page itself (not the extension's sandbox) so it can use the CRM's own data.
// On any CRM page that shows the "Take a Lead" button, it refreshes the count every 5 seconds by calling the
// CRM's own getUnassignedLeads() — the same request the CRM makes by itself every 35 seconds —
// so the badge updates in place, with no page reload.
// Only while: the tab is the one on screen, the page shows a Take a Lead button, and FLE is running
// in the tab (leads-refresh.js marks <html> with data-flx-live-take-lead).
(() => {
  'use strict';
  if (window.__flxTakeLeadLiveV1__) return;
  window.__flxTakeLeadLiveV1__ = true;

  const EVERY_MS = 5000;
  const FRESH_MS = 2500; // another tab (or the CRM itself) fetched it this recently: reuse that
  const SWITCH_ATTR = 'data-flx-live-take-lead';
  // The CRM shares the count between its tabs with this storage key and channel.
  const CACHE_KEY = 'flyluxury-crm-unassigned-leads';
  const CHANNEL = 'flyluxury-crm-leads-sync';
  const LOCK_KEY = 'flx-take-lead-lock';
  const TAB_ID = 'flx-' + Math.random().toString(36).slice(2);

  let channel = null;
  try {
    channel = new BroadcastChannel(CHANNEL);
  } catch (_error) {
    // no BroadcastChannel: other tabs just fetch for themselves
  }
  let running = false;
  let pausedUntil = 0;

  function leadsStore() {
    try {
      const app = document.getElementById('app');
      const pinia = app && app.__vue_app__ && app.__vue_app__.config.globalProperties.$pinia;
      const store = pinia && pinia._s && pinia._s.get('leads');
      return store && typeof store.getUnassignedLeads === 'function' ? store : null;
    } catch (_error) {
      return null;
    }
  }

  function hasTakeLeadButton() {
    for (const button of document.querySelectorAll('button')) {
      if (/take\s+a\s+lead/i.test(button.textContent || '')) return true;
    }
    return false;
  }

  function readJSON(key) {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (_error) {
      return null;
    }
  }

  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_error) {
      // storage full or blocked: fine
    }
  }

  // Same format the CRM uses, so its own 35 s check and its other tabs see the fresh count.
  function share(count) {
    const updatedAt = Date.now();
    writeJSON(CACHE_KEY, { count, updatedAt });
    try {
      if (channel) channel.postMessage({ type: 'unassigned-count', count, updatedAt, sourceTabId: TAB_ID });
    } catch (_error) {
      // channel closed
    }
  }

  function tooManyRequests(error) {
    const response = error && error.response;
    if (response && response.status === 429) return true;
    const data = response && response.data;
    const message = (data && (data.message || data.error)) || (error && error.message) || '';
    return /too many attempts/i.test(String(message));
  }

  async function tick() {
    if (running || Date.now() < pausedUntil) return;
    if (!document.documentElement.hasAttribute(SWITCH_ATTR)) return;
    if (document.hidden) return;
    const store = leadsStore();
    if (!store || !hasTakeLeadButton()) return;

    const cached = readJSON(CACHE_KEY);
    if (cached && typeof cached.count === 'number' && Date.now() - cached.updatedAt < FRESH_MS) {
      if (store.numUnassignedLeads !== cached.count) store.numUnassignedLeads = cached.count;
      return;
    }
    const lock = readJSON(LOCK_KEY);
    if (lock && lock.tab !== TAB_ID && Date.now() - lock.at < 3000) return; // another tab is asking right now
    writeJSON(LOCK_KEY, { tab: TAB_ID, at: Date.now() });

    running = true;
    try {
      const count = await store.getUnassignedLeads();
      if (typeof count === 'number') share(count);
    } catch (error) {
      // the CRM says slow down → wait a minute; anything else → try again in 15 s
      pausedUntil = Date.now() + (tooManyRequests(error) ? 60000 : 15000);
    } finally {
      running = false;
    }
  }

  setInterval(tick, EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) setTimeout(tick, 500);
  });
})();
