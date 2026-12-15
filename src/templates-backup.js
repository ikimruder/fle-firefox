// Templates page: back up text AND email templates to one file, and a reminder when the last backup
// is more than 14 days old (removing FLE, or a new computer, would otherwise lose them).
// The file can be brought back with Import on either tab (each tab takes its own kind).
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

  function ago(at) {
    if (!at) return 'never';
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
    const stored = await chrome.storage.local.get(LAST);
    const last = stored[LAST] || 0;
    const stale = (texts.length || emails.length) && Date.now() - last > STALE_DAYS * 86400000;
    box.classList.toggle('due', Boolean(stale));
    box.textContent = '';
    const text = document.createElement('span');
    text.textContent = message || (stale
      ? `Back up your templates: removing FLE or moving to a new computer would lose them. Last backup: ${ago(last)}.`
      : `Last backup of your templates: ${ago(last)}.`);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'small';
    button.id = 'backupNow';
    button.textContent = 'Back up now';
    button.title = 'Save all your text and email templates to one file (bring them back with Import)';
    button.addEventListener('click', () => backUp().catch(() => render('Couldn’t save the backup. Try again.')));
    box.append(text, button);
  }

  render().catch(() => null);
  chrome.storage.onChanged.addListener(() => {
    if (!document.getElementById('backupBox') || document.getElementById('backupBox').dataset.busy) return;
    render().catch(() => null);
  });
})();
