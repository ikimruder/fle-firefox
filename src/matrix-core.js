(function attachMatrixLeadCore(globalScope, factory) {
  'use strict';

  const api = factory();

  if (typeof module === 'object' && module !== null && module.exports) {
    module.exports = api;
  }

  if (globalScope) {
    globalScope.MatrixLeadCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCore() {
  'use strict';

  const MONTHS = Object.freeze({
    jan: 0,
    january: 0,
    feb: 1,
    february: 1,
    mar: 2,
    march: 2,
    apr: 3,
    april: 3,
    may: 4,
    jun: 5,
    june: 5,
    jul: 6,
    july: 6,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    dec: 11,
    december: 11,
  });

  const CABINS = Object.freeze({
    economy: 'COACH',
    coach: 'COACH',
    'premium economy': 'PREMIUM-COACH',
    business: 'BUSINESS',
    first: 'FIRST',
  });

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_TRIP_SPAN_DAYS = 370;
  // Matrix takes 9 passengers at most; a bigger group is searched as 9, adults first.
  const MAX_PASSENGERS = 9;
  const MAX_GROUP = 200;
  // Airports whose code changed: the old code can still be on a lead. Same list in lead-core.js.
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
        segments: [{ origin: groups[0][0], dest: groups[0][1] }],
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

    return success({ type: 'multi-city', segments });
  }

  function splitDateLine(dateLine) {
    return dateLine
      .split(/\s+(?:-|\u2013|\u2014)\s+/)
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
    // Eight years always span at least two leap years. This bounded search
    // resolves Feb 29 to the nearest valid non-past calendar date without
    // turning malformed month/day values into an unbounded loop.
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
      const year =
        index === 0 ? today.year : resolved[index - 1].year;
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

  function parsePassengers(paxLine) {
    const counts = { adults: 0, children: 0 };
    const tokenPattern = /\(\s*([A-Za-z])\s*x\s*(\d+)\s*\)/g;
    let matched = false;
    let remainder = paxLine;
    let match;

    while ((match = tokenPattern.exec(paxLine)) !== null) {
      matched = true;
      const code = match[1].toUpperCase();
      const count = Number(match[2]);
      if (!Number.isInteger(count) || count < 1 || count > MAX_GROUP) {
        return fail('INVALID_PAX_COUNT');
      }
      if (code === 'A') {
        counts.adults += count;
      } else if (code === 'C') {
        counts.children += count;
      } else {
        return fail('UNKNOWN_PAX_TYPE');
      }
      remainder = remainder.replace(match[0], ' ');
    }

    if (!matched || remainder.trim()) {
      return fail('INVALID_PAX_FORMAT');
    }
    if (counts.adults < 1) {
      return fail('ADULT_REQUIRED');
    }
    if (counts.adults + counts.children > MAX_GROUP) {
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
    const cabin = CABINS[normalized];
    return cabin ? success(cabin) : fail('UNKNOWN_CABIN');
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
    const slices = route.segments.map((segment, index) => ({
      origin: segment.origin,
      dest: segment.dest,
      departureDate: dates[index],
    }));

    if (route.type === 'round-trip') {
      slices[0].returnDate = dates[1];
    }

    return success({
      type: route.type,
      slices,
      passengers: passengersResult.value,
      cabin: cabinResult.value,
    });
  }

  function buildDates(slice, includeReturnControls) {
    const dates = {
      searchDateType: 'specific',
      departureDate: slice.departureDate,
      departureDateType: 'depart',
      // Matrix Launcher changes this native control through the Matrix UI
      // before submitting. That UI event is required for Matrix to create a
      // fresh round-trip session reliably.
      departureDateModifier: '0',
      departureDatePreferredTimes: [],
    };

    if (slice.returnDate) {
      dates.returnDate = slice.returnDate;
    }
    if (includeReturnControls) {
      dates.returnDateType = 'depart';
      dates.returnDateModifier = '0';
      dates.returnDatePreferredTimes = [];
    }

    return dates;
  }

  function unwrapParsed(input) {
    if (input && input.ok === true && input.value) {
      return input.value;
    }
    return input;
  }

  function buildMatrixPayload(input) {
    const parsed = unwrapParsed(input);
    if (
      !parsed ||
      !['one-way', 'round-trip', 'multi-city'].includes(parsed.type) ||
      !Array.isArray(parsed.slices) ||
      !parsed.slices.length ||
      !parsed.passengers ||
      typeof parsed.cabin !== 'string'
    ) {
      throw Object.assign(new Error('Invalid parsed request'), { code: 'INVALID_PARSED_REQUEST' });
    }

    const adults = Math.min(parsed.passengers.adults, MAX_PASSENGERS);
    const children = Math.min(parsed.passengers.children || 0, MAX_PASSENGERS - adults);
    const pax = { adults: String(adults) };
    if (children > 0) {
      pax.children = String(children);
    }
    const code = (value) => NEW_CODES[value] || value;

    return {
      type: parsed.type,
      slices: parsed.slices.map((slice, index) => ({
        origin: [code(slice.origin)],
        dest: [code(slice.dest)],
        dates: buildDates(slice, index === 0),
      })),
      options: {
        cabin: parsed.cabin,
        stops: '-1',
        extraStops: '-1',
        allowAirportChanges: 'true',
        showOnlyAvailable: 'true',
        currency: {
          displayName: 'United States Dollar (USD)',
          code: 'USD',
        },
      },
      pax,
    };
  }

  function encodeBase64(value) {
    if (typeof btoa === 'function') {
      return btoa(value);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(value, 'utf8').toString('base64');
    }
    throw Object.assign(new Error('Base64 encoder unavailable'), { code: 'BASE64_UNAVAILABLE' });
  }

  function buildMatrixUrl(input) {
    const unwrapped = unwrapParsed(input);
    const payload =
      unwrapped && unwrapped.options && unwrapped.pax
        ? unwrapped
        : buildMatrixPayload(unwrapped);
    // Matrix requires its own Search button to create a fresh server-side
    // session.  Opening /flights directly can leave the UI on an endless
    // loader when there is no reusable Matrix solution in the browser.
    const url = new URL('https://matrix.itasoftware.com/search');
    url.searchParams.set('search', encodeBase64(JSON.stringify(payload)));
    url.searchParams.set('mlbAuto', '1');
    url.searchParams.set('mlbVersion', '1.0.6');
    return url.toString();
  }

  function parseAndBuild(text, nowInput) {
    const parsed = parseRequestDetails(text, nowInput);
    if (!parsed.ok) {
      return parsed;
    }

    try {
      return success(buildMatrixUrl(parsed.value));
    } catch (error) {
      return fail(error && error.code ? error.code : 'MATRIX_URL_BUILD_FAILED');
    }
  }

  return Object.freeze({
    MAX_TRIP_SPAN_DAYS,
    NEW_CODES,
    normalizeLines,
    parseRequestDetails,
    buildMatrixPayload,
    buildMatrixUrl,
    parseAndBuild,
  });
});
