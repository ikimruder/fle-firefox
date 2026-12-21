// The Text templates page (FLE menu → Text templates): your name, and your templates.
// Everything is saved to chrome.storage.sync as you type (see text-templates-core.js STORAGE).
'use strict';

const T = globalThis.FlTextTemplatesCore;
const S = T.STORAGE;
const SAVE_DELAY_MS = 1000; // Chrome allows about 2 saves a second to synced settings
const MAX_TEMPLATES = 50;

const list = document.getElementById('list');
const myNameInput = document.getElementById('myName');
const status = document.getElementById('status');
let templates = []; // [{ id, name, body, open, saved }]
let previewLead = null; // the lead this page was opened from, if any ({ values, label, leadId })
let statusTimer = null;

function showStatus(text, isError) {
  status.textContent = text;
  status.classList.toggle('error', Boolean(isError));
  clearTimeout(statusTimer);
  if (!isError) statusTimer = setTimeout(() => { status.textContent = ''; }, 1800);
}

function store(values) {
  return chrome.storage.sync
    .set(values)
    .then(() => showStatus('Saved'))
    .catch((error) => showStatus(`Couldn’t save: ${error && error.message ? error.message : error}`, true));
}

function saveOrder() {
  return store({ [S.order]: templates.map((t) => t.id) });
}

const pending = new Map();
function showSaved(template, saved) {
  template.saved = saved;
  if (template.updateSummary) template.updateSummary();
  const button = template.saveButton;
  if (!button) return;
  button.textContent = saved ? 'Saved ✓' : 'Save';
  button.disabled = saved;
  button.classList.toggle('unsaved', !saved);
}

function saveTemplateNow(template) {
  clearTimeout(pending.get(template.id));
  pending.delete(template.id);
  return store({ [S.itemPrefix + template.id]: { name: template.name, body: template.body } }).then(() => {
    if (!pending.has(template.id)) showSaved(template, true);
  });
}

// Changes also save by themselves after a short pause; the Save button saves right away.
function saveTemplateSoon(template) {
  showSaved(template, false);
  clearTimeout(pending.get(template.id));
  pending.set(template.id, setTimeout(() => saveTemplateNow(template), SAVE_DELAY_MS));
}

function sampleValues() {
  if (previewLead) return Object.assign({}, previewLead.values, { 'my name': myNameInput.value.trim() });
  const values = T.examples();
  values['my name'] = myNameInput.value.trim() || values['my name'];
  return values;
}

function refreshAll() {
  for (const card of list.querySelectorAll('.card[data-id]')) card.refresh();
}

function element(tag, props, children) {
  const node = document.createElement(tag);
  Object.assign(node, props || {});
  for (const child of children || []) node.append(child);
  return node;
}

const ICONS = { drop: 'M7 10l5 5 5-5z', up: 'M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z' };
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// Saved templates sit minimized and dimmed; click one to open it. Moving on from an open one (clicking
// or tabbing to anything outside it: another template, "New template", your name, the tabs…) saves it
// and minimizes it, so it's clear it's done. Clicking empty space leaves it open. The card you clicked
// stays where it was on screen. Used by both tabs (templates-emails.js too).
function watchMoveOn(listElement, minimizeOthers) {
  const INTERACTIVE = 'button, input, textarea, select, a[href], [contenteditable="true"], [role="tab"]';
  let pointerDown = false;
  const handle = (target) => {
    if (!(target instanceof Element) || !target.closest(INTERACTIVE)) return;
    const card = target.closest('.ecard');
    const keep = card && listElement.contains(card) ? card : null;
    const before = keep ? keep.getBoundingClientRect().top : 0;
    if (!minimizeOthers(keep)) return;
    if (keep && keep.isConnected) {
      const shift = keep.getBoundingClientRect().top - before;
      if (shift) window.scrollBy(0, shift);
    }
  };
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', () => setTimeout(() => { pointerDown = false; }, 0), true);
  document.addEventListener('click', (event) => {
    pointerDown = false;
    handle(event.target);
  }, true);
  document.addEventListener('focusin', (event) => {
    if (!pointerDown) handle(event.target); // a click is handled on click, after the mouse is up
  }, true);
}

