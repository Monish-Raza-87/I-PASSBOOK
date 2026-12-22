#!/usr/bin/env node
// ============================================================
// deploy-ghpages.mjs — publish `main`'s servable files to `gh-pages`
// ============================================================
//
// `gh-pages` is an ORPHAN branch: a second root commit holding only the served
// files, not a merge of `main`. So deploying is not a build — it is "copy the
// files that are served, commit them there, push". Doing that by hand across ten
// files is where a launch breaks: miss one CSS file and the app ships broken.
//
// This uses git PLUMBING (read-tree / update-index / write-tree / commit-tree) so
// it never checks out `gh-pages`, never touches your working tree, and never moves
// you off the branch you are on. Nothing is written until you pass a flag:
//
//   node tools/deploy-ghpages.mjs                 # dry run — says what would ship
//   node tools/deploy-ghpages.mjs --commit        # writes the commit on gh-pages
//   node tools/deploy-ghpages.mjs --commit --push # ...and pushes it (THIS DEPLOYS)
//
// It refuses to run with a dirty working tree, because deploying a file that is
// not committed is how `gh-pages` drifts from `main`.
//
// Bump CACHE_NAME in sw.js BEFORE running with --push. The service worker is
// stale-while-revalidate, so returning users stay one load behind until the name
// changes; the script warns loudly when it did not.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SOURCE = process.env.DEPLOY_SOURCE || 'main'
const TARGET = 'gh-pages'

// The served set, enumerated rather than globbed on purpose: a glob over the repo
// would ship backend.gs or docs/ to a public site the day someone adds a file.
//
// `preview/` is the UI review — four design directions, a chooser and three boards, built by
// tools/build-ui-options.mjs. It is served because the owner reviews it on his
// phone, and it is deliberately NOT in sw.js's SHELL: it is not part of the app,
// and precaching eight mock pages into every install would be a cost with no
// benefit. It is eight files plus one stylesheet, listed here one by one, which is
// also what makes deleting the whole directory later a two-line change.
//
// `plan.html` and `inspector.html` are documents the owner reads on his phone,
// not part of the app — the build plan, and the Inspector's rule book he ticks
// off. Each carries its own styles and loads nothing at all, so neither can drift
// when the app's tokens change, and like `preview/` both stay out of sw.js's SHELL.
//
// `backup.html` is the same shape for the same reason: one line, its own styles, no
// app code. It answers "did the backup run last night?" without a sign-in, which is
// the only way that question survives sign-in being the thing that broke. It reaches
// the backend through the one public action, `backupPulse`.
//
// `terms.html` and `privacy.html` are the two legal pages the sign-in screen's
// "Terms & Conditions and Privacy Policy" line points at. They were absent for far
// too long: the line was shown as text and linked nowhere, which is worse than not
// showing it at all. They follow the same rule as `backup.html` — own styles, no
// scripts, no app code — because a legal page must still open on the day the app
// itself is what is broken. Both stay out of sw.js's SHELL for the same reason
// `faq.html` does: a reader opens them once, so precaching them is a cost with no
// benefit.
const SERVED = [
  'app.js',
  'backup.html',
  'base.css',
  'chat.css',
  'chat.js',
  'components.css',
  'customer.html',
  'dataflash.js',
  'tlog.js',
  'photo.js',
  'faq-content.js',
  'faq.html',
  'i18n.js',
  'inventory-catalog.js',
  'index.html',
  'industrial.css',
  'inspector.html',
  // The film landing: its layer, its two buttons, and the films. Desktop plays
  // sigma100.mp4 full-bleed; phones fill the screen with a wall of landscape 16:9
  // tiles using the lighter mobile cuts and each film's poster frame.
  'landing.css',
  'landing.js',
  'assets/films/sigma100.mp4',
  'assets/films/sigma100-poster.jpg',
  'assets/films/sigma100-mobile.mp4',
  'assets/films/sigma25g-mobile.mp4',
  'assets/films/sigma25g-poster.jpg',
  'assets/films/sigma25pro-mobile.mp4',
  'assets/films/sigma25pro-poster.jpg',
  'manifest.json',
  'palette.css',
  'plan.html',
  // The customer portal's two halves. They are NOT in sw.js's shell (a cached copy of
  // somebody's tickets is the one thing the shell must never hand out); they are fetched
  // at runtime by customer.html and by the app's customer mode.
  'portal.css',
  'portal.js',
  'privacy.html',
  'pwa.js',
  'sw.js',
  'terms.html',
  'theme.css',
  'tokens.css',
  'views.css',
  'vendor/pdf-lib.min.js',
  'preview/index.html',
  'preview/a.html',
  'preview/b.html',
  'preview/c.html',
  'preview/d.html',
  'preview/parts.html',
  'preview/empty.html',
  'preview/board.html',
  'preview/app-theme-preview.html',
  'preview/voice-samples.html',
  // The intro video, demonstrated both ways on one page, so the owner can watch the
  // MOTION on his own phone before choosing. A still frame cannot answer it — the whole
  // complaint was "the video was playing in a box", which is a question about a rectangle
  // in motion — and his phone cannot open any third-party host. Regenerate with
  // `node tools/build-video-options.mjs`; it slices the real sign-in screen out of
  // index.html, so it cannot drift from the screen it is asking about.
  'preview/video.html',
  'preview/preview.css',
  // The launch-wall idea cards: eight standalone review mocks the owner opens one by one
  // on desktop or phone. Not part of the app and not in sw.js's SHELL.
  'preview/wall-ideas/index.html',
  'preview/wall-ideas/01-staggered-tiles.html',
  'preview/wall-ideas/02-visible-only-tiles.html',
  'preview/wall-ideas/03-soft-tile-seams.html',
  'preview/wall-ideas/04-network-aware-lite-wall.html',
  'preview/wall-ideas/05-indrones-glass-accents.html',
  'preview/wall-ideas/06-pause-films-control.html',
  'preview/wall-ideas/07-install-prompt-placement.html',
  'preview/wall-ideas/08-caption-free-cuts.html',
  // Customer-portal theme review: three standalone options + chooser.
  'preview/customer-portal/index.html',
  'preview/customer-portal/option-1-hybrid.html',
  'preview/customer-portal/option-2-full-cool-dark.html',
  'preview/customer-portal/option-3-cool-paper.html',
  'preview/customer-portal/portal-theme-preview.css',
  'preview/customer-portal/portal-color-themes.css',
  'preview/customer-portal/landing-1-split-focus.html',
  'preview/customer-portal/landing-2-centered-monument.html',
  'preview/customer-portal/landing-3-index-rail.html',
  'preview/customer-portal/landing-4-staggered-ledger.html',
  'preview/customer-portal/portal-landing-variants.css',
  // Self-hosted Inter (no third-party font requests).
  'assets/fonts/inter.css',
  'assets/fonts/inter-latin.woff2',
  'assets/fonts/inter-latin-ext.woff2',
  'assets/apple-touch-icon.png',
  // The brand panel's two grounds. BOTH ARE DEPLOYED, because the choice between them is
  // still open — `data-ground` on the panel is one word, and the loser's PNG goes from
  // here in the same change that deletes its CSS block. See base.css's THE BRAND PANEL.
  // They are backgrounds rather than <img> tags, which is exactly why they need listing
  // here rather than turning up because something points at them: nothing greps for a
  // url() in a stylesheet.
  'assets/brand-panel-dark.png',
  'assets/brand-panel-light.png',
  'assets/brand-intro.mp4',
  // The phone's post-film lockup, referenced from base.css's --landing-mark-mobile.
  'assets/brand-lockup-telemetry.png',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-mark.png',
  'assets/icon-mark-silver.png'
]

