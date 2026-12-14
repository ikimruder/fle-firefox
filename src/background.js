'use strict';

// Blast email (blast-background.js) and its shared parts.
// Firefox loads blast-core.js and blast-background.js itself (manifest background.scripts).

// Clicking a lead's email in the CRM (contact-links.js) asks this background
// script to start a Gmail message to that address: it switches to your open
// Gmail tab (or opens one), presses Compose and fills in "To". If Gmail's page
// can't be driven (e.g. not signed in yet), it opens Gmail's own compose page
// with the address filled in instead.

const CRM_PAGE = /^https:\/\/crm\.flyluxury\.com\//;
const CRM_LEAD_URL = /^https:\/\/crm\.flyluxury\.com\/leads\/\d+\/?(?:[?#].*)?$/;
const BASIS_FORM_PAGE = /^https:\/\/docs\.google\.com\/forms\/.*1FAIpQLSfw7ev6vrk7pJDRoDZQwtF1DOWQatDrjcn9IykdOqptqp__JA\//;
const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const GMAIL_TABS = 'https://mail.google.com/mail/*';
const NEW_GMAIL_URL = 'https://mail.google.com/mail/u/0/#inbox';
const LOAD_TIMEOUT_MS = 30000;
// "Report a problem" in the menu: a Gmail draft to this address, with the
// subject "I have a problem with FLE <version>".
const REPORT_TO = 'evan@flyluxury.com';
const reportSubject = () => `I have a problem with FLE ${chrome.runtime.getManifest().version}`;

function accountPath(url) {
  const match = /^https:\/\/mail\.google\.com\/mail\/(u\/\d+\/)?/.exec(url || '');
  return match && match[1] ? match[1] : 'u/0/';
}

// Gmail's full-page compose, with "To" (and Subject, and a plain-text message) filled in: the fallback.
function composeUrl(to, accountUrl, subject, bodyText) {
  const su = subject ? `&su=${encodeURIComponent(subject)}` : '';
  const body = bodyText ? `&body=${encodeURIComponent(String(bodyText).slice(0, 6000))}` : '';
  return `https://mail.google.com/mail/${accountPath(accountUrl)}?view=cm&fs=1&to=${encodeURIComponent(to)}${su}${body}`;
}

function waitForLoad(tabId) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve();
    };
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') finish();
    };
    const timer = setTimeout(finish, LOAD_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab && tab.status === 'complete') finish();
    }, finish);
  });
}