function insertAtCursor(area, text) {
  area.focus();
  const start = area.selectionStart;
  const end = area.selectionEnd;
  area.setRangeText(text, start, end, 'end');
  area.dispatchEvent(new Event('input', { bubbles: true }));
}

function renderCard(template, index) {
  // Minimized: one dimmed row (name, first line, Saved ✓); click to open.
  const sumName = element('span', { className: 'sum-name' });
  const sumLine = element('span', { className: 'sum-subject' });
  const sumState = element('span', { className: 'sum-state' });
  const closed = element('button', { type: 'button', className: 'eclosed' }, [
    element('span', { className: 'sum' }, [sumName, sumLine]),
    element('span', { className: 'sum-side' }, [sumState, element('span', { className: 'sum-hint', textContent: 'Click to edit' })]),
    icon('drop'),
  ]);
  closed.setAttribute('aria-expanded', 'false');
  const updateSummary = () => {
    sumName.textContent = template.name.trim() || 'Untitled template';
    const firstLine = template.body.split('\n').map((line) => line.trim()).find(Boolean);
    sumLine.textContent = firstLine || '(no text yet)';
    sumState.textContent = template.saved === false ? 'Not saved yet' : 'Saved ✓';
    sumState.classList.toggle('unsaved', template.saved === false);
  };
  template.updateSummary = updateSummary;

  const nameInput = element('input', { type: 'text', className: 'tpl-name', value: template.name, placeholder: 'Template name, e.g. New lead', maxLength: 60 });
  nameInput.setAttribute('aria-label', 'Template name');
  const collapse = element('button', { type: 'button', className: 'collapse', title: 'Minimize (it stays saved)' }, [icon('up')]);
  collapse.setAttribute('aria-label', 'Minimize this template');
  const area = element('textarea', { value: template.body, placeholder: 'Write your text here. Use the buttons above to add blanks like {first name}.' });
  area.setAttribute('aria-label', 'Template text');
  const previewText = element('div', { className: 'text' });
  const warn = element('div', { className: 'warn', hidden: true });
  const count = element('span', { className: 'count' });

  const refresh = () => {
    const filled = T.fill(area.value, sampleValues());
    previewText.textContent = filled.text.trim() ? filled.text : '';
    const notes = [];
    if (filled.unknown.length) notes.push(`FLE doesn’t know ${filled.unknown.join(', ')}. Use the buttons above to add blanks.`);
    const notOnLead = previewLead ? filled.missing.filter((key) => key !== 'my name') : [];
    if (notOnLead.length) notes.push(`Not on this lead: ${notOnLead.join(', ')}.`);
    if (filled.missing.includes('my name') && previewLead) notes.push('Add your name above.');
    warn.hidden = !notes.length;
    warn.textContent = notes.join(' ');
    const length = [...filled.text].length;
    count.textContent = length ? `${length} character${length === 1 ? '' : 's'}` : '';
  };

  nameInput.addEventListener('input', () => {
    template.name = nameInput.value;
    saveTemplateSoon(template);
  });
  area.addEventListener('input', () => {
    template.body = area.value;
    refresh();
    saveTemplateSoon(template);
  });

  const chips = element('div', { className: 'chips' }, [element('span', { textContent: 'Insert:' })]);
  for (const blank of T.BLANKS) {
    const chip = element('button', { type: 'button', className: 'chip', textContent: blank.label, title: `Adds {${blank.key}}, e.g. “${blank.example}”` });
    chip.addEventListener('mousedown', (event) => event.preventDefault()); // keep the cursor in the text box
    chip.addEventListener('click', () => insertAtCursor(area, `{${blank.key}}`));
    chips.append(chip);
  }

  const up = element('button', { type: 'button', className: 'small', textContent: '↑', title: 'Move up', disabled: index === 0 });
  const down = element('button', { type: 'button', className: 'small', textContent: '↓', title: 'Move down', disabled: index === templates.length - 1 });
  const save = element('button', { type: 'button', className: 'small save', textContent: 'Saved ✓', disabled: true });
  template.saveButton = save;
  save.addEventListener('click', () => saveTemplateNow(template));
  const remove = element('button', { type: 'button', className: 'small danger', textContent: 'Delete' });
  up.addEventListener('click', () => move(index, -1));
  down.addEventListener('click', () => move(index, 1));
  remove.addEventListener('click', () => removeTemplate(template));

  const open = element('div', { className: 'eopen' }, [
    element('div', { className: 'ehead' }, [nameInput, collapse]),
    chips,
    area,
    element('div', { className: 'preview' }, [element('span', { className: 'label', textContent: 'Preview' }), previewText]),
    warn,
    element('div', { className: 'foot' }, [count, element('div', { className: 'actions' }, [up, down, save, remove])]),
  ]);
  const card = element('section', { className: `card ecard tcard${template.open ? ' open' : ''}` }, [closed, open]);
  card.dataset.id = template.id;
  card.setOpen = (value, focus) => {
    template.open = value;
    card.classList.toggle('open', value);
    closed.setAttribute('aria-expanded', String(value));
    updateSummary();
    if (focus) (value ? area : closed).focus();
  };
  closed.addEventListener('click', () => card.setOpen(true, true));
  collapse.addEventListener('click', () => {
    if (pending.has(template.id)) saveTemplateNow(template);
    card.setOpen(false, true);
  });
  card.refresh = refresh;
  updateSummary();
  refresh();
  return card;
}