// Present on gh-pages but not in the repo's main tree — carried over untouched.
const CARRY = ['.nojekyll']

// Files to DELETE from gh-pages. The build below starts from `read-tree TARGET`,
// which carries over EVERYTHING already published — so a file simply dropped
// from SERVED would linger there forever, still downloadable, still in every
// clone. Anything that is genuinely dead belongs here instead.
//
// The intro this replaced: nothing references it any more, so it is pure dead weight.
//
// THE TWO intro_ipassbookv2 CUTS ARE THE 2026-10-10 RETIREMENT and they go for the same
// reason. The sign-in screen no longer plays a full-screen splash; the video plays in
// ONE HALF of a split screen whose other half is usable from the first frame, and it is
// a single 16:9 cut named assets/brand-intro.mp4. The portrait cut existed to gate a
// phone, and phones are no longer shown the video at all — see base.css's .brand-stage.
// That is ~12.6 MB of dead video out for the 1.56 MB in.
//
// logo.png goes too. It was standing in as the app icon, but it is a letterhead
// — not square, and carrying the company address and phone number — so at the
// 192px a home screen asks for it was a grey smear. The real icon set above
// replaces it and sw.js no longer precaches it.
const PRUNE = [
  'assets/Indrones Intro v2.mp4',
  'assets/intro_ipassbookv2.mp4',
  'assets/intro_ipassbookv2_mobile.mp4',
  'assets/logo.png'
]

const argv = process.argv.slice(2)
const doCommit = argv.includes('--commit')
const doPush = argv.includes('--push')

if (doPush && !doCommit) {
  console.error('--push implies --commit; pass both.')
  process.exit(1)
}

const git = (args, opts = {}) =>
  execFileSync('git', args, { encoding: 'utf8', ...opts }).trim()

const tryGit = (args, opts = {}) => {
  // stderr 'ignore' because the expected misses here (`.nojekyll` is on `gh-pages`
  // but not in `main`'s tree) print a `fatal:` that reads like a real failure.
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts
    }).trim()
  } catch { return null }
}

