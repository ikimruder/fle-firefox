'use strict';

// ---- Light / dark: match the page the menu was opened on ----
// Looks at the background colour of the page in the current tab. If the page
// can't be read (e.g. a chrome:// page), follows the browser's own theme.
function pageIsDark() {
  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const opaque = (el) => {
    const color = el && parse(getComputedStyle(el).backgroundColor);
    return color && color.a > 0.5 ? color.rgb : null;
  };
  // The window's own background: <html>'s, or <body>'s when <html> has none
  // (browsers stretch the body's background over the whole window).
  const canvas = () => opaque(document.documentElement) || opaque(document.body);
  const backgroundAt = (element) => {
    for (let el = element; el && el !== document.documentElement; el = el.parentElement) {
      const rgb = opaque(el);
      if (rgb) return rgb;
    }
    return canvas();
  };
  const values = [];
  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75], [0.5, 0.12]]) {
    const el = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
    const rgb = el ? backgroundAt(el) : canvas();
    if (rgb) values.push(luminance(rgb));
  }
  if (values.length) {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] < 0.35;
  }
  // No painted background anywhere: the page uses the browser's default canvas.
  const scheme = getComputedStyle(document.documentElement).colorScheme || '';
  if (!/dark/.test(scheme)) return false;
  return /light/.test(scheme) ? matchMedia('(prefers-color-scheme: dark)').matches : true;
}

const browserIsDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
function setTheme(dark) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

async function themeOfTab(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: pageIsDark });
    return typeof result === 'boolean' ? result : browserIsDark();
  } catch (_error) {
    return browserIsDark();
  }
}

(async () => {
  const fallback = setTimeout(() => setTheme(browserIsDark()), 250);
  let dark;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    dark = tab && tab.id != null ? await themeOfTab(tab.id) : browserIsDark();
  } catch (_error) {
    dark = browserIsDark();
  }
  clearTimeout(fallback);
  setTheme(dark);
})();
window.__flxThemeOfTab = themeOfTab; // used by the tests


// ---- Feature switches (all on until the user turns one off) ----
const FEATURES = globalThis.FlFeatures.DEFAULTS;
chrome.storage.sync.get(FEATURES, (values) => {
  for (const key of Object.keys(FEATURES)) {
    const box = document.getElementById(key);
    box.checked = values[key] !== false;
    box.setAttribute('aria-checked', String(box.checked));
    box.addEventListener('change', () => {
      box.setAttribute('aria-checked', String(box.checked));
      chrome.storage.sync.set({ [key]: box.checked });
    });
  }
});

// ---- The switches start minimized; the row above them opens and closes them ----
(() => {
  const row = document.getElementById('switchesRow');
  const panel = document.getElementById('switches');
  row.addEventListener('click', () => {
    const open = panel.hidden;
    const change = () => {
      panel.hidden = !open;
      row.setAttribute('aria-expanded', String(open));
    };
    const M = globalThis.FlyMotion; // fle-motion.js: what's below slides, the switches unroll
    if (!M || M.calm()) {
      change();
      return;
    }
    const below = [];
    for (let el = panel.nextElementSibling; el; el = el.nextElementSibling) if (el.tagName !== 'SCRIPT') below.push([el, el]);
    M.flip(() => new Map(below), change);
    if (open) M.play(panel, [{ clipPath: `inset(0 0 ${panel.offsetHeight}px 0)`, opacity: 0 }, { clipPath: 'inset(0 0 0px 0)', opacity: 1 }]);
  });
})();