// Minimizes every open template that has text (saving it first), except the one in `keep`.
function minimizeTexts(keep) {
  let changed = false;
  for (const template of templates) {
    if (!template.open || !template.body.trim()) continue;
    const card = list.querySelector(`[data-id="${template.id}"]`);
    if (card && card === keep) continue;
    if (pending.has(template.id)) saveTemplateNow(template);
    if (card) card.setOpen(false);
    else template.open = false;
    changed = true;
  }
  return changed;
}

function render(focusId) {
  list.textContent = '';
  if (!templates.length) {
    list.append(element('div', { className: 'card empty', textContent: 'No templates. Press “New template” to write one.' }));
  }
  templates.forEach((template, index) => list.append(renderCard(template, index)));
  document.getElementById('add').disabled = templates.length >= MAX_TEMPLATES;
  if (focusId) {
    const card = list.querySelector(`[data-id="${focusId}"]`);
    if (card) {
      if (!card.classList.contains('open')) card.setOpen(true);
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.querySelector('.tpl-name').focus({ preventScroll: true });
    }
  }
}

// New templates go at the top (position 0), above the ones already saved.
async function addTemplate(name, body, focus, position = 0) {
  if (templates.length >= MAX_TEMPLATES) return null;
  // New ones open; imported ones (with text) come in minimized.
  const template = { id: T.newId(), name: name || '', body: body || '', open: Boolean(focus) || !String(body || '').trim(), saved: true };
  templates.splice(Math.min(position, templates.length), 0, template);
  await store({ [S.itemPrefix + template.id]: { name: template.name, body: template.body } });
  await saveOrder();
  if (focus) render(template.id);
  return template;
}

async function removeTemplate(template) {
  const label = template.name.trim() ? `“${template.name.trim()}”` : 'this template';
  if (template.body.trim() && !window.confirm(`Delete ${label}?`)) return;
  clearTimeout(pending.get(template.id));
  pending.delete(template.id);
  templates = templates.filter((t) => t !== template);
  await chrome.storage.sync.remove(S.itemPrefix + template.id).catch(() => null);
  await saveOrder();
  render();
}

async function move(index, step) {
  const to = index + step;
  if (to < 0 || to >= templates.length) return;
  [templates[index], templates[to]] = [templates[to], templates[index]];
  await saveOrder();
  render(templates[to].id);
}

