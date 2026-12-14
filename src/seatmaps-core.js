// Seat maps (offer pages): which page shows the seats for a flight.
//  - aircraftSlug("Airbus Industrie A321") -> "airbus-a321" (names in any common style, or IATA codes)
//  - findAirline("FLYDUBAI" / "EK") -> the airline on seatmaps.com
//  - seatMapFor({ aircraft, operatedBy, logoCode, flightNumber, cabin }) -> { url, label, kind, options }
//    In order: photos of the seats (Google Images: airline, plane, cabin), the operating airline's
//    own page for that aircraft (seatmaps-official.js), its seat map on seatmaps.com, the
//    aircraft's seatmaps.com page (all airlines), a Google search.
// Data (seatmaps-data.js, collected from seatmaps.com and OpenFlights): every aircraft seatmaps.com
// has a page for, every airline with the aircraft it has seat maps for, and airline names → codes.
(function attachSeatmapsCore(globalScope, factory) {
  'use strict';
  const api = factory(globalScope && globalScope.FlSeatmapsData, globalScope && globalScope.FlSeatmapsOfficial);
  if (typeof module === 'object' && module !== null && module.exports) module.exports = api;
  if (globalScope) globalScope.FlSeatmapsCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi(data, official) {
  'use strict';

  const SITE = 'https://seatmaps.com';
  const DATA = data || { aircraft: [], airlines: [], names: [] };
  const AIRCRAFT_NAME = Object.fromEntries(DATA.aircraft.map(([slug, name]) => [slug, name]));

  // ---------- aircraft ----------
  // IATA aircraft codes (as in Sabre *I / VI*) -> seatmaps.com aircraft page
  const CODES = {
    221: 'airbus-a220-100', 223: 'airbus-a220-300', BCS1: 'airbus-a220-100', BCS3: 'airbus-a220-300', CS1: 'airbus-a220-100', CS3: 'airbus-a220-300',
    318: 'airbus-a318', 319: 'airbus-a319', '31N': 'airbus-a319neo', '32A': 'airbus-a320', '32S': 'airbus-a320', 320: 'airbus-a320', '32N': 'airbus-a320neo',
    321: 'airbus-a321', '32B': 'airbus-a321', '32Q': 'airbus-a321neo', '21N': 'airbus-a321neo', '20N': 'airbus-a320neo',
    330: 'airbus-a330-300', 332: 'airbus-a330-200', 333: 'airbus-a330-300', 338: 'airbus-a330-800neo', 339: 'airbus-a330-900neo',
    340: 'airbus-a340', 342: 'airbus-a340', 343: 'airbus-a340', 345: 'airbus-a340', 346: 'airbus-a340',
    350: 'airbus-a350-900', 359: 'airbus-a350-900', 351: 'airbus-a350-1000', '35K': 'airbus-a350-1000', 380: 'airbus-a380', 388: 'airbus-a380',
    717: 'boeing-717', 733: 'boeing-737-classic', 734: 'boeing-737-classic', 735: 'boeing-737-classic', 736: 'boeing-737-700', 737: 'boeing-737-800',
    '73G': 'boeing-737-700', '73W': 'boeing-737-700', '73C': 'boeing-737-700', 738: 'boeing-737-800', '73H': 'boeing-737-800', 739: 'boeing-737-900', '73J': 'boeing-737-900', '73Y': 'boeing-737-900',
    '7M8': 'boeing-737-max-8', '7M9': 'boeing-737-max-9', 747: 'boeing-747', 744: 'boeing-747', 748: 'boeing-747', '74H': 'boeing-747',
    757: 'boeing-757-200', 752: 'boeing-757-200', '75W': 'boeing-757-200', 753: 'boeing-757-300', '75T': 'boeing-757-300',
    762: 'boeing-767-200er', 767: 'boeing-767-300er', 763: 'boeing-767-300er', '76W': 'boeing-767-300er', 764: 'boeing-767-400er',
    772: 'boeing-777-200er', '77L': 'boeing-777-200lr', 773: 'boeing-777-300', '77W': 'boeing-777-300er', 777: 'boeing-777-300er',
    787: 'boeing-787-9', 788: 'boeing-787-8', 789: 'boeing-787-9', '78J': 'boeing-787-10', '78X': 'boeing-787-10',
    CR1: 'bombardier-crj-100', CR2: 'bombardier-crj-200', CRJ: 'bombardier-crj-200', CR7: 'bombardier-crj-700', CR9: 'bombardier-crj-900', CRK: 'bombardier-crj1000',
    E70: 'embraer-e170', E75: 'embraer-e175', E7W: 'embraer-e175', E90: 'embraer-e190', E95: 'embraer-e195', 290: 'embraer-e190-e2', 295: 'embraer-e195-e2',
    ER3: 'embraer-erj135', ERD: 'embraer-erj140', ER4: 'embraer-erj145', ERJ: 'embraer-erj145',
    AT4: 'atr-42-72', AT5: 'atr-42-72', AT7: 'atr-42-72', AT6: 'atr-42-600', ATR: 'atr-42-600', AT76: 'atr-72-600', ATM: 'atr-72-600',
    DH1: 'de-havilland-dash-8-q100-q200', DH2: 'de-havilland-dash-8-q100-q200', DH3: 'de-havilland-dash-8-q300', DH4: 'de-havilland-dash-8-q400', DH8: 'de-havilland-dash-8-q400', DHT: 'de-havilland-dhc-6-twin-otter',
    AR8: 'avro-rj085-avroliner', AR1: 'avro-rj100-avroliner', 146: 'bae-146', 141: 'bae-146', 142: 'bae-146', 143: 'bae-146',
    BEH: 'beechcraft-1900d', CN1: 'cessna-208', C91: 'comac-c909', 919: 'comac-c919', D38: 'dornier-328',
    F50: 'fokker-f050', F70: 'fokker-f070', 100: 'fokker-f100', M80: 'mcdonnell-douglas-md-80', M82: 'mcdonnell-douglas-md-80', M83: 'mcdonnell-douglas-md-80', M87: 'mcdonnell-douglas-md-80', M88: 'mcdonnell-douglas-md-80',
    S20: 'saab-s2000', SF3: 'saab-s340', SU9: 'sukhoi-ssj-100-95', T20: 'tupolev-tu-204', T24: 'tupolev-tu-214',
  };

  function plain(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  }

  // The rules, in order. Each tests the cleaned-up name.
  const RULES = [
    // Airbus
    [/\b(a220|cs)\s*-?\s*1\d\d(?!\d)|\bbcs1\b/, 'airbus-a220-100'],
    [/\b(a220|cs)\s*-?\s*3\d\d(?!\d)|\bbcs3\b|\ba220\b/, 'airbus-a220-300'],
    [/\ba318\b/, 'airbus-a318'],
    [/\ba319\s*-?\s*neo\b|\ba19n\b/, 'airbus-a319neo'],
    [/\ba319\b/, 'airbus-a319'],
    [/\ba320\s*-?\s*neo\b|\ba20n\b/, 'airbus-a320neo'],
    [/\ba320\b/, 'airbus-a320'],
    [/\ba321\s*-?\s*(neo|lr|xlr)\b|\ba21n\b|\ba321\s*-?\s*2\d\dn(x|xlr)?\b|\ba321-?2\d\dnx/, 'airbus-a321neo'],
    [/\ba321\b/, 'airbus-a321'],
    [/\ba330\s*-?\s*8\d\d|\ba338\b/, 'airbus-a330-800neo'],
    [/\ba330\s*-?\s*9\d\d|\ba330\s*-?\s*neo\b|\ba339\b/, 'airbus-a330-900neo'],
    [/\ba330\s*-?\s*2\d\d|\ba332\b/, 'airbus-a330-200'],
    [/\ba330\b|\ba333\b/, 'airbus-a330-300'],
    [/\ba340\b|\ba34[2356]\b/, 'airbus-a340'],
    [/\ba350\s*-?\s*1000\b|\ba35k\b/, 'airbus-a350-1000'],
    [/\ba350\b|\ba359\b/, 'airbus-a350-900'],
    [/\ba380\b|\ba388\b/, 'airbus-a380'],
    // Boeing
    [/\b717\b/, 'boeing-717'],
    [/\b737\s*max\s*-?\s*8\b|\b737\s*-?\s*8\s*max\b|\b737-8\b(?!\d)|\bb38m\b|\b7m8\b/, 'boeing-737-max-8'],
    [/\b737\s*max\s*-?\s*9\b|\b737\s*-?\s*9\s*max\b|\b737-9\b(?!\d)|\bb39m\b|\b7m9\b/, 'boeing-737-max-9'],
    [/\b737\s*max\b/, null], // MAX 7 / MAX 10: no seat maps on seatmaps.com
    [/\b737\s*-?\s*[12]\d\d(?!\d)/, null], // 737-100 / -200: retired
    [/\b737\s*-?\s*[345]\d\d(?!\d)|\b737\s*classic\b/, 'boeing-737-classic'],
    [/\b737\s*-?\s*[67]\d\d(?!\d)/, 'boeing-737-700'],
    [/\b737\s*-?\s*8\d\d(?!\d)/, 'boeing-737-800'],
    [/\b737\s*-?\s*9\d\d(?!\d)/, 'boeing-737-900'],
    [/\b737\b/, 'boeing-737-800'],
    [/\b747\b/, 'boeing-747'],
    [/\b757\s*-?\s*3\d\d(?!\d)/, 'boeing-757-300'],
    [/\b757\b/, 'boeing-757-200'],
    [/\b767\s*-?\s*2\d\d/, 'boeing-767-200er'],
    [/\b767\s*-?\s*4\d\d/, 'boeing-767-400er'],
    [/\b767\b/, 'boeing-767-300er'],
    [/\b777\s*-?\s*[89]\b|\b777\s*x\b/, null], // 777X: not flying yet / no seat maps
    [/\b777\s*-?\s*2\d\d\s*lr\b|\b77l\b/, 'boeing-777-200lr'],
    [/\b777\s*-?\s*2\d\d/, 'boeing-777-200er'],
    [/\b777\s*-?\s*3\d\d\s*er\b|\b77w\b/, 'boeing-777-300er'],
    [/\b777\s*-?\s*3\d\d(?!\d)/, 'boeing-777-300'],
    [/\b777\b/, 'boeing-777-300er'],
    [/\b787\s*-?\s*10\b/, 'boeing-787-10'],
    [/\b787\s*-?\s*8\b/, 'boeing-787-8'],
    [/\b787\b/, 'boeing-787-9'],
    // Embraer
    [/\b(e|erj|emb)?\s*-?\s*190\s*-?\s*e2\b|\be2\s*-?\s*190\b|\be290\b/, 'embraer-e190-e2'],
    [/\b(e|erj|emb)?\s*-?\s*195\s*-?\s*e2\b|\be2\s*-?\s*195\b|\be295\b/, 'embraer-e195-e2'],
    [/\bembraer\b.*\b(e|erj|emb)?\s*-?\s*170\b|\be-?170\b|\berj\s*-?\s*170\b/, 'embraer-e170'],
    [/\bembraer\b.*\b(e|erj|emb)?\s*-?\s*175\b|\be-?175\b|\berj\s*-?\s*175\b/, 'embraer-e175'],
    [/\bembraer\b.*\b(e|erj|emb)?\s*-?\s*190\b|\be-?190\b|\berj\s*-?\s*190\b/, 'embraer-e190'],
    [/\bembraer\b.*\b(e|erj|emb)?\s*-?\s*195\b|\be-?195\b|\berj\s*-?\s*195\b/, 'embraer-e195'],
    [/\b(erj|rj|emb)?\s*-?\s*135\b(?=.*|$)|\be135\b/, 'embraer-erj135', /embraer|erj|\brj\s*-?\s*135|e135/],
    [/\b(erj|rj|emb)?\s*-?\s*140\b|\be140\b/, 'embraer-erj140', /embraer|erj|\brj\s*-?\s*140|e140/],
    [/\b(erj|rj|emb)?\s*-?\s*145\b|\be145\b/, 'embraer-erj145', /embraer|erj|\brj\s*-?\s*145|e145/],
    // Bombardier / Canadair regional jets
    [/\bcrj\s*-?\s*1000\b|\bcrj\s*-?\s*x\b|regional jet\s*1000\b|\bcrk\b/, 'bombardier-crj1000'],
    [/\bcrj\s*-?\s*(900|9)\b|regional jet\s*900\b|\bcr9\b/, 'bombardier-crj-900'],
    [/\bcrj\s*-?\s*(700|7|550)\b|regional jet\s*700\b|\bcr7\b/, 'bombardier-crj-700'],
    [/\bcrj\s*-?\s*(200|2)\b|regional jet\s*200\b|\bcr2\b/, 'bombardier-crj-200'],
    [/\bcrj\s*-?\s*(100|1)\b|regional jet\s*100\b|\bcr1\b/, 'bombardier-crj-100'],
    [/\bcrj\b|canadair regional jet\b/, 'bombardier-crj-200'],
    // Turboprops and others
    [/\b(dash\s*-?\s*8|dhc\s*-?\s*8|q)\s*-?\s*4\d\d(?!\d)|\bq400\b|\bdh8d\b/, 'de-havilland-dash-8-q400'],
    [/\b(dash\s*-?\s*8|dhc\s*-?\s*8|q)\s*-?\s*3\d\d(?!\d)|\bq300\b|\bdh8c\b/, 'de-havilland-dash-8-q300'],
    [/\b(dash\s*-?\s*8|dhc\s*-?\s*8|q)\s*-?\s*[12]\d\d(?!\d)|\bq[12]00\b|\bdh8[ab]\b/, 'de-havilland-dash-8-q100-q200'],
    [/\bdash\s*-?\s*8\b|\bdhc\s*-?\s*8\b/, 'de-havilland-dash-8-q400'],
    [/\bdhc\s*-?\s*6\b|twin otter/, 'de-havilland-dhc-6-twin-otter'],
    [/\batr\s*-?\s*42\s*-?\s*600\b/, 'atr-42-600'],
    [/\batr\s*-?\s*72\s*-?\s*600\b/, 'atr-72-600'],
    [/\batr\b/, 'atr-42-72'],
    [/\b(avro\s*)?rj\s*-?\s*85\b|\brj085\b/, 'avro-rj085-avroliner'],
    [/\b(avro\s*)?rj\s*-?\s*100\b|\brj1h\b/, 'avro-rj100-avroliner'],
    [/\bbae\s*-?\s*146\b|\bbae\b.*\b146\b/, 'bae-146'],
    [/\bbeech(craft)?\b.*\b1900\s*-?\s*c\b/, 'beechcraft-1900c'],
    [/\bbeech(craft)?\b.*\b1900(?!\d)/, 'beechcraft-1900d'],
    [/\bcessna\b.*\b208\b|\bcaravan\b/, 'cessna-208'],
    [/\bc\s*-?\s*919\b/, 'comac-c919'],
    [/\b(c\s*-?\s*909|arj\s*-?\s*21)\b/, 'comac-c909'],
    [/\bdornier\b.*\b328\b|\bdo\s*-?\s*328\b/, 'dornier-328'],
    [/\bfokker\b.*\b(f\s*-?\s*)?0?50\b|\bf\s*-?\s*50\b/, 'fokker-f050'],
    [/\bfokker\b.*\b(f\s*-?\s*)?0?70\b|\bf\s*-?\s*70\b/, 'fokker-f070'],
    [/\bfokker\b.*\b(f\s*-?\s*)?100\b|\bf\s*-?\s*100\b/, 'fokker-f100'],
    [/\bmd\s*-?\s*(8\d|90)\b/, 'mcdonnell-douglas-md-80'],
    [/\bsaab\b.*\bs?\s*-?\s*2000\b/, 'saab-s2000'],
    [/\bsaab\b.*\b(s|sf)?\s*-?\s*340(?!\d)/, 'saab-s340'],
    [/\b(sukhoi|superjet|ssj|rrj)\b/, 'sukhoi-ssj-100-95'],
    [/\btecnam\b|\bp2012\b/, 'tecnam-p2012'],
    [/\btu\s*-?\s*204\b/, 'tupolev-tu-204'],
    [/\btu\s*-?\s*214\b/, 'tupolev-tu-214'],
  ];

  function cleanAircraft(name) {
    return plain(name)
      .replace(/airbus\s+industrie/g, 'airbus')
      .replace(/\((?:winglets?|sharklets?|scimitar[^)]*)\)/g, ' ')
      .replace(/\b(passenger|pax|jet\s*liner|dreamliner|intercontinental|xwb|sharklets?|winglets?|series|aircraft|freighter|combi|high\s*density|hd)\b/g, ' ')
      .replace(/[_/,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // seatmaps.com aircraft page for a name ("Boeing 777-300ER", "Airbus Industrie A321", "77W"), or null.
  function aircraftSlug(name) {
    const raw = String(name || '').trim();
    if (!raw) return null;
    const code = raw.toUpperCase().replace(/\s+/g, '');
    if (/^[A-Z0-9]{3,4}$/.test(code) && Object.prototype.hasOwnProperty.call(CODES, code)) return CODES[code];
    const text = cleanAircraft(raw);
    for (const [pattern, slug, also] of RULES) {
      if (!pattern.test(text)) continue;
      if (also && !also.test(text)) continue;
      return slug;
    }
    return null;
  }

  // ---------- airlines ----------
  const STOP = new Set(['airlines', 'airline', 'airways', 'aviation', 'limited', 'ltd', 'inc', 'llc', 'co', 'company', 'corporation', 'corp', 'sa', 'de', 'cv', 'the', 'group', 'linhas', 'aereas', 'lineas', 'aerea', 'aereo', 'pte', 'pjsc', 'jsc', 'plc', 'as', 'ag', 'gmbh', 'srl', 'spa', 'intl', 'international', 'air lines']);
  function nameKey(value, keepBrackets) {
    return plain(value)
      .replace(/&/g, ' and ')
      .replace(/\([^)]*\)/g, (inside) => (keepBrackets ? ` ${inside} ` : ' '))
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((word) => word && !STOP.has(word))
      .join(' ');
  }

  const AIRLINES = DATA.airlines.map(([slug, name, aircraft]) => {
    const code = slug.split('-')[0].replace('*', '');
    const nice = name || slug.split('-').slice(1).join(' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return { slug, code, name: nice, full: nameKey(nice, true), key: nameKey(nice || slug.split('-').slice(1).join(' ')), aircraft: new Set(aircraft.map((i) => DATA.aircraft[i][0])), alt: slug.includes('*') };
  });
  const BY_CODE = new Map();
  for (const airline of AIRLINES) {
    if (!BY_CODE.has(airline.code)) BY_CODE.set(airline.code, []);
    BY_CODE.get(airline.code).push(airline);
  }
  const NAME_TO_CODE = new Map();
  for (const [name, code] of DATA.names || []) if (!NAME_TO_CODE.has(nameKey(name))) NAME_TO_CODE.set(nameKey(name), code);

  // Brands that are flown by partner airlines: the brand's seat maps are listed under the main airline.
  const BRANDS = {
    'american eagle': 'aa', 'american connection': 'aa', 'united express': 'ua', 'delta connection': 'dl', 'alaska horizon': 'qx',
    'air canada express': 'ac', 'air canada rouge': 'rv', 'aeromexico connect': '5d', 'klm cityhopper': 'wa', 'lufthansa cityline': 'lh',
    'iberia regional': 'yw', 'air nostrum': 'yw', 'ba cityflyer': 'cj', 'british airways cityflyer': 'cj', 'qantaslink': 'qlk',
    'virgin australia regional': 'ozw', 'swiss global': 'lx', 'hop': 'a5', 'air france hop': 'a5', 'brussels': 'sn', 'saudi arabian': 'sv',
    'turk hava yollari': 'tk', 'thy': 'tk', 'emirates airline': 'ek', 'el al israel': 'ly', 'royal dutch': 'kl', 'egypt air': 'ms',
    'scandinavian': 'sk', 'sas scandinavian': 'sk', 'jazz': 'qk', 'tap portugal': 'tp', 'all nippon': 'nh', 'philippine': 'pr', 'pakistan international': 'pk',
  };

  function airlinesForCode(code) {
    return BY_CODE.get(String(code || '').toLowerCase()) || [];
  }

  // The airline for an "Operated by" name (or a code), or null.
  function findAirline(value) {
    const text = String(value || '').replace(/^\s*operated\s+by\s*/i, '').replace(/^[\s/]+/, '').trim();
    if (!text) return null;
    if (/^[A-Z0-9]{2,3}\*?$/i.test(text) && airlinesForCode(text.replace('*', '')).length) return airlinesForCode(text.replace('*', ''))[0];
    // "SKYWEST DBA UNITED EXPRESS", "ENVOY AIR AS AMERICAN EAGLE", "REPUBLIC FOR UNITED EXPRESS"
    const parts = text.split(/\s+(?:dba|d\/b\/a|as|for|operating as|on behalf of)\s+|\s*\/\s*/i).filter(Boolean);
    for (const part of parts) {
      const key = nameKey(part);
      if (!key) continue;
      const full = nameKey(part, true);
      const sameFull = AIRLINES.find((airline) => airline.full === full);
      if (sameFull) return sameFull;
      const exact = AIRLINES.find((airline) => !airline.alt && airline.key === key) || AIRLINES.find((airline) => airline.key === key);
      if (exact) return exact;
      const brand = Object.keys(BRANDS).find((brandKey) => key === brandKey || key.startsWith(`${brandKey} `) || key.endsWith(` ${brandKey}`));
      if (brand) {
        const found = airlinesForCode(BRANDS[brand])[0] || AIRLINES.find((airline) => airline.slug.startsWith(`${BRANDS[brand]}-`));
        if (found) return found;
      }
      const code = NAME_TO_CODE.get(key);
      if (code && airlinesForCode(code).length) return airlinesForCode(code)[0];
      // "KLM ROYAL DUTCH" ⊇ "klm"; "QATAR AIRWAYS GROUP" ⊇ "qatar": the longest name contained in it
      const words = new Set(key.split(' '));
      const contained = AIRLINES.filter((airline) => airline.key && airline.key.split(' ').every((word) => words.has(word)))
        .sort((a, b) => b.key.length - a.key.length || Number(a.alt) - Number(b.alt))[0];
      if (contained && contained.key.length >= 3) return contained;
      // "JAZZ AVIATION" ⊆ "Jazz Air": only when exactly one airline fits
      if (key.length >= 4) {
        const wider = AIRLINES.filter((airline) => !airline.alt && key.split(' ').every((word) => airline.key.split(' ').includes(word)));
        if (wider.length === 1) return wider[0];
      }
    }
    return null;
  }

  // ---------- the airline's own pages ----------
  const OFFICIAL = official || {};
  const OFFICIAL_BY_CODE = new Map();
  for (const [code, airline] of Object.entries(OFFICIAL)) {
    for (const each of [code].concat(airline.also || [])) OFFICIAL_BY_CODE.set(each, airline);
  }
  // The airline's own page for this aircraft, or null. text: the aircraft as written (for variants).
  function officialPage(code, slug, text) {
    const airline = OFFICIAL_BY_CODE.get(String(code || '').toLowerCase());
    if (!airline || !slug) return null;
    const written = plain(text);
    for (const [aircraft, path, when] of airline.pages) {
      const list = Array.isArray(aircraft) ? aircraft : [aircraft];
      if (!list.includes(slug)) continue;
      if (when && !when.test(written)) continue;
      return { url: airline.base + path, airline: airline.name };
    }
    return null;
  }

  // "BUSINESS" -> "business class", "PREMIUM ECONOMY" -> "premium economy", unknown -> ''
  function cabinWords(value) {
    const text = String(value || '').toLowerCase();
    if (/premium/.test(text)) return 'premium economy';
    if (/first/.test(text)) return 'first class';
    if (/business|club|polaris|delta one|upper/.test(text)) return 'business class';
    if (/economy|coach|main/.test(text)) return 'economy';
    return '';
  }

  // ---------- the links for one flight ----------
  // flight: { aircraft, operatedBy, logoCode, flightNumber, cabin }
  function seatMapFor(flight) {
    const aircraftText = String((flight && flight.aircraft) || '').trim();
    if (!aircraftText) return null;
    const slug = aircraftSlug(aircraftText);
    const operatedBy = String((flight && flight.operatedBy) || '').trim();
    const marketingCode = String((flight && flight.logoCode) || '').trim() || ((/^\s*([A-Z0-9]{2})\s*\d/i.exec(String((flight && flight.flightNumber) || '')) || [])[1] || '');
    let airline = operatedBy ? findAirline(operatedBy) : null;
    if (!airline && marketingCode && !operatedBy) {
      const candidates = airlinesForCode(marketingCode);
      airline = candidates.find((a) => slug && a.aircraft.has(slug) && !a.alt) || candidates.find((a) => slug && a.aircraft.has(slug)) || candidates.find((a) => !a.alt) || candidates[0] || null;
    }
    // Who flies it: the "Operated by" airline, otherwise the airline on the ticket.
    const operatorCode = airline ? airline.code : operatedBy ? '' : marketingCode.toLowerCase();
    const aircraftName = slug ? AIRCRAFT_NAME[slug] : aircraftText;
    const operator = operatedBy.replace(/^\s*operated\s+by\s*/i, '').replace(/^[\s/]+/, '').trim();
    const own = officialPage(operatorCode, slug, aircraftText);
    const airlineName = own ? own.airline : airline ? airline.name : operator.replace(/\b\w+/g, (word) => word.charAt(0) + word.slice(1).toLowerCase());

    // First: photos of the seats (Google Images), for that airline, plane and cabin.
    const cabin = cabinWords(flight && flight.cabin);
    const plane = aircraftText.replace(/\bindustrie\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const photoQuery = [airlineName, plane, cabin, cabin ? 'seat' : 'seats'].filter(Boolean).join(' ');
    const options = [{ kind: 'photos', url: `https://www.google.com/search?udm=2&q=${encodeURIComponent(photoQuery)}`, label: `Seat photos: ${photoQuery.replace(/ seats?$/, '')} (Google Images)` }];
    if (own) options.push({ kind: 'official', url: own.url, label: `${own.airline} page: ${aircraftText.replace(/\s+/g, ' ')}` });
    if (slug && airline && airline.aircraft.has(slug)) {
      options.push({ kind: 'airline', url: `${SITE}/airlines/${airline.slug}/${slug}/`, label: `Seat map: ${airline.name} · ${aircraftName} (seatmaps.com)` });
    }
    if (slug) {
      const note = options.length === 1 && airlineName ? ` (no ${airlineName} seat map for it on seatmaps.com)` : '';
      options.push({ kind: 'aircraft', url: `${SITE}/aircraft/${slug}/`, label: `Seat maps for the ${aircraftName}, all airlines${note}` });
    }
    const query = [airlineName, slug ? aircraftName : aircraftText, 'seat map'].filter(Boolean).join(' ');
    options.push({ kind: 'search', url: `https://www.google.com/search?q=${encodeURIComponent(query)}`, label: `Search Google: ${query}` });
    return Object.assign({}, options[0], { options });
  }

  return Object.freeze({ aircraftSlug, findAirline, seatMapFor, officialPage, cleanAircraft, AIRCRAFT_NAME, CODES, OFFICIAL });
});