// Runs inside the Gmail tab: press Compose, fill "To" (and Subject, and the message for an
// email template). Must be self-contained.
async function gmailCompose(to, subjectText, bodyHtml) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const text = (element) => String(element.textContent || '').replace(/\s+/g, ' ').trim();

  const findCompose = () =>
    Array.from(document.querySelectorAll('[gh="cm"]')).find(shown) ||
    Array.from(document.querySelectorAll('[role="button"]')).find((b) => /^compose$/i.test(text(b)) && shown(b)) ||
    null;
  const toFields = () =>
    Array.from(
      document.querySelectorAll(
        'input[aria-label="To recipients"], input[aria-label="To"], textarea[name="to"], input[name="to"]:not([type="hidden"]), input[peoplekit-id]',
      ),
    ).filter(shown);

  // Gmail may still be loading (new tab, or a tab that was asleep).
  let compose = null;
  for (const until = Date.now() + 25000; !(compose = findCompose()) && Date.now() < until; ) await sleep(250);
  if (!compose) return { ok: false, reason: 'compose-button-not-found' };

  const before = new Set(toFields());
  // Gmail's buttons respond to the full press, not just "click".
  for (const type of ['mousedown', 'mouseup', 'click']) {
    compose.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
  }

  let field = null;
  for (const until = Date.now() + 8000; Date.now() < until; ) {
    field = toFields().find((candidate) => !before.has(candidate) && !candidate.value);
    if (field) break;
    await sleep(150);
  }
  if (!field) return { ok: false, reason: 'to-field-not-found' };

  field.focus();
  if (to) {
    let typed = false;
    try {
      typed = document.execCommand('insertText', false, to);
    } catch (_error) {
      typed = false;
    }
    if (!typed || !String(field.value).includes(to)) {
      const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, to);
      field.dispatchEvent(new InputEvent('input', { bubbles: true, data: to, inputType: 'insertText' }));
    }
    await sleep(250);
  }

  // Moving on to Subject turns the address into a recipient chip, as when you type it.
  const dialog = field.closest('[role="dialog"]') || field.closest('form') || document;
  const subject = Array.from(dialog.querySelectorAll('input[name="subjectbox"], input[aria-label="Subject"]')).find(shown);
  if (subject && subjectText) {
    subject.focus();
    let put = false;
    try {
      put = document.execCommand('insertText', false, subjectText);
    } catch (_error) {
      put = false;
    }
    if (!put || subject.value !== subjectText) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(subject, subjectText);
      subject.dispatchEvent(new InputEvent('input', { bubbles: true, data: subjectText, inputType: 'insertText' }));
    }
  } else if (subject && !bodyHtml) {
    subject.focus();
    return { ok: true };
  } else if (!subject) {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', keyCode: 9, bubbles: true }));
    field.blur();
    if (!bodyHtml) return { ok: true };
  }

  // Leave the cursor in the message body (ready to describe the problem), or put the
  // template's message there, above your signature.
  const findBody = () =>
    Array.from(dialog.querySelectorAll('[aria-label="Message Body"], div[role="textbox"][contenteditable="true"], div[g_editable="true"]')).find(shown);
  let body = findBody();
  for (const until = Date.now() + 3000; bodyHtml && !body && Date.now() < until; ) {
    await sleep(150);
    body = findBody();
  }
  if (!body) return { ok: !bodyHtml, reason: 'message-box-not-found' };
  body.focus();
  if (bodyHtml) {
    const selection = window.getSelection();
    const start = document.createRange();
    start.setStart(body, 0);
    start.collapse(true);
    selection.removeAllRanges();
    selection.addRange(start);
    let inserted = false;
    try {
      inserted = document.execCommand('insertHTML', false, bodyHtml);
    } catch (_error) {
      inserted = false;
    }
    if (!inserted) {
      start.insertNode(start.createContextualFragment(bodyHtml));
      body.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    }
    body.scrollTop = 0;
  }
  return { ok: true };
}

// A lead opened from the list goes in the background, after the list tab and after any leads
// already opened from it (in the order you opened them), like Ctrl/Cmd+click.
async function openLeadInBackground(url, listTab) {
  const tabs = await chrome.tabs.query({ windowId: listTab.windowId });
  let index = listTab.index + 1;
  while (tabs.some((tab) => tab.index === index && tab.openerTabId === listTab.id)) index += 1;
  return chrome.tabs.create({ url, active: false, index, windowId: listTab.windowId, openerTabId: listTab.id });
}

// The lead the Text templates page was opened from, so its previews use that lead's details
// (text-templates.js → here or the menu → templates.js). Only plain short text is kept.
const TEMPLATES_LEAD_KEY = 'flxTemplatesLead';
function cleanLeadPreview(lead) {
  if (!lead || typeof lead !== 'object' || !lead.values || typeof lead.values !== 'object') return null;
  const values = {};
  for (const [key, value] of Object.entries(lead.values)) {
    if (/^[a-z ]{2,20}$/.test(key) && typeof value === 'string') values[key] = value.slice(0, 200);
  }
  return { values, label: String(lead.label || '').slice(0, 80), leadId: String(lead.leadId || '').slice(0, 20), at: Date.now() };
}

// Switch to your open Gmail tab (one in nearTab's window first, then the most recently
// used), or open Gmail next to nearTab if none is open.
async function showGmailTab(nearTab) {
  const tabs = await chrome.tabs.query({ url: GMAIL_TABS });
  tabs.sort(
    (a, b) =>
      Number(b.windowId === (nearTab && nearTab.windowId)) - Number(a.windowId === (nearTab && nearTab.windowId)) ||
      (b.lastAccessed || 0) - (a.lastAccessed || 0),
  );
  let tab = tabs[0];
  if (tab) {
    tab = await chrome.tabs.update(tab.id, { active: true }); // also wakes a sleeping tab
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    const options = { url: NEW_GMAIL_URL, active: true };
    if (nearTab) {
      options.windowId = nearTab.windowId;
      options.index = nearTab.index + 1;
    }
    tab = await chrome.tabs.create(options);
  }
  return tab;
}

