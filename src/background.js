'use strict';

// Blast email (blast-background.js) and its shared parts.
// Firefox loads fle-guard.js, template-sync.js, blast-core.js and blast-background.js itself (manifest background.scripts).

// Clicking a lead's email in the CRM (contact-links.js) asks this background
// script to start a Gmail message to that address: it switches to your open
// Gmail tab (or opens one), searches Gmail for the address (your conversations
// with the client), then presses Compose on top and fills in "To". If Gmail's page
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

// Runs inside the Gmail tab: search Gmail for the client's address, so your conversations with
// them show behind the new message. Must be self-contained.
async function gmailSearch(address) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const target = `#search/${encodeURIComponent(address)}`;
  if (location.hash !== target) location.hash = target;
  // Give Gmail a moment to show the results before Compose opens on top.
  for (const until = Date.now() + 4000; Date.now() < until; ) {
    await sleep(200);
    if (location.hash === target && /search/i.test(document.title)) break;
  }
  await sleep(400);
  return { ok: location.hash === target };
}

async function startGmailMessage(to, crmTab, subject, message, options) {
  const tab = await showGmailTab(crmTab);
  await waitForLoad(tab.id);

  // Lead email click: search the client's address first (failsafe: Compose still opens if it can't).
  if (options && options.search) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: gmailSearch, args: [to] });
    } catch (_error) {
      // not signed in / Gmail not ready: go straight on to Compose
    }
  }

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

// "FLE couldn't read this page – Report" (fle-alarm.js): a Gmail draft to Evan with what failed.
const ALARM_SITES = /^https:\/\/(?:crm\.flyluxury\.com|matrix\.itasoftware\.com|(?:www\.)?kayak\.com|www\.google\.com|agentsearch\.vercel\.app|(?:www\.)?flightconnections\.com|booking\.flyluxury\.com)\//;
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'flx-report-page') return false;
  const from = sender && sender.tab && (sender.url || sender.tab.url || '');
  if (!from || !ALARM_SITES.test(from)) {
    sendResponse({ ok: false });
    return false;
  }
  sendResponse({ ok: true });
  const version = chrome.runtime.getManifest().version;
  const subject = `FLE couldn’t read a page (FLE ${version})`;
  const clean = (value, max) => String(value || '').replace(/[<>]/g, '').slice(0, max);
  const lines = [
    'FLE showed "FLE couldn’t read this page" here:',
    '',
    `Page: ${clean(message.page, 300)}`,
    `Part: ${clean(message.where, 80)}`,
    `Problem: ${clean(message.detail, 400)}`,
    `FLE: ${version} · ${clean(navigator.userAgent, 200)}`,
    '',
    'Anything else you noticed:',
  ];
  const text = lines.join('\n');
  const html = lines.map((line) => (line ? line.replace(/&/g, '&amp;') : '<br>')).map((line) => `<div>${line}</div>`).join('');
  startGmailMessage(REPORT_TO, sender.tab, subject, { html, text }).catch(() =>
    chrome.tabs.create({ url: composeUrl(REPORT_TO, '', subject, text), active: true }),
  );
  return false;
});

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
  // Sabre Red Web's "Send to…" (sabre-send.js): the *IA / VI* (and WPNC Pub Price) go to that lead's
  // Add PQ (pq-send.js). The lead's tab comes to the front, or opens next to Sabre.
  if (message && message.type === 'flx-send-pq') {
    const fromSabre = sender && sender.tab && /^https:\/\/srw\.sabre\.com\//.test(sender.url || sender.tab.url || '');
    const leadId = String(message.leadId || '');
    const pub = message.pub === null || message.pub === undefined ? null : Number(message.pub);
    const ok =
      fromSabre && /^\d{4,12}$/.test(leadId) &&
      typeof message.ia === 'string' && message.ia.trim() && message.ia.length <= 8000 &&
      typeof message.vi === 'string' && message.vi.trim() && message.vi.length <= 20000 &&
      (pub === null || (Number.isFinite(pub) && pub > 1 && pub < 10000000));
    sendResponse({ ok: Boolean(ok) });
    if (ok) sendPqToLead(sender.tab, { leadId, ia: message.ia, vi: message.vi, pub }).catch(() => null);
    return false;
  }
  // The small X on the same page: closes that tab.
  if (message && message.type === 'flx-close-form-tab') {
    const fromForm = sender && sender.tab && sender.tab.id != null && BASIS_FORM_PAGE.test(sender.url || sender.tab.url || '');
    sendResponse({ ok: fromForm });
    if (fromForm) chrome.tabs.remove(sender.tab.id).catch(() => null);
    return false;
  }
  // Preview Email window: "Open in Gmail" for one of your email templates (email-templates.js).
  if (message && message.type === 'flx-email-gmail') {
    // Any CRM page: sender.url is the address the tab first loaded, so a lead opened from the list (without
    // a full page load) still says /leads there, and "Open in Gmail" only worked after a refresh (1.5.2).
    const fromCrm = sender && sender.tab && CRM_PAGE.test(sender.url || sender.tab.url || '');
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
  startGmailMessage(message.to, sender.tab, '', null, { search: true }).catch(() =>
    chrome.tabs.create({ url: composeUrl(message.to, ''), active: true }),
  );
  return false;
});

