// Owner page (evan@flyluxury.com only): builds the control file every FLE 1.5+ reads from
// Evan's GitHub page (turn FLE off, block accounts, set the oldest allowed / newest version).
// FLE never holds a GitHub key: Evan copies the result and commits it himself, so being able to
// open this page gives no power on its own.
(() => {
  'use strict';
  const ADMIN = 'evan@flyluxury.com';
  const CONTROL_URL = 'https://ikimruder.github.io/fle-firefox/control.json';
  const EDIT_URL = 'https://github.com/ikimruder/fle-firefox/edit/main/control.json';
  const NEW_URL = 'https://github.com/ikimruder/fle-firefox/new/main?filename=control.json';
  const $ = (id) => document.getElementById(id);
  const VERSION = /^\d+(\.\d+){0,3}$/;
  let exists = false;

  const lines = (text) => text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

  function build() {
    const data = {};
    if ($('off').checked) data.off = true;
    const message = $('message').value.trim();
    if (message) data.message = message;
    const blocked = [...new Set(lines($('blocked').value))];
    if (blocked.length) data.blockedEmails = blocked;
    for (const [key, latest, min, url] of [['chrome', 'cLatest', 'cMin', 'cUrl'], ['firefox', 'fLatest', 'fMin', 'fUrl']]) {
      const part = {};
      const l = $(latest).value.trim();
      const m = $(min).value.trim();
      const u = $(url).value.trim();
      if (l) part.latest = l;
      if (m) part.minVersion = m;
      if (u) part.url = u;
      if (Object.keys(part).length) data[key] = part;
    }
    return data;
  }

  function problems(data) {
    const out = [];
    for (const key of ['chrome', 'firefox']) {
      const part = data[key] || {};
      for (const field of ['latest', 'minVersion']) {
        if (part[field] && !VERSION.test(part[field])) out.push(`${key} ${field === 'latest' ? 'newest' : 'oldest allowed'} version "${part[field]}" isn't a version number`);
      }
      if (part.url && !/^https:\/\//.test(part.url)) out.push(`${key} download link should start with https://`);
    }
    for (const email of data.blockedEmails || []) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) out.push(`"${email}" isn't an email`);
      if (email === ADMIN) out.push('you can’t block your own account');
    }
    return out;
  }

  function render() {
    const data = build();
    document.body.dataset.off = data.off ? '1' : '';
    const issues = problems(data);
    $('preview').textContent = JSON.stringify(data, null, 2);
    $('copy').disabled = issues.length > 0;
    $('status').textContent = issues.length ? `Fix first: ${issues.join('; ')}.` : '';
    $('status').style.color = issues.length ? 'var(--danger)' : '';
  }

  function fill(data) {
    $('off').checked = Boolean(data.off);
    $('message').value = data.message || '';
    $('blocked').value = (data.blockedEmails || []).join('\n');
    const c = data.chrome || {};
    const f = data.firefox || {};
    $('cLatest').value = c.latest || '';
    $('cMin').value = c.minVersion || '';
    $('cUrl').value = c.url || '';
    $('fLatest').value = f.latest || '';
    $('fMin').value = f.minVersion || '';
    $('fUrl').value = f.url || '';
  }

  async function loadLive() {
    const live = $('live');
    try {
      const response = await fetch(`${CONTROL_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (response.status === 404) {
        exists = false;
        live.className = 'warn';
        live.textContent = 'No control file on your GitHub page yet. Every FLE keeps running as normal until you publish one.';
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      exists = true;
      fill(data);
      const bits = [];
      bits.push(data.off ? 'FLE is OFF for everyone' : 'FLE is on');
      if ((data.blockedEmails || []).length) bits.push(`${data.blockedEmails.length} blocked account${data.blockedEmails.length === 1 ? '' : 's'}`);
      if (data.chrome && data.chrome.minVersion) bits.push(`Chrome oldest allowed ${data.chrome.minVersion}`);
      if (data.chrome && data.chrome.latest) bits.push(`Chrome newest ${data.chrome.latest}`);
      live.className = data.off ? 'warn' : 'ok';
      live.textContent = `${bits.join(' · ')}. Edit below and publish to change it.`;
    } catch (_error) {
      live.className = 'warn';
      live.textContent = 'Couldn’t reach your GitHub page right now. You can still build a new file below.';
    }
    render();
  }

  function copy(text) {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.append(box);
    box.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_error) {
      ok = false;
    }
    box.remove();
    return ok;
  }

  const PAGE = `
  <header>
    <img src="icons/icon48.png" alt="">
    <h1>Admin access</h1>
  </header>
  <p class="intro">Control every copy of FLE 1.5 and later from here. You set it up, copy the result, and paste it into your GitHub page. Each FLE checks that page every few hours.</p>

  <div id="panel">
    <div class="card">
      <h2>What's live now</h2>
      <div id="live">Checking your GitHub page…</div>
    </div>

    <div class="card">
      <h2>Everyone</h2>
      <label class="switch"><input type="checkbox" id="off"> Turn FLE off for everyone</label>
      <div class="off-note">Every copy of FLE 1.5+ stops within a few hours and shows your message.</div>
      <label class="field" for="message">Message people see when it's off</label>
      <input type="text" id="message" placeholder="FLE is paused for now. Ask Evan.">
    </div>

    <div class="card">
      <h2>Block accounts</h2>
      <label class="field" for="blocked">Fly Luxury emails to turn FLE off for (one per line)</label>
      <textarea id="blocked" placeholder="name@flyluxury.com"></textarea>
      <p class="hint">FLE stops for just these people, on any computer they sign in on.</p>
    </div>

    <div class="card">
      <h2>Chrome</h2>
      <div class="row">
        <div><label class="field" for="cLatest">Newest version</label><input type="text" id="cLatest" placeholder="1.5"></div>
        <div><label class="field" for="cMin">Oldest version still allowed</label><input type="text" id="cMin" placeholder="1.5"></div>
      </div>
      <label class="field" for="cUrl">Download link for the newest version (optional)</label>
      <input type="text" id="cUrl" placeholder="https://…">
      <p class="hint">Older than "oldest allowed": FLE stops and asks for the new one. Older than "newest": a small "FLE x is out" bar shows.</p>
    </div>

    <div class="card">
      <h2>Firefox</h2>
      <div class="row">
        <div><label class="field" for="fLatest">Newest version</label><input type="text" id="fLatest" placeholder="1.5.0"></div>
        <div><label class="field" for="fMin">Oldest version still allowed</label><input type="text" id="fMin" placeholder="1.5.0"></div>
      </div>
      <label class="field" for="fUrl">Download link (optional)</label>
      <input type="text" id="fUrl" placeholder="https://ikimruder.github.io/fle-firefox/FLE-for-Firefox.xpi">
    </div>

    <div class="card">
      <h2>Publish</h2>
      <pre id="preview"></pre>
      <div class="actions" style="margin-top:12px">
        <button type="button" id="copy">Copy</button>
        <button type="button" class="quiet" id="github">Open GitHub to paste ›</button>
        <span id="status"></span>
      </div>
      <ol class="hint" style="margin-top:12px">
        <li>Click <b>Copy</b>.</li>
        <li>Click <b>Open GitHub to paste</b>. Select everything in the file, paste, then <b>Commit changes</b>.</li>
        <li>Every FLE picks it up within a few hours (or right away after a reload).</li>
      </ol>
    </div>
  </div>
`;

  function start() {
    document.querySelector('main').innerHTML = PAGE;
    for (const id of ['off', 'message', 'blocked', 'cLatest', 'cMin', 'cUrl', 'fLatest', 'fMin', 'fUrl']) {
      $(id).addEventListener('input', render);
      $(id).addEventListener('change', render);
    }
    $('copy').addEventListener('click', () => {
      const ok = copy(JSON.stringify(build(), null, 2));
      $('status').style.color = '';
      $('status').textContent = ok ? 'Copied. Now open GitHub and paste it.' : 'Couldn’t copy. Select the text above and copy it.';
    });
    $('github').addEventListener('click', () => window.open(exists ? EDIT_URL : NEW_URL, '_blank'));
    render();
    loadLive();
  }

  chrome.storage.local.get('flxFleAccount', (stored) => {
    const account = stored && stored.flxFleAccount;
    const isAdmin = Boolean(account && String(account.email || '').toLowerCase() === ADMIN);
    if (!isAdmin) return; // anyone else: an empty, untitled page
    document.title = 'FLE · Admin access';
    document.body.dataset.ok = '1';
    start();
  });
})();
