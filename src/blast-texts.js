// Blast texts page: the leads in your blast list, one text template filled in for each lead, then a
// guided send, one lead at a time. RingCentral shows one chat at a time, so FLE never opens several:
// "Open chat in RingCentral" opens this lead's chat with the message typed in (and copies it); you
// press Send in RingCentral, then "Sent, next" here, which adds a comment on the lead in the CRM and
// opens the next lead's chat. Both are real links you click (the way browsers reliably hand a link to
// an app). Same blast list as Blast email (ticks on the leads list / "Add to blast").
(() => {
  'use strict';
  const T = globalThis.FlTextTemplatesCore;
  const B = globalThis.FlBlastCore;
  const AIRPORTS = globalThis.FlyAirports || {};
  const LABELS = Object.fromEntries(T.BLANKS.map((blank) => [blank.key, blank.label]));
  const LOG_KEY = 'flxTextBlastLog'; // { <lead number>: [{ template, name, at }] }
  const CHUNK = 10;
  const $ = (id) => document.getElementById(id);

  const state = {
    list: [],
    details: new Map(),
    loading: false,
    templates: [],
    templateId: '',
    mine: T.mineFrom(null, null), // your name, phone and email
    log: {},
    include: new Map(),
    run: null, // { queue: [row], index, sent, skipped }
    done: new Set(), // texted this session
  };

  const element = (tag, props, children) => {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    for (const child of children || []) if (child != null) node.append(child);
    return node;
  };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;
  const send = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (reply) => resolve(chrome.runtime.lastError ? { ok: false } : reply || { ok: false }));
      } catch (_error) {
        resolve({ ok: false });
      }
    });
  const status = (text) => { $('status').textContent = text || ''; };
  const template = () => state.templates.find((t) => t.id === state.templateId) || null;

  // A number RingCentral understands: +<country><number>; 10-digit numbers are US.
  function dialable(raw) {
    const text = String(raw || '').trim();
    const digits = text.replace(/\D/g, '');
    if (digits.length < 7) return '';
    if (text.startsWith('+')) return `+${digits}`;
    if (digits.length === 10) return `+1${digits}`;
    return `+${digits}`;
  }

  // ---------- rows ----------
  function rowFor(entry, seen) {
    const lead = state.details.get(entry.number);
    const row = { entry, lead, flags: [], phone: '', text: '', canSend: false, include: false };
    if (!lead) {
      row.flags.push({ text: state.loading ? 'Loading…' : 'Not loaded', kind: 'ok' });
      return row;
    }
    if (lead.error) {
      row.flags.push({ text: lead.error === 'not-found' ? 'Not found in the CRM' : lead.error === 'not-yours' ? 'You can’t open this lead' : 'Couldn’t load it', kind: 'block' });
      return row;
    }
    row.phone = dialable((lead.phones || [])[0]);
    const t = template();
    const warn = [];
    if (t) {
      const filled = T.fill(t.body, B.valuesFromLead(lead, state.mine, AIRPORTS));
      row.text = filled.text.trim();
      const missing = filled.missing.filter((key) => !T.isMine(key));
      if (missing.length) warn.push(`No ${missing.map((key) => (LABELS[key] || key).toLowerCase()).join(', ')}`);
      const mine = T.mineMissing(filled.missing);
      if (mine) warn.push(`Your ${mine} ${/ and /.test(mine) ? 'aren’t' : 'isn’t'} set (Templates page)`);
    }
    if (!row.phone) row.flags.push({ text: 'No phone number', kind: 'block' });
    row.canSend = Boolean(row.phone && row.text);
    if (B.CLOSED_STATUS[lead.statusId]) warn.push(B.CLOSED_STATUS[lead.statusId]);
    const got = (state.log[entry.number] || []).filter((x) => t && x.template === t.id).pop();
    if (got) warn.push(`Texted this on ${new Date(got.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`);
    if (row.phone && seen.has(row.phone)) warn.push(`Same phone as lead ${seen.get(row.phone)}`);
    if (row.phone && !seen.has(row.phone)) seen.set(row.phone, entry.number);
    if (state.done.has(entry.number)) row.flags.push({ text: 'Texted ✓', kind: 'ok' });
    for (const text of warn) row.flags.push({ text, kind: 'warn' });
    const byDefault = row.canSend && !warn.length && !state.done.has(entry.number);
    row.include = row.canSend && (state.include.has(entry.number) ? state.include.get(entry.number) : byDefault);
    return row;
  }
  function rows() {
    const seen = new Map();
    return state.list.map((entry) => rowFor(entry, seen));
  }

  // ---------- drawing ----------
  function renderTemplates() {
    const select = $('template');
    select.textContent = '';
    $('noTemplates').hidden = state.templates.length > 0;
    select.disabled = !state.templates.length;
    if (!state.templates.length) {
      select.append(element('option', { value: '', textContent: 'No text templates yet' }));
      return;
    }
    for (const t of state.templates) select.append(element('option', { value: t.id, textContent: t.name.trim() || t.body.trim().slice(0, 40) }));
    if (!state.templates.some((t) => t.id === state.templateId)) state.templateId = state.templates[0].id;
    select.value = state.templateId;
  }

  function renderRows() {
    const all = rows();
    const body = $('rows');
    body.textContent = '';
    if (!all.length) body.append(element('tr', {}, [element('td', { colSpan: 5, className: 'muted', textContent: 'Your blast list is empty. Tick leads on the CRM’s leads list, or use “Add to blast” on a lead.' })]));
    for (const row of all) {
      const number = row.entry.number;
      const box = element('input', { type: 'checkbox', checked: row.include, disabled: !row.canSend || Boolean(state.run) });
      box.setAttribute('aria-label', `Include lead ${number}`);
      box.addEventListener('change', () => { state.include.set(number, box.checked); renderRows(); });
      const name = (row.lead && row.lead.name) || row.entry.name || '';
      const tr = element('tr', { className: state.done.has(number) ? 'done' : '' }, [
        element('td', {}, [box]),
        element('td', {}, [element('div', { textContent: name || `Lead ${number}` }), element('div', { className: 'faint', textContent: number })]),
        element('td', { textContent: row.phone || '—' }),
        element('td', { className: 'msg', textContent: row.text }),
        element('td', {}, row.flags.map((flag) => element('span', { className: `flag${flag.kind === 'block' ? ' block' : flag.kind === 'ok' ? ' ok' : ''}`, textContent: flag.text }))),
      ]);
      body.append(tr);
    }
    const ready = all.filter((row) => row.include).length;
    $('all').checked = all.some((row) => row.canSend) && all.filter((row) => row.canSend).every((row) => row.include);
    $('all').disabled = Boolean(state.run);
    $('counts').textContent = state.loading ? 'Loading lead details…' : `${plural(all.length, 'lead')} in your blast list`;
    $('readyText').textContent = state.run ? 'Texting…' : `${plural(ready, 'text')} ready`;
    $('start').disabled = !ready || Boolean(state.run);
  }

  const rcLink = (row) => `rcapp://r/sms?type=new&number=${encodeURIComponent(row.phone)}&content=${encodeURIComponent(row.text)}`;

  function renderStep() {
    const run = state.run;
    $('step').hidden = !run;
    if (!run) return;
    const row = run.queue[run.index];
    const after = run.queue[run.index + 1];
    $('stepCount').textContent = `Text ${run.index + 1} of ${run.queue.length}`;
    $('stepWho').textContent = `${(row.lead && row.lead.name) || `Lead ${row.entry.number}`} · ${row.phone}`;
    $('stepMsg').textContent = row.text;
    const open = $('open');
    open.href = rcLink(row);
    open.textContent = run.opened ? 'Open this chat again' : 'Open chat in RingCentral';
    open.classList.toggle('quiet', Boolean(run.opened));
    const next = $('sentNext');
    next.href = after ? rcLink(after) : '#';
    next.textContent = after ? 'Sent, next ›' : 'Sent, finish';
    next.classList.toggle('quiet', !run.opened);
  }

  // ---------- texting ----------
  // Copies right away (inside the click), before the browser hands the link to RingCentral.
  function copyNow(text) {
    const box = element('textarea', { value: text });
    box.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.append(box);
    box.select();
    try {
      document.execCommand('copy');
    } catch (_error) {
      // copying is only a backup
    }
    box.remove();
  }

  function finish(stopped) {
    const run = state.run;
    state.run = null;
    renderStep();
    renderRows();
    status(`${stopped ? 'Stopped. ' : 'Done. '}Texted ${plural(run.sent, 'lead')}${run.skipped ? `, skipped ${run.skipped}` : ''}.`);
  }

  // The link's own click opens the next chat, so the page changes only after it (a moment later).
  function advance() {
    const run = state.run;
    run.index += 1;
    run.opened = run.index < run.queue.length;
    setTimeout(() => {
      if (run.index >= run.queue.length) finish(false);
      else renderStep();
    }, 0);
  }

  async function recordSent(row) {
    const t = template();
    state.done.add(row.entry.number);
    const entry = { template: t ? t.id : '', name: t ? t.name : '', at: Date.now() };
    const stored = await chrome.storage.local.get(LOG_KEY).catch(() => ({}));
    const log = (stored && stored[LOG_KEY]) || {};
    log[row.entry.number] = (log[row.entry.number] || []).concat(entry).slice(-10);
    state.log = log;
    chrome.storage.local.set({ [LOG_KEY]: log }).catch(() => null);
    if (row.lead && row.lead.id) {
      send({ type: 'flx-blast-text-note', leadId: row.lead.id, note: `Text sent by FLE: “${(t && t.name) || 'text template'}” to ${row.phone}` }).then((reply) => {
        if (!reply || !reply.commented) status(`Couldn’t add the comment on lead ${row.entry.number} (is a CRM tab open?).`);
      });
    }
  }

  // ---------- loading ----------
  async function loadDetails(force) {
    if (state.loading) return;
    const numbers = state.list.map((item) => item.number).filter((n) => force || !state.details.has(n));
    if (!numbers.length) return renderRows();
    state.loading = true;
    $('crmError').hidden = true;
    renderRows();
    for (let i = 0; i < numbers.length; i += CHUNK) {
      const reply = await send({ type: 'flx-blast-details', numbers: numbers.slice(i, i + CHUNK) });
      if (!reply || !reply.ok) {
        $('crmError').hidden = false;
        $('crmError').textContent = 'FLE couldn’t read the leads from the CRM. Make sure a CRM tab is open and you’re signed in, then press Reload details.';
        break;
      }
      for (const lead of reply.leads) state.details.set(String(lead.number), lead);
      renderRows();
    }
    state.loading = false;
    renderRows();
  }

  async function load() {
    const [local, sync] = await Promise.all([chrome.storage.local.get([B.STORAGE.list, LOG_KEY, T.ACCOUNT]), chrome.storage.sync.get(null)]);
    state.list = Array.isArray(local[B.STORAGE.list]) ? local[B.STORAGE.list] : [];
    state.log = local[LOG_KEY] || {};
    state.mine = T.mineFrom(sync, local[T.ACCOUNT]);
    const order = Array.isArray(sync[T.STORAGE.order]) ? sync[T.STORAGE.order] : [];
    state.templates = order
      .map((id) => Object.assign({ id, name: '', body: '' }, sync[T.STORAGE.itemPrefix + id] || {}))
      .filter((t) => String(t.body || '').trim());
    try {
      state.templateId = localStorage.getItem('flxTextBlastTemplate') || '';
    } catch (_error) {
      state.templateId = '';
    }
    renderTemplates();
    renderRows();
    loadDetails(false);
  }

  // ---------- actions ----------
  $('template').addEventListener('change', () => {
    state.templateId = $('template').value;
    state.include.clear();
    try {
      localStorage.setItem('flxTextBlastTemplate', state.templateId);
    } catch (_error) {
      // not remembered
    }
    renderRows();
  });
  $('all').addEventListener('change', () => {
    for (const row of rows()) if (row.canSend) state.include.set(row.entry.number, $('all').checked);
    renderRows();
  });
  $('reload').addEventListener('click', () => loadDetails(true));
  $('start').addEventListener('click', () => {
    const queue = rows().filter((row) => row.include);
    if (!queue.length) return;
    state.run = { queue, index: 0, sent: 0, skipped: 0, opened: false };
    status('');
    renderRows();
    renderStep();
    $('open').focus();
  });
  $('open').addEventListener('click', (event) => {
    const run = state.run;
    if (!run) return event.preventDefault();
    copyNow(run.queue[run.index].text);
    if (!run.opened) {
      run.opened = true;
      setTimeout(renderStep, 0);
    }
  });
  $('sentNext').addEventListener('click', (event) => {
    const run = state.run;
    if (!run) return event.preventDefault();
    const row = run.queue[run.index];
    const after = run.queue[run.index + 1];
    run.sent += 1;
    recordSent(row);
    if (after) copyNow(after.text);
    else event.preventDefault();
    advance();
  });
  $('copyNum').addEventListener('click', () => {
    if (!state.run) return;
    copyNow(state.run.queue[state.run.index].phone);
    status('Number copied. Paste it in a new text in RingCentral, then paste the message.');
  });
  $('skip').addEventListener('click', () => {
    const run = state.run;
    if (!run) return;
    run.skipped += 1;
    run.index += 1;
    run.opened = false;
    if (run.index >= run.queue.length) finish(false);
    else renderStep();
  });
  $('stop').addEventListener('click', () => state.run && finish(true));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[B.STORAGE.list] && !state.run) {
      state.list = Array.isArray(changes[B.STORAGE.list].newValue) ? changes[B.STORAGE.list].newValue : [];
      loadDetails(false);
    }
  });

  load();
})();
