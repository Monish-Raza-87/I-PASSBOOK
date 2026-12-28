# 08 — Development Guide

## Running Locally

Since this is a vanilla HTML/CSS/JS app with no build tools:

```bash
# Recommended — no dependencies, cannot fail on a machine with no registry access
node tools/serve-local.mjs          # → http://localhost:3000/
node tools/serve-local.mjs 8080     # a different port

# Alternatives
python -m http.server 3000
npx serve -l 3000 -s                # downloads a package on first run
# ...or the VS Code Live Server extension: right-click index.html
```

> **Prefer `tools/serve-local.mjs`.** `npx serve` has to fetch the package on first
> run, and when that fails it fails **silently** — no error, no server, just a
> browser that cannot reach localhost. The script also sends
> `Cache-Control: no-store`, so an edited stylesheet is not served out of the
> browser's own cache.

Then open: `http://localhost:3000/?dev=1`

The `?dev=1` query parameter activates **dev auth bypass** — you'll be logged in as "Dev Tester" (with admin access) without needing a real account. This only works on `localhost`/`127.0.0.1`/`::1`.

Backend calls are left **unauthorized** in this mode (there is no session to attach),
so the app falls back to demo data. That is what makes it safe: **nothing done in a
`?dev=1` session can read or write the live Drive store.** It is for inspecting the
UI — layout, the palettes, the polish level — not for testing data.

> **Do not remove the dev bypass casually.** It is reachable only on localhost plus
> `?dev=1`, and it is the *only* way `smoke-boot.mjs` can boot the authenticated
> app shell in a real browser — phases 1 and 2 both depend on it entirely. The
> `shouldUseDevAuthBypass()` early return sits deliberately before the stored-session
> check, so the bypass wins even when a real session is present.

Deep links work too, because routing is hash-based:

```
http://localhost:3000/#/tickets          → the ticket list
http://localhost:3000/#/tickets/IR409    → that IR's passbook open
```

Note the service worker caches the shell aggressively. While editing CSS or JS,
either use a hard reload or unregister the SW in DevTools → Application.

## Deploying the Frontend

The app is static files with no build step. **The active live host is GitHub Pages at
`https://monish-raza-87.github.io/I-PASSBOOK/`** (the repository is public again; if
GitHub Pages is disabled after a private-repo period, re-enable it in Settings →
Pages → Deploy from branch `gh-pages` / root).

Cloudflare Pages was evaluated as a private-repo host and its scripts remain in
`tools/build-cloudflare-dist.mjs` / `tools/deploy-cloudflare.mjs`, but it is not the
active host while the repository is public. The Cloudflare build uses the same explicit
`SERVED` list as `tools/deploy-ghpages.mjs` and never ships `backend.gs`, `docs/` or
`tools/`.

Optionally, the Cloudflare Pages path builds `dist/` and uploads it with Wrangler:

```bash
npx wrangler login                              # once, on the deployment machine
node tools/build-cloudflare-dist.mjs            # build dist/ only
node tools/deploy-cloudflare.mjs               # build + deploy to Pages
node tools/deploy-cloudflare.mjs --dry-run     # build + explain, no upload
```

The default Pages project is `i-passbook-indrones` (override with
`--project-name` or `CF_PAGES_PROJECT`). Wrangler stores its OAuth token outside the
repository; no Cloudflare secret belongs in this repo. The build writes a `_headers`
file with `no-cache` for the shell/service worker and basic `nosniff`/referrer headers.

The active GitHub Pages path uses `tools/deploy-ghpages.mjs`:

```bash
node tools/deploy-ghpages.mjs                 # dry run - says exactly what would ship
node tools/deploy-ghpages.mjs --commit        # writes the commit on gh-pages (local)
node tools/deploy-ghpages.mjs --commit --push # ...and pushes. THIS IS THE DEPLOY.
```

It refuses to run with a dirty tree, enumerates the served set rather than globbing,
carries `.nojekyll` over, and warns when `CACHE_NAME` has not changed. Always dry-run
first; the push is the one command here that reaches users.

`CONFIG.APP_URL` in `backend.gs` must match the public app origin (`https://monish-raza-87.github.io/I-PASSBOOK/`),
and the Google OAuth client's Authorized JavaScript origins must include that origin for
Google sign-in. Both Apps Script deployments must be repasted after a `backend.gs` change.

### How a deploy reaches the devices already running the app

Two things not to forget on every deploy:

- **Bump `CACHE_NAME` in `sw.js`** (e.g. `ipassbook-v22` → `v23`) on any deploy that
  changes a cached asset, or returning users keep the stale shell. The service
  worker is stale-while-revalidate, so existing installs pick the new version up
  without a reinstall — one reload behind, which is why the bump matters. The deploy
  tool prints the old and new value and warns if they match.
- **`gh-pages` is not `main`.** Committing on `main` deploys nothing. Confirm the
  two are in sync before telling anyone it shipped — the dry run's commit line
  (`main <sha> → gh-pages <sha>`) is how you check, and `git ls-remote origin gh-pages`
  confirms what is actually live.

### How a deploy reaches the devices already running the app

Nobody has to be told, asked, or chased. The deploy **is** the announcement, and the
mechanism is three small things that only work together:

1. **`sw.js` never answers the version question from its own cache.** The app asks
   for `./sw.js` to find out whether a newer build is deployed — a same-origin,
   non-navigation request, which is exactly the shape the stale-while-revalidate
   branch serves out of cache. The Cache API ignores a request's `cache:` mode, so
   `cache: 'no-store'` on the probe cannot save it: `sw.js` has to exclude its own
   URL from that branch. **That exclusion looks like dead code and is not.** Without
   it the banner is right exactly once, and then lies for the life of the cache.
2. **A new `CACHE_NAME` is filled with fresh bodies.** Install fetches each SHELL
   entry through `new Request(u, { cache: 'reload' })`, which bypasses the browser's
   HTTP cache and refreshes it. GitHub Pages serves with a ~10-minute max-age, so a
   plain `cache.addAll` could move the version number while leaving the old `app.js`
   inside it.
3. **The page itself is told.** Nothing in the service-worker lifecycle reloads an
   open page, so `app.js` probes, shows a banner, and reloads **only** when someone
   taps Update.

The practical consequence for anyone shipping:

- **Bump `APP_VERSION` in `app.js` and `CACHE_NAME` in `sw.js` together.** A suite
  pins them to each other, and they are the two halves of the comparison that
  detects an update. Bumping also re-arms the one-per-version intro on every device.
- **Nobody needs an email, and nobody needs chasing.** A device on the old build
  shows the amber banner (`A new version of I-PASSBOOK is ready — vNN`) on its next
  open, or within ~5 minutes of the next foreground. Tapping it settles the new
  worker, calls `reg.update()`, and reloads.
- **To see who is where: 👥 User Access → Versions.** It reads the roster the modal
  already loads — no extra request — and groups people by the build they last signed
  in with, marking anyone behind the admin's own version. `not reported` means the
  account has not signed in since the field existed, or its device is running a
  cached `app.js` that predates it.
- **The version is honest by construction.** It is stamped by `stampSignin()` on the
  sign-in write that was already happening — zero extra Drive operations — and it is
  never blanked by a sign-in that cannot report one, because *that* device is the one
  worth looking at.

**Two limits, stated so they are not read as failures.** A device on a build older
than this mechanism cannot be handed the fix by it: that first hop per device may
need a manual refresh (or, once, clearing site data), and everything after it is
automatic. And on an **installed iOS home-screen app** the tap may not take until the
app is fully closed and reopened — that is the platform, not the build. If the version
does not move, the banner correctly reappears rather than claiming success.

## Deploying the Backend (GAS)

GAS separates the **editor** code from the **deployed** version that serves
`/exec`. There is no migration to sequence any more — the app's data lives in
Drive JSON files that the *deployed* code and the *editor* code read identically,
and the old backend never looks at `_store/`. So the order below is simply: set up
the store, then deploy.

**This is a NEW Apps Script project, under `monish.raza@indrones.com`.** The data
and the backend sit in one account, and `customer.relations@` is out of the
picture. See [05 — Configuration & Secrets](05 - Configuration & Secrets.md) for why.

