// Blast email, on the CRM pages:
//  - Leads list: a tick next to every lead ID adds the lead to your blast list (kept on this computer,
//    across pages and filters), and one under the "ID" title adds (or removes) every lead on the page. A bar at the bottom shows how many are picked, adds every lead on the
//    page, clears the list, and opens the Blast email page ("Review & send").
//  - Lead page: an "Add to blast" chip next to the Lead ID.
(() => {
  'use strict';
  if (globalThis.FlBlastList) return;
  const B = globalThis.FlBlastCore;
  if (!B) return;

  const LIST_PATH = /^\/leads\/?$/;
  const LEAD_PATH = /^\/leads\/(\d+)\/?$/;
  const LEAD_HREF = /^\/leads\/(\d+)\/?$/;
  const SCAN_DELAY_MS = 250;
  const REQUEST_TEXT = /\b\d{1,2}-[A-Z][a-z]{2}-\d{2}\s+[A-Z]{3}(?:-[A-Z]{3})+/;

  let picked = new Set();
  let scanTimer = null;
  let bar = null;

  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

  function alive() {
    try {
      return Boolean(chrome.runtime && chrome.runtime.id);
    } catch (_error) {
      return false;
    }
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
    setTimeout(() => (M ? M.leave(box, () => box.remove()) : box.remove()), 3200);
  }

  const updatedMessage = () => toast('FLE was updated. Refresh this page to use the blast list.', true);

  // ---------- leads list ----------
  function numberOf(anchor) {
    const match = LEAD_HREF.exec(anchor.getAttribute('href') || '');
    return match ? match[1] : null;
  }

  // The lead ID links: links to /leads/<n> whose text is that number.
  function idLinks() {
    return Array.from(document.querySelectorAll('a[href^="/leads/"]')).filter((anchor) => {
      const number = numberOf(anchor);
      return number && clean(anchor.textContent) === number && !anchor.closest('.flx-blast-bar, .modal, #fle-later-pane');
    });
  }

  // The row (table row or card) that holds this lead and no other.
  function rowOf(anchor, number) {
    let row = anchor.parentElement;
    for (let up = anchor.parentElement; up && up !== document.body; up = up.parentElement) {
      const others = Array.from(up.querySelectorAll('a[href^="/leads/"]')).some((a) => numberOf(a) && numberOf(a) !== number);
      if (others) break;
      row = up;
      if (up.matches('tr, [role="row"]')) break;
    }
    return row;
  }

  function entryFor(anchor) {
    const number = numberOf(anchor);
    const row = rowOf(anchor, number);
    const nameLink = Array.from(row.querySelectorAll('a[href^="/leads/"]')).find((a) => numberOf(a) === number && clean(a.textContent) !== number);
    // cell by cell (the cells' text would otherwise run together)
    const text = Array.from(row.querySelectorAll('*'))
      .filter((el) => !el.childElementCount)
      .map((el) => el.textContent)
      .join(' ');
    const request = (REQUEST_TEXT.exec(clean(`${text} ${row.innerText || ''}`)) || [''])[0];
    return { number, name: nameLink ? clean(nameLink.textContent) : '', request };
  }

  function makeTick(number) {
    const label = document.createElement('label');
    label.className = 'flx-blast-tick';
    label.title = 'Add to your blast list';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.setAttribute('aria-label', `Add lead ${number} to your blast list`);
    label.append(box, document.createElement('span'));
    label.dataset.number = number;
    box.addEventListener('click', (event) => event.stopPropagation());
    box.addEventListener('change', () => {
      if (!alive()) {
        box.checked = !box.checked;
        updatedMessage();
        return;
      }
      const anchor = label.nextElementSibling && label.nextElementSibling.matches('a') ? label.nextElementSibling : null;
      const entry = anchor ? entryFor(anchor) : { number: label.dataset.number };
      const work = box.checked ? B.addToList([entry]) : B.removeFromList([entry.number]);
      work.then((result) => {
        if (result && result.full && box.checked && !result.added) {
          box.checked = false;
          toast(`The blast list is full (${B.MAX_LIST} leads).`, true);
        }
      }).catch(updatedMessage);
    });
    return label;
  }

  function markList() {
    const links = idLinks();
    const kept = new Set();
    for (const anchor of links) {
      const number = numberOf(anchor);
      let tick = anchor.previousElementSibling;
      if (!(tick && tick.classList.contains('flx-blast-tick'))) {
        tick = makeTick(number);
        anchor.parentElement.insertBefore(tick, anchor);
      } else if (tick.dataset.number !== number) {
        tick.dataset.number = number; // the CRM reused the row for another lead
        tick.querySelector('input').setAttribute('aria-label', `Add lead ${number} to your blast list`);
      }
      const box = tick.querySelector('input');
      if (box.checked !== picked.has(number)) box.checked = picked.has(number);
      kept.add(tick);
    }
    for (const tick of document.querySelectorAll('.flx-blast-tick:not(.flx-blast-all)')) if (!kept.has(tick)) tick.remove();
    return links;
  }

  // ---------- "select all" under the ID column's title ----------
  // A tick under "ID": on → every lead on this page goes in the blast list; off → they all come out.
  // Half-filled when only some of them are in.
  function idHeader(links) {
    const first = links[0];
    if (!first) return null;
    const ownText = (cell) => clean(Array.from(cell.childNodes).filter((node) => !(node.nodeType === 1 && node.classList.contains('flx-blast-all'))).map((node) => node.textContent).join(' '));
    const heads = Array.from(document.querySelectorAll('th, [role="columnheader"]')).filter((cell) => !cell.closest('#fle-later-pane') && /^id$/i.test(ownText(cell)));
    if (!heads.length) return null;
    const table = first.closest('table');
    const sameTable = heads.find((cell) => table && cell.closest('table') === table);
    if (sameTable) return sameTable;
    // a header drawn as its own table: the one above the IDs
    const x = first.getBoundingClientRect().left + 2;
    return heads.find((cell) => {
      const box = cell.getBoundingClientRect();
      return x >= box.left - 30 && x <= box.right;
    }) || null;
  }

  function markAll(links) {
    const head = idHeader(links);
    let all = document.querySelector('.flx-blast-all');
    if (!head) {
      if (all) all.remove();
      return;
    }
    if (!all || all.parentElement !== head) {
      if (all) all.remove();
      all = document.createElement('label');
      all.className = 'flx-blast-all flx-blast-tick';
      const box = document.createElement('input');
      box.type = 'checkbox';
      const text = document.createElement('em');
      text.textContent = 'All';
      all.append(box, document.createElement('span'), text);
      // keep the click from sorting the column
      all.addEventListener('click', (event) => event.stopPropagation());
      box.addEventListener('change', () => {
        if (!alive()) {
          box.checked = !box.checked;
          updatedMessage();
          return;
        }
        const numbers = Array.from(new Set(idLinks().map(numberOf)));
        const allIn = numbers.length && numbers.every((n) => picked.has(n));
        (allIn ? B.removeFromList(numbers) : addPage()).catch(updatedMessage).finally(scheduleScan);
      });
      head.appendChild(all);
    }
    const numbers = Array.from(new Set(links.map(numberOf)));
    const inList = numbers.filter((n) => picked.has(n)).length;
    const box = all.querySelector('input');
    box.checked = numbers.length > 0 && inList === numbers.length;
    box.indeterminate = inList > 0 && inList < numbers.length;
    const label = box.checked ? `Take the ${numbers.length} leads on this page out of your blast list` : `Add all ${numbers.length} leads on this page to your blast list`;
    all.title = label;
    box.setAttribute('aria-label', label);
  }

  // ---------- the bar ----------
  function ensureBar() {
    if (bar && bar.isConnected) return bar;
    bar = document.createElement('div');
    bar.className = 'flx-blast-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Blast list');
    bar.innerHTML =
      '<span class="flx-bb-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg></span>' +
      '<span class="flx-bb-count"></span>' +
      '<button type="button" class="flx-bb-page"></button>' +
      '<button type="button" class="flx-bb-clear">Clear</button>' +
      '<button type="button" class="flx-bb-open">Review &amp; send</button>';
    bar.querySelector('.flx-bb-page').addEventListener('click', addPage);
    bar.querySelector('.flx-bb-clear').addEventListener('click', () => {
      if (!alive()) return updatedMessage();
      if (!window.confirm(`Remove all ${picked.size} leads from your blast list?`)) return undefined;
      return B.clearList().catch(updatedMessage);
    });
    bar.querySelector('.flx-bb-open').addEventListener('click', openBlastPage);
    document.body.appendChild(bar);
    return bar;
  }

  function updateBar(onList, links) {
    if (!picked.size) {
      if (bar) bar.remove();
      bar = null;
      return;
    }
    const box = ensureBar();
    box.querySelector('.flx-bb-count').textContent = `${picked.size} lead${picked.size === 1 ? '' : 's'} in your blast list`;
    const missing = onList ? links.map(numberOf).filter((n) => !picked.has(n)) : [];
    const page = box.querySelector('.flx-bb-page');
    page.hidden = !missing.length;
    page.textContent = `+ Add the ${new Set(missing).size} on this page`;
  }

  function addPage() {
    if (!alive()) return updatedMessage();
    const entries = [];
    const seen = new Set();
    for (const anchor of idLinks()) {
      const number = numberOf(anchor);
      if (seen.has(number) || picked.has(number)) continue;
      seen.add(number);
      entries.push(entryFor(anchor));
    }
    return B.addToList(entries)
      .then((result) => {
        if (result.full) toast(`The blast list holds up to ${B.MAX_LIST} leads.`, true);
      })
      .catch(updatedMessage);
  }

  function openBlastPage() {
    try {
      chrome.runtime.sendMessage({ type: 'flx-open-blast' }, () => void chrome.runtime.lastError);
    } catch (_error) {
      updatedMessage();
    }
  }

  // ---------- lead page ----------
  function markLead(number) {
    const idElement = document.querySelector('[data-flx-lead-id]');
    let chip = document.querySelector('.flx-blast-chip');
    if (!idElement || idElement.getAttribute('data-flx-lead-id') !== number) {
      if (chip) chip.remove();
      return;
    }
    if (!chip || chip.nextElementSibling !== idElement) {
      if (chip) chip.remove();
      chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'flx-blast-chip';
      chip.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!alive()) return updatedMessage();
        const name = (document.querySelector('[data-flx-phone-actions]') || {}).getAttribute
          ? document.querySelector('[data-flx-phone-actions]').getAttribute('data-name') || ''
          : '';
        const work = picked.has(number) ? B.removeFromList([number]) : B.addToList([{ number, name }]);
        return work.catch(updatedMessage);
      });
      idElement.parentElement.insertBefore(chip, idElement);
    }
    const on = picked.has(number);
    chip.classList.toggle('on', on);
    chip.textContent = on ? '✓ In blast list' : '+ Add to blast';
    chip.title = on ? 'Click to take this lead out of your blast list' : 'Add this lead to your blast list (FLE menu → Blast email)';
  }

  // ---------- scanning ----------
  function scan() {
    scanTimer = null;
    const path = location.pathname;
    const onList = LIST_PATH.test(path);
    const links = onList ? markList() : [];
    if (onList) markAll(links);
    else for (const tick of document.querySelectorAll('.flx-blast-tick')) tick.remove();
    const lead = LEAD_PATH.exec(path);
    if (lead) markLead(lead[1]);
    else {
      const chip = document.querySelector('.flx-blast-chip');
      if (chip) chip.remove();
    }
    updateBar(onList, links);
  }

  function scheduleScan() {
    if (scanTimer === null) scanTimer = setTimeout(scan, SCAN_DELAY_MS);
  }

  function loadPicked() {
    return B.getList()
      .then((list) => {
        picked = new Set(list.map((item) => item.number));
        scheduleScan();
      })
      .catch(() => null);
  }

  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[B.STORAGE.list]) return;
      const list = changes[B.STORAGE.list].newValue;
      picked = new Set((Array.isArray(list) ? list : []).map((item) => item.number));
      scheduleScan();
    });
  } catch (_error) {
    // FLE was updated: nothing to listen to
  }
  new MutationObserver((records) => {
    // ignore our own changes
    if (records.every((record) => record.target.closest && record.target.closest('.flx-blast-bar, .flx-blast-tick, .flx-blast-chip, .flx-blast-all'))) return;
    scheduleScan();
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleScan);
  loadPicked();

  globalThis.FlBlastList = Object.freeze({ scan, addPage });
})();
