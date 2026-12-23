// Blast email, background part (loaded by background.js):
//  - Gmail: "Connect Gmail" signs you in with Google (Google's own window; FLE never sees your
//    password) and gets permission to SEND email only. Uses the "FLE Email" project in flyluxury.com's
//    Google account (Internal: flyluxury.com accounts only).
//  - Lead details: read through a CRM tab you're signed in to, with the CRM's own requests.
//  - Sending: one email per lead, a few seconds apart, from your Gmail. Keeps going while you work;
//    pause / resume / cancel from the Blast email page. After each one: a comment on the lead in the
//    CRM, a note in FLE's blast log, and the lead leaves your blast list.
'use strict';

const BLAST = self.FlBlastCore;
const GMAIL_CLIENT_ID = '471860192234-0v182c6udcjkk9diaovv3klt35hm52ef.apps.googleusercontent.com';
const GMAIL_SCOPE = 'openid email https://www.googleapis.com/auth/gmail.send';
const GMAIL_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GMAIL_SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const GMAIL_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GMAIL_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const GMAIL_TOKEN_KEY = 'flxGmailToken'; // chrome.storage.session: { token, expiresAt, email }
const BLAST_SOURCE_KEY = 'flxBlastSource'; // chrome.storage.session: the CRM tab the Blast page was opened from
const BLAST_ALARM = 'flx-blast';
const BLAST_PAGE = 'blast.html';
const CRM_TABS = 'https://crm.flyluxury.com/*';
const BLAST_DELAY_MS = [5000, 10000]; // between emails
const BLAST_MAX_ITEMS = BLAST.MAX_LIST;

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- Gmail sign-in ----------
async function gmailSignIn(interactive) {
  const stored = await chrome.storage.local.get(BLAST.STORAGE.account);
  const account = stored[BLAST.STORAGE.account] || null;
  const params = new URLSearchParams({
    client_id: GMAIL_CLIENT_ID,
    response_type: 'token',
    redirect_uri: chrome.identity.getRedirectURL(),
    scope: GMAIL_SCOPE, // only this: not also what you allowed FLE before
    hd: 'flyluxury.com',
  });
  if (interactive) params.set('prompt', 'select_account');
  else {
    params.set('prompt', 'none');
    if (account && account.email) params.set('login_hint', account.email);
  }
  const options = { url: `${GMAIL_AUTH_URL}?${params}`, interactive: Boolean(interactive) };
  const redirect = await chrome.identity.launchWebAuthFlow(options);
  const fragment = new URLSearchParams(new URL(redirect).hash.replace(/^#/, ''));
  const token = fragment.get('access_token');
  if (!token) throw new Error(fragment.get('error') || 'no-token');
  const expiresAt = Date.now() + (Number(fragment.get('expires_in')) || 3600) * 1000;
  let info = {};
  try {
    const response = await fetch(GMAIL_USERINFO_URL, { headers: { Authorization: `Bearer ${token}` } });
    if (response.ok) info = await response.json();
  } catch (_error) {
    info = {};
  }
  const email = String(info.email || (account && account.email) || '').toLowerCase();
  // Only a Fly Luxury Gmail, and (renewing quietly) only the one you connected.
  if (!self.FlyGuard.isFlyLuxury(email)) throw new Error('access_denied');
  if (!interactive && account && account.email && email !== String(account.email).toLowerCase()) throw new Error('other-account');
  await chrome.storage.session.set({ [GMAIL_TOKEN_KEY]: { token, expiresAt, email } });
  await chrome.storage.local.set({ [BLAST.STORAGE.account]: { email, name: String(info.name || '') } });
  return { token, email };
}

// A valid token, renewed quietly when it runs out (Google keeps you signed in).
async function gmailToken() {
  const stored = await chrome.storage.session.get(GMAIL_TOKEN_KEY);
  const saved = stored[GMAIL_TOKEN_KEY];
  if (saved && saved.token && saved.expiresAt - Date.now() > 120000) return saved;
  return gmailSignIn(false);
}

async function gmailDisconnect() {
  const stored = await chrome.storage.session.get(GMAIL_TOKEN_KEY);
  const saved = stored[GMAIL_TOKEN_KEY];
  if (saved && saved.token) {
    await fetch(`${GMAIL_REVOKE_URL}?token=${encodeURIComponent(saved.token)}`, { method: 'POST' }).catch(() => null);
  }
  await chrome.storage.session.remove(GMAIL_TOKEN_KEY);
  await chrome.storage.local.remove(BLAST.STORAGE.account);
}

// ---------- the email itself (MIME) ----------
function base64Utf8(text) {
  const bytes = new TextEncoder().encode(String(text));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const base64Url = (text) => base64Utf8(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wrapLines = (text) => text.replace(/.{1,76}/g, '$&\r\n').trim();
const headerText = (value) => {
  const clean = String(value || '').replace(/[\r\n]+/g, ' ');
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${base64Utf8(clean)}?=`;
};

function buildMessage({ fromName, fromEmail, to, subject, html, text }) {
  const boundary = `flx_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const name = String(fromName || '').replace(/[\r\n"\\]+/g, ' ').trim();
  const from = name ? `${/^[\x20-\x7e]*$/.test(name) ? `"${name}"` : headerText(name)} <${fromEmail}>` : fromEmail;
  const lines = [
    `From: ${from}`,
    `To: ${to.join(', ')}`,
    `Subject: ${headerText(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapLines(base64Utf8(text)),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapLines(base64Utf8(`<div dir="ltr">${html}</div>`)),
    '',
    `--${boundary}--`,
    '',
  ];
  return base64Url(lines.join('\r\n'));
}

async function gmailSend(token, raw) {
  const response = await fetch(GMAIL_SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  if (response.ok) return (await response.json().catch(() => ({}))).id || '';
  const body = await response.json().catch(() => ({}));
  const detail = body && body.error ? body.error : {};
  const error = new Error(detail.message || `Gmail answered ${response.status}`);
  error.status = response.status;
  error.reason = ((detail.errors || [])[0] || {}).reason || detail.status || '';
  throw error;
}

// ---------- the CRM (runs inside a CRM tab, in the page itself) ----------
// Self-contained: these run in the CRM page with its own sign-in.
async function crmLeadDetails(numbers) {
  // Every phone number on the client (main one first): any field named like phone / mobile / cell,
  // also inside lists such as additional phones. Runs in the CRM tab, so it's self-contained.
  function phonesOf(client) {
    const found = [];
    const add = (value) => {
      const text = String(value || '').trim();
      if (/\d{7,}/.test(text.replace(/\D/g, '')) && !found.includes(text)) found.push(text);
    };
    const walk = (value, keyed, depth) => {
      if (depth > 4 || value == null) return;
      if (typeof value === 'string' || typeof value === 'number') {
        if (keyed) add(value);
      } else if (Array.isArray(value)) {
        for (const item of value) walk(item, keyed, depth + 1);
      } else if (typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          if (/(^|_)id$|code|type|verified|_at$|date|ext/i.test(key)) continue; // not numbers to text
          walk(inner, keyed || /phone|mobile|cell|^tel/i.test(key), depth + 1);
        }
      }
    };
    walk(client, false, 0);
    return found;
  }
  const app = document.getElementById('app');
  const pinia = app && app.__vue_app__ && app.__vue_app__.config.globalProperties.$pinia;
  const store = pinia && pinia._s && pinia._s.get('leads');
  if (!store || typeof store.getLeadByNumber !== 'function') return { ok: false, reason: 'no-store' };
  const leads = [];
  for (const number of numbers) {
    try {
      const lead = await store.getLeadByNumber(number);
      if (!lead) {
        leads.push({ number, error: 'not-found' });
        continue;
      }
      const client = lead.client || {};
      const details = Array.isArray(lead.request_details) ? lead.request_details : [];
      const first = details[0] || {};
      leads.push({
        number: String(lead.number || number),
        id: lead.id,
        name: [client.name, client.surname].filter(Boolean).join(' '),
        email: client.email || '',
        emails: (client.additional_emails || []).map((item) => item && item.email).filter(Boolean),
        phones: phonesOf(client),
        legs: details.map((leg) => ({ from: leg.airport_from_code, to: leg.airport_to_code, date: String(leg.date || '').slice(0, 10) })),
        passengers: { adults: Number(first.adults) || 0, children: Number(first.children) || 0, infants: Number(first.infants) || 0 },
        cabinClass: Number(first.cabin_class) || 0,
        status: String(lead.status || ''),
        statusId: lead.status_id,
      });
    } catch (error) {
      const status = error && error.response && error.response.status;
      leads.push({ number, error: status === 404 ? 'not-found' : status === 403 ? 'not-yours' : 'failed' });
    }
  }
  return { ok: true, leads };
}

async function crmAddComment(leadId, text) {
  const app = document.getElementById('app');
  const pinia = app && app.__vue_app__ && app.__vue_app__.config.globalProperties.$pinia;
  const store = pinia && pinia._s && pinia._s.get('leads');
  if (!store || typeof store.saveComments !== 'function') return false;
  // the same comment the CRM itself sends from Comments → Save
  await store.saveComments(leadId, {
    body: text,
    user: { id: 0, name: '' },
    user_id: 0,
    commentable_id: 0,
    commentable_type: '',
    tag: '',
    created_at: '',
    update_at: '',
  });
  return true;
}

function crmStoreReady() {
  const app = document.getElementById('app');
  const pinia = app && app.__vue_app__ && app.__vue_app__.config.globalProperties.$pinia;
  const store = pinia && pinia._s && pinia._s.get('leads');
  return Boolean(store && typeof store.getLeadByNumber === 'function');
}

// A CRM tab to work through: the one you came from, a leads list, any open one; a sleeping one is
// woken; with none open, one opens in the background.
async function crmTabForBlast(preferId) {
  const tabs = await chrome.tabs.query({ url: CRM_TABS }).catch(() => []);
  const awake = tabs.filter((tab) => !tab.discarded && tab.status === 'complete');
  let tab =
    awake.find((tab) => tab.id === preferId) ||
    awake.find((tab) => /^https:\/\/crm\.flyluxury\.com\/leads\/?(?:[?#].*)?$/.test(tab.url || '')) ||
    awake[0] ||
    null;
  if (!tab) {
    const sleeping = tabs.find((t) => t.id === preferId) || tabs[0];
    if (sleeping) {
      await chrome.tabs.reload(sleeping.id).catch(() => null);
      tab = sleeping;
    } else {
      tab = await chrome.tabs.create({ url: 'https://crm.flyluxury.com/leads', active: false });
    }
    await waitForLoad(tab.id);
  }
  for (const until = Date.now() + 15000; Date.now() < until; ) {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func: crmStoreReady }).catch(() => [null]);
    if (result && result.result) return tab;
    await sleepMs(500);
  }
  return null;
}

async function inCrm(preferId, func, args) {
  const tab = await crmTabForBlast(preferId);
  if (!tab) return { ok: false, reason: 'no-crm' };
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', func, args });
    return result ? result.result : { ok: false, reason: 'failed' };
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error) };
  }
}

// ---------- the blast being sent ----------
let blastJobChain = Promise.resolve();
// All changes to the job go through here, one at a time.
function updateBlastJob(change) {
  const run = blastJobChain.then(async () => {
    const stored = await chrome.storage.local.get(BLAST.STORAGE.job);
    const job = stored[BLAST.STORAGE.job] || null;
    const next = await change(job);
    if (next === null) await chrome.storage.local.remove(BLAST.STORAGE.job);
    else if (next !== undefined) await chrome.storage.local.set({ [BLAST.STORAGE.job]: next });
    return next === undefined ? job : next;
  });
  blastJobChain = run.catch(() => null);
  return run;
}

async function sentToday() {
  const stored = await chrome.storage.local.get(BLAST.STORAGE.daily);
  const daily = stored[BLAST.STORAGE.daily];
  return daily && daily.date === BLAST.today() ? daily.count : 0;
}

async function countSent() {
  const count = (await sentToday()) + 1;
  await chrome.storage.local.set({ [BLAST.STORAGE.daily]: { date: BLAST.today(), count } });
}

async function sentRecently(number, templateId) {
  if (!number || !templateId) return false;
  const stored = await chrome.storage.local.get(BLAST.STORAGE.log);
  const log = stored[BLAST.STORAGE.log] || {};
  return (log[number] || []).some((entry) => entry.template === templateId && Date.now() - entry.at < 24 * 3600 * 1000);
}

async function logSent(number, templateId, templateName) {
  const stored = await chrome.storage.local.get(BLAST.STORAGE.log);
  const log = stored[BLAST.STORAGE.log] || {};
  const entries = (log[number] || []).concat({ template: templateId, name: templateName, at: Date.now() }).slice(-20);
  delete log[number];
  log[number] = entries;
  const numbers = Object.keys(log);
  for (const old of numbers.slice(0, Math.max(0, numbers.length - BLAST.MAX_LOG_LEADS))) delete log[old];
  await chrome.storage.local.set({ [BLAST.STORAGE.log]: log });
}

function blastDelay(job) {
  const [low, high] = job.delayMs || BLAST_DELAY_MS;
  return low + Math.round(Math.random() * Math.max(0, high - low));
}

let blastRunning = false;
let authFailures = 0;
async function runBlast() {
  if (blastRunning) return;
  blastRunning = true;
  try {
    for (;;) {
      const stored = await chrome.storage.local.get(BLAST.STORAGE.job);
      const job = stored[BLAST.STORAGE.job];
      if (!job || job.status !== 'sending') return;
      const wait = (job.nextAt || 0) - Date.now();
      if (wait > 0) {
        await sleepMs(Math.min(wait, 1000)); // short steps, so Pause and Cancel take effect at once
        continue;
      }
      const index = job.items.findIndex((item) => item.state === 'waiting');
      if (index < 0) {
        await updateBlastJob((current) => current && Object.assign(current, { status: 'done', note: '', finishedAt: Date.now() }));
        chrome.alarms.clear(BLAST_ALARM);
        return;
      }
      if ((await sentToday()) >= BLAST.DAILY_CAP) {
        await updateBlastJob((current) => current && Object.assign(current, { status: 'paused', note: 'daily-cap' }));
        return;
      }
      // FLE turned off (signed out, blocked, turned off by Evan) while a blast is going: it stops here.
      if (await self.FlyGuard.why()) {
        await updateBlastJob((current) => (current && current.id === job.id && current.status === 'sending' ? Object.assign(current, { status: 'paused', note: 'locked' }) : undefined));
        return;
      }
      let account;
      try {
        account = await gmailToken();
      } catch (_error) {
        await updateBlastJob((current) => current && Object.assign(current, { status: 'paused', note: 'signin' }));
        return;
      }
      const item = job.items[index];
      // Taken only if it's still this blast, still going: Pause or Cancel pressed just now (Google can take
      // a few seconds to renew the sign-in) means it isn't sent.
      let taken = false;
      await updateBlastJob((current) => {
        const next = current && current.id === job.id && current.status === 'sending' ? current.items[index] : null;
        if (!next || next.state !== 'waiting') return undefined;
        next.state = 'sending';
        taken = true;
        return current;
      });
      if (!taken) continue;
      const result = {};
      let extraWait = 0;
      // Last check before sending: never the same template to the same lead twice within 24 hours
      // (e.g. two Blast pages, or a list added twice).
      const already = await sentRecently(item.number, job.templateId);
      if (BLAST.noEmailHit(await BLAST.getNoEmail(), item.to)) Object.assign(result, { state: 'failed', error: 'Not sent: this person is on your Do not email list.' });
      else if (already) Object.assign(result, { state: 'failed', error: 'Not sent: this lead already got this template in the last 24 hours.' });
      else try {
        await gmailSend(account.token, buildMessage({ fromName: job.fromName, fromEmail: account.email, to: item.to, subject: item.subject, html: item.html, text: item.text }));
        authFailures = 0;
        Object.assign(result, { state: 'sent', sentAt: Date.now(), from: account.email });
      } catch (error) {
        if (error.status === 401) {
          authFailures += 1;
          await chrome.storage.session.remove(GMAIL_TOKEN_KEY);
          Object.assign(result, { state: 'waiting' });
          if (authFailures >= 2) result.pause = 'signin';
        } else if (error.status === 429 || error.status >= 500 || /rateLimit/i.test(error.reason)) {
          Object.assign(result, { state: 'waiting' });
          extraWait = 60000;
        } else if (error.status === 403 && /dailyLimit|quota/i.test(`${error.reason} ${error.message}`)) {
          Object.assign(result, { state: 'waiting', pause: 'gmail-limit' });
        } else {
          Object.assign(result, { state: 'failed', error: String(error.message || error).slice(0, 200) });
        }
      }
      if (result.state === 'sent') {
        await countSent();
        await logSent(item.number, job.templateId, job.templateName);
        await BLAST.removeFromList([item.number]).catch(() => null);
        const note = `Blast email sent by FLE: “${job.templateName}” to ${item.to.join(', ')}`;
        const commented = item.leadId ? await inCrm(job.sourceTabId, crmAddComment, [item.leadId, note]) : false;
        result.commented = commented === true;
      }
      await updateBlastJob((current) => {
        if (!current || current.id !== job.id || !current.items[index]) return undefined;
        const pause = result.pause;
        delete result.pause;
        Object.assign(current.items[index], result);
        if (result.state === 'sent') { // it's in your Gmail now: the copy here isn't needed
          delete current.items[index].html;
          delete current.items[index].text;
        }
        current.nextAt = Date.now() + blastDelay(current) + extraWait;
        if (pause && current.status === 'sending') Object.assign(current, { status: 'paused', note: pause });
        if (current.status === 'cancelled') {
          for (const other of current.items) if (other.state === 'waiting') other.state = 'cancelled';
        }
        return current;
      });
    }
  } finally {
    blastRunning = false;
  }
}

function validItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > BLAST_MAX_ITEMS) return null;
  const clean = [];
  for (const item of items) {
    const to = Array.isArray(item && item.to) ? item.to.filter((address) => typeof address === 'string' && BLAST.EMAIL.test(address)).slice(0, 5) : [];
    if (!to.length || typeof item.subject !== 'string' || typeof item.html !== 'string' || typeof item.text !== 'string') return null;
    if (item.subject.length > 1000 || item.html.length > 200000 || item.text.length > 100000) return null;
    clean.push({
      number: String(item.number || '').slice(0, 20),
      leadId: Number(item.leadId) || null,
      name: String(item.name || '').slice(0, 120),
      to,
      subject: item.subject,
      html: item.html,
      text: item.text,
      state: 'waiting',
    });
  }
  return clean;
}

async function openBlastPage(nearTab) {
  if (nearTab && nearTab.id != null) await chrome.storage.session.set({ [BLAST_SOURCE_KEY]: nearTab.id }).catch(() => null);
  const url = chrome.runtime.getURL(BLAST_PAGE);
  let open = [];
  try {
    open = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
  } catch (_error) {
    open = [];
  }
  const existing = open.find((context) => context.tabId >= 0);
  if (existing) {
    const tab = await chrome.tabs.update(existing.tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => null);
    return tab;
  }
  const options = { url, active: true };
  if (nearTab && nearTab.windowId != null) Object.assign(options, { windowId: nearTab.windowId, index: nearTab.index + 1 });
  return chrome.tabs.create(options);
}

const fromBlastPage = (sender) =>
  sender && sender.id === chrome.runtime.id && typeof sender.url === 'string' &&
  (sender.url.startsWith(chrome.runtime.getURL(BLAST_PAGE)) || sender.url.startsWith(chrome.runtime.getURL('blast-texts.html')));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = message && message.type;
  if (typeof type !== 'string' || !/^flx-(open-blast|blast-|gmail-(status|connect|disconnect))/.test(type)) return false;

  if (type === 'flx-open-blast') {
    const fromCrm = sender && sender.tab && /^https:\/\/crm\.flyluxury\.com\//.test(sender.url || sender.tab.url || '');
    const fromMenu = sender && sender.id === chrome.runtime.id && /\/popup\.html/.test(sender.url || '');
    if (!fromCrm && !fromMenu) {
      sendResponse({ ok: false });
      return false;
    }
    const near = fromCrm ? Promise.resolve(sender.tab) : chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => tab);
    near.then((tab) => openBlastPage(tab)).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }

  if (!fromBlastPage(sender)) {
    sendResponse({ ok: false, reason: 'refused' });
    return false;
  }
  const reply = (work) => {
    work.then((value) => sendResponse(Object.assign({ ok: true }, value)), (error) => sendResponse({ ok: false, reason: String((error && error.message) || error) }));
    return true;
  };

  switch (type) {
    case 'flx-gmail-status':
      return reply(
        Promise.all([chrome.storage.local.get(BLAST.STORAGE.account), chrome.storage.session.get(GMAIL_TOKEN_KEY), sentToday()]).then(([local, session, today]) => ({
          account: local[BLAST.STORAGE.account] || null,
          live: Boolean(session[GMAIL_TOKEN_KEY] && session[GMAIL_TOKEN_KEY].expiresAt > Date.now()),
          sentToday: today,
          cap: BLAST.DAILY_CAP,
        })),
      );
    case 'flx-gmail-connect':
      return reply(gmailSignIn(true).then(({ email }) => ({ email })));
    case 'flx-gmail-disconnect':
      return reply(gmailDisconnect().then(() => ({})));
    case 'flx-blast-text-note': {
      // Text blasts: after you send one in RingCentral, a comment on the lead in the CRM.
      const leadId = Number(message.leadId);
      const note = String(message.note || '').slice(0, 300);
      if (!leadId || !note) {
        sendResponse({ ok: false });
        return false;
      }
      return reply(
        chrome.storage.session
          .get(BLAST_SOURCE_KEY)
          .then((stored) => inCrm(stored[BLAST_SOURCE_KEY], crmAddComment, [leadId, note]))
          .then((result) => ({ commented: result === true })),
      );
    }
    case 'flx-blast-details': {
      const numbers = Array.isArray(message.numbers) ? message.numbers.map(String).filter((n) => /^\d{3,12}$/.test(n)).slice(0, 25) : [];
      return reply(
        chrome.storage.session.get(BLAST_SOURCE_KEY).then((stored) => inCrm(stored[BLAST_SOURCE_KEY], crmLeadDetails, [numbers])).then((result) => {
          if (!result || !result.ok) throw new Error((result && result.reason) || 'failed');
          return { leads: result.leads };
        }),
      );
    }
    case 'flx-blast-start': {
      const items = validItems(message.items);
      if (!items) {
        sendResponse({ ok: false, reason: 'bad-items' });
        return false;
      }
      return reply(
        Promise.all([chrome.storage.session.get(BLAST_SOURCE_KEY), chrome.storage.local.get('flxBlastDelayMs')]).then(([stored, knobs]) =>
          updateBlastJob((current) => {
            if (current && (current.status === 'sending' || current.status === 'paused')) throw new Error('busy');
            return {
              id: Date.now().toString(36),
              status: 'sending',
              note: '',
              templateId: String(message.templateId || ''),
              templateName: String(message.templateName || 'Email').slice(0, 80),
              fromName: String(message.fromName || '').slice(0, 80),
              sourceTabId: stored[BLAST_SOURCE_KEY] || null,
              // (a shorter gap can be set for testing; never below 0.2 s)
              delayMs: Array.isArray(knobs.flxBlastDelayMs) && knobs.flxBlastDelayMs.length === 2 && knobs.flxBlastDelayMs.every((ms) => Number.isFinite(ms) && ms >= 200) ? knobs.flxBlastDelayMs : BLAST_DELAY_MS,
              createdAt: Date.now(),
              nextAt: Date.now(),
              items,
            };
          }).then(() => {
            chrome.alarms.create(BLAST_ALARM, { periodInMinutes: 0.5 });
            runBlast();
            return {};
          }),
        ),
      );
    }
    case 'flx-blast-pause':
      return reply(updateBlastJob((job) => (job && job.status === 'sending' ? Object.assign(job, { status: 'paused', note: 'you' }) : job)).then(() => ({})));
    case 'flx-blast-resume':
      return reply(
        updateBlastJob((job) => {
          if (!job || job.status !== 'paused') return job;
          return Object.assign(job, { status: 'sending', note: '', nextAt: Date.now() });
        }).then(() => {
          authFailures = 0;
          chrome.alarms.create(BLAST_ALARM, { periodInMinutes: 0.5 });
          runBlast();
          return {};
        }),
      );
    case 'flx-blast-cancel':
      return reply(
        updateBlastJob((job) => {
          if (!job || (job.status !== 'sending' && job.status !== 'paused')) return job;
          for (const item of job.items) if (item.state === 'waiting') item.state = 'cancelled';
          return Object.assign(job, { status: 'cancelled', finishedAt: Date.now() });
        }).then(() => {
          chrome.alarms.clear(BLAST_ALARM);
          return {};
        }),
      );
    case 'flx-blast-dismiss':
      return reply(updateBlastJob((job) => (job && job.status !== 'sending' ? null : job)).then(() => ({})));
    default:
      sendResponse({ ok: false, reason: 'unknown' });
      return false;
  }
});

// Keep a blast going if Chrome put FLE's background to rest, or Chrome was restarted.
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === BLAST_ALARM) runBlast();
});
chrome.storage.local.get(BLAST.STORAGE.job).then((stored) => {
  const job = stored[BLAST.STORAGE.job];
  if (!job) return;
  // An email that was being sent when FLE stopped may or may not have gone: it's not sent again
  // (a client getting it twice is worse), it's marked for you to check in Gmail's Sent folder.
  updateBlastJob((current) => {
    if (current) {
      for (const item of current.items) {
        if (item.state === 'sending') Object.assign(item, { state: 'failed', error: 'FLE stopped while sending this one. Check your Gmail Sent folder before sending it again.' });
      }
    }
    return current;
  }).then(() => {
    if (job.status === 'sending') runBlast();
  });
});
