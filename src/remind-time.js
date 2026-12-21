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
  // When the reminder is due (ms), or null for a date-only reminder.
  function dueAt(item) {
    return item && isDay(item.reminderDate) && isTime(item.reminderTime) ? moment(item.reminderDate, item.reminderTime) : null;
  }
  // { order, label, late }: 0 overdue (date passed, or today's time passed), 1 due today, 2 later, 3 no date.
  function status(item, now = Date.now()) {
    const date = item && item.reminderDate;
    if (!isDay(date)) return { order: 3, label: '', late: false };
    const today = wall(now).date;
    if (date < today) return { order: 0, label: 'Overdue', late: true };
    if (date > today) return { order: 2, label: '', late: false };
    const at = dueAt(item);
    if (at !== null && at <= now) return { order: 0, label: `Overdue · ${label(item.reminderTime)}`, late: true };
    return { order: 1, label: at !== null ? `Due ${label(item.reminderTime)}` : 'Due today', late: false };
  }
  // Due now: shown on the FLE icon (date passed, today without a time, or today's time reached).
  function isDueNow(item, now = Date.now()) {
    const s = status(item, now);
    return s.order === 0 || (s.order === 1 && dueAt(item) === null);
  }
  // Sort key: date, then time (a date-only reminder first on its day).
  const sortKey = (item) => `${isDay(item && item.reminderDate) ? item.reminderDate : '9999-99-99'} ${isTime(item && item.reminderTime) ? item.reminderTime : ''}`;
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
  const api = Object.freeze({ CAIRO, CLIENT_PICKS, isDay, isTime, wall, moment, nextDay, label, validZone, dueAt, status, isDueNow, sortKey, fromClient, clientText });
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.FlyRemindTime = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
