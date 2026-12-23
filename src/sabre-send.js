// Sabre Red Web (srw.sabre.com): "Send to…" under a *IA that's followed by its VI*. Type the lead's
// link or ID; FLE goes to that lead in the CRM (switches to it, or opens it), presses Add PQ and fills
// *IA and *VI with the whole Sabre responses, and Pub Price with the WPNC per-adult total when a WPNC
// follows (pq-send.js does the CRM part; background.js carries it across). Nothing is saved for you.
// A VI* only counts for a *IA when it lists the same flights (so an older VI* isn't mixed in).
// Works in any PCC: FLE only reads what's on the screen.
(() => {
  'use strict';
  if (window.top !== window || globalThis.FlySabreSend) return;
  globalThis.FlySabreSend = true;
  (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('sabre-send'); // fle-selfcheck.js
  const MARK = 'data-flx-send';
  const BOX = 'flx-sabre-send';

  const command = (line) => String(line.getAttribute('data-clipboard-text') || line.textContent || '').replace(/«\s*$/, '').trim().toUpperCase();
  const isIA = (cmd) => /^\*IA$/.test(cmd);
  const isVI = (cmd) => /^VI\*/.test(cmd);
  const isWP = (cmd) => /^WP/.test(cmd);

  // The text response right after a request line (its sibling), as Sabre shows it, line by line.
  function responseOf(request) {
    let el = request.nextElementSibling;
    while (el && !el.classList.contains('dn-response-line')) {
      if (el.classList.contains('dn-request-line')) return null;
      el = el.nextElementSibling;
    }
    return el;
  }
  function textLines(response) {
    const lines = [...response.querySelectorAll('.dn-line.text-line')].map((l) => l.textContent.replace(/\s+$/, ''));
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
    return lines;
  }
  // Flights for matching *IA with VI*: "EK220" in both.
  // A codeshare shows a * between airline and number (VI*: "DL*8697", operated by another airline).
  const iaFlights = (lines) => lines.map((l) => /^\s*\d+\s+([A-Z0-9]{2})\*?\s*(\d{1,4})[A-Z]\b/.exec(l)).filter(Boolean).map((m) => `${m[1]}${Number(m[2])}`);
  const viFlights = (lines) => lines.map((l) => /^\s*\d+\s+([A-Z0-9]{2})\*?\s*(\d{1,4})\s+\d{1,2}[A-Z]{3}\b/.exec(l)).filter(Boolean).map((m) => `${m[1]}${Number(m[2])}`);
  // WPNC: the per-passenger total of the adult line (else the first line), e.g. USD6191.39 → 6191.39.
  function wpncPrice(response) {
    const cells = [...response.querySelectorAll('td.amount-cell.total')];
    const adult = cells.find((td) => /^ADT|^ADULT/i.test((td.nextElementSibling && td.nextElementSibling.textContent || '').trim())) || cells[0];
    const text = adult ? adult.textContent : ((/Total:\s*[A-Z]{0,3}\s*([\d,]+\.\d{2})/i.exec(response.textContent) || [])[1] || '');
    const value = Number(String(text).replace(/[^\d.]/g, ''));
    return Number.isFinite(value) && value > 1 ? Math.round(value * 100) / 100 : null;
  }

  // *IA → VI* pairs on screen (+ the first WPNC after the VI*, before the next *IA / VI*).
  function pairs() {
    const requests = [...document.querySelectorAll('.dn-request-line')];
    const out = [];
    let ia = null;
    requests.forEach((request, i) => {
      const cmd = command(request);
      if (isIA(cmd)) {
        const response = responseOf(request);
        const lines = response ? textLines(response) : [];
        ia = lines.length && iaFlights(lines).length ? { lines, flights: iaFlights(lines) } : null;
        return;
      }
      if (!isVI(cmd) || !ia) return;
      const response = responseOf(request);
      const lines = response ? textLines(response) : [];
      if (!lines.length || viFlights(lines).join() !== ia.flights.join()) return;
      let pub = null;
      for (const later of requests.slice(i + 1)) {
        const next = command(later);
        if (isIA(next) || isVI(next)) break;
        if (isWP(next)) {
          const priced = responseOf(later);
          pub = priced ? wpncPrice(priced) : null;
          break;
        }
      }
      out.push({ response, ia: ia.lines.join('\n'), vi: lines.join('\n'), pub });
      ia = null;
    });
    return out;
  }

  const leadIdOf = (text) => {
    const value = String(text || '').trim();
    const link = /crm\.flyluxury\.com\/leads\/(\d{4,12})\b/i.exec(value);
    if (link) return link[1];
    return /^\d{4,12}$/.test(value) ? value : null;
  };

  function style() {
    if (document.getElementById(`${BOX}-style`)) return;
    const css = document.createElement('style');
    css.id = `${BOX}-style`;
    css.textContent = `
      .${BOX}{display:flex;justify-content:flex-end;align-items:center;gap:6px;margin:4px 8px 6px;font:500 13px/1.2 Arial,Helvetica,sans-serif}
      .${BOX} button{all:unset;cursor:pointer;padding:5px 12px;border-radius:999px;background:#335b4e;color:#fff;font-weight:700}
      .${BOX} button.x{background:transparent;color:#5b6670;padding:5px 7px}
      .${BOX} input{all:unset;box-sizing:border-box;width:250px;padding:5px 9px;border:1px solid #9fb3aa;border-radius:6px;background:#fff;color:#1f2329;font:13px Arial,Helvetica,sans-serif}
      .${BOX} .note{color:#5b6670}
      .${BOX} .note.bad{color:#b3261e}`;
    document.documentElement.append(css);
  }

  function addButton(pair) {
    if (pair.response.querySelector(`.${BOX}`)) return;
    style();
    const box = document.createElement('div');
    box.className = BOX;
    box.setAttribute(MARK, '1');
    // Sabre's own keys (it sends typing to its command line) must not take what's typed here.
    for (const type of ['keydown', 'keypress', 'keyup', 'input', 'paste', 'copy', 'mousedown', 'click']) box.addEventListener(type, (e) => e.stopPropagation());
    const start = document.createElement('button');
    start.type = 'button';
    start.textContent = 'Send to…';
    start.title = 'Add this *IA and VI* as a new PQ on a lead (with the WPNC total as Pub Price, if you price it before sending)';
    box.append(start);
    start.addEventListener('click', () => {
      box.replaceChildren();
      const input = document.createElement('input');
      input.placeholder = 'Lead link or ID';
      input.setAttribute('aria-label', 'Lead link or ID');
      const send = document.createElement('button');
      send.type = 'button';
      send.textContent = 'Send';
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'x';
      close.textContent = '✕';
      close.title = 'Cancel';
      const note = document.createElement('span');
      note.className = 'note';
      const go = () => {
        // Read the screen again now: a WPNC typed after the button appeared still gives the Pub Price.
        const now = pairs().find((p) => p.response === pair.response) || pair;
        const leadId = leadIdOf(input.value);
        if (!leadId) {
          note.className = 'note bad';
          note.textContent = 'Paste the lead’s link or its ID';
          input.focus();
          return;
        }
        send.disabled = true;
        note.className = 'note';
        note.textContent = `Opening lead ${leadId}…`;
        try {
          chrome.runtime.sendMessage({ type: 'flx-send-pq', leadId, ia: now.ia, vi: now.vi, pub: now.pub }, (reply) => {
            void chrome.runtime.lastError;
            send.disabled = false;
            if (reply && reply.ok) {
              note.textContent = `Sent to lead ${leadId}${now.pub ? ` · Pub Price ${now.pub}` : ''}`;
              return;
            }
            note.className = 'note bad';
            note.textContent = 'Couldn’t reach FLE. Reload this page and try again.';
          });
        } catch (_error) {
          note.className = 'note bad';
          note.textContent = 'FLE was updated. Reload this page and try again.';
        }
      };
      send.addEventListener('click', go);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') go();
        if (e.key === 'Escape') close.click();
      });
      close.addEventListener('click', () => {
        box.remove();
        addButton(pair);
      });
      box.append(note, input, send, close);
      setTimeout(() => input.focus(), 0);
    });
    pair.response.append(box);
  }

  let timer = 0;
  function scan() {
    timer = 0;
    for (const pair of pairs()) addButton(pair);
  }
  new MutationObserver(() => {
    if (!timer) timer = setTimeout(scan, 400);
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan();
})();