// ---------- the lead's passenger count for searches opened from it ----------
// A tab opened from a lead page (Kayak, Matrix, Google, Basis…) is remembered with that lead's
// passenger count (asked from the lead page, content.js), and so are tabs that tab opens itself
// (Kayak's or Google's booking page). gds-ui.js asks for it to warn about a different count.
const PAX_KEY = 'flxSearchPax';
const SEARCH_SITE = /^https:\/\/(?:matrix\.itasoftware\.com|(?:www\.)?kayak\.com|www\.google\.com\/travel\/flights|agentsearch\.vercel\.app)\//;

async function paxMap() {
  try {
    const stored = await chrome.storage.session.get(PAX_KEY);
    return (stored && stored[PAX_KEY]) || {};
  } catch (_error) {
    return {};
  }
}
async function rememberPax(tabId, pax) {
  const map = await paxMap();
  map[tabId] = pax;
  const ids = Object.keys(map);
  if (ids.length > 200) delete map[ids[0]];
  try {
    await chrome.storage.session.set({ [PAX_KEY]: map });
  } catch (_error) {
    // session storage unavailable: no warning, nothing breaks
  }
}

const paxChecked = new Set(); // tab ids already looked at
async function adoptLeadPax(tab) {
  // Only the first page a tab opens, and only a search site: a blank new tab you then type an
  // address into, or another site, never inherits a count.
  const url = (tab && (tab.pendingUrl || tab.url)) || '';
  if (!tab || tab.openerTabId == null || paxChecked.has(tab.id) || !url || url === 'about:blank') return;
  paxChecked.add(tab.id);
  if (!SEARCH_SITE.test(url)) return;
  if (paxChecked.size > 500) paxChecked.delete(paxChecked.values().next().value);
  try {
    const opener = await chrome.tabs.get(tab.openerTabId);
    if (CRM_LEAD_URL.test(opener.url || '')) {
      const reply = await chrome.tabs.sendMessage(opener.id, { type: 'flx-current-lead-pax' });
      const pax = reply && Number(reply.pax);
      if (Number.isInteger(pax) && pax >= 1 && pax <= 9) await rememberPax(tab.id, pax);
      return;
    }
    const map = await paxMap();
    if (map[tab.openerTabId]) await rememberPax(tab.id, map[tab.openerTabId]);
  } catch (_error) {
    // opener gone / no FLE on it: no warning
  }
}
chrome.tabs.onCreated.addListener((tab) => adoptLeadPax(tab));
chrome.tabs.onUpdated.addListener((_tabId, info, tab) => {
  if (info.url) adoptLeadPax(tab);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'flx-search-lead-pax' || !sender || !sender.tab) return false;
  paxMap().then((map) => sendResponse({ pax: map[sender.tab.id] || null }));
  return true;
});

