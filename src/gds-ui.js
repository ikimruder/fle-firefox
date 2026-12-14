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
    if (!box) {
      box = document.createElement('div');
      box.id = 'flx-gds-toast';
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.className = isError ? 'flx-gds-error' : '';
    box.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.style.display = 'none'), isError ? 4500 : 2200);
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
      toast(`Copied ${kind === 'vi' ? 'VI*' : '*I'} (${n} flight${n === 1 ? '' : 's'})`);
      return true;
    } catch (error) {
      toast(error && error.userMessage ? error.userMessage : 'Couldn’t copy this itinerary. Refresh the page and try again.', true);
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

  // ---------- availability buttons: one per direction (PHX-EDI, EDI-PHX…) ----------
  // Each copies a Sabre availability entry for that direction's flights, e.g.
  // 124DECPHXEDI943APHL-278¥AA¥AA, so you can search them with live availability.

  async function copyAvailability(index, getItinerary, button) {
    if (button) button.disabled = true;
    try {
      const ways = G.journeys(await getItinerary());
      const flights = ways[index];
      if (!flights) throw userError('This itinerary changed. Try again.');
      await writeClipboard(G.formatAvailability(flights));
      toast(`Copied availability ${G.journeyLabel(flights)}`);
      return true;
    } catch (error) {
      toast(error && error.userMessage ? error.userMessage : 'Couldn’t copy this itinerary. Refresh the page and try again.', true);
      return false;
    } finally {
      if (button) button.disabled = false;
    }
  }

  // One button per direction at the end of `box`, replacing the old ones when the directions change.
  function setDirectionButtons(box, labels, getItinerary) {
    const key = labels.join(',');
    if (box.getAttribute('data-flx-gds-ways') === key) return;
    box.setAttribute('data-flx-gds-ways', key);
    for (const old of box.querySelectorAll('[data-flx-gds-kind="avail"]')) old.remove();
    labels.forEach((label, index) => {
      const button = makeButton(label, 'avail', (_kind, clicked) => copyAvailability(index, getItinerary, clicked));
      button.setAttribute('aria-label', `Copy Sabre availability for ${label}`);
      box.append(button);
    });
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

  // "Phoenix (PHX) → Edinburgh (EDI) on Thu, Dec 24": one heading per direction.
  const MATRIX_WAY = /\(([A-Z]{3})\)\s*(?:→|->|to)\s*[^()\n]{0,60}?\(([A-Z]{3})\)\s+on\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/g;
  let matrixLearned = { path: null, labels: [] }; // directions read from the itinerary data itself
  function matrixWayLabels() {
    if (matrixLearned.path === location.pathname + location.search && matrixLearned.labels.length) return matrixLearned.labels;
    const labels = [];
    for (const m of String(document.body.innerText || '').matchAll(MATRIX_WAY)) {
      const label = `${m[1]}-${m[2]}`;
      if (!labels.includes(label)) labels.push(label);
    }
    return labels;
  }
  async function matrixItineraryLearning() {
    const itinerary = await matrixItinerary();
    matrixLearned = { path: location.pathname + location.search, labels: G.journeys(itinerary).map(G.journeyLabel) };
    return itinerary;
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

  function syncPanel(show, getItinerary, wayLabels) {
    const panel = document.getElementById('flx-gds-panel');
    if (show && document.body) {
      const box = floatingPanel(getItinerary);
      box.style.display = '';
      const labels = wayLabels ? wayLabels() : [];
      if (labels.length) setDirectionButtons(box, labels, getItinerary);
    } else if (panel) panel.style.display = 'none';
  }

  function syncMatrix() {
    syncPanel(/^\/itinerary/.test(location.pathname), matrixItineraryLearning, matrixWayLabels);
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
          setDirectionButtons(row, G.journeys(itinerary).map(G.journeyLabel), () => kayakItinerary(row.getAttribute('data-flx-gds-row')));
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

  let googleWays = { href: null, labels: [], retryAt: 0 };
  function googleWayLabels() {
    if (googleWays.href !== location.href) googleWays = { href: location.href, labels: [], retryAt: 0 };
    if (!googleWays.labels.length && Date.now() >= googleWays.retryAt) {
      const href = location.href;
      googleWays.retryAt = Date.now() + 5000;
      googleItinerary()
        .then((itinerary) => {
          if (googleWays.href === href) googleWays.labels = G.journeys(itinerary).map(G.journeyLabel);
        })
        .catch(() => null);
    }
    return googleWays.labels;
  }

  function syncGoogle() {
    syncPanel(/^\/travel\/flights\/booking/.test(location.pathname), googleItinerary, googleWayLabels);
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
        if (mineAlready) next.remove();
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
