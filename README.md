# FLE for Firefox

Install page and update feed for the Firefox version of FLE (unlisted on addons.mozilla.org).

- Install page: https://ikimruder.github.io/fle-firefox/
- Update feed (the add-on's `update_url`): https://ikimruder.github.io/fle-firefox/updates.json

## Releasing a new version

1. Build the new Firefox version with a higher version number.
2. Upload it on addons.mozilla.org (FLE → Upload New Version, "On your own") and wait for Approved.
3. Download the signed `.xpi` from Manage Status & Versions.
4. Add it here as `fle-<version>.xpi`, add an entry for it to `updates.json`, and point the button in `index.html` to it.

Firefox picks the update up within a day.
