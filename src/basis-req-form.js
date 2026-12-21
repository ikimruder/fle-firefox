(function basisReqForm(root, factory) {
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

  // Runs only on the "Basis access request" Google Form. Fills the Email
  // field with the Google account the form shows next to "Switch account",
  // and ticks "Yes, I need Basis access". Then, if that account is a
  // @flyluxury.com one and the Email field holds exactly it, presses Submit.
  // Only once per tab, and never on the form opened from "Submit another
  // response". If no account email is shown, nothing is filled or sent.
  // On the "Your response has been recorded" page it adds "Move to Gmail" and
  // "Move to basis" buttons under "Submit another response", and a small X under
  // them that closes the tab.
  const FORM_ID = '1FAIpQLSfw7ev6vrk7pJDRoDZQwtF1DOWQatDrjcn9IykdOqptqp__JA';
  const EMAIL_TEXT = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
  const SWITCH_ACCOUNT = /^switch account$/i;
  const ACCOUNT_WAIT_MS = 6000; // how long to wait for the account line to show
  const ACCESS_ANSWER = /^yes,?\s+i need basis access$/i;
  const EMAIL_QUESTION = /^email\b/i;
  const MAX_WAIT_MS = 15000;
  const POLL_MS = 250;
  const COMPANY_DOMAIN = '@flyluxury.com';
  const SUBMIT_LABEL = /^submit$/i;
  const SUBMIT_SETTLE_MS = 600; // let the form register the typed email and the tick first
  const AUTO_SENT_KEY = 'flxBasisReqAutoSent'; // per tab (sessionStorage)
  const ANOTHER_RESPONSE = /^submit another response$/i;
  const GMAIL_BUTTON_ID = 'flx-move-to-gmail';
  const BASIS_BUTTON_ID = 'flx-move-to-basis';
  const CLOSE_BUTTON_ID = 'flx-close-form-tab';
  const BASIS_URL = 'https://agentsearch.vercel.app/search';

  function normalized(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function isShown(element) {
    return Boolean(element) && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0);
  }

  function isThisForm(locationObject) {
    try {
      const url = new URL(locationObject.href);
      return url.hostname === 'docs.google.com' && url.pathname.includes(`/forms/`) && url.pathname.includes(FORM_ID);
    } catch (_error) {
      return false;
    }
  }

  function findEmailInput(documentObject) {
    const direct = Array.from(documentObject.querySelectorAll('input[type="email"]')).find(isShown);
    if (direct) return direct;
    // A question titled "Email" with a text box.
    for (const item of documentObject.querySelectorAll('[role="listitem"]')) {
      const heading = item.querySelector('[role="heading"]');
      if (!heading || !EMAIL_QUESTION.test(normalized(heading.textContent))) continue;
      const input = item.querySelector('input[type="text"], input[type="email"], input:not([type])');
      if (isShown(input)) return input;
    }
    return null;
  }

  function findAccessCheckbox(documentObject) {
    return (
      Array.from(documentObject.querySelectorAll('[role="checkbox"], input[type="checkbox"]')).find((box) => {
        const label = normalized(
          box.getAttribute('aria-label') ||
            box.getAttribute('data-answer-value') ||
            box.value ||
            (box.closest('label') && box.closest('label').textContent),
        );
        return ACCESS_ANSWER.test(label) && isShown(box);
      }) || null
    );
  }

  function isChecked(box) {
    return box.getAttribute('aria-checked') === 'true' || box.checked === true;
  }

  // The signed-in account shown in the form header: "evan@flyluxury.com Switch account".
  function findAccountEmail(documentObject) {
    const emailInText = (scope) => {
      const walker = documentObject.createTreeWalker(scope, 4 /* SHOW_TEXT */);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement && node.parentElement.closest('[role="listitem"]')) continue; // not the questions
        const match = EMAIL_TEXT.exec(node.nodeValue || '');
        if (match) return match[0];
      }
      return null;
    };

    const switchLink = Array.from(documentObject.querySelectorAll('a, button, [role="button"], [role="link"], span, div')).find(
      (element) => SWITCH_ACCOUNT.test(normalized(element.textContent)) && element.children.length <= 1,
    );
    if (switchLink) {
      let scope = switchLink.parentElement;
      for (let depth = 0; scope && depth < 4; depth += 1) {
        const email = emailInText(scope);
        if (email) return email;
        scope = scope.parentElement;
      }
    }
    return null;
  }

  function fillInput(root, input, value) {
    input.focus();
    // Typing through the editing command fires the same events as a person typing.
    let typed = false;
    try {
      input.select();
      typed = root.document.execCommand('insertText', false, value);
    } catch (_error) {
      typed = false;
    }
    if (!typed || input.value !== value) {
      const setter = Object.getOwnPropertyDescriptor(root.HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new root.Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new root.Event('change', { bubbles: true }));
    input.blur();
  }

  function findSubmitButton(documentObject) {
    return (
      Array.from(documentObject.querySelectorAll('[role="button"], button')).find(
        (button) => SUBMIT_LABEL.test(normalized(button.textContent)) && isShown(button) && button.getAttribute('aria-disabled') !== 'true',
      ) || null
    );
  }

  // Send it ourselves only when everything checks out.
  function readyToSend(root, accountEmail) {
    const account = normalized(accountEmail).toLowerCase();
    if (!account.endsWith(COMPANY_DOMAIN)) return false;
    if (/[?&]usp=form_confirm\b/.test(root.location.search || '')) return false; // "Submit another response"
    try {
      if (root.sessionStorage.getItem(AUTO_SENT_KEY)) return false; // already sent once from this tab
    } catch (_error) {
      return false;
    }
    const documentObject = root.document;
    const input = findEmailInput(documentObject);
    const box = findAccessCheckbox(documentObject);
    return Boolean(
      input && normalized(input.value).toLowerCase() === account && box && isChecked(box) && findSubmitButton(documentObject),
    );
  }

  // "Your response has been recorded": "Move to Gmail" and "Move to basis" under "Submit another
  // response", with a small X under them that closes this tab.
  function addGmailButton(root) {
    const documentObject = root.document;
    if (documentObject.getElementById(GMAIL_BUTTON_ID)) return true;
    const another = Array.from(documentObject.querySelectorAll('a')).find((link) => ANOTHER_RESPONSE.test(normalized(link.textContent)));
    if (!another) return false;
    const wrap = documentObject.createElement('div');
    wrap.style.cssText = 'margin-top:16px';
    const row = documentObject.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:center';
    const colour = root.getComputedStyle(another).color || '#673ab7';
    const send = (type, fallback) => {
      try {
        root.chrome.runtime.sendMessage({ type }, () => void root.chrome.runtime.lastError);
      } catch (_error) {
        fallback(); // FLE was updated: do it from the page
      }
    };
    const makeButton = (id, label, type, fallback) => {
      const button = documentObject.createElement('button');
      button.id = id;
      button.type = 'button';
      button.textContent = label;
      button.style.cssText =
        `all:unset;box-sizing:border-box;display:inline-flex;align-items:center;height:36px;padding:0 24px;border-radius:4px;` +
        `background:${colour};color:#fff;font:500 14px/36px "Google Sans",Roboto,Arial,sans-serif;letter-spacing:.25px;cursor:pointer;` +
        'box-shadow:0 1px 2px rgba(60,64,67,.3),0 1px 3px 1px rgba(60,64,67,.15)';
      button.addEventListener('click', () => send(type, fallback));
      return button;
    };
    row.append(
      makeButton(GMAIL_BUTTON_ID, 'Move to Gmail', 'flx-open-gmail', () => root.open('https://mail.google.com/mail/u/0/#inbox', '_blank')),
      makeButton(BASIS_BUTTON_ID, 'Move to basis', 'flx-open-basis', () => root.open(BASIS_URL, '_blank')),
    );
    const close = documentObject.createElement('button');
    close.id = CLOSE_BUTTON_ID;
    close.type = 'button';
    close.textContent = '\u2715';
    close.title = 'Close this tab';
    close.setAttribute('aria-label', 'Close this tab');
    close.style.cssText =
      'all:unset;box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:28px;height:28px;margin-top:10px;' +
      'border-radius:50%;border:1px solid #dadce0;background:#fff;color:#5f6368;font:500 13px/1 Roboto,Arial,sans-serif;cursor:pointer';
    close.addEventListener('click', () => send('flx-close-form-tab', () => root.close()));
    wrap.append(row, close);
    another.insertAdjacentElement('afterend', wrap);
    return true;
  }

  function start(root) {
    if (!isThisForm(root.location)) return false;

    const startedAt = Date.now();
    let emailDone = false;
    let accountEmail = null;
    let boxDone = false;

    function tick() {
      const documentObject = root.document;

      if (!emailDone) {
        const input = findEmailInput(documentObject);
        if (input) {
          accountEmail = accountEmail || findAccountEmail(documentObject);
          if (accountEmail) {
            emailDone = true;
            if (normalized(input.value).toLowerCase() !== accountEmail.toLowerCase()) fillInput(root, input, accountEmail);
          } else if (Date.now() - startedAt > ACCOUNT_WAIT_MS) {
            emailDone = true; // no account shown: leave the field alone
          }
        }
      }

      if (!boxDone) {
        const box = findAccessCheckbox(documentObject);
        if (box) {
          boxDone = true;
          if (!isChecked(box)) box.click(); // tick once, never untick
        }
      }

      if ((!emailDone || !boxDone) && Date.now() - startedAt < MAX_WAIT_MS) {
        root.setTimeout(tick, POLL_MS);
        return;
      }
      if (accountEmail && readyToSend(root, accountEmail)) {
        root.setTimeout(() => {
          if (!readyToSend(root, accountEmail)) return;
          try {
            root.sessionStorage.setItem(AUTO_SENT_KEY, String(Date.now()));
          } catch (_error) {
            return;
          }
          findSubmitButton(root.document).click();
        }, SUBMIT_SETTLE_MS);
      }
    }

    function confirmationTick() {
      if (!addGmailButton(root) && Date.now() - startedAt < MAX_WAIT_MS) root.setTimeout(confirmationTick, POLL_MS);
    }

    function run() {
      tick();
      confirmationTick();
    }

    // Wait for the menu's switches to load, then fill only if Basis Req. is on.
    const features = root.FlFeatures;
    if (!features) {
      run();
      return true;
    }
    let begun = false;
    const begin = () => {
      if (begun) return;
      begun = true;
      if (features.on('basisReq')) run();
    };
    root.addEventListener('flx-features', begin, { once: true });
    root.setTimeout(begin, 600);
    return true;
  }

  return Object.freeze({ FORM_ID, isThisForm, findAccountEmail, findEmailInput, findAccessCheckbox, findSubmitButton, start });
});
