// Light / dark like the CRM (fle-gate.js keeps the CRM's mode); the computer's setting until then.
(() => {
  const apply = (theme) => {
    if (theme === 'dark' || theme === 'light') document.documentElement.setAttribute('data-theme', theme);
  };
  try {
    apply(localStorage.getItem('flxCrmTheme'));
  } catch (_error) {
    // no page storage: the stored mode below still applies
  }
  try {
    chrome.storage.local.get('flxCrmTheme', (got) => {
      const theme = got && got.flxCrmTheme;
      apply(theme);
      try {
        if (theme) localStorage.setItem('flxCrmTheme', theme);
      } catch (_error) {
        // fine
      }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.flxCrmTheme) apply(changes.flxCrmTheme.newValue);
    });
  } catch (_error) {
    // FLE was updated: keep the current look
  }
})();
// FLE's own pages (Templates, Blast): covered with the reason when FLE is turned off, with a Sign in
// button when a Fly Luxury sign-in is what's missing. Uncovers itself as soon as FLE is on.
(() => {
  'use strict';
  const LOCK = 'flxLock';
  const ID = 'flx-page-lock';
  let busy = false;
  let note = '';
  let lock = null;

  const style = document.createElement('style');
  style.textContent = `
    #${ID} { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center; background: rgba(244,245,247,.97);
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #1f2329; }
    #${ID} .box { max-width: 420px; text-align: center; padding: 28px; background: #fff; border: 1px solid #e3e6ea; border-radius: 14px; box-shadow: 0 8px 30px rgba(0,0,0,.08); }
    #${ID} img { width: 44px; height: 44px; border-radius: 10px; }
    #${ID} h2 { margin: 12px 0 6px; font-size: 18px; color: #003223; }
    #${ID} p { margin: 0 0 16px; color: #5f6368; }
    #${ID} small { display: block; margin-top: 10px; color: #b3261e; }
    #${ID} button { border: 0; background: #2e6b55; color: #fff; border-radius: 8px; padding: 10px 18px; font: 600 14px inherit; cursor: pointer; }
    #${ID} button:disabled { opacity: .6; cursor: default; }
    @keyframes flx-lock-in { from { opacity: 0; } }
    #${ID} { animation: flx-lock-in .2s cubic-bezier(.16, 1, .3, 1); }
    @media (prefers-reduced-motion: reduce) { #${ID} { animation: none; } }`;
  document.documentElement.append(style);

  function draw() {
    let el = document.getElementById(ID);
    if (!lock) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('div');
      el.id = ID;
      (document.body || document.documentElement).append(el);
    }
    const box = document.createElement('div');
    box.className = 'box';
    const icon = document.createElement('img');
    icon.src = 'icons/icon48.png';
    icon.alt = '';
    const title = document.createElement('h2');
    title.textContent = lock.reason === 'signin' ? 'Turn on FLE' : 'FLE is off';
    const text = document.createElement('p');
    text.textContent = lock.text;
    box.append(icon, title, text);
    if (lock.reason === 'signin') {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = busy ? 'Signing in…' : 'Sign in with Google';
      b.disabled = busy;
      b.addEventListener('click', () => {
        busy = true;
        note = '';
        draw();
        chrome.runtime.sendMessage({ type: 'flx-signin' }, (reply) => {
          void chrome.runtime.lastError;
          busy = false;
          if (reply && !reply.ok && reply.reason !== 'cancelled') {
            note = reply.reason === 'not-fly-luxury' ? `${reply.email || 'That account'} isn’t a Fly Luxury account.` : 'Couldn’t sign in. Try again.';
          }
          draw();
        });
      });
      box.append(b);
    }
    if (note) {
      const small = document.createElement('small');
      small.textContent = note;
      box.append(small);
    }
    el.replaceChildren(box);
  }

  chrome.storage.local.get(LOCK, (stored) => {
    lock = stored[LOCK] || null;
    draw();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[LOCK]) {
      lock = changes[LOCK].newValue || null;
      draw();
    }
  });
  chrome.runtime.sendMessage({ type: 'flx-guard-state' }, (reply) => {
    void chrome.runtime.lastError;
    if (reply) {
      lock = reply.lock || null;
      draw();
    }
  });
})();
