// Which cabin a booking class is on each airline, for the PQ window (trip-warn.js): letters differ between
// airlines (W is Premium Economy on BA, Economy on United; F and A are Economy on Fiji Airways).
// F First, B Business, P Premium Economy, E Economy. The marketing airline's letters count, not the operator's.
// All 58 airlines of oneworld, Star Alliance and SkyTeam, from their partners' public earning lists, read on
// 2026-12-27 (Evan's sheet "Airline booking classes"). A letter that isn't here isn't known: no warning, no guess.
// Checked on 28 Dec 2026 against the cabins Sabre writes in 300 saved quotes: CX E is Premium Economy; NH N and
// TP K were Economy on the lists and Premium Economy in Sabre, so they're left out.
(() => {
  'use strict';
  const CLASSES = {
    A3: { B: 'CDZA', E: 'YBMHKLVQSOGTUWEPJ' },
    AA: { F: 'FA', B: 'JCDIR', P: 'WP', E: 'YBMHKLVQSNOG' },
    AC: { B: 'JCDZP', P: 'EAO', E: 'YBMHKLVQSGTUW' },
    AF: { F: 'FP', B: 'JCDIZO', P: 'WAS', E: 'YBMHKLVQNGTUERX' },
    AI: { F: 'F', B: 'JCDZ', P: 'RAN', E: 'YBMHKLVQSGTUWP' },
    AM: { B: 'JCDI', E: 'YBMHKLVQNTUWER' },
    AR: { B: 'JCDI', P: 'WS', E: 'YBMHKLVQNTUERA' },
    AS: { F: 'FA', B: 'JCDI', E: 'YBMHKLVQSNOGX' },
    AT: { B: 'JCDI', E: 'YBMHKLVQSNOGTWRP' },
    AV: { B: 'JCDF', E: 'YBMHKLVQSOGTUWEAPZ' },
    AY: { B: 'JCDIR', P: 'WPET', E: 'YBMHKLVQSNOGAZ' },
    AZ: { B: 'JCDZP', P: 'EGN', E: 'YBMHLVQSTUW' },
    BA: { F: 'FA', B: 'JCDIR', P: 'WET', E: 'YBMHKLVQSNOG' },
    BR: { B: 'JCD', P: 'PTKL', E: 'YBMHQS' },
    CA: { F: 'FA', B: 'JCDZR', P: 'EG', E: 'YBMHKLVQSTUWP' },
    CI: { F: 'F', B: 'JCD', P: 'WEAU', E: 'YBMHKVQNTR' },
    CM: { B: 'JCDR', E: 'YBMHKLVQSOTUWEA' },
    CX: { F: 'FA', B: 'JCDIP', P: 'WRE', E: 'YBMHKLVQSNG' },
    DL: { F: 'F', B: 'JCDIZ', P: 'PAG', E: 'YBMHKLVQSTUWEX' },
    ET: { B: 'JCDP', E: 'YBMHKLVQSOGTUWE' },
    FJ: { B: 'JCDIZ', E: 'YBMHKLVQSNOGTWRAPF' },
    GA: { F: 'FAP', B: 'JCDI', E: 'YBMHKLVQSNT' },
    IB: { B: 'JCDIR', P: 'WET', E: 'YBMHKLVQSNOGAFZ' },
    JL: { F: 'FA', B: 'JCDIX', P: 'WPRE', E: 'YBMHKLVQSNOGZ' },
    KE: { F: 'F', B: 'JCDIZR', P: 'WPV', E: 'YBMHKLQSNGTUEA' },
    KL: { B: 'JCDIZO', P: 'WAS', E: 'YBMHKLVQNGTUERX' },
    KQ: { B: 'JCDIZ', E: 'YBMHKLVQNGTUWER' },
    LH: { F: 'FA', B: 'JCDZP', P: 'EGN', E: 'YBMHVQSTUW' },
    LO: { B: 'CDZF', P: 'PRA', E: 'YBMHKLVQSOGTUWE' },
    LX: { F: 'FA', B: 'JCDZP', P: 'EGN', E: 'YBMHVQSTUW' },
    ME: { B: 'JCDIZ', E: 'YBMHKLVQNTUR' },
    MF: { F: 'FA', B: 'JCDI', E: 'YBMHKLVQN' },
    MH: { F: 'FAP', B: 'JCDZ', E: 'YBMHKLVQSNO' },
    MS: { B: 'JCDZ', E: 'YBMHKQ' },
    MU: { F: 'F', B: 'JCDIUQ', P: 'WP', E: 'YBMHKLVSNGTERZ' },
    NH: { F: 'FA', B: 'JCDZP', P: 'EG', E: 'YBMHKLVQSTUW' },
    NZ: { B: 'JCDZ', P: 'EAOU', E: 'YBMHKLVQSGTW' },
    OS: { B: 'JCDZP', P: 'EGN', E: 'YBMHVQSOTUW' },
    OU: { B: 'CDZ', E: 'YBMHKVQSOGWAPFJ' },
    QF: { F: 'FA', B: 'JCDI', P: 'WRT', E: 'YBMHKLVQSNOGE' },
    QR: { F: 'FA', B: 'JCDIRP', E: 'YBMHKLVQSNG' },
    RJ: { B: 'JCDIZ', E: 'YBMHKLVQSNOGWP' },
    RO: { B: 'JCDIZ', E: 'YBMHKLVQSNGTUERAPF' },
    SA: { B: 'JCDZP', E: 'YBMHKLVQSGTW' },
    SK: { B: 'JCDZ', P: 'PASYB', E: 'MHKLVQNOGTUWER' },
    SN: { B: 'JCDZP', P: 'EGN', E: 'YBMHVQSOUW' },
    SQ: { F: 'FA', B: 'JCDZU', P: 'PRTSL', E: 'YBMHKVQNGWE' },
    SV: { F: 'FAP', B: 'JCDI', E: 'YBMHKLVQNGTUE' },
    TG: { F: 'FP', B: 'JCDZ', P: 'AU', E: 'YBMHKLVQSGTW' },
    TK: { B: 'JCDZK', E: 'YBMHLVQSOTEA' },
    TP: { B: 'JCDZ', E: 'YBMHLVQSGUWAP' },
    UA: { B: 'JCDZP', P: 'RAO', E: 'YBMHKLVQSNGTUWE' },
    UL: { B: 'JCDI', E: 'YBMHKLVQSNOGWERP' },
    UX: { B: 'JCDIO', P: 'F', E: 'YBMHKLVQSNGTUERAPZ' },
    VN: { B: 'JCDI', P: 'WUZ', E: 'YBMHKLQSNGTERAP' },
    VS: { B: 'JCDIZ', P: 'WSHK', E: 'YBMLVQNOTUERX' },
    WY: { F: 'FA', B: 'JCDIP', E: 'YBMHKLVQSNOGTER' },
    ZH: { B: 'JCDZR', P: 'EG', E: 'YBMHKLVQSTUWAP' },
  };
  // Inside Europe these letters are Economy on Air France and KLM.
  const IN_EUROPE = { AF: 'WSAPF', KL: 'WSA' };
  const EUROPE = new Set('AL AD AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SJ SK SM UA VA XK'.split(' '));

  // ('BA', 'I', 'US', 'GB') → 'B'; null when it isn't known
  function cabinOf(airline, letter, fromCountry, toCountry) {
    const l = String(letter || '').toUpperCase();
    const table = CLASSES[String(airline || '').toUpperCase()];
    if (!table || !/^[A-Z]$/.test(l)) return null;
    const europe = IN_EUROPE[String(airline).toUpperCase()];
    if (europe && europe.includes(l) && EUROPE.has(fromCountry) && EUROPE.has(toCountry)) return 'E';
    return ['F', 'B', 'P', 'E'].find((cabin) => (table[cabin] || '').includes(l)) || null;
  }

  const api = { cabinOf, CLASSES, IN_EUROPE };
  globalThis.FlyRbd = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