> ### ⚠️ Where things stand now — read before following the steps below
>
> The project **exists and is live**: its `/exec` ends **`jQXatfT/exec`**, and
> `app.js` already points at it. So most of the original cutover below has already
> happened, and two of its steps are now **wrong for this project**:
>
> - **Do not create a new project, and do not use "New deployment".** For every
>   later deploy of *this* project, use **Deploy → Manage deployments → pencil →
>   New version**. A "New deployment" mints a different `/exec` and breaks every
>   installed client, because the URL lives in a cached `app.js`.
> - **The backend is now current too — done 2026-09-19.** Both halves are live:
>   `gh-pages` @ `f101611` (`CACHE_NAME` `ipassbook-v34`) serves the emailed-code
>   frontend and the live backend is the branch's `backend.gs`, so a password login
>   really does answer `otpRequired` and the code box appears. The steps below still
>   describe how to get there because they are how the next backend change ships.
>   **Deploy the backend last, never first** — new backend + old frontend is the
>   combination that locks everybody out, because the old frontend has nowhere to
>   type the code.
>
> **After the deploy, run `installArchiveTrigger()` once** from the editor, signed in
> as `monish.raza@indrones.com` — that is the account that owns the Drive folder, and
> the trigger executes as whoever installed it. Until you do, closed IR folders are
> archived only when `archiveClosedIRs()` is run by hand. Confirm exactly one trigger
> appears in the project's Triggers page; the function is idempotent, so a second run
> is safe but should add nothing.
>
> **Run `installKeepWarmTrigger()` once too** — same dropdown, any account. **This was
> done on 2026-09-23**; running it again is safe and answers *already installed — 1
> trigger(s) call `keepBackendWarm`. Nothing changed.* It creates
> an **every-minute** trigger calling `keepBackendWarm()`, an empty function whose
> whole job is to be an execution. Apps Script shuts a script down when nobody is
> using it and the next caller pays the entire start-up before a line of our code
> runs: measured on 2026-09-21 with the trivially cheap `ping` action, the first call
> after **5.5 minutes idle took 29.2 seconds**, and the calls behind it still took
> 15.2s and 22.4s — against **1.5–3.7s warm**. The frontend's `warmBackend()` overlaps
> that start-up with time the person was already spending on the sign-in screen, which
> only helps when they spend longer there than the start-up takes; this trigger is the
> half that removes the wait rather than hiding part of it. The interval must stay
> under the idle window, which is why it is one minute and not five — 5.5 minutes idle
> was *already cold*. `removeKeepWarmTrigger()` stops it, and it only ever deletes a
> trigger matched by handler name, so it cannot take the archive sweep with it.
> **Not verifiable from outside:** one trigger belongs to the script, and whether it
> also keeps the domain-scoped Google door warm cannot be observed from here — an
> unauthenticated request to that deployment is turned away by Google before any of
> our code runs. If the first sign-in of the day is still slow after this is
> installed, that assumption is the first thing to doubt.
>
> **Then run `installBackupTrigger()` once, followed by `runNightlyBackup()` once.**
> Same dropdown, signed in as `monish.raza@indrones.com`. The first creates the daily
> ~23:40 IST trigger; the second **proves it works** and is what gives the app a "last
> backup" line to show. Skipping the second leaves the health line reading *no backup
> has run yet* — and an installed-but-never-fired trigger is indistinguishable, from
> the outside, from one that does not work. The run prints what it wrote:
>
> ```
> Backup 2026-10-03: 38 file(s) read, 12 written, 20 IR(s), 18 account(s), rotated out 0 old folder(s).
> ```
>
> The two file numbers answer different questions, and **only the second is the one to
> watch**:
>
> - `read` is how much data there was. It **grows with the company** — roughly one per
>   IR plus its audit file — and always will. 38 on a 20-IR store is correct.
> - `written` is how many Drive files the run actually **created**. The bundling is
>   what holds this flat at roughly **12–20** however many IRs exist. If this number
>   starts climbing with the IR count, the bundling has been broken and the export is
>   back to one Drive file per store file — see the scaling note in
>   [04 — Backend API Reference](04 - Backend API Reference.md).
>
> `rotated out 0` is correct on a first run, because every kept folder is newer than
> the retention window.
>
> **Then run `rehearseRestore()` once.** Same dropdown. This is the one that proves the
> backup can actually be put *back*: it rebuilds a store from the newest dated archive
> into a scratch copy and reads it back. Run it **after** the first `runNightlyBackup()`
> — there has to be an archive to rehearse. It prints a report and ends in either
> `REHEARSAL PASSED` or `REHEARSAL FAILED`; **read the last line.** A failed rehearsal
> lists exactly what the archive is missing. Run it again whenever the shape of the
> store changes, and before you rely on a rollback.
>
> ```
> Restore rehearsal — 2026-10-03
>
> Source:  https://drive.google.com/drive/folders/<id>/I-PASSBOOK backups/2026-10-03
> Copy:    https://drive.google.com/drive/folders/<id>/I-PASSBOOK backups/_rehearsal
>
> Rebuilt 42 store file(s): one file per ticket, per audit log and per journal day.
> ...
> REHEARSAL PASSED — this archive rebuilds into a store the app can read.
> ```
>
> The copy lands in `_rehearsal/`, a folder inside `I-PASSBOOK backups` whose name is
> **not a date** — which is what keeps it out of the rotation's reach. It is
> overwritten on every run, so it never grows. It is **not** a restore of the live
> app: the live `_store/` is never touched, and a pinned test enforces that the
> rehearsal cannot name a live store path at all.


