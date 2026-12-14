// Email templates: saving, cleaning up formatting, and filling the blanks in from a lead.
// Shared by the Templates page (templates-emails.js) and the CRM's Preview Email window
// (email-templates.js). The blanks are the same as text templates' (text-templates-core.js).
(function attachEmailTemplatesCore(globalScope, factory) {
  'use strict';
  const api = factory(globalScope && globalScope.FlTextTemplatesCore);
  if (typeof module === 'object' && module !== null && module.exports) module.exports = api;
  if (globalScope) globalScope.FlEmailTemplatesCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi(T) {
  'use strict';

  // Saved in chrome.storage.local (on this computer): emails with formatting are too big for
  // Chrome's synced storage. Export / Import moves them to another computer.
  const STORAGE = Object.freeze({
    order: 'flxEmailOrder', // [id, id, …]
    itemPrefix: 'flxEmail_', // flxEmail_<id> = { name, subject, body (HTML) }
    opened: 'flxEmailOpened', // { <lead id>: { <template id>: time opened in Gmail } }
  });
  const MAX_TEMPLATES = 50;
  const MAX_BODY = 60000; // characters of HTML
  const MAX_OPENED_LEADS = 400;
  const BLANK_PATTERN = /\{\s*([A-Za-z][A-Za-z ]*?)\s*\}/g;
  const KNOWN = new Set(T ? T.BLANKS.map((blank) => blank.key) : []);

  const keyOf = (raw) => String(raw || '').toLowerCase().replace(/\s+/g, ' ').trim();

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---- Cleaning HTML (pasted text, imported files) down to what an email needs ----
  const KEEP = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'SPAN', 'FONT', 'DIV', 'P', 'BR', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'SUB', 'SUP', 'IMG', 'H1', 'H2', 'H3', 'HR']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TITLE', 'HEAD', 'SVG', 'MATH', 'TEMPLATE', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'NOSCRIPT', 'CANVAS', 'VIDEO', 'AUDIO', 'FRAME', 'FRAMESET', 'BASE']);
  const STYLE_PROPS = /^(color|background-color|font-family|font-size|font-weight|font-style|text-decoration|text-decoration-line|text-align|line-height|margin|margin-(left|right|top|bottom)|padding|padding-(left|right|top|bottom)|border|border-left|border-left-(width|style|color)|list-style-type|width|height|max-width)$/;
  const BAD_STYLE_VALUE = /url\s*\(|expression|javascript:|behavior|@import|[<>]/i;
  const SAFE_LINK = /^(https?:|mailto:|tel:)/i;
  const SAFE_IMAGE = /^https:\/\//i;

  function cleanStyle(value) {
    const kept = [];
    for (const part of String(value || '').split(';')) {
      const colon = part.indexOf(':');
      if (colon < 0) continue;
      const prop = part.slice(0, colon).trim().toLowerCase();
      const val = part.slice(colon + 1).trim();
      if (STYLE_PROPS.test(prop) && val && !BAD_STYLE_VALUE.test(val)) kept.push(`${prop}: ${val}`);
    }
    return kept.join('; ');
  }

  function cleanNode(node, doc) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) continue; // text
      if (child.nodeType !== 1) {
        child.remove(); // comments etc.
        continue;
      }
      const tag = child.tagName.toUpperCase();
      if (DROP.has(tag)) {
        child.remove();
        continue;
      }
      cleanNode(child, doc);
      if (!KEEP.has(tag)) {
        // Unknown wrapper (e.g. <section>, Word's <o:p>): keep what's inside.
        const block = /^(SECTION|ARTICLE|HEADER|FOOTER|MAIN|TABLE|TBODY|THEAD|TR|TD|TH|H4|H5|H6|PRE|ADDRESS|CENTER|FIGURE|FIGCAPTION|NAV|ASIDE|DL|DT|DD)$/.test(tag);
        const replacement = block ? doc.createElement('div') : doc.createDocumentFragment();
        while (child.firstChild) replacement.appendChild(child.firstChild);
        child.replaceWith(replacement);
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value;
        let keep = false;
        if (name === 'style') {
          const style = cleanStyle(value);
          if (style) child.setAttribute('style', style);
          else child.removeAttribute('style');
          continue;
        }
        if (tag === 'A' && name === 'href') keep = SAFE_LINK.test(value.trim());
        else if (tag === 'FONT' && (name === 'face' || name === 'color' || name === 'size')) keep = !BAD_STYLE_VALUE.test(value);
        else if ((tag === 'DIV' || tag === 'P') && name === 'align') keep = /^(left|right|center|justify)$/i.test(value);
        else if (tag === 'IMG' && name === 'src') keep = SAFE_IMAGE.test(value.trim());
        else if (tag === 'IMG' && (name === 'alt' || name === 'width' || name === 'height')) keep = true;
        if (!keep) child.removeAttribute(attr.name);
      }
      if (tag === 'A' && child.hasAttribute('href')) {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener');
      }
      if (tag === 'IMG' && !child.hasAttribute('src')) child.remove();
    }
  }

  // Returns clean HTML. Needs a document (the page's, or DOMParser's).
  function sanitize(html, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return escapeHtml(html);
    const box = d.createElement('template');
    box.innerHTML = String(html || '').slice(0, MAX_BODY * 2);
    const root = box.content;
    cleanNode(root, d);
    const holder = d.createElement('div');
    holder.appendChild(root);
    return holder.innerHTML;
  }

  // ---- Text version (for when Gmail's own compose page has to be used) ----
  function htmlToText(html, doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return String(html || '').replace(/<[^>]+>/g, '');
    const box = d.createElement('template');
    box.innerHTML = String(html || '');
    const out = [];
    const BLOCK = /^(DIV|P|LI|BLOCKQUOTE|H1|H2|H3|UL|OL|HR)$/;
    const walk = (node, listInfo) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          out.push(child.nodeValue.replace(/\s+/g, ' '));
          continue;
        }
        if (child.nodeType !== 1) continue;
        const tag = child.tagName;
        if (tag === 'BR') {
          out.push('\n');
          continue;
        }
        const block = BLOCK.test(tag);
        if (block && out.length && !/\n$/.test(out[out.length - 1])) out.push('\n');
        if (tag === 'LI') {
          if (listInfo && listInfo.ordered) {
            listInfo.n += 1;
            out.push(`${listInfo.n}. `);
          } else out.push('• ');
        }
        if (tag === 'HR') out.push('—————\n');
        walk(child, tag === 'OL' ? { ordered: true, n: 0 } : tag === 'UL' ? { ordered: false } : listInfo);
        if (tag === 'A') {
          const href = child.getAttribute('href') || '';
          const label = child.textContent.trim();
          if (/^https?:/i.test(href) && href !== label) out.push(` (${href})`);
        }
        if (block && out.length && !/\n$/.test(out[out.length - 1])) out.push('\n');
      }
    };
    walk(box.content, null);
    return out
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // ---- Blanks ----
  // Is "{first name}" a blank FLE knows?
  const isKnown = (raw) => KNOWN.has(keyOf(raw));

  // Subject and message, filled in for a lead. Blanks with no value are left out.
  function fillEmail(template, values) {
    const safe = {};
    for (const [key, value] of Object.entries(values || {})) safe[key] = escapeHtml(value);
    const subject = T.fill(String((template && template.subject) || '').replace(/\s+/g, ' '), values);
    const body = T.fill(String((template && template.body) || ''), safe);
    const merge = (a, b) => a.concat(b.filter((item) => !a.includes(item)));
    return {
      subject: subject.text.replace(/\s+/g, ' ').trim(),
      html: body.text,
      missing: merge(subject.missing, body.missing),
      unknown: merge(subject.unknown, body.unknown),
    };
  }

  function hasContent(template, doc) {
    if (!template) return false;
    if (String(template.subject || '').trim()) return true;
    return Boolean(htmlToText(template.body || '', doc).trim());
  }

  // ---- Storage (chrome.storage.local) ----
  function storageArea() {
    try {
      return chrome.storage.local;
    } catch (_error) {
      return null;
    }
  }

  async function loadAll() {
    const area = storageArea();
    if (!area) return null;
    const all = await area.get(null);
    const order = Array.isArray(all[STORAGE.order]) ? all[STORAGE.order] : null;
    const items = (order || [])
      .filter((id) => all[STORAGE.itemPrefix + id])
      .map((id) => {
        const item = all[STORAGE.itemPrefix + id];
        return { id, name: String(item.name || ''), subject: String(item.subject || ''), body: String(item.body || '') };
      });
    return { order, items, opened: all[STORAGE.opened] || {} };
  }

  // Remember that a template was opened in Gmail for a lead (shown in the Preview Email window).
  async function markOpened(leadId, templateId, when) {
    const area = storageArea();
    if (!area || !leadId || !templateId) return null;
    const stored = await area.get(STORAGE.opened);
    const opened = stored[STORAGE.opened] || {};
    const forLead = Object.assign({}, opened[leadId], { [templateId]: when || Date.now() });
    delete opened[leadId];
    opened[leadId] = forLead; // most recent last
    const leads = Object.keys(opened);
    for (const old of leads.slice(0, Math.max(0, leads.length - MAX_OPENED_LEADS))) delete opened[old];
    await area.set({ [STORAGE.opened]: opened });
    return forLead[templateId];
  }

  // "Dec 14, 02:31" (and the year when it isn't this year)
  function formatWhen(time) {
    const date = new Date(time);
    if (Number.isNaN(date.getTime())) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const two = (n) => String(n).padStart(2, '0');
    const year = date.getFullYear() !== new Date().getFullYear() ? ` ${date.getFullYear()}` : '';
    return `${months[date.getMonth()]} ${date.getDate()}${year}, ${two(date.getHours())}:${two(date.getMinutes())}`;
  }

  return Object.freeze({
    STORAGE,
    MAX_TEMPLATES,
    MAX_BODY,
    BLANK_PATTERN,
    keyOf,
    isKnown,
    escapeHtml,
    sanitize,
    htmlToText,
    fillEmail,
    hasContent,
    loadAll,
    markOpened,
    formatWhen,
  });
});