function fail(msg) {
  console.error('\n  ✘ ' + msg + '\n')
  process.exit(1)
}

// ── Preconditions ────────────────────────────────────────────────────────────

const dirty = git(['status', '--porcelain'])
if (dirty) {
  fail('Working tree is not clean — commit first, so `gh-pages` matches `main`:\n\n' +
       dirty.split('\n').map(l => '      ' + l).join('\n'))
}

if (tryGit(['rev-parse', '--verify', TARGET]) === null) {
  fail(`No local \`${TARGET}\` branch. Check it out first.`)
}

if (tryGit(['rev-parse', '--verify', SOURCE]) === null) {
  fail(`No \`${SOURCE}\` branch.`)
}

// ── What would change ────────────────────────────────────────────────────────

const blobAt = (ref, path) => tryGit(['rev-parse', `${ref}:${path}`])

const changed = []
const missing = []

for (const path of SERVED) {
  const src = blobAt(SOURCE, path)
  if (src === null) { missing.push(path); continue }
  if (blobAt(TARGET, path) !== src) changed.push(path)
}

if (missing.length) {
  fail(`Not in \`${SOURCE}\`:\n` + missing.map(p => '      ' + p).join('\n'))
}

// ── The CACHE_NAME check — the one that bites in the field ───────────────────

const cacheName = ref => {
  const src = tryGit(['show', `${ref}:sw.js`])
  const m = src && src.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)
  return m ? m[1] : null
}

const srcCache = cacheName(SOURCE)
const tgtCache = cacheName(TARGET)

console.log(`\n  ${SOURCE} → ${TARGET}`)
console.log(`  commit   ${git(['rev-parse', '--short', SOURCE])} → ${git(['rev-parse', '--short', TARGET])}`)
console.log(`  files    ${SERVED.length} served, ${changed.length} to update`)
for (const path of changed) console.log(`             · ${path}`)
if (!changed.length) console.log('             (already identical — nothing to deploy)')
console.log(`  carry    ${CARRY.join(', ')}`)
if (PRUNE.length) console.log(`  prune    ${PRUNE.join(', ')}`)
console.log(`  cache    ${tgtCache} → ${srcCache}`)

let warned = false
if (srcCache === tgtCache) {
  console.log('\n  ⚠  CACHE_NAME is UNCHANGED — returning users keep the stale shell\n' +
              '     for a load. Bump it in sw.js before deploying.')
  warned = true
}

if (!changed.length) {
  console.log('\n  Nothing to do.\n')
  process.exit(0)
}

if (!doCommit) {
  console.log('\n  Dry run. Re-run with --commit (and --push) to deploy.\n')
  process.exit(0)
}

// ── Build the tree without touching the working tree ─────────────────────────

const tmpIndex = join(mkdtempSync(join(tmpdir(), 'ipb-deploy-')), 'index')
const idxEnv = { ...process.env, GIT_INDEX_FILE: tmpIndex }

try {
  git(['read-tree', TARGET], { env: idxEnv })

  for (const path of [...SERVED, ...CARRY]) {
    const blob = blobAt(SOURCE, path) ?? blobAt(TARGET, path)
    if (blob === null) continue
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], { env: idxEnv })
  }

  for (const path of PRUNE) {
    git(['update-index', '--force-remove', '--', path], { env: idxEnv })
  }

  const tree = git(['write-tree'], { env: idxEnv })
  const parent = git(['rev-parse', TARGET])
  const subject = `Deploy: ${git(['log', '-1', '--format=%s', SOURCE])}`

  const body = [
    subject,
    '',
    `Published from ${SOURCE} ${git(['rev-parse', '--short', SOURCE])}.`,
    `Served files: ${SERVED.length}${changed.length ? `, updated: ${changed.join(', ')}` : ''}.`,
    `CACHE_NAME: ${tgtCache} -> ${srcCache}.`,
    '',
    'Generated by tools/deploy-ghpages.mjs',
    '',
    'Co-Authored-By: Claude Code <noreply@anthropic.com>'
  ].join('\n')

  const commit = git(['commit-tree', tree, '-p', parent, '-m', body])
  git(['update-ref', `refs/heads/${TARGET}`, commit])

  console.log(`\n  ✔ committed to ${TARGET}: ${git(['rev-parse', '--short', commit])}`)

  if (doPush) {
    git(['push', 'origin', TARGET])
    console.log(`  ✔ pushed — this IS the deploy. Hard-reload and verify.\n`)
  } else {
    console.log(`  Not pushed. Re-run with --commit --push, or:\n` +
                `      git push origin ${TARGET}\n`)
  }
} finally {
  try { rmSync(join(tmpIndex, '..'), { recursive: true, force: true }) } catch {}
}

if (warned) process.exitCode = 0