// ---------- "Prices in $" (fle-usd.js): the day's rates, one list for everything ----------
// From Exchange Rate API's open list (new once a day), kept here and asked for again when a new one is due.
const USD_KEY = 'flxUsdRates'; // { rates: { THB: 33.9, … }, at, next, day }
let usdAsking = null;
async function usdRates() {
  const { [USD_KEY]: kept } = await chrome.storage.local.get(USD_KEY);
  const now = Date.now();
  if (kept && now < kept.next) return kept;
  usdAsking = usdAsking || (async () => {
    const response = await fetch('https://open.er-api.com/v6/latest/USD', { credentials: 'omit' });
    const data = await response.json();
    if (data.result !== 'success' || !data.rates || !(data.rates.EUR > 0)) throw new Error('rates');
    const at = Number(data.time_last_update_unix) * 1000 || now;
    const fresh = {
      rates: data.rates,
      at,
      next: Math.max(now + 3600000, Math.min(now + 24 * 3600000, (Number(data.time_next_update_unix) * 1000 || 0) + 10 * 60000)),
      day: new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
    };
    await chrome.storage.local.set({ [USD_KEY]: fresh });
    return fresh;
  })().finally(() => { usdAsking = null; });
  try {
    return await usdAsking;
  } catch (_error) {
    return kept && now - kept.at < 7 * 86400000 ? kept : null; // up to a week old is still "around"
  }
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'flx-usd-rates' || !sender || sender.id !== chrome.runtime.id) return false;
  usdRates().then((r) => sendResponse(r ? { rates: r.rates, day: r.day } : null), () => sendResponse(null));
  return true;
});

// ---------- the update page (fle-update-page.js) ----------
// It has put new files in FLE's folder: if the version there is another one than the one running, start it.
const UPDATE_PAGE = 'https://ikimruder.github.io/fle-firefox/chrome/';
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'flx-apply-update') return false;
  if (!sender || sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(UPDATE_PAGE)) {
    sendResponse({ ok: false });
    return false;
  }
  fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })
    .then((response) => response.json())
    .then((onDisk) => {
      if (!onDisk || !onDisk.version || onDisk.version === chrome.runtime.getManifest().version) {
        sendResponse({ ok: false, same: true });
        return;
      }
      sendResponse({ ok: true, version: onDisk.version });
      setTimeout(() => chrome.runtime.reload(), 400);
    })
    .catch(() => sendResponse({ ok: false }));
  return true;
});

// ---------- one press on "Update now" (Chrome) ----------
// The CRM's bar or the FLE menu asks for it. The update page opens in a tab behind the others, puts the new
// files in FLE's folder by itself (it may, once the person chose "Allow on every visit" there) and asks for the
// restart above. The new FLE then closes that tab and refreshes the CRM tab the press came from. When the
// page does need a press, or something goes wrong, its tab comes to the front instead.
const UPDATE_RUN = 'flxUpdateRun'; // { tab, from, at, was }
const showUpdateTab = async (id) => {
  const tab = await chrome.tabs.update(id, { active: true }).catch(() => null);
  if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => null);
};
async function updateNow(fromTab) {
  const run = (await chrome.storage.local.get(UPDATE_RUN))[UPDATE_RUN];
  if (run && Date.now() - run.at < 60000 && (await chrome.tabs.get(run.tab).catch(() => null))) return; // already on it
  const options = { url: `${UPDATE_PAGE}#now`, active: false };
  if (fromTab && fromTab.id != null) Object.assign(options, { windowId: fromTab.windowId, index: fromTab.index + 1, openerTabId: fromTab.id });
  const tab = await chrome.tabs.create(options);
  await chrome.storage.local.set({ [UPDATE_RUN]: { tab: tab.id, from: fromTab && fromTab.id != null ? fromTab.id : null, at: Date.now(), was: chrome.runtime.getManifest().version } });
  setTimeout(() => showUpdateTab(tab.id), 25000); // still there: let the person see it
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !sender || sender.id !== chrome.runtime.id) return false;
  const from = String(sender.url || (sender.tab && sender.tab.url) || '');
  if (message.type === 'flx-update-now') {
    const fromMenu = from.startsWith(chrome.runtime.getURL('popup.html'));
    if (!fromMenu && !(sender.tab && CRM_PAGE.test(from))) return false;
    (async () => {
      const tab = fromMenu ? (await chrome.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []))[0] : sender.tab;
      await updateNow(tab);
      return { ok: true };
    })().then(sendResponse, () => sendResponse({ ok: false }));
    return true;
  }
  if (!from.startsWith(UPDATE_PAGE) || !sender.tab) return false;
  if (message.type === 'flx-update-press') showUpdateTab(sender.tab.id);
  // Up to date (also when 1.6.1's "Get it" opened the page): a moment to read it, then back to the CRM.
  if (message.type === 'flx-update-done') setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => null), 1600);
  return false;
});

