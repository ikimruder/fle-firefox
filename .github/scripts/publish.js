'use strict';
// Puts a signed .xpi on the page: fle-<version>.xpi (what Firefox updates from), FLE-for-Firefox.xpi
// (the Download button), a new entry in updates.json, and the version shown on the page and README.
// Usage: node publish.js <version> <dir with the signed .xpi>
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [version, dir] = process.argv.slice(2);
const ID = 'fle@flyluxury.com';
const xpi = fs.readdirSync(dir).filter((name) => name.endsWith('.xpi')).map((name) => path.join(dir, name))[0];
if (!xpi) throw new Error(`No signed .xpi in ${dir}`);

// Check it's Mozilla-signed and the right add-on and version.
const listing = execFileSync('unzip', ['-l', xpi], { encoding: 'utf8' });
if (!/META-INF\/cose\.sig/.test(listing) || !/META-INF\/mozilla\.rsa/.test(listing)) throw new Error('The .xpi is not signed by Mozilla');
const manifest = JSON.parse(execFileSync('unzip', ['-p', xpi, 'manifest.json'], { encoding: 'utf8' }));
const gecko = (manifest.browser_specific_settings || {}).gecko || {};
if (manifest.version !== version || gecko.id !== ID) throw new Error(`The .xpi is ${gecko.id} ${manifest.version}, expected ${ID} ${version}`);

fs.copyFileSync(xpi, `fle-${version}.xpi`);
fs.copyFileSync(xpi, 'FLE-for-Firefox.xpi');

const feed = JSON.parse(fs.readFileSync('updates.json', 'utf8'));
const updates = feed.addons[ID].updates;
if (!updates.some((entry) => entry.version === version)) {
  updates.push({ version, update_link: `https://ikimruder.github.io/fle-firefox/fle-${version}.xpi` });
}
fs.writeFileSync('updates.json', `${JSON.stringify(feed, null, 2)}\n`);

for (const [file, pattern] of [['index.html', /(id="ver">)[^<]*(<)/], ['README.md', /(Version <b>)[^<]*(<\/b>)/]]) {
  const text = fs.readFileSync(file, 'utf8');
  if (!pattern.test(text)) throw new Error(`Couldn't find the version in ${file}`);
  fs.writeFileSync(file, text.replace(pattern, `$1${version}$2`));
}
console.log(`Published ${version}.`);
