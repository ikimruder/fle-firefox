// The follow-up panel (1.7): pick a day, a time, whose clock it's on and what it's about, then Save.
// It opens from "Set follow-up" on a lead page and from the Follow-up column on Active leads, and grows out
// of what opened it. Nothing is saved before Save, and a press outside doesn't throw away a day you picked.
// Saved like before: fleSentFollowOn:<lead> and the lead's Later On reminder (fle-later-on.js).
(() => {
  'use strict';
  if (globalThis.FlyFollowPanel || typeof document === 'undefined') return;
  const RT = globalThis.FlyRemindTime;
  if (!RT) return;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('follow-panel'); // fle-selfcheck.js
  const ID = 'flx-follow-panel';
  const PREFIX = 'fleSentFollowOn:';
  const SAFE = /^\d{4,12}$/;
  const TIMES = ['10:00', '12:00', '15:00', '17:00', '19:00'];
  const QUICK = [['Today', 0], ['Tomorrow', 1], ['In 3 days', 3], ['Next week', 7]];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const CLASH_MS = 15 * 60000;
  const motion = () => globalThis.FlyMotion || null;
  let ui = null;

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }
  function button(className, text, onClick) {
    const b = make('button', className, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  const shortTime = (time) => RT.label(time).replace(':00', '');
  function addDays(iso, days) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  // The reminder as picked so far, as Later On keeps it.
  const itemOf = (u) => ({ reminderDate: u.date, reminderTime: u.time, reminderIn: u.mode, clientZone: u.zone });
  const clockZone = (u) => (u.mode === 'client' && u.zone ? u.zone : RT.CAIRO);
  const todayOf = (u) => RT.wall(Date.now(), clockZone(u)).date;

  // What the panel says about the pick: { main, sub, warn: [...], ok }
  function verdict(u, now = Date.now()) {
    if (!u.date) return { main: 'Pick a day', sub: 'With a time, FLE reminds you 10 minutes before and at the time.', warn: [], ok: false };
    const item = itemOf(u);
    const c = RT.clocks(item);
    const at = RT.dueAt(item);
    const who = u.first || 'the client';
    if (at === null) {
      const past = u.date < todayOf(u);
      return { main: c.mine, sub: past ? '' : 'No time, so no pop-up. It shows as due that day.', warn: past ? ['That day has already passed.'] : [], ok: !past };
    }
    const main = `${c.mine} for you`;
    const sub = c.theirs ? `${c.theirs} for ${who} (${c.zone})` : 'FLE reminds you 10 minutes before and at the time.';
    if (at <= now) return { main, sub, warn: ['That time has already passed.'], ok: false };
    const warn = [];
    if (u.zone) {
      const hour = Number(RT.wall(at, u.zone).time.slice(0, 2));
      if (hour < 9 || hour >= 20) warn.push(`${hour < 9 ? 'Early' : 'Late'} for ${who}: it’s ${RT.label(RT.wall(at, u.zone).time)} there then.`);
    }
    const L = globalThis.FleLaterOn;
    const other = L && L.timed ? L.timed(u.id).filter((x) => Math.abs(x.at - at) < CLASH_MS).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0] : null;
    if (other) warn.push(`${other.name.slice(0, 40)} is at ${RT.label(RT.wall(other.at).time)} too.`);
    return { main, sub, warn, ok: true };
  }

  function drawMonth(u) {
    const today = todayOf(u);
    const key = [u.month, u.date, today].join();
    if (u.drawn === key) return; // never redrawn under a press
    u.drawn = key;
    const [y, m] = u.month.split('-').map(Number);
    const focused = u.days.contains(document.activeElement) ? document.activeElement.dataset.day : '';
    u.title.textContent = `${MONTHS[m - 1]} ${y}`;
    u.prev.disabled = u.month <= today.slice(0, 7);
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => make('i', '', w));
    for (let i = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); i > 0; i -= 1) cells.push(make('span'));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= last; d += 1) {
      const iso = `${u.month}-${String(d).padStart(2, '0')}`;
      const b = button('', String(d), () => {
        u.date = iso;
        update();
      });
      b.dataset.day = iso;
      b.disabled = iso < today;
      if (iso === today) b.dataset.today = '';
      b.setAttribute('aria-pressed', String(iso === u.date));
      b.setAttribute('aria-label', RT.weekDay(iso));
      cells.push(b);
    }
    u.days.replaceChildren(...cells);
    if (focused) u.days.querySelector(`[data-day="${focused}"]`)?.focus();
  }

  // Something picked that isn't saved (whose clock only counts once there's a day).
  const changed = (u) => ['date', 'time', 'note'].some((k) => u[k] !== u.was[k]) || Boolean(u.date && u.mode !== u.was.mode);
  const say = (el, text) => {
    if (el.textContent !== text) el.textContent = text;
  };

  function update() {
    const u = ui;
    if (!u) return;
    drawMonth(u);
    const today = todayOf(u);
    for (const b of u.quick.children) b.setAttribute('aria-pressed', String(u.date === addDays(today, Number(b.dataset.in))));
    for (const b of u.times.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.time === u.time));
    if (document.activeElement !== u.input && u.input.value !== u.time) u.input.value = u.time;
    for (const b of u.whose ? u.whose.children : []) b.setAttribute('aria-pressed', String(b.dataset.mode === u.mode));
    const v = verdict(u);
    say(u.main, v.main);
    say(u.sub, v.sub);
    say(u.warn, v.warn.join(' '));
    u.warn.hidden = !v.warn.length;
    u.save.disabled = !v.ok;
  }

  // A time without a day: today if that's still ahead, else tomorrow (on the chosen clock).
  function setTime(value) {
    const u = ui;
    u.time = value;
    if (u.time && !u.date) {
      const today = todayOf(u);
      u.date = RT.moment(today, u.time, clockZone(u)) > Date.now() ? today : RT.nextDay(today);
      u.month = u.date.slice(0, 7);
    }
    update();
  }

  let calendar = { on: false };
  function readCalendar() {
    chrome.storage.local.get(['flxCal', 'flxFleAccount']).then((got) => {
      const cal = got.flxCal || {};
      calendar = { on: Boolean(cal.on && got.flxFleAccount && String(got.flxFleAccount.email || '').toLowerCase() === cal.email) };
      if (ui) phoneLine(ui);
    }).catch(() => null);
  }
  function phoneLine(u) {
    say(u.phone, calendar.on ? 'Your phone reminds you too' : u.asking ? 'Allow it on Google’s page' : 'Remind my phone too ›');
    u.phone.disabled = calendar.on || Boolean(u.asking);
    u.phone.title = calendar.on ? 'It’s in your Google Calendar. Switch it off in the FLE menu, under Switches' : 'Puts your follow-ups in your Google Calendar. Google asks you once';
  }
  readCalendar();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.flxCal || changes.flxFleAccount)) readCalendar();
  });

  function build(u) {
    const el = make('div', 'flx-fp');
    el.id = ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', `Follow-up for ${u.name || `lead ${u.id}`}`);
    el.dataset.lead = u.id;

    u.quick = make('div', 'flx-fp-chips');
    for (const [text, days] of QUICK) {
      const b = button('', text, () => {
        u.date = addDays(todayOf(u), days);
        u.month = u.date.slice(0, 7);
        update();
      });
      b.dataset.in = String(days);
      u.quick.append(b);
    }

    const left = make('div', 'flx-fp-cal');
    const head = make('div', 'flx-fp-head');
    const step = (by) => () => {
      const [y, m] = u.month.split('-').map(Number);
      u.month = new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
      drawMonth(u);
    };
    u.prev = button('flx-fp-arrow', '‹', step(-1));
    u.prev.setAttribute('aria-label', 'Previous month');
    u.title = make('b');
    const next = button('flx-fp-arrow', '›', step(1));
    next.setAttribute('aria-label', 'Next month');
    head.append(u.prev, u.title, next);
    u.days = make('div', 'flx-fp-days');
    left.append(head, u.days);

    const right = make('div', 'flx-fp-side');
    u.times = make('div', 'flx-fp-chips flx-fp-times');
    for (const time of TIMES) {
      const b = button('', shortTime(time), () => {
        document.activeElement?.blur?.();
        setTime(u.time === time ? '' : time);
      });
      b.dataset.time = time;
      u.times.append(b);
    }
    u.input = make('input');
    u.input.id = 'flx-fp-time';
    u.input.type = 'time';
    u.input.step = '300';
    u.input.setAttribute('aria-label', 'Another time');
    u.input.addEventListener('input', () => setTime(RT.isTime(u.input.value) ? u.input.value : ''));
    u.times.append(u.input);
    right.append(make('label', '', 'Time'), u.times);
    if (u.zone) {
      u.whose = make('div', 'flx-fp-whose');
      u.whose.setAttribute('role', 'group');
      u.whose.setAttribute('aria-label', 'Whose time');
      for (const [mode, text, title] of [['client', u.first ? `${u.first}’s time` : 'Client’s time', `The time is on the client’s clock (${RT.place(u.zone)})`], ['me', 'My time', 'The time is on your clock (Cairo)']]) {
        const b = button('', text, () => {
          u.mode = mode;
          update();
        });
        b.dataset.mode = mode;
        b.title = title;
        u.whose.append(b);
      }
      right.append(u.whose);
    }
    u.noteBox = make('input');
    u.noteBox.id = 'flx-fp-note';
    u.noteBox.type = 'text';
    u.noteBox.maxLength = RT.NOTE_MAX;
    u.noteBox.placeholder = 'What about? (optional)';
    u.noteBox.setAttribute('aria-label', 'What about? Shown in the reminder');
    u.noteBox.autocomplete = 'off';
    u.noteBox.value = u.note;
    u.noteBox.addEventListener('input', () => {
      u.note = u.noteBox.value.replace(/\s+/g, ' ').trim();
    });
    right.append(u.noteBox);
    // Your phone too (calendar-sync.js): one press, Google asks once; after that it just says so.
    u.phone = button('flx-fp-phone', '', () => {
      if (calendar.on || u.asking) return;
      u.asking = true;
      phoneLine(u);
      try {
        chrome.runtime.sendMessage({ type: 'flx-calendar', on: true }, () => {
          void chrome.runtime.lastError;
          u.asking = false;
          phoneLine(u);
        });
      } catch (_error) {
        u.asking = false; // FLE was updated: this page still runs the old copy
      }
    });
    right.append(u.phone);
    phoneLine(u);
    const sum = make('div', 'flx-fp-sum');
    sum.setAttribute('aria-live', 'polite');
    u.main = make('b');
    u.sub = make('span');
    u.warn = make('em');
    sum.append(u.main, u.sub, u.warn);
    right.append(sum);

    const foot = make('div', 'flx-fp-foot');
    if (u.was.date) foot.append(button('flx-fp-remove', 'Remove', () => save(true)));
    u.save = button('flx-fp-save', 'Save', () => save(false));
    foot.append(button('flx-fp-cancel', 'Cancel', () => close()), u.save);

    const body = make('div', 'flx-fp-body');
    body.append(left, right);
    el.append(u.quick, body, foot);
    el.addEventListener('keydown', (event) => {
      event.stopPropagation(); // the CRM's own keys
      if (event.key === 'Escape') close();
      else if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
        event.preventDefault();
        if (!u.save.disabled) save(false);
      }
    });
    for (const type of ['click', 'mousedown', 'pointerdown']) el.addEventListener(type, (event) => event.stopPropagation());
    return el;
  }

  // Under what opened it; above when there's no room; never outside the window.
  function place(u) {
    const el = u.el;
    el.style.left = '0px';
    el.style.top = '0px';
    const zero = el.getBoundingClientRect();
    const a = u.anchor.getBoundingClientRect();
    const [w, h] = [el.offsetWidth, el.offsetHeight];
    const [vw, vh] = [document.documentElement.clientWidth, window.innerHeight];
    const left = Math.max(10, Math.min(a.left, vw - w - 10));
    let top = a.bottom + 6;
    if (top + h > vh - 10) top = a.top - 6 - h >= 10 ? a.top - 6 - h : Math.max(10, vh - 10 - h);
    el.style.left = `${Math.round(left - zero.left)}px`;
    el.style.top = `${Math.round(top - zero.top)}px`;
  }

  async function save(remove) {
    const u = ui;
    if (!u || u.saving) return;
    const date = remove ? '' : u.date;
    if (!remove && !verdict(u).ok) return;
    u.saving = true;
    try {
      if (date) await chrome.storage.local.set({ [PREFIX + u.id]: date });
      else await chrome.storage.local.remove(PREFIX + u.id);
      const L = globalThis.FleLaterOn;
      if (L) await L.followUpDate(u.id, date, date ? { time: u.time, mode: u.mode, note: u.note, name: u.name, ...(u.zone ? { zone: u.zone } : {}) } : {});
      close();
    } catch (_error) {
      u.saving = false;
      window.alert('The follow-up could not be saved. Please try again.');
    }
  }

  function close() {
    const u = ui;
    if (!u) return;
    ui = null;
    clearInterval(u.timer);
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', replace);
    u.anchor.setAttribute('aria-expanded', 'false');
    const back = u.el.contains(document.activeElement);
    u.el.removeAttribute('id');
    u.el.style.pointerEvents = 'none';
    if (motion()) motion().leave(u.el, () => u.el.remove());
    else u.el.remove();
    if (back && u.anchor.isConnected) u.anchor.focus({ preventScroll: true });
  }
  const replace = () => ui && place(ui);
  function outside(event) {
    const u = ui;
    if (!u || u.el.contains(event.target) || u.anchor.contains(event.target)) return;
    if (!changed(u)) {
      close();
      return;
    }
    // Something was picked: it stays, and Save shows itself.
    if (motion() && !motion().calm()) motion().play(u.save, [{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], { duration: 300 });
    u.save.focus({ preventScroll: true });
  }

  // { id, name, zone, anchor }: opens it, or closes it when it's already open for this lead.
  function open({ id, name, zone, anchor }) {
    if (!SAFE.test(id) || !anchor) return;
    const same = ui && ui.id === id;
    close();
    if (same) return;
    const known = globalThis.FleLaterOn ? globalThis.FleLaterOn.reminderOf(id) : null;
    const start = (follow) => {
      if (ui || !anchor.isConnected) return;
      const item = known && known.item ? known.item : {};
      const date = RT.isDay(item.reminderDate) ? item.reminderDate : RT.isDay(follow) ? follow : '';
      const z = RT.validZone(zone) ? zone : RT.validZone(item.clientZone) ? item.clientZone : '';
      const mode = date ? (item.reminderIn === 'client' && z ? 'client' : 'me') : z ? 'client' : 'me';
      const was = { date, time: date && RT.isTime(item.reminderTime) ? item.reminderTime : '', mode, note: date ? RT.noteOf(item) : '' };
      const full = String(name || (item.fields && item.fields.client) || item.name || '').trim();
      ui = { id, name: full, first: RT.firstName(full), zone: z, anchor, was, ...was };
      const today = todayOf(ui);
      ui.month = (date && date > today ? date : today).slice(0, 7);
      const u = ui;
      u.el = build(u);
      (document.body || document.documentElement).append(u.el);
      update();
      place(u);
      anchor.setAttribute('aria-expanded', 'true');
      if (motion()) motion().grow(u.el, anchor);
      const page = location.href;
      u.timer = setInterval(() => {
        if (location.href !== page || !u.anchor.isConnected) close(); // another page
        else update(); // the clock moves on
      }, 1000);
      document.addEventListener('pointerdown', outside, true);
      window.addEventListener('resize', replace);
      (u.days.querySelector('[aria-pressed="true"]') || u.quick.firstElementChild).focus({ preventScroll: true });
    };
    chrome.storage.local.get(PREFIX + id).then((got) => start(got[PREFIX + id] || ''), () => start(''));
  }

  globalThis.FlyFollowPanel = Object.freeze({ open, close, isOpen: () => Boolean(ui) });
})();
