// CRM pages: when FLE is turned off (not signed in, changed copy, turned off by Evan, old version),
// a bar at the top says why, with a Sign in button when that's what's missing. When a newer FLE is
// out, a small bar says so (✕ hides it for that version). After FLE turns on, tabs that were open
// before get a "Reload to start FLE" bar.
(() => {
  'use strict';
  if (window.__flxGate) return;
  window.__flxGate = true;

  // The CRM's light / dark mode (html data-theme), kept so FLE's own pages (Templates, Blast,
  // Admin access) look the same as the CRM.
  let themeSaved = null;
  const saveTheme = () => {
    const theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    if (theme === themeSaved) return;
    themeSaved = theme;
    try {
      chrome.storage.local.set({ flxCrmTheme: theme }).catch(() => null);
    } catch (_error) {
      // FLE was updated: nothing to save to
    }
  };
  saveTheme();
  new MutationObserver(saveTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  const ID = 'flx-gate';
  const LOCK = 'flxLock';
  const UPDATE = 'flxUpdate';
  let lock = null;
  let update = null;
  let busy = false;
  let note = '';
  let settled = false; // FLE's own scripts had time to start

  const css = `
    #${ID} { position: fixed; z-index: 2147483646; left: 50%; top: 12px; transform: translateX(-50%); max-width: min(720px, calc(100vw - 24px));
      display: flex; align-items: center; gap: 12px; padding: 10px 12px 10px 16px; border-radius: 10px;
      font: 13.5px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.18);
      background: #003223; color: #fff; }
    #${ID}.update { background: var(--flx-surface,#fff); color: var(--flx-text,#1f2329); border: 1px solid var(--flx-line,#e3e6ea); }
    #${ID} img { width: 22px; height: 22px; border-radius: 5px; flex: none; }
    #${ID} .t { flex: 1; }
    #${ID} .t small { display: block; opacity: .8; font-size: 12px; margin-top: 2px; }
    #${ID} button { all: unset; cursor: pointer; padding: 7px 14px; border-radius: 7px; font-weight: 600; background: var(--flx-surface,#fff); color: var(--flx-green-text,#003223); white-space: nowrap; }
    #${ID} button[disabled] { opacity: .6; cursor: default; }
    #${ID}.update button.go { background: #2e6b55; color: #fff; }
    #${ID} button.x { padding: 4px 8px; background: transparent; color: inherit; opacity: .7; font-weight: 400; }`;

  const dismissed = () => {
    try {
      return localStorage.getItem('flxUpdateHidden') || '';
    } catch (_error) {
      return '';
    }
  };

  function bar() {
    let el = document.getElementById(ID);
    if (!el) {
      if (!document.getElementById(`${ID}-css`)) {
        const style = document.createElement('style');
        style.id = `${ID}-css`;
        style.textContent = css;
        (document.head || document.documentElement).append(style);
      }
      el = document.createElement('div');
      el.id = ID;
      el.setAttribute('role', 'status');
      document.body.append(el);
    }
    return el;
  }

  const remove = () => {
    const el = document.getElementById(ID);
    if (el) el.remove();
  };

  function button(text, onClick, className) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (className) b.className = className;
    b.addEventListener('click', onClick);
    return b;
  }

  function draw() {
    if (!document.body) return;
    const running = Boolean(globalThis.FlFeatures); // FLE's page scripts are here
    const icon = document.createElement('img');
    icon.src = chrome.runtime.getURL('icons/icon32.png');
    icon.alt = '';
    const text = document.createElement('div');
    text.className = 't';
    if (lock) {
      const el = bar();
      el.className = 'lock';
      text.textContent = lock.text;
      if (note) {
        const small = document.createElement('small');
        small.textContent = note;
        text.append(small);
      }
      const parts = [icon, text];
      if (lock.reason === 'signin') {
        const b = button(busy ? 'Signing in…' : 'Sign in with Google', signIn);
        b.disabled = busy;
        parts.push(b);
      } else if (lock.url) {
        parts.push(button('Get it', () => window.open(lock.url, '_blank')));
      }
      el.replaceChildren(...parts);
      return;
    }
    if (!running && settled) {
      // FLE is on now, but this tab was opened before: its page scripts start on a reload.
      const el = bar();
      el.className = 'lock';
      text.textContent = 'FLE is on. Reload this tab to start it.';
      el.replaceChildren(icon, text, button('Reload', () => location.reload()));
      return;
    }
    if (update && update.latest !== dismissed()) {
      const el = bar();
      el.className = 'update';
      text.textContent = update.text || `FLE ${update.latest} is out. ${update.url ? 'Get the new version.' : 'Ask Evan for the new version.'}`;
      const parts = [icon, text];
      if (update.url) parts.push(button('Get it', () => window.open(update.url, '_blank'), 'go'));
      parts.push(button('✕', () => {
        try {
          localStorage.setItem('flxUpdateHidden', update.latest);
        } catch (_error) {
          // shows again next time
        }
        remove();
      }, 'x'));
      el.replaceChildren(...parts);
      return;
    }
    remove();
  }

  function signIn() {
    if (busy) return;
    busy = true;
    note = '';
    draw();
    chrome.runtime.sendMessage({ type: 'flx-signin' }, (reply) => {
      void chrome.runtime.lastError;
      busy = false;
      if (reply && !reply.ok) {
        note = reply.reason === 'not-fly-luxury'
          ? `${reply.email || 'That account'} isn’t a Fly Luxury account. Use your @flyluxury.com one.`
          : reply.reason === 'cancelled' ? '' : 'Couldn’t sign in. Try again.';
      }
      draw();
    });
  }

  function load() {
    try {
      chrome.storage.local.get([LOCK, UPDATE], (stored) => {
        if (chrome.runtime.lastError) return;
        lock = stored[LOCK] || null;
        update = stored[UPDATE] || null;
        draw();
      });
    } catch (_error) {
      // FLE was updated or removed since this page loaded
    }
  }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(changes[LOCK] || changes[UPDATE])) return;
      if (changes[LOCK]) lock = changes[LOCK].newValue || null;
      if (changes[UPDATE]) update = changes[UPDATE].newValue || null;
      draw();
    });
    // Ask the background to look again (it may have just woken up).
    chrome.runtime.sendMessage({ type: 'flx-guard-state' }, (reply) => {
      void chrome.runtime.lastError;
      if (!reply) return;
      lock = reply.lock || null;
      update = reply.update || null;
      draw();
    });
  } catch (_error) {
    // not available
  }
  // FLE's own scripts load alongside this one: decide after they had a moment.
  setTimeout(() => {
    settled = true;
    load();
  }, 1500);
})();