function exportTemplates() {
  const data = { fle: 'text-templates', version: 1, templates: templates.filter((t) => t.body.trim()).map(({ name, body }) => ({ name, body })) };
  if (!data.templates.length) {
    showStatus('Nothing to export yet.', true);
    return;
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const link = element('a', { href: URL.createObjectURL(blob), download: 'FLE text templates.json' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  showStatus(`Exported ${data.templates.length} template${data.templates.length === 1 ? '' : 's'}.`);
}

async function importTemplates(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (_error) {
    showStatus('That file isn’t an FLE templates file.', true);
    return;
  }
  // A backup file ("Back up now") holds both kinds: this tab takes the texts.
  if (data && data.fle === 'backup' && Array.isArray(data.texts)) {
    await importItems(data.texts);
    return;
  }
  if (!(data && data.fle === 'text-templates' && Array.isArray(data.templates))) {
    showStatus('That file isn’t an FLE templates file.', true);
    return;
  }
  await importItems(data.templates);
}

// Adds templates at the top, in the given order. Ones you already have (same name and text) are skipped.
async function importItems(incoming) {
  // Drop the blank starter template if it's still empty.
  if (templates.length === 1 && !templates[0].name.trim() && !templates[0].body.trim()) {
    await chrome.storage.sync.remove(S.itemPrefix + templates[0].id).catch(() => null);
    templates = [];
  }
  const have = new Set(templates.map((t) => `${t.name.trim()}\n${t.body.trim()}`));
  let added = 0;
  let same = 0;
  for (const item of incoming) {
    const name = String((item && item.name) || '').slice(0, 60);
    const body = String((item && item.body) || '').slice(0, 2000);
    if (!body.trim()) continue;
    const key = `${name.trim()}\n${body.trim()}`;
    if (have.has(key)) {
      same += 1;
      continue;
    }
    if (!(await addTemplate(name, body, false, added))) break; // at the top, in the file's order
    have.add(key);
    added += 1;
  }
  render();
  const already = same ? ` (${same} you already had)` : '';
  showStatus(added ? `Imported ${added} template${added === 1 ? '' : 's'}${already}.` : `No templates were added${already}.`, !added && !same);
  return { added, same };
}

async function load() {
  const session = await chrome.storage.session.get('flxTemplatesLead').catch(() => ({}));
  previewLead = session && session.flxTemplatesLead && session.flxTemplatesLead.values ? session.flxTemplatesLead : null;
  const all = await chrome.storage.sync.get(null);
  myNameInput.value = all[S.myName] || '';
  const order = Array.isArray(all[S.order]) ? all[S.order] : null;
  if (!order) {
    // First visit: start with one blank template.
    templates = [];
    await addTemplate('', '', false);
  } else {
    templates = order
      .filter((id) => all[S.itemPrefix + id])
      .map((id) => ({ id, name: all[S.itemPrefix + id].name || '', body: all[S.itemPrefix + id].body || '' }))
      .map((template) => Object.assign(template, { open: !template.body.trim(), saved: true })); // saved ones start minimized
  }
  render();
}

// Opened again from another lead while this page is open: switch the previews to that lead.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes.flxTemplatesLead) return;
  const lead = changes.flxTemplatesLead.newValue;
  previewLead = lead && lead.values ? lead : null;
  refreshAll();
});

let nameTimer = null;
myNameInput.addEventListener('input', () => {
  refreshAll();
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => store({ [S.myName]: myNameInput.value.trim() }), SAVE_DELAY_MS);
});
document.getElementById('add').addEventListener('click', () => addTemplate('', '', true));
watchMoveOn(list, minimizeTexts);
document.getElementById('export').addEventListener('click', exportTemplates);
const importFile = document.getElementById('importFile');
document.getElementById('import').addEventListener('click', () => importFile.click());
importFile.addEventListener('change', () => {
  if (importFile.files[0]) importTemplates(importFile.files[0]);
  importFile.value = '';
});
// Save anything still waiting when the page is closed.
window.addEventListener('beforeunload', () => {
  for (const [id, timer] of pending) {
    clearTimeout(timer);
    const template = templates.find((t) => t.id === id);
    if (template) chrome.storage.sync.set({ [S.itemPrefix + id]: { name: template.name, body: template.body } });
  }
});

load();
