// Text templates: the blanks a template can use, and filling them in from a lead.
// Shared by the lead page (text-templates.js) and the Text templates page (templates.js).
(function attachTextTemplatesCore(globalScope, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module !== null && module.exports) module.exports = api;
  if (globalScope) globalScope.FlTextTemplatesCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi() {
  'use strict';

  // Saved per person in chrome.storage.sync (follows their Chrome profile).
  const STORAGE = Object.freeze({
    myName: 'flxMyName',
    myPhone: 'flxMyPhone',
    myEmail: 'flxMyEmail', // not set: the account you're signed in to FLE with
    order: 'flxTplOrder', // [id, id, …]
    itemPrefix: 'flxTpl_', // flxTpl_<id> = { name, body }
  });

  // The blanks, in the order the buttons show them. Written in a template as {first name} etc.
  // noButton: still filled in where a template has it, but no longer offered (Lead ID, 1.6).
  const BLANKS = Object.freeze([
    // Examples = the example lead the Text templates page uses when it wasn't opened from a lead.
    { key: 'first name', label: 'First name', example: 'Joe' },
    { key: 'full name', label: 'Full name', example: 'Joe Doe' },
    { key: 'my name', label: 'My name', example: '[your name]' },
    { key: 'my phone', label: 'My phone', example: '[your phone]' },
    { key: 'my email', label: 'My email', example: '[your email]' },
    { key: 'route', label: 'Route', example: 'New York ⇆ Paris' },
    { key: 'from', label: 'From city', example: 'New York' },
    { key: 'to', label: 'To city', example: 'Paris' },
    { key: 'dates', label: 'Dates', example: 'Jun 10 – Jun 20' },
    { key: 'passengers', label: 'Passengers', example: '2 adults' },
    { key: 'cabin', label: 'Cabin', example: 'business class' },
    { key: 'lead id', label: 'Lead ID', example: '1234567', noButton: true },
  ]);
  const BUTTONS = Object.freeze(BLANKS.filter((blank) => !blank.noButton));
  const BLANK_PATTERN = /\{\s*([A-Za-z][A-Za-z ]*?)\s*\}/g;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const CABINS = Object.freeze({ 1: 'economy', 2: 'premium economy', 3: 'business class', 4: 'first class' });

  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

  // "GENE SMITH" / "gene smith" -> "Gene Smith"; names typed with mixed case are kept as they are.
  function properName(name) {
    const text = clean(name);
    if (!text || (text !== text.toUpperCase() && text !== text.toLowerCase())) return text;
    return text.toLowerCase().replace(/(^|[\s'-])([a-zà-ɏ])/g, (_m, lead, letter) => lead + letter.toUpperCase());
  }

  // ---- You: your name, phone and email (Templates page), the same on every lead ----
  const MINE = Object.freeze([
    { key: 'my name', store: STORAGE.myName, word: 'name' },
    { key: 'my phone', store: STORAGE.myPhone, word: 'phone number' },
    { key: 'my email', store: STORAGE.myEmail, word: 'email' },
  ]);
  const MINE_STORES = Object.freeze(MINE.map((item) => item.store));
  const ACCOUNT = 'flxFleAccount'; // chrome.storage.local: { email, name, at } (fle-guard.js)
  const isMine = (key) => MINE.some((item) => item.key === key);

  // From what's saved: { 'my name', 'my phone', 'my email' }.
  function mineFrom(sync, account) {
    const values = {};
    for (const item of MINE) values[item.key] = clean(sync && sync[item.store]);
    if (!values['my email']) values['my email'] = clean(account && account.email);
    return values;
  }
  async function loadMine() {
    const [sync, local] = await Promise.all([
      chrome.storage.sync.get([...MINE_STORES]).catch(() => ({})),
      chrome.storage.local.get(ACCOUNT).catch(() => ({})),
    ]);
    return mineFrom(sync, local && local[ACCOUNT]);
  }
  // Which of yours a filled template is missing: "name", "name and phone number"… ('' if none).
  const mineMissing = (missing) => joinList(MINE.filter((item) => (missing || []).includes(item.key)).map((item) => item.word));

  function cityName(code, airports) {
    const entry = airports && Object.prototype.hasOwnProperty.call(airports, code) ? airports[code] : null;
    return entry ? entry[0] : code;
  }

  // "2027-05-04" -> "May 4"
  function shortDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return match ? `${MONTHS[Number(match[2]) - 1]} ${Number(match[3])}` : '';
  }

  function countText(count, one, many) {
    return `${count} ${count === 1 ? one : many}`;
  }

  function joinList(parts) {
    if (parts.length <= 1) return parts.join('');
    return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  }

  // Round trip: "Oklahoma City ⇆ Milan"; one way: "Oklahoma City → Milan";
  // multi-city: "Oklahoma City → Milan → Rome" (or "A → B, C → D" when the legs don't connect).
  function routeText(request, airports) {
    const legs = (request && request.legs) || [];
    if (!legs.length) return { route: '', from: '', to: '' };
    const city = (code) => cityName(code, airports);
    const first = legs[0];
    const roundTrip = legs.length === 2 && legs[1].origin === first.dest && legs[1].dest === first.origin;
    if (roundTrip) return { route: `${city(first.origin)} ⇆ ${city(first.dest)}`, from: city(first.origin), to: city(first.dest) };
    const pieces = [];
    let chain = [city(first.origin), city(first.dest)];
    for (let i = 1; i < legs.length; i += 1) {
      if (city(legs[i].origin) === chain[chain.length - 1]) {
        // connects (also HND → NRT: same city): "Los Angeles → Tokyo → Los Angeles"
        if (city(legs[i].dest) !== chain[chain.length - 1]) chain.push(city(legs[i].dest));
      } else {
        pieces.push(chain.join(' → '));
        chain = [city(legs[i].origin), city(legs[i].dest)];
      }
    }
    pieces.push(chain.join(' → '));
    // "to city" is always the first segment's destination: for a multi-city (PDX→JRO, ZNZ→SEA)
    // it's JRO, not the last airport (Dean saw it default to Seattle); a round trip already
    // uses first.dest above, and a one-way has a single segment, so first.dest is its destination.
    return { route: pieces.join(', '), from: city(first.origin), to: city(first.dest) };
  }

  function passengersText(passengers) {
    if (!passengers) return '';
    const infants = (passengers.infantsOnLap || 0) + (passengers.infantsInSeat || 0);
    const parts = [];
    if (passengers.adults) parts.push(countText(passengers.adults, 'adult', 'adults'));
    if (passengers.children) parts.push(countText(passengers.children, 'child', 'children'));
    if (infants) parts.push(countText(infants, 'infant', 'infants'));
    return joinList(parts);
  }

  // Everything a template can use, from what's known about the lead.
  // lead: { name, leadId, request (FlyLeadCore.parseRequestDetails value) }, mine (see mineFrom), airports
  function valuesFor(lead, mine, airports) {
    const full = properName(lead && lead.name);
    const request = lead && lead.request;
    const route = routeText(request, airports);
    const dates = request && request.legs ? request.legs.map((leg) => shortDate(leg.date)).filter(Boolean) : [];
    return {
      'first name': full.split(' ')[0] || '',
      'full name': full,
      'my name': clean(mine && mine['my name']),
      'my phone': clean(mine && mine['my phone']),
      'my email': clean(mine && mine['my email']),
      route: route.route,
      from: route.from,
      to: route.to,
      dates: dates.length === 2 ? `${dates[0]} – ${dates[1]}` : dates.join(', '),
      passengers: passengersText(request && request.passengers),
      cabin: request && CABINS[request.seat] ? CABINS[request.seat] : '',
      'lead id': clean(lead && lead.leadId),
    };
  }

  function examples() {
    const values = {};
    for (const blank of BLANKS) values[blank.key] = blank.example;
    return values;
  }

  // Fill a template. Blanks with no value are left out (and the spacing around them tidied);
  // blanks FLE doesn't know are kept as typed, so a typo is easy to spot.
  function fill(body, values) {
    const missing = [];
    const unknown = [];
    const known = new Set(BLANKS.map((blank) => blank.key));
    let text = String(body || '').replace(BLANK_PATTERN, (whole, rawKey) => {
      const key = rawKey.toLowerCase().replace(/\s+/g, ' ');
      if (!known.has(key)) {
        if (!unknown.includes(whole)) unknown.push(whole);
        return whole;
      }
      const value = values && values[key] ? String(values[key]) : '';
      if (!value && !missing.includes(key)) missing.push(key);
      return value;
    });
    if (missing.length) {
      text = text
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+([,.!?;:])/g, '$1')
        .replace(/^[ \t]+|[ \t]+$/gm, '');
    }
    return { text, missing, unknown };
  }

  // Texts are sent in parts: 160 characters each (153 when split), or 70 (67 when split)
  // as soon as there's any character outside the basic SMS set (like ⇆, emoji or curly quotes).
  const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  const GSM_EXTRA = '^{}\\[~]|€';
  function smsInfo(text) {
    const value = String(text || '');
    let basic = true;
    let units = 0;
    for (const char of value) {
      if (GSM.includes(char)) units += 1;
      else if (GSM_EXTRA.includes(char)) units += 2;
      else {
        basic = false;
        break;
      }
    }
    const length = basic ? units : [...value].length;
    const single = basic ? 160 : 70;
    const part = basic ? 153 : 67;
    const parts = length === 0 ? 0 : length <= single ? 1 : Math.ceil(length / part);
    return { length, parts, basic };
  }

  function newId() {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  }

  return Object.freeze({ STORAGE, BLANKS, BUTTONS, MINE, MINE_STORES, ACCOUNT, isMine, mineFrom, loadMine, mineMissing, properName, routeText, passengersText, shortDate, valuesFor, examples, fill, smsInfo, newId });
});
