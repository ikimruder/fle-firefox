// Trip warnings in a PQ window (Copy PQ / Add PQ): what to look at in this trip before it's sent. pq-avail.js
// shows them as small labels next to OB / IB; a clean trip shows nothing and nothing is ever blocked.
//   red    tight layover (under 1 h, or 1 h 30 when either flight is international), change of airport,
//          long wait (8 h or more, overnight ones too)
//   amber  overnight layover (shorter than 8 h), mixed cabin, train or bus
// Works on the flights gds-format.js reads from the *IA (fromStarIA) and on the VI* text (cabin, equipment).
(() => {
  'use strict';
  const TIGHT_DOMESTIC = 60;
  const TIGHT_INTERNATIONAL = 90;
  const LONG = 8 * 60;
  const DAY = 24 * 60; // longer than this is a stop, not a layover
  // Overnight: at least 4 of its hours are between 11 PM and 6 AM.
  const NIGHT = { from: 23 * 60, to: 30 * 60, least: 4 * 60 };
  const CABINS = { F: 'First', B: 'Business', P: 'Premium Economy', E: 'Economy' };
  const TRAIN = /^(TRN|TRS|TGV|TSL|TCM|THS|THT|ICE)$/;
  const BUS = /^BUS$/;
  // Railway stations that are sold like airports (Air France, KLM, Lufthansa, SWISS, Amtrak on United…).
  const STATIONS = new Set('XPG XDB XYD ZFJ XRF ZFQ XZN XSH XIZ ZLN QJZ XWG ZYR QKL ZWS ZVE ZFV ZWI ZTF ZRP ZYP'.split(' '));
  // Airports of a big city that are listed under a smaller town.
  const BIG_CITY = {
    'New York': 'EWR', Washington: 'BWI', Osaka: 'UKB', 'São Paulo': 'VCP', Dubai: 'SHJ', Dallas: 'DFW DAL', Miami: 'FLL PBI DJT',
    'Los Angeles': 'BUR ONT SNA LGB', 'San Francisco': 'OAK SJC', Toronto: 'YHM', Brussels: 'CRL', 'Mexico City': 'TLC', Oslo: 'TRF',
    Melbourne: 'AVV', Glasgow: 'PIK', Venice: 'TSF', Orlando: 'SFB', Tampa: 'PIE', Phoenix: 'AZA',
  };
  const VI_FLIGHT = /^\s*\d{1,2}\s+([A-Z0-9]{2})\s*\*?\s*(\d{1,4})\s+(\d{1,2})([A-Z]{3})\s+([A-Z]{3})\s+([A-Z]{3})\s+\d{1,4}[APNM]\s+\d{1,4}[APNM](.*)$/;
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const minutes = (n) => (n < 60 ? `${n}m` : `${Math.floor(n / 60)}h${n % 60 ? ` ${n % 60}m` : ''}`);
  const name = (seg) => `${seg.carrier}${seg.flight}`;
  // Local clock time ("2027-03-15T22:15") as minutes on one long line of local time.
  const local = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || '');
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : null;
  };
  const clock = (iso) => {
    const m = /T(\d{2}):(\d{2})/.exec(iso || '');
    if (!m) return '';
    const h = Number(m[1]);
    return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
  };

  function entry(code) {
    const data = globalThis.FlyAirports && (globalThis.FlyAirports.data || globalThis.FlyAirports);
    return (data && data[code]) || null;
  }
  const cityOf = (code) => (entry(code) ? entry(code)[0] : '');
  const placeOf = (code) => (cityOf(code) ? `${cityOf(code)} (${code})` : code);
  // Puerto Rico and the US Virgin Islands fly to the mainland as domestic.
  const countryOf = (code) => (entry(code) ? { PR: 'US', VI: 'US' }[entry(code)[1]] || entry(code)[1] : '');
  const bigCityOf = (code) => Object.keys(BIG_CITY).find((city) => BIG_CITY[city].split(' ').includes(code)) || cityOf(code);
  const sameCity = (a, b) => a === b || Boolean(entry(a) && entry(b) && bigCityOf(a) === bigCityOf(b) && entry(a)[1] === entry(b)[1]);
  const known = (seg) => Boolean(countryOf(seg.origin) && countryOf(seg.dest));
  const international = (seg) => known(seg) && countryOf(seg.origin) !== countryOf(seg.dest);
  const domestic = (seg) => known(seg) && countryOf(seg.origin) === countryOf(seg.dest);

  // The VI*: each flight's equipment and its "CABIN-…" line.
  function readVI(text) {
    const flights = new Map();
    let current = null;
    for (const line of String(text || '').toUpperCase().replace(/\r/g, '').split('\n')) {
      const m = VI_FLIGHT.exec(line);
      if (m) {
        const equipment = /(?:^|\s)([A-Z0-9]{3})\s+\d{1,2}\.\d{1,2}(?=\s|$)/.exec(m[7]);
        current = { equipment: equipment ? equipment[1] : '', cabin: null };
        flights.set(`${m[1]}${Number(m[2])}|${Number(m[3])}${m[4]}|${m[5]}${m[6]}`, current);
        continue;
      }
      const cabin = /\bCABIN\s*-\s*([A-Z ]+)/.exec(line);
      if (cabin && current && !current.cabin) {
        // Premium Economy is written both "PREMIUM ECONOMY" and just "PREMIUM".
        current.cabin = /FIRST/.test(cabin[1]) ? 'F' : /BUSINESS/.test(cabin[1]) ? 'B' : /PREMIUM/.test(cabin[1]) ? 'P' : /ECONOMY|COACH/.test(cabin[1]) ? 'E' : null;
      }
    }
    return flights;
  }

  function details(segments, viText) {
    const vi = readVI(viText);
    return segments.map((seg) => {
      const m = /^\d{4}-(\d{2})-(\d{2})/.exec(seg.departure || '');
      const line = m && vi.get(`${seg.carrier}${Number(seg.flight)}|${Number(m[2])}${MONTHS[Number(m[1]) - 1]}|${seg.origin}${seg.dest}`);
      const rbd = globalThis.FlyRbd;
      // The VI* says which cabin it is; else the airline's own letters; else it isn't known.
      const cabin = (line && line.cabin) || (rbd && rbd.cabinOf(seg.carrier, seg.cls, countryOf(seg.origin), countryOf(seg.dest))) || null;
      const equipment = (line && line.equipment) || '';
      const ground = TRAIN.test(equipment) || STATIONS.has(seg.origin) || STATIONS.has(seg.dest) ? 'train' : BUS.test(equipment) ? 'bus' : '';
      return { cabin, ground };
    });
  }

  function overnight(landed, leaves) {
    const a = local(landed);
    const b = local(leaves);
    if (a === null || b === null) return false;
    const day = Math.floor(a / DAY) * DAY;
    let most = 0;
    for (const d of [day - DAY, day, day + DAY]) most = Math.max(most, Math.min(b, d + NIGHT.to) - Math.max(a, d + NIGHT.from));
    return most >= NIGHT.least;
  }

  // Domestic First and Business are the same seat for a mixed-cabin check (a US connection to a Business
  // flight is sold as First). Unknown cabins don't count.
  function mixed(segments, info) {
    const sure = new Set();
    let either = false;
    segments.forEach((seg, i) => {
      const { cabin } = info[i];
      if (!cabin) return;
      if (domestic(seg) && (cabin === 'F' || cabin === 'B')) either = true;
      else sure.add(cabin);
    });
    return sure.size > 1 || (either && sure.size === 1 && !sure.has('F') && !sure.has('B'));
  }

  // segments: fromStarIA's. way(i): which way the flight is on ("On the way back"), for the hover text.
  // → [{ kind, level: 'red' | 'amber', label, title }], red ones first, in the order of the trip
  function warnings(segments, viText, way) {
    const gds = globalThis.FlyGds;
    const list = segments || [];
    if (!gds || !gds.utcMinutes || !list.length) return [];
    const info = details(list, viText);
    const out = [];
    const add = (kind, level, label, lines, i) => {
      const where = typeof way === 'function' ? way(i) : '';
      out.push({ kind, level, label, title: lines.concat(where || []).join('\n') });
    };
    let been = [];
    list.forEach((seg, i) => {
      const prev = list[i - 1];
      if (!prev) {
        been = [seg.origin, seg.dest];
        return;
      }
      const wait = gds.utcMinutes(seg.departure, seg.origin) - gds.utcMinutes(prev.arrival, prev.dest);
      // Not a layover: a day or more later, or a flight back to where this way already was.
      const layover = wait >= 0 && wait < DAY && !been.some((code) => sameCity(code, seg.dest));
      if (!layover) {
        been = [seg.origin, seg.dest];
        return;
      }
      been.push(seg.origin, seg.dest);
      const flights = `${name(prev)} lands ${clock(prev.arrival)}, ${name(seg)} leaves ${clock(seg.departure)}`;
      const night = overnight(prev.arrival, seg.departure);
      const place = placeOf(seg.origin);
      if (seg.origin !== prev.dest) {
        const head = sameCity(seg.origin, prev.dest) ? `Change of airport in ${bigCityOf(seg.origin)}` : 'Change of airport';
        add('airport', 'red', `${prev.dest} → ${seg.origin}`, [`${head}: ${minutes(wait)} between them${night ? ', overnight' : ''}`,
          `${name(prev)} lands at ${prev.dest} at ${clock(prev.arrival)}, ${name(seg)} leaves from ${seg.origin} at ${clock(seg.departure)}`], i);
        return;
      }
      const abroad = international(prev) || international(seg);
      if (wait < (abroad ? TIGHT_INTERNATIONAL : TIGHT_DOMESTIC)) {
        add('tight', 'red', `${minutes(wait)} in ${seg.origin}`, [`Tight layover in ${place}: ${minutes(wait)}`, flights,
          abroad ? 'Under 1h 30m with an international flight' : 'Under 1h between domestic flights'], i);
      } else if (wait >= LONG) {
        add('long', 'red', `${minutes(wait)} in ${seg.origin}`, [`Long wait in ${place}: ${minutes(wait)}${night ? ', overnight' : ''}`, flights], i);
      } else if (night) {
        add('overnight', 'amber', `Overnight in ${seg.origin}`, [`Overnight layover in ${place}: ${minutes(wait)}`, flights], i);
      }
    });
    if (mixed(list, info)) {
      out.push({ kind: 'mixed', level: 'amber', label: 'Mixed cabin',
        title: ['Not every flight is in the same cabin'].concat(list.map((seg, i) => `${name(seg)} ${seg.origin}-${seg.dest}: ${CABINS[info[i].cabin] || `not known (${seg.cls})`}`)).join('\n') });
    }
    for (const kind of ['train', 'bus']) {
      const legs = list.filter((_seg, i) => info[i].ground === kind);
      if (!legs.length) continue;
      const word = kind === 'train' ? 'Train' : 'Bus';
      out.push({ kind, level: 'amber', label: legs.length === 1 ? `${word} ${legs[0].origin}-${legs[0].dest}` : `${legs.length} ${kind === 'train' ? 'trains' : 'buses'}`,
        title: legs.map((seg) => `${name(seg)} ${seg.origin}-${seg.dest} is a ${kind}, not a flight`).join('\n') });
    }
    return out.filter((w) => w.level === 'red').concat(out.filter((w) => w.level !== 'red'));
  }

  // For the hover over OB / IB: "BA192 · I · Business" (just the letter when the cabin isn't known).
  function classLines(group, viText) {
    const info = details(group, viText);
    return group.map((seg, i) => [name(seg), seg.cls, CABINS[info[i].cabin]].filter(Boolean).join(' · '));
  }

  const api = { warnings, classLines };
  globalThis.FlyTrip = api;
  if (globalThis.FlyRbd) (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('trip-warn'); // fle-selfcheck.js
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
