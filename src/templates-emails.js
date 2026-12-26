// Templates page, Emails tab: your email templates, with a Gmail-like formatting bar.
// Blanks ({first name} etc., the same as text templates) show as green tags in the subject
// and message. Saved to chrome.storage.local as you type (email-templates-core.js STORAGE).
// Also runs the Texts / Emails tabs.
(() => {
  'use strict';
  const T = globalThis.FlTextTemplatesCore;
  const E = globalThis.FlEmailTemplatesCore;
  const S = E.STORAGE;
  const SAVE_DELAY_MS = 800;
  const LABELS = Object.fromEntries(T.BLANKS.map((blank) => [blank.key, blank.label]));

  const list = document.getElementById('emailList');
  const statusBox = document.getElementById('status');
  let templates = []; // [{ id, name, subject, body, open }]
  let previewLead = null;
  let statusTimer = null;

  // ---------- Texts / Emails tabs ----------
  const TAB_REQUEST = 'flxTemplatesTab'; // chrome.storage.session { tab, at }: "open the Emails tab" from the CRM
  const tabButtons = { texts: document.getElementById('tabTexts'), emails: document.getElementById('tabEmails') };
  function showTab(name, remember) {
    const tab = name === 'emails' ? 'emails' : 'texts';
    document.body.dataset.tab = tab;
    for (const [key, button] of Object.entries(tabButtons)) {
      button.setAttribute('aria-selected', String(key === tab));
      button.tabIndex = key === tab ? 0 : -1;
    }
    document.title = tab === 'emails' ? 'FLE · Email templates' : 'FLE · Text templates';
    if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
    if (remember) {
      try {
        localStorage.setItem('flxTemplatesTab', tab);
      } catch (_error) {
        // not saved: fine
      }
    }
  }
  for (const [key, button] of Object.entries(tabButtons)) {
    button.addEventListener('click', () => showTab(key, true));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const next = key === 'texts' ? 'emails' : 'texts';
      showTab(next, true);
      tabButtons[next].focus();
    });
  }
  const startTab = /^#(texts|emails)$/.test(location.hash) ? location.hash.slice(1) : (() => {
    try {
      return localStorage.getItem('flxTemplatesTab') || 'texts';
    } catch (_error) {
      return 'texts';
    }
  })();
  showTab(startTab, false);
  const takeTabRequest = (request) => {
    if (request && request.tab && Date.now() - (request.at || 0) < 20000) showTab(request.tab, true);
  };
  chrome.storage.session.get(TAB_REQUEST).then((stored) => takeTabRequest(stored && stored[TAB_REQUEST]), () => null);

  // ---------- small helpers ----------
  function showStatus(text, isError) {
    statusBox.textContent = text;
    statusBox.classList.toggle('error', Boolean(isError));
    clearTimeout(statusTimer);
    if (!isError) statusTimer = setTimeout(() => { statusBox.textContent = ''; }, 1800);
  }

  function element(tag, props, children) {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    for (const child of children || []) if (child != null) node.append(child);
    return node;
  }

  const ICONS = {
    undo: 'M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z',
    redo: 'M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z',
    size: 'M9 4v3h5v12h3V7h5V4H9zm-6 8h3v7h3v-7h3V9H3v3z',
    bold: 'M15.6 10.79c.97-.67 1.65-1.77 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.09 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42zM10 6.5h3c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5h-3v-3zm3.5 9H10v-3h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5z',
    italic: 'M10 4v3h2.21l-3.42 8H6v3h8v-3h-2.21l3.42-8H18V4z',
    underline: 'M12 17c3.31 0 6-2.69 6-6V3h-2.5v8c0 1.93-1.57 3.5-3.5 3.5S8.5 12.93 8.5 11V3H6v8c0 3.31 2.69 6 6 6zm-7 2v2h14v-2H5z',
    color: 'M11 2L5.5 16h2.25l1.12-3h6.25l1.12 3h2.25L13 2h-2zm-1.38 9L12 4.67 14.38 11H9.62z',
    left: 'M15 15H3v2h12v-2zm0-8H3v2h12V7zM3 13h18v-2H3v2zm0 8h18v-2H3v2zM3 3v2h18V3H3z',
    center: 'M7 15v2h10v-2H7zm-4 6h18v-2H3v2zm0-8h18v-2H3v2zm4-6v2h10V7H7zM3 3v2h18V3H3z',
    right: 'M3 21h18v-2H3v2zm6-4h12v-2H9v2zm-6-4h18v-2H3v2zm6-4h12V7H9v2zM3 3v2h18V3H3z',
    numbered: 'M2 17h2v.5H3v1h1v.5H2v1h3v-4H2v1zm1-9h1V4H2v1h1v3zm-1 3h1.8L2 13.1v.9h3v-1H3.2L5 10.9V10H2v1zm5-6v2h14V5H7zm0 14h14v-2H7v2zm0-6h14v-2H7v2z',
    bullets: 'M4 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zm0-6c-.83 0-1.5.67-1.5 1.5S3.17 7.5 4 7.5 5.5 6.83 5.5 6 4.83 4.5 4 4.5zm0 12c-.83 0-1.5.68-1.5 1.5s.68 1.5 1.5 1.5 1.5-.68 1.5-1.5-.67-1.5-1.5-1.5zM7 19h14v-2H7v2zm0-6h14v-2H7v2zm0-8v2h14V5H7z',
    outdent: 'M11 17h10v-2H11v2zm-8-5l4 4V8l-4 4zm0 9h18v-2H3v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z',
    indent: 'M3 21h18v-2H3v2zM3 8v8l4-4-4-4zm8 9h10v-2H11v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z',
    quote: 'M6 17h3l2-4V7H5v6h3zm8 0h3l2-4V7h-6v6h3z',
    strike: 'M10 19h4v-3h-4v3zM5 4v3h5v3h4V7h5V4H5zM3 14h18v-2H3v2z',
    clear: 'M3.27 5L2 6.27l6.97 6.97L6.5 19h3l1.57-3.66L16.73 21 18 19.73 3.55 5.27 3.27 5zM6 5v.18L8.82 8h2.4l-.72 1.68 2.1 2.1L14.21 8H20V5H6z',
    link: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
    drop: 'M7 10l5 5 5-5z',
    up: 'M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z',
  };
  function icon(name, className) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  // Gmail's fonts and sizes.
  const FONTS = [
    ['Sans Serif', 'arial, sans-serif'],
    ['Serif', "'times new roman', serif"],
    ['Fixed Width', 'monospace, monospace'],
    ['Wide', "'arial black', sans-serif"],
    ['Narrow', "'arial narrow', sans-serif"],
    ['Comic Sans MS', "'comic sans ms', sans-serif"],
    ['Garamond', "garamond, 'times new roman', serif"],
    ['Georgia', 'georgia, serif'],
    ['Tahoma', 'tahoma, sans-serif'],
    ['Trebuchet MS', "'trebuchet ms', sans-serif"],
    ['Verdana', 'verdana, sans-serif'],
  ];
  const SIZES = [['Small', '1', 'x-small'], ['Normal', '2', 'small'], ['Large', '4', 'large'], ['Huge', '6', 'xx-large']];
  const PALETTE = [
    '#000000', '#444444', '#666666', '#999999', '#cccccc', '#eeeeee', '#f3f3f3', '#ffffff',
    '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#9900ff', '#ff00ff',
    '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#cfe2f3', '#d9d2e9', '#ead1dc',
    '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#9fc5e8', '#b4a7d6', '#d5a6bd',
    '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6fa8dc', '#8e7cc3', '#c27ba0',
    '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3d85c6', '#674ea7', '#a64d79',
    '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#0b5394', '#351c75', '#741b47',
    '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#073763', '#20124d', '#4c1130',
  ];

  // ---------- blanks as tags ----------
  function makePill(key) {
    const pill = element('span', { className: 'flx-blank', textContent: LABELS[key] || key });
    pill.contentEditable = 'false';
    pill.dataset.blank = key;
    return pill;
  }

  // Turn "{first name}" written in the text into tags (known blanks only).
  function pillify(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => (node.parentElement && node.parentElement.closest('.flx-blank') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    let changed = false;
    for (const node of nodes) {
      const text = node.nodeValue;
      if (!text.includes('{')) continue;
      const pattern = new RegExp(E.BLANK_PATTERN.source, 'g');
      const fragment = document.createDocumentFragment();
      let last = 0;
      let found = false;
      for (let match; (match = pattern.exec(text)); ) {
        if (!E.isKnown(match[1])) continue;
        fragment.append(text.slice(last, match.index), makePill(E.keyOf(match[1])));
        last = match.index + match[0].length;
        found = true;
      }
      if (!found) continue;
      fragment.append(text.slice(last));
      node.replaceWith(fragment);
      changed = true;
    }
    return changed;
  }

  // Put a blank at the cursor, and the cursor right after it. (Chrome loses the cursor after a
  // tag you can't type in, so a zero-width space follows it; it's dropped when saving.)
  function insertPill(field, key) {
    const selection = document.getSelection();
    if (!selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!field.contains(range.commonAncestorContainer)) return;
    range.deleteContents();
    const pill = makePill(key);
    const after = document.createTextNode('\u200b');
    const fragment = document.createDocumentFragment();
    fragment.append(pill, after);
    range.insertNode(fragment);
    const caret = document.createRange();
    caret.setStart(after, 1);
    caret.collapse(true);
    selection.removeAllRanges();
    selection.addRange(caret);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
  }

  // Chrome types a non-breaking space where a normal one would vanish (e.g. before a tag). In the
  // saved email, a lone one between words goes back to a normal space.
  function tidySpaces(root) {
    root.normalize();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeValue.includes('\u00a0')) node.nodeValue = node.nodeValue.replace(/(^|[^\s\u00a0])\u00a0(?=[^\s\u00a0]|$)/g, '$1 ');
    }
    return root;
  }

  // Tags back to "{first name}" text, keeping any formatting given to them (bold, colour…).
  function tokensFromPills(root) {
    for (const pill of root.querySelectorAll('[data-blank]')) {
      const token = `{${pill.getAttribute('data-blank')}}`;
      const walker = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT);
      const texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      if (texts.length) {
        texts[0].nodeValue = token;
        for (const extra of texts.slice(1)) extra.remove();
      } else {
        pill.append(token);
      }
      const style = pill.getAttribute('style');
      if (style) {
        const wrap = document.createElement('span');
        wrap.setAttribute('style', style);
        wrap.append(...pill.childNodes);
        pill.replaceWith(wrap);
      } else {
        pill.replaceWith(...pill.childNodes);
      }
    }
    return root;
  }

  // Formatting skips tags you can't type in, so they're opened up for the command and closed again.
  const REACHES_TAGS = new Set(['bold', 'italic', 'underline', 'strikeThrough', 'fontName', 'fontSize', 'foreColor', 'hiliteColor', 'createLink']);
  function lockPills(root, locked) {
    for (const pill of root.querySelectorAll('.flx-blank')) {
      if (locked) {
        pill.contentEditable = 'false';
        if (!pill.textContent.replace(/\u200b/g, '').trim()) pill.textContent = LABELS[pill.dataset.blank] || pill.dataset.blank;
      } else {
        pill.removeAttribute('contenteditable');
      }
    }
  }

  function subjectValue(field) {
    const clone = tokensFromPills(field.cloneNode(true));
    return clone.textContent.replace(/​/g, '').replace(/\s+/g, ' ').trim();
  }

  function bodyValue(editor) {
    const clone = tidySpaces(tokensFromPills(editor.cloneNode(true)));
    // "Normal" size is the default: no size tag needed.
    for (const font of clone.querySelectorAll('font[size="2"]')) font.removeAttribute('size');
    for (const font of clone.querySelectorAll('font')) {
      if (!font.attributes.length) font.replaceWith(...font.childNodes);
    }
    const html = E.sanitize(clone.innerHTML.replace(/​/g, ''));
    return /^(\s|<br\s*\/?>|<div>(\s|<br\s*\/?>)*<\/div>)*$/i.test(html) ? '' : html;
  }

  function setSubject(field, value) {
    field.textContent = String(value || '');
    pillify(field);
  }

  function setBody(editor, html) {
    editor.innerHTML = E.sanitize(html || '');
    pillify(editor);
  }

  // ---------- saving ----------
  let writing = 0; // saves on their way
  function store(values) {
    writing += 1;
    return chrome.storage.local
      .set(values)
      .then(() => showStatus('Saved'))
      .catch((error) => showStatus(`Couldn’t save: ${error && error.message ? error.message : error}`, true))
      .finally(() => { writing -= 1; });
  }

  const saveOrder = () => store({ [S.order]: templates.map((t) => t.id) });
  const pending = new Map();
  const itemOf = (t) => ({ name: t.name, subject: t.subject, body: t.body });

  function showSaved(t, saved) {
    t.saved = saved;
    if (t.updateSummary) t.updateSummary();
    if (t.saveButton) {
      t.saveButton.textContent = saved ? 'Saved ✓' : 'Save';
      t.saveButton.disabled = saved;
      t.saveButton.classList.toggle('unsaved', !saved);
    }
  }

  function saveNow(t) {
    clearTimeout(pending.get(t.id));
    pending.delete(t.id);
    if (t.body.length > E.MAX_BODY) {
      showStatus('This email is too long to save. Try removing some formatting or pictures.', true);
      return Promise.resolve();
    }
    return store({ [S.itemPrefix + t.id]: itemOf(t) }).then(() => {
      if (!pending.has(t.id)) showSaved(t, true);
    });
  }

  function saveSoon(t) {
    showSaved(t, false);
    clearTimeout(pending.get(t.id));
    pending.set(t.id, setTimeout(() => saveNow(t), SAVE_DELAY_MS));
  }

  // ---------- preview values (same as Texts) ----------
  const previewValues = () => sampleValues(previewLead); // templates.js

  function previewLabel() {
    if (previewLead) return `Preview (${previewLead.label || 'this lead'})`;
    const v = T.examples();
    return `Preview (example lead: ${v['full name']}, ${v.route})`;
  }

  // ---------- popovers ----------
  let openPop = null;
  function closePop() {
    if (!openPop) return;
    const { pop, button } = openPop;
    pop.remove();
    if (button) button.setAttribute('aria-expanded', 'false');
    openPop = null;
  }
  document.addEventListener('mousedown', (event) => {
    if (openPop && !openPop.pop.contains(event.target) && !openPop.button.contains(event.target)) closePop();
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openPop) {
      const { button } = openPop;
      closePop();
      button.focus();
    }
  });

  function showPop(toolbar, button, pop) {
    const again = openPop && openPop.button === button;
    closePop();
    if (again) return null;
    toolbar.append(pop);
    const left = button.offsetLeft;
    pop.style.left = `${Math.max(0, Math.min(left, toolbar.clientWidth - pop.offsetWidth))}px`;
    button.setAttribute('aria-expanded', 'true');
    openPop = { pop, button };
    return pop;
  }

  // ---------- one email card ----------
  function renderCard(t, index) {
    const ctx = { t, ranges: { subject: null, body: null }, lastField: 'body' };

    // Collapsed summary
    const sumName = element('span', { className: 'sum-name' });
    const sumSubject = element('span', { className: 'sum-subject' });
    const sumState = element('span', { className: 'sum-state' });
    const closed = element('button', { type: 'button', className: 'eclosed' }, [
      element('span', { className: 'sum' }, [sumName, sumSubject]),
      element('span', { className: 'sum-side' }, [sumState, element('span', { className: 'sum-hint', textContent: 'Click to edit' })]),
      icon('drop'),
    ]);
    closed.setAttribute('aria-expanded', 'false');
    const updateSummary = () => {
      sumName.textContent = t.name.trim() || 'Untitled email';
      sumSubject.textContent = 'Subject: ';
      const subjectBits = element('span');
      setSubject(subjectBits, t.subject);
      if (t.subject.trim()) sumSubject.append(...subjectBits.childNodes);
      else sumSubject.append('(none yet)');
      sumState.textContent = t.saved === false ? 'Not saved yet' : 'Saved ✓';
      sumState.classList.toggle('unsaved', t.saved === false);
    };
    t.updateSummary = updateSummary;

    // Open: name, subject, toolbar, message, blanks; preview on the right
    const nameInput = element('input', { type: 'text', className: 'tpl-name', value: t.name, placeholder: 'Template name, e.g. Business class intro', maxLength: 60 });
    nameInput.setAttribute('aria-label', 'Template name');
    const collapse = element('button', { type: 'button', className: 'collapse', title: 'Minimize (it stays saved)' }, [icon('up')]);
    collapse.setAttribute('aria-label', 'Minimize this template');

    const subject = element('div', { className: 'subject' });
    subject.contentEditable = 'true';
    subject.setAttribute('role', 'textbox');
    subject.setAttribute('aria-label', 'Subject');
    subject.dataset.placeholder = 'Subject, e.g. Your {route} options are ready';
    setSubject(subject, t.subject);

    const editor = element('div', { className: 'editor' });
    editor.contentEditable = 'true';
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('aria-multiline', 'true');
    editor.setAttribute('aria-label', 'Message');
    editor.dataset.placeholder = 'Write your email here. Use the buttons below to add blanks like First name.';
    editor.spellcheck = true;
    setBody(editor, t.body);
    ctx.editor = editor;
    ctx.subject = subject;

    const previewTitle = element('span', { className: 'label' });
    const previewSubject = element('div', { className: 'esubject' });
    const previewBody = element('div', { className: 'email' });
    const warn = element('div', { className: 'warn', hidden: true });

    const refresh = () => {
      const filled = E.fillEmail(t, previewValues());
      previewTitle.textContent = previewLabel();
      previewSubject.textContent = '';
      previewSubject.append(element('b', { textContent: 'Subject: ' }), filled.subject || '(no subject)');
      previewBody.innerHTML = E.sanitize(filled.html);
      const notes = [];
      if (filled.unknown.length) notes.push(`FLE doesn’t know ${filled.unknown.join(', ')}. Use the buttons below the message to add blanks.`);
      const notOnLead = previewLead ? filled.missing.filter((key) => !T.isMine(key)) : [];
      if (notOnLead.length) notes.push(`Not on this lead: ${notOnLead.map((key) => LABELS[key] || key).join(', ')}.`);
      const mine = previewLead ? T.mineMissing(filled.missing) : '';
      if (mine) notes.push(`Add your ${mine} above.`);
      warn.hidden = !notes.length;
      warn.textContent = notes.join(' ');
    };

    const changed = () => {
      t.subject = subjectValue(subject);
      t.body = bodyValue(editor);
      refresh();
      saveSoon(t);
    };

    // Remember where the cursor was in each field, for the toolbar and the blank buttons.
    ctx.track = () => {
      const selection = document.getSelection();
      if (!selection || !selection.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) {
        ctx.ranges.body = range.cloneRange();
        ctx.lastField = 'body';
        updateState();
      } else if (subject.contains(range.commonAncestorContainer)) {
        ctx.ranges.subject = range.cloneRange();
        ctx.lastField = 'subject';
      }
    };

    function focusField(field, which) {
      const selection = document.getSelection();
      const saved = ctx.ranges[which];
      const inside = selection.rangeCount && field.contains(selection.getRangeAt(0).commonAncestorContainer);
      if (document.activeElement !== field) field.focus({ preventScroll: true });
      if (inside && document.activeElement === field) return;
      selection.removeAllRanges();
      if (saved && field.contains(saved.commonAncestorContainer)) {
        selection.addRange(saved);
      } else {
        const range = document.createRange();
        range.selectNodeContents(field);
        range.collapse(false);
        selection.addRange(range);
      }
    }

    function exec(command, value, css) {
      focusField(editor, 'body');
      const reach = REACHES_TAGS.has(command);
      if (reach) lockPills(editor, false);
      document.execCommand('styleWithCSS', false, Boolean(css));
      try {
        document.execCommand(command, false, value);
      } finally {
        if (reach) lockPills(editor, true);
      }
      if (command === 'removeFormat') {
        // also inside the tags in the selection
        const selection = document.getSelection();
        const range = selection.rangeCount ? selection.getRangeAt(0) : null;
        for (const pill of editor.querySelectorAll('.flx-blank')) {
          if (range && range.intersectsNode(pill)) {
            pill.removeAttribute('style');
            pill.textContent = LABELS[pill.dataset.blank] || pill.dataset.blank;
          }
        }
      }
      ctx.track();
      changed();
      updateState();
    }

    // ---- toolbar ----
    const toolbar = element('div', { className: 'toolbar' });
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Formatting');
    const pressed = {};
    function tool(name, title, onPress, options) {
      const button = element('button', { type: 'button', className: `tb${options && options.className ? ` ${options.className}` : ''}`, title });
      button.setAttribute('aria-label', title.replace(/ \(.*\)$/, ''));
      if (options && options.content) button.append(...options.content);
      else button.append(icon(name));
      if (options && options.menu) {
        button.append(icon('drop', 'dd'));
        button.setAttribute('aria-haspopup', 'true');
        button.setAttribute('aria-expanded', 'false');
      }
      if (options && options.toggle) {
        button.setAttribute('aria-pressed', 'false');
        pressed[options.toggle] = button;
      }
      button.addEventListener('mousedown', (event) => event.preventDefault()); // keep the selection in the message
      button.addEventListener('click', () => onPress(button));
      toolbar.append(button);
      return button;
    }
    const sep = () => toolbar.append(element('span', { className: 'tsep' }));

    function optionList(items, current, onPick) {
      const pop = element('div', { className: 'pop' });
      pop.setAttribute('role', 'menu');
      for (const [label, value, preview] of items) {
        const opt = element('button', { type: 'button', className: 'opt' }, [element('span', { className: 'tick', textContent: value === current ? '✓' : '' }), element('span', { textContent: label })]);
        opt.setAttribute('role', 'menuitem');
        if (preview) opt.lastChild.style.cssText = preview;
        opt.addEventListener('mousedown', (event) => event.preventDefault());
        opt.addEventListener('click', () => {
          closePop();
          onPick(value);
        });
        pop.append(opt);
      }
      return pop;
    }

    tool('undo', 'Undo (Ctrl+Z)', () => exec('undo'));
    tool('redo', 'Redo (Ctrl+Y)', () => exec('redo'));
    sep();
    const fontLabel = element('span', { textContent: 'Sans Serif' });
    const fontButton = tool('font', 'Font', (button) => {
      const current = (FONTS.find(([label]) => label === fontLabel.textContent) || FONTS[0])[1];
      const pop = optionList(FONTS.map(([label, value]) => [label, value, `font-family:${value}`]), current, (value) => exec('fontName', value, false));
      showPop(toolbar, button, pop);
    }, { className: 'font', content: [fontLabel], menu: true });
    void fontButton;
    tool('size', 'Size', (button) => {
      const pop = optionList(SIZES.map(([label, value, css]) => [label, value, `font-size:${css}`]), currentSize(), (value) => exec('fontSize', value, false));
      showPop(toolbar, button, pop);
    }, { menu: true });
    sep();
    tool('bold', 'Bold (Ctrl+B)', () => exec('bold'), { toggle: 'bold' });
    tool('italic', 'Italic (Ctrl+I)', () => exec('italic'), { toggle: 'italic' });
    tool('underline', 'Underline (Ctrl+U)', () => exec('underline'), { toggle: 'underline' });
    const colorBar = element('span', { className: 'colorbar' });
    colorBar.style.background = '#000000';
    tool('color', 'Text colour', (button) => {
      const pop = element('div', { className: 'pop colors' });
      for (const [title, command] of [['Background colour', 'hiliteColor'], ['Text colour', 'foreColor']]) {
        const grid = element('div', { className: 'swatches' });
        for (const colour of PALETTE) {
          const swatch = element('button', { type: 'button', title: colour });
          swatch.style.background = colour;
          swatch.setAttribute('aria-label', `${title} ${colour}`);
          swatch.addEventListener('mousedown', (event) => event.preventDefault());
          swatch.addEventListener('click', () => {
            closePop();
            exec(command, colour, true);
            if (command === 'foreColor') colorBar.style.background = colour;
          });
          grid.append(swatch);
        }
        pop.append(element('div', {}, [element('h4', { textContent: title }), grid]));
      }
      showPop(toolbar, button, pop);
    }, { className: 'color', content: [icon('color'), colorBar], menu: true });
    sep();
    tool('left', 'Align', (button) => {
      const pop = element('div', { className: 'pop icons' });
      for (const [name, command, title] of [['left', 'justifyLeft', 'Align left'], ['center', 'justifyCenter', 'Align centre'], ['right', 'justifyRight', 'Align right']]) {
        const opt = element('button', { type: 'button', className: 'opt', title }, [icon(name)]);
        opt.setAttribute('aria-label', title);
        opt.addEventListener('mousedown', (event) => event.preventDefault());
        opt.addEventListener('click', () => {
          closePop();
          exec(command, null, true);
        });
        pop.append(opt);
      }
      showPop(toolbar, button, pop);
    }, { menu: true });
    tool('numbered', 'Numbered list', () => exec('insertOrderedList'), { toggle: 'insertOrderedList' });
    tool('bullets', 'Bulleted list', () => exec('insertUnorderedList'), { toggle: 'insertUnorderedList' });
    tool('outdent', 'Indent less', () => exec('outdent', null, true));
    tool('indent', 'Indent more', () => exec('indent', null, true));
    tool('quote', 'Quote', () => toggleQuote());
    tool('strike', 'Strikethrough', () => exec('strikeThrough'), { toggle: 'strikeThrough' });
    tool('clear', 'Remove formatting', () => exec('removeFormat'));
    sep();
    const linkButton = tool('link', 'Insert link (Ctrl+K)', (button) => openLink(button));

    function currentSize() {
      const value = String(document.queryCommandValue('fontSize') || '');
      return SIZES.some(([, size]) => size === value) ? value : '2';
    }

    function updateState() {
      if (!editor.contains(document.activeElement) && document.activeElement !== editor) return;
      for (const [command, button] of Object.entries(pressed)) {
        let on = false;
        try {
          on = document.queryCommandState(command);
        } catch (_error) {
          on = false;
        }
        button.setAttribute('aria-pressed', String(on));
      }
      const face = String(document.queryCommandValue('fontName') || '').toLowerCase().replace(/["']/g, '');
      const font = FONTS.find(([, value]) => face && value.replace(/'/g, '').toLowerCase().split(',')[0].trim() === face.split(',')[0].trim());
      fontLabel.textContent = font ? font[0] : 'Sans Serif';
    }

    function quoteAt(node) {
      for (let el = node && (node.nodeType === 1 ? node : node.parentElement); el && el !== editor; el = el.parentElement) {
        if (el.tagName === 'BLOCKQUOTE' && /border-left/.test(el.getAttribute('style') || '')) return el;
      }
      return null;
    }

    function toggleQuote() {
      focusField(editor, 'body');
      const selection = document.getSelection();
      const existing = selection.rangeCount ? quoteAt(selection.getRangeAt(0).startContainer) : null;
      if (existing) {
        existing.replaceWith(...existing.childNodes);
      } else {
        document.execCommand('formatBlock', false, 'blockquote');
        const made = selection.rangeCount ? selection.getRangeAt(0).startContainer : null;
        for (let el = made && (made.nodeType === 1 ? made : made.parentElement); el && el !== editor; el = el.parentElement) {
          if (el.tagName === 'BLOCKQUOTE') {
            el.setAttribute('style', 'margin: 0 0 0 0.8ex; border-left: 1px solid #cccccc; padding-left: 1ex');
            break;
          }
        }
      }
      ctx.track();
      changed();
    }

    function linkAt(node) {
      for (let el = node && (node.nodeType === 1 ? node : node.parentElement); el && el !== editor; el = el.parentElement) {
        if (el.tagName === 'A') return el;
      }
      return null;
    }

    function openLink(button) {
      focusField(editor, 'body');
      const selection = document.getSelection();
      const range = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      const existing = range ? linkAt(range.startContainer) : null;
      const input = element('input', { type: 'text', placeholder: 'https://…', value: existing ? existing.getAttribute('href') || '' : '' });
      input.id = `link-${t.id}`;
      const apply = element('button', { type: 'button', className: 'small save unsaved', textContent: 'Apply' });
      const pop = element('div', { className: 'pop link' }, [
        element('label', { textContent: 'Link to (web address)', htmlFor: input.id }),
        element('div', { className: 'row' }, [input, apply]),
      ]);
      const restore = () => {
        editor.focus({ preventScroll: true });
        if (range) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
      };
      const done = () => {
        let url = input.value.trim();
        closePop();
        restore();
        if (!url) return;
        if (!/^(https?:|mailto:|tel:)/i.test(url)) url = /@/.test(url) && !/\//.test(url) ? `mailto:${url}` : `https://${url}`;
        if (existing) {
          existing.setAttribute('href', url);
          changed();
        } else if (range && !range.collapsed) {
          exec('createLink', url);
        } else {
          const a = element('a', { href: url, textContent: url.replace(/^mailto:/, '') });
          exec('insertHTML', a.outerHTML);
        }
      };
      apply.addEventListener('click', done);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          done();
        }
      });
      if (existing) {
        const unlink = element('button', { type: 'button', className: 'small unlink', textContent: 'Remove link' });
        unlink.addEventListener('click', () => {
          closePop();
          existing.replaceWith(...existing.childNodes);
          restore();
          changed();
        });
        pop.append(unlink);
      }
      if (showPop(toolbar, button, pop)) input.focus();
    }

    // ---- typing ----
    subject.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') event.preventDefault();
      if ((event.ctrlKey || event.metaKey) && /^[biu]$/i.test(event.key)) event.preventDefault(); // no formatting in a subject
    });
    subject.addEventListener('paste', (event) => {
      event.preventDefault();
      const text = (event.clipboardData.getData('text/plain') || '').replace(/\s+/g, ' ');
      document.execCommand('insertText', false, text);
      if (text.includes('{') && pillify(subject)) focusField(subject, 'subject');
      changed();
    });
    subject.addEventListener('input', changed);
    subject.addEventListener('focus', () => { ctx.lastField = 'subject'; });

    editor.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openLink(linkButton);
      }
    });
    editor.addEventListener('paste', (event) => {
      const html = event.clipboardData.getData('text/html');
      const text = event.clipboardData.getData('text/plain');
      event.preventDefault();
      if (html) {
        const box = document.createElement('template');
        box.innerHTML = html;
        tokensFromPills(box.content); // blanks copied from another template stay blanks
        const holder = document.createElement('div');
        holder.append(box.content);
        document.execCommand('insertHTML', false, E.sanitize(holder.innerHTML));
      } else {
        document.execCommand('insertText', false, text);
      }
      if (/\{/.test(html || text) && pillify(editor)) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        document.getSelection().removeAllRanges();
        document.getSelection().addRange(range);
      }
      changed();
    });
    editor.addEventListener('input', changed);
    editor.addEventListener('focus', () => { ctx.lastField = 'body'; });
    editor.addEventListener('keyup', updateState);
    editor.addEventListener('mouseup', updateState);

    // ---- blanks ----
    const chips = element('div', { className: 'chips' }, [element('span', { textContent: 'Insert:' })]);
    for (const blank of T.BUTTONS) {
      const chip = element('button', { type: 'button', className: 'chip', textContent: blank.label, title: `Adds ${blank.label}, e.g. “${blank.example}”` });
      chip.addEventListener('mousedown', (event) => event.preventDefault()); // keep the cursor where it is
      chip.addEventListener('click', () => {
        const field = ctx.lastField === 'subject' ? subject : editor;
        focusField(field, ctx.lastField === 'subject' ? 'subject' : 'body');
        insertPill(field, blank.key);
        ctx.track();
        changed();
      });
      chips.append(chip);
    }

    // ---- buttons ----
    const up = element('button', { type: 'button', className: 'small', textContent: '↑', title: 'Move up', disabled: index === 0 });
    const down = element('button', { type: 'button', className: 'small', textContent: '↓', title: 'Move down', disabled: index === templates.length - 1 });
    const save = element('button', { type: 'button', className: 'small save', textContent: 'Saved ✓', disabled: true });
    const remove = element('button', { type: 'button', className: 'small danger', textContent: 'Delete' });
    t.saveButton = save;
    showSaved(t, t.saved !== false);
    up.addEventListener('click', () => move(index, -1));
    down.addEventListener('click', () => move(index, 1));
    save.addEventListener('click', () => saveNow(t));
    remove.addEventListener('click', () => removeTemplate(t));

    nameInput.addEventListener('input', () => {
      t.name = nameInput.value;
      saveSoon(t);
    });

    const open = element('div', { className: 'eopen' }, [
      element('div', { className: 'egrid' }, [
        element('div', {}, [
          element('div', { className: 'ehead' }, [nameInput, collapse]),
          element('div', { className: 'erow' }, [element('span', { className: 'lbl', textContent: 'Subject' }), subject]),
          toolbar,
          editor,
          chips,
        ]),
        element('div', { className: 'epreview' }, [
          previewTitle,
          previewSubject,
          previewBody,
          element('div', { className: 'sig', textContent: '+ your Gmail signature' }),
          warn,
        ]),
      ]),
      element('div', { className: 'efoot' }, [up, down, save, remove]),
    ]);

    const card = element('section', { className: `card ecard${t.open ? ' open' : ''}` }, [closed, open]);
    card.dataset.id = t.id;
    const setOpen = (value, focus) => {
      const change = () => {
        t.open = value;
        card.classList.toggle('open', value);
        closed.setAttribute('aria-expanded', String(value));
        if (!value) {
          updateSummary();
          if (focus) closed.focus();
        } else if (focus) {
          nameInput.focus();
        }
      };
      if (globalThis.FlyMotion) globalThis.FlyMotion.fold(card, change); // fle-motion.js
      else change();
    };
    card.setOpen = setOpen;
    closed.addEventListener('click', () => setOpen(true, true));
    collapse.addEventListener('click', () => {
      if (pending.has(t.id)) saveNow(t);
      setOpen(false, true);
    });
    card.refresh = () => {
      refresh();
      if (!t.open) updateSummary();
    };
    card.ctx = ctx;
    updateSummary();
    refresh();
    return card;
  }

  // Which card's field has the cursor (for the toolbar / blank buttons).
  document.addEventListener('selectionchange', () => {
    const selection = document.getSelection();
    if (!selection || !selection.rangeCount) return;
    const node = selection.getRangeAt(0).commonAncestorContainer;
    const el = node.nodeType === 1 ? node : node.parentElement;
    const card = el && el.closest && el.closest('.ecard');
    if (card && card.ctx) card.ctx.track();
  });

  function refreshAll() {
    for (const card of list.querySelectorAll('.ecard')) card.refresh();
  }

  function render(focusId) {
    slideCards(list, () => draw(focusId)); // templates.js
  }
  function draw(focusId) {
    list.textContent = '';
    if (!templates.length) {
      list.append(element('div', { className: 'card empty', textContent: 'No email templates. Press “New email template” to write one.' }));
    }
    templates.forEach((t, index) => list.append(renderCard(t, index)));
    if (globalThis.FlyTplReorder) globalThis.FlyTplReorder.attach(list, reorder);
    document.getElementById('addEmail').disabled = templates.length >= E.MAX_TEMPLATES;
    if (focusId) {
      const card = list.querySelector(`[data-id="${focusId}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const name = card.querySelector('.tpl-name');
        if (name) name.focus({ preventScroll: true });
      }
    }
  }

  // New templates go at the top, open.
  async function addTemplate(item, focus, position = 0) {
    if (templates.length >= E.MAX_TEMPLATES) return null;
    const t = {
      id: T.newId(),
      name: String((item && item.name) || '').slice(0, 60),
      subject: String((item && item.subject) || '').slice(0, 300),
      body: E.sanitize(String((item && item.body) || '').slice(0, E.MAX_BODY)),
      open: Boolean(focus),
      saved: true,
    };
    templates.splice(Math.min(position, templates.length), 0, t);
    await store({ [S.itemPrefix + t.id]: itemOf(t) });
    await saveOrder();
    if (focus) render(t.id);
    return t;
  }

  // Deleted at once, with "Undo" for 10 seconds (fle-undo.js) to put it back where it was.
  async function removeTemplate(t) {
    const label = t.name.trim() ? `“${t.name.trim()}”` : 'Email template';
    const at = templates.indexOf(t);
    clearTimeout(pending.get(t.id));
    pending.delete(t.id);
    templates = templates.filter((x) => x !== t);
    await chrome.storage.local.remove(S.itemPrefix + t.id).catch(() => null);
    await saveOrder();
    render();
    if (globalThis.FlyUndo) globalThis.FlyUndo.show(`${label} deleted`, () => restoreTemplate(t, at));
  }

  async function restoreTemplate(t, at) {
    if (templates.some((x) => x.id === t.id) || templates.length >= E.MAX_TEMPLATES) return;
    templates.splice(Math.max(0, Math.min(at, templates.length)), 0, t);
    await store({ [S.itemPrefix + t.id]: itemOf(t) });
    await saveOrder();
    render();
  }

  // Dragged by the grip (tpl-reorder.js): the new order, saved; the moved one keeps the keyboard focus.
  async function reorder(ids, focusId) {
    const byId = new Map(templates.map((t) => [t.id, t]));
    templates = [...ids.map((id) => byId.get(id)).filter(Boolean), ...templates.filter((t) => !ids.includes(t.id))];
    await saveOrder();
    render();
    if (focusId) list.querySelector(`[data-id="${focusId}"] > .flx-grip`)?.focus();
  }

  async function move(index, step) {
    const to = index + step;
    if (to < 0 || to >= templates.length) return;
    [templates[index], templates[to]] = [templates[to], templates[index]];
    await saveOrder();
    render(templates[to].open ? templates[to].id : null);
  }

  function exportTemplates() {
    const items = templates.filter((t) => E.hasContent(t)).map(({ name, subject, body }) => ({ name, subject, body }));
    if (!items.length) {
      showStatus('Nothing to export yet.', true);
      return;
    }
    const data = { fle: 'email-templates', version: 1, templates: items };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const link = element('a', { href: URL.createObjectURL(blob), download: 'FLE email templates.json' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    showStatus(`Exported ${items.length} email template${items.length === 1 ? '' : 's'}.`);
  }

  async function importTemplates(file) {
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch (_error) {
      showStatus('That file isn’t an FLE email templates file.', true);
      return;
    }
    // A backup file ("Back up now") holds both kinds: this tab takes the emails.
    const incoming = data && data.fle === 'email-templates' && Array.isArray(data.templates) ? data.templates
      : data && data.fle === 'backup' && Array.isArray(data.emails) ? data.emails : null;
    // A text templates file: it goes to the Texts tab (templates.js).
    if (!incoming && data && data.fle === 'text-templates' && Array.isArray(data.templates) && typeof globalThis.importItems === 'function') {
      showTab('texts', true);
      await globalThis.importItems(data.templates);
      return;
    }
    if (!incoming) {
      showStatus('That file isn’t an FLE email templates file.', true);
      return;
    }
    await importItems(incoming);
  }
  // An email templates file picked on the Texts tab (templates.js): over to this tab, and in.
  globalThis.FlEmailsTab = Object.freeze({
    refresh: refreshAll, // your name, phone or email changed (templates.js)
    importHere(items) {
      showTab('emails', true);
      return importItems(items);
    },
  });

  // Adds templates at the top, in the given order. Ones you already have (same name, subject and
  // message) are skipped.
  async function importItems(incoming) {
    if (templates.length === 1 && !t0HasContent()) {
      await chrome.storage.local.remove(S.itemPrefix + templates[0].id).catch(() => null);
      templates = [];
    }
    const keyOf = (t) => [String(t.name || '').trim(), String(t.subject || '').trim(), E.sanitize(String(t.body || '')).trim()].join('\n');
    const have = new Set(templates.map(keyOf));
    let added = 0;
    let same = 0;
    for (const item of incoming) {
      if (!item || !E.hasContent({ subject: item.subject, body: E.sanitize(String(item.body || '')) }) && !String(item.name || '').trim()) continue;
      if (have.has(keyOf(item))) {
        same += 1;
        continue;
      }
      if (!(await addTemplate(item, false, added))) break;
      have.add(keyOf(item));
      added += 1;
    }
    render();
    const already = same ? ` (${same} you already had)` : '';
    showStatus(added ? `Imported ${added} email template${added === 1 ? '' : 's'}${already}.` : `No templates were added${already}.`, !added && !same);
    return { added, same };
  }

  const t0HasContent = () => templates[0] && (templates[0].name.trim() || E.hasContent(templates[0]));

  async function load() {
    const session = await chrome.storage.session.get('flxTemplatesLead').catch(() => ({}));
    previewLead = session && session.flxTemplatesLead && session.flxTemplatesLead.values ? session.flxTemplatesLead : null;
    const saved = await E.loadAll();
    if (!saved || !saved.order) {
      // First visit: start with one blank email template.
      templates = [];
      await addTemplate({}, false);
      templates[0].open = true;
    } else {
      templates = saved.items.map((item) => Object.assign(item, { open: !E.hasContent(item), saved: true })); // saved ones start minimized
    }
    render();
  }

  // Minimizes every open email template with a subject or message (saving it first), except `keep`.
  function minimizeEmails(keep) {
    let changed = false;
    for (const t of templates) {
      if (!t.open || !E.hasContent(t)) continue;
      const card = list.querySelector(`[data-id="${t.id}"]`);
      if (card && card === keep) continue;
      if (pending.has(t.id)) saveNow(t);
      if (card && card.setOpen) card.setOpen(false);
      else t.open = false;
      changed = true;
    }
    return changed;
  }
  watchMoveOn(list, minimizeEmails); // templates.js
  watchElsewhere({
    area: 'local',
    prefix: S.itemPrefix,
    order: S.order,
    items: () => templates,
    busy: () => writing > 0 || pending.size > 0,
    read: (id, saved) => Object.assign(id ? { id } : {}, { name: String(saved.name || ''), subject: String(saved.subject || ''), body: String(saved.body || '') }),
    show(items, changedIds) {
      templates = items;
      redrawCards(list, templates, changedIds, renderCard, () => render(), reorder);
    },
  }); // templates.js

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    if (changes.flxTemplatesLead) {
      const lead = changes.flxTemplatesLead.newValue;
      previewLead = lead && lead.values ? lead : null;
      refreshAll();
    }
    if (changes[TAB_REQUEST]) takeTabRequest(changes[TAB_REQUEST].newValue);
  });

  // ---------- signature for blasts ----------
  const signatureBox = document.getElementById('signature');
  const signatureSaved = document.getElementById('sigSaved');
  let signatureTimer = null;
  chrome.storage.local.get('flxEmailSignature').then((stored) => {
    signatureBox.innerHTML = E.sanitize(stored.flxEmailSignature || '');
  });
  const saveSignature = () => {
    clearTimeout(signatureTimer);
    signatureSaved.textContent = '';
    signatureTimer = setTimeout(() => {
      const html = /^(\s|<br\s*\/?>)*$/i.test(signatureBox.innerHTML) ? '' : E.sanitize(signatureBox.innerHTML);
      chrome.storage.local.set({ flxEmailSignature: html }).then(() => { signatureSaved.textContent = 'Saved ✓'; });
    }, SAVE_DELAY_MS);
  };
  signatureBox.addEventListener('input', saveSignature);
  signatureBox.addEventListener('paste', (event) => {
    event.preventDefault();
    const html = event.clipboardData.getData('text/html');
    if (html) document.execCommand('insertHTML', false, E.sanitize(html));
    else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
    saveSignature();
  });
  document.getElementById('addEmail').addEventListener('click', () => addTemplate({}, true));
  document.getElementById('exportEmails').addEventListener('click', exportTemplates);
  const importFile = document.getElementById('importEmailsFile');
  document.getElementById('importEmails').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', () => {
    if (importFile.files[0]) importTemplates(importFile.files[0]);
    importFile.value = '';
  });
  window.addEventListener('beforeunload', () => {
    for (const [id, timer] of pending) {
      clearTimeout(timer);
      const t = templates.find((x) => x.id === id);
      if (t) chrome.storage.local.set({ [S.itemPrefix + id]: itemOf(t) });
    }
  });

  load();
})();