async function startGmailMessage(to, crmTab, subject, message) {
  const tab = await showGmailTab(crmTab);
  await waitForLoad(tab.id);

  let result = null;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: gmailCompose,
      args: [to, subject || '', (message && message.html) || ''],
    });
    result = injection && injection.result;
  } catch (error) {
    result = { ok: false, reason: String(error && error.message || error) };
  }

  if (!result || !result.ok) {
    const fresh = await chrome.tabs.get(tab.id).catch(() => tab);
    await chrome.tabs.create({
      url: composeUrl(to, fresh.url || tab.url, subject, message && message.text),
      windowId: tab.windowId,
      index: (fresh.index != null ? fresh.index : tab.index) + 1,
      active: true,
    });
    return { ok: true, fallback: true, reason: result && result.reason };
  }
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // "Report a problem" from the extension's own menu.
  if (message && message.type === 'flx-report-problem') {
    const fromMenu = sender && sender.id === chrome.runtime.id && /\/popup\.html/.test(sender.url || '');
    if (!fromMenu) {
      sendResponse({ ok: false, reason: 'refused' });
      return false;
    }
    sendResponse({ ok: true });
    const subject = reportSubject();
    chrome.tabs
      .query({ active: true, lastFocusedWindow: true })
      .then(([current]) => startGmailMessage(REPORT_TO, current, subject))
      .catch(() => chrome.tabs.create({ url: composeUrl(REPORT_TO, '', subject), active: true }));
    return false;
  }
  // Lead page: "Edit" / "Create a template" in the text templates list, or "Manage templates…"
  // in the Preview Email window (opens the Emails tab).
  if (message && message.type === 'flx-open-templates') {
    const fromCrm = sender && sender.tab && CRM_PAGE.test(sender.url || sender.tab.url || '');
    if (fromCrm) {
      const tab = message.tab === 'emails' ? 'emails' : 'texts';
      chrome.storage.session
        .set({ [TEMPLATES_LEAD_KEY]: cleanLeadPreview(message.lead), flxTemplatesTab: { tab, at: Date.now() } })
        .catch(() => null)
        .then(() => chrome.runtime.openOptionsPage());
    }
    sendResponse({ ok: Boolean(fromCrm) });
    return false;
  }
  // Leads list: open a lead in a new tab without switching to it (crm-extras.js).
  if (message && message.type === 'flx-open-lead') {
    const fromCrm = sender && sender.tab && CRM_PAGE.test(sender.url || sender.tab.url || '');
    const ok = fromCrm && typeof message.url === 'string' && CRM_LEAD_URL.test(message.url);
    if (!ok) {
      sendResponse({ ok: false });
      return false;
    }
    openLeadInBackground(message.url, sender.tab)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  // "Move to Gmail" on the Basis access request's "response recorded" page.
  if (message && message.type === 'flx-open-gmail') {
    const fromForm = sender && sender.tab && BASIS_FORM_PAGE.test(sender.url || sender.tab.url || '');
    sendResponse({ ok: fromForm });
    if (fromForm) showGmailTab(sender.tab).catch(() => chrome.tabs.create({ url: NEW_GMAIL_URL, active: true }));
    return false;
  }
  // Preview Email window: "Open in Gmail" for one of your email templates (email-templates.js).
  if (message && message.type === 'flx-email-gmail') {
    const fromCrm = sender && sender.tab && CRM_LEAD_URL.test(sender.url || sender.tab.url || '');
    const to = Array.isArray(message.to) ? message.to.filter((address) => typeof address === 'string' && EMAIL.test(address)).slice(0, 20) : [];
    const ok =
      fromCrm &&
      typeof message.subject === 'string' && message.subject.length <= 1000 &&
      typeof message.html === 'string' && message.html.length <= 200000 &&
      typeof message.text === 'string' && message.text.length <= 100000;
    sendResponse({ ok: Boolean(ok) });
    if (!ok) return false;
    const message2 = { html: message.html, text: message.text };
    startGmailMessage(to.join(', '), sender.tab, message.subject, message2).catch(() =>
      chrome.tabs.create({ url: composeUrl(to.join(', '), '', message.subject, message.text), active: true }),
    );
    return false;
  }
  if (!message || message.type !== 'flx-gmail-compose') return false;
  const fromCrm = sender && sender.tab && CRM_PAGE.test(sender.url || sender.tab.url || '');
  if (!fromCrm || typeof message.to !== 'string' || !EMAIL.test(message.to)) {
    sendResponse({ ok: false, reason: 'refused' });
    return false;
  }
  // Confirm at once; the Gmail work (which can take a few seconds while Gmail
  // loads) carries on here, with its own fallback.
  sendResponse({ ok: true });
  startGmailMessage(message.to, sender.tab).catch(() =>
    chrome.tabs.create({ url: composeUrl(message.to, ''), active: true }),
  );
  return false;
});

