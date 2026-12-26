// Lead page, Preview Email window: a "Custom templates" button under the title opens a menu of
// your email templates (FLE menu → Templates → Emails), filled in for this lead. Picking one shows
// it in the window like the CRM's own templates, and "Open in Gmail" starts a Gmail message with
// the To, Subject and message filled in (the CRM can only send its own templates). It's copied too,
// in case Gmail's message box stays empty. FLE remembers when each one was opened for the lead.
(() => {
  'use strict';
  if (globalThis.FlEmailTemplates) return;
  const T = globalThis.FlTextTemplatesCore;
  const E = globalThis.FlEmailTemplatesCore;
  if (!T || !E) return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('emails'); // fle-selfcheck.js

  const MODAL_ID = 'kt_modal_preview_email_templates';
  const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
  const LABELS = Object.fromEntries(T.BLANKS.map((blank) => [blank.key, blank.label]));
  const SCAN_DELAY_MS = 250;
  const GEAR = 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.48.48 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z';
  const MAIL = 'M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z';

  const state = {
    modal: null, // the Preview Email window
    watcher: null,
    menu: null,
    picked: null, // { template, filled } shown in the window right now
    item: null, // our entry at the top of the window's list
    stripped: null, // the CRM entry we took the highlight from
    values: null,
  };
  let scanTimer = null;

  // ---------- helpers ----------
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function svg(d, size) {
    const box = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    box.setAttribute('viewBox', '0 0 24 24');
    box.setAttribute('width', String(size || 16));
    box.setAttribute('height', String(size || 16));
    box.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'currentColor');
    box.append(path);
    return box;
  }

  function toast(message, isError) {
    const old = document.getElementById('flx-template-toast');
    if (old) old.remove();
    const box = element('div', '', message);
    box.id = 'flx-template-toast';
    if (isError) box.setAttribute('data-error', '');
    document.body.appendChild(box);
    const M = globalThis.FlyMotion; // fle-motion.js
    if (M) M.rise(box);
    setTimeout(() => (M ? M.leave(box, () => box.remove()) : box.remove()), 4200);
  }

  const leadId = () => (/^\/leads\/(\d+)/.exec(location.pathname) || [])[1] || '';

  function findModal() {
    const byId = document.getElementById(MODAL_ID);
    if (byId && byId.querySelector('.selected-email')) return byId;
    for (const modal of document.querySelectorAll('.modal')) {
      const title = modal.querySelector('.modal-header h2');
      if (title && /^\s*preview email\s*$/i.test(title.textContent) && modal.querySelector('.selected-email')) return modal;
    }
    return null;
  }

  const crmList = (modal) => {
    const first = modal.querySelector('.selected-email:not(.flx-et-item)');
    return first ? first.parentElement : null;
  };

  // The addresses in the window's "To" box (the CRM's chips).
  function recipients(modal) {
    const found = [];
    for (const chip of modal.querySelectorAll('.el-select__tags-text, .el-tag')) {
      const text = String(chip.textContent || '').trim();
      if (EMAIL.test(text) && !found.includes(text)) found.push(text);
    }
    return found;
  }

  function storageOk() {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id && chrome.storage);
    } catch (_error) {
      return false;
    }
  }

  async function leadValues() {
    const preview = globalThis.FlTextTemplates && globalThis.FlTextTemplates.leadPreview ? globalThis.FlTextTemplates.leadPreview() : null;
    const values = Object.assign({}, preview && preview.values);
    try {
      Object.assign(values, await T.loadMine());
    } catch (_error) {
      Object.assign(values, T.mineFrom(null, null));
    }
    return values;
  }

  function openManager() {
    let lead = null;
    try {
      lead = globalThis.FlTextTemplates && globalThis.FlTextTemplates.leadPreview ? globalThis.FlTextTemplates.leadPreview() : null;
    } catch (_error) {
      lead = null;
    }
    try {
      chrome.runtime.sendMessage({ type: 'flx-open-templates', lead, tab: 'emails' }, () => void chrome.runtime.lastError);
    } catch (_error) {
      toast('FLE was updated. Refresh this page to edit templates.', true);
    }
  }

  // ---------- the button under "Preview Email" ----------
  function ensureButton(modal) {
    const header = modal.querySelector('.modal-header');
    if (!header || header.querySelector('.flx-et-bar')) return;
    const title = header.querySelector('h2') || header.firstElementChild;
    const bar = element('div', 'flx-et-bar');
    const button = element('button', 'btn btn-sm flx-et-open');
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.append(element('span', 'flx-et-plus', '+'), element('span', '', 'Custom templates'), element('span', 'flx-et-caret', '▾'));
    button.addEventListener('click', () => (state.menu ? closeMenu() : openMenu(button)));
    bar.append(button);
    header.setAttribute('data-flx-et', '');
    if (title && title.nextSibling) header.insertBefore(bar, title.nextSibling);
    else header.append(bar);
  }

  // ---------- the menu ----------
  function closeMenu() {
    if (!state.menu) return;
    state.menu.menu.remove();
    state.menu.button.setAttribute('aria-expanded', 'false');
    state.menu = null;
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onMenuKey, true);
    window.removeEventListener('resize', closeMenu);
  }

  function onOutside(event) {
    if (state.menu && !state.menu.menu.contains(event.target) && !state.menu.button.contains(event.target)) closeMenu();
  }

  function onMenuKey(event) {
    if (!state.menu) return;
    if (event.key === 'Escape') {
      event.stopPropagation(); // close just the menu, not the Preview Email window
      event.preventDefault();
      const back = state.menu.button;
      closeMenu();
      back.focus();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = Array.from(state.menu.menu.querySelectorAll('button'));
      const at = items.indexOf(document.activeElement);
      const next = items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) {
        event.preventDefault();
        next.focus();
      }
    }
  }

  function placeMenu() {
    if (!state.menu) return;
    const { menu, button } = state.menu;
    const rect = button.getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = `${Math.round(Math.min(Math.max(8, rect.left), window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    menu.style.maxHeight = `${Math.max(160, window.innerHeight - rect.bottom - 24)}px`;
  }

  async function openMenu(button) {
    closeMenu();
    const modal = state.modal;
    if (!modal) return;
    const menu = element('div', 'flx-et-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Your email templates');
    const head = element('div', 'flx-et-mhead');
    const headTitle = element('span', 'flx-et-mtitle', 'Your templates');
    head.append(headTitle);
    const items = element('div', 'flx-et-mlist');
    const manage = element('button', 'flx-et-manage');
    manage.type = 'button';
    manage.setAttribute('role', 'menuitem');
    manage.append(svg(GEAR, 15), element('span', '', 'Manage templates…'));
    manage.addEventListener('click', () => {
      closeMenu();
      openManager();
    });
    menu.append(head, items, element('div', 'flx-et-mline'), manage);
    // Inside the window (not <body>), so the window keeps keyboard focus working.
    modal.appendChild(menu);
    state.menu = { menu, button };
    button.setAttribute('aria-expanded', 'true');
    placeMenu();
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onMenuKey, true);
    window.addEventListener('resize', closeMenu);

    if (!storageOk()) {
      items.append(element('p', 'flx-et-mempty', 'FLE was updated. Refresh this page to use your templates.'));
      return;
    }
    let saved = null;
    let values = null;
    try {
      [saved, values] = await Promise.all([E.loadAll(), leadValues()]);
    } catch (_error) {
      saved = null;
    }
    if (!state.menu || state.menu.menu !== menu) return; // closed meanwhile
    if (!saved) {
      items.append(element('p', 'flx-et-mempty', 'FLE was updated. Refresh this page to use your templates.'));
      return;
    }
    state.values = values;
    if (values['first name']) headTitle.append(element('span', 'flx-et-mfor', ` · filled for ${values['first name']}`));
    const usable = saved.items.filter((t) => E.hasContent(t));
    if (!usable.length) {
      const empty = element('div', 'flx-et-mempty');
      empty.append(element('p', '', 'You don’t have any email templates yet.'));
      const create = element('button', 'flx-et-create', 'Create one');
      create.type = 'button';
      create.addEventListener('click', () => {
        closeMenu();
        openManager();
      });
      empty.append(create);
      items.append(empty);
      placeMenu();
      create.focus();
      return;
    }
    const opened = saved.opened[leadId()] || {};
    for (const template of usable) {
      const filled = E.fillEmail(template, values);
      const row = element('button', 'flx-et-mi');
      row.type = 'button';
      row.setAttribute('role', 'menuitem');
      row.dataset.id = template.id;
      row.append(element('span', 'flx-et-mname', template.name.trim() || filled.subject || 'Untitled email'));
      if (filled.subject) row.append(element('span', 'flx-et-msub', filled.subject));
      const notes = notesFor(filled);
      if (notes) row.append(element('span', 'flx-et-mwarn', notes));
      if (opened[template.id]) row.append(element('span', 'flx-et-mopened', `Opened in Gmail · ${E.formatWhen(opened[template.id])}`));
      row.title = filled.subject ? `Subject: ${filled.subject}` : '';
      row.addEventListener('click', () => {
        closeMenu();
        pick(template, opened[template.id]);
      });
      items.append(row);
    }
    placeMenu();
    const first = items.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function notesFor(filled) {
    const notes = [];
    const notOnLead = filled.missing.filter((key) => !T.isMine(key));
    if (notOnLead.length) notes.push(`Not on this lead: ${notOnLead.map((key) => LABELS[key] || key).join(', ')}`);
    const mine = T.mineMissing(filled.missing);
    if (mine) notes.push(`Set your ${mine} under Manage templates`);
    if (filled.unknown.length) notes.push(`Unknown blank: ${filled.unknown.join(', ')}`);
    return notes.join(' · ');
  }

  // ---------- showing a picked template in the window ----------
  function itemMeta(openedAt) {
    const meta = element('div', 'd-flex justify-content-end align-items-center gap-2');
    if (openedAt) meta.append(element('div', 'sent-email-date flx-et-when', `Opened in Gmail · ${E.formatWhen(openedAt)}`));
    return meta;
  }

  function putItem(modal, template, openedAt) {
    const list = crmList(modal);
    if (!list) return;
    if (state.item && state.item.isConnected && state.item.dataset.id !== template.id) state.item.remove();
    let item = state.item && state.item.isConnected ? state.item : null;
    if (!item) {
      item = element('button', 'btn btn-sm my-1 mx-4 px-6 py-4 text-start selected-email flx-et-item');
      item.type = 'button';
      list.insertBefore(item, list.firstChild);
      state.item = item;
    }
    item.dataset.id = template.id;
    item.textContent = '';
    const label = element('div', 'flx-et-ilabel');
    label.append(element('span', '', template.name.trim() || 'Custom email'), element('span', 'flx-et-tag', 'Custom'));
    item.append(label, itemMeta(openedAt));
    item.classList.add('active');
  }

  function showPreview(modal, filled) {
    const pane = modal.querySelector('.email-preview');
    if (!pane) return;
    let box = pane.querySelector('.flx-et-preview');
    if (!box) {
      box = element('div', 'flx-et-preview');
      pane.appendChild(box);
    }
    box.textContent = '';
    const notes = notesFor(filled);
    if (notes) box.append(element('div', 'flx-et-pwarn', notes));
    const subject = element('div', 'flx-et-psubject');
    subject.append(element('b', '', 'Subject: '), filled.subject || '(no subject)');
    const body = element('div', 'flx-et-pbody');
    body.innerHTML = E.sanitize(filled.html);
    box.append(subject, body, element('div', 'flx-et-psig', 'Your Gmail signature is added under this in Gmail.'));
  }

  function showGmailButton(modal) {
    const send = modal.querySelector('#sales_edit_send_ticket_button');
    let button = modal.querySelector('.flx-et-gmail');
    if (!button) {
      button = element('button', 'btn btn-sm btn-primary flx-et-gmail');
      button.type = 'button';
      button.append(svg(MAIL, 15), element('span', '', 'OPEN IN GMAIL'));
      button.addEventListener('click', openInGmail);
      if (send && send.parentElement) send.parentElement.appendChild(button);
      else {
        const pane = modal.querySelector('.flx-et-preview');
        if (pane) pane.prepend(button);
      }
    }
    const row = send && send.closest('.container');
    if (row && !row.querySelector('.flx-et-hint')) {
      row.appendChild(element('div', 'flx-et-hint', 'Opens a Gmail message to these addresses with this subject and message filled in, ready for you to send.'));
    }
  }

  function pick(template, openedAt) {
    const modal = state.modal;
    if (!modal) return;
    const filled = E.fillEmail(template, state.values || {});
    state.picked = { template, filled };
    const list = crmList(modal);
    const active = list && list.querySelector('.selected-email.active:not(.flx-et-item)');
    if (active) {
      active.classList.remove('active');
      state.stripped = active;
    }
    putItem(modal, template, openedAt);
    showPreview(modal, filled);
    showGmailButton(modal);
    modal.setAttribute('data-flx-custom', '');
  }

  // Back to the CRM's own templates.
  function leaveCustom() {
    const modal = state.modal;
    if (modal) modal.removeAttribute('data-flx-custom');
    if (state.item) state.item.classList.remove('active');
    if (state.stripped && state.stripped.isConnected) state.stripped.classList.add('active'); // the CRM moves it if you picked another
    state.stripped = null;
    state.picked = null;
  }

  function reset() {
    closeMenu();
    leaveCustom();
    if (state.item) state.item.remove();
    state.item = null;
  }

  async function copyRich(html, text) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) }),
      ]);
      return true;
    } catch (_error) {
      const holder = element('div');
      holder.contentEditable = 'true';
      holder.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      holder.innerHTML = html;
      (state.modal || document.body).appendChild(holder);
      const range = document.createRange();
      range.selectNodeContents(holder);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_err) {
        ok = false;
      }
      selection.removeAllRanges();
      holder.remove();
      return ok;
    }
  }

  async function openInGmail() {
    const modal = state.modal;
    const picked = state.picked;
    if (!modal || !picked) return;
    if (!storageOk()) {
      toast('FLE was updated. Refresh this page to use your templates.', true);
      return;
    }
    // Fill it in again, in case your name or the lead changed since it was picked.
    state.values = await leadValues();
    const filled = E.fillEmail(picked.template, state.values);
    // A blank that can't be filled: the first click only warns; click again (within 8 s) to open it anyway.
    const blanks = notesFor(filled);
    const button = modal.querySelector('.flx-et-gmail');
    if (blanks && button && button.getAttribute('data-flx-confirm') !== picked.template.id) {
      button.setAttribute('data-flx-confirm', picked.template.id);
      const label = button.querySelector('span');
      if (label) label.textContent = 'OPEN ANYWAY';
      toast(`${blanks}. Click OPEN ANYWAY to use it as is.`, true);
      setTimeout(() => {
        if (button.getAttribute('data-flx-confirm') === picked.template.id) {
          button.removeAttribute('data-flx-confirm');
          if (label) label.textContent = 'OPEN IN GMAIL';
        }
      }, 8000);
      return;
    }
    if (button) {
      button.removeAttribute('data-flx-confirm');
      const label = button.querySelector('span');
      if (label) label.textContent = 'OPEN IN GMAIL';
    }
    const html = E.sanitize(filled.html);
    const text = E.htmlToText(html);
    const to = recipients(modal);
    const copied = await copyRich(html, text);
    try {
      chrome.runtime.sendMessage({ type: 'flx-email-gmail', to, subject: filled.subject, html, text }, (reply) => {
        if (chrome.runtime.lastError || !reply || !reply.ok) {
          toast('Couldn’t open Gmail. Refresh this page and try again.', true);
          return;
        }
        E.markOpened(leadId(), picked.template.id)
          .then((when) => {
            if (state.picked && state.picked.template.id === picked.template.id && state.item) {
              const meta = state.item.lastElementChild;
              if (meta) meta.replaceWith(itemMeta(when));
            }
          })
          .catch(() => null);
      });
    } catch (_error) {
      toast('FLE was updated. Refresh this page to use your templates.', true);
      return;
    }
    const where = to.length ? `to ${to.join(', ')}` : 'with no address yet';
    toast(copied ? `Opening Gmail ${where}. The message is copied too, in case its box is empty.` : `Opening Gmail ${where}.`);
  }

  // ---------- clicks in the window ----------
  document.addEventListener('click', (event) => {
    const target = event.target && event.target.nodeType === 1 ? event.target : event.target && event.target.parentElement;
    if (!target || !state.modal || !state.modal.contains(target)) return;
    const ours = target.closest('.flx-et-item');
    if (ours) {
      event.preventDefault();
      if (state.picked && state.picked.template.id === ours.dataset.id) return;
      E.loadAll()
        .then((saved) => {
          const template = saved && saved.items.find((t) => t.id === ours.dataset.id);
          const opened = saved && saved.opened[leadId()];
          if (template) return leadValues().then((values) => {
            state.values = values;
            pick(template, opened && opened[template.id]);
          });
          return null;
        })
        .catch(() => null);
      return;
    }
    if (state.picked && target.closest('.selected-email')) leaveCustom(); // a CRM template
  }, true);

  // ---------- finding the window ----------
  function watch(modal) {
    if (state.watcher) state.watcher.disconnect();
    state.watcher = null;
    if (!modal) return;
    let shown = modal.classList.contains('show');
    state.watcher = new MutationObserver(() => {
      const now = modal.classList.contains('show');
      if (shown && !now) reset(); // closed: next time it opens with the CRM's own list
      shown = now;
    });
    state.watcher.observe(modal, { attributes: true, attributeFilter: ['class'] });
  }

  function scan() {
    scanTimer = null;
    const modal = /^\/leads\/\d+/.test(location.pathname) ? findModal() : null;
    if (modal !== state.modal) {
      reset();
      state.modal = modal;
      watch(modal);
    }
    if (modal) ensureButton(modal);
  }

  function scheduleScan() {
    if (scanTimer === null) scanTimer = setTimeout(scan, SCAN_DELAY_MS);
  }

  new MutationObserver(scheduleScan).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleScan);
  scan();

  globalThis.FlEmailTemplates = Object.freeze({ scan, reset });
})();
