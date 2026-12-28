(function contactLinks(root, factory) {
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

  // Also adds Call and Text icons next to the phone number (Text opens a new
  // RingCentral text to that number: rcapp://r/sms?type=new&number=...).
  //
  // Makes the lead's phone number and email clickable: clicking the number copies it the way
  // RingCentral's search takes it ("+1 917 579 8566") and brings the RingCentral app to the
  // front, ready to paste in Phone → Calls (RingCentral has no link to its call list); the
  // email opens Gmail, searched for the address. The CRM's page is not restructured:
  // the element showing the number or email only gets a marker attribute,
  // and clicks on it are handled here.
  const MARK = 'data-flx-contact';
  const LEAD_PATH = /^\/leads\/\d+\/?$/;
  const STARTED_KEY = '__flyContactLinksV1__';
  const SCAN_DELAY_MS = 200;
  const DOUBLE_CLICK_MS = 280; // a double-click selects the text instead
  const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
  // "+1 580 512 1822", "+44 20 7946 0958", "(580) 512-1822", "580-512-1822"
  const PHONE_INTL = /^\+\d[\d\s().-]{5,22}$/;
  const PHONE_US = /^\(?\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}$/;
  const ACTIONS_ATTR = 'data-flx-phone-actions';
  const ACTIONS_SELECTOR = `[${ACTIONS_ATTR}]`;
  // Speaker button on the client's name row (reads the name aloud).
  const NAME_ACTIONS_ATTR = 'data-flx-name-actions';
  const NAME_ACTIONS_SELECTOR = `[${NAME_ACTIONS_ATTR}]`;
  const GMAIL_COMPOSE = 'https://mail.google.com/mail/?view=cm&fs=1&to=';
  const ICON_GAP_PX = 10;
  // Outline icons (Feather, MIT): phone with outgoing arrow, and a chat bubble.
  const CALL_ICON =
    // Padded view box so the handset looks the same size as the bubble.
    '<svg viewBox="-1.5 -1.5 27 27" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="23 7 23 1 17 1"></polyline><line x1="16" y1="8" x2="23" y2="1"></line>' +
    '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>';
  const TEXT_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>';
  // A page with lines (Feather file-text): text from a template.
  const TEMPLATE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline>' +
    '<line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>';
  const TEMPLATE_AFTER_NUMBER_PX = 10; // the template icon sits just after the phone number…
  const TEMPLATE_MIN_APART_PX = 22; // …and always at least this far from Call
  // Sound wave: bars of different heights (animated while the name is being read).
  const SPEAK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
    '<line x1="3" y1="10" x2="3" y2="14"></line><line x1="7.5" y1="6.5" x2="7.5" y2="17.5"></line>' +
    '<line x1="12" y1="3" x2="12" y2="21"></line><line x1="16.5" y1="7.5" x2="16.5" y2="16.5"></line>' +
    '<line x1="21" y1="10.5" x2="21" y2="13.5"></line></svg>';
  const SKIP = [
    'a', 'button', 'input', 'textarea', 'select', 'option', 'script', 'style', 'noscript',
    '[contenteditable=""]', '[contenteditable="true"]', '[role="button"]', '[role="textbox"]',
    '.request-details-card', '.request-details',
    '[data-flx-lead-button]', '[data-flx-basis-req]', '[data-flx-airport-tip]', '[data-matrix-lead-button]', ACTIONS_SELECTOR,
    NAME_ACTIONS_SELECTOR,
  ].join(', ');

  function normalized(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function phoneHref(text) {
    const digits = text.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    if (text.trim().startsWith('+')) return `tel:+${digits}`;
    if (digits.length === 10) return `tel:+1${digits}`; // US number without country code
    if (digits.length === 11 && digits.startsWith('1')) return `tel:+${digits}`;
    return `tel:${digits}`;
  }

  // How RingCentral's search shows a number: "+1 917 579 8566" (other countries: "+44…" digits).
  function ringCentralSearchText(telHref) {
    const digits = String(telHref || '').replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
    return String(telHref || '').includes('+') ? `+${digits}` : digits;
  }

  // RingCentral desktop app: the Phone section (brings the app to the front).
  const RINGCENTRAL_PHONE_HREF = 'rcapp://r/dialer';

  // RingCentral desktop app: new text to this number.
  function ringCentralTextHref(telHref) {
    return `rcapp://r/sms?type=new&number=${encodeURIComponent(telHref.slice('tel:'.length))}`;
  }

  function isShown(view, element) {
    if (!element || !element.isConnected) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const style = view.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  // The CRM's envelope icon at the top right of the lead card: the small icon
  // above the email line that sits furthest right (or one marked as mail).
  function findEnvelope(view, phoneElement, emailElement) {
    const reference = (emailElement || phoneElement).getBoundingClientRect();
    const phoneRect = phoneElement.getBoundingClientRect();
    let scope = phoneElement.parentElement;
    for (let depth = 0; scope && scope !== view.document.body && depth < 8; depth += 1) {
      const icons = Array.from(scope.querySelectorAll('svg, img')).filter((icon) => {
        if (icon.closest(ACTIONS_SELECTOR) || (icon.parentElement && icon.parentElement.closest('svg'))) return false;
        if (!isShown(view, icon)) return false;
        const rect = icon.getBoundingClientRect();
        return (
          rect.width >= 8 && rect.width <= 40 && rect.height >= 8 && rect.height <= 40 &&
          rect.bottom <= reference.top + 2 && rect.bottom >= reference.top - 220 &&
          rect.left >= phoneRect.left
        );
      });
      if (icons.length) {
        const mailLike = icons.find((icon) => {
          const holder = icon.closest('a, button, [role="button"]') || icon;
          const label = [icon, holder].map((element) =>
            ['aria-label', 'title', 'class', 'data-icon', 'href', 'alt'].map((name) => element.getAttribute(name) || '').join(' '),
          ).join(' ');
          return /mail|envelope/i.test(label);
        });
        return mailLike || icons.reduce((best, icon) =>
          icon.getBoundingClientRect().right > best.getBoundingClientRect().right ? icon : best);
      }
      scope = scope.parentElement;
    }
    return null;
  }

  // Is the mouse on it (or is it pressed / focused)? Then its look is the CRM's hover look.
  function isBusy(element) {
    try {
      const target = element.closest('a, button, [role="button"]') || element;
      return target.matches(':hover, :active, :focus-visible') || element.matches(':hover');
    } catch (_error) {
      return false;
    }
  }

  // The envelope's colour: its outline (stroke), else its fill, else its text colour.
  function iconColor(view, icon, fallback) {
    if (!icon) return fallback;
    if (icon.tagName.toLowerCase() === 'svg') {
      const shape = icon.querySelector('path, rect, polyline, polygon, line, circle, ellipse') || icon;
      const style = view.getComputedStyle(shape);
      if (style.stroke && style.stroke !== 'none') return style.stroke;
      if (style.fill && style.fill !== 'none') return style.fill;
    }
    return view.getComputedStyle(icon).color || fallback;
  }

  // The client's name: the nearest line of text just above the email (or phone),
  // starting at the same left edge. Returns { element, node, rect, text } or null.
  function findName(view, reference, maxGap) {
    const documentObject = view.document;
    const refRange = documentObject.createRange();
    refRange.selectNodeContents(reference);
    const ref = refRange.getBoundingClientRect().width ? refRange.getBoundingClientRect() : reference.getBoundingClientRect();
    let best = null;
    let scope = reference.parentElement;
    for (let depth = 0; scope && scope !== documentObject.body && depth < 5; depth += 1, scope = scope.parentElement) {
      const walker = documentObject.createTreeWalker(scope, 4 /* SHOW_TEXT */);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = normalized(node.nodeValue);
        if (text.length < 2 || text.length > 80 || /[@\d]/.test(text) || !/[A-Za-z\u00c0-\u024f\u0600-\u06ff]/.test(text)) continue;
        const element = node.parentElement;
        if (!element || element.closest(SKIP) || reference.contains(element)) continue;
        if (!isShown(view, element)) continue;
        const range = documentObject.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const gap = ref.top - rect.bottom;
        if (gap < -2 || gap > maxGap || Math.abs(rect.left - ref.left) > 24) continue;
        if (!best || rect.bottom > best.rect.bottom) best = { element, node, rect, text };
      }
      if (best) return best;
    }
    return null;
  }

  // "JOHN RAFFLER" / "john raffler" -> "John Raffler" so it's read as a name, not spelled out.
  function speakable(name) {
    const text = normalized(name);
    if (text !== text.toUpperCase() && text !== text.toLowerCase()) return text;
    return text.toLowerCase().replace(/(^|[\s'-])([a-z\u00e0-\u024f])/g, (_m, lead, letter) => lead + letter.toUpperCase());
  }

  // The link for a piece of text, or null if it isn't just a phone or an email.
  function contactHref(text) {
    const value = normalized(text);
    if (!value || value.length > 254) return null;
    if (EMAIL.test(value)) return `mailto:${value}`;
    if (PHONE_INTL.test(value) || PHONE_US.test(value)) return phoneHref(value);
    return null;
  }

  // Elements that show only a phone number or only an email.
  function findContacts(documentObject) {
    const found = new Map();
    const walker = documentObject.createTreeWalker(documentObject.body, 4 /* SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.nodeValue;
      if (!text || text.length > 300 || !/[@\d]/.test(text)) continue;
      const href = contactHref(text);
      if (!href) continue;
      const element = node.parentElement;
      if (!element || element.closest(SKIP)) continue;
      if (normalized(element.textContent) !== normalized(text)) continue; // element holds more than this
      found.set(element, href);
    }
    return found;
  }

  function start(root) {
    (globalThis.FlyStarted = globalThis.FlyStarted || new Set()).add('contact-links'); // fle-selfcheck.js
    if (!root || !root.document || root[STARTED_KEY]) return null;
    root[STARTED_KEY] = true;

    const documentObject = root.document;
    let scanTimer = null;
    let clickTimer = null;
    let placeFrame = null;
    let envelopeLook = null; // { base, color }: the envelope as it looks when not hovered
    let actions = null;
    let nameActions = null;

    function scan() {
      scanTimer = null;
      const onLead = LEAD_PATH.test(root.location.pathname);
      const found = onLead && documentObject.body ? findContacts(documentObject) : new Map();

      for (const element of documentObject.querySelectorAll(`[${MARK}]`)) {
        if (!found.has(element)) element.removeAttribute(MARK);
      }
      for (const [element, href] of found) {
        if (element.getAttribute(MARK) !== href) element.setAttribute(MARK, href);
      }
      placeActions();
    }

    // ---- Call / Text icons next to the lead's phone number ----

    function topmost(href) {
      let best = null;
      for (const element of documentObject.querySelectorAll(`[${MARK}^="${href}"]`)) {
        if (!isShown(root, element)) continue;
        if (!best || element.getBoundingClientRect().top < best.getBoundingClientRect().top) best = element;
      }
      return best;
    }

    function removeActions() {
      if (actions) {
        actions.remove();
        actions = null;
      }
      for (const row of documentObject.querySelectorAll(ACTIONS_SELECTOR)) row.remove();
      removeNameActions();
    }

    function removeNameActions() {
      if (nameActions) {
        nameActions.remove();
        nameActions = null;
      }
      for (const row of documentObject.querySelectorAll(NAME_ACTIONS_SELECTOR)) row.remove();
    }

    function ensureNameActions() {
      if (nameActions && nameActions.isConnected) return nameActions;
      nameActions = documentObject.createElement('div');
      nameActions.setAttribute(NAME_ACTIONS_ATTR, 'v1');
      nameActions.append(iconButton('speak', 'Say the client’s name', SPEAK_ICON));
      documentObject.body.appendChild(nameActions);
      return nameActions;
    }

    function iconButton(kind, label, svg) {
      const button = documentObject.createElement('span');
      button.setAttribute('role', 'button');
      button.setAttribute('tabindex', '0');
      button.setAttribute('aria-label', label);
      button.setAttribute('data-flx-action', kind);
      button.innerHTML = svg;
      return button;
    }

    function ensureActions() {
      if (actions && actions.isConnected) return actions;
      actions = documentObject.createElement('div');
      actions.setAttribute(ACTIONS_ATTR, 'v1');
      actions.append(
        iconButton('template', 'Text from a template', TEMPLATE_ICON),
        iconButton('call', 'Call with RingCentral', CALL_ICON),
        iconButton('text', 'Text with RingCentral', TEXT_ICON),
      );
      documentObject.body.appendChild(actions);
      return actions;
    }

    function px(value) {
      return `${Math.round(value * 100) / 100}px`;
    }

    function setStyle(element, property, value) {
      if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value);
    }

    // Where <body>'s own top left corner is on screen (what absolute places count from).
    function origin() {
      const body = documentObject.body;
      if (root.getComputedStyle(body).position === 'static') return { originLeft: -root.scrollX, originTop: -root.scrollY };
      const bodyRect = body.getBoundingClientRect();
      return { originLeft: bodyRect.left + body.clientLeft, originTop: bodyRect.top + body.clientTop };
    }

    // The FTQ circle, right after the client's name (ftq.js).
    function placeFtq(name) {
      if (!root.FlyFtq) return;
      const { originLeft, originTop } = origin();
      root.FlyFtq.place(name ? { left: name.rect.right + 12 - originLeft, top: name.rect.top + name.rect.height / 2 - originTop } : null);
    }

    function placeActions() {
      placeFrame = null;
      const phone = LEAD_PATH.test(root.location.pathname) ? topmost('tel:') : null;
      if (!phone) {
        removeActions();
        const mail = LEAD_PATH.test(root.location.pathname) ? topmost('mailto:') : null;
        placeFtq(mail ? findName(root, mail, 40) : null);
        return;
      }
      const email = topmost('mailto:');
      const envelope = findEnvelope(root, phone, email);
      const row = ensureActions();
      row.setAttribute('data-number', phone.getAttribute(MARK));

      // The number's own text box (the element itself can be the full row width).
      const range = documentObject.createRange();
      range.selectNodeContents(phone);
      const textRect = range.getBoundingClientRect();
      const phoneRect = textRect.width ? textRect : phone.getBoundingClientRect();
      const envelopeRect = envelope && envelope.getBoundingClientRect();
      // Size and colour follow the envelope as it normally looks: while it's hovered (the CRM
      // recolours / grows it), the icons keep its resting look instead of changing with it.
      const envelopeBusy = envelope && isBusy(envelope);
      let base;
      let color;
      if (envelopeBusy && envelopeLook) {
        ({ base, color } = envelopeLook);
      } else {
        // A little smaller than the envelope.
        base = envelopeRect ? Math.max(envelopeRect.width, envelopeRect.height) : 18;
        color = iconColor(root, envelope, root.getComputedStyle(phone).color);
        if (envelope && !envelopeBusy) envelopeLook = { base, color };
      }
      const size = Math.round(Math.max(12, Math.min(20, base * 0.82)));

      // Text icon under the envelope, Call to its left; the template icon on its own, just after the number.
      let textLeft;
      if (envelopeRect) {
        textLeft = envelopeRect.left + envelopeRect.width / 2 - size / 2;
      } else {
        const container = phone.parentElement.getBoundingClientRect();
        textLeft = container.right - size;
      }
      let callLeft = textLeft - ICON_GAP_PX - size;
      let left = Math.min(phoneRect.right + TEMPLATE_AFTER_NUMBER_PX, callLeft - TEMPLATE_MIN_APART_PX - size);
      if (left < phoneRect.right + 8) {
        // long number: move everything right so nothing covers it
        callLeft += phoneRect.right + 8 - left;
        left = phoneRect.right + 8;
      }
      const extra = callLeft - (left + size) - ICON_GAP_PX; // extra space after the template icon
      const textColumn = callLeft + size + ICON_GAP_PX;

      const { originLeft, originTop } = origin();
      setStyle(row, 'left', px(left - originLeft));
      setStyle(row, 'top', px(phoneRect.top + phoneRect.height / 2 - size / 2 - originTop));
      setStyle(row, 'gap', px(ICON_GAP_PX));
      setStyle(row, 'color', color);
      for (const button of row.children) {
        setStyle(button, 'width', px(size));
        setStyle(button, 'height', px(size));
      }
      const templateButton = row.querySelector('[data-flx-action="template"]');
      if (templateButton) setStyle(templateButton, 'margin-right', px(extra));

      // The client's name (also used by text templates).
      const name = email ? findName(root, email, 40) : findName(root, phone, 70);
      if (row.getAttribute('data-name') !== (name ? name.text : '')) row.setAttribute('data-name', name ? name.text : '');
      placeFtq(name);

      // Speaker: on the name's row, in the same column as the Text icon (under the envelope).
      if (root.FlFeatures && !root.FlFeatures.on('readAloud')) {
        removeNameActions();
        if (root.speechSynthesis && root.speechSynthesis.speaking) root.speechSynthesis.cancel();
        return;
      }
      if (!name) {
        removeNameActions();
        return;
      }
      const speaker = ensureNameActions();
      speaker.setAttribute('data-name', name.text);
      let speakerLeft = textColumn; // the Text icon's column
      if (speakerLeft < name.rect.right + 8) speakerLeft = name.rect.right + 8; // never cover the name
      setStyle(speaker, 'left', px(speakerLeft - originLeft));
      setStyle(speaker, 'top', px(name.rect.top + name.rect.height / 2 - size / 2 - originTop));
      setStyle(speaker, 'color', color);
      for (const button of speaker.children) {
        setStyle(button, 'width', px(size));
        setStyle(button, 'height', px(size));
      }
    }

    // ---- Read the client's name aloud ----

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

    function setSpeaking(on) {
      for (const row of documentObject.querySelectorAll(NAME_ACTIONS_SELECTOR)) {
        if (on) row.setAttribute('data-speaking', '1');
        else row.removeAttribute('data-speaking');
      }
    }

    function speakName(name) {
      const synth = root.speechSynthesis;
      if (!synth || typeof root.SpeechSynthesisUtterance !== 'function' || !name) return;
      if (synth.speaking || synth.pending) {
        synth.cancel(); // second click stops it
        setSpeaking(false);
        return;
      }
      const utterance = new root.SpeechSynthesisUtterance(speakable(name));
      utterance.lang = 'en-US';
      utterance.rate = 0.85;
      const voice = pickVoice(synth);
      if (voice) utterance.voice = voice;
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      setSpeaking(true);
      synth.speak(utterance);
    }

    function schedulePlace() {
      if (placeFrame === null) placeFrame = root.requestAnimationFrame(placeActions);
    }

    function onAction(event) {
      const speaker = event.target && event.target.closest && event.target.closest(`${NAME_ACTIONS_SELECTOR} [data-flx-action="speak"]`);
      if (speaker) {
        if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        speakName(speaker.parentElement.getAttribute('data-name'));
        return;
      }
      const button = event.target && event.target.closest && event.target.closest(`${ACTIONS_SELECTOR} [data-flx-action]`);
      if (!button) return;
      if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      const tel = button.parentElement.getAttribute('data-number');
      if (!tel || !tel.startsWith('tel:')) return;
      const kind = button.getAttribute('data-flx-action');
      if (kind === 'template') {
        if (root.FlTextTemplates) root.FlTextTemplates.toggle(button, tel.slice('tel:'.length), button.parentElement.getAttribute('data-name') || '');
        return;
      }
      openLink(kind === 'text' ? ringCentralTextHref(tel) : tel);
    }

    function scheduleScan() {
      if (scanTimer === null) scanTimer = root.setTimeout(scan, SCAN_DELAY_MS);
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
      if (clipboard && typeof clipboard.writeText === 'function') return clipboard.writeText(text).then(() => true, () => fallback());
      return Promise.resolve(fallback());
    }

    // A small note under the number for a few seconds.
    function note(element, text) {
      const old = documentObject.getElementById('flx-phone-note');
      if (old) old.remove();
      const box = documentObject.createElement('div');
      box.id = 'flx-phone-note';
      box.setAttribute('role', 'status');
      box.textContent = text;
      const rect = element.getBoundingClientRect();
      box.style.cssText =
        `position:fixed;left:${Math.max(8, rect.left)}px;top:${rect.bottom + 6}px;z-index:2147483647;max-width:340px;` +
        'padding:7px 11px;border-radius:8px;background:#1f2329;color:#fff;font:500 12.5px/1.35 Arial,Helvetica,sans-serif;' +
        'box-shadow:0 4px 14px rgba(0,0,0,.25);pointer-events:none';
      documentObject.body.appendChild(box);
      root.setTimeout(() => box.remove(), 4000);
    }

    // Clicking the number: copy it for RingCentral's search and bring RingCentral up.
    function lookUpCalls(element, telHref) {
      const text = ringCentralSearchText(telHref);
      copyText(text).then((ok) => {
        note(element, ok ? `Copied ${text}. In RingCentral: Calls, then paste (Ctrl+V).` : 'Couldn’t copy the number');
        if (ok) openLink(RINGCENTRAL_PHONE_HREF);
      });
    }

    function openLink(href) {
      // Same as clicking a tel: / mailto: link, like the CRM's call button.
      const link = documentObject.createElement('a');
      link.href = href;
      link.style.display = 'none';
      documentObject.body.appendChild(link);
      link.click();
      link.remove();
    }

    // Gmail's own compose page in a new tab (used only if the extension can't be reached).
    function gmailWebCompose(to) {
      root.open(GMAIL_COMPOSE + encodeURIComponent(to || ''), '_blank', 'noopener');
    }

    function open(href) {
      // Email: always Gmail, never the Mail app. background.js switches to your
      // Gmail tab (or opens one) and starts the message there.
      if (href.startsWith('mailto:')) {
        const to = href.slice('mailto:'.length);
        let runtime = null;
        try {
          runtime = root.chrome && root.chrome.runtime && root.chrome.runtime.id ? root.chrome.runtime : null;
        } catch (_error) {
          runtime = null; // extension was reloaded: this page still runs the old copy
        }
        if (runtime && typeof runtime.sendMessage === 'function') {
          try {
            runtime.sendMessage({ type: 'flx-gmail-compose', to }, (reply) => {
              let failed = !reply || !reply.ok;
              try {
                failed = failed || Boolean(runtime.lastError);
              } catch (_error) {
                failed = true;
              }
              if (failed) gmailWebCompose(to);
            });
            return;
          } catch (_error) {
            // fall through to Gmail's web compose
          }
        }
        gmailWebCompose(to);
        return;
      }
      openLink(href);
    }

    // Any real mailto: link on a CRM page goes to Gmail too.
    function onMailtoLink(event) {
      if (event.button !== 0 && event.type === 'click') return;
      const target = event.target && event.target.nodeType === 1 ? event.target : event.target && event.target.parentElement;
      const link = target && target.closest && target.closest('a[href^="mailto:" i]');
      if (!link) return;
      event.preventDefault();
      event.stopPropagation();
      let address = '';
      try {
        address = decodeURIComponent((link.getAttribute('href') || '').slice('mailto:'.length).split('?')[0]).trim();
      } catch (_error) {
        address = '';
      }
      if (EMAIL.test(address)) open(`mailto:${address}`);
      else gmailWebCompose('');
    }

    function onClick(event) {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = event.target && event.target.nodeType === 1 ? event.target : null;
      const element = target && target.closest(`[${MARK}]`);
      if (!element) return;
      if (clickTimer !== null) {
        root.clearTimeout(clickTimer);
        clickTimer = null;
      }
      if (event.detail > 1) return; // double / triple click: let the text be selected

      const href = element.getAttribute(MARK);
      clickTimer = root.setTimeout(() => {
        clickTimer = null;
        const selection = root.getSelection && root.getSelection();
        if (selection && !selection.isCollapsed && normalized(selection.toString())) return; // selecting to copy
        if (!element.isConnected || element.getAttribute(MARK) !== href) return;
        if (href.startsWith('tel:')) lookUpCalls(element, href);
        else open(href);
      }, DOUBLE_CLICK_MS);
    }

    documentObject.addEventListener('click', onMailtoLink, true);
    documentObject.addEventListener('click', onClick, true);
    documentObject.addEventListener('click', onAction, true);
    documentObject.addEventListener('keydown', onAction, true);
    root.addEventListener('resize', schedulePlace);
    root.addEventListener('scroll', schedulePlace, true);
    if (typeof root.MutationObserver === 'function') {
      new root.MutationObserver(scheduleScan).observe(documentObject.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    root.addEventListener('popstate', scheduleScan);
    root.setInterval(scheduleScan, 1000); // client-side navigation between leads
    root.addEventListener('flx-features', scheduleScan); // switched on/off in the menu
    root.addEventListener('flx-ftq', scheduleScan); // ftq.js is ready
    scan();
    return { scan };
  }

  return Object.freeze({ MARK, contactHref, findContacts, findEnvelope, findName, speakable, ringCentralTextHref, ringCentralSearchText, start });
});
