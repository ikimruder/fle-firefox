// Blast email page: the leads in your blast list, one email template, a preview of every email
// (filled in for each lead), and Send. Sending is done by FLE's background (blast-background.js),
// so it carries on if you close this page.
(() => {
  'use strict';
  const T = globalThis.FlTextTemplatesCore;
  const E = globalThis.FlEmailTemplatesCore;
  const B = globalThis.FlBlastCore;
  const AIRPORTS = globalThis.FlyAirports || {};
  const LABELS = Object.fromEntries(T.BLANKS.map((blank) => [blank.key, blank.label]));
  const CHUNK = 10;
  const $ = (id) => document.getElementById(id);

  const state = {
    list: [],
    details: new Map(), // number -> lead details, or { error }
    loading: false,
    crmError: '',
    templates: [],
    templateId: '',
    mine: T.mineFrom(null, null), // your name, phone and email
    signature: '',
    log: {},
    noEmail: {}, // "Do not email": { <email>: { name, lead, at } }
    account: null,
    sentToday: 0,
    cap: B.DAILY_CAP,
    job: null,
    include: new Map(), // number -> true / false you chose
    edits: new Map(), // number -> { subject, html } you changed
    open: new Set(), // rows showing their email
  };

  // ---------- helpers ----------
  function element(tag, props, children) {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    for (const child of children || []) if (child != null) node.append(child);
    return node;
  }

  function icon(d) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }
  const ICON_MORE = 'M7 10l5 5 5-5z';
  const ICON_REMOVE = 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';

  const ICON_STOP = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9C4.63 15.55 4 13.85 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1C19.37 8.45 20 10.15 20 12c0 4.42-3.58 8-8 8z';

  const send = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (reply) => resolve(chrome.runtime.lastError ? { ok: false, reason: chrome.runtime.lastError.message } : reply || { ok: false }));
      } catch (error) {
        resolve({ ok: false, reason: String(error) });
      }
    });

  const template = () => state.templates.find((t) => t.id === state.templateId) || null;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

  // ---------- every lead's email and notes ----------
  function rowFor(entry, seenAddresses) {
    const lead = state.details.get(entry.number);
    const row = { entry, lead, flags: [], addresses: [], filled: null, canSend: false, include: false };
    if (!lead) {
      row.flags.push({ text: state.loading ? 'Loading…' : 'Not loaded', kind: 'ok' });
      return row;
    }
    if (lead.error) {
      row.flags.push({ text: lead.error === 'not-found' ? 'Not found in the CRM' : lead.error === 'not-yours' ? 'You can’t open this lead' : 'Couldn’t load it', kind: 'block' });
      return row;
    }
    row.addresses = B.addressesOf(lead);
    const t = template();
    if (t) {
      const values = B.valuesFromLead(lead, state.mine, AIRPORTS);
      row.filled = E.fillEmail(t, values);
    }
    if (!row.addresses.length) row.flags.push({ text: 'No email address', kind: 'block' });
    row.stopped = B.noEmailHit(state.noEmail, row.addresses);
    if (row.stopped) row.flags.push({ text: 'Do not email', kind: 'block' });
    row.canSend = Boolean(row.addresses.length && t && !row.stopped);
    const warn = [];
    if (B.CLOSED_STATUS[lead.statusId]) warn.push(B.CLOSED_STATUS[lead.statusId]);
    if (row.filled) {
      const missing = row.filled.missing.filter((key) => !T.isMine(key));
      if (missing.length) warn.push(`No ${missing.map((key) => (LABELS[key] || key).toLowerCase()).join(', ')}`);
    }
    const got = (state.log[entry.number] || []).filter((sent) => t && sent.template === t.id).pop();
    if (got) warn.push(`Got this on ${E.formatWhen(got.at)}`);
    // Already blasted today with another template: left out until you tick it.
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const today = (state.log[entry.number] || []).filter((sent) => sent.at >= startOfDay.getTime() && (!t || sent.template !== t.id)).pop();
    if (today) warn.push(`Emailed today (“${today.name || 'another template'}”)`);
    const main = (row.addresses[0] || '').toLowerCase();
    if (main && seenAddresses.has(main)) warn.push(`Same email as lead ${seenAddresses.get(main)}`);
    if (main && !seenAddresses.has(main)) seenAddresses.set(main, entry.number);
    for (const text of warn) row.flags.push({ text, kind: 'warn' });
    const byDefault = row.canSend && !warn.length;
    row.include = row.canSend && (state.include.has(entry.number) ? state.include.get(entry.number) : byDefault);
    return row;
  }

  function rows() {
    const seen = new Map();
    return state.list.map((entry) => rowFor(entry, seen));
  }

  // The email as it will be sent (your edits, then your signature).
  function emailOf(row) {
    const edit = state.edits.get(row.entry.number);
    const subject = edit ? edit.subject : row.filled.subject;
    let html = edit ? edit.html : E.sanitize(row.filled.html);
    if ($('useSig').checked && state.signature) html = `${html}<br><br>${state.signature}`;
    return { subject, html, text: E.htmlToText(html) };
  }

  // ---------- drawing ----------
  function renderTemplates() {
    const select = $('template');
    select.textContent = '';
    const usable = state.templates.filter((t) => E.hasContent(t));
    $('noTemplates').hidden = usable.length > 0;
    if (!usable.length) {
      select.append(element('option', { value: '', textContent: 'No email templates yet' }));
      select.disabled = true;
      state.templateId = '';
      return;
    }
    select.disabled = false;
    for (const t of usable) select.append(element('option', { value: t.id, textContent: t.name.trim() || t.subject || 'Untitled email' }));
    if (!usable.some((t) => t.id === state.templateId)) state.templateId = usable[0].id;
    select.value = state.templateId;
  }

  function renderSignature() {
    const box = $('useSig');
    box.disabled = !state.signature;
    if (!state.signature) box.checked = false;
    $('sigNote').textContent = state.signature
      ? 'Gmail only adds your signature to emails written in Gmail, so FLE adds the one saved on the Templates page.'
      : 'No signature saved yet. Paste yours on the Templates page (Emails tab) to add it to blasts.';
  }

  function renderGmail() {
    const on = Boolean(state.account && state.account.email);
    $('gmailOff').hidden = on;
    $('gmailOn').hidden = !on;
    if (on) $('who').textContent = state.account.email;
    $('today').textContent = `· ${state.sentToday} of ${state.cap} sent today`;
  }

  function renderRows() {
    const tbody = $('rows');
    tbody.textContent = '';
    const all = rows();
    $('leadsTitle').textContent = `Leads (${state.list.length})`;
    if (!state.list.length) {
      tbody.append(element('tr', {}, [element('td', { colSpan: 6, className: 'empty', textContent: 'Your blast list is empty. On the CRM’s leads list, tick the leads you want, then come back here.' })]));
    }
    for (const row of all) {
      const number = row.entry.number;
      const tr = element('tr', { className: row.include ? '' : 'off' });
      const box = element('input', { type: 'checkbox', checked: row.include, disabled: !row.canSend });
      box.setAttribute('aria-label', `Send to ${row.entry.name || number}`);
      box.addEventListener('change', () => {
        state.include.set(number, box.checked);
        renderRows();
      });
      const name = (row.lead && !row.lead.error && T.properName(row.lead.name)) || row.entry.name || 'Lead';
      const leadCell = element('td', {}, [
        element('div', { className: 'lname', textContent: name }),
        element('div', { className: 'lnum' }, [element('a', { href: `https://crm.flyluxury.com/leads/${number}`, target: '_blank', textContent: `#${number}` })]),
      ]);
      const to = element('td', { textContent: row.addresses[0] || '—' });
      if (row.addresses.length > 1) to.title = `Also on the lead: ${row.addresses.slice(1).join(', ')}`;
      const subject = element('td', { className: 'subj' });
      if (row.filled) {
        subject.textContent = state.edits.has(number) ? state.edits.get(number).subject : row.filled.subject;
        if (state.edits.has(number)) subject.append(' ', element('span', { className: 'edited', textContent: '(edited)' }));
      }
      const flags = element('td', {}, row.flags.map((flag) => element('span', { className: `flag${flag.kind === 'block' ? ' block' : flag.kind === 'ok' ? ' ok' : ''}`, textContent: flag.text })));
      const more = element('button', { type: 'button', className: 'icon more', title: 'See and edit this email', disabled: !row.filled || !row.canSend }, [icon(ICON_MORE)]);
      more.setAttribute('aria-expanded', String(state.open.has(number)));
      more.addEventListener('click', () => {
        if (state.open.has(number)) state.open.delete(number);
        else state.open.add(number);
        fresh = number;
        const M = globalThis.FlyMotion; // fle-motion.js
        const rows = () => new Map([...document.querySelectorAll('tr[data-number]')].map((row) => [row.dataset.number, row]));
        if (M) M.flip(rows, renderRows);
        else renderRows();
        fresh = '';
      });
      const remove = element('button', { type: 'button', className: 'icon', title: 'Take out of the blast list' }, [icon(ICON_REMOVE)]);
      remove.setAttribute('aria-label', `Take ${name} out of the blast list`);
      remove.addEventListener('click', () => B.removeFromList([number]));
      const stop = element('button', { type: 'button', className: `icon${row.stopped ? ' stop' : ''}`, disabled: !row.addresses.length }, [icon(ICON_STOP)]);
      stop.title = row.stopped ? 'On your Do not email list. Click to allow blasts again' : 'Do not email: never send this person a blast';
      stop.setAttribute('aria-label', row.stopped ? `Allow blasts to ${name} again` : `Never send ${name} a blast`);
      stop.addEventListener('click', () => (row.stopped ? allowAgain(row.addresses.filter((a) => B.noEmailHit(state.noEmail, [a]))) : neverEmail(row.addresses, { name, lead: number })));
      tr.append(element('td', {}, [box]), leadCell, to, subject, flags, element('td', {}, [element('div', { className: 'acts' }, [more, stop, remove])]));
      tr.dataset.number = number;
      if (state.open.has(number) && row.filled && row.canSend) {
        tr.classList.add('open');
        const detail = detailRow(row);
        if (fresh === number) detail.classList.add('fresh');
        tbody.append(tr, detail);
      } else {
        tbody.append(tr);
      }
    }
    renderTotals(all);
  }

  // ---------- Do not email ----------
  async function neverEmail(addresses, about) {
    const added = await B.addNoEmail(addresses, about);
    if (added.length && globalThis.FlyUndo) globalThis.FlyUndo.show(`${(about && about.name) || added[0]} won’t get your blasts`, () => B.removeNoEmail(added));
    return added;
  }
  async function allowAgain(addresses) {
    const was = Object.fromEntries(addresses.map((a) => [a, state.noEmail[a.toLowerCase()]]));
    await B.removeNoEmail(addresses);
    if (globalThis.FlyUndo) globalThis.FlyUndo.show(`${addresses[0]} can get your blasts again`, () => B.addNoEmail(addresses, was[addresses[0]]));
  }
  function renderNoEmail() {
    const entries = Object.entries(state.noEmail).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    $('noEmailTitle').textContent = `Do not email${entries.length ? ` (${entries.length})` : ''}`;
    const list = $('noEmailList');
    list.textContent = '';
    for (const [email, item] of entries) {
      const again = element('button', { type: 'button', className: 'small', textContent: 'Allow again' });
      again.setAttribute('aria-label', `Allow blasts to ${email} again`);
      again.addEventListener('click', () => allowAgain([email]));
      const about = [item.name, item.lead && `#${item.lead}`, item.at && `added ${E.formatWhen(item.at)}`].filter(Boolean).join(' · ');
      list.append(element('div', { className: 'nitem' }, [element('span', { className: 'mail', textContent: email }), element('span', { className: 'faint', textContent: about }), again]));
    }
  }
  $('noEmailForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const typed = $('noEmailInput').value.split(/[\s,;<>]+/).filter((part) => part.includes('@'));
    const good = typed.filter((part) => B.EMAIL.test(part));
    const note = $('noEmailNote');
    if (!good.length) {
      note.textContent = 'Type an email address, like name@example.com.';
      return;
    }
    const added = await neverEmail(good, null);
    note.textContent = added.length ? '' : 'Already on the list.';
    $('noEmailInput').value = '';
  });

  let fresh = ''; // the email opened just now (it comes in; redrawing the list doesn't replay it)
  function detailRow(row) {
    const number = row.entry.number;
    const edit = state.edits.get(number);
    const subject = element('input', { type: 'text', value: edit ? edit.subject : row.filled.subject });
    subject.setAttribute('aria-label', 'Subject');
    const body = element('div', { className: 'email' });
    body.contentEditable = 'true';
    body.setAttribute('role', 'textbox');
    body.setAttribute('aria-multiline', 'true');
    body.setAttribute('aria-label', 'Message');
    body.innerHTML = edit ? edit.html : E.sanitize(row.filled.html);
    const save = () => {
      state.edits.set(number, { subject: subject.value.replace(/\s+/g, ' ').trim(), html: E.sanitize(body.innerHTML) });
    };
    subject.addEventListener('input', save);
    subject.addEventListener('change', renderRows);
    body.addEventListener('input', save);
    body.addEventListener('paste', (event) => {
      event.preventDefault();
      const html = event.clipboardData.getData('text/html');
      if (html) document.execCommand('insertHTML', false, E.sanitize(html));
      else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    });
    const undo = element('button', { type: 'button', className: 'small', textContent: 'Undo my changes', disabled: !edit });
    undo.addEventListener('click', () => {
      state.edits.delete(number);
      renderRows();
    });
    const sig = $('useSig').checked && state.signature ? element('div', { className: 'faint', textContent: '+ your signature' }) : null;
    const cell = element('td', { colSpan: 6 }, [
      element('div', { className: 'detail-grid' }, [
        element('div', { className: 'faint', textContent: `To: ${row.addresses[0]}. Changes here are for this lead only.` }),
        subject,
        body,
        sig,
        element('div', {}, [undo]),
      ]),
    ]);
    return element('tr', { className: 'detail' }, [cell]);
  }

  function renderTotals(all) {
    const going = all.filter((row) => row.include);
    const notes = all.filter((row) => row.flags.some((flag) => flag.kind === 'warn') && !row.include).length;
    const blocked = all.filter((row) => row.lead && !row.canSend).length;
    const parts = [`${going.length} will be sent`];
    if (notes) parts.push(`${notes} left out (see Notes; tick to include)`);
    if (blocked) parts.push(`${blocked} can’t be sent`);
    $('counts').textContent = state.list.length ? parts.join(' · ') : '';
    const sendable = all.filter((row) => row.canSend);
    $('all').checked = sendable.length > 0 && sendable.every((row) => row.include);
    $('all').indeterminate = going.length > 0 && going.length < sendable.length;

    const t = template();
    const left = state.cap - state.sentToday;
    const warnings = [];
    const mine = t ? T.mineMissing(E.fillEmail(t, state.mine).missing) : '';
    if (mine) warnings.push(`This template uses your ${mine}, which you haven’t added yet. Add ${/ and /.test(mine) ? 'them' : 'it'} on the Templates page.`);
    if (t) {
      const unknown = E.fillEmail(t, {}).unknown;
      if (unknown.length) warnings.push(`This template has blanks FLE doesn’t know: ${unknown.join(', ')}. Fix them on the Templates page.`);
    }
    $('globalWarn').hidden = !warnings.length;
    $('globalWarn').textContent = warnings.join(' ');

    const ready = going.length;
    $('readyText').textContent = ready ? `${plural(ready, 'email')} ready` : 'Nothing to send yet';
    const connected = Boolean(state.account && state.account.email);
    let note = '';
    if (!connected) note = 'Connect your Gmail first (top of the page).';
    else if (state.loading) note = 'Loading lead details…';
    else if (ready > left) note = `You can send ${Math.max(0, left)} more today (FLE’s limit is ${state.cap} a day).`;
    else note = `Sent one at a time, a few seconds apart: about ${Math.max(1, Math.round((ready * 7.5) / 60))} min. You can keep working.`;
    $('readyNote').textContent = note;
    const sendButton = $('send');
    sendButton.textContent = ready ? `Send ${plural(ready, 'email')}` : 'Send';
    sendButton.disabled = !ready || !connected || state.loading || ready > left || warnings.length > 0;
  }

  // ---------- the blast being sent ----------
  let ticker = null;
  function renderJob() {
    const job = state.job;
    const active = Boolean(job);
    $('job').hidden = !active;
    $('setupArea').hidden = active && (job.status === 'sending' || job.status === 'paused');
    $('sendbar').hidden = active && (job.status === 'sending' || job.status === 'paused');
    clearInterval(ticker);
    if (!active) return;
    const items = job.items;
    const count = (s) => items.filter((item) => item.state === s).length;
    const sent = count('sent');
    const failed = count('failed');
    const done = sent + failed + count('cancelled');
    $('bar').style.width = `${Math.round((done / items.length) * 100)}%`;
    const titles = { sending: `Sending “${job.templateName}”`, paused: 'Paused', done: 'Done', cancelled: 'Stopped' };
    $('jobTitle').textContent = titles[job.status] || 'Blast';
    $('pause').hidden = job.status !== 'sending';
    $('resume').hidden = job.status !== 'paused';
    $('cancel').hidden = job.status !== 'sending' && job.status !== 'paused';
    $('newBlast').hidden = job.status === 'sending' || job.status === 'paused';
    const line = () => {
      const parts = [`${sent} of ${items.length} sent`];
      if (failed) parts.push(`${failed} failed`);
      if (job.status === 'sending') {
        const wait = Math.max(0, Math.round(((job.nextAt || 0) - Date.now()) / 1000));
        parts.push(count('sending') ? 'sending now…' : wait ? `next in ${wait} s` : 'next one now');
        parts.push('you can close this page, it keeps going');
      }
      $('jobLine').textContent = parts.join(' · ');
    };
    line();
    if (job.status === 'sending') ticker = setInterval(line, 1000);
    const notes = {
      you: 'Paused. Press Resume to carry on.',
      signin: 'Google needs you to sign in again. Connect Gmail (top of the page), then press Resume.',
      'daily-cap': `You’ve sent ${state.cap} emails today, FLE’s daily limit. Press Resume tomorrow to send the rest.`,
      'gmail-limit': 'Gmail says you’ve reached its sending limit for now. Try Resume later.',
      locked: 'FLE was turned off, so the rest weren’t sent. Press Resume to carry on.',
    };
    $('jobNote').hidden = !(job.status === 'paused' && notes[job.note]);
    $('jobNote').textContent = notes[job.note] || '';
    if (job.status === 'paused' && job.note === 'signin') {
      $('setupArea').hidden = true;
    }
    const list = $('jobItems');
    list.textContent = '';
    const marks = { sent: '✓', failed: '✕', sending: '↻', waiting: '•', cancelled: '–' };
    for (const item of items) {
      const status = element('span', { className: `st ${item.state}`, textContent: marks[item.state] || '•' });
      status.title = item.state;
      const when = item.state === 'sent'
        ? `${E.formatWhen(item.sentAt)}${item.commented ? ' · comment added' : ' · no CRM comment'}`
        : item.state === 'waiting' ? 'waiting' : item.state === 'sending' ? 'sending…' : item.state === 'cancelled' ? 'not sent' : 'failed';
      const row = element('div', { className: 'jitem' }, [
        status,
        element('span', { textContent: `${item.name || 'Lead'} · #${item.number}` }),
        element('span', { className: 'muted', textContent: item.to.join(', ') }),
        element('span', { className: 'faint', textContent: when }),
      ]);
      if (item.error) row.append(element('span', { className: 'why', textContent: item.error }));
      list.append(row);
    }
  }

  // ---------- loading ----------
  async function loadDetails(force) {
    if (state.loading) return;
    const numbers = state.list.map((item) => item.number).filter((n) => force || !state.details.has(n));
    if (!numbers.length) return;
    state.loading = true;
    state.crmError = '';
    $('crmError').hidden = true;
    renderRows();
    for (let i = 0; i < numbers.length; i += CHUNK) {
      const part = numbers.slice(i, i + CHUNK);
      $('counts').textContent = `Loading lead details… ${Math.min(i, numbers.length)} of ${numbers.length}`;
      const reply = await send({ type: 'flx-blast-details', numbers: part });
      if (!reply || !reply.ok) {
        state.crmError =
          reply && reply.reason === 'no-crm'
            ? 'FLE couldn’t read the leads from the CRM. Make sure you’re signed in to the CRM in this Chrome, then press Reload details.'
            : 'FLE couldn’t load some leads from the CRM. Press Reload details to try again.';
        break;
      }
      for (const lead of reply.leads) state.details.set(String(lead.number), lead);
      renderRows();
    }
    state.loading = false;
    $('crmError').hidden = !state.crmError;
    $('crmError').textContent = state.crmError;
    renderRows();
  }

  async function refreshGmail() {
    const reply = await send({ type: 'flx-gmail-status' });
    if (reply && reply.ok) {
      state.account = reply.account;
      state.sentToday = reply.sentToday;
      state.cap = reply.cap;
    }
    renderGmail();
  }

  async function load() {
    const [local, sync] = await Promise.all([
      chrome.storage.local.get(null),
      chrome.storage.sync.get([...T.MINE_STORES]).catch(() => ({})),
    ]);
    state.list = Array.isArray(local[B.STORAGE.list]) ? local[B.STORAGE.list] : [];
    state.log = local[B.STORAGE.log] || {};
    state.noEmail = local[B.STORAGE.noEmail] || {};
    state.signature = E.sanitize(local[B.STORAGE.signature] || '');
    state.job = local[B.STORAGE.job] || null;
    state.mine = T.mineFrom(sync, local[T.ACCOUNT]);
    const saved = await E.loadAll();
    state.templates = saved ? saved.items : [];
    try {
      state.templateId = localStorage.getItem('flxBlastTemplate') || '';
    } catch (_error) {
      state.templateId = '';
    }
    try {
      $('useSig').checked = localStorage.getItem('flxBlastSignature') !== 'off';
    } catch (_error) {
      $('useSig').checked = true;
    }
    renderTemplates();
    renderSignature();
    renderNoEmail();
    renderJob();
    renderRows();
    await refreshGmail();
    renderRows();
    loadDetails(false);
  }

  // ---------- actions ----------
  $('template').addEventListener('change', () => {
    state.templateId = $('template').value;
    state.include.clear();
    state.edits.clear();
    try {
      localStorage.setItem('flxBlastTemplate', state.templateId);
    } catch (_error) {
      // not remembered
    }
    renderRows();
  });
  $('useSig').addEventListener('change', () => {
    try {
      localStorage.setItem('flxBlastSignature', $('useSig').checked ? 'on' : 'off');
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
  $('clearList').addEventListener('click', () => {
    if (!state.list.length) return;
    if (window.confirm(`Take all ${state.list.length} leads out of your blast list?`)) B.clearList();
  });
  $('connect').addEventListener('click', async () => {
    $('gmailError').hidden = true;
    $('connect').disabled = true;
    const reply = await send({ type: 'flx-gmail-connect' });
    $('connect').disabled = false;
    if (!reply || !reply.ok) {
      const reason = String((reply && reply.reason) || '');
      $('gmailError').hidden = /closed|cancel/i.test(reason);
      $('gmailError').textContent = /org_internal|access_denied|admin_policy/i.test(reason)
        ? 'Google didn’t allow it. Make sure you pick your @flyluxury.com account.'
        : `Couldn’t connect to Gmail (${reason || 'unknown reason'}). Try again.`;
    }
    await refreshGmail();
    renderRows();
  });
  $('disconnect').addEventListener('click', async () => {
    if (!window.confirm('Disconnect Gmail? You can connect again any time.')) return;
    await send({ type: 'flx-gmail-disconnect' });
    await refreshGmail();
    renderRows();
  });
  $('send').addEventListener('click', async () => {
    const t = template();
    const going = rows().filter((row) => row.include);
    if (!t || !going.length) return;
    const from = state.account && state.account.email;
    if (!window.confirm(`Send “${t.name.trim() || 'this template'}” to ${plural(going.length, 'lead')} from ${from}?\n\nEach lead gets their own email. This can’t be undone.`)) return;
    const items = going.map((row) => Object.assign({ number: row.entry.number, leadId: row.lead.id, name: T.properName(row.lead.name), to: [row.addresses[0]] }, emailOf(row)));
    $('send').disabled = true;
    const reply = await send({ type: 'flx-blast-start', items, templateId: t.id, templateName: t.name.trim() || t.subject || 'Email', fromName: state.mine['my name'] });
    if (reply && reply.ok) {
      // your edits and choices were for this blast
      state.edits.clear();
      state.include.clear();
      state.open.clear();
    }
    if (!reply || !reply.ok) {
      window.alert(reply && reply.reason === 'busy' ? 'A blast is already being sent. Wait for it to finish (or cancel it) first.' : 'Couldn’t start sending. Refresh this page and try again.');
      renderRows();
    }
  });
  $('pause').addEventListener('click', () => send({ type: 'flx-blast-pause' }));
  $('resume').addEventListener('click', async () => {
    await refreshGmail();
    send({ type: 'flx-blast-resume' });
  });
  $('cancel').addEventListener('click', () => {
    if (window.confirm('Stop now? Emails already sent stay sent; the rest won’t go.')) send({ type: 'flx-blast-cancel' });
  });
  $('newBlast').addEventListener('click', async () => {
    await send({ type: 'flx-blast-dismiss' });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes[B.STORAGE.list]) {
        const list = changes[B.STORAGE.list].newValue;
        state.list = Array.isArray(list) ? list : [];
        for (const number of state.include.keys()) if (!state.list.some((item) => item.number === number)) state.include.delete(number);
        renderRows();
        loadDetails(false);
      }
      if (changes[B.STORAGE.log]) state.log = changes[B.STORAGE.log].newValue || {};
      if (changes[B.STORAGE.noEmail]) {
        state.noEmail = changes[B.STORAGE.noEmail].newValue || {};
        renderNoEmail();
        renderRows();
      }
      if (changes[B.STORAGE.job]) {
        const before = state.job;
        state.job = changes[B.STORAGE.job].newValue || null;
        renderJob();
        if (before && !state.job) renderRows();
      }
      if (changes[B.STORAGE.daily]) refreshGmail();
      if (changes[B.STORAGE.signature]) {
        state.signature = E.sanitize(changes[B.STORAGE.signature].newValue || '');
        renderSignature();
        renderRows();
      }
      if (changes[B.STORAGE.account]) refreshGmail().then(renderRows);
      if (Object.keys(changes).some((key) => key.startsWith(E.STORAGE.itemPrefix) || key === E.STORAGE.order)) {
        E.loadAll().then((saved) => {
          state.templates = saved ? saved.items : [];
          renderTemplates();
          renderRows();
        });
      }
    }
    if ((area === 'sync' && T.MINE_STORES.some((key) => changes[key])) || (area === 'local' && changes[T.ACCOUNT])) {
      T.loadMine().then((mine) => {
        state.mine = mine;
        renderRows();
      });
    }
  });

  load();
})();
