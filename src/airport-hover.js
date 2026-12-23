(function airportHover(root, factory) {
  'use strict';

  const api = factory();
  const isCommonJs = typeof module === 'object' && module !== null && module.exports;
  if (isCommonJs) {
    module.exports = api;
  } else if (root && root.document && root.location) {
    api.start(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createApi() {
  'use strict';

  // Hovering an airport code in Request Details (e.g. "CDG") shows a small
  // tooltip like the browser's own: "Paris, France". Clicking the code says the city
  // aloud ("Nice" the way it's really said), while "Read aloud" is on in the FLE menu;
  // with it off, clicking copies the city ("Copied: Paris" shows for a moment).
  // The CRM's text is never changed; the code under the pointer is found by measuring the text.
  const SCOPE_SELECTOR = '.request-route';
  const FALLBACK_SCOPE_SELECTOR = '.request-details-card, .request-details';
  const TIP_ATTR = 'data-flx-airport-tip';
  const SHOW_DELAY_MS = 350;
  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const STARTED_KEY = '__flyAirportHoverV1__';
  const CODE_PATTERN = /\b[A-Z]{3}\b/g;
  const CLICKABLE_ATTR = 'data-flx-airport-clickable';
  const COPIED_MS = 1500; // how long the pop-up says "Copied" (or shows the speaker)

  // How to say names an American voice gets wrong, keyed by "city|country" (city without
  // accents, lower case). Anything not here is read as written.
  const SAY = Object.freeze({
    "a coruna|ES": "Ah Ko-roon-yah",
    "aalborg|DK": "Oll-borg",
    "aarhus|DK": "Or-hoos",
    "aguadilla|PR": "Ah-gwah-dee-yah",
    "ajaccio|FR": "Ah-jah-cho",
    "alesund|NO": "Oh-leh-soon",
    "alghero|IT": "Al-gair-oh",
    "antalya|TR": "An-tahl-yah",
    "asuncion|PY": "Ah-soon-see-own",
    "avignon|FR": "Ah-veen-yon",
    "baku|AZ": "Bah-koo",
    "beijing|CN": "Bay-jing",
    "beziers|FR": "Bez-yay",
    "bodo|NO": "Boo-duh",
    "bogota|CO": "Boh-goh-tah",
    "boise|US": "Boy-see",
    "bologna|IT": "Bo-lone-yah",
    "bordeaux|FR": "Bor-doh",
    "bozeman|US": "Boze-man",
    "brindisi|IT": "Brin-dee-zee",
    "brisbane|AU": "Briz-bun",
    "brno|CZ": "Burr-no",
    "butte|US": "Byoot",
    "caen|FR": "Kahn",
    "cagliari|IT": "Kahl-yah-ree",
    "cairns|AU": "Cans",
    "canberra|AU": "Can-bruh",
    "cancun|MX": "Can-coon",
    "cannes|FR": "Kahn",
    "cartagena|CO": "Car-tah-hay-nah",
    "castries|LC": "Kass-treez",
    "cebu|PH": "Seh-boo",
    "chambery|FR": "Shom-bay-ree",
    "champaign|US": "Sham-pain",
    "chania|GR": "Hahn-yah",
    "charleroi|BE": "Shar-luh-wah",
    "charlotte amalie|VI": "Shar-lot Ah-mahl-yah",
    "cheyenne|US": "Shy-an",
    "chiang mai|TH": "Jee-ahng My",
    "chico|US": "Chee-ko",
    "chihuahua|MX": "Chee-wah-wah",
    "chios|GR": "Hee-os",
    "chisinau|MD": "Kee-shee-now",
    "chongqing|CN": "Chong-ching",
    "ciudad juarez|MX": "See-oo-dahd Hwah-rez",
    "clermont-ferrand|FR": "Clair-mon Fair-rahn",
    "cluj-napoca|RO": "Kloozh Nah-po-kah",
    "coeur d'alene|US": "Core dah-Lane",
    "culiacan|MX": "Koo-lee-ah-kahn",
    "cuneo|IT": "Koo-neh-oh",
    "cuzco|PE": "Koos-koh",
    "des moines|US": "Duh Moyn",
    "djerba|TN": "Jer-bah",
    "doha|QA": "Doe-hah",
    "dubuque|US": "Duh-byook",
    "dusseldorf|DE": "Dussel-dorf",
    "edinburgh|GB": "Edin-bruh",
    "eindhoven|NL": "Ind-hoe-ven",
    "fes|MA": "Fez",
    "fort-de-france|MQ": "For-duh-Frahns",
    "friedrichshafen|DE": "Free-drix-hah-fen",
    "funchal|PT": "Foon-shahl",
    "gatineau|CA": "Gat-in-oh",
    "gdansk|PL": "Guh-dahnsk",
    "gillette|US": "Jih-let",
    "girona|ES": "Hee-roh-nah",
    "graz|AT": "Grahts",
    "guangzhou|CN": "Gwahng-joe",
    "guayaquil|EC": "Gwai-ah-keel",
    "hangzhou|CN": "Hahng-joe",
    "hermosillo|MX": "Air-moh-see-yoh",
    "hilo|US": "Hee-low",
    "huatulco|MX": "Wah-tool-koh",
    "hurghada|EG": "Hur-gah-dah",
    "hyeres|FR": "Ee-yair",
    "iasi|RO": "Yahsh",
    "ioannina|GR": "Yah-nee-nah",
    "iqaluit|CA": "Ee-kah-loo-it",
    "islay|GB": "Eye-lah",
    "islip|US": "Eye-slip",
    "izmir|TR": "Iz-meer",
    "jeju|KR": "Jeh-joo",
    "kaohsiung|TW": "Gow-shyoong",
    "katowice|PL": "Kah-toh-vee-tseh",
    "kauai|US": "Kow-eye",
    "kayseri|TR": "Kai-seh-ree",
    "kelowna|CA": "Keh-loh-nah",
    "klamath falls|US": "Klam-ath Falls",
    "ko samui|TH": "Koh Sah-moo-ee",
    "kona|US": "Koh-nah",
    "kosice|SK": "Ko-shee-tseh",
    "krakow|PL": "Krah-koof",
    "kyiv|UA": "Keev",
    "lagos|NG": "Lay-goss",
    "lamezia|IT": "Lah-meh-tsee-ah",
    "lanai|US": "Lah-nye",
    "leipzig|DE": "Lipe-tsig",
    "leon|ES": "Lay-own",
    "leon|MX": "Lay-own",
    "liege|BE": "Lee-ezh",
    "lille|FR": "Leel",
    "limoges|FR": "Lee-mozh",
    "linz|AT": "Lints",
    "ljubljana|SI": "Loob-lee-ah-nah",
    "lodz|PL": "Woodge",
    "logrono|ES": "Lo-gron-yo",
    "louisville|US": "Loo-ee-vul",
    "lviv|UA": "Luh-veev",
    "lyon|FR": "Lee-own",
    "maastricht|NL": "Mah-strikt",
    "macau|MO": "Mah-cow",
    "male|MV": "Mah-leh",
    "malmo|SE": "Mahl-muh",
    "managua|NI": "Mah-nah-gwah",
    "marrakech|MA": "Mar-ah-kesh",
    "marseille|FR": "Mar-say",
    "mazatlan|MX": "Mah-zat-lahn",
    "medellin|CO": "Meh-deh-yeen",
    "melbourne|AU": "Mel-bun",
    "merida|MX": "Meh-ree-dah",
    "metz|FR": "Mess",
    "minot|US": "My-not",
    "missoula|US": "Mih-zoo-lah",
    "montpellier|FR": "Mon-pell-yay",
    "montreal|CA": "Mun-tree-all",
    "mulhouse|FR": "Moo-looz",
    "munster|DE": "Moon-ster",
    "mytilini|GR": "Mee-tee-lee-nee",
    "nadi|FJ": "Nahn-dee",
    "nanaimo|CA": "Nuh-nye-moh",
    "nantes|FR": "Nahnt",
    "nassau|BS": "Nass-aw",
    "nevsehir|TR": "Nev-sheh-heer",
    "nice|FR": "Neece",
    "nimes|FR": "Neem",
    "norwich|GB": "Nor-ritch",
    "noumea|NC": "Noo-may-ah",
    "oaxaca|MX": "Wah-hah-kah",
    "oranjestad|AW": "Oh-rahn-yeh-staht",
    "paducah|US": "Puh-doo-kah",
    "papeete|PF": "Pah-pay-eh-tay",
    "pau|FR": "Poe",
    "perpignan|FR": "Per-peen-yahn",
    "perugia|IT": "Peh-roo-jah",
    "phnom penh|KH": "Puh-nom Pen",
    "phuket|TH": "Poo-ket",
    "pierre|US": "Peer",
    "pointe-a-pitre|GP": "Pwant-ah-Peet",
    "ponce|PR": "Pohn-seh",
    "port-au-prince|HT": "Port-oh-Prance",
    "poughkeepsie|US": "Puh-kip-see",
    "poznan|PL": "Poz-nahn",
    "puerto vallarta|MX": "Pwair-toh Vah-yar-tah",
    "qingdao|CN": "Ching-dow",
    "quebec|CA": "Kweh-bek",
    "queretaro|MX": "Keh-reh-tah-roh",
    "quito|EC": "Kee-toh",
    "reggio calabria|IT": "Red-joe Ka-lah-bree-ah",
    "regina|CA": "Reh-jai-nah",
    "rennes|FR": "Ren",
    "reus|ES": "Reh-oos",
    "reykjavik|IS": "Rake-yah-vik",
    "rimini|IT": "Ree-mee-nee",
    "riyadh|SA": "Ree-yahd",
    "roatan|HN": "Roh-ah-tahn",
    "rouen|FR": "Roo-ahn",
    "rzeszow|PL": "Zheh-shoof",
    "saarbruecken|DE": "Zar-brook-en",
    "san jose del cabo|MX": "San Ho-zay del Kah-bo",
    "san jose|CR": "San Ho-zay",
    "san juan|PR": "San Hwahn",
    "san luis obispo|US": "San Loo-iss Oh-bis-po",
    "sao paulo|BR": "Sow Pow-loh",
    "seoul|KR": "Sole",
    "sharm el sheikh|EG": "Sharm el Shake",
    "shenzhen|CN": "Shun-jun",
    "siem reap|KH": "See-em Ree-ap",
    "sion|CH": "See-on",
    "sioux city|US": "Soo City",
    "sioux falls|US": "Soo Falls",
    "spokane|US": "Spoh-can",
    "strasbourg|FR": "Strahs-boorg",
    "szczecin|PL": "Shcheh-cheen",
    "taipei|TW": "Tie-pay",
    "tarbes|FR": "Tarb",
    "tbilisi|GE": "Tuh-bee-lee-see",
    "tegucigalpa|HN": "Teh-goo-see-gahl-pah",
    "tijuana|MX": "Tee-hwah-nah",
    "timisoara|RO": "Tee-mee-shwah-rah",
    "toulouse|FR": "Too-looz",
    "tours|FR": "Toor",
    "trapani|IT": "Trah-pah-nee",
    "trieste|IT": "Tree-est",
    "tromso|NO": "Trom-suh",
    "tucson|US": "Too-sahn",
    "tuxtla gutierrez|MX": "Toost-lah Goo-tee-air-rez",
    "valdez|US": "Val-deez",
    "wenatchee|US": "Weh-natch-ee",
    "wilkes-barre|US": "Wilks-Berry",
    "willemstad|CW": "Vil-em-staht",
    "windhoek|NA": "Vint-hook",
    "worcester|US": "Wuss-ter",
    "wroclaw|PL": "Vrots-wahf",
    "xi'an|CN": "Shee-ahn",
    "xiamen|CN": "Shah-mun",
    "yakima|US": "Yak-ih-mah",
    "yerevan|AM": "Yeh-reh-vahn",
    "yogyakarta|ID": "Jog-jah-kar-tah",
    "zakynthos|GR": "Zah-kin-thos",
    "zihuatanejo|MX": "See-wah-tah-neh-ho"
  });

  function fold(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u2019/g, "'").toLowerCase().trim();
  }

  // What the voice should read for a code: the city, respelled when it's on the list.
  function sayable(data, code) {
    const entry = data && Object.prototype.hasOwnProperty.call(data, code) ? data[code] : null;
    if (!entry) return null;
    return SAY[`${fold(entry[0])}|${entry[1]}`] || entry[0];
  }

  // Shorter names than the standard ones for a few places.
  const COUNTRY_OVERRIDES = Object.freeze({
    HK: 'Hong Kong',
    MO: 'Macau',
    PS: 'Palestine',
    CI: 'Côte d’Ivoire',
    CD: 'DR Congo',
    CG: 'Republic of the Congo',
    MM: 'Myanmar',
    MK: 'North Macedonia',
    BA: 'Bosnia and Herzegovina',
    TL: 'Timor-Leste',
  });

  let regionNames = null;
  function countryName(code) {
    if (COUNTRY_OVERRIDES[code]) return COUNTRY_OVERRIDES[code];
    try {
      regionNames = regionNames || new Intl.DisplayNames(['en'], { type: 'region' });
      return regionNames.of(code) || code;
    } catch (_error) {
      return code;
    }
  }

  // Just the city ("New York"), which is what gets copied.
  function cityOf(data, code) {
    const entry = data && Object.prototype.hasOwnProperty.call(data, code) ? data[code] : null;
    return entry ? entry[0] : null;
  }

  function describe(data, code) {
    const entry = data && Object.prototype.hasOwnProperty.call(data, code) ? data[code] : null;
    if (!entry) return null;
    const [city, countryCode] = entry;
    const country = countryName(countryCode);
    return !country || city === country ? city : `${city}, ${country}`;
  }

  // Which known airport code (if any) is under the point (x, y) inside scope.
  function codeAtPoint(documentObject, scope, x, y, data) {
    const walker = documentObject.createTreeWalker(scope, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue || '';
      CODE_PATTERN.lastIndex = 0;
      let match;
      while ((match = CODE_PATTERN.exec(text)) !== null) {
        const code = match[0];
        if (!data[code]) continue;
        const range = documentObject.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + 3);
        for (const rect of range.getClientRects()) {
          if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) {
            return code;
          }
        }
      }
    }
    return null;
  }

  function start(root) {
    (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('airport-hover'); // fle-selfcheck.js
    if (!root || !root.document || root[STARTED_KEY]) return null;
    root[STARTED_KEY] = true;

    const documentObject = root.document;
    let tip = null;
    let currentCode = null;
    let showTimer = null;
    let frame = null;
    let lastEvent = null;
    let copiedTimer = null;
    let pointerScope = null;

    function data() {
      return root.FlyAirports || null;
    }

    function ensureTip() {
      if (tip && tip.isConnected) return tip;
      tip = documentObject.createElement('div');
      tip.setAttribute(TIP_ATTR, 'v1');
      tip.setAttribute('role', 'tooltip');
      documentObject.body.appendChild(tip);
      return tip;
    }

    function hide() {
      if (showTimer !== null) {
        root.clearTimeout(showTimer);
        showTimer = null;
      }
      if (copiedTimer !== null) {
        root.clearTimeout(copiedTimer);
        copiedTimer = null;
      }
      currentCode = null;
      if (tip) tip.style.display = 'none';
    }

    function show(code, x, y) {
      const text = describe(data(), code);
      if (text) showText(text, x, y);
    }

    function showText(text, x, y) {
      const element = ensureTip();
      element.textContent = text;
      element.style.display = 'block';
      element.style.left = '0px';
      element.style.top = '0px';

      // Below and slightly right of the pointer, kept inside the window.
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      let left = x + 10;
      let top = y + 20;
      if (left + width > root.innerWidth - 4) left = Math.max(4, root.innerWidth - width - 4);
      if (top + height > root.innerHeight - 4) top = Math.max(4, y - height - 8);
      element.style.left = `${Math.round(left)}px`;
      element.style.top = `${Math.round(top)}px`;
    }

    function check() {
      frame = null;
      const event = lastEvent;
      if (!event || !LEAD_PATH.test(root.location.pathname)) {
        hide();
        return;
      }

      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      const scope =
        (target && target.closest(SCOPE_SELECTOR)) ||
        (target && target.closest(FALLBACK_SCOPE_SELECTOR) ? target : null);
      const airports = data();
      const code = scope && airports
        ? codeAtPoint(documentObject, scope, event.clientX, event.clientY, airports)
        : null;

      setPointer(code ? scope : null);
      if (code === currentCode) return; // same code: leave the tip where it is
      hide();
      if (!code) return;

      currentCode = code;
      const { clientX, clientY } = event;
      showTimer = root.setTimeout(() => {
        showTimer = null;
        if (currentCode === code) show(code, clientX, clientY);
      }, SHOW_DELAY_MS);
    }

    function setPointer(scope) {
      if (pointerScope === scope) return;
      if (pointerScope) pointerScope.removeAttribute(CLICKABLE_ATTR);
      pointerScope = scope;
      if (scope) scope.setAttribute(CLICKABLE_ATTR, '');
    }

    function copyText(text) {
      const fallback = () => {
        const area = documentObject.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        documentObject.body.appendChild(area);
        area.select();
        let ok = false;
        try {
          ok = documentObject.execCommand('copy');
        } catch (_error) {
          ok = false;
        }
        area.remove();
        return ok;
      };
      const clipboard = root.navigator && root.navigator.clipboard;
      if (clipboard && typeof clipboard.writeText === 'function') {
        return clipboard.writeText(text).then(() => true, () => fallback());
      }
      return Promise.resolve(fallback());
    }

    // "Read aloud" in the FLE menu (on unless turned off).
    function readAloudOn() {
      const features = root.FlFeatures;
      return !features || typeof features.on !== 'function' || features.on('readAloud');
    }

    function pickVoice(synth) {
      const voices = synth.getVoices ? synth.getVoices() : [];
      const english = voices.filter((voice) => /^en[-_]/i.test(voice.lang));
      return (
        english.find((voice) => /^en[-_]US$/i.test(voice.lang) && /samantha|ava|google us english|natural|premium|enhanced/i.test(voice.name)) ||
        english.find((voice) => /^en[-_]US$/i.test(voice.lang)) ||
        english[0] ||
        null
      );
    }

    // Says the text (a new click cuts off the one before). False when the browser can't speak.
    function speak(text) {
      const synth = root.speechSynthesis;
      if (!synth || typeof root.SpeechSynthesisUtterance !== 'function' || !text) return false;
      synth.cancel();
      const utterance = new root.SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.9;
      const voice = pickVoice(synth);
      if (voice) utterance.voice = voice;
      synth.speak(utterance);
      return true;
    }

    // Clicking a code says the city ("Read aloud" on) or copies just the city ("New York") and says so in the pop-up.
    function onClick(event) {
      if (event.button !== 0 || !LEAD_PATH.test(root.location.pathname)) return;
      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      const scope =
        (target && target.closest(SCOPE_SELECTOR)) ||
        (target && target.closest(FALLBACK_SCOPE_SELECTOR) ? target : null);
      const airports = data();
      const code = scope && airports
        ? codeAtPoint(documentObject, scope, event.clientX, event.clientY, airports)
        : null;
      if (!code) return;
      const selection = root.getSelection && root.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim().length > 3) return; // selecting text
      const text = describe(airports, code);
      if (!text) return;
      const city = cityOf(airports, code) || text;

      const { clientX, clientY } = event;
      if (readAloudOn() && speak(sayable(airports, code) || city)) {
        hide();
        currentCode = code; // keep it shown while the pointer stays on this code
        showText(`\uD83D\uDD0A ${city}`, clientX, clientY);
        copiedTimer = root.setTimeout(() => {
          copiedTimer = null;
          if (currentCode === code && tip && tip.style.display !== 'none') showText(text, clientX, clientY);
        }, COPIED_MS);
        return;
      }
      copyText(city).then((ok) => {
        hide();
        currentCode = code; // keep it shown while the pointer stays on this code
        showText(ok ? `Copied: ${city}` : text, clientX, clientY);
        copiedTimer = root.setTimeout(() => {
          copiedTimer = null;
          if (currentCode === code && tip && tip.style.display !== 'none') showText(text, clientX, clientY);
        }, COPIED_MS);
      });
    }

    function onMove(event) {
      lastEvent = event;
      if (frame === null) frame = root.requestAnimationFrame(check);
    }

    documentObject.addEventListener('mousemove', onMove, { capture: true, passive: true });
    documentObject.addEventListener('mousedown', hide, true);
    documentObject.addEventListener('click', onClick, true);
    documentObject.addEventListener('keydown', hide, true);
    documentObject.addEventListener('mouseleave', hide, true);
    root.addEventListener('scroll', hide, true);
    root.addEventListener('blur', hide);
    return { hide };
  }

  return Object.freeze({ describe, codeAtPoint, countryName, sayable, start });
});
