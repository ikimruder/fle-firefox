// CRM lead page: a PQ sent from Sabre ("Send to…", sabre-send.js → background.js → flxSendPq).
// On that lead's page (the tab in front), FLE presses Add PQ and fills *IA, *VI and Pub Price (when
// the WPNC gave one). Prices and saving stay with you. Used once, within 3 minutes of sending.
(() => {
  'use strict';
  if (globalThis.FlyPqSend) return;
  globalThis.FlyPqSend = true;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('pq-send'); // fle-selfcheck.js
  const KEY = 'flxSendPq';
  const FRESH_MS = 3 * 60 * 1000;
  const LEAD = /^\/leads\/(\d{4,12})\/?$/;
  const MODAL = '#kt_modal_add_price_quote';
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let busy = false;

  async function waitFor(find, ms) {
    const end = Date.now() + ms;
    for (;;) {
      const found = find();
      if (found || Date.now() > end) return found || null;
      await sleep(200);
    }
  }
  async function pending() {
    try {
      const item = (await chrome.storage.local.get(KEY))[KEY];
      const lead = LEAD.exec(location.pathname);
      return item && lead && item.leadId === lead[1] && Date.now() - Number(item.at) < FRESH_MS ? item : null;
    } catch (_error) {
      return null; // FLE was reloaded: this page still runs the old copy
    }
  }
  // The CRM's form is Vue: set the value the way typing does.
  function type(field, value) {
    const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const labelled = (modal, text) => [...modal.querySelectorAll('label span, label')].find((el) => el.textContent.trim() === text) || null;
  // "*IA" / "*VI": the box in the same form row as the label.
  function boxFor(modal, text) {
    const label = labelled(modal, text);
    const row = label && (label.closest('.fv-row') || label.closest('label').parentElement);
    return row ? row.querySelector('textarea, input') : null;
  }
  // "Pub Price": the box in its column; for a mixed (adult / child) price table, the first box under it.
  function pubPriceBox(modal) {
    const label = labelled(modal, 'Pub Price');
    if (!label) return null;
    const column = label.closest('label') ? label.closest('label').parentElement : null;
    const inColumn = column && column.querySelector('input');
    if (inColumn) return inColumn;
    const grid = label.closest('.total-grid');
    return grid ? grid.querySelector('input') : null;
  }
  const addPqButton = () => [...document.querySelectorAll('button')].find((b) => /^\s*Add PQ\s*$/.test(b.textContent) && b.getClientRects().length) || null;

  function note(text, bad) {
    let box = document.getElementById('flx-pq-send-note');
    if (!box) {
      box = document.createElement('div');
      box.id = 'flx-pq-send-note';
      box.setAttribute('role', 'status');
      document.body.append(box);
    }
    box.textContent = text;
    box.style.cssText =
      'position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;max-width:520px;padding:9px 14px;border-radius:9px;' +
      `background:${bad ? '#8c381e' : '#335b4e'};color:#fff;font:600 13px/1.35 Arial,Helvetica,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25)`;
    clearTimeout(box.flxTimer);
    box.flxTimer = setTimeout(() => box.remove(), 7000);
  }

  async function run() {
    if (busy || document.visibilityState !== 'visible') return;
    const sent = await pending();
    if (!sent) return;
    busy = true;
    try {
      await chrome.storage.local.remove(KEY); // once: a reload doesn't add it again
      let modal = document.querySelector(`${MODAL}.show`);
      if (!modal) {
        const add = await waitFor(() => {
          const b = addPqButton();
          return b && !b.disabled ? b : null;
        }, 15000);
        if (!add) {
          note('Add PQ isn’t available on this lead, so nothing was filled.', true);
          return;
        }
        add.click();
        modal = await waitFor(() => document.querySelector(`${MODAL}.show`), 6000);
      }
      if (!modal) {
        note('The Add PQ window didn’t open, so nothing was filled.', true);
        return;
      }
      const ia = await waitFor(() => boxFor(modal, '*IA'), 4000);
      const vi = boxFor(modal, '*VI');
      if (!ia || !vi) {
        note('Couldn’t find the *IA / *VI boxes in Add PQ.', true);
        return;
      }
      type(ia, sent.ia);
      type(vi, sent.vi);
      let pubDone = false;
      if (sent.pub) {
        const pub = await waitFor(() => pubPriceBox(modal), 3000);
        if (pub) {
          type(pub, String(sent.pub));
          pub.dispatchEvent(new Event('blur', { bubbles: true }));
          pubDone = true;
        }
      }
      note(`Filled from Sabre: *IA, *VI${pubDone ? ` and Pub Price ${sent.pub}` : ''}. Check it, add your prices, then save.`);
    } catch (_error) {
      note('Couldn’t fill Add PQ from Sabre. Try Send to… again.', true);
    } finally {
      busy = false;
    }
  }

  run();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY] && changes[KEY].newValue) run();
  });
  document.addEventListener('visibilitychange', run);
  let last = location.pathname;
  setInterval(() => {
    if (location.pathname === last) return;
    last = location.pathname;
    run();
  }, 600);
})();
