// Templates follow you (background): your text and email templates, your name, phone and email,
// and your email signature are kept in a hidden FLE folder in your own Google Drive (the "app data" folder:
// only FLE can see it, it doesn't show in your Drive and it's tied to your @flyluxury.com account).
// Every computer you sign in on keeps its own copy too, so templates still work offline.
// Since 1.5.2 your Later On list (with its reminder dates and times) follows you the same way, lead by
// lead; the lead page's follow-up dates come along with it.
// Merging: each template keeps the time it was last changed, and the newer one wins; a template
// you delete is remembered as deleted, so another computer doesn't bring it back. Nothing is ever
// dropped because two computers changed different templates.
'use strict';

const TEMPLATE_SYNC = (() => {
  const FILE = 'fle-templates.json';
  const DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const META = 'flxSyncMeta'; // local: { mt: { key: time }, tomb: { key: time }, fileId }
  const STATUS = 'flxSyncStatus'; // local: { state: 'ok'|'off'|'error'|'signin'|'busy', at, text }
  const EVERY_MIN = 10;
  const QUIET_MS = 4000; // after a change, wait this long before saving
  const TOMB_DAYS = 120;

  // What's synced, by storage area. Keys: t:<id> text template, e:<id> email template.
  const TEXT = { area: 'sync', order: 'flxTplOrder', prefix: 'flxTpl_', tag: 't' };
  const EMAIL = { area: 'local', order: 'flxEmailOrder', prefix: 'flxEmail_', tag: 'e' };
  const SINGLES = [
    { area: 'sync', key: 'flxMyName', tag: 'name' },
    { area: 'sync', key: 'flxMyPhone', tag: 'phone' },
    { area: 'sync', key: 'flxMyEmail', tag: 'email' },
    { area: 'local', key: 'flxEmailSignature', tag: 'signature' },
  ];
  const KINDS = [TEXT, EMAIL];
  // One storage value holding many items, merged item by item. Keys: l:<lead id> (Later On).
  // n:<email> ("Do not email", blast-core.js), q:<lead id> (FTQ).
  const LATER = { area: 'local', key: 'fleLaterOnV1', tag: 'l', id: /^\d{4,12}$/, mirror: 'fleSentFollowOn:' };
  const NO_EMAIL = { area: 'local', key: 'flxNoEmail', tag: 'n', id: /^[^\s@]{1,80}@[^\s@]{3,120}$/ };
  const FTQ = { area: 'local', key: 'flxFtq', tag: 'q', id: /^\d{4,12}$/ }; // first time call question asked (ftq.js)
  const MAPS = [LATER, NO_EMAIL, FTQ];
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

  const store = (area) => chrome.storage[area];
  // The same whatever order the fields are in (Chrome sorts them, Firefox keeps them as written).
  const stable = (value) => JSON.stringify(value === undefined ? null : value, (_key, x) =>
    (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
  const same = (a, b) => stable(a) === stable(b);
  let timer = null;
  let running = null;
  const ours = new Map(); // storage key → JSON FLE itself just wrote (not your change)
  let noting = Promise.resolve(); // your latest changes being noted (a sync waits for it)

  const setStatus = (state, text) => chrome.storage.local.set({ [STATUS]: { state, at: Date.now(), text: text || '' } }).catch(() => null);
  const meta = async () => Object.assign({ mt: {}, tomb: {}, fileId: '' }, (await chrome.storage.local.get(META))[META] || {});
  const saveMeta = (m) => chrome.storage.local.set({ [META]: m });

  // ---------- your changes ----------
  function keyFor(area, storageKey) {
    for (const kind of KINDS) {
      if (kind.area !== area) continue;
      if (storageKey === kind.order) return `${kind.tag}:order`;
      if (storageKey.startsWith(kind.prefix)) return `${kind.tag}:${storageKey.slice(kind.prefix.length)}`;
    }
    const single = SINGLES.find((s) => s.area === area && s.key === storageKey);
    return single ? single.tag : null;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    const now = Date.now();
    const touched = [];
    for (const [storageKey, change] of Object.entries(changes)) {
      const map = MAPS.find((x) => x.area === area && x.key === storageKey);
      const key = map ? null : keyFor(area, storageKey);
      if (!key && !map) continue;
      const tag = `${area}:${storageKey}`;
      if (ours.has(tag) && ours.get(tag) === stable(change.newValue)) {
        ours.delete(tag);
        continue;
      }
      if (map) {
        // Only the items that changed (a lead added, moved, enriched or removed).
        const before = (change.oldValue && typeof change.oldValue === 'object') ? change.oldValue : {};
        const after = (change.newValue && typeof change.newValue === 'object') ? change.newValue : {};
        for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
          if (!map.id.test(id) || same(before[id], after[id])) continue;
          touched.push({ key: `${map.tag}:${id}`, removed: !after[id] });
        }
        continue;
      }
      touched.push({ key, removed: change.newValue === undefined });
    }
    if (!touched.length) return;
    noting = noting.then(() => meta()).then((m) => {
      for (const { key, removed } of touched) {
        if (removed && !key.endsWith(':order')) {
          m.tomb[key] = now;
          delete m.mt[key];
        } else {
          m.mt[key] = now;
          delete m.tomb[key];
        }
      }
      return saveMeta(m);
    }).catch(() => null);
    noting.then(() => soon(QUIET_MS));
  });

  // ---------- this computer's copy ----------
  async function readLocal(m) {
    const [sync, local] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get(null)]);
    const areas = { sync, local };
    const items = {};
    const orders = {};
    for (const kind of KINDS) {
      const all = areas[kind.area];
      for (const [storageKey, value] of Object.entries(all)) {
        if (!storageKey.startsWith(kind.prefix) || !value || typeof value !== 'object') continue;
        const key = `${kind.tag}:${storageKey.slice(kind.prefix.length)}`;
        items[key] = { mt: m.mt[key] || 1, data: value }; // 1 = from before syncing: never beats a synced change
      }
      orders[kind.tag] = { mt: m.mt[`${kind.tag}:order`] || 1, ids: Array.isArray(all[kind.order]) ? all[kind.order] : [] };
    }
    for (const map of MAPS) {
      const all = areas[map.area][map.key];
      for (const [id, value] of Object.entries(all && typeof all === 'object' ? all : {})) {
        if (!map.id.test(id) || !value || typeof value !== 'object') continue;
        const key = `${map.tag}:${id}`;
        items[key] = { mt: m.mt[key] || 1, data: value };
      }
    }
    const singles = {};
    for (const s of SINGLES) {
      const value = areas[s.area][s.key];
      if (value !== undefined) singles[s.tag] = { mt: m.mt[s.tag] || 1, data: value };
    }
    // (`seen`: storage as it was read, for writeLocal; not part of what's saved)
    return Object.defineProperty({ v: 1, items, orders, singles, tomb: Object.assign({}, m.tomb) }, 'seen', { value: areas });
  }

  // ---------- merging ----------
  function merge(a, b) {
    const out = { v: 1, items: {}, orders: {}, singles: {}, tomb: {} };
    const cutoff = Date.now() - TOMB_DAYS * 86400000;
    for (const [key, at] of Object.entries(Object.assign({}, a.tomb, b.tomb))) {
      const latest = Math.max((a.tomb || {})[key] || 0, (b.tomb || {})[key] || 0, at);
      if (latest > cutoff) out.tomb[key] = latest;
    }
    const keys = new Set([...Object.keys(a.items || {}), ...Object.keys(b.items || {})]);
    for (const key of keys) {
      const x = (a.items || {})[key];
      const y = (b.items || {})[key];
      const pick = !x ? y : !y ? x : y.mt > x.mt ? y : x;
      if (out.tomb[key] && out.tomb[key] >= pick.mt) continue; // deleted after its last change
      out.items[key] = pick;
      delete out.tomb[key];
    }
    for (const tag of new Set([...Object.keys(a.orders || {}), ...Object.keys(b.orders || {})])) {
      const x = (a.orders || {})[tag];
      const y = (b.orders || {})[tag];
      const pick = !x ? y : !y ? x : y.mt > x.mt ? y : x;
      const present = Object.keys(out.items).filter((key) => key.startsWith(`${tag}:`)).map((key) => key.slice(tag.length + 1));
      const ids = pick.ids.filter((id) => present.includes(id));
      for (const id of present) if (!ids.includes(id)) ids.push(id); // new on the other computer: at the end
      out.orders[tag] = { mt: Math.max((x || {}).mt || 0, (y || {}).mt || 0), ids };
    }
    for (const tag of new Set([...Object.keys(a.singles || {}), ...Object.keys(b.singles || {})])) {
      const x = (a.singles || {})[tag];
      const y = (b.singles || {})[tag];
      out.singles[tag] = !x ? y : !y ? x : y.mt > x.mt ? y : x;
    }
    return out;
  }

  // Writes the merged result on this computer (only what's different). Anything you changed since it was
  // read (`seen`) is left as you made it: it was noted as your change and goes out with the next sync.
  async function writeLocal(merged, m, seen) {
    const [sync, local] = await Promise.all([chrome.storage.sync.get(null), chrome.storage.local.get(null)]);
    const areas = { sync, local };
    const was = seen || areas;
    const untouched = (area, storageKey) => same(areas[area][storageKey], was[area][storageKey]);
    const sets = { sync: {}, local: {} };
    const removes = { sync: [], local: [] };
    for (const kind of KINDS) {
      const all = areas[kind.area];
      for (const storageKey of Object.keys(all)) {
        if (!storageKey.startsWith(kind.prefix)) continue;
        const key = `${kind.tag}:${storageKey.slice(kind.prefix.length)}`;
        if (!merged.items[key] && untouched(kind.area, storageKey)) removes[kind.area].push(storageKey);
      }
      for (const [key, item] of Object.entries(merged.items)) {
        if (!key.startsWith(`${kind.tag}:`)) continue;
        const storageKey = kind.prefix + key.slice(kind.tag.length + 1);
        if (!same(all[storageKey], item.data) && untouched(kind.area, storageKey)) sets[kind.area][storageKey] = item.data;
      }
      const order = (merged.orders[kind.tag] || { ids: [] }).ids;
      if (!same(all[kind.order] || [], order) && (order.length || all[kind.order]) && untouched(kind.area, kind.order)) sets[kind.area][kind.order] = order;
    }
    for (const s of SINGLES) {
      const item = merged.singles[s.tag];
      if (item && !same(areas[s.area][s.key], item.data) && untouched(s.area, s.key)) sets[s.area][s.key] = item.data;
    }
    for (const map of MAPS) {
      const mapOf = (value) => (value && typeof value === 'object' ? value : {});
      const now = mapOf(areas[map.area][map.key]);
      const before = mapOf(was[map.area][map.key]);
      const next = {};
      for (const [key, item] of Object.entries(merged.items)) {
        if (key.startsWith(`${map.tag}:`)) next[key.slice(map.tag.length + 1)] = item.data;
      }
      const yours = new Set(); // leads you changed meanwhile
      for (const id of new Set([...Object.keys(now), ...Object.keys(before)])) {
        if (same(now[id], before[id])) continue;
        yours.add(id);
        if (now[id] === undefined) delete next[id];
        else next[id] = now[id];
      }
      if (!same(now, next) && (Object.keys(next).length || areas[map.area][map.key])) sets[map.area][map.key] = next;
      if (!map.mirror) continue;
      // The lead page's follow-up date shows the Later On reminder date (fle-sent-follow-trial.js).
      for (const id of new Set([...Object.keys(now), ...Object.keys(next)])) {
        const mirrorKey = map.mirror + id;
        if (yours.has(id) || !untouched(map.area, mirrorKey)) continue;
        const date = next[id] && isDay(next[id].reminderDate) ? next[id].reminderDate : '';
        if (date && areas[map.area][mirrorKey] !== date) sets[map.area][mirrorKey] = date;
        else if (!date && areas[map.area][mirrorKey] !== undefined) removes[map.area].push(mirrorKey);
      }
    }
    for (const area of ['sync', 'local']) {
      for (const [storageKey, value] of Object.entries(sets[area])) ours.set(`${area}:${storageKey}`, stable(value));
      for (const storageKey of removes[area]) ours.set(`${area}:${storageKey}`, 'null');
      if (removes[area].length) await store(area).remove(removes[area]).catch(() => null);
      // Text templates live in Chrome's synced storage, which has size limits: one at a time,
      // so one that doesn't fit doesn't stop the others.
      for (const [storageKey, value] of Object.entries(sets[area])) {
        await store(area).set({ [storageKey]: value }).catch(() => ours.delete(`${area}:${storageKey}`));
      }
    }
    for (const [key, item] of Object.entries(merged.items)) m.mt[key] = item.mt;
    for (const [tag, order] of Object.entries(merged.orders)) m.mt[`${tag}:order`] = order.mt;
    for (const [tag, item] of Object.entries(merged.singles)) if (item) m.mt[tag] = item.mt;
    m.tomb = Object.assign({}, merged.tomb);
    for (const key of Object.keys(m.mt)) if (m.tomb[key] && !merged.items[key]) delete m.mt[key];
  }

  // Saves the times after a sync, keeping the ones noted for changes you made while it ran.
  function saveMetaAfter(before, m) {
    noting = noting.then(() => meta()).then((now) => {
      for (const [key, at] of Object.entries(now.mt)) {
        if (at === before.mt[key]) continue;
        m.mt[key] = at;
        delete m.tomb[key];
      }
      for (const [key, at] of Object.entries(now.tomb)) {
        if (at === before.tomb[key]) continue;
        m.tomb[key] = at;
        delete m.mt[key];
      }
      return saveMeta(m);
    });
    const done = noting;
    noting = noting.catch(() => null);
    return done;
  }

  // ---------- Google Drive ----------
  class DriveError extends Error {}

  async function drive(token, url, options) {
    const response = await fetch(url, Object.assign({}, options, { headers: Object.assign({ Authorization: `Bearer ${token}` }, (options || {}).headers) }));
    if (response.ok) return response;
    const body = await response.json().catch(() => ({}));
    const error = new DriveError((body.error && body.error.message) || `Drive answered ${response.status}`);
    error.status = response.status;
    error.reason = (((body.error || {}).errors || [])[0] || {}).reason || ((body.error || {}).status) || '';
    throw error;
  }

  async function findFile(token, m) {
    if (m.fileId) return m.fileId;
    const q = encodeURIComponent(`name='${FILE}'`);
    const list = await (await drive(token, `${DRIVE}?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&orderBy=modifiedTime desc`)).json();
    return (list.files && list.files[0] && list.files[0].id) || '';
  }

  async function download(token, id) {
    const response = await drive(token, `${DRIVE}/${id}?alt=media`);
    const data = await response.json().catch(() => null);
    return data && data.v === 1 ? data : { v: 1, items: {}, orders: {}, singles: {}, tomb: {} };
  }

  async function upload(token, id, data) {
    const body = JSON.stringify(data);
    if (id) {
      await drive(token, `${UPLOAD}/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
      return id;
    }
    const boundary = `flx${Date.now().toString(36)}`;
    const multipart = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({ name: FILE, parents: ['appDataFolder'] }),
      `--${boundary}`,
      'Content-Type: application/json',
      '',
      body,
      `--${boundary}--`,
      '',
    ].join('\r\n');
    const created = await (await drive(token, `${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart })).json();
    return created.id;
  }

  // ---------- one round ----------
  async function syncNow() {
    if (running) return running;
    running = (async () => {
      const guard = self.FlyGuard;
      const lock = guard ? await guard.why() : null;
      if (lock) {
        await setStatus('off', '');
        return;
      }
      const token = guard ? await guard.token() : null;
      if (!token) {
        await setStatus('signin', 'Sign in again to keep your templates in sync.');
        return;
      }
      try {
        // Drive's copy first (the slow part), then this computer's, so what you just changed is in.
        let id = await findFile(token, await meta());
        let theirs = null;
        try {
          theirs = id ? await download(token, id) : null;
        } catch (error) {
          if (error.status !== 404) throw error;
          // The file FLE remembered isn't there (e.g. another account signed in): look for this account's own.
          id = await findFile(token, { fileId: '' });
          theirs = id ? await download(token, id) : null;
        }
        await noting;
        const before = await meta();
        const m = { mt: Object.assign({}, before.mt), tomb: Object.assign({}, before.tomb), fileId: id };
        const mine = await readLocal(before);
        const merged = theirs ? merge(mine, theirs) : merge(mine, { items: {}, orders: {}, singles: {}, tomb: {} });
        await writeLocal(merged, m, mine.seen);
        if (!theirs || !same(theirs, merged)) m.fileId = await upload(token, id, merged);
        await saveMetaAfter(before, m);
        await setStatus('ok', '');
      } catch (error) {
        if (error.status === 401) {
          await chrome.storage.session.remove(guard.KEYS.token).catch(() => null);
          await setStatus('error', 'Couldn’t reach Google Drive. Trying again soon.');
        } else if (error.status === 403 && /accessNotConfigured|SERVICE_DISABLED|PERMISSION_DENIED/i.test(`${error.reason} ${error.message}`)) {
          await setStatus('setup', 'Template sync isn’t switched on for FLE yet. Your templates are safe on this computer.');
        } else if (error.status === 403 && /insufficient/i.test(`${error.reason} ${error.message}`)) {
          await setStatus('signin', 'Sign in again to keep your templates in sync.');
        } else {
          await setStatus('error', 'Couldn’t sync your templates. Trying again soon.');
        }
        console.warn('[FLE] template sync', error && error.message);
      }
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  function soon(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (running) running.finally(() => soon(500)); // a change made during a sync: another round after it
      else syncNow();
    }, ms);
  }

  chrome.alarms.get('flx-template-sync').then((alarm) => {
    if (!alarm) chrome.alarms.create('flx-template-sync', { periodInMinutes: EVERY_MIN });
  }).catch(() => null);
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'flx-template-sync') syncNow();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    // Just signed in: sync right away.
    if (area === 'local' && changes.flxFleAccount && changes.flxFleAccount.newValue) soon(500);
  });
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === 'flx-sync-now') {
      syncNow().then(async () => sendResponse((await chrome.storage.local.get(STATUS))[STATUS] || null));
      return true;
    }
    return undefined;
  });
  // The background wakes up often: sync on wake-up only if the last good sync is a while ago.
  chrome.storage.local.get(STATUS).then((stored) => {
    const last = stored[STATUS];
    if (!last || last.state !== 'ok' || Date.now() - last.at > 5 * 60000) soon(3000);
  }).catch(() => null);

  return Object.freeze({ syncNow, merge, readLocal, STATUS });
})();
self.FlyTemplateSync = TEMPLATE_SYNC;