// ---------- after an install or update ----------
// Tabs that were already open still run the old copy of FLE, which
// can't talk to the new one (buttons stop working until you refresh). Each such
// tab refreshes itself the next time you switch to it, unless you've typed
// something there; a tab you're looking at right now shows a small Refresh bar.

const REFRESH_TABS = [
  'https://crm.flyluxury.com/*',
  'https://agentsearch.vercel.app/*',
  'https://matrix.itasoftware.com/*',
  'https://www.kayak.com/*',
  'https://kayak.com/*',
  'https://www.google.com/travel/flights*',
];

// When this copy of FLE started (right at the install or update): tabs that loaded after
// this already run the new copy and don't need refreshing.
const WORKER_STARTED_AT = Date.now();

// Runs inside each open tab. Must be self-contained.
function armRefreshAfterUpdate(installedAt) {
  if (installedAt && performance.timeOrigin >= installedAt) return; // loaded after the update: already fresh
  if (window.__flxRefreshArmed) return;
  window.__flxRefreshArmed = true;
  const typing = () =>
    Array.from(document.querySelectorAll('textarea, input[type="text"], input:not([type]), [contenteditable="true"], [contenteditable=""]')).some(
      (el) => el.getClientRects().length && String(el.value != null ? el.value : el.textContent || '').trim(),
    );
  const bar = () => {
    if (document.getElementById('flx-refresh-bar')) return;
    const box = document.createElement('div');
    box.id = 'flx-refresh-bar';
    box.style.cssText =
      'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;' +
      'padding:9px 10px 9px 16px;border-radius:999px;background:#1f2329;color:#fff;font:500 13px/1.2 Arial,Helvetica,sans-serif;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.28)';
    box.textContent = 'FLE was updated. Refresh this page to turn it back on.';
    const button = document.createElement('button');
    button.textContent = 'Refresh';
    button.style.cssText = 'all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;background:#2e6b55;color:#fff;font-weight:700';
    button.onclick = () => location.reload();
    const close = document.createElement('button');
    close.textContent = '✕';
    close.title = 'Dismiss';
    close.style.cssText = 'all:unset;cursor:pointer;padding:0 6px;opacity:.7';
    close.onclick = () => box.remove();
    box.append(button, close);
    (document.body || document.documentElement).appendChild(box);
  };
  if (document.visibilityState === 'visible') {
    bar();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (typing()) bar();
    else location.reload();
  });
}

async function armOpenTabs(installedAt = WORKER_STARTED_AT) {
  const tabs = await chrome.tabs.query({ url: REFRESH_TABS }).catch(() => []);
  await Promise.all(
    tabs
      .filter((tab) => !tab.discarded) // a sleeping tab reloads by itself when you open it
      .map((tab) =>
        chrome.scripting
          .executeScript({ target: { tabId: tab.id }, func: armRefreshAfterUpdate, args: [installedAt] })
          .catch(() => null),
      ),
  );
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details && (details.reason === 'update' || details.reason === 'install')) armOpenTabs();
  // Auto-refresh and Red passengers aren't switches any more (always on): forget them, in case someone had one off.
  chrome.storage.sync.remove(['featAutoRefresh', 'featRedPassengers']).catch(() => null);
});

// ---------- Sleep tabs ----------
// FLE's work tabs (CRM, Matrix, Kayak, Google Flights) that you haven't looked at for about
// a minute go to sleep (Chrome "discards" them) to free memory. A sleeping tab stays in the tab
// strip and reloads when you click it. Never put to sleep: the tab showing in any window (both
// halves of a split view), a tab
// playing sound, a CRM tab with unsaved typing, or the main leads list (/leads), which is left to
// Chrome's own memory saving. Built in (no switch in the menu).
// Gmail and Basis are left out on purpose: they stay awake (Gmail keeps its notifications).

