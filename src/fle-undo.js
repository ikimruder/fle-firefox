// FLE: a small "… · Undo" bar at the bottom of the page for 10 seconds after something is removed
// (a lead taken off Later On, a reminder cleared, "No follow-up" dismissed, a template deleted).
// One at a time: a new one replaces the last. Hovering it holds it open.
(function () {
  'use strict';
  const root = globalThis;
  if (root.FlyUndo || !root.document) return;
  const doc = root.document;
  const ID = 'flx-undo';
  const SHOW_MS = 10000;
  let timer = null;

  function hide() {
    root.clearTimeout(timer);
    const bar = doc.getElementById(ID);
    if (bar) bar.remove();
  }

  // text: what happened ("Removed from Later On"); undo: puts it back (may return a promise).
  function show(text, undo) {
    hide();
    const bar = doc.createElement('div');
    bar.id = ID;
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483646;display:flex;align-items:center;' +
      'gap:10px;max-width:min(92vw,520px);padding:7px 8px 7px 14px;border-radius:8px;background:#1f2a36;color:#fff;' +
      'font:500 13px/1.35 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.28)';
    const label = doc.createElement('span');
    label.textContent = String(text || 'Removed');
    label.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = 'Undo';
    button.style.cssText =
      'all:unset;box-sizing:border-box;cursor:pointer;flex:none;padding:3px 10px;border-radius:5px;color:#8fd0ff;font-weight:600';
    button.addEventListener('mouseenter', () => { button.style.background = 'rgba(255,255,255,.12)'; });
    button.addEventListener('mouseleave', () => { button.style.background = ''; });
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      hide();
      try {
        Promise.resolve(undo()).catch(() => root.alert('Could not undo. Please try again.'));
      } catch (_error) {
        root.alert('Could not undo. Please try again.');
      }
    });
    bar.addEventListener('mouseenter', () => root.clearTimeout(timer));
    bar.addEventListener('mouseleave', () => { root.clearTimeout(timer); timer = root.setTimeout(hide, 4000); });
    bar.append(label, button);
    (doc.body || doc.documentElement).append(bar);
    // Above the blast list's bar ("1 lead in your blast list"), which sits in the same place.
    const other = doc.querySelector('.flx-blast-bar');
    if (other && other.getClientRects().length) bar.style.bottom = `${Math.round(root.innerHeight - other.getBoundingClientRect().top + 10)}px`;
    timer = root.setTimeout(hide, SHOW_MS);
  }

  root.FlyUndo = Object.freeze({ show, hide });
})();
