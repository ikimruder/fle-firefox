'use strict';

// ---- Light / dark: match the page the menu was opened on ----
// Looks at the background colour of the page in the current tab. If the page
// can't be read (e.g. a chrome:// page), follows the browser's own theme.
function pageIsDark() {
  const parse = (value) => {
    const m = /rgba?\(([^)]+)\)/.exec(value || '');
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const opaque = (el) => {
    const color = el && parse(getComputedStyle(el).backgroundColor);
    return color && color.a > 0.5 ? color.rgb : null;
  };
  // The window's own background: <html>'s, or <body>'s when <html> has none
  // (browsers stretch the body's background over the whole window).
  const canvas = () => opaque(document.documentElement) || opaque(document.body);
  const backgroundAt = (element) => {
    for (let el = element; el && el !== document.documentElement; el = el.parentElement) {
      const rgb = opaque(el);
      if (rgb) return rgb;
    }
    return canvas();
  };
  const values = [];
  for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75], [0.5, 0.12]]) {
    const el = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
    const rgb = el ? backgroundAt(el) : canvas();
    if (rgb) values.push(luminance(rgb));
  }
  if (values.length) {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] < 0.35;
  }
  // No painted background anywhere: the page uses the browser's default canvas.
  const scheme = getComputedStyle(document.documentElement).colorScheme || '';
  if (!/dark/.test(scheme)) return false;
  return /light/.test(scheme) ? matchMedia('(prefers-color-scheme: dark)').matches : true;
}

const browserIsDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
function setTheme(dark) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}

async function themeOfTab(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: pageIsDark });
    return typeof result === 'boolean' ? result : browserIsDark();
  } catch (_error) {
    return browserIsDark();
  }
}

(async () => {
  const fallback = setTimeout(() => setTheme(browserIsDark()), 250);
  let dark;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    dark = tab && tab.id != null ? await themeOfTab(tab.id) : browserIsDark();
  } catch (_error) {
    dark = browserIsDark();
  }
  clearTimeout(fallback);
  setTheme(dark);
})();
window.__flxThemeOfTab = themeOfTab; // used by the tests


// ---- Feature switches (all on until the user turns one off) ----
const FEATURES = globalThis.FlFeatures.DEFAULTS;
chrome.storage.sync.get(FEATURES, (values) => {
  for (const key of Object.keys(FEATURES)) {
    const box = document.getElementById(key);
    box.checked = values[key] !== false;
    box.setAttribute('aria-checked', String(box.checked));
    box.addEventListener('change', () => {
      box.setAttribute('aria-checked', String(box.checked));
      chrome.storage.sync.set({ [key]: box.checked });
    });
  }
});

// ---- Text templates page ----
// Opened while you're on a lead: the page previews your templates with that lead's details.
document.getElementById('openTemplates').addEventListener('click', async () => {
  let lead = null;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && /^https:\/\/crm\.flyluxury\.com\/leads\/\d+/.test(tab.url || '')) {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => (globalThis.FlTextTemplates && globalThis.FlTextTemplates.leadPreview ? globalThis.FlTextTemplates.leadPreview() : null),
      });
      lead = result && result.result ? result.result : null;
    }
  } catch (_error) {
    lead = null; // not a lead, or FLE was updated since the tab loaded
  }
  await chrome.storage.session.set({ flxTemplatesLead: lead ? Object.assign({ at: Date.now() }, lead) : null }).catch(() => null);
  chrome.runtime.openOptionsPage();
  window.close();
});

// ---- Blast email page ----
document.getElementById('openBlast').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'flx-open-blast' }, () => {
    void chrome.runtime.lastError;
    window.close();
  });
});

// ---- Version, and "Report a problem" (Gmail draft to Evan) ----
document.getElementById('version').textContent = `Version ${chrome.runtime.getManifest().version}`;
document.getElementById('report').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'flx-report-problem' }, () => {
    void chrome.runtime.lastError;
    window.close();
  });
});

// ---- *I booking classes ----
const CLASS_DEFAULTS = globalThis.FlyGds.DEFAULT_SETTINGS;
const saved = document.getElementById('saved');
let timer = null;

chrome.storage.sync.get(CLASS_DEFAULTS, (values) => {
  for (const key of Object.keys(CLASS_DEFAULTS)) {
    const input = document.getElementById(key);
    if (!input) continue;
    input.value = values[key];
    input.addEventListener('input', () => {
      const letters = input.value.toUpperCase().replace(/[^A-Z]/g, '');
      input.value = letters;
      if (!letters) return;
      chrome.storage.sync.set({ [key]: letters }, () => {
        saved.textContent = 'Saved';
        clearTimeout(timer);
        timer = setTimeout(() => (saved.textContent = ''), 1200);
      });
    });
  }
});
