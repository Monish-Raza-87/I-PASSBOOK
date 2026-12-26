// Build a Cloudflare Pages-ready folder from the same explicit SERVED list
// tools/deploy-ghpages.mjs publishes. No globs: backend.gs, docs/ and tools/
// can never leak into the public static bundle.
//
//   node tools/build-cloudflare-dist.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const deploySrc = fs.readFileSync(path.join(ROOT, 'tools', 'deploy-ghpages.mjs'), 'utf8');
const m = deploySrc.match(/const SERVED = (\[[\s\S]*?\n\])/);
if (!m) {
  console.error('Could not read SERVED from tools/deploy-ghpages.mjs');
  process.exit(1);
}
const SERVED = vm.runInNewContext('(' + m[1] + ')', Object.create(null), { timeout: 1000 });
if (!Array.isArray(SERVED) || !SERVED.length || !SERVED.every(p => typeof p === 'string')) {
  console.error('SERVED in tools/deploy-ghpages.mjs is not a non-empty string array');
  process.exit(1);
}

const OUT = path.join(ROOT, 'dist');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let total = 0, copied = 0;
for (const rel of SERVED) {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) {
    console.error('Missing served file: ' + rel);
    process.exit(1);
  }
  const dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  total += fs.statSync(dst).size;
  copied++;
}

// Cloudflare Pages reads _headers from the output root. Keep the shell and
// service worker revalidated; the service worker itself butter-controls the
// offline shell. Do not add a restrictive CSP here (the app uses inline
// handlers and the vendored PDF loader).
const headers = [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '',
  '/index.html',
  '  Cache-Control: no-cache, must-revalidate',
  '',
  '/customer.html',
  '  Cache-Control: no-cache, must-revalidate',
  '',
  '/sw.js',
  '  Cache-Control: no-cache, no-store, must-revalidate',
  '',
  '/manifest.json',
  '  Cache-Control: no-cache, must-revalidate',
  '',
].join('\n');
fs.writeFileSync(path.join(OUT, '_headers'), headers, 'utf8');

console.log(`Cloudflare Pages dist built: ${copied} files, ${(total / 1048576).toFixed(2)} MB → dist/`);
console.log('  _headers: no-cache for shell/sw, nosniff + referrer policy globally');
