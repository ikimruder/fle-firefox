// Templates page: back up text AND email templates to one file, and a reminder when the last backup
// is more than 14 days old (removing FLE, or a new computer, would otherwise lose them).
// The file can be brought back with Import on either tab (each tab takes its own kind).
// When your templates are synced to your Google Drive (FLE 1.4), there's no reminder: the box
// says when they last synced, with "Sync now".
(() => {
  'use strict';
  const T = globalThis.FlTextTemplatesCore;
  const E = globalThis.FlEmailTemplatesCore;
  const LAST = 'flxLastBackup';
  const STALE_DAYS = 14;

  async function collect() {
    const sync = await chrome.storage.sync.get(null);
    const order = Array.isArray(sync[T.STORAGE.order]) ? sync[T.STORAGE.order] : [];
    const texts = order
      .map((id) => sync[T.STORAGE.itemPrefix + id])
      .filter((item) => item && String(item.body || '').trim())
      .map((item) => ({ name: String(item.name || ''), body: String(item.body || '') }));
    const all = await E.loadAll();
    const emails = ((all && all.items) || [])
      .filter((item) => item.body.trim() || item.subject.trim())
      .map(({ name, subject, body }) => ({ name, subject, body }));
    return { texts, emails };
  }

  function ago(at, minutes) {
    if (!at) return 'never';
    if (minutes) {
      const min = Math.round((Date.now() - at) / 60000);
      if (min < 1) return 'just now';
      if (min < 60) return `${min} min ago`;
      if (min < 1440) return `${Math.round(min / 60)} h ago`;
    }
    const days = Math.floor((Date.now() - at) / 86400000);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  }

  async function backUp() {
    const { texts, emails } = await collect();
    if (!texts.length && !emails.length) {
      render('Nothing to back up yet.');
      return;
    }
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; // local date
    const data = { fle: 'backup', version: 1, saved: new Date().toISOString(), texts, emails };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `FLE templates backup ${day}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    await chrome.storage.local.set({ [LAST]: Date.now() });
    render(`Saved ${texts.length} text and ${emails.length} email template${texts.length + emails.length === 1 ? '' : 's'} to your Downloads.`);
  }

  async function render(message) {
    let box = document.getElementById('backupBox');
    if (!box) {
      box = document.createElement('section');
      box.id = 'backupBox';
      box.className = 'backup';
      const header = document.querySelector('header');
      (header || document.body.firstElementChild).after(box);
    }
    const { texts, emails } = await collect();
    const stored = await chrome.storage.local.get([LAST, 'flxSyncStatus']);
    const last = stored[LAST] || 0;
    const sync = stored.flxSyncStatus || null;
    const synced = sync && sync.state === 'ok';
    const stale = !synced && (texts.length || emails.length) && Date.now() - last > STALE_DAYS * 86400000;
    box.classList.toggle('due', Boolean(stale));
    box.textContent = '';
    const text = document.createElement('span');
    text.id = 'syncText';
    if (message) text.textContent = message;
    else if (synced) text.textContent = `Your templates are synced to your Google Drive (${ago(sync.at, true)}): they follow you to any computer you sign in on.`;
    else {
      text.textContent = stale
        ? `Back up your templates: removing FLE or moving to a new computer would lose them. Last backup: ${ago(last)}.`
        : `Last backup of your templates: ${ago(last)}.`;
      if (sync && sync.text) text.textContent += ` ${sync.text}`;
    }
    const buttons = document.createElement('span');
    buttons.style.cssText = 'display:inline-flex;gap:6px;flex:none';
    if (sync && sync.state === 'signin') {
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'small';
      again.id = 'syncSignIn';
      again.textContent = 'Sign in';
      again.addEventListener('click', () => {
        again.disabled = true;
        again.textContent = 'Signing in…';
        chrome.runtime.sendMessage({ type: 'flx-signin' }, (reply) => {
          void chrome.runtime.lastError;
          if (reply && reply.ok) chrome.runtime.sendMessage({ type: 'flx-sync-now' }, () => { void chrome.runtime.lastError; render().catch(() => null); });
          else render(reply && reply.reason === 'not-fly-luxury' ? `${reply.email || 'That account'} isn’t a Fly Luxury account.` : '').catch(() => null);
        });
      });
      buttons.append(again);
    } else if (sync && sync.state !== 'off') {
      const now = document.createElement('button');
      now.type = 'button';
      now.className = 'small';
      now.id = 'syncNow';
      now.textContent = 'Sync now';
      now.addEventListener('click', () => {
        box.dataset.busy = '1';
        now.disabled = true;
        now.textContent = 'Syncing…';
        chrome.runtime.sendMessage({ type: 'flx-sync-now' }, () => {
          void chrome.runtime.lastError;
          delete box.dataset.busy;
          render().catch(() => null);
        });
      });
      buttons.append(now);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'small';
    button.id = 'backupNow';
    button.textContent = 'Back up now';
    button.title = 'Save all your text and email templates to one file (bring them back with Import)';
    button.addEventListener('click', () => backUp().catch(() => render('Couldn’t save the backup. Try again.')));
    buttons.append(button);
    box.append(text, buttons);
  }

  render().catch(() => null);
  chrome.storage.onChanged.addListener(() => {
    if (!document.getElementById('backupBox') || document.getElementById('backupBox').dataset.busy) return;
    render().catch(() => null);
  });
})();
