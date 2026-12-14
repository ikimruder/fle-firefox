// Runs in ITA Matrix's own page (MAIN world). When the *I / VI* button asks,
// it catches the text from Matrix's own "Copy itinerary as JSON" button
// instead of letting it reach the clipboard, and hands it back.
(() => {
  'use strict';
  if (window.__flxGdsMatrix) return;
  window.__flxGdsMatrix = true;

  let armed = null; // { id, until }

  function take(text) {
    if (!armed || Date.now() > armed.until) return false;
    const id = armed.id;
    armed = null;
    window.postMessage({ source: 'flx-gds-main', type: 'matrix-json', id, text: String(text) }, '*');
    return true;
  }

  const clipboard = navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === 'function') {
    const original = clipboard.writeText.bind(clipboard);
    try {
      clipboard.writeText = function flxWriteText(text) {
        if (take(text)) return Promise.resolve();
        return original(text);
      };
    } catch (error) {
      // read-only in some builds; the copy-event fallback below still works
    }
  }

  // Older Angular CDK copies through a hidden textarea + execCommand('copy').
  document.addEventListener(
    'copy',
    (event) => {
      if (!armed) return;
      const active = document.activeElement;
      const text =
        active && typeof active.value === 'string' && active.value
          ? active.value
          : String(window.getSelection() || '');
      if (text && /^\s*\{/.test(text) && take(text)) event.preventDefault();
    },
    true,
  );

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (event.source !== window || !msg || msg.source !== 'flx-gds' || msg.type !== 'matrix-arm') return;
    armed = { id: msg.id, until: Date.now() + 3000 };
  });
})();