const SLEEP_TABS = REFRESH_TABS.filter((pattern) => !pattern.includes('agentsearch.vercel.app'));
const SLEEP_AFTER_MS = 60 * 1000;
const LEADS_LIST_PAGE = /^https:\/\/crm\.flyluxury\.com\/leads\/?(?:[?#].*)?$/;
const SLEEP_ALARM = 'flx-sleep-tabs';
const SLEEP_STATE = 'flxSleepState'; // { away: { tabId: when you left it }, shown: { windowId: tabId } }

// Runs inside a CRM tab. Must be self-contained.
function unsavedTyping() {
  const fields = document.querySelectorAll('[data-flx-typed], textarea, [contenteditable="true"], [contenteditable=""]');
  for (const field of fields) {
    if (!field.getClientRects().length) continue;
    const value = field.value != null ? field.value : field.textContent;
    if (String(value || '').trim()) return true;
  }
  return false;
}

let sleepQueue = Promise.resolve();
function updateSleepState(change) {
  sleepQueue = sleepQueue
    .then(async () => {
      const stored = await chrome.storage.session.get(SLEEP_STATE).catch(() => ({}));
      const state = (stored && stored[SLEEP_STATE]) || { away: {}, shown: {} };
      await change(state);
      await chrome.storage.session.set({ [SLEEP_STATE]: state }).catch(() => null);
    })
    .catch(() => null);
  return sleepQueue;
}

async function sleepIdleTabs() {
  const tabs = (await chrome.tabs.query({ url: SLEEP_TABS }).catch(() => [])).filter(
    (tab) => !LEADS_LIST_PAGE.test(tab.url || ''),
  );
  // Split view (Chrome 155+): both halves are on screen, but only one is the "active" tab.
  const shownSplits = new Set(
    (await chrome.tabs.query({ active: true }).catch(() => []))
      .map((tab) => tab.splitViewId)
      .filter((id) => typeof id === 'number' && id !== -1),
  );
  const onScreen = (tab) => typeof tab.splitViewId === 'number' && tab.splitViewId !== -1 && shownSplits.has(tab.splitViewId);
  return updateSleepState(async (state) => {
    const now = Date.now();
    const away = {};
    for (const tab of tabs) {
      if (tab.active) {
        state.shown[tab.windowId] = tab.id;
        continue;
      }
      if (onScreen(tab)) continue; // the other half of the split you're looking at
      if (tab.discarded) continue;
      const since = state.away[tab.id] || now; // first time seen in the background: count from now
      away[tab.id] = since;
      if (now - since < SLEEP_AFTER_MS) continue;
      if (tab.audible || tab.status !== 'complete' || tab.autoDiscardable === false) continue;
      if (CRM_PAGE.test(tab.url || '')) {
        const results = await chrome.scripting
          .executeScript({ target: { tabId: tab.id }, func: unsavedTyping })
          .catch(() => null);
        if (!results || !results[0] || results[0].result !== false) continue; // typed text, or can't tell: leave it
      }
      const slept = await chrome.tabs.discard(tab.id).catch(() => null);
      if (slept) delete away[tab.id];
    }
    state.away = away;
  });
}

if (typeof chrome === 'object' && chrome.alarms && chrome.tabs && chrome.tabs.onActivated) {
  // The tab you just left starts its minute now; the one you opened is awake.
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    updateSleepState((state) => {
      const before = state.shown[windowId];
      if (before != null && before !== tabId) state.away[before] = Date.now();
      delete state.away[tabId];
      state.shown[windowId] = tabId;
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    updateSleepState((state) => {
      delete state.away[tabId];
    });
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === SLEEP_ALARM) sleepIdleTabs();
  });
  chrome.alarms.get(SLEEP_ALARM, (alarm) => {
    if (!alarm) chrome.alarms.create(SLEEP_ALARM, { periodInMinutes: 0.5 });
  });
}

if (typeof module === 'object' && module.exports) {
  module.exports = { composeUrl, accountPath, gmailCompose, startGmailMessage, REPORT_TO };
}