**Step 1 — one-time setup (run from the editor, before the deploy).**
1. Sign in to [script.google.com](https://script.google.com) **as
   `monish.raza@indrones.com`** and create a new project
2. Paste the contents of `backend.gs` — **do not deploy yet**
3. Update `CONFIG` values if Drive IDs change
4. Run, from the editor's function dropdown, in this order — pick the function and
   press **Run**. Its report appears in the **Execution log** (View → Execution log,
   or the panel at the bottom). Nothing else is printed, so an apparently blank run
   means *look at the log*, not that the function was silent: these functions log
   their reports precisely because the editor never displays a return value. The
   first run in a session asks for authorisation once — *Review permissions →
   Advanced → Go to project (unsafe) → Allow* — which is the `script.send_mail`
   scope the comment notifications need.
   - `initializeStore()` — creates `_store/` inside `CONFIG.DRIVE_ROOT_FOLDER_ID`,
     makes its three subfolders, sets the folder **Private (not link-shared)**, and
     seeds the empty files. It is idempotent by guard, not by accident: an existing
     file is left exactly as it is. **Confirm `_store/` appeared and is not shared.**
   - `seedDepartments()` — since v95 it **creates what is missing and touches
     nothing else**: not `revokes`, not `triage`, not `active`. Departments are the
     off-switch now, so an existing one is the owner's live setting and a re-seed must
     not be able to take edit away from anyone or hand it back. It reports `created`
     for what it added and, in words, that everything else was left alone — ending on
     a pointer to the real control (*"To take edit away, untick a section in User
     Access → Departments"*). `Triage` is still set on **create** for CR and
     Management. Nothing to read and no `dropped` list to fear: there is no rewrite.
   - `seedMemberships()` — adds one department edge per person. It **only ever
     adds** and says so; nothing is removed. Emails with no account are printed —
     the edge is correct and harmless, but those people cannot sign in yet.
   - `bootstrapAdmin()` — creates the admin account if missing as a passwordless
     account. If it exists only its status is ensured active. **Run this before
     handing out anything**; the admin signs in with their email and a 6-digit code.
   - `seedAccounts()` — creates **one passwordless account per seeded member** and
     reports each address. The roster is the union of `SEED_MEMBERSHIPS`, not a
     second list, so every department edge that `seedMemberships()` created has an
     account behind it. It is **additive**: an account that already exists is
     skipped, so re-running it is safe. Run it **after** `bootstrapAdmin()` — admin
     addresses are skipped here.
5. **Share the portal link and sign-in steps** — there is no password to copy out of
   the log: every account signs in with its email and a 6-digit code. **Never put
   credentials or codes in the repo — it is public.**

`maintenancePruneSessions()` and `maintenancePruneAuditLog()` are **anytime after
go-live**, not pre-flight — they are destructive and manual, and the audit trail is
evidence that must not shrink behind anyone's back.

The old pre-flight order (`migrateAddColumns` → `migrateAclReport` →
`bootstrapAdmin`, then a ~2-minute cutover window) existed because widening a
`DEPARTMENTS` tab would be read *positionally* by the still-live old backend and
misgrant every section, and because the `APP_DATA` merge rewrote rows the live app
was reading. Neither exists now: there are no columns and no rows, `_store/` is a
folder the old backend never looks at, and the store starts empty.

**Step 2 — deployment.**
1. Deploy → **New deployment** → Web app:
   - Execute as: **Me**
   - Who has access: **Anyone**
2. Copy the `/exec` URL.
3. Check `monish.raza@` has at least **view** access to the client's `Form Responses`
   sheet and the legacy workbook — the script reads both as the executing account.
   **Check this before the cutover, not during it.**
4. **Test the new URL on its own before touching the frontend**: a plain
   `?action=ping` in a browser tab, then `?action=getPassbook&irNumber=IR409` with a
   real token. Only once it answers correctly do `app.js` and `gh-pages` change —
   which keeps the frontend pointing at a working backend for the whole window.
5. Update `CONFIG.GAS_URL` in `app.js:13` to the new `/exec` URL, **bump
   `CACHE_NAME` in `sw.js`** (the URL constant lives in a cached asset), and
   **deploy the frontend** — `node tools/deploy-ghpages.mjs` to dry-run,
   then `--commit --push`. (The live value is `ipassbook-v19` and `main` already
   carries `v22`, so that bump is satisfied; the tool prints both and warns.)

> ⚠️ **This is the one project where "New deployment" is right.** The rule below —
> never create a new deployment, edit the existing one — protects the **existing**
> project's `/exec` URL. This project is new, so its URL is *expected* to differ, and
> the old project stays alive, untouched, as the rollback. For any *later* deploy of
> **this** project, edit the existing deployment.

**Step 2b — the Google door: a SECOND deployment of the same project.** Skip this
and Google sign-in is simply absent; nothing else about the app changes. Do it out
of order (after any number of primary re-deploys) and it still works — it only
needs *a* version, and it is fine for both deployments to serve the same one.

> **Any change to `backend.gs` must be re-deployed to BOTH deployments**, because the
> door's two halves run on different ones: `googleStart` is served by this one, and
> `googleExchange` by the primary. Publishing a new version to the primary alone leaves
> the door half-updated — the click leaves for a deployment still running the old code
> and comes back with a code the new primary may not understand. When in doubt, redeploy
> the primary first (it is the one every other request uses), then this one.

1. Deploy → **New deployment** → Web app, and here — the one place it is required —
   that is *not* the mistake Step 2's warning is about: the second deployment is
   **additive**, and the first one's `/exec` is not touched by it.
   - Description: `Google door`
   - Execute as: **Me**
   - Who has access: **Anyone within indrones.com**
2. Copy **that** `/exec` URL — not the first one — into `CONFIG.SSO_URL` in `app.js`
   (see [05](05 - Configuration & Secrets.md)), bump `CACHE_NAME`, and deploy the
   frontend.
3. Sign out and click **Sign in with Google**. You should land on a small I-PASSBOOK page
   saying *Signed in as you@indrones.com* with a **Continue to I-PASSBOOK** button; one
   tap puts you in. If the button does not appear at all, `CONFIG.SSO_URL` is empty. If it
   appears and the page says *"Google did not report an account for this browser"*, this
   deployment's access level is wrong: under plain "Anyone", `Session.getActiveUser()`
   returns `''` for every caller and the ladder refuses every time. Check the access level,
   not the code. If you tap Continue and get *"That Google sign-in link is no longer
   valid"*, the primary deployment is not serving the version that has `googleExchange` —
   see the note above. If instead you see a page of **HTML source code**, the deployment is
   serving a version older than the one that switched to `HtmlService` — `ContentService`
   cannot serve a page, and that is what a page served through it looks like.

> **Why a second deployment rather than flipping the first.** Google refuses a
> domain-restricted request at its own edge, before the script runs. Flipping the
> primary to domain-only would therefore kill the **password** door too, for exactly
> the people who need it: a shared machine with no Google session, and the external
> address in `CONFIG.EXTERNAL_EMAILS`, which no domain restriction admits. Two
> deployments, one script, two doors.
>
> **Why the door is opened by a NAVIGATION and not a `fetch`.** This is the one thing
> about this feature that is easy to "simplify" back into a bug. A background `fetch`
> from the gh-pages origin to the domain-scoped deployment is answered by Google with
> **401 before the script runs** — a cross-site background request does not carry the
> caller's Google session cookie, and no amount of CORS configuration on our side
> changes that, because the refusal happens above us. A **top-level navigation** to the
> same URL reports the caller perfectly. That is why the button sets `location.href`,
> and why the answer comes back as a one-time code in the URL fragment for the primary
> deployment to redeem. If you are ever tempted to replace it with a `fetch`, this
> paragraph is the reason not to.
>
> **Why the door ends with ONE TAP and not a redirect.** Also easy to "simplify" back
> into a bug, and it already was one. Apps Script cannot bounce a top-level window back
> on its own, twice over: `ContentService` has **no `HTML` mime type**, so a page served
> through it goes out as plain text and the user is shown the page's *source*; and since
> the September 2021 IFRAME sandbox change a script page may not navigate the top window
> without a user gesture, so a scripted `location.replace()` would move only Google's
> frame. The shipped version did both and failed silently — the Workspace identity was
> read and a real code was minted, and the user just saw code. So the door returns an
> `HtmlService` page carrying one `<a target="_top">` link the user taps (plus the
> secondary "not you" link described below). **Do not put a
> `<script>` or a `location.` assignment back into `handoffPage`**, and do not reach for
> `ContentService` to serve it — `tools/smoke-backend.mjs` pins both.
>
> Rolling back is deleting the `Google door` deployment and clearing `CONFIG.SSO_URL`.
> No code change, no data touched.
>
> **Why the sign-in starts at Google's account picker.** A phone with a personal Google
> account and a work one signed in feeds a web app the browser's **default** account, and
> Apps Script offers no way to ask for a different one — `authuser=0` is what you get. The
> door deployment admits only `indrones.com`, so a personal default is not merely the wrong
> person: Google refuses the request at its edge, before our code runs, and the person is
> left on a Google error page that says nothing we can act on. Nothing in the app can
> detect that, so the choice has to happen **before the browser leaves** — hence
> `googleStartUrl()` wraps `SSO_URL` in
> `https://accounts.google.com/AccountChooser?continue=…`. Do not "simplify" that back to
> the bare door URL: it silently restores the dead end for exactly the phones this exists
> for. The door's own page carries the same lever for the account that is merely the wrong
> one (`googleSwitchUrl`, built from the running deployment's own URL).
>
> **The return trip is covered, not blank.** Swapping the handed-back code for a session
> is one Apps Script round trip, and until it finishes there is no screen to show — so
> `index.html` raises `#sso-wait` **before paint** for a `#sso=` return and `app.js`
> clears it from `showAuth()` and `showApp()`. The owner's report was that the *sign-in
> form* showed through that gap. Two things not to "tidy up": do not turn the attribute
> gate into a class toggled from `app.js` (the form would flash underneath for exactly
> the round trip the screen exists to cover), and do not widen it from `'#sso='` to
> `'#sso'` (a `#ssoerr=` refusal has nothing to wait for — it must land on the form with
> the door's reason already on it). `tools/smoke-ui.mjs` pins both, and the attribute
> round trip itself.

**Step 3 — verify.** Hard-reload, sign in as the admin, complete the forced
password change, and open User Access — the footer must read `API v3`. If it does
not, the deployment was not the one `/exec` serves. Then check seven tabs
(`📋 Report` + six lettered), `sec-b` selected by default, the Overview rendering
its facts, timeline and legacy log, and 🕓 History opening. Then **save a section,
reload, and confirm it came back** — that is the round trip that proves the store
is writable, not just readable.

**Then sign in as a CR account and a Production account.** CR must see the Triage
button and have **no** section save enabled; Production must have Triage **hidden**
and B/C/D/E/G save-enabled with F read-only. This is the check that catches the
`sec-a` permission gap — the Overview is dropped for every non-admin if
`getPassbook` filters on a permission map that no longer contains `sec-a`, and the
admin testing it would never see the bug.

**Step 4 — users.** Every account is provisioned fresh, so distributing credentials
**is** the onboarding. Announce the day before and again at cutover, and deliver
each person's block individually — never nineteen passwords in one message.

**Step 5 — hygiene.** Delete the local credentials txt (or move it to a password
manager). Watch the GAS Executions panel for a day: the restructured `try/catch`
surfaces errors as JSON instead of silent HTML pages. **Keep the old Apps Script
project and the old spreadsheet for 30 days** — reverting the one line in `app.js`
and pushing returns the app to the old backend, with no data lost.

**The ejection check** (worth running once, because it is the failure mode the
Drive store introduced): rename `sessions.json` in `_store/`, confirm the app
reports a store error and does **not** sign anyone out, then rename it back. A
session store that cannot be read must never be reported as "your session died".

## Google Cloud Setup

**Required for the modern Google door (GIS); not required for the email-code door.**
Auth is otherwise handled entirely by `backend.gs`. The one Cloud Console object is a
**public OAuth 2.0 Web Client ID**, pasted into `CONFIG.GOOGLE_CLIENT_ID` in **both**
`app.js` and `backend.gs` (they must match — the backend checks the token's `aud`).
With it empty, the app falls back to the older domain-scoped `CONFIG.SSO_URL`
deployment and nothing else changes.

1. **Google Cloud Console → APIs & Services → OAuth consent screen.** User type
   **Internal** — the door only admits `@indrones.com`, so publishing externally would
   only widen the account picker. App name `I-PASSBOOK`, plus a support and a developer
   email.
2. **Credentials → Create credentials → OAuth client ID → Web application.** Add
   **Authorized JavaScript origins** (origins only, no path):
   - `https://monish-raza-87.github.io`
   - `https://i-passbook-indrones.pages.dev` only while Cloudflare Pages is an active alternate.
   - `http://localhost:8080` if the app is tested locally.
   No redirect URI is needed: GIS uses a popup and posts the credential back.
3. Copy the `…apps.googleusercontent.com` ID into both `CONFIG` objects and deploy
   both halves. A frontend with the ID and a backend without it answers every sign-in
   with "issued for a different app" **after** the account picker succeeds.

The verifier calls `https://oauth2.googleapis.com/tokeninfo`, so the Apps Script
project needs the `script.external_request` scope. After pasting `backend.gs`, run
**`authorizeGoogleVerifier()`** once in the editor and approve the prompt (it sends a
junk token on purpose; the graceful refusal is success), then deploy a new version of
the **main** deployment. That call is the **only** network request in the backend;
`smoke-backend.mjs` fails if a second one appears.

**Live configuration (2026-12-02; host back on GitHub Pages 2026-12-28).** Client ID
created in the `I-PASSBOOK APP` project, audience **Internal**. The app is served from
`https://monish-raza-87.github.io/I-PASSBOOK/`; keep that origin in the OAuth client's
Authorized JavaScript origins (add `https://i-passbook-indrones.pages.dev` only if the
optional Cloudflare Pages alternate is used). The same ID is in `app.js` and
`backend.gs`; `authorizeGoogleVerifier()` was approved and the main deployment updated.
Both the web and phone sign-ins were confirmed with Google's own account picker. The
old `/a/macros/indrones.com/` deployment is untouched and stays as the fallback.

The other Google Cloud–adjacent requirement is that the Apps Script deployment runs as
an account that can read the Sheets and Drive folders listed in `CONFIG` at the top of
`backend.gs`, and that it holds the `script.send_mail` scope for the email flows.

## Google Drive Setup

The app's data is **JSON files in Drive**, owned by `monish.raza@indrones.com`, in
one folder:

```
<STORE_ROOT_FOLDER_ID>/                     ← Script Property, since v13
├── IR409/  IR410/  …                       ← uploads, one FOLDER per ticket
└── _store/                                 ← Restricted. Staff never open this.
    ├── users.json      sessions.json       codes.json      attempts.json
    ├── access.json     { departments: {…}, memberships: {…} }
    ├── irs.json        { "IR409": {status, assignee, priority, category, …}, … }
    ├── ids.json        the Sheet + Drive file ids. NOT in git — see docs/05
    ├── config.json     { "team-directory": …, "inward-options": …, "iqc-config": … }
    ├── kb.json         { "<key>": {…} }
    ├── comments.json   { "all": { "items": [ … ] } }
    ├── sections/       IR409.json → { "sec-b": {…}, "sec-f": {…} }  +  index.json
    ├── audit/          IR409.jsonl — one JSON object per line, append-only
    │                   signins.jsonl — the same shape, for sign-ins (see docs/10)
    ├── journal/        2026-10-03.jsonl — one line per WRITE, one file per day.
    │                   An index (who/when/what/which keys), never the values
    ├── backup.json     the last nightly export's outcome — read by getBackupHealth
    └── backups/        <store>-<yyyy-MM-dd-HHmmss>.json — always a NEW file

<STORE_ROOT_FOLDER_ID>/I-PASSBOOK backups/    ← SIBLING of _store/
├── 2026-10-03/       raw/ (restore source) · csv/ · a Sheet · _manifest.json
│                     14 daily · 8 weekly · 12 monthly · one a year, forever
└── _rehearsal/       what rehearseRestore() rebuilt from the newest archive.
                      NOT named for a date, so the rotation never reaches it, and
                      overwritten on every run — it never grows
```

Everything is created by `initializeStore()` — there is no `getOrCreate*`
function any more, and **no read path may create a file**. A read that silently
brought `users.json` into existence would turn a misconfigured deploy into an empty
store, and an empty `users.json` is every account missing at once.

Three rules that the code and the suites both enforce:

- **`_store/` is Restricted; upload files are shared individually.** The upload
  *folders* are link-shared (as they always were) and each uploaded **file** gets
  `ANYONE_WITH_LINK` on itself, so links in a passbook keep working. `_store/` —
  password hashes, salts, session tokens — is `PRIVATE` / `NONE`. This is the one
  place where the sheet→file move could have weakened security, and it is closed by
  folder placement rather than by a new mechanism.
- **Every store write replaces ONE KEY, never the file.** All five subjects resolve
  to "a JSON object that maps a key to a fields object", so `saveSection` does
  `store[sectionId] = fields`. `writeJson('config.json', fields)` would wipe the
  team directory and the dropdown config; `writeJson('irs.json', row)` would wipe
  the workflow state of all 450 tickets. See "THE ONE STORE PATH" in `backend.gs`.
- **`readJson` returns `null` only for a file that provably is not there.** An empty
  file, an unreadable file or a `JSON.parse` failure **throws**. There is
  deliberately no `fallback` argument: a corrupt `users.json` that read as "no
  accounts" would have the very next `createUser` persist that emptiness plus one
  account.

Three more details that are load-bearing:

- **`sections/index.json` maps IR → file id, and is read via `getFileById`** — a
  direct fetch. `getFilesByName` is a Drive *search* and is eventually consistent:
  a miss right after a create would write a second `IR409.json` and silently fork the
  ticket. The name search survives only as a self-healing fallback, and a
  multi-match is resolved by **newest**, never arbitrarily. For the same reason
  `writeIR` **refuses** to write without a file id.
- **The lock is not optional.** Drive has no transactions, no atomic append and no
  compare-and-set: every write is a whole-file `setContent`, so two concurrent
  writers that each read before the other wrote lose one of the two saves. In the
  sheet version two saves upserted two separate *rows* and could not clobber each
  other, so this is a genuine new cost of the move. `withRowLock` therefore covers
  the **read** as well as the write, and inside it a read is always
  `readJsonLocked` — never the memoised `readJson`, whose copy may predate the lock.
- **A store file's id is remembered, so a lookup is not a search.** Every read and
  every write resolves its file by name, and `getFilesByName` is a Drive *search* —
  measured against the live deployment on 2026-09-22 at about **0.37s**, against
  1.8s for a call that does no work at all and 0.9s on top of that for one lock plus
  one search plus one download. A Google sign-in resolved five files twice each and
  paid **eleven searches**, which was most of the 8-10 second wait reported from the
  field. `findStoreFile` now asks `CacheService` for the id first and resolves it
  with `getFileById` — the same direct fetch `sections/index.json` uses — falling
  back to the search whenever anything about that fails. Read `findStoreFile`'s own
  comment before changing it: only the **id** may be cached and never a record (the
  content must still come from Drive inside the caller's lock), the key carries the
  root folder id so a re-pointed config cannot inherit the old folder's files, a
  missing file is never remembered as absent, and every cache call is inside a
  try/catch because a cache may be evicted or refuse to answer at all. `smoke-store.mjs`
  counts the searches a real exchange performs — **11 before, 0 warm, 4 with the
  cache emptied** — so a change that quietly stops caching, or one that makes a
  sign-in depend on the cache, fails there rather than in the field.

### The two read-only input Sheets

These are **inputs**, not stores. Nothing in the app writes to either. **The browser
never reads either one** — both go through the token-gated backend, and both files are
restricted, so the backend reads them as their owner. The addresses live **only** in
`backend.gs`; `app.js` names neither.

| Sheet | `CONFIG` key | Used for |
|---|---|---|
| Customer Support Form (External) (Responses) | `IR_REPO_SHEET_ID` | tab `Form Responses` only — `listIRs` returns it as a grid the frontend maps |
| Legacy workbook | `LEGACY_SHEET_ID` | the 🏛 Legacy read-only view — `listLegacyIRs` for the index, `getLegacyIR` for one record |

`SpreadsheetApp` appears in exactly three functions — `listIRs()`, `listLegacyIRs()`
and `getLegacyIR()` — and the suites assert that, because a fourth appearance would
mean the app is writing to a sheet again. None of the three writes.

## Project Conventions

- **No semicolons** in `app.js` (mostly) — consistent with the existing style
- **Design tokens for all colours and sizes** — never a raw hex or px in
  `base.css` / `components.css` / `views.css`; see [09 — Design System](09 - Design System.md)
- **Mobile-first** — always test on phone viewport first
- **Dev bypass** — always use `?dev=1` for local development
- **Status field** — IR status on the index is **app-owned** (`__IRS__`) and **every
  ticket starts Open**. A ticket with no store row reads Open by derivation; the Sheet's
  Col D is never read as a stage (`initialStatus` is carried and read by nothing), and
  there is no first-sight seed — `seedIRState()` was removed 2026-10-03. See
  [02 — Architecture & Data Flow](02 - Architecture & Data Flow.md). `a_overallStatus`
  in Section A is still saved and the legacy log still shows it, but nothing reads it
  back as the badge's truth. The 14 status *values* are written by the customer Google
  Form and are never renamed; `STATUS_CATEGORIES` maps them to Frappe's
  Open/Paused/Resolved/Closed **categories** for pill colouring
- **The IR list has ONE read** — `action=listIRs`, token-gated, which returns the
  sheet as a grid that `mapSheetRows()` turns into records. There is no direct Sheet
  read any more; do not add one back. See [07 — Known Issues](07 - Known Issues & TODO.md)
- **Shell DOM is static** — `app.js` captures twelve element references at parse
  time (`app.js:699-726` — 28 of them), so `index.html` must keep those ids and `app.js` must
  stay a plain end-of-body `<script src>` (never `type="module"`/`defer`)
- **View state is inline** — `renderLayout()` is the only place that writes
  `indexView`/`detailView`/`backBtn` display, and it must keep writing *inline*
  styles: `applySectionAccessGating` selects `.tab:not([style*="display: none"])` — with a
  `:not([data-intake])` exclusion, because the 📋 Report tab is never hidden and
  would otherwise always win that fallback. There is no longer a boot-level access
  gate (`applyAccessGating` was deleted with `role: 'none'`); what remains is
  per-section **edit** gating inside an open passbook.
- **The auth screen must not depend on lazily-created ids.** `#password-change` is
  a full-screen sibling of `#app-container`, not a child, for the same reason
  `#request-access` was: nothing in the shell may be reachable while it is up.
  If you add a parse-time `const X = document.getElementById(...)` for a screen
  that is only rendered later, `smoke-shell.mjs` will fail — and it is right to.

## Tests

There is no test framework and no build step; the suites are plain node scripts
that run the real `app.js` and report one verdict:

```bash
node tools/smoke-all.mjs        # every suite
node tools/smoke-intake.mjs     # one suite
```

| Suite | Approach |
|---|---|
| `tools/harness.mjs` | Shared: evaluates `app.js` under a stubbed DOM in `node:vm` and returns a `__T` object built from getters appended in the same lexical scope. Because `app.js` has no exports, this is the only way to reach into it — and running the file is itself half the test, since every parse-time `getElementById` and module-level statement executes for real. Opt into `splitStorage: true` when a suite needs `localStorage` and `sessionStorage` to be genuinely separate stores; the default aliases them to one. |
| `tools/smoke-shell.mjs` | Derives the ids `app.js` reads **from its source** and asserts each exists in `index.html`; tab/pane counts; the `<script>` contract; stylesheet cascade order; token-only CSS; and the two-step purge UI |
| `tools/smoke-ir-state.mjs` | `__IRS__` load / merge / ownership |
| `tools/smoke-intake.mjs` | The Sheet column map, the 📋 Report rendering, and escaping — including the ticket-list card, rendered from the public Form's serial field and from `__IRS__` status/priority. Asserts on rendered output (no injected attribute, no `javascript:` anchor), not on the source |
| `tools/smoke-access.mjs` | The access model: view+comment for everyone, **edit for every staff account by default**, a department's revoke taking it away, **deny-wins** as its own case, admin bypass, and the un-loaded-access fallback failing **closed on writes** |
| `tools/smoke-session.mjs` | Uses `splitStorage`: the token is in `localStorage` and survives a `sessionStorage` wipe; `clearLocalAuth()` empties both stores and stops the nudge poll; the poll **restarts** after an in-page re-login; and `confirmSessionAlive()` resolves **true** when fetch rejects |
| `tools/smoke-backend.mjs` | Regex over `backend.gs`, which cannot run in Node: deleted machinery is really gone, the owner's constants hold, the router dispatches nothing outside `try`, the must-change branch returns before any session is minted, the sentinel **allowlist** is an allowlist, **every** `MailApp.sendEmail` site is quota-checked (walked to its enclosing function — a flat scan would pass on a truncated window), and **no positional column layout survives**: every `SpreadsheetApp.` site is walked to its enclosing function and must be one of the two read-only inputs, and every store function is asserted free of `getRange`/`getRows`/`appendRow`/`setValues`/`USER_HEADS`/`userCol`/`ensureHeaders`. Its `fnBody()` helper requires `(` after a function name, so `createUser` cannot silently match `createUserRow`. Phase 1's shape is pinned here too, including the rehearsal's load-bearing property — that **no helper it is built from may name a live store path**, which is what makes "it rehearses on a copy" structural rather than a promise. |
| `tools/smoke-store.mjs` | **Executes** the real `backend.gs` under a fake Drive platform in `node:vm` and calls the store functions for real — the only suite that can prove *behaviour* here. It pins both halves of the lock claim (the read is inside it, and a racing save is refused rather than lost), the one-key write (`__IRS__` patch leaves IR410 intact; `iqc-config` leaves `team-directory`), `readJson`'s throw-don't-fallback contract, the audit landing **after** the data write and per-ticket, `getPassbook` through the index, the name-lookup-miss that no longer forks a ticket, `assertRealIR` refusing a path-shaped IR, `purgeUsers` backing up before it destroys, `sessionCheck` failing **open**, and uploads landing in the root IR folder with only the **file** link-shared. Phase 1 runs here too: the journal line written by the very save it describes, the export's bounded file count, the rotation over 400 days, the failure path — and **the restore rehearsal** driven over a real archive, asserting the live store is byte-for-byte unchanged, that a missing file *and* a corrupt file are both caught, and that the ticket index comes back **rebuilt** (its ids resolve in the copy) rather than copied. |
| `tools/smoke-boot.mjs` | **Real headless Chrome** (`--headless=new --dump-dom --virtual-time-budget`), served from a local `http.createServer`. Phase 1 boots the real app; phase 2 synthesizes a fixture page with `window.fetch` stubbed to return a crafted CSV, proving the whole chain reaches the DOM; phase 3 loads the app with the dev bypass **off** — the signed-out login screen every new employee starts on — and asserts the deleted sign-up controls are absent from the DOM entirely, not merely hidden. Exits 0 with a `SKIP` line if no Chrome is found. |

`node --check` does not understand the `.gs` extension. To syntax-check the
backend, copy it to a `.js` file first:

```bash
cp backend.gs /tmp/backend-check.js && node --check /tmp/backend-check.js
```

**Know what `smoke-backend.mjs` can and cannot prove.** It is a regex suite over
the source, so it asserts that the code is *shaped* a certain way — never that it
*behaves* that way. Real defects the earlier regex-only checks missed included the
uncapped nudge mail path; the temp-password expiry and reset bugs they named are gone
with the password flow itself. The lesson stands: shape checks alone are not enough.

For anything store-shaped or concurrency-shaped, the honest move is
**`tools/smoke-store.mjs`**, which already stubs the Apps Script globals
(`SpreadsheetApp` / `MailApp` / `Utilities` / `LockService` + a fake `DriveApp`) and
*actually calls* the function. Add a case there. It found two production bugs the
regex suite could not: `sec-g` sitting in `RETIRED_SECTION_IDS` (so every PDI
Report save was refused), and a ticket-forking name lookup on the write path. If
the thing you are changing cannot be executed there either, hand it to a second
reviewer with that instruction. More regex cases will not find it.

**When you add a suite, name it `tools/smoke-*.mjs`** — `smoke-all.mjs` discovers
suites by that pattern. Suites must be independent and exit non-zero on failure.

Two rules the tests enforce that are easy to break by accident:

- Every id `app.js` touches at parse time must exist in `index.html`, or the app
  dies before it starts. `smoke-shell.mjs` parses the source for this rather than
  keeping a hand-written list that would drift.
- The 📋 Report pane must contain **no** `<input>`, `<textarea>` or `<select>`. It
  is the client's original report; an editable control there would imply the app
  edits it.