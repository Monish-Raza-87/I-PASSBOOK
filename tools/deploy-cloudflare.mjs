// Deploy the static PWA bundle to Cloudflare Pages using Wrangler.
//
//   npx wrangler login                       (once, opens browser)
//   node tools/deploy-cloudflare.mjs         (build dist/ + deploy)
//   node tools/deploy-cloudflare.mjs --dry-run
//   node tools/deploy-cloudflare.mjs --project-name i-passbook-indrones --branch main
//
// Requires the Cloudflare account that owns the Pages project. No secret is
// stored in this repository; Wrangler keeps its own OAuth token outside it.
// Backend Apps Script + Google Drive remain the system of record.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const noBuild = argv.includes('--no-build');
let project = process.env.CF_PAGES_PROJECT || 'i-passbook-indrones';
let branch = process.env.CF_PAGES_BRANCH || 'main';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--project-name' && argv[i + 1]) { project = argv[++i]; }
  else if (argv[i].startsWith('--project-name=')) project = argv[i].slice('--project-name='.length);
  else if (argv[i] === '--branch' && argv[i + 1]) { branch = argv[++i]; }
  else if (argv[i].startsWith('--branch=')) branch = argv[i].slice('--branch='.length);
}
if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(project)) {
  console.error('Invalid Pages project name: ' + project + ' (lowercase letters, digits, hyphens)');
  process.exit(2);
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
    ...opts,
  });
}

if (!noBuild) {
  const built = run(process.execPath, [path.join(ROOT, 'tools', 'build-cloudflare-dist.mjs')], { shell: false });
  if (built.status !== 0) process.exit(built.status || 1);
}

const dist = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html')) || !fs.existsSync(path.join(dist, 'sw.js'))) {
  console.error('dist/ is missing index.html or sw.js — run tools/build-cloudflare-dist.mjs first');
  process.exit(1);
}

if (dryRun) {
  console.log(`\nCloudflare Pages dry run: dist/ ready for project "${project}" (branch "${branch}").`);
  console.log('Next: npx wrangler login  (if not logged in), then run without --dry-run.\n');
  process.exit(0);
}

console.log(`\nDeploying dist/ to Cloudflare Pages project "${project}" on branch "${branch}" ...`);
const npxArgs = ['--yes', 'wrangler', 'pages', 'deploy', 'dist', '--project-name', project, '--branch', branch];
const r = run('npx', npxArgs);
process.exit(r.status === null ? 1 : r.status);
