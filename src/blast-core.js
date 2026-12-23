// Blast email: the list of leads you picked, and filling a template from a lead's CRM details.
// Shared by the CRM pages (blast-list.js), the Blast email page (blast.js) and background.js.
(function attachBlastCore(globalScope, factory) {
  'use strict';
  const api = factory(globalScope && globalScope.FlTextTemplatesCore);
  if (typeof module === 'object' && module !== null && module.exports) module.exports = api;
  if (globalScope) globalScope.FlBlastCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi(T) {
  'use strict';

  // chrome.storage.local (this computer)
  const STORAGE = Object.freeze({
    list: 'flxBlastList', // [{ number, name, request, addedAt }]
    log: 'flxBlastLog', // { <lead number>: [{ template, name, at }] } (blasts sent to each lead)
    job: 'flxBlastJob', // the blast being sent (background.js runs it)
    daily: 'flxBlastDaily', // { date: 'YYYY-MM-DD', count }
    signature: 'flxEmailSignature', // HTML pasted on the Templates page, added to blasts
    account: 'flxGmailAccount', // { email } connected for sending
    noEmail: 'flxNoEmail', // { <email>: { name, lead, at } } never blasted (synced to your Drive, template-sync.js)
  });
  const MAX_LIST = 300;
  const DAILY_CAP = 300; // emails a day from FLE (Gmail's own limit is far higher)
  const MAX_LOG_LEADS = 3000;
  // The CRM's cabin_class numbers
  const CABINS = Object.freeze({ 1: 'business class', 2: 'economy', 3: 'first class', 4: 'premium economy' });
  // The CRM's status_id numbers that shouldn't normally get a blast
  const CLOSED_STATUS = Object.freeze({ 3: 'Sold', 4: 'Sold and closed', 5: 'Expired' });
  const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

  const area = () => chrome.storage.local;
  const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

  async function getList() {
    const stored = await area().get(STORAGE.list);
    return Array.isArray(stored[STORAGE.list]) ? stored[STORAGE.list] : [];
  }

  async function addToList(entries) {
    const list = await getList();
    const have = new Set(list.map((item) => item.number));
    let added = 0;
    for (const entry of entries) {
      const number = clean(entry && entry.number);
      if (!/^\d{3,12}$/.test(number) || have.has(number) || list.length >= MAX_LIST) continue;
      list.push({ number, name: clean(entry.name).slice(0, 80), request: clean(entry.request).slice(0, 120), addedAt: Date.now() });
      have.add(number);
      added += 1;
    }
    if (added) await area().set({ [STORAGE.list]: list });
    return { added, total: list.length, full: list.length >= MAX_LIST };
  }

  async function removeFromList(numbers) {
    const drop = new Set(numbers.map(String));
    const list = (await getList()).filter((item) => !drop.has(item.number));
    await area().set({ [STORAGE.list]: list });
    return list.length;
  }

  async function clearList() {
    await area().set({ [STORAGE.list]: [] });
  }

  // ---- "Do not email": people who asked not to get your emails. Blasts never go to them. ----
  const keyOfEmail = (email) => clean(email).toLowerCase();
  async function getNoEmail() {
    const stored = await area().get(STORAGE.noEmail);
    const map = stored[STORAGE.noEmail];
    return map && typeof map === 'object' ? map : {};
  }
  async function addNoEmail(emails, about) {
    const map = Object.assign({}, await getNoEmail());
    const added = [];
    for (const key of new Set(emails.map(keyOfEmail))) {
      if (!EMAIL.test(key) || map[key]) continue;
      map[key] = { name: clean(about && about.name).slice(0, 80), lead: clean(about && about.lead).slice(0, 12), at: Date.now() };
      added.push(key);
    }
    if (added.length) await area().set({ [STORAGE.noEmail]: map });
    return added;
  }
  async function removeNoEmail(emails) {
    const map = Object.assign({}, await getNoEmail());
    for (const email of emails) delete map[keyOfEmail(email)];
    await area().set({ [STORAGE.noEmail]: map });
  }
  // The first of these addresses that's on the list, or ''.
  const noEmailHit = (map, addresses) => (addresses || []).map(keyOfEmail).find((key) => map && Object.prototype.hasOwnProperty.call(map, key)) || '';

  // 'YYYY-MM-DD' on this computer
  function today() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  // Everything a template can use, from the lead's CRM details (see background.js crmLeadDetails).
  function valuesFromLead(lead, mine, airports) {
    const passengers = lead.passengers || {};
    const request = {
      legs: (lead.legs || []).map((leg) => ({ origin: leg.from, dest: leg.to, date: leg.date })),
      passengers: { adults: passengers.adults || 0, children: passengers.children || 0, infantsOnLap: passengers.infants || 0 },
    };
    const values = T.valuesFor({ name: lead.name, leadId: lead.number, request }, mine, airports);
    values.cabin = CABINS[lead.cabinClass] || '';
    return values;
  }

  // The lead's email addresses that look valid, main one first.
  function addressesOf(lead) {
    const all = [lead.email].concat(lead.emails || []).map(clean).filter((email) => EMAIL.test(email));
    return all.filter((email, index) => all.findIndex((other) => other.toLowerCase() === email.toLowerCase()) === index);
  }

  return Object.freeze({
    STORAGE,
    MAX_LIST,
    DAILY_CAP,
    MAX_LOG_LEADS,
    CABINS,
    CLOSED_STATUS,
    EMAIL,
    getList,
    addToList,
    removeFromList,
    clearList,
    getNoEmail,
    addNoEmail,
    removeNoEmail,
    noEmailHit,
    today,
    valuesFromLead,
    addressesOf,
  });
});
