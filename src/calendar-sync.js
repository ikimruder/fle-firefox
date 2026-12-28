// Follow-ups in your own Google Calendar (1.7), so your phone reminds you too, also when this computer is off.
// Off until you switch it on ("Follow-ups in my calendar" in the FLE menu, or in the follow-up panel); Google
// then asks once. Every follow-up with a time becomes a 15-minute event in your calendar, private and not
// marked as busy, with a reminder 10 minutes before and at the time. A new time moves the event; a follow-up
// that's done or removed before its time takes the event with it. FLE only ever touches the events it made
// itself (their ids start with "fle" + the lead number), and two computers write the same event, never two.
const FlyCalendar = (() => {
  if (typeof chrome === 'undefined' || !chrome.storage || !self.FlyRemindTime) return null;
  const T = self.FlyRemindTime;
  const KEY = 'flxCal'; // { on, email, state: 'ok' | 'signin' | 'setup' | 'error', at }
  const SENT = 'flxCalSent'; // { lead: { at, mark, eid } } what the calendar has
  const LATER = 'fleLaterOnV1';
  const ACCOUNT = 'flxFleAccount';
  const LOCK = 'flxLock';
  const ALARM = 'flx-calendar';
  const EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  const LONG_MS = 15 * 60 * 1000;
  const MOST = 200; // events in one go
  const SAFE = /^\d{4,12}$/;

  class CalendarError extends Error {}
  async function call(token, method, path, body) {
    let response;
    try {
      response = await fetch(`${EVENTS}${path}`, {
        method,
        headers: Object.assign({ Authorization: `Bearer ${token}` }, body ? { 'Content-Type': 'application/json' } : {}),
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      });
    } catch (_error) {
      throw Object.assign(new CalendarError('offline'), { status: 0 });
    }
    if (response.ok) return;
    const answer = await response.json().catch(() => ({}));
    const error = answer.error || {};
    throw Object.assign(new CalendarError(error.message || `Calendar answered ${response.status}`), {
      status: response.status,
      reason: `${((error.errors || [])[0] || {}).reason || ''} ${error.status || ''} ${error.message || ''}`,
    });
  }

  function eventOf(id, item) {
    const at = T.dueAt(item);
    const name = String((item.fields && item.fields.client) || item.name || `lead ${id}`).slice(0, 80);
    const c = T.clocks(item);
    const url = `https://crm.flyluxury.com/leads/${id}`;
    return {
      summary: `Call ${name}`,
      description: [T.noteOf(item), c.theirs && `${c.theirs} for the client (${c.zone})`, url].filter(Boolean).join('\n'),
      start: { dateTime: new Date(at).toISOString() },
      end: { dateTime: new Date(at + LONG_MS).toISOString() },
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }, { method: 'popup', minutes: 0 }] },
      transparency: 'transparent', // doesn't make you look busy
      visibility: 'private', // coworkers who can see your calendar don't see the client
      status: 'confirmed',
      source: { title: 'Lead in the CRM', url },
    };
  }
  // The same ids on every computer. Google keeps a deleted event's id: if it can't come back, the second one is used.
  const idsOf = (id, at) => [`fle${id}`, `fle${id}t${Math.floor(at / 60000).toString(32)}`];

  async function put(token, id, event, known) {
    const ids = idsOf(id, Date.parse(event.start.dateTime));
    const tries = known && !ids.includes(known) ? [known, ...ids] : known ? [known, ...ids.filter((x) => x !== known)] : ids;
    let last;
    for (const eid of tries) {
      try {
        await call(token, 'PUT', `/${eid}`, event);
        return eid;
      } catch (error) {
        last = error;
        if (![403, 404, 409, 410].includes(error.status) || /accessNotConfigured|SERVICE_DISABLED|insufficient|rateLimit|quota/i.test(error.reason || '')) throw error;
      }
      try {
        await call(token, 'POST', '', Object.assign({ id: eid }, event));
        return eid;
      } catch (error) {
        last = error;
        if (error.status !== 409) throw error;
      }
    }
    throw last;
  }
  const drop = (token, eid) => call(token, 'DELETE', `/${eid}`).catch((error) => {
    if (![404, 410].includes(error.status)) throw error; // already gone
  });

  const settings = (stored) => {
    const cal = stored[KEY] || {};
    const account = stored[ACCOUNT] || {};
    return { on: Boolean(cal.on && account.email && String(account.email).toLowerCase() === cal.email && !stored[LOCK]), cal };
  };
  async function say(state) {
    const { [KEY]: cal } = await chrome.storage.local.get(KEY);
    if (cal && cal.on && cal.state !== state) await chrome.storage.local.set({ [KEY]: { ...cal, state, at: Date.now() } });
  }

  // What has to change: { put: [[id, event, mark, at]], drop: [[id, eid]] }
  function plan(items, sent, now = Date.now()) {
    const todo = { put: [], drop: [], forget: [] };
    for (const [id, item] of Object.entries(items)) {
      const at = SAFE.test(id) && item ? T.dueAt(item) : null;
      if (at === null || at <= now) continue;
      const event = eventOf(id, item);
      const mark = JSON.stringify([at, event.summary, event.description]);
      if (!sent[id] || sent[id].mark !== mark) todo.put.push([id, event, mark, at]);
    }
    for (const [id, was] of Object.entries(sent)) {
      if (items[id] && T.dueAt(items[id]) !== null) continue;
      if (was.at > now) todo.drop.push([id, was.eid]);
      else todo.forget.push(id); // it has been: the event stays in the calendar as it was
    }
    return todo;
  }

  let running = null;
  let again = false;
  async function once() {
    const stored = await chrome.storage.local.get([KEY, SENT, LATER, ACCOUNT, LOCK]);
    if (!settings(stored).on) return;
    const sent = { ...(stored[SENT] || {}) };
    const todo = plan(stored[LATER] || {}, sent);
    if (!todo.put.length && !todo.drop.length && !todo.forget.length) {
      chrome.alarms.clear(ALARM).catch(() => null);
      return;
    }
    for (const id of todo.forget) delete sent[id];
    let state = 'ok';
    try {
      let token = todo.put.length || todo.drop.length ? await self.FlyGuard.calendarToken() : 'none needed';
      if (!token) throw Object.assign(new CalendarError('no token'), { status: 401, final: true });
      const work = [
        ...todo.drop.map(([id, eid]) => async () => { await drop(token, eid); delete sent[id]; }),
        ...todo.put.map(([id, event, mark, at]) => async () => { sent[id] = { at, mark, eid: await put(token, id, event, sent[id] && sent[id].eid) }; }),
      ].slice(0, MOST);
      for (const step of work) {
        try {
          await step();
        } catch (error) {
          if (error.status !== 401) throw error;
          token = await self.FlyGuard.calendarToken(true); // it ran out: a new one, once
          if (!token) throw error;
          await step();
        }
      }
    } catch (error) {
      const why = error.reason || '';
      if (/accessNotConfigured|SERVICE_DISABLED/i.test(why)) state = 'setup';
      else if (error.status === 401 || /insufficient/i.test(why)) state = 'signin';
      else state = 'error';
      console.warn('[FLE] calendar', error && error.message);
    }
    await chrome.storage.local.set({ [SENT]: sent });
    await say(state);
    // Not finished (offline, Google busy, not switched on yet): again later.
    if (state === 'ok') chrome.alarms.clear(ALARM).catch(() => null);
    else chrome.alarms.create(ALARM, { delayInMinutes: state === 'error' ? 3 : 30 });
  }
  function sync() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await once().catch((error) => console.warn('[FLE] calendar', error));
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  // Switched on: Google asks once (which account, and to let FLE write follow-ups in it).
  async function turnOn() {
    const got = await self.FlyGuard.allowCalendar();
    if (!got.ok) return got;
    await chrome.storage.local.set({ [KEY]: { on: true, email: got.email, state: 'ok', at: Date.now() } });
    await sync();
    return { ok: true, state: ((await chrome.storage.local.get(KEY))[KEY] || {}).state };
  }
  // Switched off: the follow-ups still to come leave the calendar.
  async function turnOff() {
    const stored = await chrome.storage.local.get([SENT, KEY]);
    await chrome.storage.local.set({ [KEY]: { ...(stored[KEY] || {}), on: false } });
    if (running) await running.catch(() => null);
    const sent = (await chrome.storage.local.get(SENT))[SENT] || {};
    const token = Object.values(sent).some((x) => x.at > Date.now()) ? await self.FlyGuard.calendarToken().catch(() => null) : null;
    if (token) for (const x of Object.values(sent)) if (x.at > Date.now()) await drop(token, x.eid).catch(() => null);
    await chrome.storage.local.remove(SENT);
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || message.type !== 'flx-calendar') return undefined;
    const from = String((sender && (sender.url || (sender.tab && sender.tab.url))) || '');
    if (!sender || sender.id !== chrome.runtime.id || !(/^https:\/\/crm\.flyluxury\.com\//.test(from) || /\/popup\.html/.test(from))) {
      sendResponse({ ok: false });
      return false;
    }
    (message.on ? turnOn() : turnOff()).then(sendResponse, () => sendResponse({ ok: false, reason: 'failed' }));
    return true;
  });
  let timer = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(changes[LATER] || changes[LOCK] || changes[ACCOUNT])) return;
    clearTimeout(timer);
    timer = setTimeout(sync, 800);
  });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM) sync();
  });
  sync(); // whenever the background wakes up: only asks Google something when there's something to change
  return Object.freeze({ sync, plan, eventOf, turnOn, turnOff });
})();
if (typeof self !== 'undefined') self.FlyCalendar = FlyCalendar;
