// On/off switches from the FLE menu (click the extension icon).
// Every feature is on until the user turns it off. Other scripts call
// globalThis.FlFeatures.on('readAloud') and listen for the "flx-features" event,
// which fires whenever a switch changes, so a change applies straight away.
(() => {
  'use strict';
  const DEFAULTS = Object.freeze({
    featBrandColours: true,
    featReadAloud: true,
    featLeadInNewTab: true,
    featClientTime: true,
    featLeadsExtras: true,
  });
  const KEYS = Object.freeze({
    brandColours: 'featBrandColours',
    readAloud: 'featReadAloud',
    leadInNewTab: 'featLeadInNewTab',
    clientTime: 'featClientTime',
    leadsExtras: 'featLeadsExtras',
  });

  if (typeof window === 'undefined') {
    if (typeof module === 'object' && module.exports) module.exports = { DEFAULTS, KEYS };
    return;
  }
  if (globalThis.FlFeatures) return;

  const values = Object.assign({}, DEFAULTS);
  // "Colored buttons" off → the lead buttons go back to the CRM's original green (brand.css follows this attribute).
  const applyPageStyle = () => {
    const root = document.documentElement;
    if (!root) return;
    if (values.featBrandColours === false) root.setAttribute('data-flx-plain-buttons', '');
    else root.removeAttribute('data-flx-plain-buttons');
  };
  const announce = () => {
    applyPageStyle();
    try {
      window.dispatchEvent(new CustomEvent('flx-features'));
    } catch (_error) {
      // nothing listening
    }
  };

  try {
    chrome.storage.sync.get(DEFAULTS, (stored) => {
      if (stored) Object.assign(values, stored);
      announce();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync') return;
      let changed = false;
      for (const key of Object.keys(DEFAULTS)) {
        if (changes[key]) {
          values[key] = changes[key].newValue !== false;
          changed = true;
        }
      }
      if (changed) announce();
    });
  } catch (_error) {
    // storage unavailable (tests, or the extension was updated): keep the last known values
  }

  globalThis.FlFeatures = Object.freeze({
    DEFAULTS,
    KEYS,
    // A feature is on unless the user switched it off.
    on(name) {
      const key = KEYS[name] || name;
      return values[key] !== false;
    },
  });
})();
