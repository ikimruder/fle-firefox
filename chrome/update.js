// FLE for Chrome: puts the newest FLE straight into the FLE folder on this computer (File System Access API).
// Every file is checked against its fingerprint first; manifest.json is written last. From FLE 1.6.1 on, FLE then
// restarts itself (fle-update-page.js); older ones need one press on ⟳ in chrome://extensions.
(() => {
  'use strict';
  const FLE_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsHsn26FUj5Xb67eP1nlbBgX2ULv3vYxmLvwtReevCLI5Cu0Ssx4t3EcLLAm0BLHzw1nrL0ygehxHlRWjdeiqFpKFJ/cfA99gj6pLoJfdGgc1PmeRVDeKo6iG8xdqt+dTRtFx25SHpGcFfG+RFOHrDH1TvO32C0r+x+8rKNa5nRqP4ps/qzXuTXg6UVBkL+z6xpVAWZhSp25Qs+IzzR/Cs0NAZWOKQZZna3o/FPPJVh11d0WY7/wh9C/yXGZZbsfLwaA5mPCtmEjWnkURRtisyk9Ajwq4iFqgHQbun5GusTQXqZEPJp28ti5tBtcU5M5JBxL5fK1DLnfE4uC38HCGpQIDAQAB';
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const el = (tag, props, kids) => {
    const node = Object.assign(document.createElement(tag), props || {});
    if (kids) node.append(...kids);
    return node;
  };
  const say = (text) => el('span', { className: 'say', textContent: text });
  const copyButton = (text) => {
    const b = el('button', { type: 'button', className: 'copy', textContent: 'Copy' });
    b.dataset.copy = text;
    return b;
  };
  document.addEventListener('click', (event) => {
    const b = event.target.closest('[data-copy]');
    if (!b) return;
    navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy failed'; });
  });
  const session = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* fine */ } },
  };

  function panel(kind, title, ...parts) {
    const box = $('panel');
    box.className = `panel ${kind}`;
    box.replaceChildren(el('h2', { textContent: title }), ...parts);
    box.hidden = false;
    box.style.animation = 'none';
    void box.offsetWidth;
    box.style.animation = '';
  }
  const p = (...kids) => el('p', null, kids);
  const steps = (...items) => el('ol', null, items.map((kids) => el('li', null, kids)));

  // ---------- the new files ----------
  let latest = null;
  let files = null; // Promise of [{ path, bytes }]
  const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
  async function sha(bytes) {
    return hex(await crypto.subtle.digest('SHA-256', bytes));
  }
  async function loadFiles() {
    const response = await fetch(latest.file);
    if (!response.ok) throw new Error('download');
    const packed = await response.arrayBuffer();
    if ((await sha(packed)) !== latest.sha256) throw new Error('fingerprint');
    const text = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    const out = [];
    for (const [path, sum, data] of JSON.parse(text)) {
      if (!/^[\w.-]+(?:\/[\w. -]+)*$/.test(path) || path.split('/').includes('..')) throw new Error('path');
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      if ((await sha(bytes)) !== sum) throw new Error('fingerprint');
      out.push({ path, bytes });
    }
    if (out.length !== latest.count || !out.some((f) => f.path === 'manifest.json')) throw new Error('incomplete');
    return out;
  }
  const getFiles = () => {
    if (!files) {
      files = loadFiles();
      files.catch(() => { files = null; });
    }
    return files;
  };

  // ---------- the folder ----------
  async function fleIn(dir) {
    try {
      const file = await (await dir.getFileHandle('manifest.json')).getFile();
      const m = JSON.parse(await file.text());
      return m.key === FLE_KEY || /^(FLE|FL Extension|Fly Luxury Ext)/i.test(m.name || '') ? m : null;
    } catch {
      return null;
    }
  }
  // The chosen folder, or the one FLE folder right inside it (unzipping often makes a folder in a folder).
  async function findFle(dir) {
    if (await fleIn(dir)) return dir;
    const inside = [];
    for await (const entry of dir.values()) {
      if (entry.kind === 'directory' && !entry.name.startsWith('.') && (await fleIn(entry))) inside.push(entry);
      if (inside.length > 1) return null;
    }
    return inside[0] || null;
  }
  async function write(dir, list) {
    const put = async ({ path, bytes }) => {
      const parts = path.split('/');
      const name = parts.pop();
      let into = dir;
      for (const part of parts) into = await into.getDirectoryHandle(part, { create: true });
      const out = await (await into.getFileHandle(name, { create: true })).createWritable();
      await out.write(bytes);
      await out.close();
    };
    for (const file of list) if (file.path !== 'manifest.json') await put(file);
    await put(list.find((f) => f.path === 'manifest.json')); // last: until then Chrome still sees the old version
    for (const { path, bytes } of list) { // read back: really there?
      const parts = path.split('/');
      const name = parts.pop();
      let into = dir;
      for (const part of parts) into = await into.getDirectoryHandle(part);
      const file = await (await into.getFileHandle(name)).getFile();
      if (file.size !== bytes.length) throw new Error('write');
    }
  }

  // The folder is remembered in this browser, so the next update doesn't ask for it again.
  const remembered = (() => {
    const open = () => new Promise((yes, no) => {
      const r = indexedDB.open('fle-update', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => yes(r.result);
      r.onerror = () => no(r.error);
    });
    const run = async (mode, f) => {
      const db = await open();
      return new Promise((yes, no) => {
        const r = f(db.transaction('kv', mode).objectStore('kv'));
        r.onsuccess = () => yes(r.result);
        r.onerror = () => no(r.error);
      });
    };
    return {
      get: () => run('readonly', (s) => s.get('folder')).catch(() => null),
      set: (dir) => run('readwrite', (s) => s.put(dir, 'folder')).catch(() => null),
      clear: () => run('readwrite', (s) => s.delete('folder')).catch(() => null),
    };
  })();

  // ---------- after writing ----------
  const running = () => root.getAttribute('data-flx-version'); // FLE 1.6.1+ on this page says which it is
  // 1.6.1.1 is a corrected 1.6.1: people see "1.6.1", the fourth number only tells the two apart.
  const shown = (version) => String(version || '').split('.').slice(0, 3).join('.');
  function done() {
    session.set('fle-waiting', null);
    panel('good', `FLE ${shown(latest.version)} is on`, p('Refresh the CRM and the other tabs you have open, and you’re set.'));
  }
  // Opened by "Update now" in the CRM (or the bar's "Get it"): ".../chrome/#now". It does it by itself when the
  // browser already lets this page save in the FLE folder ("Allow on every visit"); else it needs one press.
  const byItself = location.hash === '#now';
  const tellFle = (what) => document.dispatchEvent(new Event(`flx-update-${what}`)); // FLE 1.6.2+ (fle-update-page.js)
  let restarting = false;
  async function folderState() {
    const dir = await remembered.get();
    if (!dir || !dir.queryPermission) return 'none';
    const state = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
    return state === 'granted' && !(await fleIn(dir)) ? 'none' : state;
  }
  function pressOnce(title) {
    panel('', title || 'Press Update FLE', p('Chrome then asks if this page may edit your FLE folder. Allow it, and choose ', say('Allow on every visit'), ' when it offers that. After that, FLE updates with one press in the CRM.'));
  }
  function askRestart() {
    return new Promise((yes) => {
      const timer = setTimeout(() => yes('failed'), 4000);
      document.addEventListener('flx-apply-answer', () => {
        clearTimeout(timer);
        yes(root.getAttribute('data-flx-apply'));
      }, { once: true });
      document.dispatchEvent(new Event('flx-apply-update'));
    });
  }
  const pageOf = () => (/\bEdg\//.test(navigator.userAgent) ? 'edge://extensions' : navigator.brave ? 'brave://extensions' : 'chrome://extensions');
  function lastStep() {
    session.set('fle-waiting', 'reload');
    panel('', 'Almost done: turn it on',
      steps(
        ['Open ', el('code', { textContent: pageOf() }), ' in a new tab ', copyButton(pageOf())],
        ['On FLE, press ', say('⟳'), '. Then come back here.'],
      ),
      p('From this version on, FLE does this step by itself.'));
  }
  function firstSteps(folder, parent) {
    session.set('fle-waiting', 'install');
    panel('', 'Almost done: add it to your browser',
      steps(
        ['Open ', el('code', { textContent: pageOf() }), ' in a new tab ', copyButton(pageOf())],
        ['Turn on ', say('Developer mode'), ' at the top right.'],
        ['Press ', say('Load unpacked'), ' and choose the folder ', say(folder), parent ? ` inside ${parent}` : '', '.'],
      ),
      p('Then open the CRM and sign in to FLE with your flyluxury.com account. Keep the folder: your browser runs FLE from it.'));
  }

  // ---------- the buttons ----------
  let busy = false;
  async function go(install) {
    if (busy) return;
    busy = true;
    $('update').disabled = true;
    const label = $('updateText');
    try {
      let dir = install ? null : await remembered.get();
      if (dir) {
        const ask = () => dir.requestPermission({ mode: 'readwrite' }).catch((e) => (e && e.name === 'SecurityError' ? 'prompt' : 'denied'));
        let allowed = await ask();
        // Chrome can ask in two steps (see the files, then save in them), or its question was closed: not a no.
        if (allowed === 'prompt') allowed = await ask();
        if (allowed === 'prompt') {
          pressOnce('Press Update FLE once more');
          return;
        }
        if (allowed !== 'granted' || !(await fleIn(dir))) { // said no, or the folder moved: choose it again
          await remembered.clear();
          dir = null;
        }
      }
      let parent = '';
      let fresh = false;
      if (!dir) {
        const picked = await window.showDirectoryPicker({ id: 'fle', mode: 'readwrite', startIn: 'documents' });
        dir = await findFle(picked);
        if (!dir && install) {
          let empty = true;
          for await (const entry of picked.values()) if (!entry.name.startsWith('.')) { empty = false; break; }
          fresh = true;
          dir = empty ? picked : await picked.getDirectoryHandle('FLE', { create: true });
          parent = empty ? '' : picked.name;
        }
        if (!dir) {
          panel('bad', 'That folder isn’t FLE', p('Choose the folder Chrome runs FLE from. “Which folder is my FLE folder?” below shows where to find it.'));
          return;
        }
      }
      label.textContent = 'Updating…';
      await write(dir, await getFiles());
      await remembered.set(dir);
      if (fresh) {
        firstSteps(dir.name, parent);
        return;
      }
      if (running() && running() !== latest.version) {
        const answer = await askRestart();
        if (answer === 'restarting') {
          session.set('fle-waiting', 'auto');
          restarting = true;
          label.textContent = 'Restarting FLE…';
          setTimeout(() => location.reload(), 2500);
          return;
        }
        if (answer === 'same') {
          await remembered.clear();
          panel('bad', 'Chrome runs FLE from another folder', p('The folder you chose is updated, but it isn’t the one in use. “Which folder is my FLE folder?” below shows the right one. Then press Update FLE again.'));
          return;
        }
      }
      if (running() === latest.version) done();
      else lastStep();
    } catch (error) {
      if (error && error.name === 'AbortError') return; // closed the folder window
      if (error && error.name === 'SecurityError') { // the browser wants a new press before it opens the folder window
        panel('', 'Press Update FLE once more', p('Then choose your FLE folder.'));
        return;
      }
      const text = {
        download: 'The new files didn’t load. Check your internet connection and try again.',
        fingerprint: 'The new files didn’t arrive complete. Refresh this page and try again.',
      }[error && error.message];
      panel('bad', 'That didn’t work', p(text || 'Your browser didn’t let this page save the files. Try again and choose Allow (or Save changes) when it asks.'));
    } finally {
      busy = false;
      $('update').disabled = false;
      if (label.textContent === 'Updating…') label.textContent = 'Update FLE';
      if (byItself && !restarting) tellFle('press'); // what it says is worth seeing
    }
  }

  // ---------- start ----------
  async function start() {
    const ua = navigator.userAgent;
    const link = 'https://ikimruder.github.io/fle-firefox/chrome/';
    latest = await fetch('latest.json', { cache: 'no-store' }).then((r) => r.json());
    for (const id of ['ver', 'ver2']) $(id).textContent = shown(latest.version);
    $('news').replaceChildren(...latest.news.map((t) => el('li', { textContent: t })));
    if (/firefox|fxios/i.test(ua)) {
      panel('', 'You’re in Firefox', p('Firefox has its own FLE, and it updates by itself.'), el('a', { href: '../', textContent: 'FLE for Firefox' }));
      return;
    }
    if (/android|iphone|ipad|mobile/i.test(ua)) {
      panel('', 'Open this on your computer', p('FLE works in Chrome on a computer.'));
      return;
    }
    if (!window.showDirectoryPicker) {
      if (navigator.brave) {
        panel('', 'Brave needs one setting first',
          steps(
            ['Open ', el('code', { textContent: 'brave://flags' }), ' ', copyButton('brave://flags/#file-system-access-api'), ' and search for ', say('File System Access API'), '.'],
            ['Set it to ', say('Enabled'), ' and press ', say('Relaunch'), '. Then open this page again.'],
          ),
          p('It’s needed once. Brave keeps websites from saving into folders until this is on.'));
      } else {
        panel('', 'Open this page in Chrome', p('This browser can’t update FLE. Open this address in Chrome: ', copyButton(link)));
      }
      return;
    }
    $('ready').hidden = false;
    const mine = running();
    const waiting = session.get('fle-waiting');
    if (mine) $('mine').textContent = mine === latest.version ? ' (you have it)' : shown(mine) === shown(latest.version) ? ' (yours is missing the latest fixes)' : ` (you have ${shown(mine)})`;
    if (mine === latest.version) {
      if (waiting) done();
      else $('updateText').textContent = 'Update again';
    } else if (waiting === 'reload' || waiting === 'auto') {
      lastStep();
    } else if (waiting === 'install') {
      firstSteps('FLE', '');
    }
    const folder = mine === latest.version ? '' : await folderState();
    if (folder === 'prompt' && !waiting) pressOnce();
    getFiles().catch(() => null); // ready by the time the folder is chosen
    $('update').addEventListener('click', () => go(false));
    $('install').addEventListener('click', () => go(true));
    // Back from chrome://extensions: is it on now?
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !busy && session.get('fle-waiting')) location.reload();
    });
    if (!byItself) return;
    if (mine === latest.version) tellFle('done');
    else if (mine && !waiting && folder === 'granted') go(false);
    else tellFle('press');
  }
  start().catch(() => panel('bad', 'This page didn’t load', p('Refresh it. If it stays like this, tell Evan.')));
})();