// Runs in the CRM tab the press came from: the new FLE starts there at once. Not while something is being
// written or a window is open: then the Refresh bar below is there instead. Must be self-contained.
function refreshIfIdle() {
  const typing = [...document.querySelectorAll('textarea, [contenteditable="true"]')].some((el) => el.getClientRects().length && String(el.value === undefined ? el.textContent : el.value).trim());
  const field = document.activeElement && document.activeElement.matches && document.activeElement.matches('input') && document.activeElement.value;
  if (!typing && !field && !document.querySelector('.modal.show, dialog[open]')) location.reload();
}
(async () => {
  const run = (await chrome.storage.local.get(UPDATE_RUN).catch(() => ({})))[UPDATE_RUN];
  if (!run || run.was === chrome.runtime.getManifest().version) return;
  await chrome.storage.local.remove(UPDATE_RUN);
  if (Date.now() - run.at > 300000) return;
  await chrome.tabs.remove(run.tab).catch(() => null);
  if (run.from === null) return;
  if (self.FlyGuard) await self.FlyGuard.apply().catch(() => null); // its page scripts are ready first
  const tab = await chrome.tabs.get(run.from).catch(() => null);
  if (tab && CRM_PAGE.test(tab.url || '')) await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: refreshIfIdle }).catch(() => null);
})();

// ---------- after an install or update ----------
// Tabs that were already open still run the old copy of FLE, which
// can't talk to the new one (buttons stop working until you refresh). Each such
// tab shows a small Refresh bar when you look at it. It never reloads by itself.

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
  const bar = () => {
    if (document.getElementById('flx-refresh-bar')) return;
    const style = document.createElement('style'); // the old copy's "FLE … is out" goes, for good
    style.textContent = '#flx-gate { display: none !important; }';
    document.documentElement.append(style);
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
  if (document.visibilityState === 'visible') bar();
  else document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') bar(); });
}

async function armOpenTabs(installedAt = WORKER_STARTED_AT) {
  const tabs = await chrome.tabs.query({ url: REFRESH_TABS }).catch(() => []);
  await Promise.all(
    tabs
      .filter((tab) => !tab.discarded) // a tab Chrome put to sleep reloads with the new copy anyway
      .map((tab) =>
        chrome.scripting
          .executeScript({ target: { tabId: tab.id }, func: armRefreshAfterUpdate, args: [installedAt] })
          .catch(() => null),
      ),
  );
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details && (details.reason === 'update' || details.reason === 'install')) armOpenTabs();
  // Auto-refresh, Red passengers and Basis Req aren't switches any more (always on): forget them, in case someone had one off.
  chrome.storage.sync.remove(['featAutoRefresh', 'featRedPassengers', 'featBasisReq']).catch(() => null);
  // Tab sleeping was removed: stop the old alarm and forget its state.
  if (chrome.alarms) chrome.alarms.clear(OLD_SLEEP_ALARM).catch(() => null);
  chrome.storage.session.remove('flxSleepState').catch(() => null);
});

// FLE doesn't put tabs to sleep or reload them: Chrome's own memory saver handles idle tabs.
// Older versions put work tabs to sleep with an alarm; stop it on install or update.
const OLD_SLEEP_ALARM = 'flx-sleep-tabs';

// Sabre → the lead's Add PQ: its tab comes to the front (or opens), then pq-send.js fills Add PQ.
async function sendPqToLead(fromTab, pq) {
  const url = `https://crm.flyluxury.com/leads/${pq.leadId}`;
  const [tab] = await chrome.tabs.query({ url: [url, `${url}?*`, `${url}#*`, `${url}/`] }).catch(() => []);
  if (tab) {
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => null);
    await chrome.storage.local.set({ flxSendPq: Object.assign({ at: Date.now() }, pq) });
    return;
  }
  await chrome.storage.local.set({ flxSendPq: Object.assign({ at: Date.now() }, pq) });
  await chrome.tabs.create({ url, active: true, windowId: fromTab.windowId, index: fromTab.index + 1, openerTabId: fromTab.id });
}