// ---- Follow-ups in your own Google Calendar (calendar-sync.js): off until switched on, Google asks once ----
(() => {
  const box = document.getElementById('calFollow');
  const note = document.getElementById('calNote');
  const SAY = {
    signin: 'Google wants you to allow it again: switch it off and on',
    setup: 'Not ready yet. FLE keeps trying',
    error: 'Couldn’t reach Google. FLE keeps trying',
    cancelled: 'Not allowed in Google',
    failed: 'Google didn’t answer. Please try again',
    'other-account': 'Pick the account you use for FLE',
    'not-ticked': 'Tick the calendar box on Google’s page',
  };
  const say = (text) => {
    note.textContent = text || '';
    note.hidden = !text;
  };
  const draw = (stored) => {
    const cal = stored.flxCal || {};
    const mine = stored.flxFleAccount && String(stored.flxFleAccount.email || '').toLowerCase() === cal.email;
    box.checked = Boolean(cal.on && mine);
    box.setAttribute('aria-checked', String(box.checked));
    say(box.checked ? SAY[cal.state] : '');
  };
  const read = () => chrome.storage.local.get(['flxCal', 'flxFleAccount']).then(draw);
  read();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.flxCal || changes.flxFleAccount)) read();
  });
  box.addEventListener('change', () => {
    const on = box.checked;
    box.setAttribute('aria-checked', String(on));
    say(on ? 'Allow it on Google’s page' : '');
    chrome.runtime.sendMessage({ type: 'flx-calendar', on }, (reply) => {
      void chrome.runtime.lastError;
      read().then(() => { if (on && !(reply && reply.ok)) say(SAY[(reply && reply.reason) || 'failed'] || SAY.failed); });
    });
  });
})();

// ---- "Prices in $" (fle-usd.js): off until switched on, because it needs access to all sites ----
(() => {
  const PLACE = { origins: ['https://*/*'] };
  const box = document.getElementById('usdPrices');
  const rates = document.getElementById('usdRates');
  const draw = (on) => {
    box.checked = on;
    box.setAttribute('aria-checked', String(on));
    rates.hidden = !on;
  };
  Promise.all([chrome.storage.local.get('flxUsd'), chrome.permissions.contains(PLACE)]).then(([stored, allowed]) => draw(Boolean(stored.flxUsd && stored.flxUsd.on && allowed)));
  box.addEventListener('change', async () => {
    const want = box.checked;
    // Saved first: some browsers close this menu while they ask. Without the access it counts as off.
    const saving = chrome.storage.local.set({ flxUsd: { on: want } });
    const ok = want ? await chrome.permissions.request(PLACE).catch(() => false) : false; // straight from the click, or the browser refuses
    await saving;
    if (want && !ok) await chrome.storage.local.set({ flxUsd: { on: false } });
    if (!want) await chrome.permissions.remove(PLACE).catch(() => null);
    draw(want && ok);
  });
})();

// ---- Text templates page ----
// Runs inside the lead's tab (sent there as code, so it must stand on its own).
function leadPreviewInPage() {
  return globalThis.FlTextTemplates && globalThis.FlTextTemplates.leadPreview ? globalThis.FlTextTemplates.leadPreview() : null;
}

// Opened while you're on a lead: the page previews your templates with that lead's details.
document.getElementById('openTemplates').addEventListener('click', async () => {
  let lead = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && /^https:\/\/crm\.flyluxury\.com\/leads\/\d+/.test(tab.url || '')) {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: leadPreviewInPage,
      });
      lead = result && result.result ? result.result : null;
    }
  } catch (_error) {
    lead = null; // not a lead, or FLE was updated since the tab loaded
  }
  await chrome.storage.session.set({ flxTemplatesLead: lead ? Object.assign({ at: Date.now() }, lead) : null }).catch(() => null);
  chrome.runtime.openOptionsPage();
  window.close();
});

// Only for evan@flyluxury.com: the row is added here, never present for anyone else.
chrome.storage.local.get('flxFleAccount', (stored) => {
  const account = stored && stored.flxFleAccount;
  if (!(account && String(account.email || '').toLowerCase() === 'evan@flyluxury.com')) return;
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'link-row';
  row.id = 'openAdmin';
  row.textContent = 'Admin access ›';
  row.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('cp.html') });
    window.close();
  });
  const templates = document.getElementById('openTemplates');
  templates.parentNode.insertBefore(row, templates);
  deskRow();
});

