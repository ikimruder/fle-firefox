// Lead page: the template icon (left of Call and Text, placed by contact-links.js) opens a list of
// your text templates, already filled in for this lead. Picking one opens the RingCentral app's
// text to the client with the message typed in, and copies it too (in case RingCentral leaves
// the box empty). Templates are edited on the Text templates page (FLE menu → Text templates).
(() => {
  'use strict';
  if (globalThis.FlTextTemplates) return;
  const T = globalThis.FlTextTemplatesCore;
  if (!T) return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('templates'); // fle-selfcheck.js
  const S = T.STORAGE;
  const PICKER_ID = 'flx-template-picker';
  const BLANK_LABELS = Object.fromEntries(T.BLANKS.map((blank) => [blank.key, blank.label.toLowerCase()]));

  let picker = null;
  let anchor = null;

  function loadTemplates() {
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get(null, (all) => {
          const stored = all || {};
          const order = Array.isArray(stored[S.order]) ? stored[S.order] : [];
          const items = order
            .map((id) => Object.assign({ id }, stored[S.itemPrefix + id] || {}))
            .filter((item) => String(item.body || '').trim());
          chrome.storage.local.get(T.ACCOUNT, (local) => resolve({ mine: T.mineFrom(stored, local && local[T.ACCOUNT]), items }));
        });
      } catch (_error) {
        resolve(null); // FLE was updated since this page loaded
      }
    });
  }

  function leadDetails(name) {
    const leadId = (/^\/leads\/(\d+)/.exec(location.pathname) || [])[1] || '';
    let request = null;
    try {
      const buttons = globalThis.FlyLeadButtons;
      const core = globalThis.FlyLeadCore;
      const element = buttons && buttons.findRequestDetails(document, window);
      const text = element ? buttons.readRequestDetails(element) : '';
      const parsed = text && core ? core.parseRequestDetails(text, new Date()) : null;
      if (parsed && parsed.ok) request = parsed.value;
    } catch (_error) {
      request = null;
    }
    return { name, leadId, request };
  }

  function pageIsDark() {
    for (let element = document.body; element; element = element.parentElement) {
      const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(element).backgroundColor);
      if (match && (match[4] === undefined || Number(match[4]) > 0.5)) {
        return 0.2126 * match[1] + 0.7152 * match[2] + 0.0722 * match[3] < 110;
      }
    }
    return false;
  }

  function toast(message, isError) {
    const old = document.getElementById('flx-template-toast');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'flx-template-toast';
    if (isError) box.setAttribute('data-error', '');
    box.textContent = message;
    document.body.appendChild(box);
    const M = globalThis.FlyMotion; // fle-motion.js
    if (M) M.rise(box);
    setTimeout(() => (M ? M.leave(box, () => box.remove()) : box.remove()), 3600);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_error) {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;top:-1000px;opacity:0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (_err) {
        ok = false;
      }
      area.remove();
      return ok;
    }
  }

  function openLink(href) {
    const link = document.createElement('a');
    link.href = href;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function send(text, number) {
    const copied = await copy(text);
    openLink(`rcapp://r/sms?type=new&number=${encodeURIComponent(number)}&content=${encodeURIComponent(text)}`);
    toast(copied ? 'Opening RingCentral with your message. It’s copied too, in case the box is empty.' : 'Opening RingCentral with your message.');
  }

  // This lead's details, for the previews on the Text templates page (everything but your own name, phone and email).
  function leadPreview() {
    if (!/^\/leads\/\d+\/?$/.test(location.pathname)) return null;
    const row = document.querySelector('[data-flx-phone-actions]');
    const values = T.valuesFor(leadDetails(row ? row.getAttribute('data-name') || '' : ''), null, globalThis.FlyAirports);
    for (const item of T.MINE) delete values[item.key];
    return { values, label: values['full name'] || `lead ${values['lead id']}`, leadId: values['lead id'] };
  }

  function openEditor() {
    try {
      chrome.runtime.sendMessage({ type: 'flx-open-templates', lead: leadPreview(), tab: 'texts' }, () => void chrome.runtime.lastError);
    } catch (_error) {
      toast('FLE was updated. Refresh this page to edit templates.', true);
    }
  }

  function close() {
    if (picker) picker.remove();
    picker = null;
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
    anchor = null;
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', close);
  }

  function onOutside(event) {
    if (picker && !picker.contains(event.target) && !(anchor && anchor.contains(event.target))) close();
  }

  function onKey(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      const back = anchor;
      close();
      if (back) back.focus();
    }
  }

  function onScroll(event) {
    if (picker && !picker.contains(event.target)) close();
  }

  function place() {
    if (!picker || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const width = picker.offsetWidth;
    const height = picker.offsetHeight;
    let left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), window.innerWidth - width - 8);
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8 && rect.top - 8 - height > 8) top = rect.top - 8 - height;
    picker.style.left = `${Math.round(left)}px`;
    picker.style.top = `${Math.round(top)}px`;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  async function open(button, number, name) {
    close();
    anchor = button;
    anchor.setAttribute('aria-expanded', 'true');
    picker = element('div');
    picker.id = PICKER_ID;
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', 'Text templates');
    picker.setAttribute('data-theme', pageIsDark() ? 'dark' : 'light');

    const head = element('div', 'flx-tp-head');
    head.append(element('span', 'flx-tp-title', 'Text templates'));
    const edit = element('button', 'flx-tp-edit', 'Edit');
    edit.type = 'button';
    edit.addEventListener('click', () => {
      close();
      openEditor();
    });
    head.append(edit);
    picker.append(head);
    const list = element('div', 'flx-tp-list');
    picker.append(list);
    document.body.appendChild(picker);
    place();
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);

    const saved = await loadTemplates();
    if (!picker || anchor !== button) return; // closed meanwhile
    if (!saved) {
      list.append(element('p', 'flx-tp-empty', 'FLE was updated. Refresh this page to use templates.'));
      place();
      return;
    }
    if (!saved.items.length) {
      const empty = element('div', 'flx-tp-empty');
      empty.append(element('p', '', 'You don’t have any templates yet.'));
      const create = element('button', 'flx-tp-create', 'Create a template');
      create.type = 'button';
      create.addEventListener('click', () => {
        close();
        openEditor();
      });
      empty.append(create);
      list.append(empty);
      place();
      create.focus();
      return;
    }

    const values = T.valuesFor(leadDetails(name), saved.mine, globalThis.FlyAirports);
    for (const item of saved.items) {
      const filled = T.fill(item.body, values);
      const row = element('button', 'flx-tp-item');
      row.type = 'button';
      // Just the name (no name: its first words). Hover shows the whole message.
      const firstWords = filled.text.replace(/\s+/g, ' ').trim();
      const label = String(item.name || '').trim() || (firstWords.length > 40 ? `${firstWords.slice(0, 40).trim()}…` : firstWords);
      row.append(element('span', 'flx-tp-name', label));
      row.title = filled.text;
      row.setAttribute('data-text', filled.text);
      const notes = [];
      const notOnLead = filled.missing.filter((key) => !T.isMine(key));
      if (notOnLead.length) notes.push(`Not on this lead: ${notOnLead.map((key) => BLANK_LABELS[key] || key).join(', ')}`);
      const mine = T.mineMissing(filled.missing);
      if (mine) notes.push(`Set your ${mine} under Edit`);
      if (filled.unknown.length) notes.push(`Unknown blank: ${filled.unknown.join(', ')}`);
      if (notes.length) row.append(element('span', 'flx-tp-warn', notes.join(' · ')));
      // A blank that can't be filled: the first click only warns; click again to send it as is.
      row.addEventListener('click', () => {
        if (notes.length && !row.hasAttribute('data-flx-confirm')) {
          row.setAttribute('data-flx-confirm', '');
          const warn = row.querySelector('.flx-tp-warn');
          if (warn) warn.textContent = `${notes.join(' · ')}. Click again to send it as is.`;
          return;
        }
        close();
        send(filled.text, number);
      });
      list.append(row);
    }
    place();
    const first = list.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  globalThis.FlTextTemplates = Object.freeze({
    leadPreview,
    toggle(button, number, name) {
      if (picker && anchor === button) close();
      else open(button, number, name);
    },
    close,
  });

  // Leaving the lead (the icons go away): close the list.
  setInterval(() => {
    if (picker && (!anchor || !anchor.isConnected)) close();
  }, 500);
})();
