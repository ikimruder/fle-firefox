// Reminder times (1.5.1+), shared by Later On, the lead page's follow-up date, the FLE menu's Today
// list and the background reminders (notifications, icon badge).
// A reminder is a Cairo date ("YYYY-MM-DD") and, optionally, a Cairo clock time ("HH:MM", 24 h):
// what the team's own clock shows. When the client's time zone is known (from their phone number),
// "their 10 AM" quick picks are turned into Cairo time, daylight saving included on both sides.
(function attachRemindTime(root) {
  'use strict';
  const CAIRO = 'Africa/Cairo';
  const DAY_MS = 24 * 60 * 60 * 1000;
  // Quick picks in the client's time (HH:MM).
  const CLIENT_PICKS = ['09:00', '10:00', '12:00', '14:00', '17:00', '19:00'];

  function isDay(text) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text || '')) return false;
    const d = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === text;
  }
  const isTime = (text) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(text || '');

  const formats = new Map();
  function format(zone) {
    if (!formats.has(zone)) {
      formats.set(zone, new Intl.DateTimeFormat('en-CA', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      }));
    }
    return formats.get(zone);
  }
  // Moment → { date: 'YYYY-MM-DD', time: 'HH:MM' } on the clock of `zone`.
  function wall(ms, zone = CAIRO) {
    const p = Object.fromEntries(format(zone).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
  }
  // Clock time in `zone` → moment (ms). A time skipped by a daylight-saving change lands just after it.
  function moment(date, time, zone = CAIRO) {
    const [y, m, d] = date.split('-').map(Number);
    const [h, mi] = time.split(':').map(Number);
    const want = Date.UTC(y, m - 1, d, h, mi);
    let ms = want;
    for (let i = 0; i < 3; i += 1) {
      const w = wall(ms, zone);
      const [wy, wm, wd] = w.date.split('-').map(Number);
      const [wh, wmi] = w.time.split(':').map(Number);
      const diff = want - Date.UTC(wy, wm - 1, wd, wh, wmi);
      if (!diff) break;
      ms += diff;
    }
    return ms;
  }
  function nextDay(date) {
    const [y, m, d] = date.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) + DAY_MS).toISOString().slice(0, 10);
  }
  // "15:05" → "3:05 PM"
  function label(time) {
    if (!isTime(time)) return '';
    const [h, m] = time.split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  const validZone = (zone) => {
    if (typeof zone !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(zone)) return false;
    try { format(zone); return true; } catch (_error) { return false; }
  };
  // Whose clock a reminder's date and time are on: the client's ("their time", reminderIn 'client',
  // from 1.5.2, when their time zone is known from the phone number) or Cairo (your clock).
  const zoneOf = (item) => (item && item.reminderIn === 'client' && validZone(item.clientZone) ? item.clientZone : CAIRO);
  const inClientTime = (item) => zoneOf(item) !== CAIRO;
  // "PST", "EST", "GMT+4"… at that moment.
  function zoneAbbr(zone, at = Date.now()) {
    try {
      return (new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName') || {}).value || '';
    } catch (_error) {
      return '';
    }
  }
  const place = (zone) => String(zone || '').split('/').pop().replace(/_/g, ' '); // "Los Angeles"
  function shortDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  // When the reminder is due (ms), or null for a date-only reminder.
  function dueAt(item) {
    return item && isDay(item.reminderDate) && isTime(item.reminderTime) ? moment(item.reminderDate, item.reminderTime, zoneOf(item)) : null;
  }
  // When the reminder's day starts on its own clock (ms), or null without a date.
  const startsAt = (item) => (item && isDay(item.reminderDate) ? moment(item.reminderDate, '00:00', zoneOf(item)) : null);
  // { order, label, late }: 0 overdue (its day passed, or today's time passed), 1 due today, 2 later, 3 no date.
  // "Today" is the day on the reminder's own clock: 3 PM tomorrow in Los Angeles isn't due in Cairo's today.
  function status(item, now = Date.now()) {
    const date = item && item.reminderDate;
    if (!isDay(date)) return { order: 3, label: '', late: false };
    const zone = zoneOf(item);
    const today = wall(now, zone).date;
    if (date < today) return { order: 0, label: 'Overdue', late: true };
    if (date > today) return { order: 2, label: '', late: false };
    const at = dueAt(item);
    const when = at !== null ? `${label(item.reminderTime)}${zone !== CAIRO ? ` ${zoneAbbr(zone, at)}` : ''}` : '';
    if (at !== null && at <= now) return { order: 0, label: `Overdue · ${when}`, late: true };
    return { order: 1, label: at !== null ? `Due ${when}` : 'Due today', late: false };
  }
  // Due now: shown on the FLE icon (day passed, today without a time, or today's time reached).
  function isDueNow(item, now = Date.now()) {
    const s = status(item, now);
    return s.order === 0 || (s.order === 1 && dueAt(item) === null);
  }
  // Sort key: when it's due (a date-only reminder at the start of its day); no date last.
  const sortKey = (item) => String(dueAt(item) ?? startsAt(item) ?? 9999999999999).padStart(14, '0');
  // Your clock (Cairo) when it goes off: "1:00 AM" (with the day if it's another day than the reminder's).
  function myTime(item) {
    const at = dueAt(item);
    if (at === null) return '';
    const w = wall(at);
    return `${label(w.time)}${inClientTime(item) && w.date !== item.reminderDate ? ` ${shortDay(w.date)}` : ''}`;
  }
  // The other clock, for a line under the reminder: their time when it's on yours, yours when it's on theirs.
  function otherClock(item) {
    const at = dueAt(item);
    if (at === null) return '';
    if (inClientTime(item)) return `${myTime(item)} your time`;
    if (!validZone(item.clientZone)) return '';
    const w = wall(at, item.clientZone);
    return `${label(w.time)} ${zoneAbbr(item.clientZone, at)}${w.date !== item.reminderDate ? ` ${shortDay(w.date)}` : ''} for the client`;
  }
  // The line under a reminder that says what you picked, on both clocks:
  // their time → "✓ 3:00 PM PST on Dec 22 for the client · 1:00 AM Dec 23 your time"; yours → "= 5:00 AM PST for the client".
  function confirmLine(item) {
    if (!item || !isDay(item.reminderDate)) return '';
    if (inClientTime(item)) {
      const at = dueAt(item);
      if (at === null) return `✓ ${shortDay(item.reminderDate)} for the client (${place(item.clientZone)})`;
      return `✓ ${label(item.reminderTime)} ${zoneAbbr(item.clientZone, at)} on ${shortDay(item.reminderDate)} for the client · ${myTime(item)} your time`;
    }
    const other = otherClock(item);
    return other ? `= ${other}` : '';
  }
  // "Their 10 AM" on `date` (the reminder's date, or today) → { date, time } in Cairo.
  function fromClient(date, clientTime, zone) {
    const day = isDay(date) ? date : wall(Date.now(), zone).date;
    return wall(moment(day, clientTime, zone));
  }
  // What the client's clock shows when a Cairo reminder goes off: "10:00 AM EST".
  function clientText(date, time, zone) {
    if (!isDay(date) || !isTime(time) || !validZone(zone)) return '';
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(moment(date, time)));
    } catch (_error) {
      return '';
    }
  }
  // "Tue, Dec 29"
  function weekDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  const dayDiff = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
  // How long ago: "5 min", "3 h", "2 days".
  function ago(ms) {
    const min = Math.max(1, Math.round(ms / 60000));
    if (min < 60) return `${min} min`;
    if (min < 24 * 60) return `${Math.floor(min / 60)} h`;
    const days = Math.floor(min / (24 * 60));
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  // 1.7: a reminder in two short words, on your clock, for the leads list and the lead page's button:
  // { state: 'none' | 'later' | 'today' | 'late', day: 'Today' | 'Tomorrow' | 'Jan 5' | 'Overdue', time: '10:00 PM' | '3 h' | '' }
  function brief(item, now = Date.now()) {
    if (!item || !isDay(item.reminderDate)) return { state: 'none', day: '', time: '' };
    const at = dueAt(item);
    const today = wall(now, at === null ? zoneOf(item) : CAIRO).date;
    const day = at === null ? item.reminderDate : wall(at).date;
    if (status(item, now).order === 0) {
      const days = dayDiff(day, today);
      return { state: 'late', day: 'Overdue', time: at === null ? `${days} day${days === 1 ? '' : 's'}` : ago(now - at) };
    }
    const time = at === null ? '' : label(wall(at).time);
    if (day === today) return { state: 'today', day: 'Today', time };
    return { state: 'later', day: day === nextDay(today) ? 'Tomorrow' : shortDay(day), time };
  }
  // When it is on both clocks: { mine: 'Tue, Dec 29, 10:00 PM', theirs: '3:00 PM', zone: 'New York' }
  // (theirs only when the client's time zone is known; with its day when that's another day than yours).
  function clocks(item) {
    if (!item || !isDay(item.reminderDate)) return { mine: '', theirs: '', zone: '' };
    const at = dueAt(item);
    if (at === null) return { mine: weekDay(item.reminderDate), theirs: '', zone: '' };
    const w = wall(at);
    if (!validZone(item.clientZone)) return { mine: `${weekDay(w.date)}, ${label(w.time)}`, theirs: '', zone: '' };
    const c = wall(at, item.clientZone);
    return { mine: `${weekDay(w.date)}, ${label(w.time)}`, theirs: `${c.date !== w.date ? `${shortDay(c.date)}, ` : ''}${label(c.time)}`, zone: place(item.clientZone) };
  }
  const NOTE_MAX = 120;
  const noteOf = (item) => String((item && item.reminderNote) || '').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
  // The first name to call them by, or '' ("Lead 123", no name).
  function firstName(name) {
    const word = String(name || '').trim().split(/\s+/)[0] || '';
    return /^lead$/i.test(word) || !/\p{L}/u.test(word) ? '' : word.charAt(0).toUpperCase() + word.slice(1, 20);
  }
  const api = Object.freeze({ weekDay, ago, brief, clocks, NOTE_MAX, noteOf, firstName, CAIRO, CLIENT_PICKS, isDay, isTime, wall, moment, nextDay, label, validZone, zoneOf, inClientTime, zoneAbbr, place, shortDay, dueAt, startsAt, status, isDueNow, sortKey, myTime, otherClock, confirmLine, fromClient, clientText });
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.FlyRemindTime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
