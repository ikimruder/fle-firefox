# Releasing a new Firefox version

Automatic. Put the new Firefox build in `src/` with a higher `version` in `src/manifest.json` and push to `main`.

The **Sign and publish** workflow (`.github/workflows/release.yml`) then:

1. sends `src/` to addons.mozilla.org to be signed as an unlisted add-on (secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`),
2. waits for approval and downloads the signed `.xpi`,
3. adds it as `fle-<version>.xpi` and `FLE-for-Firefox.xpi`, adds it to `updates.json`, and updates the version on the page and README,
4. commits that back to `main`.

Installed copies update within a day (Firefox checks `updates.json` daily; `about:addons` → gear → Check for Updates does it now).

If a run times out waiting for Mozilla, run it again from the Actions tab: it picks up the already-submitted version instead of submitting it twice.
