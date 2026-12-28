// Smoke test for the Cloudflare Pages deployment path.
//
//   node tools/smoke-cloudflare.mjs

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeReporter } from './harness.mjs';

const r = makeReporter();
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

r.head('GitHub Pages is the active host; Cloudflare Pages remains an optional path');
r.ok('the backend APP_URL and the manifest both point at the GitHub Pages origin',
  /APP_URL:\s*'https:\/\/monish-raza-87\.github\.io\/I-PASSBOOK\/'/.test(read('backend.gs')) &&
  /https:\/\/monish-raza-87\.github\.io\/I-PASSBOOK\/manifest\.json/.test(read('manifest.json')));
r.ok('the deployment docs name GitHub Pages as active and keep Cloudflare commands optional',
  /GitHub Pages/.test(read('docs/08 - Development Guide.md')) &&
  /deploy-cloudflare\.mjs/.test(read('docs/08 - Development Guide.md')));
r.ok('the build script reuses the explicit SERVED list and builds only dist/',
  /const SERVED = /.test(read('tools/build-cloudflare-dist.mjs')) &&
  /const OUT = path\.join\(ROOT, 'dist'\)/.test(read('tools/build-cloudflare-dist.mjs')) &&
  !/readdirSync[\s\S]{0,100}SERVED/.test(read('tools/build-cloudflare-dist.mjs')));
r.ok('the deploy script targets Wrangler pages deploy with no embedded secret',
  /wrangler',\s*'pages',\s*'deploy',\s*'dist'/.test(read('tools/deploy-cloudflare.mjs')) &&
  !/CLOUDFLARE_API_TOKEN\s*=\s*['"][^'"]+['"]/.test(read('tools/deploy-cloudflare.mjs')));

r.head('the dist build excludes private/server files and sets shell headers');
{
  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-cloudflare-dist.mjs')], {
    cwd: ROOT, encoding: 'utf8',
  });
  r.ok('build-cloudflare-dist exits cleanly', run.status === 0, run.stderr || run.stdout);
  const dist = path.join(ROOT, 'dist');
  r.ok('dist contains the app shell and worker',
    fs.existsSync(path.join(dist, 'index.html')) && fs.existsSync(path.join(dist, 'sw.js')));
  r.ok('dist omits backend.gs, docs and tools',
    !fs.existsSync(path.join(dist, 'backend.gs')) &&
    !fs.existsSync(path.join(dist, 'docs')) &&
    !fs.existsSync(path.join(dist, 'tools')));
  const headers = fs.readFileSync(path.join(dist, '_headers'), 'utf8');
  r.ok('_headers keeps sw.js and index.html fresh and sets nosniff',
    /\/sw\.js[\s\S]*no-cache/.test(headers) && /\/index\.html[\s\S]*no-cache/.test(headers) &&
    /X-Content-Type-Options:\s*nosniff/.test(headers));
  const files = fs.readdirSync(dist).filter(f => f.endsWith('.html'));
  r.ok('built the expected standalone pages', files.includes('index.html') && files.includes('customer.html'));
}

r.finish();
