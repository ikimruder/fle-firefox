# Releasing a new Firefox version

1. Build the new Firefox version with a higher version number (the `update_url` stays `https://ikimruder.github.io/fle-firefox/updates.json`).
2. On addons.mozilla.org: FLE → Upload New Version → "On your own". Wait for Approved.
3. Download the signed `.xpi` from Manage Status & Versions.
4. In this repo:
   - add it as `fle-<version>.xpi` (Firefox updates from this one) and copy it over `FLE-for-Firefox.xpi` (the download button),
   - add `{ "version": "<version>", "update_link": "https://ikimruder.github.io/fle-firefox/fle-<version>.xpi" }` to the end of the list in `updates.json`,
   - change the version shown in `index.html` (`id="ver"`) and `README.md`.
5. Push. Installed copies update within a day.
