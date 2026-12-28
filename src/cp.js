// Light / dark like the CRM (fle-gate.js keeps the CRM's mode); the computer's setting until then.
(() => {
  const apply = (theme) => {
    if (theme === 'dark' || theme === 'light') document.documentElement.setAttribute('data-theme', theme);
  };
  try {
    apply(localStorage.getItem('flxCrmTheme'));
  } catch (_error) {
    // no page storage: the stored mode below still applies
  }
  try {
    chrome.storage.local.get('flxCrmTheme', (got) => {
      const theme = got && got.flxCrmTheme;
      apply(theme);
      try {
        if (theme) localStorage.setItem('flxCrmTheme', theme);
      } catch (_error) {
        // fine
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.flxCrmTheme) apply(changes.flxCrmTheme.newValue);
    });
  } catch (_error) {
    // FLE was updated: keep the current look
  }
})();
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
  const ROSTER = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
  let exists = false;
  let liveBlocked = new Set(); // blocked in the published file
  let peopleList = null; // from your Apps Script
  let problemList = null; // FLE 1.5.2+: problems FLE reported (null: the script is older and doesn't send them)

  const lines = (text) => text.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

  function build() {
    const data = {};
    if ($('off').checked) data.off = true;
    const message = $('message').value.trim();
    if (message) data.message = message;
    const blocked = [...new Set(lines($('blocked').value))];
    if (blocked.length) data.blockedEmails = blocked;
    for (const [key, latest, min, url, msg] of [['chrome', 'cLatest', 'cMin', 'cUrl', 'cMsg'], ['firefox', 'fLatest', 'fMin', 'fUrl', 'fMsg']]) {
      const part = {};
      const l = $(latest).value.trim();
      const m = $(min).value.trim();
      const u = $(url).value.trim();
      const t = $(msg).value.replace(/\s+/g, ' ').trim();
      if (l) part.latest = l;
      if (m) part.minVersion = m;
      if (u) part.url = u;
      if (t) part.updateText = t;
      if (Object.keys(part).length) data[key] = part;
    }
    const roster = $('roster').value.trim();
    if (roster) data.roster = roster;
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
      if (part.updateText && part.updateText.length > 200) out.push(`the ${key === 'chrome' ? 'Chrome' : 'Firefox'} update message is ${part.updateText.length} characters (200 at most)`);
    }
    for (const email of data.blockedEmails || []) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) out.push(`"${email}" isn't an email`);
      if (email === ADMIN) out.push('you can’t block your own account');
    }
    if (data.roster && !ROSTER.test(data.roster)) out.push('the People list address should look like https://script.google.com/macros/s/…/exec');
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
    $('cMsg').value = c.updateText || '';
    $('fLatest').value = f.latest || '';
    $('fMin').value = f.minVersion || '';
    $('fUrl').value = f.url || '';
    $('fMsg').value = f.updateText || '';
    $('roster').value = data.roster || '';
    liveBlocked = new Set((data.blockedEmails || []).map((e) => String(e).toLowerCase()));
  }

  // ---------- People: who uses FLE (each 1.5.2+ copy checks in about every hour; 1.5.1 once a day) ----------
  const olderThan = (a, b) => {
    const pa = String(a || '0').split('.').map(Number);
    const pb = String(b || '0').split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d < 0;
    }
    return false;
  };
  function ago(iso) {
    const ms = Date.now() - Date.parse(iso || '');
    if (!Number.isFinite(ms)) return '—';
    const min = Math.round(ms / 60000);
    if (min < 2) return 'just now';
    if (min < 60) return `${min} min ago`;
    const h = Math.round(min / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  function setBlocked(email, on) {
    const list = lines($('blocked').value).filter((e) => e !== email);
    if (on) list.push(email);
    $('blocked').value = [...new Set(list)].join('\n');
    render();
    renderPeople();
    $('peopleStatus').textContent = `${on ? 'Added to' : 'Taken off'} Block accounts. Copy and commit (below) to apply.`;
  }
  // Sorted by pressing a heading: Person A–Z, FLE newest version first, Last seen most recent first
  // (as it opens). Pressing the same heading again turns it round.
  const COLUMNS = [
    { key: 'person', name: 'Person', first: 'A to Z', second: 'Z to A' },
    { key: 'fle', name: 'FLE', first: 'newest version first', second: 'oldest version first' },
    { key: 'seen', name: 'Last seen', first: 'most recent first', second: 'longest ago first' },
  ];
  let sortBy = { key: 'seen', back: false };
  const nameOf = (p) => String(p.name || p.email || '').trim();
  const byPerson = (a, b) => nameOf(a).localeCompare(nameOf(b), 'en', { sensitivity: 'base' }) || String(a.email).localeCompare(String(b.email));
  const bySeen = (a, b) => (Date.parse(b.lastSeen) || 0) - (Date.parse(a.lastSeen) || 0);
  const byVersion = (a, b) => (olderThan(a.version, b.version) ? 1 : olderThan(b.version, a.version) ? -1 : 0);
  const SORTS = {
    person: byPerson,
    fle: byVersion,
    seen: bySeen,
  };
  function sorted(list) {
    const main = SORTS[sortBy.key];
    const way = sortBy.back ? -1 : 1;
    return list.slice().sort((a, b) => way * main(a, b) || bySeen(a, b) || byPerson(a, b));
  }
  function heading(col) {
    const on = sortBy.key === col.key;
    const th = el('th', null, 'sorts');
    th.scope = 'col';
    th.setAttribute('aria-sort', !on ? 'none' : (col.key === 'person') !== sortBy.back ? 'ascending' : 'descending');
    const button = el('button', null, on ? 'sort on' : 'sort');
    button.type = 'button';
    button.dataset.sort = col.key;
    button.title = `Sort: ${on && !sortBy.back ? col.second : col.first}`;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 12 14');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', !on ? 'M3 5l3-3 3 3M3 9l3 3 3-3' : sortBy.back ? 'M6 12V2M2.5 5.5L6 2l3.5 3.5' : 'M6 2v10M2.5 8.5L6 12l3.5-3.5');
    svg.append(path);
    button.append(svg, el('span', col.name));
    button.addEventListener('click', () => {
      sortBy = { key: col.key, back: on ? !sortBy.back : false };
      const rows = () => new Map([...$('people').querySelectorAll('tbody tr')].map((tr) => [tr.dataset.email, tr]));
      const M = globalThis.FlyMotion; // fle-motion.js: the rows slide to their new places
      if (M) M.flip(rows, renderPeople);
      else renderPeople();
      const again = $('people').querySelector(`[data-sort="${col.key}"]`);
      if (again) again.focus({ preventScroll: true });
    });
    th.append(button);
    return th;
  }
  function renderPeople() {
    const table = $('people');
    const note = $('peopleNote');
    if (!peopleList) return;
    const blocked = new Set(lines($('blocked').value));
    const newest = { chrome: $('cLatest').value.trim(), firefox: $('fLatest').value.trim() };
    const people = sorted(peopleList);
    const count = (b) => people.filter((p) => p.browser === b).length;
    const since = (p) => Date.now() - Date.parse(p.lastSeen || 0);
    const activeNow = people.filter((p) => since(p) <= 65 * 60000).length;
    const old = people.filter((p) => newest[p.browser] && olderThan(p.version, newest[p.browser])).length;
    note.className = 'hint';
    note.textContent = people.length
      ? `${people.length} ${people.length === 1 ? 'person' : 'people'} · ${activeNow} active in the last hour · Chrome ${count('chrome')} · Firefox ${count('firefox')}${old ? ` · ${old} on an old version` : ''}`
      : 'Nobody has checked in yet. Each FLE checks in within an hour of your control file having this address (or right after they sign in).';
    table.textContent = '';
    if (!people.length) return;
    const head = el('tr');
    for (const col of COLUMNS) head.append(heading(col));
    head.append(el('th', ''));
    table.append(el('thead'));
    table.firstChild.append(head);
    const body = el('tbody');
    for (const p of people) {
      const email = String(p.email || '').toLowerCase();
      const row = el('tr');
      row.dataset.email = email;
      const who = el('td');
      who.append(el('div', p.name || email.split('@')[0], 'who'), el('div', email, 'mail'));
      const fle = el('td');
      const browser = p.browser === 'firefox' ? 'Firefox' : p.browser === 'chrome' ? 'Chrome' : 'Other';
      fle.append(el('span', `${browser} ${p.version || '?'}`));
      if (newest[p.browser] && olderThan(p.version, newest[p.browser])) fle.append(el('span', 'old', 'tag old'));
      const theirs = (problemList || []).filter((x) => String(x.email).toLowerCase() === email);
      if (theirs.length) {
        const warn = el('span', `⚠ ${theirs.length}`, 'tag warn');
        warn.title = theirs.map((x) => `${x.site}: ${x.detail}`).join('\n');
        fle.append(warn);
      }
      // Active in the last hour (green), seen today, or not seen for 3+ days (faded). 1.5.1 copies check in once a day.
      const gone = since(p);
      const state = gone <= 65 * 60000 ? 'now' : gone <= 24 * 3600000 ? 'today' : gone > 3 * 86400000 ? 'away' : '';
      const seen = el('td', null, state === 'away' ? 'quiet-text' : '');
      if (state) seen.append(el('span', '', `seen-dot ${state}`));
      seen.append(document.createTextNode(state === 'now' ? 'Active now' : ago(p.lastSeen)));
      seen.title = `${p.lastSeen ? new Date(p.lastSeen).toLocaleString() : ''}${state === 'away' ? ' · not seen for 3+ days' : state === 'now' ? ' · checked in within the last hour' : ''}`;
      const act = el('td', null, 'act');
      if (email === ADMIN) act.append(el('span', 'you', 'tag'));
      else if (blocked.has(email)) {
        act.append(el('span', liveBlocked.has(email) ? 'Blocked' : 'Blocked (not published yet)', 'tag stop'));
        const undo = el('button', 'Unblock', 'quiet small');
        undo.type = 'button';
        undo.addEventListener('click', () => setBlocked(email, false));
        act.append(undo);
      } else {
        const x = el('button', '✕', 'x');
        x.type = 'button';
        x.title = `Block ${email}: adds them to Block accounts (then Copy and commit)`;
        x.setAttribute('aria-label', `Block ${email}`);
        x.addEventListener('click', () => setBlocked(email, true));
        act.append(x);
      }
      row.append(who, fle, seen, act);
      body.append(row);
    }
    table.append(body);
    renderProblems();
  }
  // Problems FLE reported in the last 14 days: a part that didn't start, or a page it couldn't read.
  function renderProblems() {
    const box = $('problems');
    box.textContent = '';
    if (problemList === null) {
      box.append(el('div', 'To see problems FLE runs into (FLE 1.5.2 and later), update your People script: paste the new FLE People Apps Script.gs, then Deploy → Manage deployments → ✏️ → Version: New version → Deploy.', 'hint'));
      return;
    }
    box.append(el('h3', `Problems · last 14 days${problemList.length ? ` (${problemList.length})` : ''}`));
    if (!problemList.length) {
      box.append(el('div', 'Nothing reported. Each FLE checks that its parts started on every site it works on, and reports what didn’t.', 'hint'));
      return;
    }
    const list = el('ul');
    for (const x of problemList) {
      const item = el('li');
      const browser = x.browser === 'firefox' ? 'Firefox' : x.browser === 'chrome' ? 'Chrome' : 'Other';
      item.append(el('div', `${x.site} · ${x.kind === 'page' ? 'couldn’t read the page' : 'part didn’t start'} · ${x.detail}`, 'what'));
      const times = Number(x.times) > 1 ? ` · ${x.times}×` : '';
      item.append(el('div', `${x.name || String(x.email).split('@')[0]} · ${browser} ${x.version}${times} · ${ago(x.lastSeen)}`, 'meta'));
      list.append(item);
    }
    box.append(list);
  }
  const PEOPLE_ERRORS = {
    'no-address': 'Paste your Apps Script address below, then Refresh.',
    'not-allowed': 'Only evan@flyluxury.com can see the list.',
    'not-signed-in': 'Sign in to FLE again (FLE menu), then Refresh.',
  };
  function loadPeople() {
    const note = $('peopleNote');
    note.className = 'hint';
    note.textContent = 'Loading…';
    try {
      chrome.runtime.sendMessage({ type: 'flx-people', url: $('roster').value.trim() }, (answer) => {
        void chrome.runtime.lastError;
        if (answer && answer.ok && Array.isArray(answer.people)) {
          peopleList = answer.people;
          problemList = Array.isArray(answer.problems) ? answer.problems : null;
          renderPeople();
          return;
        }
        peopleList = null;
        $('people').textContent = '';
        note.className = 'hint warn-text';
        note.textContent = PEOPLE_ERRORS[answer && answer.error] || 'Couldn’t reach the People list. Check the address below, then Refresh.';
      });
    } catch (_error) {
      note.textContent = 'FLE was updated: reload this page.';
    }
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
      // Filled from the copy this FLE read last, so publishing from here never drops your settings.
      const stored = await chrome.storage.local.get('flxControl').catch(() => ({}));
      const last = stored && stored.flxControl;
      live.className = 'warn';
      if (last && last.data && typeof last.data === 'object') {
        exists = true;
        fill(last.data);
        live.textContent = `Couldn’t reach your GitHub page right now. Below is what FLE read from it ${ago(new Date(last.at).toISOString())}.`;
      } else {
        live.textContent = 'Couldn’t reach your GitHub page right now, so the boxes below are empty. Don’t publish from here until it’s back (reload this page): it would clear your settings.';
      }
    }
    render();
    loadPeople();
  }
  // While this page is open: the People list again every hour (each FLE checks in about hourly).
  setInterval(() => { if ($('people')) loadPeople(); }, 60 * 60000);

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
      <h2>People <button type="button" class="quiet small" id="peopleRefresh">Refresh</button></h2>
      <div id="peopleNote" class="hint">Loading…</div>
      <table id="people"></table>
      <div id="problems"></div>
      <div id="peopleStatus" class="hint"></div>
      <label class="field" for="roster">People list address (your Apps Script)</label>
      <input type="text" id="roster" placeholder="https://script.google.com/macros/s/…/exec">
      <p class="hint">Saved in your control file: every FLE checks in there about every hour (1.5.1: once a day) with the person’s name, email, version and browser. The list refreshes itself every hour while this page is open. ✕ adds someone to Block accounts.</p>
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
      <input type="text" id="cUrl" placeholder="https://…/FLE.zip">
      <p class="hint">With a link, the message gets a <b>Get it</b> button. FLE 1.6 and later download the file in place, without showing the address. Older copies open the link in a tab, so its address can be seen.</p>
      <label class="field" for="cMsg">Update message (optional)</label>
      <input type="text" id="cMsg" maxlength="200" placeholder="FLE {version} is out. Ask Evan for it.">
      <p class="hint">Older than "oldest allowed": FLE stops and asks for the new one. Older than "newest": a small "FLE x is out" bar shows. Your message replaces the standard text in both (and in the FLE menu); {version} becomes the newest version. Empty: the standard text. Copies from before this option show the standard text.</p>
    </div>

    <div class="card">
      <h2>Firefox</h2>
      <div class="row">
        <div><label class="field" for="fLatest">Newest version</label><input type="text" id="fLatest" placeholder="1.5.0"></div>
        <div><label class="field" for="fMin">Oldest version still allowed</label><input type="text" id="fMin" placeholder="1.5.0"></div>
      </div>
      <label class="field" for="fUrl">Download link (optional)</label>
      <input type="text" id="fUrl" placeholder="https://ikimruder.github.io/fle-firefox/FLE-for-Firefox.xpi">
      <label class="field" for="fMsg">Update message (optional)</label>
      <input type="text" id="fMsg" maxlength="200" placeholder="FLE {version} is out. It updates by itself within a day.">
      <p class="hint">Same as Chrome's: replaces the standard update text; {version} becomes the newest version. Firefox 1.5.1 (already out) shows the standard text.</p>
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
    for (const id of ['off', 'message', 'blocked', 'cLatest', 'cMin', 'cUrl', 'cMsg', 'fLatest', 'fMin', 'fUrl', 'fMsg', 'roster']) {
      $(id).addEventListener('input', render);
      $(id).addEventListener('change', render);
    }
    for (const id of ['blocked', 'cLatest', 'fLatest']) $(id).addEventListener('input', renderPeople);
    $('peopleRefresh').addEventListener('click', loadPeople);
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
