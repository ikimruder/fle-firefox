// Runs in Kayak's own page (MAIN world) from document start. Kayak loads its
// results as JSON ("poll" requests); this keeps a copy of the flight details so
// the *I / VI* buttons can read airline codes, flight numbers, times and cabins.
(() => {
  'use strict';
  if (window.__flxGdsKayak) return;
  window.__flxGdsKayak = true;

  const POLL = /\/i\/api\/search\/dynamic\/flights\/poll/;
  const results = new Map();
  const segments = Object.create(null);
  const airlines = Object.create(null);

  function ingest(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      return;
    }
    if (!data || typeof data !== 'object') return;
    Object.assign(segments, data.segments || {});
    for (const [code, info] of Object.entries(data.airlines || {})) {
      airlines[code] = (info && info.name) || code;
    }
    const legs = data.legs || {};
    for (const result of data.results || []) {
      if (!result || !result.resultId || !Array.isArray(result.legs)) continue;
      const option = (result.bookingOptions || [])[0] || {};
      const cabins = {};
      const food = {};
      for (const legFaring of option.legFarings || []) {
        for (const faring of legFaring.segmentFarings || []) {
          cabins[faring.segmentId] = faring.cabinDisplay || faring.cabinCode || '';
          const meal = (faring.segmentQualityItems || []).find((item) => item.icon === 'FOOD');
          if (meal) food[faring.segmentId] = meal.msg;
        }
      }
      results.set(result.resultId, {
        legs: result.legs.map((leg) => ({
          segments: ((leg.segments && leg.segments.length ? leg.segments : (legs[leg.id] || {}).segments) || []).map(
            (segment) => ({ id: segment.id }),
          ),
        })),
        cabins,
        food,
      });
    }
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = function flxFetch(input, init) {
      const promise = originalFetch.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : input && input.url;
        if (POLL.test(String(url))) {
          promise.then((response) => response.clone().text().then(ingest)).catch(() => {});
        }
      } catch (error) {
        // never break Kayak
      }
      return promise;
    };
  }

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function flxOpen(method, url) {
    this.__flxGdsPoll = POLL.test(String(url));
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function flxSend() {
    if (this.__flxGdsPoll) {
      this.addEventListener('load', () => {
        try {
          if (this.responseType === '' || this.responseType === 'text') ingest(this.responseText);
          else if (this.responseType === 'json') ingest(JSON.stringify(this.response));
        } catch (error) {
          // ignore
        }
      });
    }
    return send.apply(this, arguments);
  };

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (event.source !== window || !msg || msg.source !== 'flx-gds' || msg.type !== 'kayak-get') return;
    const result = results.get(msg.resultId);
    let payload = null;
    if (result) {
      const picked = {};
      for (const leg of result.legs) {
        for (const ref of leg.segments) picked[ref.id] = segments[ref.id];
      }
      payload = { result, segments: picked, airlines: Object.assign({}, airlines) };
    }
    window.postMessage({ source: 'flx-gds-main', type: 'kayak-data', id: msg.id, payload, known: results.size }, '*');
  });
})();
