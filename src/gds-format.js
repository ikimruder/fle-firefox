// Sabre *I and VI* text from an itinerary read off ITA Matrix or Kayak.
// Pure functions (no DOM), shared by the content script and the tests.
(function attachGds(root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.FlyGds = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createGds(root) {
  'use strict';

  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  // Sabre day codes: Thursday is Q, Saturday is J.
  const DAYS = ['S', 'M', 'T', 'W', 'Q', 'F', 'J']; // Sunday first, like getUTCDay()

  const DEFAULT_SETTINGS = {
    classFirst: 'F',
    classBusiness: 'I',
    classPremium: 'W',
    classEconomy: 'Y',
    status: 'SS',
  };

  const CABIN_NAMES = {
    FIRST: 'FIRST',
    BUSINESS: 'BUSINESS',
    PREMIUM: 'PREMIUM ECONOMY',
    ECONOMY: 'ECONOMY',
  };

  // ---------- small helpers ----------

  function cabinKey(value) {
    const text = String(value || '').toLowerCase();
    if (!text) return null;
    if (/first/.test(text)) return 'FIRST';
    if (/business|^b$/.test(text)) return 'BUSINESS';
    if (/premium/.test(text) || text === 'p') return 'PREMIUM';
    if (/coach|economy|^e$/.test(text)) return 'ECONOMY';
    return null;
  }

  function parseDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }

  function parseTime(iso) {
    const m = /T(\d{2}):(\d{2})/.exec(String(iso || ''));
    return m ? { h: +m[1], min: +m[2] } : null;
  }

  function dayNumber(date) {
    return Math.round(Date.UTC(date.y, date.m - 1, date.d) / 86400000);
  }

  function sabreDate(date) {
    return String(date.d).padStart(2, '0') + MONTHS[date.m - 1];
  }

  function sabreDay(date) {
    return DAYS[new Date(Date.UTC(date.y, date.m - 1, date.d)).getUTCDay()];
  }

  function sabreTime(time) {
    const suffix = time.h < 12 ? 'A' : 'P';
    const hour = time.h % 12 === 0 ? 12 : time.h % 12;
    return `${hour}${String(time.min).padStart(2, '0')}${suffix}`;
  }

  function elapsed(minutes) {
    if (!Number.isFinite(minutes) || minutes <= 0) return '';
    return `${Math.floor(minutes / 60)}.${String(minutes % 60).padStart(2, '0')}`;
  }

  function miles(from, to, coords) {
    const table = coords || root.FlyAirportCoords || {};
    const a = table[from];
    const b = table[to];
    if (!a || !b) return '';
    const rad = Math.PI / 180;
    const dLat = (b[0] - a[0]) * rad;
    const dLon = (b[1] - a[1]) * rad;
    const h =
      Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
    return String(Math.round(2 * 3958.7613 * Math.asin(Math.sqrt(h))));
  }

  // ---------- aircraft name -> IATA equipment code ----------

  const EQUIPMENT_RULES = [
    [/737\s*max\s*8|737-8\b|7m8/, '7M8'],
    [/737\s*max\s*9|737-9\b|7m9/, '7M9'],
    [/737\s*max/, '7M8'],
    [/737-?(?:600)\b/, '736'],
    [/737-?(?:700)\b/, '73G'],
    [/737-?(?:800)\b/, '738'],
    [/737-?(?:900)\s*er\b/, '73J'],
    [/737-?(?:900)\b/, '739'],
    [/737/, '737'],
    [/747-?8/, '74H'],
    [/747-?400/, '744'],
    [/747/, '747'],
    [/757-?300/, '753'],
    [/757-?200/, '752'],
    [/757/, '757'],
    [/767-?400/, '764'],
    [/767-?300/, '763'],
    [/767-?200/, '762'],
    [/767/, '767'],
    [/777-?300\s*er|777-?300er|77w/, '77W'],
    [/777-?300/, '773'],
    [/777-?200\s*lr|77l/, '77L'],
    [/777-?200/, '772'],
    [/777-?9|777x/, '779'],
    [/777/, '777'],
    [/787-?10/, '781'],
    [/787-?9/, '789'],
    [/787-?8/, '788'],
    [/787/, '787'],
    [/a?220-?100|cs100/, '221'],
    [/a?220-?300|cs300|a220/, '223'],
    [/a318/, '318'],
    [/a319\s*neo|a319n/, '31N'],
    [/a319/, '319'],
    [/a320\s*neo|a320n/, '32N'],
    [/a320/, '320'],
    [/a321\s*neo|a321n|a321\s*xlr|a321lr/, '32Q'],
    [/a321/, '321'],
    [/a330-?900|a330\s*neo/, '339'],
    [/a330-?800/, '338'],
    [/a330-?300/, '333'],
    [/a330-?200/, '332'],
    [/a330/, '330'],
    [/a340-?600/, '346'],
    [/a340-?300/, '343'],
    [/a340/, '340'],
    [/a350-?1000/, '351'],
    [/a350-?900|a350/, '359'],
    [/a380/, '388'],
    [/(?:e|erj|embraer\s*)\s*-?190-?e2|e290/, '290'],
    [/(?:e|erj|embraer\s*)\s*-?195-?e2|e295/, '295'],
    [/(?:e|erj|embraer\s*|emb\s*)-?\s*170\b/, 'E70'],
    [/(?:e|erj|embraer\s*|emb\s*)-?\s*175\b|rj175/, 'E75'],
    [/(?:e|erj|embraer\s*|emb\s*)-?\s*190\b/, 'E90'],
    [/(?:e|erj|embraer\s*|emb\s*)-?\s*195\b/, 'E95'],
    [/erj-?\s*145|embraer\s*145|e145/, 'ER4'],
    [/erj-?\s*140|e140/, 'ERD'],
    [/erj-?\s*135|e135/, 'ER3'],
    [/(?:regional jet|crj)\s*-?\s*1000/, 'CRK'],
    [/(?:regional jet|crj)\s*-?\s*900/, 'CR9'],
    [/(?:regional jet|crj)\s*-?\s*700/, 'CR7'],
    [/(?:regional jet|crj)\s*-?\s*550/, 'CR5'],
    [/(?:regional jet|crj)\s*-?\s*(?:200|100)/, 'CR2'],
    [/dash\s*8.*(?:400|q400)|dhc-?8-?400|q400/, 'DH4'],
    [/dash\s*8|dhc-?8/, 'DH8'],
    [/atr\s*-?\s*72/, 'AT7'],
    [/atr\s*-?\s*42/, 'AT4'],
    [/saab\s*340/, 'SF3'],
  ];

  function equipmentCode(name) {
    const text = String(name || '').toLowerCase().replace(/airbus\s*/, 'a').replace(/boeing\s*/, '');
    if (!text) return '';
    for (const [pattern, code] of EQUIPMENT_RULES) {
      if (pattern.test(text)) return code;
    }
    return '';
  }

  // ---------- meals -> Sabre meal codes ----------

  const MEAL_RULES = [
    [/no meal/, 'N'],
    [/continental breakfast/, 'K'],
    [/food and beverages? for purchase/, 'G'],
    [/refreshments? for purchase/, 'V'],
    [/alcoholic beverages? for purchase/, 'P'],
    [/(?:food|meals?|snacks?) for purchase|for purchase/, 'F'],
    [/complimentary alcoholic|alcoholic beverages/, 'C'],
    [/breakfast/, 'B'],
    [/lunch/, 'L'],
    [/dinner/, 'D'],
    [/hot meal/, 'H'],
    [/cold meal/, 'O'],
    [/snack|brunch/, 'S'],
    [/refreshment/, 'R'],
    [/meal/, 'M'],
  ];

  function mealCodes(list) {
    const codes = [];
    for (const item of list || []) {
      const text = String(item || '').toLowerCase();
      const rule = MEAL_RULES.find(([pattern]) => pattern.test(text));
      if (rule && !codes.includes(rule[1])) codes.push(rule[1]);
    }
    let out = codes.join('/');
    while (out.length > 5) out = out.slice(0, out.lastIndexOf('/'));
    return out;
  }

  function cleanOperator(text) {
    return String(text || '')
      .replace(/^\s*(?:operated by|plane and crew by)\s*/i, '')
      .replace(/\s+for\s+.+$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  // ---------- normalised itinerary ----------
  // { seats, segments: [{ carrier, flight, bookingClass, cabin, origin, dest,
  //   departure: 'YYYY-MM-DDTHH:MM', arrival, duration, aircraft, operator,
  //   codeshare, meals }] }

  function bookingClassFor(segment, settings) {
    if (segment.bookingClass) return segment.bookingClass;
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    const byCabin = {
      FIRST: s.classFirst,
      BUSINESS: s.classBusiness,
      PREMIUM: s.classPremium,
      ECONOMY: s.classEconomy,
    };
    return String(byCabin[segment.cabin] || s.classEconomy || 'Y').slice(0, 1).toUpperCase();
  }

  function formatStarI(itinerary, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    const status = `${String(s.status || 'SS').toUpperCase()}${itinerary.seats || 1}`;
    return itinerary.segments
      .map((seg, index) => {
        const date = parseDate(seg.departure);
        const number = String(seg.flight);
        const flight = number.length >= 4 ? number : ` ${number}`;
        return (
          `${String(index + 1).padStart(2)} ${seg.carrier}${flight}${bookingClassFor(seg, s)} ` +
          `${sabreDate(date)} ${sabreDay(date)} ${seg.origin}${seg.dest}*${status} ` +
          `${sabreTime(parseTime(seg.departure))} ${sabreTime(parseTime(seg.arrival))} /DC${seg.carrier} /E`
        );
      })
      .join('\n');
  }

  const VI_HEADER = '   FLIGHT  DATE  SEGMENT DPTR  ARVL    MLS  EQP  ELPD MILES SM';

  function dayChange(seg) {
    const diff = dayNumber(parseDate(seg.arrival)) - dayNumber(parseDate(seg.departure));
    if (diff > 0) return `¥${diff}`;
    if (diff < 0) return `-${-diff}`;
    return '  ';
  }

  function formatVI(itinerary, options) {
    const coords = options && options.coords;
    const lines = [VI_HEADER];
    itinerary.segments.forEach((seg, index) => {
      const date = parseDate(seg.departure);
      lines.push(
        `${String(index + 1).padStart(2)} ${seg.carrier}${seg.codeshare ? '*' : ' '}` +
          `${String(seg.flight).padStart(4)} ${sabreDate(date)} ${seg.origin} ${seg.dest} ` +
          `${sabreTime(parseTime(seg.departure)).padStart(5)} ` +
          `${sabreTime(parseTime(seg.arrival)).padStart(5)}${dayChange(seg)} ` +
          `${String(seg.mealCode || '').padEnd(5)}${(equipmentCode(seg.aircraft) || '').padEnd(3)} ` +
          `${elapsed(seg.duration).padStart(5)} ${miles(seg.origin, seg.dest, coords).padStart(5)}  N`,
      );
      if (seg.codeshare && seg.operator) {
        lines.push(`*${seg.origin}-${seg.dest} OPERATED BY /${seg.operator}`);
      }
      if (seg.cabin && CABIN_NAMES[seg.cabin]) lines.push(`CABIN-${CABIN_NAMES[seg.cabin]}`);
    });
    lines[lines.length - 1] += '.';
    return lines.join('\n');
  }

  // ---------- availability (Sabre "1" entry, one per direction) ----------
  // Like GDS FareSnap: 1 + date + from + to; with connections, the first departure time and each
  // connection with its layover in minutes; then ¥ + the marketing airline of every flight.
  //   PHX-PHL-EDI on 24 Dec, 9:43a, 4h38 in PHL, both AA  ->  124DECPHXEDI943APHL-278¥AA¥AA

  function clockMinutes(iso) {
    const date = parseDate(iso);
    const time = parseTime(iso);
    return date && time ? dayNumber(date) * 1440 + time.h * 60 + time.min : null;
  }

  // The time zone's offset from UTC (minutes) at a given moment — DST-aware, via the browser's own
  // zone data. Returns null when the zone is unknown.
  function zoneOffsetMin(zone, at) {
    if (!zone) return null;
    try {
      const dtf = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const p = {};
      for (const part of dtf.formatToParts(at)) p[part.type] = part.value;
      const hour = p.hour === '24' ? 0 : +p.hour;
      const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, hour, +p.minute, +p.second);
      return Math.round((asUtc - at.getTime()) / 60000);
    } catch (_error) {
      return null;
    }
  }

  // An airport's offset from UTC (minutes) at a given local time; 0 when the zone is unknown.
  function localOffset(airport, iso) {
    const zone = airport && globalThis.FlAirportTz ? globalThis.FlAirportTz.zone(airport) : '';
    const date = parseDate(iso);
    const time = parseTime(iso);
    if (!zone || !date || !time) return 0;
    return zoneOffsetMin(zone, new Date(Date.UTC(date.y, date.m - 1, date.d, time.h, time.min))) || 0;
  }

  // The local arrival time (ISO, no zone) for a flight of a known duration, honoring both airports'
  // time zones. This is what gets the date right across the date line: MNL 22:15 + 12h55m arrives
  // LAX 19:10 the SAME day, not the next, because MNL is UTC+8 and LAX is UTC-8. When the
  // destination's zone is unknown it falls back to departure-local + duration (the old behaviour).
  function arrivalIso(departureIso, origin, dest, durationMin) {
    const d = parseDate(departureIso);
    const t = parseTime(departureIso);
    if (!d || !t || !Number.isFinite(durationMin)) return departureIso;
    const depLocalMs = Date.UTC(d.y, d.m - 1, d.d, t.h, t.min);
    const arrUtcMs = depLocalMs - localOffset(origin, departureIso) * 60000 + durationMin * 60000;
    const destZone = dest && globalThis.FlAirportTz ? globalThis.FlAirportTz.zone(dest) : '';
    const destOff = destZone ? zoneOffsetMin(destZone, new Date(arrUtcMs)) || 0 : localOffset(origin, departureIso);
    return new Date(arrUtcMs + destOff * 60000).toISOString().slice(0, 16);
  }

  // A flight's local time turned into a real moment (epoch minutes), using the airport's time zone.
  // This is what makes a trip across time zones or the date line read correctly: e.g. MNL 22:15 →
  // LAX 19:10 looks backwards on the clock but is a 12h55m flight once both are real moments.
  // Unknown airport: the local time is used as-is (same as before), which is right for two flights
  // meeting at the same airport (the usual connection) since they share one zone.
  function utcMinutes(iso, airport) {
    const date = parseDate(iso);
    const time = parseTime(iso);
    if (!date || !time) return null;
    const base = Date.UTC(date.y, date.m - 1, date.d, time.h, time.min);
    const zone = airport && globalThis.FlAirportTz ? globalThis.FlAirportTz.zone(airport) : '';
    const off = zone ? zoneOffsetMin(zone, new Date(base)) : 0;
    return Math.round(base / 60000) - (off || 0);
  }

  // The itinerary's directions (out, back, or each multi-city leg), as lists of flights.
  function journeys(itinerary) {
    const segments = (itinerary && itinerary.segments) || [];
    const known = segments.length && segments.every((seg) => Number.isInteger(seg.journey));
    const groups = [];
    segments.forEach((seg, index) => {
      const prev = segments[index - 1];
      let starts = !prev;
      if (prev && known) starts = seg.journey !== prev.journey;
      else if (prev) {
        const wait = utcMinutes(seg.departure, seg.origin) - utcMinutes(prev.arrival, prev.dest);
        starts = seg.origin !== prev.dest || !(wait >= 0 && wait < 24 * 60);
      }
      if (starts) groups.push([]);
      groups[groups.length - 1].push(seg);
    });
    return groups;
  }

  function formatAvailability(flights) {
    if (!flights || !flights.length) throw new Error('No flights for availability');
    const first = flights[0];
    const last = flights[flights.length - 1];
    let entry = `1${sabreDate(parseDate(first.departure))}${first.origin}${last.dest}`;
    const stops = [];
    for (let i = 1; i < flights.length; i += 1) {
      const airport = flights[i].origin;
      if (!airport || airport === first.origin || airport === last.dest || stops.some((s) => s.airport === airport)) continue;
      const wait = utcMinutes(flights[i].departure, flights[i].origin) - utcMinutes(flights[i - 1].arrival, flights[i - 1].dest);
      stops.push({ airport, wait: Number.isFinite(wait) && wait >= 0 ? wait : null });
    }
    if (stops.length) {
      entry += sabreTime(parseTime(first.departure));
      entry += stops.map((s) => (s.wait === null ? s.airport : `${s.airport}-${s.wait}`)).join('/');
    }
    return entry + flights.map((seg) => `¥${seg.carrier}`).join('');
  }

  function journeyLabel(flights) {
    return `${flights[0].origin}-${flights[flights.length - 1].dest}`;
  }

  // ---------- directions (OB / IB) with failsafes ----------
  // 1. The site's own grouping (Matrix's direction headers / JSON slices, Kayak legs, Google slices,
  //    Basis headings) decides which flights go together.
  // 2. The turnaround point (the airport farthest from where the trip starts) is the backup when a
  //    site gives no grouping, and the check when it does: a round trip whose outbound ends far
  //    short of the turnaround is flagged.
  // 3. Every direction's flights must connect (same airport, or one in the same city) and move
  //    forward in time; otherwise nothing is copied.

  function distanceKm(a, b, coords) {
    const p = coords && coords[a];
    const q = coords && coords[b];
    if (!p || !q) return null;
    const rad = Math.PI / 180;
    const dLat = (q[0] - p[0]) * rad;
    const dLon = (q[1] - p[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Index of the first flight heading back (after the farthest airport), or -1 if unknown / no way back.
  function turnaroundIndex(segments, coords) {
    if (!segments || segments.length < 2) return -1;
    const start = segments[0].origin;
    let best = -1;
    let split = -1;
    for (let i = 0; i < segments.length; i += 1) {
      const toDest = distanceKm(start, segments[i].dest, coords);
      if (toDest === null) return -1;
      if (toDest > best) {
        best = toDest;
        split = i + 1;
      }
      if (i > 0 && segments[i].origin !== segments[i - 1].dest) {
        const toOrigin = distanceKm(start, segments[i].origin, coords);
        if (toOrigin !== null && toOrigin > best) {
          best = toOrigin;
          split = i;
        }
      }
    }
    return split > 0 && split < segments.length ? split : -1;
  }

  const SAME_CITY_KM = 100; // e.g. LGA → JFK, LHR → LGW inside one direction

  function flightName(seg) {
    return `${seg.carrier || ''}${seg.flight || ''} ${seg.origin}→${seg.dest}`.trim();
  }

  // { groups, labels, titles, flagged, problem }: problem = why nothing may be copied (or null);
  // flagged = the turnaround check disagrees with the site (city-pair labels + "check this one").
  function directions(itinerary, coords) {
    const segments = (itinerary && itinerary.segments) || [];
    if (!segments.length) return { groups: [], labels: [], titles: [], flagged: false, problem: 'No flights found.' };
    const known = segments.every((seg) => Number.isInteger(seg.journey));
    let groups;
    if (known) groups = journeys(itinerary);
    else {
      const split = turnaroundIndex(segments, coords);
      groups = split > 0 ? [segments.slice(0, split), segments.slice(split)] : [segments.slice()];
    }

    let problem = null;
    for (const group of groups) {
      for (let i = 1; i < group.length && !problem; i += 1) {
        const prev = group[i - 1];
        const seg = group[i];
        if (seg.origin !== prev.dest) {
          const km = distanceKm(prev.dest, seg.origin, coords);
          if (km === null || km > SAME_CITY_KM) problem = `The flights don’t connect (${prev.dest} → ${seg.origin}). Check the itinerary.`;
        }
        const wait = utcMinutes(seg.departure, seg.origin) - utcMinutes(prev.arrival, prev.dest);
        if (!problem && Number.isFinite(wait) && wait < -60) problem = `The times go backwards (${flightName(prev)}, then ${flightName(seg)}). Check the itinerary.`;
      }
    }
    for (let g = 1; g < groups.length && !problem; g += 1) {
      const a = parseDate(groups[g - 1][0].departure);
      const b = parseDate(groups[g][0].departure);
      if (a && b && dayNumber(b) < dayNumber(a)) problem = 'The return leaves before the way out. Check the itinerary.';
    }

    let flagged = false;
    if (known && groups.length === 2 && !problem) {
      const start = segments[0].origin;
      const outEnd = groups[0][groups[0].length - 1].dest;
      let far = 0;
      for (const seg of segments) far = Math.max(far, distanceKm(start, seg.dest, coords) || 0, distanceKm(start, seg.origin, coords) || 0);
      const reached = distanceKm(start, outEnd, coords);
      if (reached !== null && far > 0 && reached < far * 0.5) flagged = true;
    }

    const pairs = groups.map(journeyLabel);
    let labels;
    if (flagged || groups.length > 2) labels = pairs;
    else labels = groups.length === 2 ? ['OB', 'IB'] : ['OB'];
    const titles = groups.map((group, index) => {
      const date = parseDate(group[0].departure);
      return `${labels[index]} (${pairs[index]}${date ? ` · ${sabreDate(date)}` : ''}): ${group.map(flightName).join(', ')}`;
    });
    return { groups, labels, titles, flagged, problem };
  }


  // ---------- a saved PQ's *IA (+ VI*) → flights, then OB / IB ----------
  // *IA:  "1 BA 192I 15MAR M DFWLHR*SS1 1015P 1215P /DCBA /E"   (arrival date only sometimes: "935A 22SEP")
  // VI*:  "1 BA 192 15MAR DFW LHR 1015P 1215P¥1 D 351 9.0 4750 N"  (¥1 = lands the next day; 9.0 = 9h00 in the air)
  // No year in either: the first flight is this year unless that's more than 60 days ago (then next
  // year), and each later flight is on or after the one before. The landing day comes from *IA's
  // arrival date, else VI*'s ¥, else the time zones (a flight can't land before it takes off).
  const PQ_IA = /^\s*\d{1,2}\s*([A-Z0-9]{2})\s*(\d{1,4})([A-Z])\s+(\d{1,2})([A-Z]{3})\s+(?:[A-Z]\s+)?([A-Z]{3})([A-Z]{3})\s*\*?\s*(?:[A-Z]{2}\d{1,2})?\s+(\d{1,4}[APNM])\s+(\d{1,4}[APNM])(?:\s*[¥#+]\s*(-?\d))?(?:\s+(\d{1,2})([A-Z]{3})\b)?/;
  const PQ_VI = /^\s*\d{1,2}\s+([A-Z0-9]{2})\s*\*?\s*(\d{1,4})\s+(\d{1,2})([A-Z]{3})\s+([A-Z]{3})\s+([A-Z]{3})\s+(\d{1,4}[APNM])\s+(\d{1,4}[APNM])(?:\s*[¥#]\s*(-?\d))?(.*)$/;

  function pqClock(text) {
    const m = /^(\d{1,4})([APNM])$/.exec(text || '');
    if (!m) return null;
    const digits = m[1];
    let h = digits.length <= 2 ? Number(digits) : Number(digits.slice(0, -2));
    const min = digits.length <= 2 ? 0 : Number(digits.slice(-2));
    if (h > 12 || min > 59) return null;
    if (m[2] === 'N') h = 12;
    else if (m[2] === 'M') h = 0;
    else if (m[2] === 'A') h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
    return { h, min };
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const isoOf = (day, clock) => {
    const d = new Date(day * 86400000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(clock.h)}:${pad2(clock.min)}`;
  };
  // "15MAR" → day number in the year that keeps the trip in order (see above).
  function pqDay(dd, mon, notBefore) {
    const month = MONTHS.indexOf(mon);
    if (month < 0) return null;
    const ref = new Date(notBefore * 86400000).getUTCFullYear();
    for (const y of [ref, ref + 1]) {
      const n = Math.round(Date.UTC(y, month, Number(dd)) / 86400000);
      if (new Date(n * 86400000).getUTCMonth() === month && n >= notBefore) return n;
    }
    return null;
  }

  // → { segments, problem }  (segments: { carrier, flight, cls, origin, dest, departure, arrival })
  function fromStarIA(iaText, viText, today) {
    const now = today instanceof Date ? today : new Date();
    const todayN = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    const lines = (text) => String(text || '').toUpperCase().replace(/\r/g, '').split('\n');
    const vi = [];
    for (const line of lines(viText)) {
      const m = PQ_VI.exec(line);
      if (!m) continue;
      const elapsed = /(?:^|\s)(\d{1,2})\.(\d{1,2})(?=\s|$)/.exec(m[10] || '');
      vi.push({ key: `${m[1]}${Number(m[2])}|${Number(m[3])}${m[4]}|${m[5]}${m[6]}`, plus: m[9] == null ? null : Number(m[9]),
        elapsed: elapsed ? Number(elapsed[1]) * 60 + Number(elapsed[2].padEnd(2, '0')) : null });
    }
    const segments = [];
    let problem = null;
    let notBefore = todayN - 60;
    for (const line of lines(iaText)) {
      const m = PQ_IA.exec(line);
      if (!m) continue;
      const [, carrier, flightNo, cls, dd, mon, origin, dest, depText, arrText, plusText, arrDd, arrMon] = m;
      const dep = pqClock(depText);
      const arr = pqClock(arrText);
      const day = pqDay(dd, mon, notBefore);
      if (!dep || !arr || day === null) return { segments: [], problem: `Couldn’t read the *IA line “${line.trim().slice(0, 40)}”.` };
      notBefore = day;
      const flight = String(Number(flightNo));
      const v = vi.find((x) => x.key === `${carrier}${flight}|${Number(dd)}${mon}|${origin}${dest}`);
      let plus = null;
      if (arrDd) {
        const a = pqDay(arrDd, arrMon, day - 1);
        if (a !== null) plus = a - day;
      }
      if (plus === null && plusText != null) plus = Number(plusText);
      if (v && v.plus !== null && plus !== null && v.plus !== plus) {
        problem = problem || `The *IA and VI* disagree about which day ${carrier}${flight} lands. Check the itinerary.`;
      }
      if (plus === null && v && v.plus !== null) plus = v.plus;
      if (plus === null) {
        // From the time zones: the first landing day that gives a believable flight time
        // (closest to VI*'s flight time when there is one).
        const depUtc = utcMinutes(isoOf(day, dep), origin);
        let best = null;
        for (const p of [0, 1, 2, -1]) {
          const mins = utcMinutes(isoOf(day + p, arr), dest) - depUtc;
          if (!(mins >= 20 && mins <= 22 * 60)) continue;
          const miss = v && v.elapsed !== null ? Math.abs(mins - v.elapsed) : 0;
          if (best === null || miss < best.miss) best = { p, miss };
          if (!v || v.elapsed === null) break;
        }
        plus = best ? best.p : 0;
      }
      segments.push({ carrier, flight, cls, origin, dest, departure: isoOf(day, dep), arrival: isoOf(day + plus, arr) });
    }
    if (!segments.length) return { segments, problem: 'No flights found in the *IA.' };
    return { segments, problem };
  }

  // A saved PQ's legs: a flight continues a leg when it leaves from the airport the last one landed
  // at, within 24 hours (real time, across time zones), and doesn't head back to an airport already
  // on that leg. Two legs that end where the trip started (same city) are OB / IB; anything else is
  // named by its cities. → { groups, labels, titles, problem }
  function pqDirections(segments, cityOf) {
    const city = (code) => (typeof cityOf === 'function' && cityOf(code)) || code;
    const groups = [];
    let problem = null;
    let visited = null;
    segments.forEach((seg, i) => {
      const prev = segments[i - 1];
      let starts = !prev;
      if (prev) {
        const wait = utcMinutes(seg.departure, seg.origin) - utcMinutes(prev.arrival, prev.dest);
        if (seg.origin === prev.dest && Number.isFinite(wait) && wait < -60 && !problem) {
          problem = `The times go backwards (${flightName(prev)}, then ${flightName(seg)}). Check the itinerary.`;
        }
        starts = seg.origin !== prev.dest || !(wait >= 0 && wait < 24 * 60) || visited.has(seg.dest);
      }
      if (starts) {
        groups.push([]);
        visited = new Set([seg.origin]);
      }
      groups[groups.length - 1].push(seg);
      visited.add(seg.dest);
    });
    for (let g = 1; g < groups.length && !problem; g += 1) {
      const a = parseDate(groups[g - 1][0].departure);
      const b = parseDate(groups[g][0].departure);
      if (a && b && dayNumber(b) < dayNumber(a)) problem = 'A later leg leaves before an earlier one. Check the itinerary.';
    }
    const pairs = groups.map(journeyLabel);
    let labels;
    if (groups.length === 1) labels = ['OB'];
    else if (groups.length === 2 && city(groups[1][groups[1].length - 1].dest) === city(groups[0][0].origin)) labels = ['OB', 'IB'];
    else labels = pairs;
    const titles = groups.map((group, index) => {
      const date = parseDate(group[0].departure);
      return `${labels[index]} (${pairs[index]}${date ? ` · ${sabreDate(date)}` : ''}): ${group.map(flightName).join(', ')}`;
    });
    return { groups, labels, titles, problem };
  }

  // Dates in the past, or more than a year away (airlines sell about 11 months ahead): likely a mistake.
  function dateWarning(itinerary, today) {
    const now = today instanceof Date ? today : new Date();
    const todayNumber = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    for (const seg of (itinerary && itinerary.segments) || []) {
      const date = parseDate(seg.departure);
      if (!date) continue;
      const n = dayNumber(date);
      if (n < todayNumber) return `${flightName(seg)} on ${sabreDate(date)} is in the past.`;
      if (n > todayNumber + 366) return `${flightName(seg)} on ${sabreDate(date)} ${date.y} is more than a year away.`;
    }
    return null;
  }

  // ---------- ITA Matrix "Copy itinerary as JSON" -> itinerary ----------

  function fromMatrix(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    const itinerary = data && data.itinerary;
    if (!itinerary || !Array.isArray(itinerary.slices)) throw new Error('No itinerary in Matrix data');

    const pax = (data.pricings && data.pricings[0] && data.pricings[0].ext && data.pricings[0].ext.pax) || {};
    let seats = 0;
    for (const [key, value] of Object.entries(pax)) {
      if (!/lap/i.test(key)) seats += Number(value) || 0;
    }
    if (!seats) seats = Number(data.passengerCount) || 1;

    const segments = [];
    itinerary.slices.forEach((slice, journey) => {
      for (const seg of slice.segments || []) {
        const legs = seg.legs || [];
        const firstLeg = legs[0] || {};
        const booking = (seg.bookingInfos && seg.bookingInfos[0]) || {};
        const meals = [];
        for (const leg of legs) {
          for (const service of leg.services || []) meals.push(...(service.meals || []));
        }
        const disclosure = seg.ext && seg.ext.operationalDisclosure;
        segments.push({
          journey, // which way: 0 = out, 1 = back (or the multi-city leg)
          carrier: seg.carrier && seg.carrier.code,
          flight: String(seg.flight && seg.flight.number),
          bookingClass: booking.bookingCode || null,
          cabin: cabinKey(booking.cabin),
          origin: seg.origin && seg.origin.code,
          dest: seg.destination && seg.destination.code,
          departure: seg.departure,
          arrival: seg.arrival,
          duration: Number(seg.duration) || null,
          aircraft: firstLeg.aircraft && firstLeg.aircraft.shortName,
          operator: disclosure ? cleanOperator(disclosure) : null,
          codeshare: Boolean(seg.codeshare || disclosure),
          mealCode: mealCodes(meals),
        });
      }
    });
    if (!segments.length) throw new Error('No flights in Matrix data');
    return { seats, segments };
  }

  // ---------- Kayak poll data -> itinerary ----------
  // data = { result: {legs:[{segments:[{id}]}], cabins:{segId:text}, food:{segId:text}},
  //          segments: {id: segment}, airlines: {code: name}, seats }

  function normName(text) {
    return String(text || '').toLowerCase().replace(/[^a-z]/g, '');
  }

  function fromKayak(data) {
    const segments = [];
    let journey = -1;
    for (const leg of data.result.legs || []) {
      journey += 1;
      for (const ref of leg.segments || []) {
        const seg = data.segments[ref.id];
        if (!seg) throw new Error('Missing Kayak flight data');
        const marketing = (data.airlines && data.airlines[seg.airline]) || '';
        const operator = seg.operationalDisplay ? cleanOperator(seg.operationalDisplay) : null;
        const codeshare = Boolean(
          operator && (!marketing || !normName(operator).startsWith(normName(marketing))),
        );
        const food = (data.result.food && data.result.food[ref.id]) || '';
        segments.push({
          journey,
          carrier: seg.airline,
          flight: String(seg.flightNumber),
          bookingClass: null,
          cabin: cabinKey(data.result.cabins && data.result.cabins[ref.id]),
          origin: seg.origin,
          dest: seg.destination,
          departure: seg.departure,
          arrival: seg.arrival,
          duration: Number(seg.duration) || null,
          aircraft: seg.equipmentTypeName,
          operator,
          codeshare,
          mealCode: food ? mealCodes([food]) : '',
        });
      }
    }
    if (!segments.length) throw new Error('No flights in Kayak data');
    return { seats: data.seats || 1, segments };
  }

  function kayakSeatsFromUrl(url) {
    const path = String(url || '');
    let seats = 0;
    const counts = path.match(/\/(\d+)(adults|seniors|youth|students)\b/g) || [];
    for (const part of counts) seats += Number(/\d+/.exec(part)[0]);
    const kids = /\/children-([0-9SL-]+)/i.exec(path);
    if (kids) seats += kids[1].split('-').filter((age) => age && !/L$/i.test(age)).length;
    return seats || 1;
  }

  // ---------- Google Flights booking page -> itinerary ----------
  // The booking URL's `tfs` holds the chosen flights (carrier, number, cities,
  // date); the page itself gives times, aircraft, cabin and operator.

  function base64UrlBytes(text) {
    let s = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    if (typeof atob === 'function') {
      const bin = atob(s);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return Uint8Array.from(Buffer.from(s, 'base64'));
  }

  function readProto(bytes) {
    const fields = [];
    let i = 0;
    function varint() {
      let result = 0;
      let shift = 0;
      let byte;
      do {
        if (i >= bytes.length) throw new Error('Bad tfs');
        byte = bytes[i++];
        result += (byte & 0x7f) * 2 ** shift;
        shift += 7;
      } while (byte & 0x80);
      return result;
    }
    while (i < bytes.length) {
      const key = varint();
      const field = Math.floor(key / 8);
      const wire = key % 8;
      if (wire === 0) fields.push({ field, value: varint() });
      else if (wire === 2) {
        const length = varint();
        fields.push({ field, bytes: bytes.subarray(i, i + length) });
        i += length;
      } else if (wire === 5) i += 4;
      else if (wire === 1) i += 8;
      else throw new Error('Bad tfs');
    }
    return fields;
  }

  const utf8 = (bytes) => new TextDecoder().decode(bytes);

  function decodeGoogleTfs(tfs) {
    const top = readProto(base64UrlBytes(tfs));
    const segments = [];
    let journey = -1;
    for (const leg of top.filter((f) => f.field === 3 && f.bytes)) {
      journey += 1;
      for (const seg of readProto(leg.bytes).filter((f) => f.field === 4 && f.bytes)) {
        const parts = {};
        for (const f of readProto(seg.bytes)) if (f.bytes) parts[f.field] = utf8(f.bytes);
        if (parts[5] && parts[6]) {
          segments.push({ journey, origin: parts[1], date: parts[2], dest: parts[3], carrier: parts[5], flight: parts[6] });
        }
      }
    }
    const pax = [];
    for (const f of top.filter((x) => x.field === 8)) {
      if (!f.bytes) {
        pax.push(f.value);
        continue;
      }
      // packed list of varints
      let value = 0;
      let shift = 0;
      for (const byte of f.bytes) {
        value += (byte & 0x7f) * 2 ** shift;
        shift += 7;
        if (!(byte & 0x80)) {
          pax.push(value);
          value = 0;
          shift = 0;
        }
      }
    }
    const cabinField = top.find((f) => f.field === 9 && f.bytes === undefined);
    return {
      segments,
      seats: pax.filter((v) => v !== 3).length || 1,
      cabin: cabinField ? { 1: 'ECONOMY', 2: 'PREMIUM', 3: 'BUSINESS', 4: 'FIRST' }[cabinField.value] || null : null,
    };
  }

  const MONTH_INDEX = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  function clock(text) {
    const m = /(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(String(text || ''));
    if (!m) return null;
    let h = Number(m[1]) % 12;
    if (/p/i.test(m[3])) h += 12;
    return `${String(h).padStart(2, '0')}:${m[2]}`;
  }

  function isoDate(y, m, d) {
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // details[i] = { depTime, arrTime, arrDate: 'Apr 21', duration (min), cabin,
  //                aircraft, operator, meals: [] } for the i-th flight
  function fromGoogle(tfs, details) {
    const decoded = decodeGoogleTfs(tfs);
    if (!decoded.segments.length) throw new Error('No flights in Google Flights link');
    const segments = decoded.segments.map((seg, index) => {
      const d = details[index];
      if (!d || !clock(d.depTime) || !clock(d.arrTime)) throw new Error(`Missing details for ${seg.carrier}${seg.flight}`);
      const dep = parseDate(seg.date);
      let arrIso = seg.date;
      const md = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})/.exec(String(d.arrDate || ''));
      if (md && MONTH_INDEX[md[1].toLowerCase()]) {
        const month = MONTH_INDEX[md[1].toLowerCase()];
        arrIso = isoDate(month < dep.m ? dep.y + 1 : dep.y, month, Number(md[2]));
      } else if (clock(d.arrTime) < clock(d.depTime)) {
        const next = new Date(Date.UTC(dep.y, dep.m - 1, dep.d + 1));
        arrIso = isoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
      }
      const operator = d.operator ? cleanOperator(d.operator) : null;
      return {
        journey: seg.journey,
        carrier: seg.carrier,
        flight: String(seg.flight),
        bookingClass: null,
        cabin: cabinKey(d.cabin) || decoded.cabin,
        origin: seg.origin,
        dest: seg.dest,
        departure: `${seg.date}T${clock(d.depTime)}`,
        arrival: `${arrIso}T${clock(d.arrTime)}`,
        duration: Number(d.duration) || null,
        aircraft: d.aircraft || '',
        operator,
        codeshare: Boolean(operator),
        mealCode: mealCodes(d.meals || []),
      };
    });
    return { seats: decoded.seats, segments };
  }

  // ---------- Basis (agentsearch.vercel.app) "Itinerary details" ----------
  // Reads the panel's text, e.g. for each flight:
  //   Dubai (DXB) to Kigali (KGL) • Fri, Dec 25
  //   WB 305 (Operated by RwandAir)
  //   1:50 AM to 5:50 AM • (6h)
  //   Airbus A320-100/200 | Business Class (I)
  // Leg headers ("Dubai (DXB) to Mombasa (MBA) on Fri, Dec 25") are skipped.
  // The year isn't shown, so it's the next one (from `today`) whose weekday matches.

  const BASIS_ROUTE = /\(([A-Z]{3})\)\s*to\s*[^()\n]{0,80}?\(([A-Z]{3})\)(?!\s*on\b)/g;
  const BASIS_DATE = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/i;
  const BASIS_FLIGHT_OPERATED = /\b([A-Z0-9]{2})\s?(\d{1,4})\s*\(\s*operated by\s*([^)]*)\)/i;
  const BASIS_FLIGHT = /(?:^|[\s•·|])([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})(?=$|[\s(•·|])/m;
  const BASIS_TIMES = /(\d{1,2}:\d{2}\s*[AP]\.?M\.?)\s*(?:to|–|—|-)\s*(\d{1,2}:\d{2}\s*[AP]\.?M\.?)(\s*\+\s*\d)?/i;
  const BASIS_DURATION = /\(\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*\)/i;
  const BASIS_CLASS = /\b(First|Business|Premium Economy|Premium|Economy)(?:\s+Class)?\s*\(\s*([A-Z])\s*\)/i;
  const WEEKDAY_INDEX = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

  function basisYear(month, day, weekday, today) {
    const base = today instanceof Date ? today : new Date();
    const earliest = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate()) - 7 * 86400000;
    const years = [base.getFullYear() - 1, base.getFullYear(), base.getFullYear() + 1, base.getFullYear() + 2];
    const fits = (year) => {
      const time = Date.UTC(year, month - 1, day);
      return time >= earliest && (weekday == null || new Date(time).getUTCDay() === weekday);
    };
    const year = years.find(fits) || years.find((y) => Date.UTC(y, month - 1, day) >= earliest);
    return year || base.getFullYear();
  }

  function basisSeats(text) {
    const m = /(\d+)\s*(?:adults?|passengers?|travell?ers?|pax)\b/i.exec(String(text || ''));
    const n = m ? Number(m[1]) : 1;
    return n >= 1 && n <= 9 ? n : 1;
  }

  function fromBasis(text, options) {
    const source = String(text || '').replace(/[  ]/g, ' ');
    const today = options && options.today;
    const starts = [];
    BASIS_ROUTE.lastIndex = 0;
    for (let m = BASIS_ROUTE.exec(source); m; m = BASIS_ROUTE.exec(source)) {
      starts.push({ index: m.index, origin: m[1], dest: m[2] });
    }
    if (!starts.length) throw new Error('No flights in the Basis itinerary');
    // Basis's direction headings ("Mombasa (MBA) to Dubai (DXB) on Fri, Jan 1"): which way each flight goes.
    const headings = [];
    const HEADING = /\(([A-Z]{3})\)\s*to\s*[^()\n]{0,80}?\(([A-Z]{3})\)\s*on\b/g;
    for (let m = HEADING.exec(source); m; m = HEADING.exec(source)) headings.push(m.index);
    const journeyAt = (index) => (headings.length ? headings.filter((h) => h < index).length - 1 : null);

    const segments = starts.map((start, i) => {
      const chunk = source.slice(start.index, i + 1 < starts.length ? starts[i + 1].index : source.length);
      const date = BASIS_DATE.exec(chunk);
      const times = BASIS_TIMES.exec(chunk);
      const afterDate = date ? chunk.slice(date.index + date[0].length) : chunk;
      const flight = BASIS_FLIGHT_OPERATED.exec(afterDate) || BASIS_FLIGHT.exec(afterDate);
      if (!date || !times || !flight) {
        throw new Error(`Missing details for ${start.origin}-${start.dest}`);
      }
      const month = MONTH_INDEX[date[2].toLowerCase().slice(0, 3)];
      const day = Number(date[3]);
      const weekday = WEEKDAY_INDEX[date[1].toLowerCase().slice(0, 3)];
      const year = basisYear(month, day, weekday, today);
      const depIso = isoDate(year, month, day);
      const depClock = clock(times[1]);
      const arrClock = clock(times[2]);
      let arrIso = depIso;
      const plus = times[3] ? Number(times[3].replace(/\D/g, '')) : arrClock < depClock ? 1 : 0;
      if (plus) {
        const next = new Date(Date.UTC(year, month - 1, day + plus));
        arrIso = isoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
      }
      const duration = BASIS_DURATION.exec(chunk.slice(times.index + times[0].length));
      const cls = BASIS_CLASS.exec(chunk);
      const aircraft = (/([^\n|•]+?)\s*\|\s*(?:First|Business|Premium|Economy)/i.exec(chunk) || [])[1] || '';
      const operator = flight.length > 3 && flight[3] ? cleanOperator(flight[3]) : null;
      return {
        carrier: flight[1].toUpperCase(),
        flight: String(Number(flight[2])),
        bookingClass: cls ? cls[2].toUpperCase() : null,
        cabin: cls ? cabinKey(cls[1]) : null,
        origin: start.origin,
        dest: start.dest,
        departure: `${depIso}T${depClock}`,
        arrival: `${arrIso}T${arrClock}`,
        duration: duration && (duration[1] || duration[2]) ? Number(duration[1] || 0) * 60 + Number(duration[2] || 0) : null,
        aircraft: aircraft.trim(),
        operator,
        codeshare: false,
        mealCode: '',
        journey: journeyAt(start.index),
      };
    });
    // Headings only count when every flight sits under one; otherwise the turnaround decides.
    if (segments.some((seg) => !Number.isInteger(seg.journey) || seg.journey < 0)) for (const seg of segments) delete seg.journey;
    return { seats: (options && options.seats) || basisSeats(options && options.pageText), segments };
  }

  return {
    DEFAULT_SETTINGS,
    VI_HEADER,
    fromBasis,
    basisSeats,
    equipmentCode,
    mealCodes,
    miles,
    sabreTime,
    formatStarI,
    formatVI,
    journeys,
    formatAvailability,
    journeyLabel,
    directions,
    fromStarIA,
    pqDirections,
    turnaroundIndex,
    dateWarning,
    arrivalIso,
    localOffset,
    fromMatrix,
    fromKayak,
    kayakSeatsFromUrl,
    decodeGoogleTfs,
    fromGoogle,
  };
});
