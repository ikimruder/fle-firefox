// "Prices in $" (a switch in the FLE menu, off until someone turns it on; the browser then asks for access to
// all sites): a small $ next to prices in another currency, on any site. Hovering over it says "Around $3,940".
//  - Everything is read and worked out on this computer. Only the day's rates come from the internet
//    (background.js, one list for all currencies), so nothing about the page or the price leaves it.
//  - The page's own text is never changed or split: the $ is a separate little element after it, without a
//    width of its own where it can, so the page doesn't shift.
//  - It would rather say nothing than something wrong: a price needs its currency right next to it or in the
//    same small block. "¥" can be yen or yuan: the site decides, and if it doesn't, both are shown.
(function attachUsd(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else if (typeof document !== 'undefined' && !root.FleUsd) {
    root.FleUsd = api;
    api.start(root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createUsd() {
  'use strict';

  const SYMBOLS = {
    'HK$': 'HKD', 'NT$': 'TWD', 'NZ$': 'NZD', 'CA$': 'CAD', 'C$': 'CAD', 'AU$': 'AUD', 'A$': 'AUD', 'SG$': 'SGD', 'S$': 'SGD', 'MX$': 'MXN', 'R$': 'BRL',
    'CN¥': 'CNY', 'JP¥': 'JPY', 'RMB': 'CNY', '€': 'EUR', '£': 'GBP', '₩': 'KRW', '￦': 'KRW', '₹': 'INR', '฿': 'THB', 'บาท': 'THB', '₫': 'VND', '₱': 'PHP', '₺': 'TRY', '₪': 'ILS',
    '₴': 'UAH', '₦': 'NGN', '₽': 'RUB', '₸': 'KZT', '₾': 'GEL', '₡': 'CRC', '₲': 'PYG', '₵': 'GHS', '៛': 'KHR', '₮': 'MNT', 'zł': 'PLN', 'Kč': 'CZK', '円': 'JPY', '元': 'CNY', '원': 'KRW',
    'Rp': 'IDR', 'RM': 'MYR', 'E£': 'EGP', 'ج.م': 'EGP', 'د.إ': 'AED', 'ر.س': 'SAR', '¥': 'YEN?', '￥': 'YEN?', 'Rs.': 'RUPEE?', 'Rs': 'RUPEE?', 'kr.': 'KR?', 'kr': 'KR?',
  };
  const CODES = ('AED AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CHF CLP CNH CNY COP CRC CVE CZK DJF DKK DOP DZD EGP ETB EUR FJD GBP GEL GHS GMD GNF GTQ GYD HKD HNL HTG HUF ' +
    'IDR ILS INR IQD ISK JMD JOD JPY KES KGS KHR KMF KRW KWD KYD KZT LAK LBP LKR LSL LYD MAD MDL MGA MKD MMK MNT MOP MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF ' +
    'SAR SCR SEK SGD SRD SZL THB TJS TMT TND TRY TTD TWD TZS UAH UGX UYU UZS VND VUV WST XAF XCD XOF XPF YER ZAR ZMW').split(' ');
  // Also words or airports: only with a proper price after them ("MAD 1,240.00", not "MAD 737").
  const WORDLIKE = new Set(['MAD', 'TRY', 'PEN', 'COP', 'GEL', 'RON', 'BOB', 'DOP', 'MOP', 'LAK', 'BAM', 'ANG', 'SCR', 'AMD', 'BND', 'FJD', 'KES', 'PAB']);
  const THREE_DECIMALS = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'LYD', 'IQD']);
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const byLength = (a, b) => b.length - a.length;
  const LATIN = /^[A-Za-z]/;
  const TOKEN = `(?:${Object.keys(SYMBOLS).sort(byLength).map((s) => (LATIN.test(s) ? `(?<![A-Za-z])${esc(s)}${/[A-Za-z]$/.test(s) ? '(?![A-Za-z])' : ''}` : esc(s))).join('|')}|(?<![A-Za-z])(?:USD|US\\$|${CODES.join('|')})(?![A-Za-z]))`;
  // 1,234.50 · 1.234,50 · 1 234,50 · 1'234.50 · 1,23,456 (India) · 89.90. One kind of thousands mark per number.
  const AMOUNT = `(?:${[
    '\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,3})?', '\\d{1,3}(?:\\.\\d{3})+(?:,\\d{1,3})?', '\\d{1,3}(?:[ \\u00a0\\u202f\\u2009]\\d{3})+(?:[.,]\\d{1,3})?',
    "\\d{1,3}(?:['’]\\d{3})+(?:[.,]\\d{1,3})?", '\\d{1,2}(?:,\\d{2})+,\\d{3}(?:\\.\\d{1,2})?', '\\d+(?:[.,]\\d{1,3})?',
  ].join('|')})`;
  const START = '(?<![\\d.,:/-])';
  const END = '(?![\\d:/%°]|[.,\'’]\\d)';
  const GAP = '[\\s\\u00a0\\u202f:]{0,3}';
  // 1 currency before · 2 amount || 3 amount · 4 currency after ("$1,234 CAD": the code says which dollar)
  const PRICE = () => new RegExp(`(${TOKEN})${GAP}\\$?${GAP}(${AMOUNT})${END}|${START}(${AMOUNT})${GAP}(${TOKEN})`, 'g');
  const ANY = () => new RegExp(TOKEN, 'g');
  const ALONE = new RegExp(`^[\\s\\u00a0]*(${AMOUNT})[\\s\\u00a0*+]*(?:[.,]-)?[\\s\\u00a0]*$`);

  function number(text, code) {
    let t = String(text).replace(/[\s\u00a0\u202f\u2009'’]/g, '');
    if (/^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$/.test(t)) return Number(t.replace(/,/g, '')); // 1,23,456
    const comma = t.lastIndexOf(',');
    const dot = t.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
      const last = comma > dot ? ',' : '.';
      t = t.split(last === ',' ? '.' : ',').join('').replace(last, '.');
    } else if (comma >= 0 || dot >= 0) {
      const mark = comma >= 0 ? ',' : '.';
      const parts = t.split(mark);
      const thousands = parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3 && parts[0] !== '0';
      const decimals = parts.length === 2 && (parts[1].length < 3 || (THREE_DECIMALS.has(code) && mark === '.'));
      if (decimals) t = parts.join('.');
      else if (thousands) t = parts.join('');
      else return NaN;
    }
    return Number(t);
  }
  const proper = (text) => /\d[ \u00a0\u202f\u2009.,'’]\d{3}(?!\d)|[.,]\d{2}$/.test(text);

  // Symbols that several countries share: what this site means. '' = can't tell.
  function siteOf(host, lang, sample) {
    const h = String(host || '').toLowerCase();
    const l = String(lang || '').toLowerCase();
    const tld = h.split('.').pop();
    const count = (re) => (String(sample || '').match(re) || []).length;
    let yen = '';
    if (tld === 'jp' || /^ja/.test(l) || /(^|\.)(ana|jal|flypeach|zipair|starflyer|jetstar-japan)\./.test(h)) yen = 'JPY';
    else if (tld === 'cn' || /^zh(-cn|-hans)?$/.test(l) || /(^|\.)(airchina|csair|ceair|hnair|hainanairlines|xiamenair|sichuanair|shenzhenair|juneyaoair|ctrip)\./.test(h)) yen = 'CNY';
    else {
      const jp = count(/\bJPY\b|円|\byen\b/gi);
      const cn = count(/\b(?:CNY|RMB)\b|元|\byuan\b/gi);
      if (jp && !cn) yen = 'JPY';
      if (cn && !jp) yen = 'CNY';
    }
    return {
      'YEN?': yen,
      'RUPEE?': { pk: 'PKR', lk: 'LKR', np: 'NPR', mu: 'MUR', in: 'INR' }[tld] || (count(/\b(?:PKR|LKR|NPR|MUR)\b/g) ? '' : 'INR'),
      'KR?': { se: 'SEK', no: 'NOK', dk: 'DKK', is: 'ISK' }[tld] || { sv: 'SEK', nb: 'NOK', nn: 'NOK', no: 'NOK', da: 'DKK', is: 'ISK' }[l.slice(0, 2)] || '',
    };
  }

  // The currency of a token on this site: ['THB'], ['JPY', 'CNY'] when it can't tell yen from yuan, [] = leave it.
  function currencies(token, site) {
    if (token === 'USD' || token === 'US$') return ['USD'];
    const c = SYMBOLS[token] || token;
    if (c === 'CNH') return ['CNY'];
    if (!c.endsWith('?')) return [c];
    const known = site && site[c];
    if (known) return [known];
    return c === 'YEN?' ? ['JPY', 'CNY'] : [];
  }

  // Prices with their currency right next to them, in one piece of text.
  // → [{ amount: '122,875', codes: ['THB'], value }]
  function prices(text, site) {
    const out = [];
    const re = PRICE();
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const token = m[1] || m[4];
      const amount = m[2] || m[3];
      const codes = currencies(token, site);
      if (!codes.length || codes[0] === 'USD') continue;
      if (WORDLIKE.has(token) && !proper(amount)) continue;
      const value = number(amount, codes[0]);
      if (value > 0) out.push({ amount, codes, value });
    }
    return out;
  }
  const alone = (text) => {
    const m = ALONE.exec(text || '');
    return m ? m[1] : null;
  };
  // A number on its own (amount) inside a small block (context: the block's texts, one per line).
  function priceIn(amount, context, site) {
    const next = prices(context, site).find((p) => p.amount === amount);
    if (next) return next;
    const tokens = [...new Set((context.match(ANY()) || []).map((t) => currencies(t, site).join()))];
    if (tokens.length !== 1 || !tokens[0] || tokens[0] === 'USD' || /(?<![A-Za-z])\$/.test(context)) return null;
    const codes = tokens[0].split(',');
    const value = number(amount, codes[0]);
    return value > 0 && (proper(amount) || value >= 1000) ? { amount, codes, value } : null; // not "2 seats left"
  }

  const NAMES = { JPY: 'yen', CNY: 'yuan' };
  function dollars(n) {
    if (n >= 10) return `$${Math.round(n).toLocaleString('en-US')}`;
    return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  // "Around $3,625"; a range "Around $35 to $100"; yen or yuan unclear: "Around $780 if yen, $18,900 if yuan".
  function words(list, rates) {
    const usd = (p, code) => (rates[code] > 0 ? p.value / rates[code] : NaN);
    if (list[0].codes.length > 1) {
      const p = list[0];
      const both = p.codes.map((c) => [usd(p, c), NAMES[c]]);
      return both.every(([n]) => n >= 0.05 && n < 1e7) ? `Around ${both.map(([n, name]) => `${dollars(n)} if ${name}`).join(', ')}` : '';
    }
    const all = list.map((p) => usd(p, p.codes[0])).filter((n) => n >= 0.05 && n < 1e7);
    if (!all.length || all.length !== list.length) return '';
    const texts = [...new Set(all.map(dollars))].slice(0, 3);
    return `Around ${texts.length === 2 ? texts.join(' to ') : texts.join(', ')}`;
  }

  // ---------- on the page ----------
  function start(root) {
    const document = root.document;
    const store = root.chrome && root.chrome.storage && root.chrome.storage.local;
    if (!document || !store || !/^https:$/.test(root.location.protocol)) return;
    const MARK = 'data-flx-usd';
    const MAX = 200;
    const SKIP = 'script,style,noscript,textarea,input,select,option,code,pre,svg,canvas,math,[contenteditable=""],[contenteditable="true"],[data-flx-usd],[id^="flx-"],[id^="fle-"]';
    const chips = new Map(); // the page's text node → { text, chip }
    let on = false;
    let rates = null; // { rates, day }
    let asked = 0;
    let site = null;
    let timer = null;
    let tip = null;

    function texts(el, limit) {
      let out = '';
      const walker = document.createTreeWalker(el, 4 /* text */);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement && n.parentElement.closest('script,style,[data-flx-usd]')) continue;
        const t = n.nodeValue.trim();
        if (!t) continue;
        out += (out ? '\n' : '') + t; // never one number out of two
        if (out.length > limit) return null; // no longer a small block
      }
      return out;
    }
    function struck(el) {
      for (let e = el, i = 0; e && i < 3; e = e.parentElement, i += 1) {
        if (/^(S|DEL|STRIKE)$/.test(e.tagName) || root.getComputedStyle(e).textDecorationLine.includes('line-through')) return true;
      }
      return false;
    }
    // What a text on the page is worth looking at: prices in it, or a number whose small block names the currency.
    function read(node) {
      const text = node.nodeValue;
      if (text.length > 160 || !/\d/.test(text)) return null;
      const inside = prices(text, site);
      if (inside.length) return inside.slice(0, 3);
      const amount = alone(text);
      if (!amount) return null;
      for (let el = node.parentElement, i = 0; el && el !== document.body && i < 5; el = el.parentElement, i += 1) {
        const context = texts(el, 90);
        if (context === null) return null;
        const found = priceIn(amount, context, site);
        if (found) return [found];
      }
      return null;
    }

    function chipFor(node, text) {
      const parent = node.parentElement;
      const size = parseFloat(root.getComputedStyle(parent).fontSize) || 14;
      let after = '';
      for (let n = node.nextSibling; n && !after; n = n.nextSibling) if (!(n.nodeType === 1 && n.hasAttribute(MARK))) after = (n.textContent || '').trim();
      const css = (el, rules) => el.style.setProperty('all', 'initial', 'important') || Object.entries(rules).forEach(([k, v]) => el.style.setProperty(k, v, 'important'));
      const spot = document.createElement('span');
      spot.setAttribute(MARK, '');
      css(spot, { display: 'inline-block', position: 'relative', width: after ? '22px' : '0', height: '0', 'vertical-align': 'baseline', 'z-index': '2' });
      const chip = document.createElement('span');
      chip.setAttribute(MARK, 'chip');
      chip.setAttribute('role', 'img');
      css(chip, { display: 'flex', position: 'absolute', left: '2px', bottom: `${Math.round(size * 0.36 - 10)}px`, width: '20px', height: '20px', 'align-items': 'center', 'justify-content': 'center', cursor: 'help' });
      const dot = document.createElement('span');
      css(dot, { display: 'flex', width: '15px', height: '15px', 'box-sizing': 'border-box', 'align-items': 'center', 'justify-content': 'center', 'border-radius': '50%', border: '1px solid #9ccbb4', background: '#e8f5ee', color: '#16704e', font: '700 10px/1 Arial, Helvetica, sans-serif', 'pointer-events': 'none', padding: '1px 0 0' });
      dot.textContent = '$';
      chip.append(dot);
      spot.append(chip);
      node.after(spot);
      const right = chip.getBoundingClientRect().right;
      if (!after && right > root.innerWidth - 1) { // no room on the right: on the left of the price
        node.before(spot);
        chip.style.setProperty('left', 'auto', 'important');
        chip.style.setProperty('right', '2px', 'important');
      }
      chip.setAttribute('aria-label', text);
      return spot;
    }

    function scan() {
      timer = null;
      if (!on || document.hidden || !document.body) return;
      if (!site) site = siteOf(root.location.hostname, document.documentElement.lang, (document.body.textContent || '').slice(0, 60000));
      for (const [node, entry] of chips) {
        if (node.isConnected && node.nodeValue === entry.text && entry.spot.isConnected) continue;
        entry.spot.remove();
        chips.delete(node);
      }
      const until = root.performance.now() + 40;
      const walker = document.createTreeWalker(document.body, 4 /* text */);
      const found = [];
      for (let node = walker.nextNode(), i = 0; node && chips.size + found.length < MAX; node = walker.nextNode(), i += 1) {
        if (i % 200 === 199 && root.performance.now() > until + 200) break; // a huge page: what's found so far
        if (chips.has(node) || !/\d/.test(node.nodeValue)) continue;
        const el = node.parentElement;
        if (!el || el.closest(SKIP) || !el.getClientRects().length) continue;
        const list = read(node);
        if (list && !struck(el)) found.push([node, list]);
      }
      if (!found.length) return;
      if (!rates) {
        askRates();
        return;
      }
      for (const [node, list] of found) {
        const text = words(list, rates.rates);
        if (!text || !node.isConnected) continue;
        const spot = chipFor(node, text);
        chips.set(node, { text: node.nodeValue, spot, from: list.map((p) => p.amount).join(' / '), codes: list[0].codes });
      }
    }
    function askRates() {
      if (Date.now() - asked < 60000) return;
      asked = Date.now();
      try {
        root.chrome.runtime.sendMessage({ type: 'flx-usd-rates' }, (reply) => {
          void root.chrome.runtime.lastError;
          if (reply && reply.rates) {
            rates = reply;
            soon(0);
          }
        });
      } catch (_error) {
        // FLE was updated: this page keeps what it has until it's refreshed
      }
    }
    function soon(ms) {
      if (on && timer === null) timer = root.setTimeout(scan, ms === undefined ? 500 : ms);
    }

    // The bubble, in its own shadow so the page's styles can't touch it.
    function bubble() {
      if (tip && tip.host.isConnected) return tip;
      const host = document.createElement('div');
      host.setAttribute(MARK, 'tip');
      host.style.cssText = 'all:initial!important;position:fixed!important;left:0!important;top:0!important;z-index:2147483647!important;pointer-events:none!important';
      const inside = host.attachShadow({ mode: 'closed' });
      const css = document.createElement('style');
      css.textContent = 'div{position:fixed;display:none;max-width:280px;padding:7px 11px;border-radius:8px;background:#1f2a36;color:#fff;font:600 14px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.28);white-space:nowrap}small{display:block;margin-top:1px;font-weight:400;font-size:11.5px;color:#b9c4d0}@media(prefers-reduced-motion:no-preference){@keyframes in{from{opacity:0;translate:0 4px}}div{animation:in .2s cubic-bezier(.16,1,.3,1)}}';
      const box = document.createElement('div');
      box.setAttribute('role', 'tooltip');
      const main = document.createElement('span');
      const note = document.createElement('small');
      box.append(main, note);
      inside.append(css, box);
      document.documentElement.append(host);
      tip = { host, box, main, note };
      return tip;
    }
    function show(chip) {
      const entry = [...chips.values()].find((c) => c.spot.contains(chip));
      if (!entry) return;
      const t = bubble();
      t.main.textContent = chip.getAttribute('aria-label');
      t.note.textContent = `${entry.codes.length === 1 ? `${entry.codes[0]} ` : ''}${entry.from} · rate of ${rates.day}`;
      t.box.style.display = 'block';
      const c = chip.getBoundingClientRect();
      const b = t.box.getBoundingClientRect();
      t.box.style.left = `${Math.max(6, Math.min(root.innerWidth - b.width - 6, c.left + c.width / 2 - b.width / 2))}px`;
      t.box.style.top = `${c.top - b.height - 6 > 4 ? c.top - b.height - 6 : c.bottom + 6}px`;
    }
    const hide = () => { if (tip) tip.box.style.display = 'none'; };
    const chipOf = (event) => (event.target && event.target.closest ? event.target.closest(`[${MARK}="chip"]`) : null);
    document.addEventListener('mouseover', (event) => {
      const chip = chipOf(event);
      if (chip) show(chip);
      else hide();
    }, true);
    root.addEventListener('scroll', hide, { capture: true, passive: true });
    // Pressing the $ only shows the bubble: it never presses the fare under it.
    for (const type of ['mousedown', 'pointerdown', 'click']) {
      document.addEventListener(type, (event) => {
        const chip = chipOf(event);
        if (!chip) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        show(chip);
      }, true);
    }

    function clear() {
      hide();
      for (const { spot } of chips.values()) spot.remove();
      chips.clear();
    }
    const mine = (node) => Boolean(node && (node.nodeType === 1 ? node : node.parentElement) && (node.nodeType === 1 ? node : node.parentElement).closest(`[${MARK}]`));
    new root.MutationObserver((records) => {
      if (!on) return;
      if (records.every((r) => mine(r.target) || (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(mine) && r.addedNodes.length + r.removedNodes.length > 0))) return;
      soon();
    }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    document.addEventListener('visibilitychange', () => soon(100));

    const apply = (value) => {
      const want = Boolean(value && value.on);
      if (want === on) return;
      on = want;
      if (on) soon(50);
      else clear();
    };
    store.get('flxUsd', (stored) => apply(stored && stored.flxUsd));
    root.chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.flxUsd) apply(changes.flxUsd.newValue);
    });
  }

  return { prices, priceIn, alone, number, siteOf, words, dollars, start };
});
