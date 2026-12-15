// flightconnections.com: stops the site's pop-ups so agents land straight on the route.
// - the "Join FlightConnections / Premium" dialog it opens by itself after 90 s (with its 5 s countdown);
//   the Premium window still opens when someone clicks a Premium button on purpose
// - the "Traveling to …? Let's have a look at a place to stay!" hotels dialog after Check Prices
// - hotel-comparison tabs (ClickTripz: Booking.com, Tripadvisor, trivago…) opened behind the page.
//   Its loader (compare-static.flightconnections.com/tag.js) is blocked in fc-block-rules.json;
//   this catches any tab that still tries to open.
// Runs in the page's own world (manifest "world": "MAIN"), from document_start.
(() => {
  'use strict';
  if (window.__fleFcQuiet) return;
  window.__fleFcQuiet = true;

  const HOTEL_TAB = /clicktripz|booking\.com|tripadvisor|trivago|hotels\.com|hotelscombined|expedia|agoda|priceline/i;
  const nativeOpen = window.open;
  window.open = function open(url, ...rest) {
    if (url != null && HOTEL_TAB.test(String(url))) return null;
    return nativeOpen.call(this, url, ...rest);
  };

  const MARK = '__fle';
  function quiet() {
    // The site's 90-second timer only opens the Premium dialog while premiumShown is false.
    if (window.premiumShown === false) window.premiumShown = true;
    const premium = window.openPremium;
    if (typeof premium === 'function' && !premium[MARK]) {
      // openPremium(true) is the automatic one; a click calls openPremium() and still works.
      const wrapped = function openPremium(auto) {
        if (auto) return undefined;
        return premium.apply(this, arguments);
      };
      wrapped[MARK] = true;
      window.openPremium = wrapped;
    }
    const hotels = window.showHotelBanner;
    if (typeof hotels === 'function' && !hotels[MARK]) {
      const none = function showHotelBanner() {};
      none[MARK] = true;
      window.showHotelBanner = none;
    }
  }

  document.addEventListener('DOMContentLoaded', quiet);
  window.addEventListener('load', quiet);
  // The site's scripts can arrive late; keep checking for the first two minutes.
  let checks = 0;
  const timer = setInterval(() => {
    quiet();
    if (++checks >= 120) clearInterval(timer);
  }, 1000);
})();
