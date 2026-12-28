// The reminder bar (1.7), on every CRM page: from 10 minutes before a follow-up with a time until it's dealt
// with. On the leads lists it sits above the list and stays in sight while you scroll; on other pages it
// floats at the bottom, so nothing on a lead page moves. One that was missed (computer off, FLE closed)
// waits here too, for a week. It's an extra next to the Windows notification (background.js), and goes with
// the "Active leads extras" switch.
//  - before the time: Open lead, Done, × (away until the time itself)
//  - from the time on: Open lead, Snooze 15 min, Done
(() => {
  'use strict';
  if (globalThis.FlyRemindBar || typeof document === 'undefined' || window.top !== window) return;
  const RT = globalThis.FlyRemindTime;
  if (!RT) return;
  globalThis.FlyRemindBar = true;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('remind-bar'); // fle-selfcheck.js
  const ID = 'flx-remind-bar';
  const LATER = 'fleLaterOnV1';
  const SEEN = 'flxBarSeen'; // { lead: "stamp|soon" or "stamp|due" } put away in this bar
  const SINCE = 'flxBarSince'; // when this bar came: reminders from long before it don't all turn up at once
  const LOCK = 'flxLock';
  const SAFE = /^\d{4,12}$/;
  const HEADS_UP_MS = 10 * 60000;
  const KEEP_MS = 7 * 86400000;
  const DAY_MS = 86400000;
  const MOST = 3;
  const SNOOZE_MIN = 15;
  const store = chrome.storage.local;
  const motion = () => globalThis.FlyMotion || null;
  let items = {};
  let seen = {};
  let since = 0;
  let locked = false;
  let ready = false;
  let all = false;
  let drawn = '';

  const stamp = (item) => `${item.reminderDate} ${item.reminderTime} ${item.reminderIn === 'client' ? item.clientZone : ''}`;
  const on = () => !globalThis.FlFeatures || globalThis.FlFeatures.on('leadsExtras');
  const leadHere = () => (/^\/leads\/(\d{4,12})\/?$/.exec(location.pathname) || [])[1] || '';
  const onList = () => /^\/leads\/?$/.test(location.pathname);

  // Soonest first: [{ id, item, name, at, phase: 'soon' | 'due' }]
  function due(now) {
    if (!ready || locked || !on()) return [];
    const out = [];
    for (const [id, item] of Object.entries(items)) {
      if (!SAFE.test(id) || !item) continue;
      const at = RT.dueAt(item);
      if (at === null || at - now > HEADS_UP_MS || now - at > KEEP_MS || at < since - DAY_MS) continue;
      const phase = at > now ? 'soon' : 'due';
      if (seen[id] === `${stamp(item)}|${phase}`) continue;
      out.push({ id, item, at, phase, name: String((item.fields && item.fields.client) || item.name || `Lead ${id}`).slice(0, 60) });
    }
    // What's coming or just due is on top; what was missed long ago is under it.
    return out.sort((a, b) => Math.abs(a.at - now) - Math.abs(b.at - now));
  }

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }
  function putAway(entry) {
    const next = {};
    for (const [id, value] of Object.entries(seen)) if (items[id] && value.startsWith(`${stamp(items[id])}|`)) next[id] = value; // only what still counts
    next[entry.id] = `${stamp(entry.item)}|${entry.phase}`;
    seen = next;
    draw();
    store.set({ [SEEN]: next }).catch(() => null);
  }
  function act(entry, what) {
    const L = globalThis.FleLaterOn;
    if (!L) return;
    const was = items;
    items = { ...items };
    delete items[entry.id]; // gone at once; the saved list comes back in a moment
    draw();
    (what === 'done' ? L.done(entry.id) : L.snooze(entry.id, SNOOZE_MIN)).catch(() => {
      items = was;
      draw();
    });
  }
  function button(className, text, title, onClick) {
    const b = make('button', className, text);
    b.type = 'button';
    if (title) b.title = title;
    b.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    return b;
  }

  function words(entry, now) {
    const who = RT.firstName(entry.name) ? entry.name : entry.name.replace(/^Lead/, 'lead');
    const min = Math.ceil((entry.at - now) / 60000);
    const late = now - entry.at;
    const title = entry.phase === 'soon' ? `Call ${who} in ${min} min` : late < 60000 ? `Call ${who} now` : `Call ${who}: ${RT.ago(late)} late`;
    const c = RT.clocks(entry.item);
    const mine = c.mine.replace(/^.*?, (?=\d)/, ''); // the time alone, when it's today
    const today = RT.wall(entry.at).date === RT.wall(now).date;
    const line = [c.theirs && `${c.theirs} for ${RT.firstName(entry.name) || 'the client'}`, `${today ? mine : c.mine} for you`, RT.noteOf(entry.item)].filter(Boolean).join(' · ');
    return { title, line };
  }

  function rowOf(entry, now) {
    const row = make('div', 'flx-rb-row');
    row.dataset.lead = entry.id;
    row.dataset.phase = entry.phase === 'due' && now - entry.at >= 5 * 60000 ? 'late' : entry.phase;
    const text = make('div', 'flx-rb-text');
    const w = words(entry, now);
    text.append(make('b', '', w.title), make('span', '', w.line));
    const actions = make('div', 'flx-rb-actions');
    if (leadHere() !== entry.id) {
      const link = make('a', 'flx-rb-open', 'Open lead');
      link.href = `/leads/${entry.id}`;
      link.target = '_blank';
      link.rel = 'noopener';
      link.addEventListener('click', (event) => event.stopPropagation());
      actions.append(link);
    }
    if (entry.phase === 'due') actions.append(button('', `Snooze ${SNOOZE_MIN} min`, 'Reminds you again in 15 minutes', () => act(entry, 'snooze')));
    actions.append(button('', 'Done', 'The follow-up is done. The lead stays on Later On', () => act(entry, 'done')));
    if (entry.phase === 'soon') {
      const x = button('flx-rb-x', '×', `Away until ${RT.label(RT.wall(entry.at).time)}`, () => putAway(entry));
      x.setAttribute('aria-label', x.title);
      actions.append(x);
    }
    row.append(make('i', 'flx-rb-dot'), text, actions);
    return row;
  }

  // On a leads list: right above the CRM's card (it stays at the top while you scroll). Elsewhere: floating.
  function home() {
    const table = onList() ? [...document.querySelectorAll('table')].find((t) => t.getClientRects().length && !t.closest('#fle-later-pane')) : null;
    const card = table && table.closest('.card');
    return card && card.parentElement ? { before: card } : null;
  }
  function draw() {
    const now = Date.now();
    const list = due(now);
    let bar = document.getElementById(ID);
    if (!list.length) {
      all = false;
      drawn = '';
      if (bar) {
        bar.removeAttribute('id');
        bar.style.pointerEvents = 'none';
        if (motion()) motion().leave(bar, () => bar.remove());
        else bar.remove();
      }
      return;
    }
    const shown = all ? list : list.slice(0, MOST);
    const place = home();
    const key = JSON.stringify([shown.map((e) => [e.id, e.phase, stamp(e.item), words(e, now)]), list.length, all, leadHere(), Boolean(place)]);
    const fresh = !bar;
    if (fresh) {
      bar = make('section');
      bar.id = ID;
      bar.setAttribute('role', 'alert');
      bar.setAttribute('aria-label', 'Follow-ups due');
    }
    if (place ? bar.nextElementSibling !== place.before : bar.parentElement !== document.body) {
      if (place) place.before.before(bar);
      else document.body.append(bar);
    }
    bar.dataset.place = place ? 'list' : 'float';
    if (key !== drawn || fresh) {
      drawn = key;
      const rows = shown.map((entry) => rowOf(entry, now));
      if (list.length > shown.length) rows.push(button('flx-rb-more', `${list.length - shown.length} more`, '', () => {
        all = true;
        draw();
      }));
      bar.replaceChildren(...rows);
    }
    if (fresh && motion()) motion().rise(bar, place ? -8 : 8);
  }

  store.get([LATER, SEEN, SINCE, LOCK]).then((got) => {
    items = got[LATER] || {};
    seen = got[SEEN] || {};
    locked = Boolean(got[LOCK]);
    since = Number(got[SINCE]) || 0;
    if (!since) {
      since = Date.now();
      store.set({ [SINCE]: since }).catch(() => null);
    }
    ready = true;
    draw();
  }).catch(() => null);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LATER]) items = changes[LATER].newValue || {};
    if (changes[SEEN]) seen = changes[SEEN].newValue || {};
    if (changes[LOCK]) locked = Boolean(changes[LOCK].newValue);
    if (changes[LATER] || changes[SEEN] || changes[LOCK]) draw();
  });
  window.addEventListener('flx-features', draw);
  let path = location.href;
  setInterval(() => {
    const moved = location.href !== path;
    path = location.href;
    const bar = document.getElementById(ID);
    // Another page, or the CRM drew its list anew: back to its place.
    if (moved || (bar ? !bar.isConnected || (bar.dataset.place === 'list') !== Boolean(home()) : false)) draw();
  }, 700);
  setInterval(draw, 5000); // the minutes run, the time comes
})();