// Reminders with times (1.5.1+). A Later On reminder with a time (Cairo clock) pops up a notification
// 10 minutes before (1.7) and when it's due: click it to open the lead; Snooze 15 min or Done (clears the
// reminder; the lead stays on Later On). Missed while Chrome was closed → shown when it opens (up to a day late). The FLE icon
// shows how many follow-ups are due now (overdue, due today without a time, or today's time reached);
// a locked FLE shows its "!" instead and sends no notifications. Reminders stay in this Chrome profile.
const FlyReminders = (() => {
  if (typeof chrome === 'undefined' || !chrome.storage || !self.FlyRemindTime) return null;
  const T = self.FlyRemindTime;
  const LATER = 'fleLaterOnV1';
  const SHOWN = 'flxReminderShown'; // { leadId: "date time" already shown }
  const SOON = 'flxReminderSoon'; // the same, for the one 10 minutes before
  const LOCK = 'flxLock';
  const ALARM = 'flx-reminders';
  const PREFIX = 'flx-rem:';
  const LATE_LIMIT_MS = 24 * 60 * 60 * 1000;
  const SNOOZE_MIN = 15;
  const HEADS_UP_MS = 10 * 60 * 1000;
  const SET_AHEAD_MS = 30 * 60 * 1000; // set (or snoozed) for less than half an hour from now: no "in 10 min"
  const BUTTONS = !/firefox/i.test(self.navigator ? self.navigator.userAgent : '');
  const SAFE = /^\d{4,12}$/;
  const stamp = (item) => `${item.reminderDate} ${item.reminderTime}${item.reminderIn === 'client' ? ` ${item.clientZone}` : ''}`;
  const nameOf = (id, item) => String((item.fields && item.fields.client) || item.name || `Lead ${id}`).slice(0, 80);

  async function badge(lock, count) {
    if (!chrome.action || lock) return; // locked: the guard shows "!"
    if (count === undefined) {
      const stored = await chrome.storage.local.get([LATER, LOCK]).catch(() => ({}));
      if (stored[LOCK]) return;
      count = Object.entries(stored[LATER] || {}).filter(([id, item]) => SAFE.test(id) && item && T.isDueNow(item)).length;
    }
    await chrome.action.setBadgeText({ text: count ? String(Math.min(count, 99)) : '' }).catch(() => null);
    if (count) {
      await chrome.action.setBadgeBackgroundColor({ color: '#335b4e' }).catch(() => null);
      if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: '#ffffff' }).catch(() => null);
    }
  }

  // early: the one 10 minutes before (no Snooze there: that would move the call itself)
  async function notify(id, item, early) {
    // Your time, and theirs when their time zone is known: "Lead 123 · 1:00 AM (3:00 PM PST for the client)"
    const at = T.dueAt(item);
    const their = T.validZone(item.clientZone) ? T.wall(at, item.clientZone) : null;
    const client = their ? `${T.label(their.time)} ${T.zoneAbbr(item.clientZone, at)}` : '';
    const options = {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: early ? `In ${Math.max(1, Math.ceil((at - Date.now()) / 60000))} min: ${nameOf(id, item)}` : `Follow up: ${nameOf(id, item)}`,
      message: `Lead ${id} · ${T.label(T.wall(at).time)}${client ? ` (${client} for the client)` : ''}`,
      contextMessage: 'FLE reminder · click to open the lead',
      priority: 2,
      requireInteraction: true,
    };
    const about = T.noteOf(item);
    if (about) options.message += `\n${about}`;
    if (BUTTONS && !early) options.buttons = [{ title: `Snooze ${SNOOZE_MIN} min` }, { title: 'Done (clear reminder)' }];
    try {
      await chrome.notifications.clear(PREFIX + id).catch(() => null); // the earlier one makes room, so this one pops up again
      await chrome.notifications.create(PREFIX + id, options);
    } catch (_error) {
      delete options.buttons;
      delete options.requireInteraction;
      await chrome.notifications.create(PREFIX + id, options).catch(() => null);
    }
  }

  let running = null;
  let again = false;
  async function checkOnce() {
    const stored = await chrome.storage.local.get([LATER, SHOWN, SOON, LOCK]);
    const items = stored[LATER] || {};
    const shown = { ...(stored[SHOWN] || {}) };
    const early = { ...(stored[SOON] || {}) };
    const lock = stored[LOCK] || null;
    const now = Date.now();
    let changed = false;
    // A reminder that was moved, cleared or removed takes its notification with it.
    for (const id of Object.keys(shown)) {
      const item = items[id];
      if (item && T.dueAt(item) !== null && stamp(item) === shown[id]) continue;
      if (chrome.notifications) chrome.notifications.clear(PREFIX + id).catch(() => null);
      delete shown[id];
      changed = true;
    }
    for (const id of Object.keys(early)) {
      const item = items[id];
      if (item && T.dueAt(item) !== null && stamp(item) === early[id]) continue;
      if (chrome.notifications && !shown[id]) chrome.notifications.clear(PREFIX + id).catch(() => null);
      delete early[id];
      changed = true;
    }
    let next = Infinity;
    let due = 0;
    let desk = null; // does Evan Desk have them? asked only when something is due
    for (const [id, item] of Object.entries(items)) {
      if (!SAFE.test(id) || !item) continue;
      if (T.isDueNow(item, now)) due += 1;
      const at = T.dueAt(item);
      if (at === null) continue;
      if (at > now) {
        next = Math.min(next, at);
        const ahead = !item.reminderSetAt || at - item.reminderSetAt >= SET_AHEAD_MS;
        if (!ahead || lock || !chrome.notifications || early[id] === stamp(item)) continue;
        if (at - now > HEADS_UP_MS) {
          next = Math.min(next, at - HEADS_UP_MS);
          continue;
        }
        await notify(id, item, true);
        early[id] = stamp(item);
        changed = true;
        continue;
      }
      if (lock || !chrome.notifications || shown[id] === stamp(item) || now - at > LATE_LIMIT_MS) continue;
      if (desk === null) desk = Boolean(self.FlyDesk && (await self.FlyDesk.sync()));
      if (!desk) await notify(id, item);
      shown[id] = stamp(item);
      changed = true;
    }
    if (changed) await chrome.storage.local.set({ [SHOWN]: shown, [SOON]: early });
    await badge(lock, due);
    // Wake up for the next timed reminder, or at Cairo midnight (date-only reminders become due).
    const midnight = T.moment(T.nextDay(T.wall(now).date), '00:00');
    if (chrome.alarms) chrome.alarms.create(ALARM, { when: Math.max(Math.min(next, midnight) + 1000, now + 1000) });
  }
  function check() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await checkOnce().catch((error) => console.warn('[FLE] reminders', error));
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  async function change(id, edit) {
    const stored = await chrome.storage.local.get(LATER);
    const items = { ...(stored[LATER] || {}) };
    if (!items[id]) return;
    const item = { ...items[id] };
    edit(item);
    items[id] = item;
    const follow = `fleSentFollowOn:${id}`;
    await chrome.storage.local.set({ [LATER]: items });
    if (item.reminderDate) await chrome.storage.local.set({ [follow]: item.reminderDate });
    else await chrome.storage.local.remove(follow);
  }
  function snooze(id, minutes = SNOOZE_MIN) {
    const later = T.wall(Date.now() + minutes * 60 * 1000);
    return change(id, (item) => {
      item.reminderDate = later.date;
      item.reminderTime = later.time;
      item.reminderIn = 'me'; // so many minutes from now, on your clock
      item.reminderSetAt = Date.now();
    });
  }
  function done(id) {
    return change(id, (item) => {
      for (const k of ['reminderDate', 'reminderTime', 'reminderIn', 'reminderNote', 'reminderSetAt']) delete item[k];
    });
  }
  async function openLead(id) {
    const url = `https://crm.flyluxury.com/leads/${id}`;
    const [tab] = await chrome.tabs.query({ url: [url, `${url}?*`, `${url}#*`, `${url}/`] }).catch(() => []);
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true }).catch(() => null);
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => null);
    } else {
      await chrome.tabs.create({ url }).catch(() => null);
    }
  }

  if (chrome.notifications) {
    chrome.notifications.onClicked.addListener((nid) => {
      if (!nid.startsWith(PREFIX)) return;
      const id = nid.slice(PREFIX.length);
      chrome.notifications.clear(nid).catch(() => null);
      if (SAFE.test(id)) openLead(id);
    });
    if (chrome.notifications.onButtonClicked) {
      chrome.notifications.onButtonClicked.addListener((nid, index) => {
        if (!nid.startsWith(PREFIX)) return;
        const id = nid.slice(PREFIX.length);
        chrome.notifications.clear(nid).catch(() => null);
        if (!SAFE.test(id)) return;
        if (index === 0) snooze(id);
        else if (index === 1) done(id);
      });
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[LATER] || changes[LOCK])) check();
  });
  if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === ALARM) check();
    });
  }
  check(); // every time the background wakes up
  return Object.freeze({ check, badge, snooze, done });
})();
if (typeof self !== 'undefined') self.FlyReminders = FlyReminders;

if (typeof module === 'object' && module.exports) {
  module.exports = { composeUrl, accountPath, gmailCompose, startGmailMessage, REPORT_TO };
}
