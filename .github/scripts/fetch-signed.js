'use strict';
// Fallback when `web-ext sign` stops early (it timed out, or this version was already submitted):
// waits for Mozilla to approve the version, then downloads its signed .xpi.
// Usage: node fetch-signed.js <version> <out dir>   (needs AMO_JWT_ISSUER and AMO_JWT_SECRET)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const [version, outDir] = process.argv.slice(2);
const ISSUER = process.env.AMO_JWT_ISSUER;
const SECRET = process.env.AMO_JWT_SECRET;
const API = `https://addons.mozilla.org/api/v5/addons/addon/fle@flyluxury.com/versions/v${version}/`;
const WAIT_MS = 60 * 60 * 1000;

const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64({ iss: ISSUER, jti: crypto.randomUUID(), iat: now, exp: now + 60 });
  const signature = crypto.createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url');
  return `JWT ${head}.${body}.${signature}`;
}

(async () => {
  if (!version || !outDir || !ISSUER || !SECRET) throw new Error('usage: fetch-signed.js <version> <out dir>, with the AMO secrets set');
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const answer = await fetch(API, { headers: { Authorization: token() } });
    if (answer.ok) {
      const file = (await answer.json()).file;
      if (file && file.status === 'public' && file.url) {
        const download = await fetch(file.url, { headers: { Authorization: token() } });
        if (!download.ok) throw new Error(`download failed: HTTP ${download.status}`);
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, `fle-${version}.xpi`), Buffer.from(await download.arrayBuffer()));
        console.log(`Downloaded the signed ${version}.`);
        return;
      }
      console.log(`Waiting for Mozilla: file status is ${file ? file.status : 'unknown'}.`);
    } else {
      console.log(`AMO answered HTTP ${answer.status}; trying again.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 30000));
  }
  throw new Error(`Version ${version} wasn't signed within 60 minutes. Run this workflow again later.`);
})().catch((error) => {
  console.error(`::error::${error.message}`);
  process.exit(1);
});
