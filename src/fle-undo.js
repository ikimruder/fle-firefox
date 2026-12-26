// FLE: a small "… · Undo" bar at the bottom of the page for 10 seconds after something is removed
// (a lead taken off Later On, a reminder cleared, "No follow-up" dismissed, a template deleted).
// One at a time: a new one replaces the last. Hovering it holds it open. A thin line along its bottom
// runs down with the time that's left (fle-motion.js).
(function () {
  'use strict';
  const root = globalThis;
  if (root.FlyUndo || !root.document) return;
  const doc = root.document;
  const ID = 'flx-undo';
  const SHOW_MS = 10000;
  const AFTER_HOVER_MS = 4000;
  let timer = null;
  const motion = () => root.FlyMotion || null;

  // now: at once (a new bar takes its place); otherwise it fades away.
  function hide(now) {
    root.clearTimeout(timer);
    const bar = doc.getElementById(ID);
    if (!bar) return;
    if (now === true || !motion()) {
      bar.remove();
      return;
    }
    bar.removeAttribute('id'); // no longer "the" bar: a new one can come while this one fades
    bar.setAttribute('aria-hidden', 'true');
    bar.style.pointerEvents = 'none';
    motion().leave(bar, () => bar.remove());
  }

  // text: what happened ("Removed from Later On"); undo: puts it back (may return a promise).
  function show(text, undo) {
    hide(true);
    const bar = doc.createElement('div');
    bar.id = ID;
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483646;display:flex;align-items:center;overflow:hidden;' +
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
    // The time left, as a line that runs down. It holds while the mouse is on the bar.
    const line = doc.createElement('span');
    line.setAttribute('aria-hidden', 'true');
    line.style.cssText = 'position:absolute;left:0;right:0;bottom:0;height:2px;background:#8fd0ff;opacity:.75;transform-origin:0 50%;pointer-events:none';
    let running = null;
    const run = (from, ms) => {
      if (running) running.cancel();
      const M = motion();
      running = M && !M.calm() ? M.play(line, [{ transform: `scaleX(${from})` }, { transform: 'scaleX(0)' }], { duration: ms, easing: 'linear', fill: 'forwards' }) : null;
      line.style.visibility = running ? '' : 'hidden';
    };
    const left = () => {
      const t = running && running.effect ? running.effect.getComputedTiming() : null;
      const m = t && t.progress !== null ? /matrix\(([\d.]+)/.exec(root.getComputedStyle(line).transform) : null;
      return m ? Number(m[1]) : 1;
    };
    bar.addEventListener('mouseenter', () => {
      root.clearTimeout(timer);
      if (running) running.pause();
    });
    bar.addEventListener('mouseleave', () => {
      root.clearTimeout(timer);
      timer = root.setTimeout(hide, AFTER_HOVER_MS);
      run(left(), AFTER_HOVER_MS);
    });
    bar.append(label, button, line);
    (doc.body || doc.documentElement).append(bar);
    // Above the blast list's bar ("1 lead in your blast list"), which sits in the same place.
    const other = doc.querySelector('.flx-blast-bar');
    if (other && other.getClientRects().length) bar.style.bottom = `${Math.round(root.innerHeight - other.getBoundingClientRect().top + 10)}px`;
    if (motion()) motion().rise(bar);
    run(1, SHOW_MS);
    timer = root.setTimeout(hide, SHOW_MS);
  }

  root.FlyUndo = Object.freeze({ show, hide });
})();
