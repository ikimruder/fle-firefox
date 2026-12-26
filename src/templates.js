// The Text templates page (FLE menu → Text templates): your name, phone and email, and your templates.
// Everything is saved to chrome.storage.sync as you type (see text-templates-core.js STORAGE).
'use strict';

const T = globalThis.FlTextTemplatesCore;
const S = T.STORAGE;
const SAVE_DELAY_MS = 1000; // Chrome allows about 2 saves a second to synced settings
const MAX_TEMPLATES = 50;

const list = document.getElementById('list');
// Your name, phone and email: the box, and where it's saved.
const MINE_INPUTS = T.MINE.map((item) => ({ ...item, input: document.getElementById({ [S.myName]: 'myName', [S.myPhone]: 'myPhone', [S.myEmail]: 'myEmail' }[item.store]) }));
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

let writing = 0; // saves on their way (refreshFromStorage waits for them)
function store(values) {
  writing += 1;
  return chrome.storage.sync
    .set(values)
    .then(() => showStatus('Saved'))
    .catch((error) => showStatus(`Couldn’t save: ${error && error.message ? error.message : error}`, true))
    .finally(() => { writing -= 1; });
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

// What the previews are filled in with (both tabs): the lead's details or the example, and yours.
function sampleValues(lead) {
  const values = Object.assign({}, lead ? lead.values : T.examples());
  for (const { key, input } of MINE_INPUTS) values[key] = input.value.trim() || (lead ? '' : values[key]);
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
    const filled = T.fill(area.value, sampleValues(previewLead));
    previewText.textContent = filled.text.trim() ? filled.text : '';
    const notes = [];
    if (filled.unknown.length) notes.push(`FLE doesn’t know ${filled.unknown.join(', ')}. Use the buttons above to add blanks.`);
    const notOnLead = previewLead ? filled.missing.filter((key) => !T.isMine(key)) : [];
    if (notOnLead.length) notes.push(`Not on this lead: ${notOnLead.join(', ')}.`);
    const mine = previewLead ? T.mineMissing(filled.missing) : '';
    if (mine) notes.push(`Add your ${mine} above.`);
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
  for (const blank of T.BUTTONS) {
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
    const change = () => {
      template.open = value;
      card.classList.toggle('open', value);
      closed.setAttribute('aria-expanded', String(value));
      updateSummary();
      if (focus) (value ? area : closed).focus();
    };
    if (globalThis.FlyMotion) globalThis.FlyMotion.fold(card, change); // fle-motion.js
    else change();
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

// Cards that change place (moved, deleted, put back) slide there; one that's new fades in.
function render(focusId) {
  slideCards(list, () => draw(focusId));
}
function slideCards(box, change) {
  const M = globalThis.FlyMotion;
  if (!M || !box.querySelector('.card[data-id]')) {
    change(); // the first time
    return;
  }
  const cards = () => new Map([...box.querySelectorAll(':scope > .card[data-id]')].map((card) => [card.dataset.id, card]));
  for (const card of M.flip(cards, change)) M.rise(card, 0);
}
function draw(focusId) {
  list.textContent = '';
  if (!templates.length) {
    list.append(element('div', { className: 'card empty', textContent: 'No templates. Press “New template” to write one.' }));
  }
  templates.forEach((template, index) => list.append(renderCard(template, index)));
  if (globalThis.FlyTplReorder) globalThis.FlyTplReorder.attach(list, reorder);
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

// Deleted at once, with "Undo" for 10 seconds (fle-undo.js) to put it back where it was.
async function removeTemplate(template) {
  const label = template.name.trim() ? `“${template.name.trim()}”` : 'Template';
  const at = templates.indexOf(template);
  clearTimeout(pending.get(template.id));
  pending.delete(template.id);
  templates = templates.filter((t) => t !== template);
  await chrome.storage.sync.remove(S.itemPrefix + template.id).catch(() => null);
  await saveOrder();
  render();
  if (globalThis.FlyUndo) globalThis.FlyUndo.show(`${label} deleted`, () => restoreTemplate(template, at));
}

async function restoreTemplate(template, at) {
  if (templates.some((t) => t.id === template.id) || templates.length >= MAX_TEMPLATES) return;
  templates.splice(Math.max(0, Math.min(at, templates.length)), 0, template);
  await store({ [S.itemPrefix + template.id]: { name: template.name, body: template.body } });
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
  // An email templates file: it goes to the Emails tab (templates-emails.js).
  if (data && data.fle === 'email-templates' && Array.isArray(data.templates) && globalThis.FlEmailsTab) {
    await globalThis.FlEmailsTab.importHere(data.templates);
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
  await showMine(true);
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
  if (globalThis.FlEmailsTab) globalThis.FlEmailsTab.refresh(); // your details are in the boxes now
}

// Changed somewhere else while this page is open (another computer, through your Drive; another tab):
// that version is shown here too, so typing in this page never puts an old one back. Waits while
// something you typed is still being saved. Used by both tabs (templates-emails.js too).
// tab: { area, prefix, order, items(), busy(), read(id, saved), show(items, changedIds) }
function watchElsewhere(tab) {
  let timer = null;
  const text = (saved) => JSON.stringify(tab.read('', saved));
  const refreshFromStorage = async () => {
    timer = null;
    if (tab.busy()) {
      timer = setTimeout(refreshFromStorage, 1500);
      return;
    }
    const all = await chrome.storage[tab.area].get(null).catch(() => null);
    if (!all || !Array.isArray(all[tab.order]) || tab.busy()) return;
    const here = new Map(tab.items().map((t) => [t.id, t]));
    const changed = [];
    const items = all[tab.order].filter((id) => all[tab.prefix + id]).map((id) => {
      const fresh = tab.read(id, all[tab.prefix + id]);
      const mine = here.get(id);
      if (!mine) return Object.assign(fresh, { open: false, saved: true });
      if (text(mine) !== text(fresh)) changed.push(id);
      return Object.assign(mine, fresh);
    });
    const sameList = items.length === tab.items().length && items.every((t, i) => t === tab.items()[i]);
    if (!sameList || changed.length) tab.show(items, sameList ? changed : null);
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== tab.area) return;
    const elsewhere = Object.entries(changes).some(([key, { newValue }]) => {
      if (key === tab.order) return JSON.stringify(newValue || []) !== JSON.stringify(tab.items().map((t) => t.id));
      if (!key.startsWith(tab.prefix)) return false;
      const mine = tab.items().find((t) => t.id === key.slice(tab.prefix.length));
      return newValue ? !mine || text(mine) !== text(newValue) : Boolean(mine);
    });
    if (!elsewhere) return;
    clearTimeout(timer);
    timer = setTimeout(refreshFromStorage, 400);
  });
}
// Only the cards that changed are drawn again (null: the list itself changed, so all of it).
function redrawCards(listElement, items, changedIds, renderOne, renderAll, onReorder) {
  if (!changedIds) {
    renderAll();
    return;
  }
  for (const id of changedIds) {
    const old = listElement.querySelector(`.card[data-id="${id}"]`);
    const index = items.findIndex((t) => t.id === id);
    if (old && index >= 0) old.replaceWith(renderOne(items[index], index));
  }
  if (globalThis.FlyTplReorder) globalThis.FlyTplReorder.attach(listElement, onReorder);
}
watchElsewhere({
  area: 'sync',
  prefix: S.itemPrefix,
  order: S.order,
  items: () => templates,
  busy: () => writing > 0 || pending.size > 0,
  read: (id, saved) => Object.assign(id ? { id } : {}, { name: String(saved.name || ''), body: String(saved.body || '') }),
  show(items, changedIds) {
    templates = items;
    redrawCards(list, templates, changedIds, renderCard, () => render(), reorder);
  },
});

// Opened again from another lead while this page is open: switch the previews to that lead.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !changes.flxTemplatesLead) return;
  const lead = changes.flxTemplatesLead.newValue;
  previewLead = lead && lead.values ? lead : null;
  refreshAll();
});

// ---- Your name, phone and email ----
const minePending = new Map(); // storage key → timer, until it's saved
const EMAIL_LOOKS_RIGHT = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function checkEmail() {
  const value = document.getElementById('myEmail').value.trim();
  document.getElementById('emailCheck').hidden = !value || EMAIL_LOOKS_RIGHT.test(value);
}
// Fills the boxes from what's saved (also when they change on another computer or tab), except one
// you're typing in or that's about to be saved.
async function showMine(first) {
  const free = MINE_INPUTS.filter(({ store: saveKey }) => first || !minePending.has(saveKey)); // (before reading what's saved)
  const mine = await T.loadMine();
  for (const { key, store: saveKey, input } of free) {
    if (first || (document.activeElement !== input && !minePending.has(saveKey))) input.value = mine[key];
  }
  if (document.activeElement !== document.getElementById('myEmail')) checkEmail();
}
function saveMineNow(saveKey, input) {
  const timer = minePending.get(saveKey);
  clearTimeout(timer);
  return store({ [saveKey]: input.value.trim() }).then(() => {
    if (minePending.get(saveKey) === timer) minePending.delete(saveKey); // (unless you typed on meanwhile)
    if (saveKey === S.myEmail && !input.value.trim()) return showMine(false); // emptied: your sign-in email again
    return undefined;
  });
}
for (const { store: saveKey, input } of MINE_INPUTS) {
  input.addEventListener('input', () => {
    refreshAll();
    if (globalThis.FlEmailsTab) globalThis.FlEmailsTab.refresh();
    document.getElementById('emailCheck').hidden = true; // checked once you're done typing
    clearTimeout(minePending.get(saveKey));
    minePending.set(saveKey, setTimeout(() => saveMineNow(saveKey, input), SAVE_DELAY_MS));
  });
  input.addEventListener('blur', () => {
    checkEmail();
    if (minePending.has(saveKey)) saveMineNow(saveKey, input);
    else if (!input.value.trim()) showMine(false);
  });
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (!(area === 'sync' && T.MINE_STORES.some((key) => changes[key])) && !(area === 'local' && changes[T.ACCOUNT])) return;
  showMine(false).then(() => {
    refreshAll();
    if (globalThis.FlEmailsTab) globalThis.FlEmailsTab.refresh();
  });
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
  for (const { store: saveKey, input } of MINE_INPUTS) if (minePending.has(saveKey)) saveMineNow(saveKey, input);
  for (const [id, timer] of pending) {
    clearTimeout(timer);
    const template = templates.find((t) => t.id === id);
    if (template) chrome.storage.sync.set({ [S.itemPrefix + id]: { name: template.name, body: template.body } });
  }
});

load();
