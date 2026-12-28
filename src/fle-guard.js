// FLE's guard (background): decides whether FLE runs, and turns its page scripts on or off.
// FLE runs only when all of these are true:
//  - It's signed in with a Fly Luxury Google account (@flyluxury.com). One click, once per computer.
//  - Its files are the ones Evan built (the team build checks each file's fingerprint).
//  - Evan's control file (on his GitHub page, checked every few hours) doesn't turn this
//    version, this account or FLE as a whole off. If the file can't be reached, FLE keeps going.
// When it shouldn't run, the page scripts below aren't added to any page; the CRM shows a bar
// saying why (fle-gate.js), and FLE's own pages (Templates, Blast) are covered (fle-page-lock.js).
'use strict';

const GUARD = (() => {
  // The team build fills in the fingerprints; null = not checked (the store version: Chrome
  // checks store extensions itself).
  const SUMS = null;
  const REQUIRE_SIGNIN = true;
  const CONTROL_URL = 'https://ikimruder.github.io/fle-firefox/control.json';
  const CONTROL_EVERY_MIN = 180;
  const BROWSER = 'firefox';
  const DOMAIN = 'flyluxury.com';
  const CLIENT_ID = '471860192234-0v182c6udcjkk9diaovv3klt35hm52ef.apps.googleusercontent.com';
  const SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.appdata';
  const IDENTITY_SCOPE = 'openid email'; // the People list: says who you are, can't open or send anything
  // Follow-ups in your calendar (calendar-sync.js), only for who switches it on: write events, nothing else.
  const CALENDAR_SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events.owned';
  const KEYS = Object.freeze({
    account: 'flxFleAccount', // local: { email, name, at }
    lock: 'flxLock', // local: null | { reason, text }
    update: 'flxUpdate', // local: null | { latest, url }
    control: 'flxControl', // local: { at, data }
    scriptsSig: 'flxScriptsSig', // local
    token: 'flxAccountToken', // session: { token, expiresAt }
    identity: 'flxIdentityToken', // session: { token, expiresAt, email } (IDENTITY_SCOPE only)
    calendar: 'flxCalendarToken', // session: { token, expiresAt, email } (CALENDAR_SCOPE only)
    checked: 'flxFilesChecked', // session: { version, ok }
  });

  const SCRIPTS = [
  {
    id: 'fle-1',
    matches: [
      'https://crm.flyluxury.com/*'
    ],
    runAt: 'document_idle',
    js: [
      'fl-features.js',
      'fle-motion.js',
      'leads-refresh.js',
      'matrix-core.js',
      'matrix-content.js',
      'lead-core.js',
      'content.js',
      'basis-req.js',
      'airports-data.js',
      'airport-hover.js',
      'text-templates-core.js',
      'text-templates.js',
      'email-templates-core.js',
      'email-templates.js',
      'client-time-data.js',
      'client-time.js',
      'ftq.js',
      'contact-links.js',
      'lead-tidy.js',
      'tab-title.js',
      'flightconnections.js',
      'crm-extras.js',
      'lead-calendar.js',
      'fle-undo.js',
      'leads-list.js',
      'blast-core.js',
      'blast-list.js',
      'lead-drop.js',
      'lead-unstick.js',
      'keepalive.js',
      'remind-time.js',
      'fle-later-on.js',
      'follow-panel.js',
      'remind-bar.js',
      'fle-sent-follow-trial.js',
      'airport-tz-data.js',
      'fle-compare-quotes.js',
      'gds-format.js',
      'booking-classes.js',
      'trip-warn.js',
      'pq-avail.js',
      'pq-send.js',
      'fle-selfcheck.js'
    ],
    css: [
      'matrix.css',
      'content.css',
      'brand.css',
      'text-templates.css',
      'email-templates.css',
      'blast.css',
      'leads-list.css',
      'fle-dark.css'
    ]
  },
  {
    id: 'fle-2',
    matches: [
      'https://crm.flyluxury.com/*'
    ],
    runAt: 'document_idle',
    js: [
      'take-lead-live.js',
      'expert-live.js'
    ],
    world: 'MAIN'
  },
  {
    id: 'fle-3',
    matches: [
      'https://matrix.itasoftware.com/search*'
    ],
    runAt: 'document_idle',
    js: [
      'matrix-launcher.js'
    ]
  },
  {
    id: 'fle-4',
    matches: [
      'https://agentsearch.vercel.app/search*',
      'https://agentsearch.vercel.app/flights*'
    ],
    runAt: 'document_idle',
    js: [
      'basis-launcher.js'
    ]
  },
  {
    id: 'fle-5',
    matches: [
      'https://docs.google.com/forms/*/1FAIpQLSfw7ev6vrk7pJDRoDZQwtF1DOWQatDrjcn9IykdOqptqp__JA/*'
    ],
    runAt: 'document_idle',
    js: [
      'fl-features.js',
      'basis-req-form.js'
    ]
  },
  {
    id: 'fle-6',
    matches: [
      'https://matrix.itasoftware.com/*'
    ],
    runAt: 'document_start',
    js: [
      'gds-matrix-main.js'
    ],
    world: 'MAIN'
  },
  {
    id: 'fle-7',
    matches: [
      'https://www.kayak.com/*',
      'https://kayak.com/*'
    ],
    runAt: 'document_start',
    js: [
      'gds-kayak-main.js'
    ],
    world: 'MAIN'
  },
  {
    id: 'fle-8',
    matches: [
      'https://matrix.itasoftware.com/*',
      'https://www.kayak.com/*',
      'https://kayak.com/*',
      'https://www.google.com/travel/flights*',
      'https://agentsearch.vercel.app/*'
    ],
    runAt: 'document_idle',
    js: [
      'fl-features.js',
      'airport-coords.js',
      'airport-tz-data.js',
      'gds-format.js',
      'fle-alarm.js',
      'fle-motion.js',
      'gds-ui.js',
      'keepalive.js',
      'fle-selfcheck.js'
    ],
    css: [
      'gds.css'
    ]
  },
  {
    id: 'fle-9',
    matches: [
      'https://www.google.com/travel/flights*'
    ],
    runAt: 'document_idle',
    js: [
      'google-per-pax.js'
    ],
    css: [
      'google-per-pax.css'
    ]
  },
  {
    id: 'fle-10',
    matches: [
      'https://booking.flyluxury.com/offer/*'
    ],
    runAt: 'document_idle',
    js: [
      'seatmaps-data.js',
      'seatmaps-official.js',
      'seatmaps-core.js',
      'seatmaps.js',
      'fle-selfcheck.js'
    ],
    css: [
      'seatmaps.css'
    ]
  },
  {
    id: 'fle-11',
    matches: [
      'https://www.flightconnections.com/*',
      'https://flightconnections.com/*'
    ],
    runAt: 'document_start',
    js: [
      'flightconnections-quiet.js'
    ],
    world: 'MAIN'
  },
  {
    id: 'fle-12',
    matches: [
      'https://www.flightconnections.com/*',
      'https://flightconnections.com/*'
    ],
    runAt: 'document_start',
    js: [
      'fle-alarm.js',
      'flightconnections-fill.js',
      'fle-selfcheck.js'
    ],
    css: [
      'flightconnections-quiet.css'
    ]
  },
  {
    id: 'fle-13',
    matches: [
      'https://www.kayak.com/flights/*',
      'https://kayak.com/flights/*'
    ],
    runAt: 'document_idle',
    js: [
      'kayak-tidy.js'
    ]
  },
  {
    // Sabre Red Web: "Send to…" under a *IA + VI* (to a lead's Add PQ)
    id: 'fle-14',
    matches: [
      'https://srw.sabre.com/*'
    ],
    runAt: 'document_idle',
    js: [
      'sabre-send.js',
      'fle-selfcheck.js'
    ]
  }
];

  // "Prices in $" (fle-usd.js): only while its switch is on and the browser gave FLE access to all sites.
  const USD_PLACE = { origins: ['https://*/*'] };
  const USD_KEY = 'flxUsd'; // local: { on }
  const USD_SCRIPT = {
    id: 'fle-usd',
    matches: ['https://*/*'],
    excludeMatches: ['crm.flyluxury.com', 'mail.google.com', 'docs.google.com', 'drive.google.com', 'calendar.google.com', 'accounts.google.com', '*.ringcentral.com', 'srw.sabre.com', 'claude.ai', 'ikimruder.github.io'].map((h) => `https://${h}/*`),
    runAt: 'document_idle',
    allFrames: true,
    js: ['fle-usd.js'],
  };
  async function usdOn() {
    const stored = await chrome.storage.local.get(USD_KEY);
    return Boolean(stored[USD_KEY] && stored[USD_KEY].on && (await chrome.permissions.contains(USD_PLACE).catch(() => false)));
  }

  const version = () => chrome.runtime.getManifest().version;
  const newer = (a, b) => {
    const pa = String(a || '0').split('.').map(Number);
    const pb = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d > 0;
    }
    return false;
  };
  const isFlyLuxury = (email) => new RegExp(`@${DOMAIN.replace('.', '\\.')}$`, 'i').test(String(email || '').trim());

  // ---------- files ----------
  async function filesOk() {
    if (!SUMS) return true;
    const stored = await chrome.storage.session.get(KEYS.checked).catch(() => ({}));
    const done = stored && stored[KEYS.checked];
    if (done && done.version === version()) return done.ok;
    let ok = true;
    for (const [file, sum] of Object.entries(SUMS)) {
      try {
        const bytes = await (await fetch(chrome.runtime.getURL(file))).arrayBuffer();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
        if (hash !== sum) ok = false;
      } catch (_error) {
        ok = false;
      }
      if (!ok) break;
    }
    await chrome.storage.session.set({ [KEYS.checked]: { version: version(), ok } }).catch(() => null);
    return ok;
  }

  // ---------- Evan's control file ----------
  async function fetchControl() {
    try {
      const response = await fetch(`${CONTROL_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) return null;
      const data = await response.json();
      if (!data || typeof data !== 'object') return null;
      await chrome.storage.local.set({ [KEYS.control]: { at: Date.now(), data } });
      return data;
    } catch (_error) {
      return null; // offline or the page is down: keep the last answer
    }
  }

  // ---------- Fly Luxury sign-in ----------
  // The token can do only what `scope` says. (Never include_granted_scopes: Google would add everything
  // you allowed FLE before, like sending email for blasts.)
  async function authorize(interactive, hint, scope = SCOPE, prompt = 'select_account') {
    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: 'token',
      redirect_uri: chrome.identity.getRedirectURL(),
      scope,
      hd: DOMAIN,
    });
    params.set('prompt', interactive ? prompt : 'none');
    if (hint) params.set('login_hint', hint);
    const options = { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, interactive: Boolean(interactive) };
    const redirect = await chrome.identity.launchWebAuthFlow(options);
    const fragment = new URLSearchParams(new URL(redirect).hash.replace(/^#/, ''));
    const token = fragment.get('access_token');
    if (!token) throw new Error(fragment.get('error') || 'no-token');
    const expiresAt = Date.now() + (Number(fragment.get('expires_in')) || 3600) * 1000;
    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    const info = response.ok ? await response.json() : {};
    return { token, expiresAt, email: String(info.email || '').toLowerCase(), name: String(info.name || ''), hd: String(info.hd || ''), scope: String(fragment.get('scope') || '') };
  }

  async function signIn() {
    let got;
    try {
      got = await authorize(true);
    } catch (error) {
      return { ok: false, reason: /cancel|closed|did not approve/i.test(String(error && error.message)) ? 'cancelled' : 'failed' };
    }
    if (!isFlyLuxury(got.email) || (got.hd && got.hd !== DOMAIN)) return { ok: false, reason: 'not-fly-luxury', email: got.email };
    const before = (await chrome.storage.local.get(KEYS.account))[KEYS.account];
    if (before && String(before.email).toLowerCase() !== got.email) await forgetGmail();
    await chrome.storage.session.remove(KEYS.identity).catch(() => null);
    await chrome.storage.session.set({ [KEYS.token]: { token: got.token, expiresAt: got.expiresAt } });
    await chrome.storage.local.set({ [KEYS.account]: { email: got.email, name: got.name, at: Date.now() } });
    await apply();
    checkIn(true);
    return { ok: true, email: got.email };
  }

  // The Gmail connected for blasts (blast-background.js) goes with the account: the next person to sign
  // in on this computer never sends from someone else's Gmail.
  async function forgetGmail() {
    await chrome.storage.session.remove('flxGmailToken').catch(() => null);
    await chrome.storage.local.remove('flxGmailAccount').catch(() => null);
    // …and so does the calendar.
    await chrome.storage.session.remove(KEYS.calendar).catch(() => null);
    await chrome.storage.local.remove(['flxCal', 'flxCalSent']).catch(() => null);
  }

  async function signOut() {
    await chrome.storage.session.remove([KEYS.token, KEYS.identity]).catch(() => null);
    await forgetGmail();
    await chrome.storage.local.remove(KEYS.account);
    await apply();
  }

  // A Google token of the signed-in account, renewed quietly (null when it needs a sign-in click, or
  // when Google answers with another account). One renewal at a time for each kind.
  const renewing = {};
  async function quietToken(key, scope) {
    const account = (await chrome.storage.local.get(KEYS.account))[KEYS.account];
    if (!account) return null;
    const email = String(account.email || '').toLowerCase();
    const stored = await chrome.storage.session.get(key).catch(() => ({}));
    const saved = stored && stored[key];
    if (saved && saved.token && saved.expiresAt - Date.now() > 120000 && (!saved.email || saved.email === email)) return saved.token;
    if (!renewing[key]) {
      renewing[key] = authorize(false, email, scope)
        .then(async (got) => {
          if (got.email !== email || !isFlyLuxury(got.email)) return null;
          await chrome.storage.session.set({ [key]: { token: got.token, expiresAt: got.expiresAt, email } });
          return got.token;
        })
        .catch(() => null)
        .finally(() => { delete renewing[key]; });
    }
    return renewing[key];
  }
  // For FLE's Drive folder (templates, Later On).
  const token = () => quietToken(KEYS.token, SCOPE);
  // For the People list: the script only learns whose copy this is.
  const identityToken = () => quietToken(KEYS.identity, IDENTITY_SCOPE);

  // Your own calendar: the first time Google asks you (a page with your account and what FLE may do), after that
  // it's renewed quietly. fresh: the one we have was refused.
  async function calendarToken(fresh) {
    if (fresh) await chrome.storage.session.remove(KEYS.calendar).catch(() => null);
    return quietToken(KEYS.calendar, CALENDAR_SCOPE);
  }
  async function allowCalendar() {
    const account = (await chrome.storage.local.get(KEYS.account))[KEYS.account];
    if (!account) return { ok: false, reason: 'signin' };
    const email = String(account.email || '').toLowerCase();
    let got;
    try {
      got = await authorize(true, email, CALENDAR_SCOPE, 'consent');
    } catch (error) {
      return { ok: false, reason: /cancel|closed|did not approve|access_denied/i.test(String(error && error.message)) ? 'cancelled' : 'failed' };
    }
    if (got.email !== email) return { ok: false, reason: 'other-account', email: got.email };
    if (got.scope && !/calendar\.events/.test(got.scope)) return { ok: false, reason: 'not-ticked' };
    await chrome.storage.session.set({ [KEYS.calendar]: { token: got.token, expiresAt: got.expiresAt, email } });
    return { ok: true, email };
  }

  // ---------- People list (Evan's Apps Script; its address is "roster" in the control file) ----------
  // Each copy checks in about once a day (name, email, version, browser), so Admin access can show
  // who uses what. The script asks Google whose token it is, so nobody can check in as someone else; that
  // token only says who you are (identityToken): it can't reach your Gmail or Drive.
  const ADMIN_EMAIL = 'evan@flyluxury.com';
  const ROSTER = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  const CHECKIN_EVERY_MS = 55 * 60 * 1000; // 1.5.2: about every hour (1.5.1: once a day)
  const CHECKIN_ALARM_MIN = 60;
  const rosterOf = (control) => (control && ROSTER.test(String(control.roster || '')) ? String(control.roster) : '');
  async function askRoster(address, body) {
    const response = await fetch(address, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    const data = await response.json();
    return data && typeof data === 'object' ? data : null;
  }
  async function checkIn(force) {
    try {
      const stored = await chrome.storage.local.get([KEYS.control, KEYS.account, 'flxCheckin']);
      const address = rosterOf(stored[KEYS.control] && stored[KEYS.control].data);
      const account = stored[KEYS.account];
      if (!address || !account || !isFlyLuxury(account.email)) return false;
      const last = stored.flxCheckin || {};
      if (!force && last.version === version() && last.email === account.email && Date.now() - (last.at || 0) < CHECKIN_EVERY_MS) return false;
      const tok = await identityToken();
      if (!tok) return false;
      const answer = await askRoster(address, { action: 'checkin', token: tok, name: account.name || '', version: version(), browser: BROWSER });
      if (!answer || !answer.ok) return false;
      await chrome.storage.local.set({ flxCheckin: { at: Date.now(), version: version(), email: account.email } });
      return true;
    } catch (_error) {
      return false; // offline or the script is down: next time
    }
  }
  // Problems for Evan's People list: a part that didn't start (fle-selfcheck.js) or a page FLE couldn't
  // read (fle-alarm.js). Site, what failed, FLE version and browser; no lead or client details. The
  // same problem goes once a day.
  const REPORT_EVERY_MS = 20 * 60 * 60 * 1000;
  async function report(kind, site, detail) {
    try {
      const stored = await chrome.storage.local.get([KEYS.control, KEYS.account, 'flxReported']);
      const address = rosterOf(stored[KEYS.control] && stored[KEYS.control].data);
      const account = stored[KEYS.account];
      if (!address || !account || !isFlyLuxury(account.email)) return false;
      const key = [version(), kind, site, detail].join('|');
      const sent = Object.fromEntries(Object.entries(stored.flxReported || {}).filter(([, at]) => Date.now() - at < REPORT_EVERY_MS));
      if (sent[key]) return false;
      const tok = await identityToken();
      if (!tok) return false;
      const answer = await askRoster(address, { action: 'report', token: tok, name: account.name || '', version: version(), browser: BROWSER, kind, site, detail });
      if (!answer || !answer.ok) return false;
      sent[key] = Date.now();
      await chrome.storage.local.set({ flxReported: sent });
      return true;
    } catch (_error) {
      return false; // offline or the script is down: next time it happens
    }
  }
  // Admin access: the list (the script itself also answers only Evan).
  async function people(url) {
    try {
      const stored = await chrome.storage.local.get([KEYS.control, KEYS.account]);
      const account = stored[KEYS.account];
      if (!account || String(account.email || '').toLowerCase() !== ADMIN_EMAIL) return { ok: false, error: 'not-allowed' };
      const address = ROSTER.test(String(url || '')) ? String(url) : rosterOf(stored[KEYS.control] && stored[KEYS.control].data);
      if (!address) return { ok: false, error: 'no-address' };
      const tok = await identityToken();
      if (!tok) return { ok: false, error: 'not-signed-in' };
      return (await askRoster(address, { action: 'list', token: tok })) || { ok: false, error: 'bad-answer' };
    } catch (_error) {
      return { ok: false, error: 'unreachable' };
    }
  }

  // Evan's own words for the update prompts (control file: chrome / firefox "updateText"), or '' for
  // FLE's standard text. {version} becomes the newest version.
  function updateText(mine) {
    const text = String((mine && mine.updateText) || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    return text ? text.replace(/\{version\}/gi, String(mine.latest || mine.minVersion || '')) : '';
  }

  // ---------- on / off ----------
  // The control file is edited by hand: a wrong kind of value in it is ignored, never an error.
  const partOf = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const webLink = (value) => (/^https:\/\/[^\s]+$/i.test(String(value || '')) ? String(value) : '');
  async function why() {
    if (!(await filesOk())) return { reason: 'changed', text: 'This copy of FLE was changed, so it’s turned off. Ask Evan for a fresh copy.' };
    const stored = await chrome.storage.local.get([KEYS.control, KEYS.account]);
    const control = partOf(stored[KEYS.control] && stored[KEYS.control].data);
    const mine = partOf(control[BROWSER]);
    const account = stored[KEYS.account] || null;
    if (control.off || mine.off) return { reason: 'off', text: String(mine.message || control.message || 'FLE is turned off for now. Ask Evan.') };
    if (mine.minVersion && newer(mine.minVersion, version())) {
      return { reason: 'old', text: updateText(mine) || `This version of FLE (${version()}) is no longer in use. Ask Evan for FLE ${mine.latest || mine.minVersion}.`, url: webLink(mine.url) };
    }
    const blocked = (Array.isArray(control.blockedEmails) ? control.blockedEmails : []).map((e) => String(e).trim().toLowerCase());
    if (account && blocked.includes(String(account.email).toLowerCase())) return { reason: 'blocked', text: 'FLE is turned off for this account. Ask Evan.' };
    if (REQUIRE_SIGNIN && (!account || !isFlyLuxury(account.email))) {
      return { reason: 'signin', text: 'Link your account with FLE to save your templates' };
    }
    return null;
  }

  const signature = (list) => JSON.stringify(list);

  async function setScripts(on) {
    const registered = await chrome.scripting.getRegisteredContentScripts().catch(() => []);
    const sig = (await chrome.storage.local.get(KEYS.scriptsSig))[KEYS.scriptsSig];
    const list = on && (await usdOn()) ? [...SCRIPTS, USD_SCRIPT] : SCRIPTS;
    const mineIds = new Set(list.map((s) => s.id));
    const ours = registered.filter((s) => mineIds.has(s.id) || /^fle-/.test(s.id));
    if (on && sig === signature(list) && ours.length === list.length && list.every((s) => ours.some((r) => r.id === s.id))) return;
    if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours.map((s) => s.id) }).catch(() => null);
    if (on) {
      await chrome.scripting.registerContentScripts(list.map((s) => Object.assign({ persistAcrossSessions: true }, s)));
      await chrome.storage.local.set({ [KEYS.scriptsSig]: signature(list) });
    } else {
      await chrome.storage.local.remove(KEYS.scriptsSig);
    }
  }

  let applying = null;
  async function apply() {
    if (applying) return applying;
    applying = (async () => {
      const lock = await why();
      try {
        await setScripts(!lock);
      } catch (error) {
        console.error('[FLE] couldn’t set up page scripts', error);
      }
      if (chrome.declarativeNetRequest) {
        const ids = ['flightconnections_ads'];
        chrome.declarativeNetRequest.updateEnabledRulesets(lock ? { disableRulesetIds: ids } : { enableRulesetIds: ids }).catch(() => null);
      }
      const stored = await chrome.storage.local.get([KEYS.control, KEYS.lock, KEYS.update]);
      const mine = partOf(partOf(stored[KEYS.control] && stored[KEYS.control].data)[BROWSER]);
      const update = !lock && mine.latest && newer(mine.latest, version()) ? { latest: String(mine.latest), url: webLink(mine.url), text: updateText(mine) } : null;
      if (JSON.stringify(stored[KEYS.lock] || null) !== JSON.stringify(lock)) await chrome.storage.local.set({ [KEYS.lock]: lock });
      if (JSON.stringify(stored[KEYS.update] || null) !== JSON.stringify(update)) await chrome.storage.local.set({ [KEYS.update]: update });
      if (chrome.action) {
        // Unlocked: the icon shows how many follow-ups are due (background.js reminders).
        if (!lock && self.FlyReminders) self.FlyReminders.badge(false);
        else chrome.action.setBadgeText({ text: lock ? '!' : '' }).catch(() => null);
        if (lock) chrome.action.setBadgeBackgroundColor({ color: '#b3261e' }).catch(() => null);
      }
      return lock;
    })();
    try {
      return await applying;
    } finally {
      applying = null;
    }
  }

  async function refresh() {
    await fetchControl();
    const lock = await apply();
    checkIn(false); // about every hour, when the People list is set up
    return lock;
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.alarms.create('flx-control', { periodInMinutes: CONTROL_EVERY_MIN });
    chrome.alarms.create('flx-checkin', { periodInMinutes: CHECKIN_ALARM_MIN });
    refresh();
  });
  chrome.runtime.onStartup.addListener(() => {
    chrome.alarms.create('flx-control', { periodInMinutes: CONTROL_EVERY_MIN });
    chrome.alarms.create('flx-checkin', { periodInMinutes: CHECKIN_ALARM_MIN });
    refresh();
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'flx-control') refresh();
    if (alarm.name === 'flx-checkin') checkIn(false); // the People list's "active in the last hour"
  });
  chrome.alarms.get('flx-checkin').then((alarm) => {
    if (!alarm) chrome.alarms.create('flx-checkin', { periodInMinutes: CHECKIN_ALARM_MIN });
  }).catch(() => null);
  apply(); // every time the background wakes up: cheap when nothing changed

  // "Prices in $" switched on or off, or its access to all sites given or taken back (the menu may have
  // closed while the browser asked, so this doesn't depend on it).
  async function usdChanged() {
    await applying;
    await apply();
    if (!(await usdOn()) || (await why())) return;
    const skip = USD_SCRIPT.excludeMatches.map((m) => new RegExp(`^${m.replace(/[.]/g, '\\.').replace(/\*/g, '.*')}$`));
    for (const tab of await chrome.tabs.query({ url: 'https://*/*' }).catch(() => [])) {
      if (tab.discarded || tab.id == null || skip.some((re) => re.test(tab.url || ''))) continue;
      chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: USD_SCRIPT.js }).catch(() => null);
    }
  }
  chrome.permissions.onAdded.addListener(usdChanged);
  chrome.permissions.onRemoved.addListener(usdChanged);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[USD_KEY]) usdChanged();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return undefined;
    if (message.type === 'flx-signin') {
      signIn().then((result) => {
        sendResponse(result);
        // The CRM tab you signed in from starts FLE right away.
        if (result.ok && sender && sender.tab && sender.tab.id != null && /^https:\/\/crm\.flyluxury\.com\//.test(sender.tab.url || '')) {
          chrome.tabs.reload(sender.tab.id).catch(() => null);
        }
      });
      return true;
    }
    if (message.type === 'flx-signout') {
      signOut().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message.type === 'flx-guard-state') {
      Promise.all([apply(), chrome.storage.local.get([KEYS.account, KEYS.update])]).then(([lock, stored]) =>
        sendResponse({ lock, account: stored[KEYS.account] || null, update: stored[KEYS.update] || null }),
      );
      return true;
    }
    if (message.type === 'flx-report') {
      const kind = message.kind === 'selfcheck' || message.kind === 'page' ? message.kind : '';
      const fromPage = sender && sender.tab && /^https:\/\//.test(sender.url || sender.tab.url || '');
      const site = String(message.site || '').toLowerCase();
      if (!kind || !fromPage || !/^[a-z0-9.-]{3,80}$/.test(site) || site !== new URL(sender.url || sender.tab.url).hostname) {
        sendResponse({ ok: false });
        return false;
      }
      report(kind, site, String(message.detail || '').replace(/\s+/g, ' ').trim().slice(0, 300)).then((ok) => sendResponse({ ok }));
      return true;
    }
    if (message.type === 'flx-people') {
      const fromAdmin = sender && sender.id === chrome.runtime.id && /\/cp\.html(?:[?#]|$)/.test(sender.url || '');
      if (!fromAdmin) {
        sendResponse({ ok: false, error: 'refused' });
        return false;
      }
      people(message.url).then(sendResponse);
      return true;
    }
    if (message.type === 'flx-guard-refresh') {
      refresh().then((lock) => sendResponse({ lock }));
      return true;
    }
    return undefined;
  });

  return Object.freeze({ KEYS, apply, refresh, token, calendarToken, allowCalendar, signIn, isFlyLuxury, why, checkIn, report });
})();
self.FlyGuard = GUARD;