// Lead reminders in the notch of Evan Desk (desk-link.js). Same: only there for him.
function deskRow() {
  const PLACE = { origins: ['http://127.0.0.1/*'] }; // this PC only; asked for when it's switched on
  const li = document.createElement('li');
  li.title = 'Follow-ups show in the notch of Evan Desk on this PC, with Done and Snooze. Off: FLE’s own notifications';
  const label = document.createElement('label');
  label.htmlFor = 'featDesk';
  label.textContent = 'Reminders in Evan Desk';
  const box = document.createElement('span');
  box.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.id = 'featDesk';
  box.append(input, document.createElement('span'));
  li.append(label, box);
  document.getElementById('featClientTime').closest('ul').append(li);
  Promise.all([chrome.storage.local.get('flxDesk'), chrome.permissions.contains(PLACE)]).then(([stored, allowed]) => {
    const desk = stored.flxDesk || {};
    input.checked = Boolean(desk.on && allowed);
    if (input.checked && !(Date.now() - (desk.at || 0) < 3 * 60 * 1000)) label.textContent = 'Reminders in Evan Desk (not open)';
  });
  input.addEventListener('change', async () => {
    const want = input.checked;
    // Asked straight from the click, or the browser refuses.
    const ok = !want || (await chrome.permissions.request(PLACE).catch(() => false));
    input.checked = want && ok;
    await chrome.storage.local.set({ flxDesk: { on: want && ok } });
    if (want) return;
    // Evan Desk forgets the list, then FLE gives the permission back.
    await fetch('http://127.0.0.1:47613/fle', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"v":1,"leads":[]}', credentials: 'omit', signal: AbortSignal.timeout(1500) }).catch(() => null);
    chrome.permissions.remove(PLACE).catch(() => null);
  });
}

// ---- Blast email page ----
document.getElementById('openBlast').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'flx-open-blast' }, () => {
    void chrome.runtime.lastError;
    window.close();
  });
});

// ---- Version, and "Report a problem" (Gmail draft to Evan) ----
// A fourth number (1.6.1.1) is only the build: it lets a corrected 1.6.1 replace the first one.
document.getElementById('version').textContent = `Version ${chrome.runtime.getManifest().version.split('.').slice(0, 3).join('.')}`;
document.getElementById('report').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'flx-report-problem' }, () => {
    void chrome.runtime.lastError;
    window.close();
  });
});

// ---- *I booking classes ----
const CLASS_DEFAULTS = globalThis.FlyGds.DEFAULT_SETTINGS;
const saved = document.getElementById('saved');
let timer = null;

chrome.storage.sync.get(CLASS_DEFAULTS, (values) => {
  for (const key of Object.keys(CLASS_DEFAULTS)) {
    const input = document.getElementById(key);
    if (!input) continue;
    input.value = values[key];
    input.addEventListener('input', () => {
      const letters = input.value.toUpperCase().replace(/[^A-Z]/g, '');
      input.value = letters;
      if (!letters) return;
      chrome.storage.sync.set({ [key]: letters }, () => {
        saved.textContent = 'Saved';
        clearTimeout(timer);
        timer = setTimeout(() => (saved.textContent = ''), 1200);
      });
    });
  }
});

