// *I and VI* copy buttons on ITA Matrix itineraries, Kayak results and the
// Google Flights booking page; a "Get *I" button next to Basis's own "Get VI*";
// and a red passenger count on Google Flights when the search has 2+ passengers
// (Google's prices are then totals for everyone, not per person).
(() => {
  'use strict';
  if (window.__flxGdsUi) return;
  window.__flxGdsUi = true;

  const G = globalThis.FlyGds;
  const IS_MATRIX = /(^|\.)matrix\.itasoftware\.com$/.test(location.hostname);
  const IS_KAYAK = /(^|\.)kayak\.com$/.test(location.hostname);
  const IS_GOOGLE = location.hostname === 'www.google.com';
  const IS_BASIS = location.hostname === 'agentsearch.vercel.app';
  if (G) (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('gds'); // fle-selfcheck.js
  if (!G || (!IS_MATRIX && !IS_KAYAK && !IS_GOOGLE && !IS_BASIS)) return;

  let settings = Object.assign({}, G.DEFAULT_SETTINGS);
  try {
    chrome.storage.sync.get(G.DEFAULT_SETTINGS, (stored) => {
      if (stored) settings = Object.assign({}, G.DEFAULT_SETTINGS, stored);
    });
    chrome.storage.onChanged.addListener((changes) => {
      for (const [key, change] of Object.entries(changes)) settings[key] = change.newValue;
    });
  } catch (error) {
    // storage unavailable (tests); defaults stay
  }

  // ---------- shared bits ----------

  let toastTimer = null;
  function toast(text, isError) {
    let box = document.getElementById('flx-gds-toast');
    const M = globalThis.FlyMotion; // fle-motion.js
    const up = Boolean(box) && box.style.display !== 'none' && !(M && M.stay(box)); // already showing: only its text changes
    if (!box) {
      box = document.createElement('div');
      box.id = 'flx-gds-toast';
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.className = isError === 'warn' ? 'flx-gds-warn' : isError ? 'flx-gds-error' : '';
    box.style.display = 'block';
    if (M && !up) M.rise(box);
    clearTimeout(toastTimer);
    const gone = () => { box.style.display = 'none'; };
    toastTimer = setTimeout(() => (M ? M.leave(box, gone) : gone()), isError ? 5500 : 2200);
  }

  async function writeClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (error) {
      // fall back below
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('Clipboard blocked');
  }

  let nextId = 1;
  function askMain(message, replyType, timeoutMs) {
    const id = `${Date.now()}-${nextId++}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMessage);
        reject(new Error('timeout'));
      }, timeoutMs);
      function onMessage(event) {
        const msg = event.data;
        if (event.source !== window || !msg || msg.source !== 'flx-gds-main' || msg.type !== replyType) return;
        if (msg.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(msg);
      }
      window.addEventListener('message', onMessage);
      window.postMessage(Object.assign({ source: 'flx-gds', id }, message), '*');
    });
  }

  function format(kind, itinerary) {
    return kind === 'vi' ? G.formatVI(itinerary) : G.formatStarI(itinerary, settings);
  }

  async function copyItinerary(kind, getItinerary, button) {
    if (button) button.disabled = true;
    try {
      const itinerary = await getItinerary();
      const text = format(kind, itinerary);
      await writeClipboard(text);
      const n = itinerary.segments.length;
      const done = `Copied ${kind === 'vi' ? 'VI*' : '*I'} (${n} flight${n === 1 ? '' : 's'})`;
      const warning = await copyWarning(itinerary);
      if (warning) toast(`${done} · ${warning}`, 'warn');
      else toast(done);
      return true;
    } catch (error) {
      toast(error && error.userMessage ? error.userMessage : 'Couldn’t copy this itinerary. Refresh the page and try again.', true);
      alarmFor(error, `${SITE} ${kind === 'vi' ? 'VI*' : '*I'}`);
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }

  function makeButton(label, kind, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('data-flx-gds-kind', kind);
    button.addEventListener(
      'click',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick(kind, button);
      },
      true,
    );
    // Keep Kayak from opening the deal / toggling details.
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
      button.addEventListener(type, (event) => event.stopPropagation());
    }
    return button;
  }

  function userError(message) {
    return Object.assign(new Error(message), { userMessage: message });
  }

  // Errors that mean the page looks different from what FLE expects (not "choose your flights
  // first"-type steps): also show "FLE couldn't read this page – Report".
  const READ_FAILURE = /^Couldn’t (?:read|find)|didn’t hand over|hasn’t shared/;
  function alarmFor(error, where) {
    const message = error && error.userMessage;
    if (message && READ_FAILURE.test(message) && globalThis.FlyAlarm) globalThis.FlyAlarm.show(where, message);
  }
  const SITE = IS_MATRIX ? 'Matrix' : IS_KAYAK ? 'Kayak' : IS_GOOGLE ? 'Google Flights' : 'Basis';

  // ---------- availability buttons: OB / IB (one per direction) ----------
  // Each copies a Sabre availability entry for that direction's flights, e.g.
  // 124DECPHXEDI943APHL-278¥AA¥AA, so you can search them with live availability.
  // Directions come from the site's own grouping, checked against the turnaround point
  // (gds-format.js directions()): if they disagree the buttons show city pairs and "check this one".
  // Times are read in each airport's own time zone, so a trip across zones or the date line isn't
  // misread as backwards; anything still off is copied with a warning, never blocked. Times that seem
  // to run backwards aren't flagged at all: Sabre itself says if the entry is wrong.

  const COORDS = globalThis.FlyAirportCoords || globalThis.FlyAirportCoords || null;
  const directionsOf = (itinerary) => G.directions(itinerary, COORDS);

  // The lead's passenger count, when this search was opened from a lead (background.js remembers it).
  function askLeadPax() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'flx-search-lead-pax' }, (reply) => {
          try {
            resolve(!chrome.runtime.lastError && reply && Number.isInteger(reply.pax) ? reply.pax : null);
          } catch (_error) {
            resolve(null);
          }
        });
        setTimeout(() => resolve(null), 800);
      } catch (_error) {
        resolve(null); // extension reloaded / tests
      }
    });
  }

  // Copied, but worth a look: a different passenger count from the lead, or odd dates.
  async function copyWarning(itinerary) {
    const seats = Number(itinerary && itinerary.seats) || 0;
    const leadPax = await askLeadPax();
    if (leadPax && seats && seats !== leadPax) return `the lead has ${leadPax} passenger${leadPax === 1 ? '' : 's'}, this search has ${seats}`;
    return G.dateWarning(itinerary);
  }

  async function copyAvailability(index, label, getItinerary, button) {
    if (button) button.disabled = true;
    try {
      const itinerary = await getItinerary();
      const ways = directionsOf(itinerary);
      const flights = ways.groups[index];
      if (!flights || ways.labels[index] !== label) throw userError('This itinerary changed. Try again.');
      await writeClipboard(G.formatAvailability(flights));
      // The copy always goes through. A real snag — flights that don't connect, a passenger or date
      // oddity, or a direction FLE couldn't confirm — rides along as a warning so the agent can check,
      // instead of blocking the copy.
      const notes = [];
      if (ways.problem) notes.push(ways.problem);
      const warning = await copyWarning(itinerary);
      if (warning) notes.push(warning);
      else if (ways.flagged && !ways.problem) notes.push('check this one');
      if (notes.length) toast(`${label} copied · ${notes.join(' · ')}`, 'warn');
      else toast(`${label} copied`);
      return true;
    } catch (error) {
      toast(error && error.userMessage ? error.userMessage : 'Couldn’t copy this itinerary. Refresh the page and try again.', true);
      alarmFor(error, `${SITE} ${label}`);
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }

  // OB / IB buttons at the end of `box` (city pairs for 3+ legs or when flagged), replacing the old
  // ones when the directions change. Hover a button to see the flights it copies.
  function setDirectionButtons(box, ways, getItinerary) {
    if (!ways || !ways.labels.length) return;
    const key = `${ways.labels.join(',')}|${ways.titles.join(',')}|${ways.flagged ? 1 : 0}|${ways.problem || ''}`;
    if (box.getAttribute('data-flx-gds-ways') === key) return;
    box.setAttribute('data-flx-gds-ways', key);
    for (const old of box.querySelectorAll('[data-flx-gds-kind="avail"], [data-flx-gds-kind="note"]')) old.remove();
    ways.labels.forEach((label, index) => {
      const button = makeButton(label, 'avail', (_kind, clicked) => copyAvailability(index, label, getItinerary, clicked));
      button.setAttribute('aria-label', `Copy Sabre availability for ${ways.titles[index]}`);
      button.title = ways.problem ? ways.problem : ways.titles[index];
      if (ways.problem) button.setAttribute('data-flx-gds-problem', '');
      box.append(button);
    });
    if (ways.flagged) {
      const note = document.createElement('span');
      note.setAttribute('data-flx-gds-kind', 'note');
      note.textContent = 'check this one';
      note.title = 'FLE couldn’t confirm which flights are the way out and the way back. Check before using.';
      box.append(note);
    }
  }

  // ---------- ITA Matrix ----------

  function findMatrixJsonButton() {
    return [...document.querySelectorAll('button')].find((b) => /copy itinerary as json/i.test(b.textContent));
  }

  async function matrixItinerary() {
    const source = findMatrixJsonButton();
    if (!source) throw userError('Open a Matrix itinerary first (the page with “How to buy this ticket”).');
    const reply = askMain({ type: 'matrix-arm' }, 'matrix-json', 2500);
    await new Promise((resolve) => setTimeout(resolve, 0));
    source.click();
    const msg = await reply.catch(() => {
      throw userError('Matrix didn’t hand over the itinerary. Reload the page and try again.');
    });
    return G.fromMatrix(msg.text);
  }

  // Matrix's itinerary grid (the itinerary page and every expanded row in the results list): a
  // header per direction ("Los Angeles (LAX) → Ahmedabad (AMD) on Wed, Dec 23"), then each flight
  // with its times, airline logo (code), flight number and the layover before the next one.
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const ON_DATE = /\bon\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\b/;
  const CODES = /\(([A-Z]{3})\)[^()]*\(([A-Z]{3})\)/;
  const pad = (n) => String(n).padStart(2, '0');

  function matrixSearch() {
    try {
      const raw = new URL(location.href).searchParams.get('search');
      return raw ? JSON.parse(atob(raw)) : null;
    } catch (_error) {
      return null;
    }
  }

  function clock24(text) {
    const m = /(\d{1,2}):(\d{2})\s*([AP])M/i.exec(text || '');
    if (!m) return null;
    let h = Number(m[1]) % 12;
    if (/p/i.test(m[3])) h += 12;
    return { h, min: Number(m[2]) };
  }

  function minutesOf(text) {
    const m = /\((?:(\d+)h)?\s*(?:(\d+)m)?\)/.exec(text || '');
    return m && (m[1] || m[2]) ? Number(m[1] || 0) * 60 + Number(m[2] || 0) : null;
  }

  function matrixGridItinerary(grid) {
    const list = grid.querySelector('.itinerary-list') || grid;
    const search = matrixSearch();
    const firstDate = search && search.slices && search.slices[0] && search.slices[0].dates && search.slices[0].dates.departureDate;
    const now = new Date();
    let year = /^\d{4}/.test(firstDate || '') ? Number(firstDate.slice(0, 4)) : now.getFullYear();
    let lastDay = null;
    const dayOf = (m, d) => Date.UTC(year, m - 1, d) / 86400000;
    const dated = (monthText, day) => {
      const m = MONTHS[String(monthText).toLowerCase().slice(0, 3)];
      if (!m) return null;
      if (!firstDate && lastDay === null && dayOf(m, day) < Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) - 1) year += 1;
      if (lastDay !== null && dayOf(m, day) < lastDay - 1) year += 1; // Dec → Jan
      lastDay = dayOf(m, day);
      return { y: year, m, d: day };
    };

    const segments = [];
    let journey = -1;
    let headerDate = null;
    let layover = null;
    for (const el of list.children) {
      if (el.classList.contains('itin-header')) {
        journey += 1;
        const on = ON_DATE.exec(el.textContent || '');
        headerDate = on ? dated(on[1], Number(on[2])) : null;
        layover = null;
      } else if (el.classList.contains('layover-text')) {
        layover = minutesOf(el.textContent);
      } else if (el.classList.contains('itinerary-item')) {
        const lines = [...el.querySelectorAll('.info-line')];
        const routeLine = lines[0] ? lines[0].textContent : '';
        const codes = CODES.exec(routeLine);
        const on = ON_DATE.exec(routeLine);
        const date = on ? dated(on[1], Number(on[2])) : headerDate;
        const timeLine = el.querySelector('.time-line');
        const times = timeLine ? [...timeLine.querySelectorAll('b')].map((b) => clock24(b.textContent)) : [];
        const logo = el.querySelector('img.carrier-img');
        const carrier = (/\/([A-Z0-9]{2})\.png/i.exec((logo && logo.getAttribute('src')) || '') || [])[1];
        const number = (/(\d{1,4})\s*(?:\(|$)/.exec(((lines[2] && lines[2].textContent) || '').trim()) || [])[1];
        if (!codes || !date || !times[0] || !carrier || !number || journey < 0) throw userError('Couldn’t read every flight here. Open the itinerary and try again.');
        segments.push({
          journey,
          carrier: carrier.toUpperCase(),
          flight: String(Number(number)),
          origin: codes[1],
          dest: codes[2],
          departure: `${date.y}-${pad(date.m)}-${pad(date.d)}T${pad(times[0].h)}:${pad(times[0].min)}`,
          arrival: null,
          duration: timeLine ? minutesOf(timeLine.textContent) : null,
          waitBefore: layover,
        });
        layover = null;
      }
    }
    // Arrival times: from the layover shown before the next flight (same airport, same clock);
    // the last flight of a direction from its duration (only used to check the dates).
    const iso = (ms) => new Date(ms).toISOString().slice(0, 16);
    const at = (text) => Date.parse(`${text}:00Z`);
    segments.forEach((seg, i) => {
      const next = segments[i + 1];
      if (next && next.journey === seg.journey && Number.isFinite(next.waitBefore)) seg.arrival = iso(at(next.departure) - next.waitBefore * 60000);
      else if (Number.isFinite(seg.duration)) seg.arrival = G.arrivalIso(seg.departure, seg.origin, seg.dest, seg.duration);
      else seg.arrival = seg.departure;
    });
    const pax = (search && search.pax) || {};
    const seats = (Number(pax.adults) || 0) + (Number(pax.children) || 0) + (Number(pax.seniors) || 0) + (Number(pax.youth) || 0) || 1;
    if (!segments.length) throw userError('Couldn’t read every flight here. Open the itinerary and try again.');
    return { seats, segments };
  }

  function matrixGridWays(grid) {
    try {
      return directionsOf(matrixGridItinerary(grid));
    } catch (error) {
      // The itinerary is on the page but FLE can't read it: Matrix probably changed its layout.
      if (grid.querySelector('.itinerary-item')) alarmFor(error, 'Matrix itinerary (OB / IB)');
      return null;
    }
  }

  // Results list: OB / IB buttons in every expanded row.
  function decorateMatrixResults() {
    for (const grid of document.querySelectorAll('tr.detail-row matrix-itinerary-grid, .detail-container matrix-itinerary-grid')) {
      const host = grid.closest('.detail-container') || grid.parentElement;
      if (!host || !grid.getClientRects().length) continue;
      let bar = host.querySelector(':scope > [data-flx-gds-row="matrix"]');
      if (!bar) {
        bar = document.createElement('div');
        bar.setAttribute('data-flx-gds-row', 'matrix');
        host.insertBefore(bar, host.firstChild);
      }
      setDirectionButtons(bar, matrixGridWays(grid), async () => matrixGridItinerary(grid));
    }
  }

  function floatingPanel(getItinerary) {
    let panel = document.getElementById('flx-gds-panel');
    if (panel) return panel;
    panel = document.createElement('div');
    panel.id = 'flx-gds-panel';
    const onClick = (kind, button) => copyItinerary(kind, getItinerary, button);
    panel.append(makeButton('*I', 'i', onClick), makeButton('VI*', 'vi', onClick));
    document.body.appendChild(panel);
    return panel;
  }

  function syncPanel(show, getItinerary, waysNow, getWaysItinerary) {
    const panel = document.getElementById('flx-gds-panel');
    if (show && document.body) {
      const box = floatingPanel(getItinerary);
      box.style.display = '';
      const ways = waysNow ? waysNow() : null;
      if (ways) setDirectionButtons(box, ways, getWaysItinerary || getItinerary);
    } else if (panel) panel.style.display = 'none';
  }

  function syncMatrix() {
    // *I / VI* from Matrix's own JSON; OB / IB from the itinerary grid on the page.
    const grid = () => document.querySelector('matrix-itinerary-grid');
    syncPanel(
      /^\/itinerary/.test(location.pathname),
      matrixItinerary,
      () => (grid() ? matrixGridWays(grid()) : null),
      async () => {
        const current = grid();
        if (!current) throw userError('Open a Matrix itinerary first.');
        return matrixGridItinerary(current);
      },
    );
    if (/^\/flights/.test(location.pathname)) decorateMatrixResults();
  }

  // ---------- Kayak ----------

  const RESULT_ID = /[?&]code=[^&]*\.([0-9a-f]{32})(?:&|$)/i;

  function kayakResultId(card) {
    for (const link of card.querySelectorAll('a[href*="/book/flight"]')) {
      const match = RESULT_ID.exec(link.getAttribute('href') || '');
      if (match) return match[1];
    }
    return null;
  }

  async function kayakItinerary(resultId) {
    let msg;
    try {
      msg = await askMain({ type: 'kayak-get', resultId }, 'kayak-data', 1500);
    } catch (error) {
      throw userError('Reload this Kayak page once so FLE can read the flights.');
    }
    if (!msg.payload) throw userError('Kayak hasn’t shared this flight’s details yet. Reload the page and try again.');
    return G.fromKayak(Object.assign({ seats: G.kayakSeatsFromUrl(location.pathname) }, msg.payload));
  }

  function decorateKayak() {
    const links = document.querySelectorAll('a[href*="/book/flight"]');
    for (const link of links) {
      const card = link.closest('[role="group"]') || link.closest('.nrc6-wrapper');
      if (!card || card.querySelector(':scope [data-flx-gds-row]')) continue;
      const resultId = kayakResultId(card);
      if (!resultId) continue;
      const row = document.createElement('div');
      row.setAttribute('data-flx-gds-row', resultId);
      const onClick = (kind, button) =>
        copyItinerary(kind, () => kayakItinerary(row.getAttribute('data-flx-gds-row')), button);
      row.append(makeButton('*I', 'i', onClick), makeButton('VI*', 'vi', onClick));
      const host = card.querySelector('.nrc6-price-section') || card;
      host.insertBefore(row, host.firstChild);
    }
    // Kayak reuses cards when re-sorting: keep each row's result id current.
    for (const row of document.querySelectorAll('[data-flx-gds-row]')) {
      const card = row.closest('[role="group"]') || row.closest('.nrc6-wrapper');
      const id = card && kayakResultId(card);
      if (id && id !== row.getAttribute('data-flx-gds-row')) row.setAttribute('data-flx-gds-row', id);
      // Direction buttons for this result (once per result id).
      const current = row.getAttribute('data-flx-gds-row');
      if (row.getAttribute('data-flx-gds-ways-for') === current || row.hasAttribute('data-flx-gds-ways-pending')) continue;
      row.setAttribute('data-flx-gds-ways-pending', '');
      kayakItinerary(current)
        .then((itinerary) => {
          if (row.getAttribute('data-flx-gds-row') !== current) return;
          setDirectionButtons(row, directionsOf(itinerary), () => kayakItinerary(row.getAttribute('data-flx-gds-row')));
          row.setAttribute('data-flx-gds-ways-for', current);
        })
        .catch(() => null) // not loaded yet: tried again on the next pass
        .finally(() => row.removeAttribute('data-flx-gds-ways-pending'));
    }
  }


  // ---------- Google Flights ----------

  function plain(element) {
    return (element.textContent || '').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const FLIGHT_NO = /^[A-Z0-9]{2}\s?\d{1,4}$/;
  const CABIN_TEXT = /\b(first|business|premium|economy)\b/i;

  function googleSegmentBox(seg, used) {
    const want = `${seg.carrier} ${Number(seg.flight)}`;
    const leaves = [...document.querySelectorAll('span, div')].filter(
      (el) => el.childElementCount === 0 && plain(el) === want,
    );
    for (const leaf of leaves) {
      let box = leaf.closest('[jsname="lVbzR"]');
      if (!box) {
        box = leaf;
        for (let i = 0; i < 8 && box && !/Travel time/i.test(box.textContent || ''); i++) box = box.parentElement;
      }
      if (box && !used.has(box) && box.querySelector('[aria-label^="Departure time"]') && box.querySelector('[aria-label^="Arrival time"]')) {
        return { box, leaf };
      }
    }
    return null;
  }

  function googleDetail(found) {
    const { box, leaf } = found;
    const label = (selector) => (box.querySelector(selector) || {}).getAttribute?.('aria-label') || '';
    const depTime = (/(\d{1,2}:\d{2}\s*[AP]M)/i.exec(label('[aria-label^="Departure time"]').replace(/[\u00a0\u202f]/g, ' ')) || [])[1];
    const arrTime = (/(\d{1,2}:\d{2}\s*[AP]M)/i.exec(label('[aria-label^="Arrival time"]').replace(/[\u00a0\u202f]/g, ' ')) || [])[1];
    const text = plain(box);
    const leaves = [...box.querySelectorAll('div, span')].filter((el) => el.childElementCount === 0).map(plain);
    let arrDate = '';
    for (const leafText of leaves) {
      // e.g. "7:35 AM on Wed, Apr 21"
      const m = /^(\d{1,2}:\d{2} [AP]M) on [A-Za-z]{3}, ([A-Za-z]{3} \d{1,2})$/i.exec(leafText);
      if (m && arrTime && m[1].toUpperCase() === arrTime.replace(/\s+/g, ' ').toUpperCase()) arrDate = m[2];
    }
    const travel = /Travel time:\s*(?:(\d+)\s*hr)?\s*(?:(\d+)\s*min)?/i.exec(text);
    const duration = travel ? Number(travel[1] || 0) * 60 + Number(travel[2] || 0) : null;
    const row = [...leaf.parentElement.children].map(plain).filter(Boolean);
    const airline = row[0];
    const cabin = row.find((t) => CABIN_TEXT.test(t)) || '';
    const aircraft = row.find((t) => t !== airline && t !== cabin && !FLIGHT_NO.test(t)) || '';
    const operator = leaves.find((t) => /^(plane and crew by|operated by)\s+/i.test(t)) || null;
    const meals = [...box.querySelectorAll('li')].map(plain).filter((t) => /meal|snack|breakfast|lunch|dinner/i.test(t));
    return { depTime, arrTime, arrDate, duration, cabin, aircraft, operator, meals };
  }

  function readGoogleDetails(segments) {
    const used = new Set();
    return segments.map((seg) => {
      const found = googleSegmentBox(seg, used);
      if (!found) return null;
      used.add(found.box);
      return googleDetail(found);
    });
  }

  async function googleItinerary() {
    const tfs = new URL(location.href).searchParams.get('tfs');
    if (!tfs) throw userError('Choose your flights first, then use *I / VI* on the booking page.');
    const { segments } = G.decodeGoogleTfs(tfs);
    if (!segments.length) throw userError('Choose your flights first, then use *I / VI* on the booking page.');
    let details = readGoogleDetails(segments);
    if (details.some((d) => !d)) {
      // Open the "Flight details" panels and try again.
      for (const button of document.querySelectorAll('button[aria-expanded="false"][aria-label^="Flight details"]')) button.click();
      await new Promise((resolve) => setTimeout(resolve, 600));
      details = readGoogleDetails(segments);
    }
    if (details.some((d) => !d)) throw userError('Couldn’t read the flight times. Open “Flight details” for each flight and try again.');
    return G.fromGoogle(tfs, details);
  }

  // 2+ passengers: Google's prices are the total for everyone. Paint the
  // passenger button red so it's obvious before quoting a per-person price.
  function markGooglePassengers() {
    // Always on (no switch in the menu).
    for (const button of document.querySelectorAll('button[aria-label*="passenger" i]')) {
      const match = /^(\d+)\s+passengers?\b/i.exec((button.getAttribute('aria-label') || '').trim());
      const count = match ? Number(match[1]) : 0;
      if (count > 1) {
        if (button.getAttribute('data-flx-pax-many') !== String(count)) {
          button.setAttribute('data-flx-pax-many', String(count));
          button.title = `${count} passengers: Google shows the TOTAL for all ${count}. Divide by ${count} for the per-person price.`;
        }
        // Only the person icon and the number turn red (not the dropdown arrow).
        const icon = button.querySelector('svg');
        const number = [...button.querySelectorAll('span, div')].find(
          (el) => el.childElementCount === 0 && (el.textContent || '').trim() === String(count),
        );
        for (const part of [icon, number]) {
          if (part && !part.hasAttribute('data-flx-pax-red')) part.setAttribute('data-flx-pax-red', '');
        }
      } else if (button.hasAttribute('data-flx-pax-many')) {
        button.removeAttribute('data-flx-pax-many');
        button.removeAttribute('title');
        for (const part of button.querySelectorAll('[data-flx-pax-red]')) part.removeAttribute('data-flx-pax-red');
      }
    }
  }

  let googleWays = { href: null, ways: null, retryAt: 0 };
  function googleWayInfo() {
    if (googleWays.href !== location.href) googleWays = { href: location.href, ways: null, retryAt: 0 };
    if (!googleWays.ways && Date.now() >= googleWays.retryAt) {
      const href = location.href;
      googleWays.retryAt = Date.now() + 5000;
      googleItinerary()
        .then((itinerary) => {
          if (googleWays.href === href) googleWays.ways = directionsOf(itinerary);
        })
        .catch(() => null);
    }
    return googleWays.ways;
  }

  function syncGoogle() {
    syncPanel(/^\/travel\/flights\/booking/.test(location.pathname), googleItinerary, googleWayInfo);
    if (/^\/travel\/flights/.test(location.pathname)) markGooglePassengers();
  }

  // ---------- Basis ----------

  const BASIS_VI_LABEL = /^get\s*vi\s*\*$/i;
  const BASIS_SEGMENT = /\(([A-Z]{3})\)\s*to\s*[^()\n]{0,80}?\(([A-Z]{3})\)(?!\s*on\b)/;
  const BASIS_TIME_RANGE = /\d{1,2}:\d{2}\s*[AP]\.?M\.?\s*(?:to|–|—|-)\s*\d{1,2}:\d{2}/i;

  // Basis's own "Get VI*" controls: the clickable element (button / link) whose whole text is "Get VI*".
  function findBasisViButtons() {
    const found = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/vi/i.test(node.nodeValue || '')) continue;
      const start = node.parentElement;
      if (!start || start.closest('[data-flx-basis-i]') || !BASIS_VI_LABEL.test(plain(start))) continue;
      // Elements with exactly this text, from the text outwards.
      const chain = [start];
      for (let el = start.parentElement; el && el !== document.body && BASIS_VI_LABEL.test(plain(el)); el = el.parentElement) chain.push(el);
      const pick =
        chain.find((el) => el.matches('button, a, [role="button"]')) ||
        chain.find((el) => getComputedStyle(el).cursor === 'pointer') ||
        start;
      found.add(pick);
    }
    return [...found];
  }

  // The itinerary panel that this "Get VI*" belongs to.
  function basisPanelText(viButton) {
    let element = viButton.parentElement;
    for (let depth = 0; element && depth < 12; depth += 1, element = element.parentElement) {
      const text = element.innerText || '';
      if (BASIS_SEGMENT.test(text) && BASIS_TIME_RANGE.test(text)) return text;
    }
    return null;
  }

  // Search results: each quote is a card marked data-itinerary-id, and the price pop-up (with
  // "Get VI*") floats outside it. The pop-up's card is the one whose price is hovered right now
  // (its trigger shows data-state="open"); failing that, the card with the pop-up's Retail price.
  function basisQuoteCard(viButton) {
    const inside = viButton.closest('[data-itinerary-id]');
    if (inside) return inside;
    const hovered = [...document.querySelectorAll('[data-itinerary-id] a[data-state="open"]')].find((trigger) =>
      /\d/.test(trigger.textContent || ''),
    );
    if (hovered) return hovered.closest('[data-itinerary-id]');
    let popup = viButton.parentElement;
    for (let depth = 0; popup && depth < 10 && !/Retail:/i.test(popup.innerText || ''); depth += 1) popup = popup.parentElement;
    const retail = popup && /Retail:\s*[^\d]{0,4}([\d,]+(?:\.\d+)?)/i.exec(popup.innerText || '');
    if (!retail) return null;
    const amount = Number(retail[1].replace(/,/g, ''));
    const matches = [...document.querySelectorAll('[data-itinerary-id][data-json]')].filter((card) => {
      try {
        return Math.abs(Number(JSON.parse(card.getAttribute('data-json')).retail) - amount) < 0.01;
      } catch (_error) {
        return false;
      }
    });
    return matches.length === 1 ? matches[0] : null;
  }

  const basisCardDetails = (card) => {
    const text = card.innerText || '';
    return BASIS_SEGMENT.test(text) && BASIS_TIME_RANGE.test(text) ? text : null;
  };

  // Open the quote (if it's closed) and wait for its flight details.
  async function expandBasisQuote(card) {
    const shown = basisCardDetails(card);
    if (shown) return shown;
    // The flight row's own expand button (not a dialog button like Get VI*, which also has aria-expanded).
    const row = card.querySelector('button[aria-expanded]:not([aria-haspopup])');
    if (!row) return null;
    if (row.getAttribute('aria-expanded') !== 'true') row.click();
    for (const until = Date.now() + 5000; Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 150));
      const text = basisCardDetails(card);
      if (text) return text;
    }
    return null;
  }

  async function basisItinerary(viButton) {
    const card = basisQuoteCard(viButton);
    const text = card ? await expandBasisQuote(card) : basisPanelText(viButton);
    if (!text) throw userError('Couldn’t find the itinerary details for this quote.');
    const seats = /adult|passenger|traveler|traveller/i.test(text) ? G.basisSeats(text) : G.basisSeats(document.body.innerText);
    try {
      return G.fromBasis(text, { seats });
    } catch (error) {
      throw userError('Couldn’t read every flight in this itinerary. Expand the itinerary details and try again.');
    }
  }

  function decorateBasis() {
    const all = findBasisViButtons();
    // On a quote's own page (Itinerary) there's a "Get VI*" at the bottom and one per row of the
    // fare table: Get *I goes only at the bottom. (In the search results' price pop-up every
    // "Get VI*" is in a table, so those keep theirs.)
    const inTable = (vi) => Boolean(vi.closest('table, [role="table"]'));
    const hasBottomOne = all.some((vi) => !inTable(vi));
    for (const vi of all) {
      const next = vi.nextElementSibling;
      const mineAlready = next && next.hasAttribute('data-flx-basis-i');
      if (hasBottomOne && inTable(vi)) {
        if (mineAlready) {
          const ways = next.nextElementSibling;
          if (ways && ways.hasAttribute('data-flx-basis-ways')) ways.remove();
          next.remove();
        }
        continue;
      }
      if (mineAlready) continue;
      // Same element type and classes as Basis's "Get VI*", so it looks the same.
      const mine = vi.cloneNode(false);
      for (const name of ['id', 'href', 'target', 'download', 'disabled', 'aria-disabled']) mine.removeAttribute(name);
      if (mine.tagName === 'BUTTON') mine.type = 'button';
      else {
        mine.setAttribute('role', 'button');
        mine.setAttribute('tabindex', '0');
        mine.style.cursor = 'pointer';
      }
      mine.setAttribute('data-flx-basis-i', '1');
      mine.textContent = 'Get *I';
      mine.title = 'Copy this itinerary as Sabre *I lines';
      const parentStyle = vi.parentElement ? getComputedStyle(vi.parentElement) : null;
      const hasGap = parentStyle && /flex|grid/.test(parentStyle.display) && parseFloat(parentStyle.columnGap) > 0;
      if (!hasGap) mine.style.marginLeft = '22px';
      // A row that spreads its items apart (Get VI* … Request Booking): keep Get *I right next to Get VI*.
      if (parentStyle && /flex/.test(parentStyle.display) && /space-(between|around|evenly)/.test(parentStyle.justifyContent)) mine.style.marginRight = 'auto';
      const run = async (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (mine.getAttribute('data-busy')) return;
        mine.setAttribute('data-busy', '1');
        const ok = await copyItinerary('i', () => basisItinerary(vi), mine);
        mine.textContent = ok ? 'Copied ✓' : 'Get *I';
        setTimeout(() => {
          mine.textContent = 'Get *I';
          mine.removeAttribute('data-busy');
        }, ok ? 1400 : 0);
      };
      mine.addEventListener('click', run, true);
      mine.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') run(event);
      });
      vi.after(mine);
    }
    for (const mine of document.querySelectorAll('[data-flx-basis-i]')) {
      const vi = mine.previousElementSibling;
      if (vi) syncBasisWays(vi, mine);
    }
  }

  // OB / IB after Get *I. Before the quote's flights are readable, the labels follow the search
  // (one-way: OB; round trip: OB, IB); once readable, the real directions (with their checks).
  function basisSearchWays() {
    try {
      const raw = new URL(location.href).searchParams.get('s');
      const search = raw ? JSON.parse(decodeURIComponent(escape(atob(raw)))) : null;
      const type = search && search.tripType;
      return type === 'oneway' ? ['OB'] : type === 'roundtrip' ? ['OB', 'IB'] : null;
    } catch (_error) {
      return null;
    }
  }

  function basisCardWays(vi) {
    const card = basisQuoteCard(vi);
    const text = card ? basisCardDetails(card) : basisPanelText(vi);
    if (!text) return null;
    try {
      return directionsOf(G.fromBasis(text, { seats: 1 }));
    } catch (_error) {
      return null;
    }
  }

  function syncBasisWays(vi, mine) {
    let ways = basisCardWays(vi);
    if (!ways) {
      const labels = basisSearchWays();
      if (!labels) return;
      ways = { labels, titles: labels.map((label) => `${label}: copy Sabre availability`), flagged: false, problem: null };
    }
    let box = mine.nextElementSibling;
    if (!box || !box.hasAttribute('data-flx-basis-ways')) {
      box = document.createElement('span');
      box.setAttribute('data-flx-basis-ways', '');
      box.setAttribute('data-flx-gds-row', 'basis');
      mine.after(box);
    }
    // In a row that spreads its items apart, keep OB / IB next to Get *I (the gap goes after them).
    if (mine.style.marginRight === 'auto') {
      mine.style.marginRight = '';
      box.style.setProperty('margin-right', 'auto', 'important');
    }
    setDirectionButtons(box, ways, () => basisItinerary(vi));
  }

  // ---------- start ----------

  let scheduled = false;
  function refresh() {
    scheduled = false;
    if (!document.body) return;
    if (IS_MATRIX) syncMatrix();
    if (IS_KAYAK) decorateKayak();
    if (IS_GOOGLE) syncGoogle();
    if (IS_BASIS) decorateBasis();
  }
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(refresh, 250);
  }

  refresh();
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(refresh, 1000);
  window.addEventListener('flx-features', refresh); // switched on/off in the menu
})();
