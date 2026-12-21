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
  const KEYS = Object.freeze({
    account: 'flxFleAccount', // local: { email, name, at }
    lock: 'flxLock', // local: null | { reason, text }
    update: 'flxUpdate', // local: null | { latest, url }
    control: 'flxControl', // local: { at, data }
    scriptsSig: 'flxScriptsSig', // local
    token: 'flxAccountToken', // session: { token, expiresAt }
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
      'contact-links.js',
      'lead-tidy.js',
      'tab-title.js',
      'flightconnections.js',
      'crm-extras.js',
      'leads-list.js',
      'blast-core.js',
      'blast-list.js',
      'lead-drop.js',
      'lead-unstick.js',
      'keepalive.js',
      'remind-time.js',
      'fle-later-on.js',
      'fle-sent-follow-trial.js',
      'airport-tz-data.js',
      'fle-compare-quotes.js',
      'gds-format.js',
      'pq-avail.js'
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
      'take-lead-live.js'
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
      'gds-ui.js',
      'keepalive.js'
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
      'seatmaps.js'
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
      'flightconnections-fill.js'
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
  }
];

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
  async function authorize(interactive, hint) {
    const params = new URLSearchParams({
      client_id: CLIENT_ID,
      response_type: 'token',
      redirect_uri: chrome.identity.getRedirectURL(),
      scope: SCOPE,
      include_granted_scopes: 'true',
      hd: DOMAIN,
    });
    if (interactive) params.set('prompt', 'select_account');
    else params.set('prompt', 'none');
    if (hint) params.set('login_hint', hint);
    const options = { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, interactive: Boolean(interactive) };
    const redirect = await chrome.identity.launchWebAuthFlow(options);
    const fragment = new URLSearchParams(new URL(redirect).hash.replace(/^#/, ''));
    const token = fragment.get('access_token');
    if (!token) throw new Error(fragment.get('error') || 'no-token');
    const expiresAt = Date.now() + (Number(fragment.get('expires_in')) || 3600) * 1000;
    const response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    const info = response.ok ? await response.json() : {};
    return { token, expiresAt, email: String(info.email || '').toLowerCase(), name: String(info.name || ''), hd: String(info.hd || '') };
  }

  async function signIn() {
    let got;
    try {
      got = await authorize(true);
    } catch (error) {
      return { ok: false, reason: /cancel|closed|did not approve/i.test(String(error && error.message)) ? 'cancelled' : 'failed' };
    }
    if (!isFlyLuxury(got.email) || (got.hd && got.hd !== DOMAIN)) return { ok: false, reason: 'not-fly-luxury', email: got.email };
    await chrome.storage.session.set({ [KEYS.token]: { token: got.token, expiresAt: got.expiresAt } });
    await chrome.storage.local.set({ [KEYS.account]: { email: got.email, name: got.name, at: Date.now() } });
    await apply();
    checkIn(true);
    return { ok: true, email: got.email };
  }

  async function signOut() {
    await chrome.storage.session.remove(KEYS.token).catch(() => null);
    await chrome.storage.local.remove(KEYS.account);
    await apply();
  }

  // A Google token for FLE's Drive folder, renewed quietly (null when it needs a sign-in click).
  async function token() {
    const stored = await chrome.storage.session.get(KEYS.token).catch(() => ({}));
    const saved = stored && stored[KEYS.token];
    if (saved && saved.token && saved.expiresAt - Date.now() > 120000) return saved.token;
    const account = (await chrome.storage.local.get(KEYS.account))[KEYS.account];
    if (!account) return null;
    try {
      const got = await authorize(false, account.email);
      if (!isFlyLuxury(got.email)) return null;
      await chrome.storage.session.set({ [KEYS.token]: { token: got.token, expiresAt: got.expiresAt } });
      return got.token;
    } catch (_error) {
      return null;
    }
  }

  // ---------- People list (Evan's Apps Script; its address is "roster" in the control file) ----------
  // Each copy checks in about once a day (name, email, version, browser), so Admin access can show
  // who uses what. The script asks Google whose token it is, so nobody can check in as someone else.
  const ADMIN_EMAIL = 'evan@flyluxury.com';
  const ROSTER = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  const CHECKIN_EVERY_MS = 20 * 60 * 60 * 1000;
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
      const tok = await token();
      if (!tok) return false;
      const answer = await askRoster(address, { action: 'checkin', token: tok, name: account.name || '', version: version(), browser: BROWSER });
      if (!answer || !answer.ok) return false;
      await chrome.storage.local.set({ flxCheckin: { at: Date.now(), version: version(), email: account.email } });
      return true;
    } catch (_error) {
      return false; // offline or the script is down: next time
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
      const tok = await token();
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
  async function why() {
    if (!(await filesOk())) return { reason: 'changed', text: 'This copy of FLE was changed, so it’s turned off. Ask Evan for a fresh copy.' };
    const stored = await chrome.storage.local.get([KEYS.control, KEYS.account]);
    const control = (stored[KEYS.control] && stored[KEYS.control].data) || {};
    const mine = control[BROWSER] || {};
    const account = stored[KEYS.account] || null;
    if (control.off || mine.off) return { reason: 'off', text: String(mine.message || control.message || 'FLE is turned off for now. Ask Evan.') };
    if (mine.minVersion && newer(mine.minVersion, version())) {
      return { reason: 'old', text: updateText(mine) || `This version of FLE (${version()}) is no longer in use. Ask Evan for FLE ${mine.latest || mine.minVersion}.`, url: String(mine.url || '') };
    }
    const blocked = (control.blockedEmails || []).map((e) => String(e).toLowerCase());
    if (account && blocked.includes(String(account.email).toLowerCase())) return { reason: 'blocked', text: 'FLE is turned off for this account. Ask Evan.' };
    if (REQUIRE_SIGNIN && (!account || !isFlyLuxury(account.email))) {
      return { reason: 'signin', text: 'Link your account with FLE to save your templates' };
    }
    return null;
  }

  const signature = () => JSON.stringify(SCRIPTS);

  async function setScripts(on) {
    const registered = await chrome.scripting.getRegisteredContentScripts().catch(() => []);
    const sig = (await chrome.storage.local.get(KEYS.scriptsSig))[KEYS.scriptsSig];
    const mineIds = new Set(SCRIPTS.map((s) => s.id));
    const ours = registered.filter((s) => mineIds.has(s.id) || /^fle-/.test(s.id));
    if (on && sig === signature() && ours.length === SCRIPTS.length && SCRIPTS.every((s) => ours.some((r) => r.id === s.id))) return;
    if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours.map((s) => s.id) }).catch(() => null);
    if (on) {
      await chrome.scripting.registerContentScripts(SCRIPTS.map((s) => Object.assign({ persistAcrossSessions: true }, s)));
      await chrome.storage.local.set({ [KEYS.scriptsSig]: signature() });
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
      const mine = ((stored[KEYS.control] && stored[KEYS.control].data) || {})[BROWSER] || {};
      const update = !lock && mine.latest && newer(mine.latest, version()) ? { latest: String(mine.latest), url: String(mine.url || ''), text: updateText(mine) } : null;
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
    checkIn(false); // about once a day, when the People list is set up
    return lock;
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.alarms.create('flx-control', { periodInMinutes: CONTROL_EVERY_MIN });
    refresh();
  });
  chrome.runtime.onStartup.addListener(() => {
    chrome.alarms.create('flx-control', { periodInMinutes: CONTROL_EVERY_MIN });
    refresh();
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'flx-control') refresh();
  });
  apply(); // every time the background wakes up: cheap when nothing changed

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

  return Object.freeze({ KEYS, apply, refresh, token, signIn, isFlyLuxury, why, checkIn });
})();
self.FlyGuard = GUARD;