// ---- Fly Luxury account (FLE runs only when signed in with it) and template sync ----
const account = document.getElementById('account');
function ago(at) {
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}
function crown() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'crown');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Admin access is on');
  const title = document.createElementNS(NS, 'title');
  title.textContent = 'Admin access is on';
  const top = document.createElementNS(NS, 'path');
  top.setAttribute('d', 'M2.5 7.2l5 3.9L12 4l4.5 7.1 5-3.9-1.9 9.8H4.4z');
  const base = document.createElementNS(NS, 'path');
  base.setAttribute('d', 'M4.6 18.6h14.8v2.4H4.6z');
  svg.append(title, top, base);
  return svg;
}
// "Get it ›" / "Sign in ›" after a line of text.
function lineButton(text, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link do';
  b.textContent = text;
  b.addEventListener('click', () => onClick(b));
  return b;
}
// "Get it": the new FLE downloads right here, with no page opening and no address shown (as in fle-gate.js).
// Firefox installs a .xpi from its link by itself; a link that isn't a file opens as usual.
// Chrome (1.6.2+): FLE updates itself with this one press (background.js, updateNow).
const UPDATES_ITSELF = /^https:\/\/ikimruder\.github\.io\/fle-firefox\/chrome\//;
const updateNow = (url) => lineButton('Update now ›', (b) => {
  b.disabled = true;
  b.textContent = 'Updating…';
  chrome.runtime.sendMessage({ type: 'flx-update-now' }, (reply) => {
    if (!chrome.runtime.lastError && reply && reply.ok) return;
    chrome.tabs.create({ url });
    window.close();
  });
});
const getIt = (url, latest) => (UPDATES_ITSELF.test(url) ? updateNow(url) : lineButton('Get it ›', async (b) => {
  const openLink = () => {
    chrome.tabs.create({ url });
    window.close();
  };
  if (/\.xpi(?:$|[?#])/i.test(url)) return openLink();
  b.disabled = true;
  b.textContent = 'Downloading…';
  try {
    const response = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (!response.ok || /text\/html/i.test(response.headers.get('content-type') || '')) throw new Error('not a file');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = `FLE${latest ? ` ${latest}` : ''}.zip`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    const how = document.createElement('small');
    how.append('Downloaded. Unzip it, replace your FLE folder with it, then press ⟳ on FLE in ', lineButton('Extensions ›', () => {
      chrome.tabs.create({ url: 'chrome://extensions' });
      window.close();
    }));
    b.replaceWith(how);
  } catch (_error) {
    openLink();
  }
  return undefined;
}));
const signInProblem = (reply) => (reply && reply.reason === 'not-fly-luxury' ? `${reply.email || 'That account'} isn’t a Fly Luxury account.` : reply && reply.reason === 'cancelled' ? '' : 'Couldn’t sign in. Try again.');
function drawAccount(state, sync, note) {
  account.hidden = false;
  account.className = state.lock ? 'off' : '';
  account.textContent = '';
  if (state.lock) {
    account.append(document.createTextNode(state.lock.text));
    if (state.lock.reason === 'signin') {
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'go';
      go.textContent = 'Sign in with Google';
      go.addEventListener('click', () => {
        go.textContent = 'Signing in…';
        chrome.runtime.sendMessage({ type: 'flx-signin' }, (reply) => {
          void chrome.runtime.lastError;
          if (reply && reply.ok) return load();
          load(signInProblem(reply));
        });
      });
      account.append(go);
    } else if (state.lock.url) account.append(' ', getIt(state.lock.url, ''));
    if (note) {
      const small = document.createElement('small');
      small.textContent = note;
      account.append(small);
    }
    return;
  }
  if (!state.account) {
    account.hidden = true;
    return;
  }
  const row = document.createElement('div');
  row.className = 'row';
  const who = document.createElement('span');
  who.className = 'who';
  who.textContent = state.account.email;
  who.title = 'FLE is signed in with this Fly Luxury account';
  // Evan only (signed in, FLE on): a crown says Admin access is on.
  if (String(state.account.email || '').toLowerCase() === 'evan@flyluxury.com') who.prepend(crown());
  const out = document.createElement('button');
  out.type = 'button';
  out.className = 'link';
  out.textContent = 'Sign out';
  out.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'flx-signout' }, () => { void chrome.runtime.lastError; load(); }));
  row.append(who, out);
  const line = document.createElement('div');
  line.className = 'sync';
  if (!sync) line.textContent = 'Templates: syncing…';
  else if (sync.state === 'ok') line.textContent = `Templates and Later On synced to your Drive · ${ago(sync.at)}`;
  else {
    line.classList.add('warn');
    line.textContent = sync.text || 'Templates aren’t synced right now.';
    // Google wants you to sign in again (e.g. you signed out of Google): one click, right here.
    if (sync.state === 'signin') {
      line.append(' ', lineButton('Sign in ›', (b) => {
        b.disabled = true;
        b.textContent = 'Signing in…';
        chrome.runtime.sendMessage({ type: 'flx-signin' }, (reply) => {
          void chrome.runtime.lastError;
          if (!reply || !reply.ok) return load(signInProblem(reply));
          chrome.runtime.sendMessage({ type: 'flx-sync-now' }, () => { void chrome.runtime.lastError; load(); });
        });
      }));
    }
  }
  account.append(row, line);
  if (note) {
    const small = document.createElement('small');
    small.textContent = note;
    account.append(small);
  }
  if (state.update) {
    const up = document.createElement('div');
    up.className = 'sync warn';
    up.textContent = state.update.text || `FLE ${state.update.latest} is out.${state.update.url ? '' : ' Ask Evan for it.'}`;
    if (state.update.url) up.append(' ', getIt(state.update.url, state.update.latest));
    account.append(up);
  }
}
// ---------- Today: follow-ups due, Later On reminders, 🔥 leads with no PQ ----------
// Follow-up dates (fle-sent-follow-trial.js) and Later On reminders (fle-later-on.js) are Cairo days;
// the 🔥 list is what leads-list.js last saw on "PQ not sent" today. Clicking a lead opens it
// (or switches to its open tab).
const TODAY_MAX = 5; // per group
function cairoToday() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const isDay = (text) => /^\d{4}-\d{2}-\d{2}$/.test(text || '');
function shortDay(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
async function openLead(id) {
  const url = `https://crm.flyluxury.com/leads/${id}`;
  try {
    const [tab] = await chrome.tabs.query({ url: [url, `${url}?*`, `${url}#*`, `${url}/`] });
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
    } else {
      await chrome.tabs.create({ url });
    }
  } catch (_error) {
    chrome.tabs.create({ url });
  }
  window.close();
}
// → { follow: [...], noPq: [...] }, each item { id, name, when, late }
function todayItems(stored, today) {
  const names = stored.flxLeadNames || {};
  const later = stored.fleLaterOnV1 || {};
  const laterName = (id) => later[id] && ((later[id].fields && later[id].fields.client) || later[id].name);
  const nameOf = (id) => laterName(id) || names[id] || `Lead ${id}`;
  const RT = globalThis.FlyRemindTime;
  // 1.5.1: a Later On reminder can have a time (Cairo): "3:00 PM", red once it's passed.
  const due = (date, time) => {
    const at = RT && time && RT.isTime(time) ? RT.label(time) : '';
    const passed = date < today || Boolean(at && RT.dueAt({ reminderDate: date, reminderTime: time }) <= Date.now());
    const when = date === today ? at || 'Today' : `Overdue · ${shortDay(date)}${at ? ` ${at}` : ''}`;
    return { when, late: passed, date, time: at ? time : '' };
  };
  // Follow-ups: Later On reminders and the lead page's follow-up dates (the same thing since 1.5.1;
  // a lead in both shows once).
  // Later On reminders go by their own clock (yours, or the client's: 3 PM tomorrow in Los Angeles isn't
  // in your Today yet); the time shown is yours, with theirs next to it.
  const follow = [];
  for (const [id, item] of Object.entries(later)) {
    if (!item || !isDay(item.reminderDate)) continue;
    if (RT) {
      const s = RT.status(item);
      if (s.order > 1) continue;
      const at = RT.dueAt(item);
      const mine = at !== null ? RT.myTime(item) : '';
      const theirs = at !== null && RT.inClientTime(item) ? ` · ${RT.label(item.reminderTime)} ${RT.zoneAbbr(item.clientZone, at)}` : '';
      // today on its own clock: the time (red once it's passed); an earlier day: "Overdue · Dec 20"
      const onItsDay = item.reminderDate === RT.wall(Date.now(), RT.zoneOf(item)).date;
      const when = onItsDay ? (mine ? `${mine}${theirs}` : 'Today') : `Overdue · ${shortDay(item.reminderDate)}${mine ? ` ${mine}` : ''}`;
      follow.push({ id, name: nameOf(id), when, late: s.late, key: RT.sortKey(item) });
    } else if (item.reminderDate <= today) {
      follow.push(Object.assign({ id, name: nameOf(id), key: item.reminderDate }, due(item.reminderDate, item.reminderTime)));
    }
  }
  for (const [key, date] of Object.entries(stored)) {
    const id = key.startsWith('fleSentFollowOn:') ? key.slice('fleSentFollowOn:'.length) : null;
    if (!id || !isDay(date) || date > today || (later[id] && isDay(later[id].reminderDate))) continue;
    follow.push(Object.assign({ id, name: nameOf(id), key: RT ? RT.sortKey({ reminderDate: date }) : date }, due(date)));
  }
  // soonest due first (overdue on top); then A–Z
  const byDate = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.name.localeCompare(b.name));
  const hot = stored.flxTodayNoPq && stored.flxTodayNoPq.day === today && Array.isArray(stored.flxTodayNoPq.items) ? stored.flxTodayNoPq.items : [];
  const noPq = hot
    .filter((item) => item && /^\d{4,12}$/.test(String(item.id)))
    .map((item) => ({ id: String(item.id), name: item.name || nameOf(item.id), when: [item.when, item.route].filter(Boolean).join(' · '), late: false, days: Number(item.days) || 0 }))
    .sort((a, b) => a.days - b.days);
  return { follow: follow.sort(byDate), noPq };
}
let todayCame = false; // its rows come in one after another once, when the menu opens
function todayComesIn(list) {
  const M = globalThis.FlyMotion; // fle-motion.js
  if (todayCame || !M) return;
  todayCame = true;
  if (M.calm()) return;
  [...list.children].forEach((row, i) => M.rise(row, -7, { delay: Math.min(i, 8) * 20, fill: 'backwards' }));
}
function drawToday(state) {
  const section = document.getElementById('today');
  if (!section) return;
  if (state && state.lock) {
    section.hidden = true;
    return;
  }
  chrome.storage.local.get(null, (stored) => {
    void chrome.runtime.lastError;
    const groups = todayItems(stored || {}, cairoToday());
    const list = document.getElementById('todayList');
    list.textContent = '';
    let total = 0;
    for (const [key, title] of [['follow', 'Follow up'], ['noPq', '🔥 No PQ yet']]) {
      const items = groups[key];
      if (!items.length) continue;
      total += items.length;
      const head = document.createElement('div');
      head.className = 'today-group';
      head.textContent = `${title} (${items.length})`;
      list.append(head);
      for (const item of items.slice(0, TODAY_MAX)) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'today-item';
        row.title = `Open lead ${item.id}`;
        const name = document.createElement('span');
        name.className = 'n';
        name.textContent = item.name;
        const when = document.createElement('span');
        when.className = item.late ? 'w late' : 'w';
        when.textContent = item.when;
        row.append(name, when);
        row.addEventListener('click', () => openLead(item.id));
        list.append(row);
      }
      if (items.length > TODAY_MAX) {
        const more = document.createElement('div');
        more.className = 'today-more';
        more.textContent = `+${items.length - TODAY_MAX} more`;
        list.append(more);
      }
    }
    if (!total) {
      const empty = document.createElement('div');
      empty.className = 'today-empty';
      empty.textContent = 'Nothing due today.';
      list.append(empty);
    }
    document.getElementById('todayCount').textContent = total ? String(total) : '';
    section.hidden = false;
    todayComesIn(list);
  });
}

function load(note) {
  chrome.runtime.sendMessage({ type: 'flx-guard-state' }, (state) => {
    void chrome.runtime.lastError;
    if (!state) return;
    chrome.storage.local.get(['flxSyncStatus'], (stored) => {
      drawAccount(state, stored.flxSyncStatus || null, note);
    });
    drawToday(state);
  });
}
load();
