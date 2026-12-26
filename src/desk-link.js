// Lead reminders in Evan Desk (Evan's notch and taskbar app for Windows). Off unless switched on in the
// FLE menu; the row is only there for him. The due and coming follow-ups go to the app on this same PC
// (127.0.0.1, never over the network), which shows them in the notch. What's pressed there (Done, or
// Snooze) comes back with the next answer. While the app answers, FLE doesn't show its own notification
// as well; if it's closed, FLE's notifications work as always.
const FlyDesk = (() => {
  if (typeof chrome === 'undefined' || !chrome.storage || !self.FlyRemindTime) return null;
  const T = self.FlyRemindTime;
  const KEY = 'flxDesk'; // { on, at: last answer (ms) }
  const LATER = 'fleLaterOnV1';
  const FOLLOW = 'fleSentFollowOn:';
  const LOCK = 'flxLock';
  const ALARM = 'flx-desk';
  const PLACE = Object.freeze({ origins: ['http://127.0.0.1/*'] });
  const APP = 'http://127.0.0.1:47613/fle';
  const AHEAD_MS = 14 * 24 * 60 * 60 * 1000;
  const MOST = 60;
  const SAFE = /^\d{4,12}$/;

  const stamp = (item) => [item.reminderDate, item.reminderTime, item.reminderIn === 'client' ? item.clientZone : ''].filter(Boolean).join(' ');

  // Everything with a date up to two weeks ahead, soonest first.
  function leads(stored, now = Date.now()) {
    const later = stored[LATER] || {};
    const names = stored.flxLeadNames || {};
    const list = [];
    const add = (id, item, name) => {
      const at = T.dueAt(item);
      const start = at !== null ? at : T.startsAt(item);
      if (start === null || start > now + AHEAD_MS) return;
      const their = at !== null && T.validZone(item.clientZone) ? T.wall(at, item.clientZone) : null;
      list.push({
        id,
        name: String(name || `Lead ${id}`).slice(0, 80),
        due: at === null ? 0 : at,
        day: at === null ? item.reminderDate : T.wall(at).date,
        their: their ? `${T.label(their.time)} ${T.zoneAbbr(item.clientZone, at)}` : '',
        stamp: stamp(item),
        start,
      });
    };
    for (const [id, item] of Object.entries(later)) {
      if (SAFE.test(id) && item && T.isDay(item.reminderDate)) add(id, item, (item.fields && item.fields.client) || item.name || names[id]);
    }
    for (const [key, date] of Object.entries(stored)) {
      const id = key.startsWith(FOLLOW) ? key.slice(FOLLOW.length) : '';
      if (!SAFE.test(id) || !T.isDay(date) || (later[id] && T.isDay(later[id].reminderDate))) continue;
      add(id, { reminderDate: date }, (later[id] && ((later[id].fields && later[id].fields.client) || later[id].name)) || names[id]);
    }
    return list.sort((a, b) => a.start - b.start).slice(0, MOST).map(({ start, ...rest }) => rest);
  }

  // What was pressed in the notch. Only if the reminder is still the one it was pressed for.
  async function apply(actions, stored) {
    for (const action of Array.isArray(actions) ? actions.slice(0, MOST) : []) {
      const id = String((action && action.id) || '');
      if (!SAFE.test(id)) continue;
      const item = (stored[LATER] || {})[id];
      const timed = item && T.isDay(item.reminderDate);
      if (timed ? stamp(item) !== action.stamp : stored[FOLLOW + id] !== action.stamp) continue;
      if (action.do === 'done') {
        if (timed) await self.FlyReminders.done(id);
        else await chrome.storage.local.remove(FOLLOW + id);
      } else if (action.do === 'snooze' && timed) {
        await self.FlyReminders.snooze(id, Math.max(1, Math.min(24 * 60, Number(action.min) || 15)));
      }
    }
  }

  async function isOn() {
    const stored = await chrome.storage.local.get(KEY);
    if (!stored[KEY] || !stored[KEY].on) return false;
    return chrome.permissions.contains(PLACE).catch(() => false);
  }

  let running = null;
  let again = false;
  // → true if the app has the reminders now.
  async function once() {
    if (!(await isOn())) return false;
    const stored = await chrome.storage.local.get(null);
    let answer;
    try {
      const response = await fetch(APP, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ v: 1, leads: stored[LOCK] ? [] : leads(stored) }),
        signal: AbortSignal.timeout(3000),
        cache: 'no-store',
        credentials: 'omit',
      });
      answer = response.ok ? await response.json() : null;
    } catch (_error) {
      answer = null; // not running
    }
    if (!answer || answer.app !== 'Evan Desk') return false;
    if (!stored[LOCK]) await apply(answer.did, stored);
    await chrome.storage.local.set({ [KEY]: { on: true, at: Date.now() } });
    return true;
  }
  function sync() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let ok;
      do {
        again = false;
        ok = await once().catch(() => false);
      } while (again);
      return ok;
    })().finally(() => {
      running = null;
    });
    return running;
  }

  async function watch() {
    if (!chrome.alarms) return;
    if (await isOn()) chrome.alarms.create(ALARM, { periodInMinutes: 1 });
    else chrome.alarms.clear(ALARM).catch(() => null);
  }
  if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === ALARM) sync();
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const switched = changes[KEY] && Boolean((changes[KEY].oldValue || {}).on) !== Boolean((changes[KEY].newValue || {}).on);
    if (switched) watch();
    if (switched || changes[LATER] || changes[LOCK] || Object.keys(changes).some((key) => key.startsWith(FOLLOW))) sync();
  });
  watch();
  return Object.freeze({ sync, leads, PLACE });
})();
if (typeof self !== 'undefined') self.FlyDesk = FlyDesk;
