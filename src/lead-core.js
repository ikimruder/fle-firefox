(function attachFlyLeadCore(globalScope, factory) {
  'use strict';

  const api = factory();

  if (typeof module === 'object' && module !== null && module.exports) {
    module.exports = api;
  }

  if (globalScope) {
    globalScope.FlyLeadCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCore() {
  'use strict';

  const MONTHS = Object.freeze({
    jan: 0, january: 0,
    feb: 1, february: 1,
    mar: 2, march: 2,
    apr: 3, april: 3,
    may: 4,
    jun: 5, june: 5,
    jul: 6, july: 6,
    aug: 7, august: 7,
    sep: 8, sept: 8, september: 8,
    oct: 9, october: 9,
    nov: 10, november: 10,
    dec: 11, december: 11,
  });

  // Enum values used by Google Flights' own `tfs` search parameter.
  const SEATS = Object.freeze({
    economy: 1,
    coach: 1,
    'premium economy': 2,
    business: 3,
    first: 4,
  });
  const TRIP_TYPES = Object.freeze({
    'round-trip': 1,
    'one-way': 2,
    'multi-city': 3,
  });
  // Verified on google.com/travel/flights: 3 = infant on lap, 4 = infant in seat.
  const PAX_TYPES = Object.freeze({
    adult: 1,
    child: 2,
    infantOnLap: 3,
    infantInSeat: 4,
  });

  // Display settings for the opened Google Flights page. Change here if needed.
  const GOOGLE_FLIGHTS_URL = 'https://www.google.com/travel/flights/search';
  const DISPLAY_PARAMS = Object.freeze({ hl: 'en', gl: 'US', curr: 'USD' });

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_TRIP_SPAN_DAYS = 370;
  const MAX_LEGS = 8;
  // The search sites take 9 passengers at most, but a lead can be a bigger group (12 adults and
  // 5 children): the lead is read as it is, and only the search itself is cut to 9 (forSearch).
  const MAX_PASSENGERS = 9;
  const MAX_GROUP = 200;

  // Airports whose code changed (or city codes the sites don't know): the old code can still be on a
  // lead, but the sites find no flights for it. Same list in matrix-core.js.
  const NEW_CODES = Object.freeze({
    PBI: 'DJT', KIV: 'RMO', FRU: 'BSZ', TSE: 'NQZ', SXF: 'BER', TXL: 'BER', REP: 'SAI',
    ALY: 'HBE', KVD: 'GNJ', SRI: 'AAP', BAK: 'GYD', MMA: 'MMX',
  });

  function fail(code) {
    return Object.freeze({ ok: false, code });
  }

  function success(value) {
    return { ok: true, value };
  }

  // ---------------------------------------------------------------------------
  // Request parsing (same 4-line format and rules as the Matrix button).
  // ---------------------------------------------------------------------------

  function normalizeLines(text) {
    if (typeof text !== 'string') {
      return [];
    }

    const lines = text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length && /^\*{0,2}request details\*{0,2}:?$/i.test(lines[0])) {
      lines.shift();
    }

    return lines;
  }

  function parseRoute(routeLine, dateCount) {
    const groupTexts = routeLine.split('/').map((part) => part.trim());
    if (!groupTexts.length || groupTexts.some((part) => !part)) {
      return fail('INVALID_ROUTE');
    }

    const groups = [];
    for (const groupText of groupTexts) {
      const airports = groupText.split(/\s*-\s*/).map((part) => part.trim());
      if (
        airports.length < 2 ||
        airports.some((airport) => !/^[A-Z]{3}$/.test(airport))
      ) {
        return fail('INVALID_IATA_ROUTE');
      }
      if (airports.some((airport, index) => index > 0 && airport === airports[index - 1])) {
        return fail('INVALID_ROUTE_ADJACENCY');
      }
      groups.push(airports);
    }

    // A - B - A with two dates is a round trip.
    if (
      groups.length === 1 &&
      groups[0].length === 3 &&
      groups[0][0] === groups[0][2]
    ) {
      if (dateCount !== 2) {
        return fail('DATE_ROUTE_CARDINALITY');
      }
      return success({
        type: 'round-trip',
        segments: [
          { origin: groups[0][0], dest: groups[0][1] },
          { origin: groups[0][1], dest: groups[0][0] },
        ],
      });
    }

    const segments = [];
    for (const airports of groups) {
      for (let index = 0; index < airports.length - 1; index += 1) {
        segments.push({ origin: airports[index], dest: airports[index + 1] });
      }
    }

    if (groups.length === 1 && groups[0].length === 2 && dateCount === 1) {
      return success({ type: 'one-way', segments });
    }

    if (dateCount !== segments.length) {
      return fail('DATE_ROUTE_CARDINALITY');
    }
    if (segments.length > MAX_LEGS) {
      return fail('TOO_MANY_SLICES');
    }

    return success({ type: 'multi-city', segments });
  }

  function splitDateLine(dateLine) {
    return dateLine
      .split(/\s+(?:-|–|—)\s+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function parseDateToken(token) {
    const match = token.match(/^([A-Za-z]+)\s+([0-3]?\d)(?:,?\s+(\d{4}))?$/);
    if (!match) {
      return null;
    }

    const month = MONTHS[match[1].toLowerCase()];
    if (!Number.isInteger(month)) {
      return null;
    }

    const day = Number(match[2]);
    const year = match[3] ? Number(match[3]) : null;
    if (!Number.isInteger(day) || day < 1 || day > 31) {
      return null;
    }

    return { month, day, year };
  }

  function calendarDay(year, month, day) {
    const ordinal = Date.UTC(year, month, day);
    const date = new Date(ordinal);
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month ||
      date.getUTCDate() !== day
    ) {
      return null;
    }

    return {
      year,
      month,
      day,
      ordinal,
      iso: `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }

  function localToday(nowInput) {
    const candidate = nowInput instanceof Date ? nowInput : new Date(nowInput || Date.now());
    const now = Number.isNaN(candidate.getTime()) ? new Date() : candidate;
    return calendarDay(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function nextValidImplicitDate(token, startYear, floorOrdinal) {
    // Dates without a year resolve to the nearest non-past date (Feb 29 safe).
    for (let year = startYear; year <= startYear + 8; year += 1) {
      const value = calendarDay(year, token.month, token.day);
      if (value && value.ordinal >= floorOrdinal) {
        return value;
      }
    }
    return null;
  }

  function resolveDates(dateTokens, nowInput) {
    const parsedTokens = dateTokens.map(parseDateToken);
    if (!parsedTokens.length || parsedTokens.some((token) => token === null)) {
      return fail('INVALID_DATE_FORMAT');
    }

    const explicitCount = parsedTokens.filter((token) => token.year !== null).length;
    if (explicitCount !== 0 && explicitCount !== parsedTokens.length) {
      return fail('MIXED_DATE_YEARS');
    }

    const today = localToday(nowInput);
    const resolved = [];

    for (let index = 0; index < parsedTokens.length; index += 1) {
      const token = parsedTokens[index];
      const year = index === 0 ? today.year : resolved[index - 1].year;
      const floor = index === 0 ? today.ordinal : resolved[index - 1].ordinal;
      const value =
        explicitCount === parsedTokens.length
          ? calendarDay(token.year, token.month, token.day)
          : nextValidImplicitDate(token, year, floor);

      if (!value) {
        return fail('INVALID_CALENDAR_DATE');
      }
      if (index === 0 && value.ordinal < today.ordinal) {
        return fail('DATE_IN_PAST');
      }
      if (index > 0 && value.ordinal < resolved[index - 1].ordinal) {
        return fail('INVALID_DATE_ORDER');
      }

      resolved.push(value);
    }

    if (
      resolved.length > 1 &&
      (resolved.at(-1).ordinal - resolved[0].ordinal) / DAY_MS > MAX_TRIP_SPAN_DAYS
    ) {
      return fail('TRIP_DATE_SPAN_TOO_LONG');
    }

    return success(resolved.map((value) => value.iso));
  }

  // (Ax2) (Cx1) (Ix1) (Sx1): A adult, C child, I lap infant, S infant in seat.
  function parsePassengers(paxLine) {
    const counts = { adults: 0, children: 0, infantsOnLap: 0, infantsInSeat: 0 };
    const keys = { A: 'adults', C: 'children', I: 'infantsOnLap', S: 'infantsInSeat' };
    const tokenPattern = /\(\s*([A-Za-z])\s*x\s*(\d+)\s*\)/g;
    let matched = false;
    let remainder = paxLine;
    let match;

    while ((match = tokenPattern.exec(paxLine)) !== null) {
      matched = true;
      const key = keys[match[1].toUpperCase()];
      const count = Number(match[2]);
      if (!key) {
        return fail('UNKNOWN_PAX_TYPE');
      }
      if (!Number.isInteger(count) || count < 1 || count > MAX_GROUP) {
        return fail('INVALID_PAX_COUNT');
      }
      counts[key] += count;
      remainder = remainder.replace(match[0], ' ');
    }

    if (!matched || remainder.trim()) {
      return fail('INVALID_PAX_FORMAT');
    }
    if (counts.adults < 1) {
      return fail('ADULT_REQUIRED');
    }
    if (counts.infantsOnLap > counts.adults) {
      return fail('LAP_INFANTS_EXCEED_ADULTS');
    }
    const total =
      counts.adults + counts.children + counts.infantsOnLap + counts.infantsInSeat;
    if (total > MAX_GROUP) {
      return fail('PAX_LIMIT_EXCEEDED');
    }

    return success(counts);
  }

  function parseCabin(cabinLine) {
    const normalized = cabinLine
      .trim()
      .toLowerCase()
      .replace(/\s+class$/, '')
      .replace(/\s+/g, ' ');
    const seat = SEATS[normalized];
    return seat ? success(seat) : fail('UNKNOWN_CABIN');
  }

  function parseRequestDetails(text, nowInput) {
    const lines = normalizeLines(text);
    if (lines.length !== 4) {
      return fail('INVALID_REQUEST_LINES');
    }

    const dateParts = splitDateLine(lines[1]);
    const routeResult = parseRoute(lines[0], dateParts.length);
    if (!routeResult.ok) {
      return routeResult;
    }

    const datesResult = resolveDates(dateParts, nowInput);
    if (!datesResult.ok) {
      return datesResult;
    }

    const passengersResult = parsePassengers(lines[2]);
    if (!passengersResult.ok) {
      return passengersResult;
    }

    const cabinResult = parseCabin(lines[3]);
    if (!cabinResult.ok) {
      return cabinResult;
    }

    const route = routeResult.value;
    const dates = datesResult.value;

    return success({
      type: route.type,
      legs: route.segments.map((segment, index) => ({
        origin: segment.origin,
        dest: segment.dest,
        date: dates[index],
      })),
      passengers: passengersResult.value,
      seat: cabinResult.value,
    });
  }

  // ---------------------------------------------------------------------------
  // Google Flights `tfs` encoding (protobuf, URL-safe base64), the same format
  // Google uses in its own shared search links.
  //   Search: 3 = legs, 8 = passengers (one entry each), 9 = cabin, 19 = trip
  //   Leg:    2 = date (YYYY-MM-DD), 13 = origin, 14 = destination
  //   Place:  1 = 1 (airport), 2 = IATA code
  // ---------------------------------------------------------------------------

  function pushVarint(out, value) {
    let remaining = value >>> 0;
    while (remaining > 0x7f) {
      out.push((remaining & 0x7f) | 0x80);
      remaining >>>= 7;
    }
    out.push(remaining);
  }

  function pushVarintField(out, field, value) {
    pushVarint(out, (field << 3) | 0);
    pushVarint(out, value);
  }

  function pushBytesField(out, field, bytes) {
    pushVarint(out, (field << 3) | 2);
    pushVarint(out, bytes.length);
    for (const byte of bytes) {
      out.push(byte);
    }
  }

  function asciiBytes(value) {
    if (!/^[\x20-\x7e]*$/.test(value)) {
      throw Object.assign(new Error('Non-ASCII value'), { code: 'INVALID_SEARCH_VALUE' });
    }
    return Array.from(value, (character) => character.charCodeAt(0));
  }

  function encodeAirport(code) {
    const out = [];
    pushVarintField(out, 1, 1);
    pushBytesField(out, 2, asciiBytes(code));
    return out;
  }

  function encodeLeg(leg) {
    const out = [];
    pushBytesField(out, 2, asciiBytes(leg.date));
    pushBytesField(out, 13, encodeAirport(leg.origin));
    pushBytesField(out, 14, encodeAirport(leg.dest));
    return out;
  }

  function unwrapParsed(input) {
    if (input && input.ok === true && input.value) {
      return input.value;
    }
    return input;
  }

  function validateParsed(parsed) {
    const valid =
      parsed &&
      Object.hasOwn(TRIP_TYPES, parsed.type) &&
      Array.isArray(parsed.legs) &&
      parsed.legs.length >= 1 &&
      parsed.legs.length <= MAX_LEGS &&
      parsed.legs.every(
        (leg) =>
          leg &&
          /^[A-Z]{3}$/.test(leg.origin) &&
          /^[A-Z]{3}$/.test(leg.dest) &&
          /^\d{4}-\d{2}-\d{2}$/.test(leg.date),
      ) &&
      parsed.passengers &&
      parsed.passengers.adults >= 1 &&
      Number.isInteger(parsed.seat) &&
      parsed.seat >= 1 &&
      parsed.seat <= 4;

    if (!valid) {
      throw Object.assign(new Error('Invalid parsed request'), { code: 'INVALID_PARSED_REQUEST' });
    }
  }

  // 12 adults + 5 children -> 9 adults; 7 adults + 4 children -> 7 adults + 2 children.
  function searchPassengers(passengers) {
    let left = MAX_PASSENGERS;
    const take = (count) => {
      const taken = Math.min(count || 0, left);
      left -= taken;
      return taken;
    };
    return {
      adults: take(passengers.adults),
      children: take(passengers.children),
      infantsInSeat: take(passengers.infantsInSeat),
      infantsOnLap: take(passengers.infantsOnLap),
    };
  }

  // The request as the search sites can take it: today's airport codes, 9 passengers at most.
  function forSearch(parsed) {
    const code = (value) => NEW_CODES[value] || value;
    return {
      ...parsed,
      legs: parsed.legs.map((leg) => ({ ...leg, origin: code(leg.origin), dest: code(leg.dest) })),
      passengers: searchPassengers(parsed.passengers),
    };
  }

  function encodeSearch(input) {
    const request = unwrapParsed(input);
    validateParsed(request);
    const parsed = forSearch(request);

    const out = [];
    for (const leg of parsed.legs) {
      pushBytesField(out, 3, encodeLeg(leg));
    }

    const pax = parsed.passengers;
    const paxEntries = [
      [pax.adults, PAX_TYPES.adult],
      [pax.children || 0, PAX_TYPES.child],
      [pax.infantsOnLap || 0, PAX_TYPES.infantOnLap],
      [pax.infantsInSeat || 0, PAX_TYPES.infantInSeat],
    ];
    for (const [count, type] of paxEntries) {
      for (let index = 0; index < count; index += 1) {
        pushVarintField(out, 8, type);
      }
    }

    pushVarintField(out, 9, parsed.seat);
    pushVarintField(out, 19, TRIP_TYPES[parsed.type]);
    return out;
  }

  function toBase64Url(bytes) {
    let binary = '';
    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }
    let base64;
    if (typeof btoa === 'function') {
      base64 = btoa(binary);
    } else if (typeof Buffer !== 'undefined') {
      base64 = Buffer.from(binary, 'binary').toString('base64');
    } else {
      throw Object.assign(new Error('Base64 encoder unavailable'), { code: 'BASE64_UNAVAILABLE' });
    }
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function buildGoogleFlightsUrl(input) {
    const url = new URL(GOOGLE_FLIGHTS_URL);
    url.searchParams.set('tfs', toBase64Url(encodeSearch(input)));
    for (const [key, value] of Object.entries(DISPLAY_PARAMS)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  }

  // ---------------------------------------------------------------------------
  // Basis (agentsearch.vercel.app). Its search page takes the search as
  // base64 JSON in `s` and fills the form with it, keeping the agent's own
  // saved program selection. basis-launcher.js then presses Search once.
  // Basis supports one-way and round trip (two-city leads are sent as a round
  // trip with both cities on one side), and a single passenger count.
  // ---------------------------------------------------------------------------

  const BASIS_SEARCH_URL = 'https://agentsearch.vercel.app/search';
  const BASIS_CABINS = Object.freeze({ 1: 'Economy', 2: 'Premium Economy', 3: 'Business', 4: 'First' });
  // Search defaults for the Basis button. Change here if needed.
  const BASIS_OPTIONS = Object.freeze({
    dateRangeDays: 1, // +/- days on each date (Basis allows 0-2)
    hiddenCityAndUpgrades: true, // "Check hidden city and upgrade fares"
    ticketViaBasis: true, // "Ticket via FlyBasis.com" in Modify programs
  });

  function basisDateRange(legs) {
    const range = BASIS_OPTIONS.dateRangeDays;
    if (legs.length === 2 && range > 0) {
      // Basis rejects a round trip whose +/- windows overlap or touch
      // (depart + range must be before return - range); use exact dates then.
      const gapDays = (Date.parse(legs[1].date) - Date.parse(legs[0].date)) / DAY_MS;
      if (gapDays <= 2 * range) return 0;
    }
    return range;
  }

  function basisPlaces(codes) {
    return codes.map((code) => ({ code, city: code }));
  }

  function unique(codes) {
    return codes.filter((code, index) => codes.indexOf(code) === index);
  }

  function toBase64(text) {
    if (typeof btoa === 'function') return btoa(text);
    if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
    throw Object.assign(new Error('Base64 encoder unavailable'), { code: 'BASE64_UNAVAILABLE' });
  }

  // Basis has one-way and round trip only. A two-city lead (open jaw, e.g.
  // DFW-VCE / FCO-DFW) becomes a round trip with both cities on the same side
  // (DFW to VCE + FCO). basis-launcher.js then sets the Airports filter so the
  // outbound only arrives at VCE and the return only leaves from FCO.
  function basisTrip(parsed) {
    if (parsed.type === 'one-way') {
      return { tripType: 'oneway', origins: [parsed.legs[0].origin], dests: [parsed.legs[0].dest], openJaw: null };
    }
    if (parsed.type === 'round-trip') {
      return { tripType: 'roundtrip', origins: [parsed.legs[0].origin], dests: [parsed.legs[0].dest], openJaw: null };
    }
    if (parsed.type === 'multi-city' && parsed.legs.length === 2) {
      const [out, back] = parsed.legs;
      const origins = unique([out.origin, back.dest]);
      const dests = unique([out.dest, back.origin]);
      if (!origins.some((code) => dests.includes(code))) {
        return { tripType: 'roundtrip', origins, dests, openJaw: [out, back] };
      }
    }
    throw Object.assign(new Error('Basis supports one-way, round trip and two-city trips only'), {
      code: 'BASIS_TRIP_TYPE_UNSUPPORTED',
    });
  }

  function buildBasisUrl(input) {
    const request = unwrapParsed(input);
    validateParsed(request);
    const parsed = forSearch(request);
    const trip = basisTrip(parsed);

    const pax = parsed.passengers;
    const seats = pax.adults + (pax.children || 0) + (pax.infantsInSeat || 0);
    const range = basisDateRange(parsed.legs);
    const outbound = {
      origin: basisPlaces(trip.origins),
      destination: basisPlaces(trip.dests),
      date: { value: parsed.legs[0].date, range },
    };
    const stops = [outbound];
    if (trip.tripType === 'roundtrip') {
      stops.push({
        origin: basisPlaces(trip.dests),
        destination: basisPlaces(trip.origins),
        date: { value: parsed.legs[1].date, range },
      });
    }

    const payload = {
      tripType: trip.tripType,
      stops,
      pax: String(seats),
      cabin: BASIS_CABINS[parsed.seat],
      enableHC: BASIS_OPTIONS.hiddenCityAndUpgrades,
      enableFlybasisCPMs: BASIS_OPTIONS.ticketViaBasis,
      isMax: false,
    };

    const url = new URL(BASIS_SEARCH_URL);
    url.searchParams.set('s', toBase64(asciiString(JSON.stringify(payload))));
    url.searchParams.set('blb', '1');
    if (trip.openJaw) {
      // Airports to keep in the results filter: outbound O-D, return O-D.
      url.searchParams.set('blbaf', trip.openJaw.map((leg) => `${leg.origin}-${leg.dest}`).join(','));
    }
    return url.toString();
  }

  function asciiString(value) {
    asciiBytes(value);
    return value;
  }

  function parseAndBuild(text, nowInput) {
    const parsed = parseRequestDetails(text, nowInput);
    if (!parsed.ok) {
      return parsed;
    }

    try {
      return success(buildGoogleFlightsUrl(parsed.value));
    } catch (error) {
      return fail(error && error.code ? error.code : 'GOOGLE_URL_BUILD_FAILED');
    }
  }

  return Object.freeze({
    MAX_TRIP_SPAN_DAYS,
    NEW_CODES,
    forSearch,
    GOOGLE_FLIGHTS_URL,
    normalizeLines,
    parseRequestDetails,
    encodeSearch,
    buildGoogleFlightsUrl,
    buildBasisUrl,
    BASIS_SEARCH_URL,
    parseAndBuild,
  });
});
