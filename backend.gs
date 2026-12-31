// ============================================================
//  I-PASSBOOK — Google Apps Script Backend (backend.gs)
//
//  TWO deployments of this one script, and both are required:
//
//  1. THE MAIN ONE — Execute as: Me → Who has access: Anyone.
//     Serves every action the app makes, including password sign-in with its
//     emailed code. Its /exec URL is the one in the frontend's CONFIG.GAS_URL and
//     must NOT change. It has to stay on "Anyone": an address outside the domain
//     (see the externalEmails key in `_store/ids.json`), and any machine with no
//     Google session, can
//     only get in through this door, and a domain restriction blocks the request
//     at Google's edge before this script ever runs.
//
//  2. THE GOOGLE DOOR — same script, same version, Execute as: Me →
//     Who has access: Anyone within <domain>. It serves ONLY googleStart, reached
//     by the browser NAVIGATING to it, and its /exec URL goes in the frontend's
//     CONFIG.SSO_URL. The domain restriction is what makes Session.getActiveUser()
//     report the caller: under "Anyone" it returns '' and the action refuses.
//     Delete this deployment and Google sign-in disappears; nothing else is
//     affected.
//
//     WHY A NAVIGATION AND NOT A BACKGROUND CALL — measured, not assumed. A page
//     on a different address (the gh-pages app) calling this URL with fetch() gets
//     **401** from Google before this script runs, because the caller's Google
//     session is not attached to a cross-site background request; the identical
//     URL opened as a navigation gets through and reports the caller. So the door
//     is a CLICK that leaves the page for about a second and comes straight back
//     with a one-time handoff code. googleExchange (a POST on deployment 1, which
//     is "Anyone") swaps that code for a session. See docs/10.
// ============================================================

// ──────────────────────────────────────────────────────────────────────────────
// ADMIN TASK RUNNER (CONFIG follows below)
// ============================================================
//  ADMIN TASK RUNNER
//  The Apps Script function picker is large. Change ADMIN_TASK below, then run
//  A0_RUN_ADMIN_TASK(). A0_... sorts first in the picker.
// ============================================================
var ADMIN_TASK = 'planAppUploadMigration';
var ADMIN_IR = '';
var ADMIN_THREAD_ID = '';
var ADMIN_MESSAGE_ID = '';

function A0_RUN_ADMIN_TASK() {
  var tasks = {
    listTasks: function () {
      return report('ADMIN TASKS: ' + Object.keys(tasks).sort().join(', '));
    },
    setIRConfirmationThread: function () {
      return setIRConfirmationThread(ADMIN_IR, ADMIN_THREAD_ID, ADMIN_MESSAGE_ID);
    },
    planAppUploadMigration: planAppUploadMigration,
    migrateAppUploadsToByIdApply: migrateAppUploadsToByIdApply,
    mergeEmailConversationsApply: mergeEmailConversationsApply,
    startEmailMergeApply: startEmailMergeApply,
    showEmailMergeProgress: showEmailMergeProgress,
    searchEmailSourceForIRApply: searchEmailSourceForIRApply,
    importEmailEvidenceForIRApply: function () { return importEmailEvidenceForIRApply(ADMIN_IR); },
    auditEmailEvidenceForIR: function () { return auditEmailEvidenceForIR(ADMIN_IR); },
    auditEmailEvidenceBackfill: auditEmailEvidenceBackfill,
    backfillEmailEvidenceApply: backfillEmailEvidenceApply,
    resetEmailEvidenceBackfill: resetEmailEvidenceBackfill,
    stopEmailEvidenceBackfill: stopEmailEvidenceBackfill,
    showEmailEvidenceBackfillProgress: showEmailEvidenceBackfillProgress,
    showEmailEvidenceBackfillStatus: showEmailEvidenceBackfillStatus,
    resetEmailSyncCursor: resetEmailSyncCursor,
    syncNewEmailApply: syncNewEmailApply,
    installDailyEmailSync: installDailyEmailSync,
    removeDailyEmailSync: removeDailyEmailSync,
    installDailyEmailIngest: installDailyEmailIngest,
    removeDailyEmailIngest: removeDailyEmailIngest,
    auditFormResponseEvidence: auditFormResponseEvidence,
    importFormResponseEvidenceApply: importFormResponseEvidenceApply,
    auditEmailCoverage: auditEmailCoverage,
    auditIRRegistry: auditIRRegistry,
    auditNightlyBackup: auditNightlyBackup,
    auditSerialNomenclature: auditSerialNomenclature,
    seedIRRegistry: seedIRRegistry,
    seedEmailCoverageApply: seedEmailCoverageApply,
    installEmailSearchAutoRun: installEmailSearchAutoRun,
    removeEmailSearchAutoRun: removeEmailSearchAutoRun,
    installEmailMergeAutoRun: installEmailMergeAutoRun,
    removeEmailMergeAutoRun: removeEmailMergeAutoRun
  };
  var name = String(ADMIN_TASK || '').trim();
  var fn = tasks[name];
  if (!fn) {
    return report('ADMIN TASK: unknown "' + name + '". Valid: ' + Object.keys(tasks).sort().join(', '));
  }
  report('ADMIN TASK: ' + name);
  return fn();
}

// ──────────────────────────────────────────────────────────────────────────────
// ⚠ THIS FILE IS IN A PUBLIC REPOSITORY. Every Sheet and Drive FOLDER ID that used
// to sit in this block has been moved out of the source and into private storage,
// because a public ID plus a share setting that slips is exactly how the intake
// sheet became readable to the world for two days in October 2026.
//
//   · the four Sheet/Drive identifiers -> `_store/ids.json`, read by storeIds()
//     and requireStoreId() below; seeded once by seedStoreIds() from the editor.
//   · the `_store/` root folder ID  -> the STORE_ROOT_FOLDER_ID Script Property.
//     It CANNOT live in ids.json: you cannot read that file without already
//     knowing which folder holds it. See getRootFolder().
//
// The TAB NAMES below stay: a tab name is not an address and gives nothing away.
// If you are adding a new file id, put it in `_store/ids.json` — never here.
var CONFIG = {
  // The IR Repository sheet (Form Responses tab) — source of new IR records.
  //
  // Only the file and the tab are named. The COLUMN NUMBERS that used to sit here
  // are gone on purpose (2026-10-03): they were a second, positional copy of the
  // sheet's layout, and the frontend already owns a better one — INTAKE_FIELDS in
  // app.js matches columns by HEADER SUBSTRING, so a reworded Form question or an
  // inserted column cannot silently shift every field by one. Two copies of the
  // same layout is one copy too many, and the row[13] kind of read is exactly how
  // a sheet layout rots. listIRs now hands over the grid and lets that one table
  // decide what each column means.
  //
  // The FILE ID is `_store/ids.json` → `irRepoSheetId` (requireStoreId).
  IR_REPO_TAB:      'Form Responses',
  // The email crawl's own tab, in the SAME spreadsheet as the intake above. Written
  // by a script that lives OUTSIDE this repo — see listIRThreads for why that decides
  // how its columns are matched. Read-only here, always.
  IR_EMAIL_TAB:     'Email_Index',

  // The client directory the register's CONTACTS are seeded from — "Indrones Client
  // Information Directory (I-CID)", its `Drones` tab. One row per airframe, and it is
  // the only place a serial number is tied to a customer, a contact PERSON, an email
  // and a city.
  //
  // READ ONCE, BY seedCompanyContacts(). Nothing at runtime reads it: the register is
  // `_store/companies.json`, and this sheet is an INPUT to building it, exactly as the
  // intake sheet is. So a wrong or emptied value here costs a seed run and never a
  // customer's tickets. Leave the key out of ids.json and that seed reports "not
  // configured" rather than throwing.
  //
  // ⚠ THE ID WAS IN A PUBLIC REPOSITORY UNTIL 2026-10-17 and is now `_store/ids.json`
  // → `clientDirectorySheetId`. It is a client directory — names, contact people and
  // mailboxes — and the ID in public plus a link-share is exactly how the intake sheet
  // became readable to the world for two days in October 2026. The sheet must STILL
  // stay Restricted; moving the id only means a mistake here stops being reachable by
  // anyone who read this repo. If the seed's first run reports a login page instead of
  // rows, the share setting is what has changed.
  CLIENT_DIRECTORY_TAB:      'Drones',

  // ── THE APP'S OWN STORE ──────────────────────────────────────────────────────
  // There is no app spreadsheet any more. Everything the app owns — accounts,
  // sessions, the access matrix, every saved section, the audit trail — lives as
  // JSON files in `_store/` inside the folder named by the STORE_ROOT_FOLDER_ID
  // Script Property. The ONLY spreadsheet left is the client's Form Responses
  // sheet, which is an INPUT, never a store.
  //
  // The folder belongs to monish.raza@indrones.com, who owns it outright, so the
  // store is not inside an account that several people share. The script must be
  // deployed from THAT account (Deploy → Execute as: Me), because it writes here
  // as whoever runs it.
  //
  // ⚠ THE FOLDER ID LIVES IN A SCRIPT PROPERTY, NOT HERE, and cannot move into
  // `_store/ids.json`: reading that file needs the folder first. A missing or
  // mistyped property fails EVERY action, including backupPulse — the one read
  // built to work when sign-in is broken. Set it once, from the editor.
  // The store's own folder is a SIBLING of the per-IR upload folders (IR409/, …).
  // It must stay Restricted: the upload FILES are set to anyone-with-link one by
  // one, so their links keep working while this one holds password hashes. See
  // initializeStore().
  STORE_FOLDER_NAME: '_store',

  // Where a closed IR's own folder goes, a sibling of `_store/` and of the live
  // per-IR folders. The owner binds this one to the company server so the data
  // syncs off Drive; nothing here erases anything yet. See archiveClosedIRs().
  ARCHIVE_FOLDER_NAME: 'Archive IRs',

  // ── THE BACKUPS ──────────────────────────────────────────────────────────────
  // Where the nightly export writes, as a SIBLING of `_store/` and of the live
  // per-IR folders — beside `Archive IRs`, never inside `_store/`.
  //
  // WHY IT IS NOT INSIDE `_store/`. Two reasons, and the second is the one that
  // matters. `_store/` is PRIVATE because it holds password hashes and session
  // tokens (see initializeStore), and a backup folder nobody can open by hand is
  // not a backup. And this is the folder the owner points their server-side sync
  // at, so it has to be somewhere they would think to look, next to the data it
  // copies — not buried in a folder named after the program's internals.
  //
  // ⚠️ It must NOT be pointed at the LIVE folders. Mirroring the working data in
  // realtime would copy an accident within seconds, which is the opposite of what
  // a backup is for. See runNightlyBackup().
  BACKUP_FOLDER_NAME: 'I-PASSBOOK backups',

  // How long the nightly export is allowed to run before it gives up and records a
  // failure. Apps Script kills a script at six minutes, and a kill produces NO
  // record anywhere — the job simply never appears to have run, which is the one
  // failure shape that a "last backup" line cannot report. Checking the clock
  // ourselves turns a silent kill into a reported failure.
  BACKUP_BUDGET_MS: 240000,

  // The rotation: 14 daily, 8 weekly, 12 monthly, one per year forever. Roughly
  // 625 MB steady and FLAT forever, against about 55 GB over ten years if every
  // night were kept — which would have filled the whole Google account. See
  // pruneBackups().
  BACKUP_KEEP_DAILY: 14,
  BACKUP_KEEP_WEEKLY: 8,
  BACKUP_KEEP_MONTHLY: 12,

  // How old the last backup may be before the public status page calls it stale.
  // The run is scheduled daily at ~23:40 IST, so a healthy record is under 24h old
  // and anything past a day and a half means a night was MISSED rather than merely
  // late. It is deliberately generous: a red light that is usually amber is a light
  // nobody looks at.
  BACKUP_STALE_MS: 36 * 3600 * 1000,

  ALLOWED_DOMAIN: 'indrones.com',

  // Google Identity Services (the modern "Sign in with Google"). The SAME Client ID
  // must be in app.js's CONFIG.GOOGLE_CLIENT_ID. It is public by design; this copy
  // exists only so the backend can check the ID token's `aud` (a token minted for
  // another app must not be accepted). Empty = the new door is off and the app falls
  // back to the old domain-scoped deployment, if one is configured.
  GOOGLE_CLIENT_ID: '225269149510-o4ub3td6f469jc3cio2aj8feolcqdqo1.apps.googleusercontent.com',


  // Bump this whenever the action set or a response shape changes. `ping` reports
  // it, so a cached frontend talking to a newer backend (or vice versa) can say so
  // in words a human can act on instead of failing as "Unknown action".
  //
  // v3 = the Drive-JSON store. The response SHAPES are unchanged from v2; what
  // changed is where the data lives. It is bumped anyway because the store moved
  // accounts, so a v2 client and a v3 deployment are genuinely different things
  // and the footer check in docs/08 is how an operator tells them apart.
  //
  // v4 = the passwordless login (email → emailed code, no password at all) and
  // the quick-unlock devices (devices.json, deviceRegister / deviceUnlock), plus
  // one active session per account minted everywhere sessions are minted.
  //
  // v5 = Phase 1, the safety net: the change journal (journal/YYYY-MM-DD.jsonl,
  // written inside the same lock as the save), the nightly export with its
  // rotation, and the new admin action getBackupHealth. `listIRs` also hands over a
  // GRID rather than finished records, and `getLegacyIR` is new — both from Phase 0.
  //
  // The restore rehearsal (rehearseRestore) is part of the same version and is
  // deliberately NOT a bump: it is run from the editor, adds no action and changes no
  // response, so a v5 deployment with it and a v5 deployment without are the same
  // thing to every client. It is told apart by being in the function dropdown.
  //
  // v6 = `backupPulse`, the one PUBLIC read of backup health, so a page outside the
  // app can answer "was there a backup last night?" without a sign-in. It returns two
  // fields and nothing else. See the note on it — the smallness is the design.
  //
  // v7 = `__CONFIG__`/analyser became writable, so the flight-log limits live in the
  // private store instead of in the published dataflash.js. No new action and no
  // changed response — the bump is here so the app can TELL whether the backend it is
  // talking to can hold the config, and say "the latest backend needs pasting" instead
  // of letting a save vanish into a whitelist rejection. The numbers it holds are
  // Indrones' operating data and must never be committed; see the Log limits panel.
  //
  // v8 = CUSTOMER ACCOUNTS. An account may now be scoped to one company, and role
  // became three-valued (`admin` / `customer` / `user`). This bump is not cosmetic
  // like v6 and v7: an older backend does not merely lack the feature, it ANSWERS a
  // customer's token with the whole repository — a sentinel read bypasses the section
  // filter (see getPassbook), `getAuditLog`/`getLegacyIR` trust any IR number, and any
  // signed-in user may write `__IRS__`. So the frontend must never let a customer
  // account exist against a deployment answering less than 8, and the portal gates
  // its signed-in half on exactly this number.
  // v9 = THE TEAM ROSTER. A new read-only action, `listTeam`, answers ANY signed-in
  // user with the active staff accounts — a name and a mailbox, and nothing else — so
  // the Allot panel's "Assigned to" picker can offer the real staff instead of the
  // three hand-seeded directory entries. It is deliberately NOT `listUsers`: that one
  // is requireAdmin because it carries password state, temp-password flags and the
  // whole permission matrix, and the people who allot tickets are ordinary CR
  // accounts. No existing response changes, so the halves are INDEPENDENT here in a
  // way they were not at v8: a v9 frontend meeting a v8 backend simply gets no roster
  // and keeps the directory it already has, and a v8 frontend meeting a v9 backend
  // never calls it at all.
  //
  // v10 = THE EMAIL INDEX. `listIRThreads` reads the Email_Index tab built by a script
  // that lives outside this repo, so the per-ticket activity timeline can show the mail
  // threads for an IR. Read-only, one action, no changed response.
  //
  // v11 = COSTING IS A SECTION. `SECTION_KEYS` gained `sec-cost`, split out of `sec-d`
  // on 2026-10-13 and shown to users as Section D; `SEED_GRANTS` gained it for the five
  // departments that already held `sec-d`. ⚠ Unlike v6/v7/v9 this one is NOT independent:
  // an older backend does not know the id, so `getEffectiveAccess` grants nobody edit on
  // it — EXCEPT an admin, whom `saveSection` skips the ACL for entirely and whom
  // `getPassbook`'s read filter also exempts. So on an un-pasted deployment the owner
  // sees Costing work perfectly while everyone else gets a read-only pane. The frontend
  // carries a guard that reads this key's presence and says so rather than letting the
  // difference be discovered by a colleague; see backendKnowsSection in app.js.
  //
  // v12 = THE COMPANY REGISTER. `_store/companies.json` becomes the source of truth for
  // who a customer may be scoped to, and scoping matches a ticket's company cell against
  // the registered name OR any of its aliases (see companySheetNames). Two new admin
  // actions, `saveCompany` and `deleteCompany`, and `listUsers` gains a `companies` key.
  //
  // ⚠ NOT INDEPENDENT, and in the opposite direction from v11: an older backend does not
  // KNOW the register, so it scopes by the raw stored string alone. That is why every
  // register name keeps the sheet's own spelling as an alias — a v12 register meeting a
  // v11 backend still resolves every existing scope, because the plain string it would
  // have used is still one of the spellings. What breaks is only a CORRECTED name that
  // dropped its old spelling, and `saveCompany` adds that alias automatically. A v11
  // frontend meeting a v12 backend simply never calls the two new actions and shows the
  // old IR-derived dropdown; nothing regresses, because the register only ever narrows
  // the list of names an admin picks FROM — the scope written is still a plain string.
  // v13 = NO FILE IDs IN THE SOURCE. The four Sheet/Drive identifiers and the external
  // address list left `CONFIG` for `_store/ids.json`, and the `_store/` root folder id
  // left it for the STORE_ROOT_FOLDER_ID Script Property — because this file is in a
  // PUBLIC repository and a public id plus a slipping share setting is a leak (see the
  // note on storeIds()). Readers now go through storeIds() / requireStoreId().
  //
  // ⚠ THIS ONE HAS A DEPLOY PREREQUISITE, unlike every version before it. Code alone is
  // not a working deploy: the Script Property must be set and seedStoreIds() run, or
  // EVERY store-backed action fails with a named error. And `ping` CANNOT confirm the
  // deploy — it is pre-auth and touches no store, so it answers 13 happily with the
  // property unset. Confirm with `listIRs` instead. See docs/05.
  //
  // v14 = THE INSPECTOR'S CORRECTION LEDGER. `_store/corrections.json` records the
  // one thing the app could not decide by itself: how a serial or a reporter name
  // should READ once CR has chosen. `listIRs` carries the ledger (staff only), and
  // two actions write it: `saveCorrection` and `deleteCorrection`, both gated to an
  // admin or a member of the `cr` department. Nothing is written to the intake
  // Sheet; deleting an entry restores the raw value exactly.
  //
  // ⚠ NOT INDEPENDENT, and the degradation is quiet by design: an older backend
  // sends no `corrections` key, the frontend reads that as "no corrections", and
  // the DETERMINISTIC serial fix still runs because it needs no store at all. So a
  // v14 frontend on a v13 backend shows corrected serials and no manual entries.
  //
  // v15 = I-PASSBOOK POSTMAN SENDS. `sendPostmaster` posts ONE collected digest to CR (and
  // the admins), never one message per finding. Three refusals live inside it: an
  // empty digest is not sent, a second post inside two hours is refused, and the
  // daily mail ceiling still applies. Recipients are the `cr` memberships plus
  // ADMIN_EMAILS, filtered through isMailRecipientAllowed — a client cannot name a
  // recipient. The frontend's `Post to CR` is the only caller, and it confirms
  // first. There is NO automatic clock: the every-2-hours trigger is a separate
  // install and is deliberately not in this file.
  // 16 = saveCorrection keys a person by the NAME on the ticket, not the mailbox
  //      that filed it (one manager files for a whole team). Provenance only.
  // 17 = a post is NUMBERED. `sendPostmaster` keeps a permanent counter in Script
  //      Properties and sends "I-PASSBOOK POSTMAN BRINGS POST NO. #NNN TO CR" as the
  //      subject, so a pile of posts can always be referenced one by one. The sender
  //      name is I-PASSBOOK POSTMAN, and the post number is also the body's first line.
  // 18 = a reporter is the NAME on the IR paired with the address it came from, and
  //      CR can name a MAILBOX (`person:e:<address>`) for the rows that name nobody.
  //      That correction only ever fills a blank: an IR that names a person keeps it.
  // 19 = CR can name ONE ticket (`person:ir:IR342`). It is the only rule that can
  //      tell three tickets filed from one shared mailbox apart, so it is applied last.
  // 20 = the customer portal's own store and corrections.
  // 21 = I-INSPECTOR's save-failure notice (`reportInspectorAlert`): a failed auto-save
  //      tells the person on screen AND the admin by mail, through the one notice path.
  // 22 = the evidence folder. `getPassbook` gains `folderUrl` for staff (never for a
  //      customer), resolved under the owner's "By ID" folder. Additive and safe on an
  //      older frontend, but it IS a response-shape change, so it is bumped here.
  //      `setByIdFolder` and the two audits are editor-run and add no route.
  // 29 = THE LOG ANALYSER READS FROM THE IR FOLDER. `listIREvidence` and
  //      `getIREvidenceFile` are staff-only reads under `By ID/IRxxx`, so the
  //      analyser can read a .bin/.log/.tlog already filed against a ticket
  //      instead of downloading it and uploading it again. Additive, but a new
  //      action set, so it is bumped.
  // 30 = LARGE LOGS ARE READ IN RANGES. `getIREvidenceChunk` slices a Drive log
  //      with the API's Range header, so an 80 MB DataFlash file can be streamed
  //      into the analyser without a 100 MB JSON response. New action = bump.
  // 33 = THE LOG-FOLDER INVENTORY CARRIES FILE IDS AND CHECKED-NO-LOG FOLDERS.
  //      `listIRLogFolders` now returns `scanned` plus each positive folder's file
  //      metadata (so choosing an IR needs no folder read), and accepts `irs=` to
  //      check newly reported IRs by themselves. Response shape change = bump.
  API_VERSION: 33,

  // The ONE admin. Admins bypass every permission check and are the only accounts
  // that can provision people, set department grants or reset passwords. Must
  // match the frontend ADMIN_EMAILS.
  ADMIN_EMAILS: ['monish.raza@indrones.com'],

  // The deployed app's own address, used for ONE thing: building the deep link in
  // an admin notification email (see sendAdminNotice / irDeepLink).
  //
  // It is a CONFIG value and never a client-supplied one. A URL that a client hands
  // us and we then put in an email the admin trusts is a phishing vector — the
  // admin sees the app's own sender name and clicks whatever the link says. So the
  // link is assembled here, from this constant alone. Blank it (or leave it blank
  // on a fresh clone) and the email simply carries no link.
  //
  // The app routes by hash, so a ticket link is APP_URL + '#/tickets/IR409'.
  APP_URL: 'https://monish-raza-87.github.io/I-PASSBOOK/',

  // Session lifetime, in HOURS — one working day (8h30m). Minted at sign-in and
  // ABSOLUTE: it does not slide on use, so an active user is still signed out at
  // the end of the shift and signs in again the next morning.
  //
  // This replaced a 30-day sliding session, which is a deliberate reversal: the
  // daily sign-in is what gives the sign-in code below something to protect, and
  // a session that slides forward on every request never expires for exactly the
  // people who use the app most.
  //
  // Every sign-in path, including quick unlock, uses this same lifetime. There is
  // no client-selectable long-lived/persistent session.
  SESSION_HOURS: 8.5,

  // Every account signs in the same way: email  a 6-digit code  session.
  // There are no passwords and no temporary passwords.
  // NON-Indrones addresses that are allowed to exist as accounts. There is no
  // self-signup any more, so this is NOT an allowlist — it exists so the
  // @indrones.com recipient guard in sendNudgeEmail doesn't silently lock these
  // people out of their own comment notifications.
  //
  // ⚠ MOVED to `_store/ids.json` → `externalEmails` (2026-10-17): a third party's
  // real mailbox was in a public repository. isMailRecipientAllowed() is the ONLY
  // runtime reader, and it fails CLOSED — if the key goes missing the address is
  // simply denied and the mail never arrives, with no error anywhere. seedStoreIds()
  // prints what it wrote so this is checkable in one place.
  //
  // Legacy I-PASSBOOK sheet (the pre-app workbook used till ~IR441). Each IR is
  // its own tab named like "IR310 | S25P023". Surfaced read-only in the app so
  // the team doesn't have to look in two places. Tabs not matching /^IR\d+/
  // (Flow chart, index, format) are ignored.
  //
  // ⚠ MOVED to `_store/ids.json` → `legacySheetId` (2026-10-17).
};

// ──────────────────────────────────────────────────────────────────────────────
// WORKFLOW STAGES THE BACKEND HAS TO RECOGNISE BY NAME
// ──────────────────────────────────────────────────────────────────────────────
// The frontend's status vocabulary is the desk's, and it changed: the ten stages
// are Open, Inward, Inspection, Investigation, Production, Quality Test,
// PDI/Dispatch, Delivered, On Hold and Remote Support. The Sheet's old
// fourteen-value wording is retired, but ROWS STORED UNDER IT ARE NOT — a ticket
// archived while the app still called its last stage "Close" holds that word today.
//
// So both words mean FINISHED here, and both must keep the archive behaving. This
// is the one place that decides it, because two rules read it and a third rule
// (the reopen hook) is its exact inverse: a ticket is finished when its status is
// one of these, and it has LEFT the archive the moment its status stops being one.
// Pinning only the new word would silently stop archiving every historical ticket,
// and the symptom would be silent in the worst way — folders that simply never move.
var TERMINAL_STATUSES = ['Delivered', 'Close'];

function isTerminalStatus(value) {
  return TERMINAL_STATUSES.indexOf(String(value == null ? '' : value).trim()) !== -1;
}

// ──────────────────────────────────────────────────────────────────────────────
// ENTRY POINTS
// ──────────────────────────────────────────────────────────────────────────────
// AUTH — verify the caller by a server-issued, revocable session token.
// The token is minted at sign-in (doLoginPassword -> passwordlessLogin) and stored
// in the session store; the frontend
// persists it and attaches it to every call. The caller's email is read FROM the
// token (never from a client param), so an identity can't be spoofed by passing a
// known email. No Google ID token is involved anywhere — this backend makes no
// outbound network calls (so it needs no script.external_request scope).
//
// This THROWS when the session store cannot be read. That is deliberate: null
// means "this token is not valid", which callers answer as `unauthorized` and the
// frontend trusts by signing the user out. A store that cannot be read says
// nothing about the token, so it must not be reported as though it did — see
// sessionCheck, which fails open for exactly this reason.
function requireAuth(e) {
  var st = (e.parameter.sessionToken || '').toString().trim();
  if (st) return lookupSession(st);
  return null;
}

// ──────────────────────────────────────────────────────────────────────────────
// THE STORE — the app's own data, as JSON files in Google Drive
// ──────────────────────────────────────────────────────────────────────────────
// There is no app spreadsheet any more. Everything the app owns lives under
// `_store/` inside the folder named by the STORE_ROOT_FOLDER_ID Script Property:
//
//   users.json   sessions.json  codes.json   attempts.json
//   access.json  irs.json       config.json  kb.json   comments.json
//   ids.json     the Sheet and Drive FILE IDS, so the source carries none
//   sections/    IR409.json → { 'sec-b': {…}, 'sec-f': {…} }   +  index.json
//   audit/       IR409.jsonl — one JSON object per line, append-only
//   backups/     <label>-<yyyy-MM-dd-HHmmss>.json — always a NEW file
//
// What this buys over a sheet, and what it costs:
//
//   + A record has a NAME. A lookup is a key read and a write is a key
//     assignment, so every positional hazard goes away with the layout that
//     caused it: no rows shifting under a delete, no header that silently
//     re-letters when a section is added, no `row[1]` read "for speed".
//   + A whole store is one file, so a backup is a file copy.
//   − Drive has no atomic append and no transactions. A read-merge-write must
//     therefore hold the script lock (see withRowLock) or two saves to one IR
//     lose one of them. That is the ONE place this design is weaker than the
//     sheet was, and the lock is not optional because of it.
//
// The response SHAPES the frontend sees are unchanged. Only where the bytes live
// changed.

var STORE_SECTIONS_DIR = 'sections';
var STORE_AUDIT_DIR    = 'audit';
var STORE_BACKUP_DIR   = 'backups';
var STORE_INDEX        = 'sections/index.json';
var IR_REGISTRY_FILE   = 'ir-registry.json';

// ── THE FILE IDS, AND WHY THEY ARE NOT IN THE SOURCE ──────────────────────────
//
// ⚠ `backend.gs` IS IN A PUBLIC REPOSITORY. A Sheet id is not a secret in the way
// a password is — with the sheet Restricted, an id lands you on Google's "you need
// access" page — but an id in public plus a share setting that slips is a LEAK, and
// that is not hypothetical here: the intake sheet was readable by anyone for two
// days in October 2026 exactly that way. So the ids live in private storage and the
// source carries none of them.
//
//   · `_store/ids.json` holds the Sheet ids and the external address list. It is a
//     PLAIN store file — deliberately NOT `config.json`, which is the client-facing
//     `__CONFIG__` sentinel that every signed-in account can read. Nothing routes
//     to this file, so the app cannot read it at all.
//   · the `_store/` ROOT FOLDER id is the one value that cannot live in that file,
//     because reading the file needs the folder first. It is the
//     STORE_ROOT_FOLDER_ID Script Property. See getRootFolder().
//
// Two accessors, not one, because the callers genuinely differ:
//
//   storeIds()        — memoised, never throws for a MISSING KEY. Answers `{}` when
//                       the file has not been seeded. readJson still throws for a
//                       corrupt or empty file: "unreadable" and "not configured"
//                       must never collapse into one answer.
//   requireStoreId()  — throws a NAMED error for a reader that cannot do its job
//                       without the value. Without this, an absent id reaches the
//                       platform as openById(undefined), which answers
//                       "Invalid argument: id" — true, useless, and it takes out
//                       BOTH the IR list and the ticket view, because both come
//                       through intakeGrid().
//
// The rule for a new reader: if the value is required, requireStoreId(); if the
// reader has a documented "not configured" answer (seedCompanyContacts does), read
// storeIds() and keep that answer.
var STORE_IDS_FILE = 'ids.json';
var ROOT_FOLDER_PROPERTY = 'STORE_ROOT_FOLDER_ID';

var _storeIdsMemo = null;

// The parsed `_store/ids.json`, or `{}`. Memoised per execution for the same reason
// `_storeMemo` is: one frontend save fires four backend calls.
//
// The CONTENT is cached in CacheService as well as the id, because this file changes
// approximately never and it sits in the path of the hottest read there is
// (intakeGrid). Without that, every request that needs a Sheet id pays getFileById
// plus a blob download. The cache is a SPEED-UP AND NOTHING ELSE, exactly as the id
// cache is: every use is inside try/catch, and any failure falls back to the real
// read. A cache that is empty, broken or missing costs latency, never correctness.
//
// It is also the one store read that is NOT done through readJsonLocked — no caller
// reads an id inside a lock (verified: every reader is an unlocked read, and
// getRootFolder, which IS called inside locks, takes its value from a property and
// never from here). If that ever changes, this must be re-derived, not re-guessed.
function storeIds() {
  if (_storeIdsMemo) return _storeIdsMemo;

  try {
    var cached = CacheService.getScriptCache().get(storeIdsCacheKey());
    if (cached) { _storeIdsMemo = JSON.parse(cached); return _storeIdsMemo; }
  } catch (e) { /* no cache, or a cache that will not answer: read the file */ }

  var ids = readJson(STORE_IDS_FILE) || {};
  _storeIdsMemo = ids;

  try {
    CacheService.getScriptCache().put(storeIdsCacheKey(), JSON.stringify(ids), STORE_ID_TTL_SECONDS);
  } catch (e) { /* a cache that cannot be written costs latency, never correctness */ }

  return _storeIdsMemo;
}

function storeIdsCacheKey() {
  return 'ids:' + STORE_IDS_FILE;
}

// Drop the cached ids, so the NEXT execution re-reads the file. Called by
// seedStoreIds(): a seed run whose result is not visible until the cache expires
// would look broken for six hours.
function forgetStoreIds() {
  _storeIdsMemo = null;
  try { CacheService.getScriptCache().remove(storeIdsCacheKey()); }
  catch (e) { /* as above */ }
}

// A required identifier, or a thrown error that NAMES the key and the fix. The error
// text is the whole point: it is what turns "Invalid argument: id" into something an
// operator can act on.
function requireStoreId(name) {
  var v = storeIds()[name];
  if (v === undefined || v === null || v === '') {
    throw new Error('_store/' + STORE_IDS_FILE + ' has no "' + name + '". ' +
                    'Run seedStoreIds() once from the Apps Script editor.');
  }
  return v;
}

// Per-execution store memo, exactly as `_ssMemo` used to memoise the spreadsheet.
// Apps Script gives every execution a fresh global scope, so this cannot leak an
// open store across requests; it exists because one frontend save fires four
// backend calls and an unmemoised store would pay a Drive round trip for each.
var _storeMemo      = {};
var _rootFolderMemo = null;
var _storeFolderMemo = null;
var _subfolderMemo  = {};   // subfolder name → Folder, for this execution only

// The `_store/` OWNER folder, from the STORE_ROOT_FOLDER_ID Script Property.
//
// ⚠ THE MISSING PROPERTY IS THE WORST FAILURE THIS BACKEND HAS. Get it wrong and
// every action fails — including backupPulse, which is routed PRE-AUTH on purpose
// so that "did the backup run?" survives sign-in breaking, and which reads the store
// itself. So the error below says exactly what to set and where, and nothing else in
// this file may call getRootFolder without expecting it.
function getRootFolder() {
  if (!_rootFolderMemo) {
    var id = null;
    try { id = PropertiesService.getScriptProperties().getProperty(ROOT_FOLDER_PROPERTY); }
    catch (e) { /* fall through to the same error as a missing property */ }
    if (!id) {
      throw new Error('The "' + ROOT_FOLDER_PROPERTY + '" Script Property is not set, so the app cannot find ' +
                      'its own store. Open the Apps Script editor → Project Settings → Script Properties and set ' +
                      ROOT_FOLDER_PROPERTY + ' to the Drive folder that contains `' + CONFIG.STORE_FOLDER_NAME + '/`.');
    }
    _rootFolderMemo = DriveApp.getFolderById(id);
  }
  return _rootFolderMemo;
}

// The root folder's id, for the store-id cache key. Reads the PROPERTY, never the
// folder object: storeIdKey() is called on the cache path, and resolving a Folder
// there would add a Drive call to every store read to fetch a string we already have.
function rootFolderId() {
  var id = null;
  try { id = PropertiesService.getScriptProperties().getProperty(ROOT_FOLDER_PROPERTY); }
  catch (e) { /* as above */ }
  if (!id) {
    throw new Error('The "' + ROOT_FOLDER_PROPERTY + '" Script Property is not set. ' +
                    'See getRootFolder() for what to set and where.');
  }
  return id;
}

// ── THE EVIDENCE ROOT: the owner's "By ID" folder ─────────────────────────────
// Every IR's evidence lives in `By ID/IRxxx`: the form's N/Q attachments and its
// summary doc, the app's own uploads, the email text/attachments the crawler files,
// and any inward/dispatch files. It is a DATABASE, not a cache — the app links to it
// from the Report tab, and a future RAG index will read it.
//
// The id is a Script Property, not a source literal: this repository is public. It
// is separate from STORE_ROOT_FOLDER_ID because the evidence root is a different
// folder with a different audience (Indrones staff + the client's own contacts),
// while `_store/` holds account records, session tokens and any legacy password
// hashes, and stays private.
var BY_ID_FOLDER_PROPERTY = 'BY_ID_FOLDER_ID';
var FORM_EVIDENCE_FOLDER_PROPERTY = 'FORM_RESPONSE_EVIDENCE_FOLDER_ID';
var EMAIL_IMPORT_SHEET_PROPERTY = 'EMAIL_IMPORT_SHEET_ID';
var BY_ID_IR_TTL_SECONDS = 21600;

// The evidence root, or '' when it has not been configured. A read path must answer
// "no folder link yet" rather than throw: the app is still usable before the owner
// sets this, and a missing link is visible without taking the ticket down.
function byIdFolderId() {
  var id = null;
  try { id = PropertiesService.getScriptProperties().getProperty(BY_ID_FOLDER_PROPERTY); }
  catch (e) { /* treat as unset */ }
  return String(id || '').trim();
}

// `By ID/IRxxx`, cached by IR for six hours. Only a FOUND id is cached: a missing
// folder must be looked for again, because the form script or the app may create it
// a moment later. The cache is a speed-up and nothing else — every use is inside
// try/catch, and a miss falls back to the Drive search.
function byIdIRFolderId(irNumber) {
  var ir = String(irNumber || '').trim();
  if (!/^IR\d+$/.test(ir)) return '';
  var key = 'byid:' + byIdFolderId() + ':' + ir;
  try {
    var hit = CacheService.getScriptCache().get(key);
    if (hit) return hit;
  } catch (e) { /* cache unavailable: search */ }

  var rootId = byIdFolderId();
  if (!rootId) return '';
  try {
    var it = DriveApp.getFolderById(rootId).getFoldersByName(ir);
    if (!it.hasNext()) return '';
    var id = it.next().getId();
    try { CacheService.getScriptCache().put(key, id, BY_ID_IR_TTL_SECONDS); } catch (e2) { /* latency only */ }
    return id;
  } catch (e3) { return ''; }
}

function byIdIRFolderUrl(irNumber) {
  var id = byIdIRFolderId(irNumber);
  return id ? 'https://drive.google.com/drive/folders/' + id : '';
}

// ── THE LOG ANALYSER READS THE TICKET'S OWN FOLDER ───────────────────────────
// The owner, 2026-12-02: a log already filed under `By ID/IRxxx` should be
// readable in the analyser without downloading it first and uploading it again.
// Both reads are STAFF-ONLY and both are scoped to one IR's folder: a caller
// cannot name a file from another ticket, and the folder id is resolved from the
// IR rather than from the request.
//
// Only the three extensions the analyser can open are listed, so the picker is
// not a file browser for a customer's photographs.
var IR_LOG_FILE_RE = /\.(bin|log|tlog)$/i;
var IR_LOG_MAX_BYTES = 30 * 1024 * 1024;
// Short, so a log dropped into an IR folder soon shows up in the analyser's
// Working-on-IR picker; long enough that opening the pane repeatedly does not
// re-walk every By ID folder on each visit. The client waits longer than this
// before asking again, and its Refresh button bypasses both with refresh=1.
var IR_LOG_FOLDERS_CACHE_SECONDS = 20;

// A log folder's file metadata, sorted the same way the analyser's picker
// expects: a readable .bin first, then newest, then name. Capped at 50 per IR.
function irLogFilesInFolder(folder) {
  var out = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    var name = String(f.getName() || '');
    if (!IR_LOG_FILE_RE.test(name)) continue;
    out.push({
      id: f.getId(),
      name: name,
      size: f.getSize(),
      mimeType: f.getMimeType(),
      updatedAt: f.getLastUpdated().getTime()
    });
  }
  out.sort(function (a, b) {
    var ab = /\.bin$/i.test(a.name) ? 0 : 1;
    var bb = /\.bin$/i.test(b.name) ? 0 : 1;
    return ab - bb || b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
  });
  return out.slice(0, 50);
}

function parseIRTargets(raw) {
  var seen = {}, out = [];
  String(raw || '').split(/[,\s]+/).forEach(function (x) {
    var s = String(x || '').trim().toUpperCase();
    if (!/^IR\d+$/.test(s) || seen[s]) return;
    seen[s] = true;
    out.push(s);
  });
  return out.slice(0, 100);
}

// Which IR folders under By ID actually contain a log file? The Working-on-IR
// select uses this so it offers only tickets whose folder has something the
// analyser could read, instead of every IR in the repository. Staff-only like
// the per-folder read below; the root id comes from Script Properties, never
// from the request. `refresh=1` skips the short cache; `irs=IR1,IR2` checks just
// those folders so the app can learn about newly reported IRs cheaply.
function listIRFoldersWithLogs(authEmail, refresh, targets) {
  refuseCustomer(getEffectiveAccess(authEmail), 'the evidence folder list');
  var rootId = byIdFolderId();
  if (!rootId) return { status: 'ok', irs: [], scanned: [], apiVersion: CONFIG.API_VERSION };
  var wanted = parseIRTargets(targets);
  var cacheKey = 'byid:logfolders:v2:' + rootId;
  if (!wanted.length && !refresh) {
    try {
      var hit = CacheService.getScriptCache().get(cacheKey);
      if (hit) {
        var cached = JSON.parse(hit);
        if (cached && Array.isArray(cached.irs)) {
          return { status: 'ok', irs: cached.irs, scanned: cached.scanned || [],
                   apiVersion: CONFIG.API_VERSION };
        }
      }
    } catch (e) { /* cache unavailable or corrupt: scan live */ }
  }
  var out = [], scanned = [];
  if (wanted.length) {
    wanted.forEach(function (ir) {
      scanned.push(ir);
      var fid = byIdIRFolderId(ir);
      if (!fid) return;
      var files = [];
      try { files = irLogFilesInFolder(DriveApp.getFolderById(fid)); }
      catch (e) { /* unreadable folder counts as no readable logs for this check */ }
      if (files.length) out.push({ irNumber: ir, count: files.length, files: files });
    });
  } else {
    var root = DriveApp.getFolderById(rootId);
    var folders = root.getFolders();
    while (folders.hasNext()) {
      var folder = folders.next();
      var name = String(folder.getName() || '').trim();
      if (!/^IR\d+$/.test(name)) continue;
      scanned.push(name);
      var files = [];
      try { files = irLogFilesInFolder(folder); }
      catch (e) { /* a folder that cannot be listed is skipped, not a failed scan */ }
      if (files.length) out.push({ irNumber: name, count: files.length, files: files });
    }
  }
  out.sort(function (a, b) {
    return parseInt(b.irNumber.slice(2), 10) - parseInt(a.irNumber.slice(2), 10) ||
           a.irNumber.localeCompare(b.irNumber);
  });
  if (!wanted.length) {
    try {
      CacheService.getScriptCache().put(cacheKey,
        JSON.stringify({ irs: out, scanned: scanned }), IR_LOG_FOLDERS_CACHE_SECONDS);
    } catch (e) { /* cache unavailable: the next visit scans again */ }
  }
  return { status: 'ok', irs: out, scanned: scanned, apiVersion: CONFIG.API_VERSION };
}

function listIREvidenceFiles(irNumber, authEmail) {
  refuseCustomer(getEffectiveAccess(authEmail), 'the evidence folder');
  var ir = normalizeIRNumber(irNumber);
  if (!ir) throw new Error('Which IR? Expected the form IR409.');
  var folderId = byIdIRFolderId(ir);
  if (!folderId) return { status: 'ok', irNumber: ir, files: [] };
  var folder = DriveApp.getFolderById(folderId);
  var out = [];
  var it = folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    var name = f.getName();
    if (!IR_LOG_FILE_RE.test(name)) continue;
    out.push({
      id: f.getId(),
      name: name,
      size: f.getSize(),
      mimeType: f.getMimeType(),
      updatedAt: f.getLastUpdated().getTime()
    });
  }
  out.sort(function (a, b) {
    // A .bin first: it is the one format this reader can parse, so the default
    // choice in the picker should be a readable file whenever one exists.
    var ab = /\.bin$/i.test(a.name) ? 0 : 1;
    var bb = /\.bin$/i.test(b.name) ? 0 : 1;
    return ab - bb || b.updatedAt - a.updatedAt || a.name.localeCompare(b.name);
  });
  return { status: 'ok', irNumber: ir, files: out.slice(0, 50), apiVersion: CONFIG.API_VERSION };
}

function getIREvidenceFile(fileId, irNumber, authEmail) {
  refuseCustomer(getEffectiveAccess(authEmail), 'the evidence folder');
  var ir = normalizeIRNumber(irNumber);
  if (!ir) throw new Error('Which IR? Expected the form IR409.');
  var id = String(fileId || '').trim();
  if (!/^[-\w]{25,}$/.test(id)) throw new Error('Which file?');
  var folderId = byIdIRFolderId(ir);
  if (!folderId) throw new Error('No evidence folder exists for ' + ir + ' yet.');
  var file = DriveApp.getFileById(id);
  if (!IR_LOG_FILE_RE.test(file.getName())) {
    throw new Error('That file is not a .bin, .log or .tlog.');
  }
  if (!fileIsUnderFolder(file, folderId)) {
    throw new Error('That file is not in ' + ir + "'s folder.");
  }
  if (file.getSize() > IR_LOG_MAX_BYTES) {
    throw new Error('That file is larger than 30 MB, which is more than the analyser can read here.');
  }
  return {
    status: 'ok', irNumber: ir, name: file.getName(), mimeType: file.getMimeType(),
    base64: Utilities.base64Encode(file.getBlob().getBytes()),
    apiVersion: CONFIG.API_VERSION
  };
}

// A RANGE READ, for logs larger than the whole-file limit. An 80 MB DataFlash log
// cannot travel in one JSON response, so the analyser asks for 4 MB at a time and
// feeds the parser as the bytes arrive. Drive's REST API accepts a Range header;
// the script's own token is used, so no file has to be made public.
function getIREvidenceChunk(fileId, irNumber, offset, length, authEmail) {
  refuseCustomer(getEffectiveAccess(authEmail), 'the evidence folder');
  var ir = normalizeIRNumber(irNumber);
  if (!ir) throw new Error('Which IR? Expected the form IR409.');
  var id = String(fileId || '').trim();
  if (!/^[-\w]{25,}$/.test(id)) throw new Error('Which file?');
  var folderId = byIdIRFolderId(ir);
  if (!folderId) throw new Error('No evidence folder exists for ' + ir + ' yet.');
  var file = DriveApp.getFileById(id);
  if (!IR_LOG_FILE_RE.test(file.getName())) throw new Error('That file is not a .bin, .log or .tlog.');
  if (!fileIsUnderFolder(file, folderId)) throw new Error('That file is not in ' + ir + "'s folder.");

  var total = file.getSize();
  var start = Math.max(0, Math.floor(Number(offset) || 0));
  if (start >= total) {
    return { status: 'ok', base64: '', offset: start, length: 0, total: total, eof: true,
             apiVersion: CONFIG.API_VERSION };
  }
  var max = 4 * 1024 * 1024;
  var len = Math.min(max, Math.max(1, Math.floor(Number(length) || max)), total - start);
  var end = start + len - 1;

  var resp;
  try {
    resp = UrlFetchApp.fetch(
      'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) +
      '?alt=media&supportsAllDrives=true',
      {
        headers: {
          Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
          Range: 'bytes=' + start + '-' + end
        },
        muteHttpExceptions: true
      }
    );
  } catch (e) {
    throw new Error('Could not read that file from Drive: ' + ((e && e.message) || String(e)));
  }
  var code = resp.getResponseCode();
  if (code !== 206 && code !== 200) {
    // The REST API can be disabled on a project that has never used it. DriveApp's
    // own blob is the fallback; it costs memory, but a chunk is worth trying before
    // telling an operator to open Cloud Console.
    try {
      var all = file.getBlob().getBytes();
      if (all.length > start) bytes = all.slice(start, end + 1);
    } catch (e2) {
      throw new Error('Google Drive refused the read (HTTP ' + code + '). If this is a ' +
                      'new Apps Script project, enable the Drive API for it once, then try again.');
    }
  } else {
    var bytes = resp.getContent();
    // A server that ignores Range answers the whole file. Slice it so the client is
    // not handed 80 MB under a 4 MB promise; this costs memory once, at the edge.
    if (code === 200 && bytes.length > len) bytes = bytes.slice(start, end + 1);
  }
  if (!bytes) {
    throw new Error('Google Drive returned no bytes for that range. The log may be larger than this script can read; try the Drive API enablement step.');
  }
  return {
    status: 'ok', base64: Utilities.base64Encode(bytes),
    offset: start, length: bytes.length, total: total,
    eof: start + bytes.length >= total,
    apiVersion: CONFIG.API_VERSION
  };
}

// ── THE APP-OWNED IR REGISTRY ────────────────────────────────────────────────
// Form Responses is temporary. Every IR the app creates is registered here, with
// the folder, summary and confirmation-email thread it owns. During cutover the
// sheet is still a fallback source, but it is never the long-term authority.
function irRegistry() {
  var r = readJson(IR_REGISTRY_FILE);
  if (!r || typeof r !== 'object') return { irs: {} };
  if (!r.irs || typeof r.irs !== 'object') r.irs = {};
  return r;
}

// The current IR set: registry plus, during transition, Form Responses. The sheet
// read is deliberately best-effort; once it is gone the registry answers alone.
function currentIRRegistry() {
  var out = {};
  var reg = irRegistry();
  Object.keys(reg.irs).forEach(function (ir) {
    var n = normalizeIRNumber(ir);
    if (n) out[n] = { source: 'registry', record: reg.irs[ir] || {} };
  });
  try {
    var grid = intakeGrid();
    var irCol = grid && grid.length ? irNumberColumnIndex(grid[0]) : -1;
    if (irCol >= 0) {
      for (var r = 1; r < grid.length; r++) {
        var n = normalizeIRNumber((grid[r] || [])[irCol]);
        if (!n) continue;
        if (!out[n]) out[n] = { source: 'form-sheet', record: {} };
      }
    }
  } catch (e) { /* after cutover the sheet is gone; registry still answers */ }
  return out;
}

// Create-only, idempotent seed of every current sheet IR. It never overwrites an
// app-created record, so re-running after cutover cannot replace new metadata.
function seedIRRegistry() {
  var sheet = null, grid = null;
  try { sheet = intakeSheet(); grid = intakeGrid(sheet); }
  catch (e) { return report('IR REGISTRY: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  if (!grid || grid.length < 2) return report('IR REGISTRY: the response sheet has no rows.');
  var irCol = irNumberColumnIndex(grid[0]);
  if (irCol < 0) return report('IR REGISTRY: no IR Number column.');

  var found = [];
  for (var r = 1; r < grid.length; r++) {
    var n = normalizeIRNumber((grid[r] || [])[irCol]);
    if (n && found.indexOf(n) < 0) found.push(n);
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('IR REGISTRY: another run holds the lock.');
  var created = [], kept = 0;
  try {
    var reg = readJsonLocked(IR_REGISTRY_FILE);
    if (!reg || typeof reg !== 'object') reg = { irs: {} };
    if (!reg.irs || typeof reg.irs !== 'object') reg.irs = {};
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    found.forEach(function (ir) {
      if (reg.irs[ir]) { kept++; return; }
      reg.irs[ir] = {
        irNumber: ir,
        source: 'form-sheet',
        status: 'active',
        folderId: byIdIRFolderId(ir),
        summaryFileId: '',
        emailThreadId: '',
        emailMessageId: '',
        createdAt: stamp,
        updatedAt: stamp
      };
      created.push(ir);
    });
    writeJsonLocked(IR_REGISTRY_FILE, reg);
  } finally {
    lock.releaseLock();
  }
  report('IR REGISTRY - seed');
  report('Sheet IRs: ' + found.length + ' · created: ' + created.length + ' · kept: ' + kept);
  if (created.length) report('Created: ' + created.join(', '));
  return 'IR registry: ' + created.length + ' created, ' + kept + ' kept.';
}

function auditIRRegistry() {
  var current = currentIRRegistry();
  var reg = irRegistry();
  var regSet = {}, sheetOnly = [], missing = [], extra = [];
  Object.keys(reg.irs).forEach(function (k) { var n = normalizeIRNumber(k); if (n) regSet[n] = true; });
  Object.keys(current).sort().forEach(function (ir) {
    if (!regSet[ir]) sheetOnly.push(ir);
  });
  Object.keys(regSet).sort().forEach(function (ir) {
    if (!current[ir]) extra.push(ir);
  });
  var lines = ['IR REGISTRY AUDIT - read-only',
               'Registry IRs: ' + Object.keys(regSet).length,
               'Current IRs (registry + sheet): ' + Object.keys(current).length,
               'In sheet but not registry: ' + sheetOnly.length,
               'In registry but not current: ' + extra.length];
  if (sheetOnly.length) lines.push('  NOT REGISTERED: ' + sheetOnly.slice(0, 100).join(', '));
  if (extra.length) lines.push('  REGISTRY-ONLY: ' + extra.slice(0, 100).join(', '));
  lines.forEach(function (l) { report(l); });
  return 'IR registry audit: ' + sheetOnly.length + ' unregistered, ' + extra.length + ' extra.';
}

// Store the Gmail thread that the app's own confirmation email created. The
// sender (the app's mail path or the form's confirmation script) knows the
// thread id; this is the one place that persists it, so a later email pass can
// map a reply without guessing from the subject.
function recordIRConfirmationThread(irNumber, threadId, messageId) {
  assertRealIR(irNumber);
  var ir = normalizeIRNumber(irNumber);
  var tid = String(threadId == null ? '' : threadId).trim();
  var mid = String(messageId == null ? '' : messageId).trim();
  if (!ir) return { status: 'error', message: 'A real IR number is required.' };
  if (!tid) return { status: 'error', message: 'A Gmail thread id is required.' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { status: 'error', message: 'Another run holds the lock.' };
  try {
    var reg = readJsonLocked(IR_REGISTRY_FILE);
    if (!reg || typeof reg !== 'object') reg = { irs: {} };
    if (!reg.irs || typeof reg.irs !== 'object') reg.irs = {};
    var rec = reg.irs[ir] || (reg.irs[ir] = {});
    rec.confirmationThreadId = tid;
    if (mid) rec.confirmationMessageId = mid;
    rec.folderId = rec.folderId || byIdIRFolderId(ir) || '';
    rec.updatedAt = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    writeJsonLocked(IR_REGISTRY_FILE, reg);
    return { status: 'ok', irNumber: ir, threadId: tid,
             message: 'Confirmation thread stored for ' + ir + '.' };
  } finally {
    lock.releaseLock();
  }
}

// Editor-run convenience: setIRConfirmationThread('IR486', '<gmail thread id>', '<message id>')
function setIRConfirmationThread(irNumber, threadId, messageId) {
  var r = recordIRConfirmationThread(irNumber, threadId, messageId);
  return report(r.message || 'Confirmation thread not stored.');
}
// ── EMAIL COVERAGE LEDGER ────────────────────────────────────────────────────
// A Drive JSON file under By ID/_review. It records, per current IR, whether the
// canonical conversation has been produced or why it has not. Completion is
// impossible while any IR is still `not_processed`.
var EMAIL_COVERAGE_FILE = 'email-coverage.json';

function emailCoverageFile(root, create) {
  var it = root.getFoldersByName(NORMALIZATION_REVIEW_FOLDER);
  var review = it.hasNext() ? it.next() : (create ? root.createFolder(NORMALIZATION_REVIEW_FOLDER) : null);
  if (!review) return null;
  var fits = review.getFilesByName(EMAIL_COVERAGE_FILE);
  if (fits.hasNext()) return fits.next();
  return create ? review.createFile(EMAIL_COVERAGE_FILE, '{"irs":{}}', MimeType.PLAIN_TEXT) : null;
}

function readEmailCoverage(root) {
  var f = emailCoverageFile(root, false);
  if (!f) return { irs: {} };
  try {
    var d = JSON.parse(f.getBlob().getDataAsString() || '{}');
    if (!d || typeof d !== 'object') return { irs: {} };
    if (!d.irs || typeof d.irs !== 'object') d.irs = {};
    return d;
  } catch (e) { return { irs: {} }; }
}

function seedEmailCoverageApply() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL COVERAGE: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL COVERAGE: BY_ID_FOLDER_ID is not set.');
  var current = currentIRRegistry();

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL COVERAGE: another run holds the lock.');
  var created = 0, kept = 0;
  try {
    var file = emailCoverageFile(root, true);
    var data = readEmailCoverage(root);
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss');
    Object.keys(current).sort().forEach(function (ir) {
      if (data.irs[ir]) { kept++; return; }
      data.irs[ir] = { ir: ir, status: 'not_processed', updatedAt: stamp };
      created++;
    });
    file.setContent(JSON.stringify(data, null, 2));
  } finally {
    lock.releaseLock();
  }
  report('EMAIL COVERAGE - seed');
  report('Created: ' + created + ' · kept: ' + kept);
  return 'Email coverage: ' + created + ' created, ' + kept + ' kept.';
}

function auditEmailCoverage() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL COVERAGE AUDIT: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL COVERAGE AUDIT: BY_ID_FOLDER_ID is not set.');
  var data = readEmailCoverage(root);
  var current = emailCurrentIRs(root, data);
  var counts = {}, missing = [], notTerminal = [];
  var terminal = { canonical_ready: true, searched_no_hits: true, expected_email_missing: true };
  Object.keys(current).sort().forEach(function (ir) {
    var rec = data.irs[ir];
    if (!rec) { missing.push(ir); return; }
    var s = String(rec.status || 'not_processed');
    counts[s] = (counts[s] || 0) + 1;
    if (!terminal[s]) notTerminal.push(ir + ':' + s);
  });
  var lines = ['EMAIL COVERAGE AUDIT - read-only',
               'Current IRs: ' + Object.keys(current).length,
               'Coverage entries: ' + Object.keys(data.irs).length,
               'Missing from ledger: ' + missing.length,
               'Not terminal: ' + notTerminal.length];
  Object.keys(counts).sort().forEach(function (s) { lines.push('  ' + s + ': ' + counts[s]); });
  if (missing.length) lines.push('  MISSING: ' + missing.slice(0, 100).join(', '));
  if (notTerminal.length) lines.push('  NOT TERMINAL: ' + notTerminal.slice(0, 100).join(', '));
  lines.forEach(function (l) { report(l); });
  return 'Email coverage audit: ' + missing.length + ' missing, ' + notTerminal.length + ' not terminal.';
}

// The `_store/` folder. Never CREATED from here: a read path that quietly made the
// folder would turn a misconfigured deploy into an empty store, and an empty
// users.json is every account missing. initializeStore() creates it, once, by hand.
function getStoreFolder() {
  if (_storeFolderMemo) return _storeFolderMemo;
  var it = getRootFolder().getFoldersByName(CONFIG.STORE_FOLDER_NAME);
  if (!it.hasNext()) {
    // Never interpolate the folder ID into a message again — that is how one got
    // into this repo in the first place.
    throw new Error('The app store folder "' + CONFIG.STORE_FOLDER_NAME + '" was not found in the Drive folder ' +
                    'named by the ' + ROOT_FOLDER_PROPERTY + ' Script Property. ' +
                    'Run initializeStore() once from the Apps Script editor.');
  }
  _storeFolderMemo = it.next();
  return _storeFolderMemo;
}

// A subfolder of the store. Returns null when it is missing and `create` is false:
// "this folder does not exist yet" is a legitimate empty answer for a READ — a
// fresh store has no audit/ until the first save — and never a reason to create.
function getStoreSubfolder(name, create) {
  // Memoised per execution, for the same reason `_storeMemo` is: getFoldersByName is
  // a Drive SEARCH, and one save asks for the same subfolder several times
  // (`sections/` for the index and the IR file, `audit/` for the lines it appends).
  // The memo lives in the execution's own global scope, so it cannot serve a stale
  // folder to a later request. A MISS is deliberately not memoised: a caller with
  // create=true must still be able to create the folder the previous caller only
  // looked for.
  if (Object.prototype.hasOwnProperty.call(_subfolderMemo, name)) return _subfolderMemo[name];
  var it = getStoreFolder().getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : (create ? getStoreFolder().createFolder(name) : null);
  if (folder) _subfolderMemo[name] = folder;
  return folder;
}

// A store path is a bare file name in `_store/`, or "sub/file.json".
function storeFolderFor(path, create) {
  var p = String(path);
  var i = p.indexOf('/');
  return i < 0 ? getStoreFolder() : getStoreSubfolder(p.substring(0, i), create);
}
function storeNameFor(path) {
  var p = String(path);
  var i = p.indexOf('/');
  return i < 0 ? p : p.substring(i + 1);
}

// ── REMEMBERING STORE FILE IDS ────────────────────────────────────────────────
//
// `getFilesByName` is a Drive SEARCH, and it is the most expensive thing in this
// backend after the platform's own round trip. Measured against the live
// deployment on 2026-09-22, one search plus one download plus one lock cost 0.9s
// over a call that does no work at all — about 0.37s of it the search. A Google
// sign-in resolves five store files across three locks, and with the read AND the
// write of each resolving by name it paid NINE searches, which was most of the
// 8-10 second wait the owner reported.
//
// THE ID IS THE SAFE THING TO REMEMBER, and the reason is a property this store
// already depends on: nothing in this backend ever trashes, moves or renames a
// store file. A pinned test enforces that its Drive calls cannot even reach an API
// that would. So while a file exists its id is stable.
//
// What is cached is ONLY the id — never a record. The content is still read from
// Drive on every read, inside whatever lock the caller holds, so no cache here can
// serve a stale row to a read-merge-write. This is the same line `readJsonLocked`
// draws against `readJson`'s memo, and it is why the id cache cannot be the
// lost-update bug that memo would be.
//
// Three guards, because this is the store:
//   · the key carries the ROOT FOLDER ID, so pointing the app at a different Drive
//     folder can never resolve to the previous folder's files;
//   · a remembered id is resolved through getFileById inside a try/catch, so an id
//     that has gone bad costs one failed call and then a real search;
//   · a file that is NOT found is never remembered, so a missing store file is
//     looked for again rather than remembered as absent.
//
// The cache is a speed-up and nothing else. CacheService may evict at any moment and
// may refuse to answer at all; every use is inside try/catch and any failure falls
// back to the search it replaced. A cache that is empty, broken or missing costs
// latency, never correctness.
var STORE_ID_TTL_SECONDS = 21600;   // the platform's own maximum: six hours

function storeIdKey(path) {
  return 'sfid:' + rootFolderId() + ':' + path;
}

function rememberedStoreId(path) {
  try { return CacheService.getScriptCache().get(storeIdKey(path)); }
  catch (e) { return null; }   // no cache, or a cache that will not answer: search
}

function rememberStoreId(path, id) {
  try { CacheService.getScriptCache().put(storeIdKey(path), String(id), STORE_ID_TTL_SECONDS); }
  catch (e) { /* a cache that cannot be written costs latency, never correctness */ }
}

function forgetStoreId(path) {
  try { CacheService.getScriptCache().remove(storeIdKey(path)); }
  catch (e) { /* as above */ }
}

// A store file by id, or null. getFileById throws for an id that no longer resolves,
// and a trashed file is reported as ABSENT rather than returned: readJson's contract
// is that null means "this file does not exist", and a trashed file must not read as
// a live one. isTrashed is checked defensively — it is deprecated on newer runtimes
// and simply absent on some, which must not become a crash.
function storeFileById(id) {
  try {
    var f = DriveApp.getFileById(id);
    if (typeof f.isTrashed === 'function' && f.isTrashed()) return null;
    return f;
  } catch (e) { return null; }
}

function findStoreFile(path, createFolder) {
  var remembered = rememberedStoreId(path);
  if (remembered) {
    var hit = storeFileById(remembered);
    if (hit) return hit;
    forgetStoreId(path);   // the id is dead — pay for the search this one time
  }
  var folder = storeFolderFor(path, !!createFolder);
  if (!folder) return null;
  var it = folder.getFilesByName(storeNameFor(path));
  var file = it.hasNext() ? it.next() : null;
  if (file) rememberStoreId(path, file.getId());
  return file;
}

// A store file, created if it is not there. The new id is remembered immediately,
// and that is not only for speed: a Drive search is eventually consistent, so the
// moment right after a create is exactly the window in which a search cannot see the
// file it just made. That window is why sections/index.json exists for tickets; for
// the fixed-name stores this closes it.
function findOrCreateStoreFile(path) {
  var file = findStoreFile(path, true);
  if (file) return file;
  file = storeFolderFor(path, true).createFile(storeNameFor(path), '', MimeType.PLAIN_TEXT);
  rememberStoreId(path, file.getId());
  return file;
}

function parseStoreJson(path, file) {
  var text = file.getBlob().getDataAsString();
  if (!text || !text.trim()) {
    throw new Error('Store file ' + path + ' is empty — refusing to read it as "no data".');
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error('Store file ' + path + ' is not valid JSON (' + e.message + '). Nothing was changed.');
  }
}

// Read a store file, memoised per execution.
//
// Returns null ONLY when the file provably does not exist. A read error or a
// JSON.parse failure THROWS, and there is deliberately no `fallback` argument:
// the tempting version of this helper answers `{}` for an unreadable file, and
// that version destroys data — one corrupt users.json would read as "no
// accounts", and the very next createUser would write that emptiness back plus
// one account. Corruption must surface as an error, never as "empty".
function readJson(path) {
  if (Object.prototype.hasOwnProperty.call(_storeMemo, path)) return _storeMemo[path];
  var file = findStoreFile(path, false);
  _storeMemo[path] = file ? parseStoreJson(path, file) : null;
  return _storeMemo[path];
}

// Read inside a locked region. Deliberately NOT the memoised read: a memoised
// value may have been read BEFORE the lock was taken, and reusing it would
// clobber whatever landed in between — precisely the lost update the lock exists
// to prevent. Inside a lock, the read must be the CURRENT file.
function readJsonLocked(path) {
  var file = findStoreFile(path, false);
  var val = file ? parseStoreJson(path, file) : null;
  _storeMemo[path] = val;
  return val;
}

// Write a store file. ALWAYS one file, and for the keyed stores always one KEY —
// see the note on createUserRow and THE ONE STORE PATH. Call it with the
// lock already held on every read-merge-write path.
function writeJson(path, obj) {
  var file = findOrCreateStoreFile(path);
  file.setContent(JSON.stringify(obj));
  _storeMemo[path] = obj;
}
function writeJsonLocked(path, obj) { writeJson(path, obj); }

// ── THE ONE STORE PATH ────────────────────────────────────────────────────────
// Every subject the app stores resolves to "a JSON object that maps a key to a
// fields object", so getPassbook and saveSection need exactly one code path and
// not two. The mapping is:
//
//   real IR     sections/IR409.json   keyed by sectionId   sec-b, sec-f, sec-a
//   __IRS__     irs.json              keyed by IR number   IR409, IR410
//   __CONFIG__  config.json           keyed by store key   team-directory, iqc-config
//   __NUDGES__  comments.json         keyed by 'all'       all
//   __KB__      kb.json               keyed by article id  kb-12
//
// `saveSection` therefore writes `store[key] = fields` for all five, and the
// "is this a sentinel" question survives only where it belongs: the ACCESS check.

// The file a sentinel subject lives in, or null for a real IR number.
function sentinelStoreFile(irNumber) {
  switch (String(irNumber)) {
    case '__IRS__':    return 'irs.json';
    case '__CONFIG__': return 'config.json';
    case '__NUDGES__': return 'comments.json';
    case '__KB__':     return 'kb.json';
  }
  return null;
}

// IR numbers reach a Drive FILE NAME, so the shape is asserted before any folder
// or file work happens. Without this, `../` or a `__`-prefixed string that is not
// on the allowlist would name a store file of the caller's choosing.
function assertRealIR(irNumber) {
  if (!/^IR\d+$/.test(String(irNumber))) {
    throw new Error('Invalid IR number: ' + irNumber + '. Expected the form IR409.');
  }
}

// sections/index.json — the IR → file id map. A Drive `getFilesByName` is a
// SEARCH and is eventually consistent: a miss right after a create writes a second
// IR409.json and the store silently forks, with two halves of one ticket's data
// in two files. The index is read by direct id fetch instead, and the search below
// is only a self-healing fallback for a file the index has lost track of.
function readSectionsIndex(locked) {
  // Inside a lock the memo must be bypassed: an index read before the lock was
  // taken can be missing the entry another writer just added, and re-writing it
  // would drop that writer's ticket from the map.
  var idx = locked ? readJsonLocked(STORE_INDEX) : readJson(STORE_INDEX);
  if (!idx || typeof idx !== 'object') idx = {};
  if (!idx.irs || typeof idx.irs !== 'object') idx.irs = {};
  return idx;
}
function writeSectionsIndex(idx) { writeJson(STORE_INDEX, idx); }

// The sections file for one IR, as { fileId, data }. `create` makes the file.
function readIR(irNumber, create, locked) {
  assertRealIR(irNumber);
  var idx = readSectionsIndex(!!locked);
  var id = idx.irs[irNumber];

  if (id) {
    // A direct fetch. A file that the index names but Drive cannot produce has
    // been trashed or moved by hand — say so rather than silently starting over,
    // because "start over" here means an empty section map for a live ticket.
    var byId = null;
    try { byId = DriveApp.getFileById(id); }
    catch (e) { byId = null; }

    if (byId) {
      var data = parseStoreJson(STORE_SECTIONS_DIR + '/' + irNumber + '.json', byId);
      return { fileId: id, data: (data && typeof data === 'object') ? data : {} };
    }
    throw new Error('sections/' + irNumber + '.json is listed in the index but is not in Drive (id ' + id + '). ' +
                    'Nothing was changed — check the folder, or delete its index entry to start the file again.');
  }

  // Not in the index: a genuine first save for this IR, or an index that lost the
  // entry. Look the file up by name before creating a second one.
  var hits = findAllByName(STORE_SECTIONS_DIR + '/' + irNumber + '.json');
  if (hits.length) {
    // A MULTI-MATCH IS RESOLVED BY NEWEST, never by "whichever Drive listed first".
    // Two files under one IR number means either event the index exists to prevent,
    // and an arbitrary pick would make the app read one half of a ticket and write
    // the other. Newest is the best guess available and it is at least deterministic.
    var pick = hits[0];
    hits.forEach(function (f) {
      if (String(f.getLastUpdated()) > String(pick.getLastUpdated())) pick = f;
    });
    var d2 = parseStoreJson(STORE_SECTIONS_DIR + '/' + irNumber + '.json', pick);
    idx.irs[irNumber] = pick.getId();
    writeSectionsIndex(idx);
    return { fileId: pick.getId(), data: (d2 && typeof d2 === 'object') ? d2 : {}, duplicates: hits.length > 1 ? hits.length : 0 };
  }

  if (!create) return { fileId: null, data: {} };

  var file = storeFolderFor(STORE_SECTIONS_DIR + '/x', true)
    .createFile(irNumber + '.json', '{}', MimeType.PLAIN_TEXT);
  idx.irs[irNumber] = file.getId();
  writeSectionsIndex(idx);
  return { fileId: file.getId(), data: {} };
}

// Every file of that name, not just the first. Used only by the self-healing fallback.
function findAllByName(path) {
  var folder = storeFolderFor(path, false);
  if (!folder) return [];
  var it = folder.getFilesByName(storeNameFor(path));
  var out = [];
  while (it.hasNext()) out.push(it.next());
  return out;
}

// Write a ticket's sections file.
//
// BY ID, NOT BY NAME, and that is the whole point. Resolving the file with a name
// search on the WRITE path re-opens exactly the hole sections/index.json closes: a
// Drive search is eventually consistent, so a save a moment after the file was created
// can miss it, `createFile` a SECOND IR409.json, and fork the ticket — after which
// reads and writes alternate between two files and each looks like the other's data
// is missing. `writeJson` resolves by name and is therefore right for the fixed-name
// stores and wrong for this one. The caller passes the id readIR already resolved, so
// in practice no lookup happens here at all.
function writeIR(irNumber, data, fileId) {
  var path = STORE_SECTIONS_DIR + '/' + irNumber + '.json';
  if (!fileId) throw new Error('refusing to write ' + path + ' without the file id from readIR() — ' +
                               'a name lookup here is how a ticket gets forked in two.');
  var file = DriveApp.getFileById(fileId);   // throws if the indexed file is gone: refuse, never fork
  file.setContent(JSON.stringify(data));
  _storeMemo[path] = data;
}

// ── THE APPEND-ONLY AUDIT ─────────────────────────────────────────────────────
// audit/IR409.jsonl — one JSON object per line. Per-IR rather than per-month:
// Drive has no atomic append, so every audit write rewrites the whole file, and a
// monthly shard reaches ~1.3 MB (~4 MB of I/O per save, worst on the last day of
// the month) while a ticket's own file is ~40 KB. It also kills the old
// `colB starts with '__'` trick — a __IRS__ patch is ABOUT IR409, so it belongs in
// IR409's log, and two people on different tickets never touch the same file.

function auditFileName(irNumber) { return irNumber + '.jsonl'; }

// The subject an audit line belongs to. A sentinel write is about the thing it
// names: `__IRS__`/IR409 is IR409's history, `__CONFIG__`/iqc-config has no ticket
// and goes to a file named for the store.
function auditSubjectFor(irNumber, sectionId) {
  if (String(irNumber) === '__IRS__') {
    var irKey = String(sectionId);
    if (!/^IR\d{1,6}$/.test(irKey)) throw new Error('Invalid IR key for audit: ' + irKey);
    return irKey;
  }
  if (String(irNumber).indexOf('__') === 0) return String(irNumber).replace(/__/g, '');
  return String(irNumber);
}

function parseAuditLines(text, subject) {
  var out = [];
  String(text || '').split('\n').forEach(function (line) {
    var t = line.trim();
    if (!t) return;
    try { out.push(JSON.parse(t)); }
    catch (e) {
      // One bad line must not hide the rest of a ticket's history. Recorded as a
      // line the reader can SEE, never skipped silently.
      out.push({ timestamp: '', user: '', section: '', action: 'unreadable',
                 field: '', oldValue: '', newValue: '', note: subject + '.jsonl line skipped: ' + e.message });
    }
  });
  return out;
}

function readAuditLines(subject) {
  // Through findStoreFile rather than a name search of its own, so this read rides
  // the same remembered id as every other store read. It is the READ half of the
  // busiest store path there is: every section save and every sign-in appends here.
  var file = findStoreFile(STORE_AUDIT_DIR + '/' + auditFileName(subject), false);
  if (!file) return [];
  return parseAuditLines(file.getBlob().getDataAsString(), subject);
}

// Appends to one subject's file. The caller HOLDS THE LOCK: this is a
// read-whole-file → append → write-whole-file, and two concurrent appends would
// otherwise drop one of the lines.
function appendAuditLinesLocked(subject, lines) {
  if (!lines || !lines.length) return 0;
  // Portal audit entries carry `at`; retention pruning filters on `t`. Mirror the
  // timestamp once here so PORTAL.jsonl ages out like every other audit file.
  if (String(subject) === 'PORTAL') {
    lines = lines.map(function (l) {
      if (l && typeof l === 'object' && !l.t && l.at) {
        var copy = {};
        Object.keys(l).forEach(function (k) { copy[k] = l[k]; });
        copy.t = l.at;
        return copy;
      }
      return l;
    });
  }
  var file = findOrCreateStoreFile(STORE_AUDIT_DIR + '/' + auditFileName(subject));
  var existing = file.getBlob().getDataAsString();
  if (existing && existing.charAt(existing.length - 1) !== '\n') existing += '\n';
  var body = lines.map(function (l) { return JSON.stringify(l); }).join('\n');
  file.setContent(existing + body + '\n');
  return lines.length;
}

// ── THE SIGN-IN AUDIT ─────────────────────────────────────────────────────────
// audit/signins.jsonl — the same append-only shape a ticket's log uses, under a
// subject with no ticket. A sign-in is not ABOUT an IR, so it gets its own file
// rather than being smeared into one; `auditSubjectFor` already names a non-ticket
// store for its own subject, and this one is named for what it records.
//
// WHY IT EXISTS. A sign-in code is reusable for its whole lifetime by design (see
// loginOtpStep) — that is the feature, one mail covering the day. The cost is that a
// code read over someone's shoulder stays live until it expires, and until now
// NOTHING recorded that a sign-in had happened at all: the audit trail holds section
// saves, comments and archive moves, every one of them per-ticket, so there was no
// way to see a code used at 9am and again at 4pm from two different places. This is
// that record. It is read with `reportRecentSignins`, which is an operator lever run
// from the editor — there is deliberately no screen for it.
var SIGNIN_AUDIT_SUBJECT = 'signins';

// "47 min" / "7h 12m" — how long the code being redeemed had been alive. The AGE is
// the interesting part of the line: a code issued and redeemed within a minute is
// the ordinary case, while one issued at 9am and redeemed at 4pm is the shape of a
// code somebody else got hold of.
function codeAgeLabel(issuedAt, nowMs) {
  var t = asDate(issuedAt);
  if (!t) return 'age unknown';
  var mins = Math.max(0, Math.round((nowMs - t.getTime()) / 60000));
  if (mins < 60) return mins + ' min';
  return Math.floor(mins / 60) + 'h ' + ('0' + (mins % 60)).slice(-2) + 'm';
}

// One line per successful sign-in. `device` is what the BROWSER claimed, so it is a
// clue and not proof — the point is to make "signed in from two places" visible at a
// glance, not to establish who was at the keyboard.
//
// `method` says which door was used. Only the Google door passes anything, and it
// passes 'google': there is no code on that door, so recording a code's age would be
// inventing a fact. Every other caller — including every existing one — produces
// exactly the line it always did.
function signinAuditLine(email, codeIssuedAt, device, nowMs, method) {
  var methodNotes = { 'google': 'google sso', 'fingerprint': 'fingerprint unlock', 'pattern': 'pattern unlock' };
  var methodKey = String(method || '');
  var note = methodNotes[methodKey] || 'code ' + codeAgeLabel(codeIssuedAt, nowMs) + ' old';
  var dev  = String(device || '').trim().slice(0, 120);
  note += dev ? ' · ' + dev : ' · device not reported';
  return {
    t: Utilities.formatDate(new Date(nowMs), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    ir: '__AUTH__', sec: 'signin', by: String(email || ''),
    ev: 'signin', fid: '', old: '', nw: note
  };
}

// ── BACKUPS ───────────────────────────────────────────────────────────────────
// Always a NEW file, never an overwrite: a backup that can be overwritten by the
// next backup is not a rollback path. This replaces the dated
// APP_DATA_BACKUP_<date> tab the sheet version wrote before a destructive merge.
function snapshotStore(label, paths) {
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
  var name  = String(label || 'store') + '-' + stamp + '.json';
  var payload = { takenAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
                  label: String(label || 'store'), files: {} };
  (paths || []).forEach(function (p) {
    var file = findStoreFile(p, false);
    payload.files[p] = file ? file.getBlob().getDataAsString() : null;
  });
  var folder = getStoreSubfolder(STORE_BACKUP_DIR, true);
  folder.createFile(name, JSON.stringify(payload), MimeType.PLAIN_TEXT);
  return name;
}

// ──────────────────────────────────────────────────────────────────────────────
// PHASE 1 — THE SAFETY NET
// ──────────────────────────────────────────────────────────────────────────────
// Three things, and they answer three different questions. It is worth keeping
// them apart, because each one alone leaves a hole the other two do not cover:
//
//   THE CHANGE JOURNAL ("what happened in the last few minutes?")
//     An append-only line per write, in `_store/journal/YYYY-MM-DD.jsonl`. It is
//     written INSIDE the same lock as the write it describes, which is what makes
//     it cost nothing extra and makes it impossible to record a write that did not
//     happen. What it buys is the size of a loss: the store is a whole-file
//     replace, so without a journal a crash at 4pm leaves you asking "what did we
//     change since last night?" — a question with no answer. With it, the answer
//     is a list of writes, and the work since the last backup is MINUTES.
//
//   THE NIGHTLY EXPORT ("what did everything look like last night?")
//     A dated folder holding the raw store, CSVs, and a Google Sheet with a tab
//     per record type — readable on a phone, in Excel, by a person. This is the
//     restore source. It runs on a trigger, so it does not depend on anybody
//     remembering to press anything.
//
//   BACKUP HEALTH ("is the thing that saves us actually running?")
//     A backup nobody can see the state of is a backup nobody knows is broken. The
//     export records its own outcome, and the admin screen reads it back. A silent
//     backup failure is the worst outcome in this whole plan, so it is the one the
//     design spends the most effort making visible.
//
// WHAT IS DELIBERATELY NOT HERE. The export is a readable copy, not an encrypted
// one. That is a decision and not a shortcut: the requirement is a copy the owner
// can open in Excel tomorrow morning, and a file only a program can open cannot be
// that. The protection is therefore the FOLDER's permissions and the owner's own
// account, which is worth knowing out loud rather than discovering later.

var STORE_JOURNAL_DIR = 'journal';

// ── THE CHANGE JOURNAL ────────────────────────────────────────────────────────

// One file per DAY, not per ticket. The per-ticket audit answers "what happened to
// IR409"; this answers "what happened this afternoon", which is the question a
// restore actually asks. Daily also bounds the file: a day's writes are small, and
// nothing has to be rewritten as a ticket's history grows.
function journalFileName(dateStr) { return String(dateStr) + '.jsonl'; }

function journalToday() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
}

// Append ONE line, inside the caller's lock.
//
// The entry is deliberately an INDEX and not a copy. The values are already in the
// ticket's own audit file, written by the same save — duplicating them here would
// double what the busiest path in the backend writes, to record something already
// recorded. What the journal adds is order, coverage and a cheap way to bound a
// loss: which store, which key, by whom, when, and how big the payload was.
function journalLocked(entry) {
  var day = journalToday();
  var file = findOrCreateStoreFile(STORE_JOURNAL_DIR + '/' + journalFileName(day));
  var existing = file.getBlob().getDataAsString();
  if (existing && existing.charAt(existing.length - 1) !== '\n') existing += '\n';
  var line = { t: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
               ms: Date.now(),
               by: String((entry && entry.by) || ''),
               a: String((entry && entry.action) || ''),
               ir: String((entry && entry.ir) || ''),
               sec: String((entry && entry.sec) || ''),
               n: Number((entry && entry.keys && entry.keys.length) ||
                         (entry && entry.count) || 0),
               keys: (entry && entry.keys) || [],
               auto: !!(entry && entry.auto) };
  file.setContent(existing + JSON.stringify(line) + '\n');
  return line;
}

// Reading is the operator's lever, run from the editor — exactly like
// reportRecentSignins, and for the same reason: this is consulted when something
// has gone wrong, which is not the moment to be building a screen.
function readJournal(dateStr) {
  var day = String(dateStr || journalToday());
  var file = findStoreFile(STORE_JOURNAL_DIR + '/' + journalFileName(day), false);
  if (!file) return [];
  var out = [];
  file.getBlob().getDataAsString().split('\n').forEach(function (line) {
    var t = line.trim();
    if (!t) return;
    try { out.push(JSON.parse(t)); } catch (e) { /* one bad line must not hide the rest */ }
  });
  return out;
}

function reportJournal(dateStr) {
  var lines = readJournal(dateStr);
  if (!lines.length) return report('No journalled writes for ' + String(dateStr || journalToday()) + '.');
  var writers = {};
  lines.forEach(function (l) { writers[l.by] = (writers[l.by] || 0) + 1; });
  report(String(lines.length) + ' journalled write(s) on ' + String(dateStr || journalToday()) + ':');
  Object.keys(writers).sort().forEach(function (w) {
    report('  ' + w + ' — ' + writers[w]);
  });
  return report('Last write: ' + (lines[lines.length - 1].t || '') + '  ' +
                (lines[lines.length - 1].ir || '') + ' / ' + (lines[lines.length - 1].sec || ''));
}

// ── THE NIGHTLY EXPORT ────────────────────────────────────────────────────────

// Health lives in `_store/backup.json` — INSIDE the private store, not in the
// export folder. A record of whether the backup worked must not be destroyed by
// the backup rotation, and it must not be writable by anyone who can see the
// backups.
var BACKUP_HEALTH_FILE = 'backup.json';

function readBackupHealth() {
  try { return readJson(BACKUP_HEALTH_FILE) || {}; } catch (e) { return {}; }
}

function writeBackupHealth(obj) {
  writeJson(BACKUP_HEALTH_FILE, obj);
  return obj;
}

// The backup root, created on demand. NOT created by a read path, and not created
// by initializeStore either — the export is the only thing that makes it, so its
// absence means "the export has never run", which is exactly what the health line
// should say.
function getBackupRootFolder(create) {
  var it = getRootFolder().getFoldersByName(CONFIG.BACKUP_FOLDER_NAME);
  if (it.hasNext()) {
    var existing = it.next();
    // Re-assert private on an EXISTING root too: a folder created by an older
    // build may still carry the old DOMAIN_WITH_LINK/VIEW grant.
    try { existing.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); }
    catch (e) { /* owner may need to fix by hand */ }
    return existing;
  }
  if (!create) return null;
  var folder = getRootFolder().createFolder(CONFIG.BACKUP_FOLDER_NAME);
  // Backups hold customer records and internal stores, so the folder stays PRIVATE
  // to the deployment owner. The old DOMAIN_WITH_LINK/VIEW let any domain account
  // with the link read the export; no link is needed for the owner or the trigger.
  try { folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); }
  catch (e) { /* sharing is best-effort; a folder created under the private root inherits that */ }
  return folder;
}

// Credential stores are live secrets, not recoverable business data: a restore
// must never resurrect session tokens, device tokens or one-time codes. They are
// excluded from every backup snapshot, so a shared backup folder can never leak
// them. (BACKUP_EXCLUDED_FILES)
var BACKUP_EXCLUDED_FILES = ['sessions.json', 'devices.json', 'codes.json', 'attempts.json'];

// Every file that belongs in a backup, as { path, name, text }.
//
// It WALKS the store rather than naming the files, because a named list is a list
// that goes stale: the first time somebody adds a store file, the list is wrong and
// the backup is silently incomplete — the worst possible failure for a backup,
// because it looks fine. Walking means anything under `_store/` is copied by
// construction, including files added after this was written.
function collectStoreForBackup() {
  var out = [];
  function walk(folder, prefix) {
    var files = folder.getFiles();
    while (files.hasNext()) {
      var f = files.next();
      if (prefix === '' && BACKUP_EXCLUDED_FILES.indexOf(f.getName()) > -1) continue;
      out.push({ path: prefix + f.getName(), name: f.getName(), text: f.getBlob().getDataAsString() });
    }
    var subs = folder.getFolders();
    while (subs.hasNext()) {
      var sub = subs.next();
      var name = sub.getName();
      // `backups/` is the OLD snapshotStore output — a backup of a backup, growing
      // every time. It is skipped: copying it would double the export nightly for
      // no restore value at all.
      if (name === STORE_BACKUP_DIR) continue;
      walk(sub, prefix + name + '/');
    }
  }
  walk(getStoreFolder(), '');
  return out;
}

// One cell, quoted only when it has to be. Excel and Sheets both read this, and
// both are perfectly happy with an unquoted cell that needs no quoting — so
// quoting everything would make the file correct and unreadable at the same time.
// A spreadsheet cell value that must be stored as TEXT: values beginning with
// =, +, - or @ (after any leading whitespace/control characters) are formulas in
// Excel and Sheets. Plain negative numbers are kept numeric; everything else that
// could be a formula gets a leading apostrophe.
function csvFormulaSafe(v) {
  var s = (v === null || v === undefined) ? '' : String(v);
  var lead = s.replace(/^[\s\u0000-\u001F]+/, '');
  if (!/^[=+\-@]/.test(lead)) return s;
  if (/^-?\d+(?:\.\d+)?$/.test(s.trim())) return s;
  return "'" + s;
}

// One CSV cell: neutralise formula lead-ins, then quote when needed.
function csvCell(v) {
  var s = csvFormulaSafe(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvFromRows(rows) {
  return (rows || []).map(function (r) { return (r || []).map(csvCell).join(','); }).join('\n') + '\n';
}

// A store of `{ key: fieldsObject }` (irs.json, comments.json) as a table.
function csvFromKeyedStore(store, keyHeader) {
  var rows = [[keyHeader, 'field', 'value']];
  Object.keys(store || {}).sort().forEach(function (k) {
    var fields = store[k];
    if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
      Object.keys(fields).sort().forEach(function (f) {
        rows.push([k, f, fields[f]]);
      });
    } else {
      rows.push([k, '', fields]);
    }
  });
  return rows;
}

// The dated folder name. IST, always — the deployment and the desk are both there,
// and a backup named for the wrong day is worse than no name.
function backupStamp(date) {
  return Utilities.formatDate(date || new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
}

// Sections live one file per IR, so their rows are assembled rather than read.
// `bundle` is `{ "<path>": "<file text>" }` — the section files ALREADY READ by the
// raw/ pass above. It is passed in rather than re-read from Drive, because reading
// them twice was the single largest cost in the export: one Drive read per IR, paid
// again for no new information.
function sectionRows(bundle) {
  var rows = [['IR', 'section', 'field', 'value']];
  Object.keys(bundle || {}).sort().forEach(function (path) {
    var ir = String(path).replace(/^sections\//, '').replace(/\.json$/, '');
    var data;
    try { data = JSON.parse(bundle[path]); } catch (e) { return; }
    Object.keys(data || {}).sort().forEach(function (sec) {
      var fields = data[sec];
      if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
        Object.keys(fields).sort().forEach(function (f) { rows.push([ir, sec, f, fields[f]]); });
      } else {
        rows.push([ir, sec, '', fields]);
      }
    });
  });
  return rows;
}

// ── THE ROTATION ──────────────────────────────────────────────────────────────
// Grandfather–father–son, which is the oldest idea in backup design and still the
// right one: keep every night for a fortnight, then one night a week, then one
// night a month, then one night a year forever. The point is not that it saves
// space — it is that it saves space WITHOUT the retention getting worse over time,
// so "how far back can we go?" has an answer that does not decay into "a fortnight".
//
// It keeps a folder that is EITHER the newest of its day (the last 14), OR the
// newest of its week, OR the newest of its month, OR the newest of its year.
// DriveApp hands back an ITERATOR, not an array — `getFolders()` on a folder with
// 400 dated children is a FolderIterator, and calling `.forEach` on one is a
// TypeError that reads like a code bug and is really an API shape. Draining it
// first is not a stylistic choice.
function listAll(iterator) {
  var out = [];
  while (iterator.hasNext()) out.push(iterator.next());
  return out;
}

function parseFoldersByDate(folders) {
  var out = [];
  listAll(folders).forEach(function (f) {
    var m = String(f.getName()).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return;   // anything not named for a day is left alone, never deleted
    out.push({ folder: f, y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]),
               key: m[0] });
  });
  out.sort(function (a, b) { return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0); });
  return out;
}

function isoWeekKey(y, mo, d) {
  var dt = new Date(Date.UTC(y, mo - 1, d));
  var day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  var yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  var week = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return dt.getUTCFullYear() + '-W' + (week < 10 ? '0' + week : week);
}

// Returns { kept: [names], deleted: [names] } so the caller can SAY what it did
// instead of reporting a count nobody can check.
function pruneBackups(now) {
  var root = getBackupRootFolder(false);
  if (!root) return { kept: [], deleted: [] };
  var entries = parseFoldersByDate(root.getFolders());
  if (!entries.length) return { kept: [], deleted: [] };
  var kept = {};
  var n = entries.length;

  // Newest N by day.
  entries.slice(Math.max(0, n - CONFIG.BACKUP_KEEP_DAILY)).forEach(function (e) { kept[e.key] = 'daily'; });

  // Newest of each of the newest 8 weeks, and the newest of each of the newest 12
  // months. Both walk from the NEWEST end and stop counting once the quota is met,
  // so a month with 20 backups contributes one, not twenty.
  function keepNewestPer(groupFn, quota) {
    var seen = {};
    var used = 0;
    for (var i = n - 1; i >= 0 && used < quota; i--) {
      var g = groupFn(entries[i]);
      if (seen[g]) continue;
      seen[g] = true;
      if (!kept[entries[i].key]) kept[entries[i].key] = 'period';
      used++;
    }
  }
  keepNewestPer(function (e) { return isoWeekKey(e.y, e.mo, e.d); }, CONFIG.BACKUP_KEEP_WEEKLY);
  keepNewestPer(function (e) { return e.y + '-' + e.mo; }, CONFIG.BACKUP_KEEP_MONTHLY);

  // One per year, forever.
  var byYear = {};
  entries.forEach(function (e) { byYear[e.y] = e.key; });   // ascending, so last wins
  Object.keys(byYear).forEach(function (y) { if (!kept[byYear[y]]) kept[byYear[y]] = 'yearly'; });

  var deleted = [];
  entries.forEach(function (e) {
    if (kept[e.key]) return;
    try { e.folder.setTrashed(true); deleted.push(e.key); }
    catch (err) { /* a folder we cannot delete is reported by its absence from `deleted` */ }
  });
  return { kept: Object.keys(kept), deleted: deleted };
}

// ── THE EXPORT ITSELF ─────────────────────────────────────────────────────────

// Write the whole store into a dated folder: raw/, csv/, and one Sheet.
//
// ORDER MATTERS AND IT IS THE POINT: raw/ is written FIRST, because raw/ is what a
// restore rebuilds from. If the run dies half-way — a six-minute kill, a Drive
// hiccup, a quota — the folder that exists holds the thing that matters, and the
// readable extras (csv/, the Sheet) are the part that is missing. Getting that
// backwards would mean a folder full of pretty spreadsheets that cannot restore
// anything.
function exportStoreToFolder(root, stamp) {
  var started = Date.now();
  var day = root.createFolder(stamp);
  var raw = day.createFolder('raw');
  var csv = day.createFolder('csv');

  var files = collectStoreForBackup();

  // ── raw/: ONE FILE PER RECORD TYPE, NOT ONE PER RECORD ──────────────────────
  //
  // ⚠️ THIS IS THE DIFFERENCE BETWEEN A BACKUP THAT WORKS AND ONE THAT STOPS
  // WORKING AS THEY GROW, and it was measured rather than guessed. The first real
  // run — 19 IRs — took **89 seconds**, and one Drive file was created per store
  // file. At 450 IRs that is ~900 files to read and ~900 to create, at roughly
  // 0.37s a Drive operation, which is three times over the four-minute budget this
  // export is allowed. It would not have failed loudly either: Apps Script kills a
  // six-minute script with NO record anywhere, so the symptom would have been a
  // backup that just quietly stopped appearing as the company grew.
  //
  // So the parts that grow with the number of IRs — sections/, audit/ and journal/
  // — are written as ONE bundled file each, keyed by their store path. The file
  // count is now constant (~12) no matter how many tickets exist, and the data is
  // identical: the bundle is the same bytes, with their paths kept as keys.
  //
  // The paths are NOT flattened away, which was the older version's mistake to
  // avoid for a different reason: `IR409.json` belongs in `sections/` and
  // `IR409.jsonl` belongs in `audit/`, and a restore that has to guess which is
  // which is not a restore. Bundling keeps the path as the key, so nothing is
  // guessed, and `_manifest.json` lists what each bundle holds.
  var BULK = { 'sections/': 'sections.json', 'audit/': 'audit.json', 'journal/': 'journal.json' };
  var bundles = {};      // filename -> { "<path>": "<file text>" }
  var singles = [];
  files.forEach(function (f) {
    var dir = Object.keys(BULK).filter(function (d) { return f.path.indexOf(d) === 0; })[0];
    if (dir) {
      var b = BULK[dir];
      if (!bundles[b]) bundles[b] = {};
      bundles[b][f.path] = f.text;
    } else {
      singles.push(f);
    }
  });

  var manifest = { bundled: {}, single: [] };
  Object.keys(bundles).sort().forEach(function (name) {
    var paths = Object.keys(bundles[name]).sort();
    raw.createFile(name, JSON.stringify(bundles[name], null, 2), MimeType.PLAIN_TEXT);
    manifest.bundled[name] = { count: paths.length, paths: paths };
  });
  singles.forEach(function (f) {
    // PLAIN_TEXT for everything, .json and .jsonl alike. A Drive file's type is a
    // hint for whoever opens it and nothing else, and asking for JSON here would
    // make Drive try to parse a `.jsonl` (many objects, one file) and fail the
    // whole export on the busiest file in the store.
    raw.createFile(f.name, f.text, MimeType.PLAIN_TEXT);
    manifest.single.push({ path: f.path, bytes: f.text.length });
  });

  // The manifest is the restore's INDEX — what the store held on this date, how each
  // part is filed, and how big it was. It is what lets a restore say "sections/IR412
  // is missing from this archive" instead of silently putting back a smaller store,
  // which is the failure mode of a backup that cannot describe itself.
  raw.createFile('_manifest.json',
    JSON.stringify({ takenAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
                     stamp: stamp, storeFiles: files.length, manifest: manifest }, null, 2),
    MimeType.PLAIN_TEXT);

  var counts = { files: files.length, irs: 0, users: 0 };

  var irsStore  = readJson(sentinelStoreFile('__IRS__')) || {};
  var usersJson = readJson('users.json') || {};
  var accessJson = readJson('access.json') || {};
  counts.irs   = Object.keys(irsStore).length;
  counts.users = Object.keys(usersJson).length;

  var irRows   = csvFromKeyedStore(irsStore, 'IR');
  var userRows = csvFromKeyedStore(usersJson, 'email');
  var accRows  = csvFromKeyedStore(accessJson, 'key');
  // From the ALREADY-READ section files, never a second pass over Drive — reading
  // them twice was the largest single cost in the export.
  var secRows  = sectionRows(bundles['sections.json'] || {});

  csv.createFile('irs.csv',      csvFromRows(irRows),  MimeType.CSV);
  csv.createFile('users.csv',    csvFromRows(userRows), MimeType.CSV);
  csv.createFile('access.csv',   csvFromRows(accRows), MimeType.CSV);
  csv.createFile('sections.csv', csvFromRows(secRows), MimeType.CSV);

  // The Sheet. It is an OUTPUT and never an input: nothing in this backend reads it
  // back, and it is not a second copy of the app's data — it is a snapshot, dated,
  // and thrown away by the rotation like everything else in the folder. That
  // distinction is the whole reason a spreadsheet is allowed here at all. See
  // docs/02 — "No spreadsheet holds app data" is still true.
  var ss = SpreadsheetApp.create('I-PASSBOOK backup ' + stamp);
  var first = ss.getSheets()[0];
  var tabs = [
    { title: 'IRs',      rows: irRows },
    { title: 'Users',    rows: userRows },
    { title: 'Access',   rows: accRows },
    { title: 'Sections', rows: secRows }
  ];
  tabs.forEach(function (tab, i) {
    var sheet = (i === 0) ? first : ss.insertSheet(tab.title);
    if (i === 0) sheet.setName(tab.title);
    var rows = tab.rows && tab.rows.length ? tab.rows : [['(nothing to back up)']];
    // Sheets wants a rectangular range; rows of unequal length would throw. Pad
    // each row out to the widest one.
    var width = rows.reduce(function (w, r) { return Math.max(w, r.length); }, 0);
    // A sheet cell beginning with =, +, - or @ is a formula when passed to
    // setValues. Neutralise every cell and format the range as plain text so the
    // backup can never execute a stored customer value as a formula.
    var padded = rows.map(function (r) {
      var copy = r.slice();
      while (copy.length < width) copy.push('');
      return copy.map(csvFormulaSafe);
    });
    var range = sheet.getRange(1, 1, padded.length, width);
    if (range && typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
    range.setValues(padded);
    sheet.setFrozenRows(1);
  });
  var ssFile = DriveApp.getFileById(ss.getId());
  ssFile.moveTo(day);

  // How many Drive files this date actually CREATED, which is the number the
  // bundling is about and the one an operator needs to see. It is deliberately
  // separate from `counts.files`, which is how many store files were READ — that
  // one grows with the company by design and always will, so reporting it alone
  // made a working export and a broken one print the same shape of line. Printed
  // by runNightlyBackup; see the scaling note above.
  var written = Object.keys(bundles).length + singles.length + 1   // + _manifest.json
              + 4                                                  // the four CSVs
              + 1;                                                 // the Sheet

  return { folder: day, sheet: ss, sheetId: ss.getId(), counts: counts, written: written,
           tookMs: Date.now() - started, folderId: day.getId() };
}

// The nightly run. Everything that can fail is caught, because a thrown error in a
// timed trigger writes nothing anywhere and the job simply never appears to have
// run — see CONFIG.BACKUP_BUDGET_MS.
function runNightlyBackup() {
  var started = Date.now();
  var stamp = backupStamp();
  try {
    var root = getBackupRootFolder(true);
    var result = exportStoreToFolder(root, stamp);

    // A run that overran its budget is reported as a FAILURE even though it
    // finished, because at this size it did not finish normally — it finished
    // slowly, which is the shape of the thing that fails tomorrow.
    var overran = (Date.now() - started) > CONFIG.BACKUP_BUDGET_MS;

    var rotated = pruneBackups();

    writeBackupHealth({
      lastRunAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
      lastRunMs: Date.now(),
      ok: !overran,
      stamp: stamp,
      folderId: result.folderId,
      sheetUrl: result.sheet.getUrl(),
      files: result.counts.files,
      written: result.written,
      irs: result.counts.irs,
      users: result.counts.users,
      tookMs: result.tookMs,
      rotatedOut: rotated.deleted.length,
      message: overran ? 'The export finished but took longer than expected.' : 'Backup complete.'
    });

    if (overran) {
      sendAdminNotice('I-PASSBOOK backup was slow',
        'The nightly backup on ' + stamp + ' finished but took ' +
        Math.round((Date.now() - started) / 1000) + 's, over the ' +
        Math.round(CONFIG.BACKUP_BUDGET_MS / 1000) + 's budget.\n\n' + result.sheet.getUrl() + '\n');
    }
    // BOTH numbers, and they answer different questions. `read` is how much data
    // there was; `written` is how many Drive files it cost. Only the second one is
    // bounded — it stays flat as the company grows — so it is the number to watch,
    // and a line where it has started climbing with the IR count means the bundling
    // has been broken.
    return report('Backup ' + stamp + ': ' + result.counts.files + ' file(s) read, ' +
                  result.written + ' written, ' +
                  result.counts.irs + ' IR(s), ' + result.counts.users + ' account(s), ' +
                  'rotated out ' + rotated.deleted.length + ' old folder(s).');
  } catch (err) {
    var message = (err && err.message) || String(err);
    try {
      writeBackupHealth({
        lastRunAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
        lastRunMs: Date.now(),
        ok: false,
        stamp: stamp,
        tookMs: Date.now() - started,
        message: message
      });
    } catch (e2) { /* nothing left to do if even the health file cannot be written */ }

    sendAdminNotice('I-PASSBOOK BACKUP FAILED',
      'The nightly backup on ' + stamp + ' did not complete.\n\n' +
      'What it said:\n' + message + '\n\n' +
      'The previous backup folder is untouched — open the app to see when the last good one was.\n');
    return report('Backup FAILED for ' + stamp + ': ' + message);
  }
}

// ── SETTING UP THE NIGHTLY TRIGGER ────────────────────────────────────────────
// Run this ONCE from the Apps Script editor after pasting a new backend.gs. It is
// idempotent: an existing backup trigger is deleted first, so running it twice
// leaves one trigger and not two — two triggers would run the export twice a night
// into two folders, and the second would rotate the first one out early.
function installBackupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runNightlyBackup') ScriptApp.deleteTrigger(t);
  });
  // 23:40 IST — after the working day, before midnight, so "last night's backup"
  // and the date on its folder agree. A run at 00:15 would file today's data under
  // tomorrow's name and read as a day late forever.
  ScriptApp.newTrigger('runNightlyBackup').timeBased().atHour(23).nearMinute(40).everyDays(1).create();
  return report('Nightly backup trigger installed — every day at about 23:40 IST.\n' +
                'Run runNightlyBackup() once NOW to prove it works and to give the app a ' +
                '"last backup" line to show.');
}

// ── BACKUP HEALTH, FOR THE ADMIN SCREEN ───────────────────────────────────────
// Read by admins only. It reports what HAPPENED, and says "never" plainly when the
// export has never run — which is the state a fresh paste is in, and the one most
// likely to be mistaken for "fine".
// EDITOR-RUN, read-only: turn the two return-only health calls into a visible
// verdict. getBackupHealth/backupPulse deliberately return objects; the Apps
// Script editor does not print return values, which looks like "no output".
function auditNightlyBackup() {
  var h = readBackupHealth();
  var p = backupPulse();
  var lines = ['NIGHTLY BACKUP HEALTH - read-only',
               'Pulse ok: ' + p.ok,
               'Last run ms: ' + p.atMs];
  if (!p.atMs) {
    lines.push('No backup has run yet.');
  } else {
    lines.push('Last run: ' + (h.lastRunAt || '') + ' (' + backupAgeLabel(h.lastRunMs) + ')');
    lines.push('Recorded ok: ' + (h.ok !== false));
    lines.push('IRs: ' + (h.irs || 0) + ' · accounts: ' + (h.users || 0) + ' · files read: ' + (h.files || 0));
    if (h.sheetUrl) lines.push('Backup sheet: ' + h.sheetUrl);
    if (h.message) lines.push('Message: ' + h.message);
    if (p.ok !== true) lines.push('VERDICT: STALE OR FAILED — check the last run and backup folder.');
    else lines.push('VERDICT: HEALTHY.');
  }
  lines.forEach(function (l) { report(l); });
  return 'Nightly backup: ' + (p.ok ? 'healthy' : 'not healthy') + '.';
}
function getBackupHealth(email) {
  if (!isAdminEmail(email)) return { status: 'error', message: 'Admins only.' };
  var h = readBackupHealth();
  if (!h || !h.lastRunMs) {
    return { status: 'ok', never: true, ok: false, message: 'No backup has run yet.' };
  }
  // `at` is what the screen prints verbatim: "Last backup: 03-Oct-2026 23:40".
  return { status: 'ok',
           never: false,
           ok: h.ok !== false,
           at: h.lastRunAt || '',
           ago: backupAgeLabel(h.lastRunMs),
           irs: h.irs || 0,
           users: h.users || 0,
           files: h.files || 0,
           sheetUrl: h.sheetUrl || '',
           message: h.message || '' };
}

// "6h 12m ago" / "2 days ago" — the same "how long ago" wording the sign-in code
// uses, because a bare timestamp makes a person do date arithmetic to answer the
// only question they have, which is whether the backup is RECENT.
function backupAgeLabel(ms) {
  if (!ms) return '';
  var mins = Math.floor((Date.now() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  var hours = Math.floor(mins / 60);
  if (hours < 24) return hours + 'h ' + (mins % 60) + 'm ago';
  var days = Math.floor(hours / 24);
  return days + (days === 1 ? ' day ago' : ' days ago');
}

// ── THE PUBLIC PULSE — the ONE unauthenticated read, and why it is two fields ──
//
// Every other read in this file needs an identity, because every other read is app
// data. This one exists for a different reason: a backup that is quietly not running
// is the failure this whole phase is about, and the one person who must be able to
// see it is the owner, from a phone, without signing in — because when the thing
// that has broken is sign-in itself, a check that needs a sign-in is no check at all.
//
// So it answers the smallest question that is still worth asking, and it is built to
// give away as little as it can while answering it:
//
//   · TWO fields. `atMs`, the epoch milliseconds of the last run (0 = never), and
//     `ok`, the verdict. That is the entire response.
//   · NOT the message. The failure path stores whatever the exception said, and an
//     Apps Script Drive error quotes the thing it could not open. That is a name, and
//     a name here is a file id.
//   · NOT the counts, not `sheetUrl`, not the stamp, not the folder. `getBackupHealth`
//     returns all of those to an admin, over an authenticated action, and that is the
//     right place for them.
//   · NO parameter is read. There is nothing to enumerate and nothing to traverse.
//
// `ok` is false when no run has ever been recorded, when the last run recorded a
// failure, and when the last run is older than CONFIG.BACKUP_STALE_MS — three
// different causes behind one honest word, because a page that a person glances at
// does not need the difference and an anonymous caller has not earned it.
function backupPulse() {
  var h = readBackupHealth();
  var atMs = (h && h.lastRunMs) || 0;
  var ok = !!atMs && h.ok !== false && (Date.now() - atMs) <= CONFIG.BACKUP_STALE_MS;
  return { status: 'ok', atMs: atMs, ok: ok };
}

// ── THE RESTORE REHEARSAL ─────────────────────────────────────────────────────
//
// ⚠️ THE WHOLE POINT IS THAT THIS RUNS ON A DAY WHEN NOTHING IS WRONG.
//
// A backup that has never been restored is a CLAIM, not a fact. The export writes
// `raw/`, the rotation keeps it for a year, the health line goes green every
// morning — and not one of those proves the bytes can be put BACK. The failure it
// guards against is the worst shape available: the discovery happens during an
// incident, on the day something else has already gone wrong, by the person least
// able to experiment. So this rebuilds a real store from a real backup folder —
// into a scratch folder beside it — and then reads it back.
//
// Run by hand from the editor. Once to prove the path, and again whenever the shape
// of the store changes.
//
// FOUR THINGS IT DELIBERATELY IS NOT:
//
//   · NOT a restore. It writes nothing into `_store/` and it CANNOT: the only
//     folder it resolves is the backup root, and every store path it handles is a
//     key inside a backup file, never a live one. A pinned test enforces that.
//   · NOT destructive. It writes into `_rehearsal/`, a folder that is NOT named for
//     a date — so the rotation, the one thing in this app allowed to trash
//     anything, never looks at it. A second run overwrites the same files.
//   · NOT the rollback. What it proves is that the ARCHIVE is complete and
//     readable. Rebuilding the live store from it is a separate, deliberate act
//     (the procedure is in docs/08), and doing this first is what makes that act a
//     repeat of something known to work rather than the first attempt.
//   · NOT silent. It ends in a verdict. A rehearsal that cannot say PASSED has not
//     established anything, and "it printed a lot of lines" is not a result.
//
// AND IT IS BUILT TO CATCH THE TWO THINGS THAT ACTUALLY GO WRONG:
//
//   1. AN ARCHIVE THAT HOLDS LESS THAN IT SAYS. The manifest is the only thing that
//      knows what the store held that night, so every path it names is checked as
//      PRESENT, and every path found is checked as NAMED. A backup missing one
//      ticket's section file looks completely healthy from every other angle.
//   2. A STORE THAT IS COMPLETE BUT UNREADABLE. Every `.json` is parsed and every
//      `.jsonl` line is parsed. A restore that copies a corrupt file has moved the
//      problem, not fixed it.

var REHEARSAL_FOLDER_NAME = '_rehearsal';

// One dated backup folder: the one asked for by name, or the newest there is.
// `parseFoldersByDate` is reused rather than re-written, and that is the point —
// it is the ONLY function that decides what counts as a dated backup folder, so a
// name the rotation would leave alone is a name the rehearsal will not pick either.
function resolveBackupDay(root, stamp) {
  var wanted = String(stamp || '').trim();
  if (wanted) {
    var it = root.getFoldersByName(wanted);
    return it.hasNext() ? it.next() : null;
  }
  var entries = parseFoldersByDate(root.getFolders());   // ascending, so last is newest
  return entries.length ? entries[entries.length - 1].folder : null;
}

// `raw/` read back as { storePath: fileText }, plus the manifest it claims to match.
//
// The manifest is read FIRST and drives everything: the bundles are un-keyed back to
// their store paths and the singles are read by name. Doing it any other way — walking
// the folder and guessing — would make the rehearsal agree with whatever it found,
// which is exactly the assumption a rehearsal exists to test.
function readBackupRaw(dayFolder, problems) {
  var rawIt = dayFolder.getFoldersByName('raw');
  if (!rawIt.hasNext()) {
    problems.push('this folder has no raw/ — it is not a restorable backup');
    return { files: {}, manifest: {} };
  }
  var raw = rawIt.next();

  var manifestIt = raw.getFilesByName('_manifest.json');
  if (!manifestIt.hasNext()) {
    problems.push('this folder has no _manifest.json — nothing records what it should hold');
    return { files: {}, manifest: {} };
  }
  var manifest;
  try { manifest = JSON.parse(manifestIt.next().getBlob().getDataAsString()); }
  catch (e) {
    problems.push('_manifest.json is not readable: ' + e.message);
    return { files: {}, manifest: {} };
  }

  var files = {};

  // The bundles: one Drive file per record type, keyed by the store PATH, so nothing
  // has to be guessed about which IR409 belongs in sections/ and which in audit/.
  var bundled = (manifest.manifest && manifest.manifest.bundled) || {};
  Object.keys(bundled).forEach(function (name) {
    var it = raw.getFilesByName(name);
    if (!it.hasNext()) { problems.push('the bundle ' + name + ' is named in the manifest but is not in the archive'); return; }
    var bundle;
    try { bundle = JSON.parse(it.next().getBlob().getDataAsString()); }
    catch (e) { problems.push('the bundle ' + name + ' is not readable JSON: ' + e.message); return; }
    Object.keys(bundle || {}).forEach(function (path) { files[path] = bundle[path]; });
  });

  // The singles: the small fixed-name stores, written as themselves.
  ((manifest.manifest && manifest.manifest.single) || []).forEach(function (entry) {
    var path = String(entry.path || '');
    if (!path) return;
    var it = raw.getFilesByName(storeNameFor(path));
    if (!it.hasNext()) { problems.push('the manifest names ' + path + ', but the archive does not hold it'); return; }
    files[path] = it.next().getBlob().getDataAsString();
  });

  return { files: files, manifest: manifest };
}

// Everything about the archive that can be checked WITHOUT rebuilding it: is it
// complete, and is it readable. Returns nothing — it appends to `problems`, so the
// caller's verdict is the single place a pass or a fail is decided.
function verifyBackupArchive(files, manifest, problems) {
  var named = {};
  var bundled = (manifest.manifest && manifest.manifest.bundled) || {};
  Object.keys(bundled).forEach(function (name) {
    (bundled[name].paths || []).forEach(function (p) { named[p] = true; });
  });
  ((manifest.manifest && manifest.manifest.single) || []).forEach(function (e) { named[String(e.path)] = true; });

  Object.keys(named).forEach(function (p) {
    if (!Object.prototype.hasOwnProperty.call(files, p)) problems.push('the manifest names ' + p + ' but the archive does not hold it');
  });
  Object.keys(files).forEach(function (p) {
    if (!named[p]) problems.push('the archive holds ' + p + ', which the manifest does not describe');
  });

  Object.keys(files).forEach(function (p) {
    var text = String(files[p] == null ? '' : files[p]);
    if (/\.json$/.test(p)) {
      try { JSON.parse(text); } catch (e) { problems.push(p + ' is not readable JSON: ' + e.message); }
    } else if (/\.jsonl$/.test(p)) {
      text.split('\n').forEach(function (line, i) {
        var t = line.trim();
        if (!t) return;
        try { JSON.parse(t); } catch (e) { problems.push(p + ' line ' + (i + 1) + ' is not readable JSON'); }
      });
    }
  });

  // The three files the app cannot start without. Named individually rather than
  // counted, because "the archive is complete" is not the same claim as "you could
  // sign in and read a ticket from it".
  ['users.json', 'irs.json', 'access.json'].forEach(function (p) {
    if (!Object.prototype.hasOwnProperty.call(files, p)) problems.push(p + ' is missing — the app could not start from this archive');
  });
}

// The scratch folder. Its NAME is the whole safety property: not a date, so
// `parseFoldersByDate` skips it and the rotation can never reach it. It is reused
// rather than re-made, because nothing in this app may trash anything.
function getRehearsalFolder(root) {
  var it = root.getFoldersByName(REHEARSAL_FOLDER_NAME);
  return it.hasNext() ? it.next() : root.createFolder(REHEARSAL_FOLDER_NAME);
}

// A file in a folder, overwritten if it is already there. Drive happily keeps TWO
// files of the same name in one folder, so a plain createFile would make every
// re-run a little larger than the last and leave `getFilesByName` picking one of
// them at random — in a folder whose file COUNT is one of the things reported.
function writeIntoFolder(folder, name, text) {
  var it = folder.getFilesByName(name);
  if (it.hasNext()) { var f = it.next(); f.setContent(String(text)); return f; }
  return folder.createFile(name, String(text), MimeType.PLAIN_TEXT);
}

// Rebuild the store, path by path, into the scratch folder. Unbundled — one file per
// ticket, per audit log and per journal day — because that is the shape `_store/` has
// and therefore the shape a real restore produces.
//
// WHY THE INDEX IS REBUILT AND NOT COPIED, which is the one thing here a reader would
// not guess: `sections/index.json` does not hold data, it holds DRIVE FILE IDS. A
// restored file is a new file with a new id, so the archived index names ids that do
// not exist in the restored folder — every ticket read would pay a failed id lookup
// before falling back to a search. Rebuilding it from what was actually written is
// therefore part of a correct restore, and this is where that was found out.
function materializeStoreFiles(files, target) {
  var subfolders = {};
  function folderFor(dir) {
    if (!dir) return target;
    if (!subfolders[dir]) {
      var it = target.getFoldersByName(dir);
      subfolders[dir] = it.hasNext() ? it.next() : target.createFolder(dir);
    }
    return subfolders[dir];
  }

  var index = { irs: {} };
  var written = 0, sections = 0;

  Object.keys(files).sort().forEach(function (path) {
    if (path === STORE_INDEX) return;    // rebuilt below, never copied — see above
    var i = String(path).indexOf('/');
    var dir  = i < 0 ? '' : String(path).substring(0, i);
    var name = storeNameFor(path);
    var f = writeIntoFolder(folderFor(dir), name, files[path]);
    written++;
    if (dir === STORE_SECTIONS_DIR) {
      index.irs[name.replace(/\.json$/, '')] = f.getId();
      sections++;
    }
  });

  // LAST, so every id it names is already a file sitting beside it.
  writeIntoFolder(folderFor(STORE_SECTIONS_DIR), 'index.json', JSON.stringify(index));
  return { written: written, sections: sections, indexed: Object.keys(index.irs).length };
}

// Read the rebuilt copy back through the app's OWN lookup. This is what makes the
// rehearsal a proof rather than a file count: `storeFileById` is the same call a
// ticket read makes, so an index that resolves here is an index that resolves in the
// app.
function readBackRehearsal(target, built) {
  var folder = target.getFoldersByName(STORE_SECTIONS_DIR).hasNext()
    ? target.getFoldersByName(STORE_SECTIONS_DIR).next() : null;
  var idxFile = folder ? folder.getFilesByName('index.json') : null;
  var index = {};
  try { index = idxFile && idxFile.hasNext() ? JSON.parse(idxFile.next().getBlob().getDataAsString()) : {}; }
  catch (e) { index = {}; }

  var resolvable = 0;
  Object.keys(index.irs || {}).forEach(function (ir) {
    if (storeFileById(index.irs[ir])) resolvable++;
  });

  function readJsonFrom(dirName, name) {
    var dir = dirName ? target.getFoldersByName(dirName) : null;
    var holder = dirName ? (dir && dir.hasNext() ? dir.next() : null) : target;
    if (!holder) return null;
    var it = holder.getFilesByName(name);
    if (!it.hasNext()) return null;
    try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (e) { return null; }
  }

  var users = readJsonFrom('', 'users.json');
  var irs   = readJsonFrom('', 'irs.json');
  return {
    indexed: Object.keys(index.irs || {}).length,
    resolvable: resolvable,
    accounts: users ? Object.keys(users).length : -1,
    tickets: irs ? Object.keys(irs).length : -1,
    written: built.written
  };
}

// The rehearsal itself. Returns (and logs) a plain-text report, because the editor
// never displays a return value — see `report`.
function rehearseRestore(stamp) {
  var problems = [];
  try {
    var root = getBackupRootFolder(false);
    if (!root) return report('No backup exists yet, so there is nothing to rehearse.\n' +
                             'Run runNightlyBackup() once, then run this again.');

    var day = resolveBackupDay(root, stamp);
    if (!day) {
      return report(String(stamp || '').trim()
        ? 'There is no backup folder named "' + String(stamp).trim() + '" in ' + CONFIG.BACKUP_FOLDER_NAME + '.'
        : 'There are no dated backup folders in ' + CONFIG.BACKUP_FOLDER_NAME + ' yet.');
    }

    var read = readBackupRaw(day, problems);
    verifyBackupArchive(read.files, read.manifest, problems);

    // The copy is written even when the archive has problems, because a
    // half-readable store is easier to look at than to describe — but the verdict
    // below is what a person acts on, and it cannot be PASSED.
    var target = getRehearsalFolder(root);
    var built = materializeStoreFiles(read.files, target);
    var back = readBackRehearsal(target, built);

    var lines = [];
    lines.push('Restore rehearsal — ' + day.getName());
    lines.push('');
    lines.push('Source:  ' + day.getUrl());
    lines.push('Copy:    ' + target.getUrl());
    lines.push('');
    lines.push('Rebuilt ' + built.written + ' store file(s): one file per ticket, per audit');
    lines.push('log and per journal day — the shape _store/ actually has.');
    lines.push('');
    lines.push('Verified:');
    lines.push('  · every file the manifest names is present, and nothing is described that is not present');
    lines.push('  · every JSON file parses, and every line of every journal parses');
    lines.push('  · the ticket index was REBUILT from the restored files (it holds Drive file');
    lines.push('    ids, which a restore changes), and all ' + back.resolvable + ' of ' + back.indexed +
               ' ticket(s) resolve');
    lines.push('  · users.json reads back with ' + back.accounts + ' account(s); irs.json with ' + back.tickets + ' IR(s)');
    lines.push('');
    lines.push('NOT in this archive: uploaded photos and documents. They live in the per-IR');
    lines.push('folders rather than the store, so a restore from here brings back every record');
    lines.push('and every link, but not the files themselves.');
    lines.push('');

    if (problems.length) {
      lines.push('PROBLEMS (' + problems.length + '):');
      problems.forEach(function (p) { lines.push('  ! ' + p); });
      lines.push('');
      lines.push('REHEARSAL FAILED — this archive is not complete, and a restore from it');
      lines.push('would not bring back everything it says it holds. Do not treat it as a');
      lines.push('rollback path until these are resolved.');
      return report(lines.join('\n'));
    }

    lines.push('REHEARSAL PASSED — this archive rebuilds into a store the app can read.');
    return report(lines.join('\n'));
  } catch (err) {
    return report('RESTORE REHEARSAL FAILED: ' + ((err && err.message) || String(err)));
  }
}

// ── ONE-TIME SETUP (run from the Apps Script editor) ──────────────────────────
// Creates `_store/` and its subfolders, and seeds the files that a read path is
// not allowed to create on its own. Nothing here is idempotent-by-accident: an
// existing file is left exactly as it is.
function initializeStore() {
  var root = getRootFolder();
  var it = root.getFoldersByName(CONFIG.STORE_FOLDER_NAME);
  var store = it.hasNext() ? it.next() : root.createFolder(CONFIG.STORE_FOLDER_NAME);

  // `_store/` must NOT be link-shared. The upload folders beside it are, and the
  // upload FILES are shared individually — but this folder holds account records,
  // session tokens and any legacy password hashes/salts, so a link on it would hand
  // them to anyone.
  store.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

  getStoreSubfolder(STORE_SECTIONS_DIR, true);
  getStoreSubfolder(STORE_AUDIT_DIR, true);
  getStoreSubfolder(STORE_BACKUP_DIR, true);

  var seeded = [];
  // `ids.json` is seeded EMPTY, never with a plausible-looking placeholder: a
  // placeholder would be mistaken for real config and would send a reader at a sheet
  // that does not exist. An empty file means every required reader throws its named
  // error until seedStoreIds() has run, which is the honest state.
  //
  // Consequence worth knowing: because it IS seeded, readJson('ids.json') answers `{}`
  // and never null on a normal install, so "not configured" must be tested by KEY and
  // never by the file being absent.
  [['users.json', {}], ['sessions.json', { tokens: {} }], ['codes.json', { entries: [] }],
   ['attempts.json', {}], ['access.json', { departments: {}, memberships: {} }],
   ['irs.json', {}], ['config.json', {}], ['kb.json', {}], ['comments.json', {}],
   ['devices.json', { devices: {} }], ['companies.json', { companies: {} }],
   ['corrections.json', { items: {} }],
   // The customer portal's own file. Seeded so a fresh install has somewhere to write,
   // and so the backup's file count includes it from the first night.
   [PORTAL_STORE_FILE, { cr: {}, library: [], companies: {} }],
   [STORE_IDS_FILE, {}],
   [STORE_INDEX, { irs: {} }],
   [IR_REGISTRY_FILE, { irs: {} }]
  ].forEach(function (pair) {
    if (findStoreFile(pair[0], false)) return;
    writeJson(pair[0], pair[1]);
    seeded.push(pair[0]);
  });

  var out = 'Store folder: ' + store.getName() + ' (id ' + store.getId() + ')\n' +
            'Sharing: PRIVATE (not link-shared)\n' +
            'Seeded: ' + (seeded.length ? seeded.join(', ') : '(nothing — every file already existed)') + '\n' +
            'Next: seedStoreIds() → seedDepartments() → seedMemberships() → bootstrapAdmin() → seedAccounts()';
  report(out);
  return out;
}

// ── seedStoreIds() — the Sheet and Drive ids, once, from the editor ───────────
//
// ⚠ RUN THIS ONCE, AND RUN IT FIRST. Until it does, `_store/ids.json` is empty and
// every reader that needs an id throws its named error — the IR list, the ticket
// view, the email timeline and the legacy records all answer "ids.json has no
// irRepoSheetId" rather than a platform message.
//
// HOW TO SUPPLY THE VALUES. Put a Script Property named SEED_STORE_IDS holding a
// JSON object, run this function, then the property deletes itself:
//
//   { "irRepoSheetId": "…", "legacySheetId": "…",
//     "clientDirectorySheetId": "…", "externalEmails": ["someone@example.com"] }
//
// It is read from a PROPERTY and then deleted on purpose. The alternative — typing
// the ids into this function — would put them straight back into a public repository
// the moment anyone committed, which is the whole thing this change exists to stop.
// One authority afterwards: `_store/ids.json`.
//
// ⚠ These values are NOT in git and never have been since 2026-10-17. If they are
// lost, they are recoverable from the sheets themselves (the id is in the sheet's
// URL) — so the cost of losing them is a re-paste, never data loss.
var SEED_IDS_PROPERTY = 'SEED_STORE_IDS';

// The keys seedStoreIds() will accept. Anything else in the blob is reported and
// ignored rather than written: a typo'd key that silently wrote nothing would look
// exactly like a successful seed.
var STORE_ID_KEYS = ['irRepoSheetId', 'legacySheetId', 'clientDirectorySheetId', 'externalEmails'];

function seedStoreIds(force) {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty(SEED_IDS_PROPERTY);
  if (!raw) {
    return report('No "' + SEED_IDS_PROPERTY + '" Script Property found.\n' +
                  'Set it (Project Settings → Script Properties) to a JSON object with the keys:\n  ' +
                  STORE_ID_KEYS.join(', ') + '\nThen run seedStoreIds() again.');
  }

  var incoming;
  try { incoming = JSON.parse(raw); }
  catch (e) { return report('The "' + SEED_IDS_PROPERTY + '" property is not valid JSON (' + e.message + '). Nothing was changed.'); }
  if (!incoming || typeof incoming !== 'object') {
    return report('The "' + SEED_IDS_PROPERTY + '" property must be a JSON OBJECT. Nothing was changed.');
  }

  // A CLOBBER GUARD. ids.json changes approximately never, and a half-remembered
  // re-run is exactly how a working set of ids gets replaced by an empty one. So an
  // existing non-empty file is only replaced when the caller says so explicitly.
  var existing = readJson(STORE_IDS_FILE) || {};
  var alreadyHas = STORE_ID_KEYS.filter(function (k) { return existing[k] !== undefined; });
  if (alreadyHas.length && !force) {
    return report('_store/' + STORE_IDS_FILE + ' already holds ' + alreadyHas.join(', ') + '.\n' +
                  'Nothing was changed. To replace it on purpose, run  seedStoreIds(true)');
  }

  var unknown = Object.keys(incoming).filter(function (k) { return STORE_ID_KEYS.indexOf(k) < 0; });

  // MERGE, never replace: a seed that carries only the ids it knows about must not
  // drop the ones already stored.
  var next = {};
  STORE_ID_KEYS.forEach(function (k) { if (existing[k] !== undefined) next[k] = existing[k]; });
  STORE_ID_KEYS.forEach(function (k) { if (incoming[k] !== undefined) next[k] = incoming[k]; });

  var missing = STORE_ID_KEYS.filter(function (k) { return next[k] === undefined || next[k] === ''; });

  writeJson(STORE_IDS_FILE, next);
  forgetStoreIds();   // so THIS execution and the next one see it, not the six-hour-old cache

  // The property deletes itself ONLY on a write that actually happened. A failed or
  // refused run leaves the blob in place so the operator can fix it and retry without
  // re-pasting the values.
  try { props.deleteProperty(SEED_IDS_PROPERTY); }
  catch (e) { /* it stays; harmless, and re-running is now a no-op because of the guard */ }

  var lines = ['_store/' + STORE_IDS_FILE + ' written.'];
  lines.push('Set: ' + STORE_ID_KEYS.filter(function (k) { return next[k] !== undefined && next[k] !== ''; })
                              .map(function (k) { return k + (Array.isArray(next[k]) ? ' (' + next[k].join(', ') + ')' : ''); })
                              .join(', ') || '(nothing)');
  if (missing.length) {
    lines.push('⚠ STILL MISSING: ' + missing.join(', ') + ' — the reader that needs it will throw until it is set.');
  }
  if (unknown.length) lines.push('⚠ IGNORED (not a known key): ' + unknown.join(', '));
  lines.push('The "' + SEED_IDS_PROPERTY + '" Script Property has been deleted.');

  var out = lines.join('\n');
  report(out);
  return out;
}

// Set the ONE value that cannot live in ids.json: the `_store/` root folder.
// Editor-run, like seedStoreIds(), and separate from it because it must exist BEFORE
// any store file can be read — including the ids file itself.
//
//   setStoreRootFolder('1abc…')     // the Drive folder that CONTAINS `_store/`
function setStoreRootFolder(id) {
  id = String(id || '').trim();
  if (!id) {
    var cur = null;
    try { cur = PropertiesService.getScriptProperties().getProperty(ROOT_FOLDER_PROPERTY); } catch (e) {}
    return report(ROOT_FOLDER_PROPERTY + ' is ' + (cur ? 'set.' : 'NOT set.') +
                  '\nCall setStoreRootFolder(\'<the Drive folder id>\') to set it.');
  }
  PropertiesService.getScriptProperties().setProperty(ROOT_FOLDER_PROPERTY, id);
  _rootFolderMemo = null;
  _storeFolderMemo = null;   // the next read must resolve against the NEW folder
  return report(ROOT_FOLDER_PROPERTY + ' set.\nNow run seedStoreIds() (if you have not), then initializeStore().');
}

// Set the evidence root. Editor-run, like setStoreRootFolder(), because it is a
// deployment fact rather than app data:
//
//   setByIdFolder('1yN_...')     // the owner's "By ID" folder
//
// It validates that the folder is readable by this account before storing the id.
// A wrong id that is silently saved would make every folder link empty and every
// audit read "not configured", which is the harder failure to diagnose.
function setByIdFolder(id) {
  id = String(id || '').trim();
  if (!id) {
    var cur = byIdFolderId();
    return report(BY_ID_FOLDER_PROPERTY + ' is ' + (cur ? 'set.' : 'NOT set.') +
                  '\nCall setByIdFolder(\'<the By ID folder id>\') to set it.');
  }
  var folder = null, name = '';
  try {
    folder = DriveApp.getFolderById(id);
    name = folder.getName();
  } catch (e) {
    return report('Could not open that folder: ' + ((e && e.message) || String(e)) +
                  '\nNothing was changed. Check the id and that this account can read the folder.');
  }
  PropertiesService.getScriptProperties().setProperty(BY_ID_FOLDER_PROPERTY, id);
  return report(BY_ID_FOLDER_PROPERTY + ' set to "' + name + '".\n' +
                'The Report tab will now link each IR to its folder under it.');
}

// EDITOR-RUN, NOT ROUTED. Answers the one question "Access denied: DriveApp"
// raises: which account is the script actually running as, and what does that
// account see at the two folders the upload path touches? It is read-only; add no
// route for this, and create no probe file (the suites forbid erasing, and a
// leftover probe in By ID would confuse the normalisation planner).
function diagnosePreRelease() {
  var out = [];
  var eff = '', active = '';
  try { eff = Session.getEffectiveUser().getEmail(); } catch (e) {}
  try { active = Session.getActiveUser().getEmail(); } catch (e) {}
  out.push('Script runs as (effective user): ' + (eff || '(unreadable)'));
  out.push('Browser user (active user): ' + (active || '(unreadable)'));
  try {
    var acc = accessStore();
    var keys = Object.keys(acc.customers || {});
    if (!keys.length) out.push('Customer accounts: NONE');
    keys.forEach(function (k) { out.push('Customer: ' + k + ' -> ' + acc.customers[k]); });
  } catch (e) {
    out.push('access.json could not be read: ' + ((e && e.message) || e));
  }
  var id = byIdFolderId();
  out.push('By ID folder id: ' + (id || '(NOT SET - run setByIdFolder(...))'));
  if (id) {
    var folder = null;
    try {
      folder = DriveApp.getFolderById(id);
      out.push('By ID folder: "' + folder.getName() + '"');
    } catch (e) {
      out.push('By ID folder OPEN FAILED: ' + ((e && e.message) || e));
    }
    if (folder) describeDriveFolder_(folder, 'By ID', out);
  }
  try { describeDriveFolder_(getRootFolder(), 'App root', out); }
  catch (e) { out.push('App root: OPEN FAILED - ' + ((e && e.message) || e)); }
  out.push('If a submission still says "Access denied: DriveApp", the effective user above');
  out.push('needs EDITOR access to that By ID folder (or it is a Shared Drive where');
  out.push('DriveApp cannot create files). Share the folder, or deploy the script under');
  out.push('the account that owns it, then paste a New version.');
  return report(out.join('\n'));
}
function describeDriveFolder_(folder, label, out) {
  try { out.push(label + ': owner ' + folder.getOwner().getEmail()); }
  catch (e) { out.push(label + ': owner (unreadable - normal on a shared drive)'); }
  try { out.push(label + ': sharing ' + folder.getSharingAccess()); }
  catch (e) { out.push(label + ': sharing (unreadable)'); }
}

// EDITOR-RUN, NOT ROUTED. Repairs evidence uploaded BEFORE the addViewer fallback:
// tries a public link first, then shares the file with the reporter named on the
// ticket. Idempotent, and it never deletes or moves anything. Run it once after the
// backend paste that added the fallback; new uploads repair themselves.
function repairAppEvidenceSharing() {
  var out = [];
  var reg = null;
  try { reg = irRegistry(); } catch (e) { return report('Could not read the IR registry: ' + ((e && e.message) || e)); }
  Object.keys(reg.irs || {}).forEach(function (key) {
    var rec = reg.irs[key];
    if (!rec || rec.source !== 'app' || !rec.fields) return;
    var email = String(rec.fields.contactEmail || '').trim();
    if (!email || !/@/.test(email)) return;
    ['evidenceFormN', 'evidenceFormQ'].forEach(function (fieldId) {
      String(rec.fields[fieldId] || '').split(/[\s,]+/).filter(Boolean).forEach(function (link) {
        var id = driveFileIdFromUrl(link);
        if (!id) return;
        try {
          var file = DriveApp.getFileById(id);
          var publicLink = false;
          try {
            file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
            publicLink = true;
          } catch (e) { /* fall through to the named viewer */ }
          if (!publicLink) file.addViewer(email);
          out.push(rec.irNumber + ' | ' + file.getName() + ' -> ' + (publicLink ? 'anyone with the link' : email));
        } catch (e) {
          out.push(rec.irNumber + ' | ' + link + ' FAILED: ' + ((e && e.message) || e));
        }
      });
    });
  });
  return report(out.length ? out.join('\n') : 'No app evidence links found.');
}


function folderIdFromUrl(value) {
  var s = String(value == null ? '' : value).trim();
  if (/^[-\w]{25,}$/.test(s)) return s;
  var m = s.match(/\/folders\/([-\w]{25,})/) || s.match(/[?&]id=([-\w]{25,})/);
  return m ? m[1] : '';
}

function formResponseEvidenceFolderId() {
  try {
    return String(PropertiesService.getScriptProperties()
      .getProperty(FORM_EVIDENCE_FOLDER_PROPERTY) || '').trim();
  } catch (e) { return ''; }
}

function setFormResponseEvidenceFolder(idOrUrl) {
  var id = folderIdFromUrl(idOrUrl);
  if (!id) {
    var cur = formResponseEvidenceFolderId();
    return report(FORM_EVIDENCE_FOLDER_PROPERTY + ' is ' + (cur ? 'set.' : 'NOT set.') +
                  '\nCall setFormResponseEvidenceFolder(\'<the Form upload folder URL or id>\') once.');
  }
  var name = '';
  try { name = DriveApp.getFolderById(id).getName(); }
  catch (e) {
    return report('Could not open that folder: ' + ((e && e.message) || String(e)) +
                  '\nNothing was changed. Check the URL and that this account can read it.');
  }
  PropertiesService.getScriptProperties().setProperty(FORM_EVIDENCE_FOLDER_PROPERTY, id);
  return report(FORM_EVIDENCE_FOLDER_PROPERTY + ' set to "' + name + '".\n' +
                'Now run auditFormResponseEvidence() before importing.');
}

function setEmailImportSheetId(idOrUrl) {
  var s = String(idOrUrl == null ? '' : idOrUrl).trim();
  var id = (s.match(/\/spreadsheets\/d\/([-\w]{25,})/) || s.match(/[?&]id=([-\w]{25,})/) || [])[1] || s;
  if (!/^[-\w]{25,}$/.test(id)) {
    var cur = '';
    try { cur = PropertiesService.getScriptProperties().getProperty(EMAIL_IMPORT_SHEET_PROPERTY) || ''; }
    catch (e) { /* unset */ }
    return report(EMAIL_IMPORT_SHEET_PROPERTY + ' is ' + (cur ? 'set.' : 'NOT set.') +
                  '\nCall setEmailImportSheetId(\'<Form Responses spreadsheet URL>\') once.');
  }
  var ss = null;
  try { ss = SpreadsheetApp.openById(id); }
  catch (e) {
    return report('Could not open that spreadsheet: ' + ((e && e.message) || String(e)) +
                  '\nNothing was changed. Share it with this account as Viewer, then try again.');
  }
  PropertiesService.getScriptProperties().setProperty(EMAIL_IMPORT_SHEET_PROPERTY, id);
  return report(EMAIL_IMPORT_SHEET_PROPERTY + ' set to "' + ss.getName() + '".\n' +
                'The email importers can now read Email_Index without the private _store.');
}

// The ONE place a stored value becomes a Date.
//
// Internal dates — session expiry, lockout-until, created-at, last-seen — are
// stored as epoch MILLISECONDS, because JSON has no date type. Stored as a
// display string instead, `exp < now` compares a string to a Date, coerces to
// NaN, and silently ACCEPTS an expired session. Only the audit `timestamp` stays
// a string, because the timeline prints it verbatim.
function asDate(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return v;
  var n = Number(v);
  if (!isNaN(n)) return new Date(n);
  var d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// USERS - one record per account, keyed by lowercase email.
// { "someone@indrones.com": { createdAt, createdBy, status, name, lastLoginAt,
//                             appVersion } }
//
// `appVersion` is the build the account last SIGNED IN with (see stampSignin),
// which is what powers the admin's "who is still on the old one?" list. It is a
// sign-in fact, not a live one: someone who has been signed in all day keeps
// yesterday's number until they sign in again, and the record's own lastLoginAt
// is what says how old that answer is.
//
// There is NO self-signup and NO password. The admin creates every account from
// the app; the person signs in with their email and a 6-digit code we mail them.
// Older records may still carry hash/salt/mustChange fields from the retired
// temp-password scheme - they are ignored everywhere.
//
// Everyone who signs in gets VIEW + COMMENT on every section by default; EDIT
// comes only from department membership (see getEffectiveAccess).
function usersKey(email) { return String(email || '').toLowerCase().trim(); }

function allUsers() {
  var u = readJson('users.json');
  return (u && typeof u === 'object') ? u : {};
}

// One account record, or null. Never creates the file — an authority store is
// never brought into existence by a read.
function findUser(email) {
  var k = usersKey(email);
  return k ? (allUsers()[k] || null) : null;
}

// One field of a record, as a trimmed string (or '' when unset). The old
// `userCol(row, 'Name')` read a sheet column by its header; a record has names.
function userField(u, name) {
  if (!u) return '';
  var v = u[name];
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v.trim() : String(v);
}

// The app version a device reports when it signs in, as `v<digits>` — or '' when
// it reports nothing usable.
//
// Validated rather than trusted because this string is a REQUEST BODY value that
// is stored in users.json, served back by listUsers and rendered into the admin's
// Versions list. Anything that survives here has to be safe to put in a record
// and, from there, on a screen. The admin UI escapes it as well; this is the half
// that keeps the junk out of the store in the first place.
//
// Returning '' matters as much as the regex: a device running a cached app.js
// from before this feature reports no version at all, and that device's last
// KNOWN version must be kept rather than overwritten with a blank. "Unknown" is
// not an answer, and the oldest device is the one worth seeing in the list.
function loginVersion(raw) {
  var v = String(raw == null ? '' : raw).trim();
  return /^v\d{1,4}$/.test(v) ? v : '';
}

// Stamp the sign-in facts onto a user record. MUST be called with the caller
// already holding the users.json row lock and the store already read — it is a
// pure in-memory edit, deliberately, because a second read-modify-write here
// would both cost Drive operations and open a window where two concurrent
// sign-ins each write back a copy that lost the other's update.
//
// `version` blank leaves the stored value alone (see loginVersion above); the
// same is true of a record that predates the field.
function stampSignin(u, version) {
  if (!u) return;
  u.lastLoginAt = Date.now();
  var v = loginVersion(version);
  if (v) u.appVersion = v;
}

// NOTE: there is deliberately no `saveUser(email, rec)` helper any more. Every
// write to users.json is a key assignment made INLINE inside the lock that read
// it, because the record being written has to be the one the lock protects — a
// helper taking a record from its caller cannot promise that, and one taking its
// own lock would be a nested lock on every path that already holds one.

// SESSIONS — { tokens: { "<uuid>": { email, createdAt, expiresAt, revokedAt } } }
//
// Keyed by the token itself, so a lookup is one key read and a revoke is one key
// assignment: no row scan, and nothing that can shift under a concurrent write.
//
// A MISSING or malformed sessions.json THROWS rather than reading as "nobody is
// signed in". initializeStore() creates the file, so its absence means the store
// is wrong, not that all twenty users logged out — and answering "no sessions"
// there would sign out the whole company in one poll window. See lookupSession.
function sessionsTokens() {
  var s = readJson('sessions.json');
  if (!s || !s.tokens || typeof s.tokens !== 'object') {
    throw new Error('Store file sessions.json is missing or malformed — run initializeStore() from the Apps Script editor.');
  }
  return s.tokens;
}

// Drop tokens that expired more than 7 days ago, and revoked tokens more than 7
// days after their revocation. Operates on an already-read store; the caller holds
// the lock and does the write.
//
// The revocation cutoff also retires tombstones for legacy long-lived tokens
// capped by lookupSession, so sessions.json cannot grow without bound.
function pruneSessionsIn(store) {
  var cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  var n = 0;
  Object.keys(store.tokens).forEach(function (t) {
    var rec = store.tokens[t];
    var exp = asDate(rec.expiresAt);
    var revoked = asDate(rec.revokedAt);
    if (!exp || exp.getTime() < cutoff ||
        (revoked && revoked.getTime() < cutoff)) {
      delete store.tokens[t]; n++;
    }
  });
  return n;
}

// Revoke every session for an email IN an already-read store. Called on password
// change/reset and when an account is disabled — the cheap alternative to
// checking Status on every single authenticated request.
function revokeSessionsForIn(store, email) {
  email = usersKey(email);
  if (!email || !store || !store.tokens) return 0;
  var now = Date.now(), n = 0;
  Object.keys(store.tokens).forEach(function (t) {
    var s = store.tokens[t];
    if (usersKey(s.email) !== email) return;
    if (s.revokedAt) return;
    s.revokedAt = now;
    n++;
  });
  return n;
}

// Drop every outstanding emailed sign-in / handoff code for an account, inside
// the caller's lock. Disabling must end access immediately, not only for sessions
// already minted: an unexpired 8-hour code would still redeem after re-enable.
function revokeCodesForIn(email) {
  var k = usersKey(email);
  if (!k) return false;
  var raw = readJsonLocked('codes.json');
  if (!raw || !(raw.entries instanceof Array)) return false;
  var kept = raw.entries.filter(function (e) {
    return !e || usersKey(e.email) !== k;
  });
  if (kept.length === raw.entries.length) return false;
  writeJsonLocked('codes.json', { entries: kept });
  return true;
}

// Mint a fresh session token for an email and record it in the session store.
//
// Locked, and the read happens INSIDE the lock. In the sheet version this was an
// atomic `appendRow` and needed no lock; as a read-merge-write, a sign-in racing
// a session slide would lose the newly minted token and eject the user on their
// very next request. Throws if the lock cannot be taken — a failure to mint must
// never be mistaken for a token.
//
// One ACTIVE SESSION per account (the owner's "option A", chosen 2026-09-21):
// minting here retires every OTHER live token of the same email, in the same write.
// The accepted cost was stated before the choice: signing in on the phone signs the
// desktop out.
//
// `persistent` is accepted only for backwards compatibility with older callers and
// is IGNORED. A client flag must never extend a session: every token gets the same
// 8h30m absolute expiry, and no token is exempt from retirement by a later sign-in.
// Legacy long-lived tokens from older builds are capped in lookupSession.
function mintSession(email, persistent) {
  return withRowLockOrThrow(function () {
    var caller = usersKey(email);
    // The account must still exist and be active INSIDE the mint lock. Disable
    // and purge revoke sessions under this same lock; re-checking here makes
    // session mint atomic with account lifecycle, so an in-flight sign-in racing
    // a disable/purge can never leave a fresh unrevoked token behind.
    var users = readJsonLocked('users.json') || {};
    var account = users[caller];
    if (!caller || !account || userField(account, 'status').toLowerCase() === 'disabled') {
      throw new Error('This account is disabled or no longer exists.');
    }
    var store = readJsonLocked('sessions.json');
    if (!store || !store.tokens) store = { tokens: {} };
    var token  = Utilities.getUuid();
    var now    = Date.now();
    var hours  = CONFIG.SESSION_HOURS;
    store.tokens[token] = {
      email:      caller,
      createdAt:  now,
      expiresAt:  now + hours * 60 * 60 * 1000,
      revokedAt:  null,
      persistent: false
    };
    // The retirement: every other live token of this email dies with the new one.
    // Legacy persistent tokens are retired too — there is no exempt class.
    Object.keys(store.tokens).forEach(function (t) {
      if (t === token) return;
      var s = store.tokens[t];
      if (s.revokedAt) return;
      if (usersKey(s.email) !== caller) return;
      s.revokedAt = now;
    });
    // There is deliberately NO lastSeenAt. It existed for the sliding expiry, and
    // with an ABSOLUTE expiry nothing would ever update or read it — a field named
    // "last seen" that only ever held the mint time would be worse than absent,
    // because the next person to reason about session lifetime would believe it.
    // Opportunistic prune of long-expired tokens, in the same write. Never from
    // inside lookupSession, where a write would race the read it is serving.
    pruneSessionsIn(store);
    writeJsonLocked('sessions.json', store);
    return token;
  });
}

// Serialise a read-merge-write sequence against the Drive store.
//
// Drive has no transactions, no atomic append and no compare-and-set. Every store
// write is therefore a whole-file replace, and two concurrent writers that each
// read before the other wrote will lose one of the two changes. The sheet version
// did not have this problem for ordinary saves — two saves upserted two separate
// ROWS and could not clobber each other — so this lock is a genuine new cost of
// moving to files, and it is why it is not optional.
//
// The scope is precise: ONLY `read → merge → write` goes inside. A single global
// script lock is the only mutual exclusion Apps Script offers, so the goal is to
// keep the critical section short, not to avoid it. Uploads — base64 decode,
// createFile, setSharing, MailApp.sendEmail — all happen OUTSIDE.
//
// Two rules that matter, both about nesting:
//
//   • ONE locked entry point per action. Nested withRowLock calls are avoided by
//     construction, never by testing whether the lock is re-entrant — that is not
//     documented. A helper called from inside a lock takes the `*In` / `*Locked`
//     form that assumes the lock is already held.
//   • Read with readJsonLocked inside the lock, never readJson. readJson is
//     memoised per execution, so a value read before the lock was taken would
//     clobber whatever landed in between.
//
// Pure reads are deliberately NOT locked. getPassbook, getAuditLog, listIRs,
// sessionCheck and ping tolerate a slightly stale snapshot — which is already true
// today — and the frontend polls comments every 90s per user, so locking reads
// would put ~800 requests an hour in front of one lock.
function withRowLock(fn) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (e) {
    // Could not get the lock: refuse rather than proceed unprotected.
    return { status: 'error', message: LOCK_BUSY_MESSAGE };
  }
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e2) { /* execution ending anyway */ }
  }
}

// The same lock, for a path whose return value is NOT a response envelope — a
// session token, a count. Handing those an error OBJECT would read as success, so
// a failure to acquire the lock throws instead and the caller's own error
// handling answers.
function withRowLockOrThrow(fn) {
  var out = withRowLock(function () { return { ok: true, value: fn() }; });
  if (!out || out.ok !== true) throw new Error((out && out.message) || LOCK_BUSY_MESSAGE);
  return out.value;
}

// Says what happened in the user's terms: the save did not reach the server, so
// the app's "⚠ Retry Save" draft is the right thing to show. The old wording
// blamed "another admin change", which was alarming and simply wrong for an
// ordinary save that happened to overlap another one.
var LOCK_BUSY_MESSAGE = 'The server was busy and this change was NOT saved — please try again.';

// Revoke every session belonging to an email. Called on password change/reset and
// when an account is disabled — the cheap alternative to checking Status on every
// single authenticated request. Locked; see revokeSessionsForIn for the form that
// runs inside a lock the caller already holds.
function revokeAllSessions(email) {
  if (!usersKey(email)) return 0;
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('sessions.json');
    if (!store || !store.tokens) return 0;
    var n = revokeSessionsForIn(store, email);
    if (n) writeJsonLocked('sessions.json', store);
    // The quick-unlock devices go with the sessions: "signed out everywhere"
    // means everywhere. One more locked touch on the same occasion, not a new
    // endpoint and not a new lock to reason about.
    var devs = readJsonLocked('devices.json');
    if (devs && devs.devices && revokeDevicesForIn(devs, email)) {
      writeJsonLocked('devices.json', devs);
    }
    return n;
  });
}

// Delete session tokens that expired more than 7 days ago. Safe anytime; nothing
// calls it automatically except a best-effort prune at sign-in.
function pruneSessions() {
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('sessions.json');
    if (!store || !store.tokens) return 0;
    var n = pruneSessionsIn(store);
    if (n) writeJsonLocked('sessions.json', store);
    return n;
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// QUICK-UNLOCK DEVICES — the registered personal phone/laptop that may mint a
// session with a local gesture (fingerprint via WebAuthn, or a 3×3 pattern)
// instead of the daily email+code. Kept in `_store/devices.json`.
// ──────────────────────────────────────────────────────────────────────────────
// The honest model, so no reader over-trusts it: the SERVER-side credential is a
// long random per-device token (a uuid, the handoff record's alphabet) that only
// ever lives on that one device; the fingerprint or pattern is the LOCAL gesture
// that happens before the token is presented — the platform authenticator's
// user-verification prompt, not something this backend can verify. So the token
// gates remotely (a stolen token never leaves the device) and the gesture gates
// locally. The daily mailed code stays exactly as strong as it was — this is a
// second door for a device that has already done a real sign-in once.
//
// { devices: { "<32-hex token>": { email, createdAt, lastUnlockAt, revokedAt } } }
//
// A MISSING or malformed devices.json follows the sessions.json rule: throw, and
// name the file — a wrong store is wrong, not "no devices registered".
function devicesRegister() {
  var d = readJson('devices.json');
  if (!d || !d.devices || typeof d.devices !== 'object') {
    throw new Error('Store file devices.json is missing or malformed — run initializeStore() from the Apps Script editor.');
  }
  return d.devices;
}

// Drop device tokens unused for 90 days, in an already-read store. The caller
// holds the lock and does the write.
function pruneDevicesIn(store) {
  var cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
  var n = 0;
  Object.keys(store.devices).forEach(function (t) {
    var rec = store.devices[t];
    if (rec.revokedAt) { delete store.devices[t]; n++; return; }
    var last = asDate(rec.lastUnlockAt) || asDate(rec.createdAt);
    if (!last || last.getTime() < cutoff) { delete store.devices[t]; n++; }
  });
  return n;
}

// Revoke every registered device for an email IN an already-read store — the
// revokeSessionsForIn contract, extended to devices. Password change/reset and
// account disable retire the phone's quick-unlock too: a password change that
// left a permanent device token alive would make that change cosmetic for
// anyone holding the phone.
function revokeDevicesForIn(store, email) {
  email = usersKey(email);
  if (!email || !store || !store.devices) return 0;
  var now = Date.now(), n = 0;
  Object.keys(store.devices).forEach(function (t) {
    var rec = store.devices[t];
    if (usersKey(rec.email) !== email || rec.revokedAt) return;
    rec.revokedAt = now;
    n++;
  });
  return n;
}

// The TOP-LEVEL revoke, for callers that do not already hold a lock — same shape
// as revokeAllSessions, and used by exactly the same occasions plus it: password
// change/reset, disable, purge.
function revokeAllDevices(email) {
  if (!usersKey(email)) return 0;
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('devices.json');
    if (!store || !store.devices) return 0;
    var n = revokeDevicesForIn(store, email);
    if (n) writeJsonLocked('devices.json', store);
    return n;
  });
}

// REACHED BY: the app's own Settings/setup flow, carrying the SESSION token —
// this action is AUTHED and `email` is the verified one from requireAuth, never
// a client value.
//
// Idempotent on the device's existing token: a device registered once keeps that
// token (the frontend only re-calls this when it holds none). A second device
// mints a second token — the registry is per-DEVICE, never per-account, or
// enrolling the laptop would silently break the phone's unlock.
function doDeviceRegister(params, email, sessionToken) {
  return withRowLockOrThrow(function () {
    // When called from an authenticated request, re-check inside the lock that the
    // session is still live and the account active: a logout/disable racing this
    // request must not leave behind a new persistent device token.
    if (sessionToken !== undefined) {
      var sess = readJsonLocked('sessions.json') || {};
      var tok = String(sessionToken || '').trim();
      var s = (sess.tokens && tok) ? sess.tokens[tok] : null;
      var exp = s ? asDate(s.expiresAt) : null;
      if (!s || s.revokedAt || usersKey(s.email) !== usersKey(email) ||
          (exp && exp.getTime() <= Date.now())) {
        throw new Error('Unauthorized: your session is no longer active.');
      }
      var users = readJsonLocked('users.json') || {};
      var u = users[usersKey(email)];
      if (!u || String(userField(u, 'status') || 'active').toLowerCase() === 'disabled') {
        throw new Error('Unauthorized: this account is not active.');
      }
    }
    var store = readJsonLocked('devices.json');
    if (!store || typeof store.devices !== 'object') store = { devices: {} };
    var existing = params.deviceToken ? store.devices[String(params.deviceToken)] : null;
    if (existing && !existing.revokedAt && usersKey(existing.email) === email) {
      return { status: 'ok', deviceToken: String(params.deviceToken) };
    }
    var token = Utilities.getUuid().replace(/-/g, '');
    store.devices[token] = { email: email, createdAt: Date.now(), lastUnlockAt: null, revokedAt: null };
    pruneDevicesIn(store);
    writeJsonLocked('devices.json', store);
    return { status: 'ok', deviceToken: token };
  });
}

// THE UNLOCK DOOR. Pre-auth and self-authenticating in the logout/googleExchange
// pattern: the credential (the device token) is in the body, there is no session
// to check yet, and every refusal is UNIFORM — "Unlock failed — sign in with
// your email and code." — never distinguishing a wrong token, a revoked one, an
// unknown email or a disabled account for an UNVERIFIED caller. Only after the
// token verifies may a message get specific, because then the caller has proved
// possession.
//
// Throttling reuses the login limiter keyed on the CLAIMED email: five failures
// of any kind lock that email's door for 15 minutes, exactly as the password
// door already does. A wrong-guess flood cannot then probe tokens forever, and
// the exposure is the same one the password door already accepts (a caller who
// knows an email can lock that email's door out).
function doDeviceUnlock(params) {
  var email = usersKey(params.email);
  var token = String(params.deviceToken || '');
  var method = (params.method === 'pattern') ? 'pattern' : 'fingerprint';
  if (!email || !token) return { status: 'error', message: 'Unlock failed — sign in with your email and code.' };

  // The token is a 128-bit random secret, so guessing it is infeasible without
  // a lockout; charging a failed guess to the claimed email let anyone lock a
  // victim out of every sign-in door by posting five made-up device tokens.
  // Validate it inside ONE lock: read, check, stamp, write.
  var verified = withRowLockOrThrow(function () {
    var store = readJsonLocked('devices.json');
    if (!store || typeof store.devices !== 'object') store = { devices: {} };
    // Prune BEFORE stamping this unlock: a token dormant for more than 90 days
    // must not be revived by the very call that should have refused it.
    var pruned = pruneDevicesIn(store);
    var rec = store.devices[token];
    if (!rec || rec.revokedAt || usersKey(rec.email) !== email) {
      if (pruned) writeJsonLocked('devices.json', store);
      return false;
    }
    store.devices[token].lastUnlockAt = Date.now();
    writeJsonLocked('devices.json', store);
    return true;
  });
  if (!verified) {
    return { status: 'error', message: 'Unlock failed - sign in with your email and code.' };
  }

  // The account gates, in mintGoogleSession's order (exists → enabled).
  // A verified token has proved itself; these refusals are allowed to be
  // specific, because this caller is authenticated on the device axis.
  var u = findUser(email);
  if (!u) return { status: 'error', message: 'No account found for this email — ask an admin to create one.' };
  if (userField(u, 'status').toLowerCase() === 'disabled') {
    return { status: 'error', message: 'This account has been disabled. Ask an admin to re-enable it.' };
  }

  try {
    withRowLockOrThrow(function () {
      var users = readJsonLocked('users.json');
      if (!users || !users[email]) return;
      stampSignin(users[email], params.version);
      writeJsonLocked('users.json', users);
    });
  } catch (e) { /* non-fatal */ }

  try {
    var signinAt = Date.now();
    withRowLockOrThrow(function () {
      appendAuditLinesLocked(SIGNIN_AUDIT_SUBJECT,
        [signinAuditLine(email, null, params.device, signinAt, method)]);
    });
  } catch (e) { /* non-fatal */ }

  var sessionToken = mintSession(email, false);
  return { status: 'ok', sessionToken: sessionToken, email: email, access: getMyAccess(email) };
}

// REMOVING a device's quick unlock — "sign out and forget this device". Authed:
// params.deviceToken must belong to the VERIFIED email (a second account's token
// is out of reach, no matter what the body carries). Deleting the record, not
// just revoking, keeps devices.json from accreting tombstones this app never
// lists; a revoked-but-unpruned record would be refused by doDeviceUnlock all
// the same.
function doDeviceRevoke(params, email) {
  var token = String(params.deviceToken || '');
  if (!token) return { status: 'ok' };
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('devices.json');
    if (!store || typeof store.devices !== 'object') return { status: 'ok' };
    var rec = store.devices[token];
    if (!rec || usersKey(rec.email) !== email) return { status: 'ok' };
    delete store.devices[token];
    writeJsonLocked('devices.json', store);
    return { status: 'ok' };
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// ACCOUNTS (admin-provisioned, passwordless)
// ──────────────────────────────────────────────────────────────────────────────
// Create an account. No password is generated or stored; the person signs in
// with this email address and a 6-digit code mailed on demand.
//
// Adds ONE key to users.json. The alternative — writing a fresh object holding
// just this account — would delete every other account in the company, which is
// the single most dangerous mis-reading of a keyed store.
function newUserRecord(name, createdBy, phone, now) {
  var rec = {
    createdAt:         now || Date.now(),
    createdBy:         createdBy || '',
    status:            'active',
    name:              name || '',
    lastLoginAt:       null,
    // The app version this account last signed in with, as `v<digits>` - or ''
    // for an account that has not signed in the field existed. Read-only in the
    // admin UI; nothing but a sign-in writes it (stampSignin).
    appVersion:        ''
  };
  if (phone) rec.phone = String(phone).trim().slice(0, 40);
  return rec;
}
function createUserRow(email, name, createdBy, phone) {
  var k    = usersKey(email);
  if (!k) throw new Error('An account needs an email address.');
  var now  = Date.now();
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('users.json') || {};
    store[k] = newUserRecord(name, createdBy, phone, now);
    writeJsonLocked('users.json', store);
    return k;
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// RESET CODES — one generic store for the forgot-password flow. No external calls.
// ──────────────────────────────────────────────────────────────────────────────
// Replaces the old PENDING_SIGNUPS (sign-up is gone) with a single-purpose store
// for emailed 6-digit codes. `Attempts` is the important column: without it a
// 6-digit code is a million guesses against an endpoint anyone can reach, so a
// code dies after CODE_MAX_ATTEMPTS wrong tries regardless of its TTL.
var CODE_TTL_MIN        = 15;
// Sign-in codes last a working day, and are REUSABLE inside it: one email at the
// first sign-in covers every sign-in that day. The owner fixed this at 8 HOURS on
// 2026-10-22 — it was 8h30m, matching CONFIG.SESSION_HOURS, and he wanted the code to
// never outlive the session it was issued for. Keep them equal: a code that outlives
// its session would let one mail buy a second working day.
var LOGIN_OTP_TTL_MIN   = 480;         // 8 hours
var CODE_RESEND_GAP_MS  = 60 * 1000;   // min gap between code (re)issues per email
var CODE_MAX_PER_HOUR   = 3;           // throttle: codes issued per email per hour
var CODE_MAX_PER_HOUR_GLOBAL = 12;     // throttle: RESET codes across ALL emails per hour
var CODE_MAX_PER_HOUR_GLOBAL_LOGIN = 120;  // throttle: LOGIN codes across ALL emails per hour
var CODE_MAX_ATTEMPTS   = 5;           // wrong guesses before the code is burned
var MAIL_DAILY_CAP      = 400;         // ceiling on ALL app-sent mail per day (see mailQuotaOk)

// The global ceiling is PER PURPOSE and login keeps its own, larger budget.
// A login code is reusable for the whole day and is issued to active accounts only,
// so it has to absorb the morning: with twenty people signing in between 9 and 10am,
// the reset-sized ceiling of 12 would refuse a code to everyone after the twelfth
// and the app would look broken at exactly the moment the whole company is trying
// to start work.
function globalCodeCap(purpose) {
  return purpose === 'login' ? CODE_MAX_PER_HOUR_GLOBAL_LOGIN : CODE_MAX_PER_HOUR_GLOBAL;
}

// CODES — { entries: [ { email, code, purpose, createdAt, expiresAt, attempts,
//                        used } ] }, newest last.
//
// A LIST rather than one record per email, because the throttle needs HISTORY,
// not the current code: "how many codes has this address asked for in the last
// hour" is a count over issued codes, and a one-per-email record would forget
// every code it replaced. Entries older than a day are dropped on write, so the
// file stays small — the longest window any reader asks about is one hour.
//
// THREE PURPOSES live here and they are not interchangeable:
//   'reset'  — 6 digits, emailed, 15 min, single use.
//   'login'  — 6 digits, emailed, 8h, REUSABLE inside the window.
//   'google' — 32 hex chars, NEVER emailed: it is the one-time handoff the Google
//              door hands back to the browser in a URL fragment. It is looked up BY
//              CODE, not by email (the app knows the code and not yet the address),
//              and it is deliberately invisible to the emailed-code throttle below:
//              counting it would let three Google sign-ins in an hour spend a
//              person's email-code budget. See issueHandoff / redeemHandoff.
function codesEntries() {
  var c = readJson('codes.json');
  return (c && c.entries instanceof Array) ? c.entries : [];
}

// The newest live (unused) entry for an email + purpose, or null. Returns the
// entry OBJECT inside the store, so the caller mutates it in place and writes the
// store once — there is no index to remember and nothing to shift.
function findCodeEntry(entries, email, purpose) {
  var k = usersKey(email);
  for (var i = entries.length - 1; i >= 0; i--) {
    var e = entries[i];
    if (usersKey(e.email) !== k) continue;
    if (String(e.purpose) !== purpose) continue;
    if (e.used) continue;
    return e;
  }
  return null;
}

// Drop entries older than a day. A window longer than any reader asks about, so
// pruning can never change an answer.
function pruneCodesIn(entries) {
  var cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return entries.filter(function (e) {
    var t = asDate(e.createdAt);
    return !!t && t.getTime() >= cutoff;
  });
}

// 6-digit numeric code (100000-999999) from a cryptographically secure source.
// Utilities.getUuid() is a random (v4) UUID in Apps Script; rejection sampling
// removes modulo bias from the 32-bit draw.
function makeResetCode() {
  var span  = 900000;
  var limit = Math.floor(4294967296 / span) * span;
  for (var i = 0; i < 8; i++) {
    var hex = String(Utilities.getUuid() || '').replace(/-/g, '').slice(0, 8);
    var n = parseInt(hex, 16);
    if (isFinite(n) && n >= 0 && n < limit) return String(100000 + (n % span));
  }
  var fallback = parseInt(String(Utilities.getUuid() || '').replace(/-/g, '').slice(0, 8), 16);
  return String(100000 + ((isFinite(fallback) && fallback >= 0 ? fallback : 0) % span));
}

// ── ONE ISSUE PATH FOR EVERY EMAILED CODE ────────────────────────────────────
// Shared by the sign-in OTP (purpose 'login') and any other emailed-code purpose.
// All want the same shape — a per-email budget, a resend gap, a global
// ceiling, and only the newest live code redeemable — and two copies of a
// security throttle is how one of them quietly stops working.
//
// Returns the code, or null when throttled. The CALLER sends the mail, OUTSIDE
// this lock: MailApp.sendEmail is slow and must not hold it.
function issueAuthCode(email, purpose, ttlMin) {
  return withRowLockOrThrow(function () {
    var raw = readJsonLocked('codes.json');
    var entries = pruneCodesIn((raw && raw.entries instanceof Array) ? raw.entries : []);
    var now = Date.now();
    var hourAgo = now - 60 * 60 * 1000;
    var recent = 0, newestMs = 0, recentSamePurpose = 0;
    entries.forEach(function (e) {
      // A Google handoff code is not an emailed code and must not be counted here.
      // It costs no mail, it is not guessable, and it is not something a person
      // "asks for" — so spending the hourly budget on it would mean three Google
      // sign-ins silently refusing a colleague their emailed sign-in code, which is
      // the primary way into the app.
      if (String(e.purpose) === 'google') return;
      var at = asDate(e.createdAt);
      var createdMs = at ? at.getTime() : 0;
      if (createdMs > hourAgo && String(e.purpose) === purpose) recentSamePurpose++;
      if (usersKey(e.email) !== email) return;
      // The per-email budget counts codes of ANY purpose: one person, one budget,
      // so asking for a reset cannot buy extra sign-in codes in the same hour.
      if (createdMs > hourAgo) recent++;
      if (createdMs > newestMs) newestMs = createdMs;
    });
    if (recent >= CODE_MAX_PER_HOUR) return null;
    if (newestMs && (now - newestMs) < CODE_RESEND_GAP_MS) return null;
    if (recentSamePurpose >= globalCodeCap(purpose)) return null;

    // Retire any earlier live code of this purpose, so only the newest redeems.
    entries.forEach(function (e) {
      if (usersKey(e.email) === email && String(e.purpose) === purpose && !e.used) e.used = true;
    });
    var code = makeResetCode();
    entries.push({ email: email, code: code, purpose: purpose, createdAt: now,
                   expiresAt: now + ttlMin * 60 * 1000, attempts: 0, used: false });
    writeJsonLocked('codes.json', { entries: entries });
    return code;
  });
}

// How many times ONE code may be mailed. The owner's rule, 2026-10-22: three, then
// the person must reach a human. Note this is the per-CODE cap and is deliberately
// separate from CODE_MAX_PER_HOUR, which counts ISSUES — a re-send spends no new code
// and must not be able to exhaust the budget that a genuinely fresh code needs.
var LOGIN_CODE_RESEND_MAX = 3;

// The one place the sign-in code mail is written. Two copies of this body is how a
// re-sent mail quietly loses a sentence the first one carried.
function sendLoginCodeMail(email, code) {
  var ttlLabel = Math.floor(LOGIN_OTP_TTL_MIN / 60) + ':' +
                 ('0' + (LOGIN_OTP_TTL_MIN % 60)).slice(-2);
  // The clock time it dies, not only a duration: "valid for 8:00" makes the reader do
  // arithmetic, and at 2pm that arithmetic decides whether they try again tonight.
  var expiresLabel = Utilities.formatDate(
    new Date(Date.now() + LOGIN_OTP_TTL_MIN * 60000), 'Asia/Kolkata', 'h:mm a');
  sendAuthMail(email, 'Your I-PASSBOOK sign-in code: ' + code,
    'Welcome to I-PASSBOOK.\n\n' +
    'Your sign-in code is\n\n' +
    '    ' + code + '\n\n' +
    'It works until ' + expiresLabel + ' (' + ttlLabel + ' from now), and you can use\n' +
    'this same code for every sign-in until then. There is no need to ask for\n' +
    'another one.\n\n' +
    'Signing in on a new device signs the older device out — one device per account.\n\n' +
    'If you did not try to sign in, tell us and we will look at the account.\n\n' +
    'Indrones Service Desk');
}

// Who to write to when the resend cap is spent. The email and WhatsApp number are the
// owner's operating data in `portal.json`, not source literals — this repository is
// public — and the wording names the ROLE, never a person.
function customerRelationsContact() {
  var cr = {};
  try { cr = portalRead().cr || {}; } catch (e) { cr = {}; }
  var email = String(cr.email || '').trim() || 'customer.relations@indrones.com';
  var wa = String(cr.whatsapp || '').replace(/[^\d+]/g, '');
  return 'Indrones Customer Relations — ' + email + (wa ? ' · WhatsApp ' + wa : '');
}

// Mail the LIVE code again — the same six digits, not a new one.
//
// Returns null when there is nothing live to re-send, and the caller then issues a
// fresh code the ordinary way. Otherwise it returns a ready-to-send response: the
// success envelope, or a refusal that is already worded for the person reading it.
//
// The mail goes out OUTSIDE the lock, exactly as issueAuthCode's does: MailApp is slow
// and must never hold the store.
function resendLoginCode(email) {
  var out = withRowLockOrThrow(function () {
    var raw = readJsonLocked('codes.json');
    var entries = pruneCodesIn((raw && raw.entries instanceof Array) ? raw.entries : []);
    var e = findCodeEntry(entries, email, 'login');
    if (!e) return null;                      // nothing live → caller issues one

    var exp = asDate(e.expiresAt);
    if (!exp || exp.getTime() <= Date.now()) {
      e.used = true;
      writeJsonLocked('codes.json', { entries: entries });
      return null;                            // expired → caller issues a fresh one
    }

    var now  = Date.now();
    var last = asDate(e.lastResendAt);
    if (last && (now - last.getTime()) < CODE_RESEND_GAP_MS) {
      // Deliberately NOT an error: nothing is wrong, the mail simply needs a minute.
      return { status: 'ok', otpRequired: true, codeSent: false,
               retryInSec: Math.ceil((CODE_RESEND_GAP_MS - (now - last.getTime())) / 1000),
               message: 'That code went out a moment ago — give it a minute to arrive.' };
    }

    var n = Number(e.resends) || 0;
    if (n >= LOGIN_CODE_RESEND_MAX) {
      return { status: 'error', tooMany: true,
               message: 'This code has already been sent ' + LOGIN_CODE_RESEND_MAX +
                        ' times. Write to ' + customerRelationsContact() +
                        ' and they will get you in.' };
    }

    e.resends = n + 1;
    e.lastResendAt = now;
    writeJsonLocked('codes.json', { entries: entries });
    return { code: String(e.code), left: LOGIN_CODE_RESEND_MAX - e.resends };
  });

  if (!out) return null;
  if (out.status) return out;                 // a refusal, already worded

  sendLoginCodeMail(email, out.code);
  return { status: 'ok', otpRequired: true, codeSent: true, resent: true, resendsLeft: out.left,
           message: 'We sent you the same code again.' };
}

// The REDEEM itself, lock-free: the caller holds the lock and owns the write.
// It is split out because verifyAuthCode wraps it in its own lock, while a wider
// multi-file operation could hold the lock across callers without nesting locks.
// Nested locks are forbidden, hence the split.
//
// Returns null when the code is good, or an error envelope to return verbatim.
// Mutates `entries` (attempts / used); the caller persists.
//
// `consume` is the whole difference between the two callers. A RESET code is
// burned on use — one reset, one code. A SIGN-IN code is deliberately NOT: it
// stays valid for its full working day so the same code covers every sign-in that
// day, which is the entire point of the 8h window. What still bounds abuse is
// the attempt counter, which is shared across the day for the same reason.
function redeemCodeIn(entries, email, purpose, code, consume) {
  var isLogin = (purpose === 'login');
  // One uniform refusal for missing, expired, locked and wrong codes: otherwise
  // the wording is an oracle for "does this address have a live code?".
  var refused = { status: 'error', message: isLogin
    ? 'That sign-in code is not valid or has expired - request a new code.'
    : 'That reset code is not valid or has expired - request a new one.' };

  var found = findCodeEntry(entries, email, purpose);
  if (!found) return refused;

  var now = Date.now();
  var expires = asDate(found.expiresAt);
  if (!expires || expires.getTime() < now) {
    found.used = true;
    return refused;
  }
  var lockedUntil = asDate(found.lockedUntil);
  var duringCooldown = !!(lockedUntil && lockedUntil.getTime() > now);
  if (String(found.code).trim() !== String(code)) {
    // While cooling down, further wrong guesses are refused without extending the
    // lock. The correct code is still compared first below, so an attacker cannot
    // deny the owner by repeatedly tripping the cooldown.
    if (!duringCooldown) {
      var tries = (Number(found.attempts) || 0) + 1;
      if (tries >= CODE_MAX_ATTEMPTS) {
        found.lockedUntil = now + 15 * 60 * 1000;
        found.attempts = 0;
      } else {
        found.attempts = tries;
      }
    }
    return refused;
  }

  if (consume) found.used = true;
  return null;
}

// Redeem an emailed code under its own lock. See redeemCodeIn for the split.
//
// Writes even when nothing changed (a clean sign-in with consume=false, or a
// "no active code" miss). That is deliberate and safe rather than sloppy: the
// read is inside the lock, so the file being rewritten is the one just read, and
// a concurrent issue cannot be clobbered. Tracking a dirty flag to save one small
// write would buy less than the bug it could hide.
function verifyAuthCode(email, purpose, code, consume) {
  return withRowLockOrThrow(function () {
    var raw = readJsonLocked('codes.json');
    var entries = (raw && raw.entries instanceof Array) ? raw.entries : [];
    var err = redeemCodeIn(entries, email, purpose, code, consume);
    writeJsonLocked('codes.json', { entries: entries });
    return err;
  });
}

// Daily mail ceiling, covering EVERY mail this script sends. MailApp quota is
// per-script and shared, so an uncapped path does not merely annoy — it burns the
// day's quota and silently disables every OTHER mail, including the sign-in code
// that is the only way back into a locked account.
//
// `kind` is the caller's class, and it exists so that a busy comment day cannot
// starve sign-in codes: 'nudge' (comment notifications, the high-volume path)
// stops short of the ceiling, leaving MAIL_AUTH_RESERVE slots that only auth mail
// may spend. Everything else — auth, and any future caller that forgets to pass a
// kind — may use the whole ceiling.
//
// This used to be reachable only from sendAuthMail, which meant the cap covered
// the low-volume path and left the high-volume one open: any signed-in user could
// loop sendNudgeEmail and take out password recovery for the whole company.
//
// `notice` is in the RESERVED group, not the free one, and that is the point of
// naming it at all. A restore notice is triggered by a signed-in user's action
// (see restoreField), so it is user-paced like a comment — an uncapped class here
// would let a busy afternoon of restores spend the slots that are the only way back
// into a locked account. It is a low-volume path today, but "low volume" is a
// property of the current UI, not of this function, and the ceiling is the one
// place that can promise it.
var MAIL_AUTH_RESERVE = 40;

// The ceiling increment, run ONLY by a caller that already holds the script lock
// (or by the locking wrapper below). A plain read-increment-write outside a lock
// let concurrent requests all read the same count and overshoot the ceiling.
function mailQuotaOkLocked(kind) {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var key   = 'mailcount:' + today;
  // Keep the daily counter store from growing forever (one key per day).
  try {
    var mKeys = props.getKeys();
    mKeys.forEach(function (mk) {
      if (mk.indexOf('mailcount:') === 0 && mk.slice('mailcount:'.length) < today) props.deleteProperty(mk);
    });
  } catch (e) { /* pruning is best-effort */ }
  var n = Number(props.getProperty(key) || 0);
  var reserved = (kind === 'nudge' || kind === 'notice' || kind === 'ack' || kind === 'feedback');
  var ceiling = reserved ? Math.max(0, MAIL_DAILY_CAP - MAIL_AUTH_RESERVE) : MAIL_DAILY_CAP;
  if (n >= ceiling) return false;
  props.setProperty(key, String(n + 1));
  return true;
}

function mailQuotaOk(kind) {
  var out = withRowLock(function () { return { ok: mailQuotaOkLocked(kind) }; });
  return !!(out && out.ok === true);
}

// Per-account hourly throttle for user-paced, mail-triggering actions (sample
// reports, feedback, inspector alerts). Keeps one customer from spending the
// reserved mail classes or flooding the admin. Script Properties are shared, so
// the bucket survives the stateless Apps Script execution; the update is under
// the same lock as the daily counter so parallel requests cannot bypass it.
function perUserHourQuota(email, name, max) {
  try {
    var out = withRowLock(function () {
      var props = PropertiesService.getScriptProperties();
      var bucket = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd-HH');
      var key = 'userquota:' + name + ':' + bucket + ':' + usersKey(email);
      // Expired hourly buckets used to stay in Script Properties forever, slowly
      // exhausting the property store and breaking all mail and sign-in codes.
      try {
        props.getKeys().forEach(function (qk) {
          if (qk.indexOf('userquota:') !== 0) return;
          var parts = qk.split(':');
          if (parts.length >= 4 && parts[2] < bucket) props.deleteProperty(qk);
        });
      } catch (e) { /* pruning is best-effort */ }
      var n = Number(props.getProperty(key) || 0);
      if (n >= max) return { ok: false };
      props.setProperty(key, String(n + 1));
      return { ok: true };
    });
    return !!(out && out.ok === true);
  } catch (e) { return true; }
}

// Send one auth email. Returns true on success; never throws (a mail failure must
// not turn into a 500 that reveals whether the account exists).
function sendAuthMail(to, subject, body) {
  if (!mailQuotaOk('auth')) return false;
  try {
    MailApp.sendEmail(to, subject, body, { name: 'I-PASSBOOK' });
    return true;
  } catch (e) { return false; }
}

// The customer's acknowledgement. One email, to the reporter only; the sender is
// the Apps Script account and replies are pointed at Customer Relations. The body
// is the owner's template (2026-11-08): a short letter above a two-column table of
// every field the form collected.
function irEvidenceHtml(raw) {
  var urls = String(raw || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!urls.length) return '&mdash;';
  return urls.map(function (u) {
    var safe = htmlEscape(u);
    return /^https?:\/\//i.test(u) ? '<a href="' + safe + '">' + safe + '</a>' : safe;
  }).join('<br>');
}

function irAcknowledgementText(fields, ir, sample) {
  fields = fields || {};
  var name = String(fields.customerName || fields.contactEmail || 'Customer').trim();
  var who = [String(fields.spoc || '').trim() || String(fields.customerName || '').trim(),
             String(fields.contactPhone || '').trim(),
             String(fields.contactEmail || '').trim()].filter(Boolean).join(' | ');
  var lines = [
    'Your Incident Report (No. ' + ir + ') Has Been Registered',
    '',
    'Dear ' + name + ',',
    '',
    "Thank you for submitting your incident report to Indrones Support. We've registered your report under the unique Complaint ID: " + ir + '.',
    '',
    'Our team is currently reviewing the details of your submission. One of our representatives will get back to you within 48 hours with updates or a resolution.',
    '',
    'Submission Details:',
    'Field\tDetails',
    "Who's Reporting? (Pilot/Respondent Name And Contact Info)\t" + who,
    'Where Do You Work?\t' + String(fields.companyName || ''),
    'Product / UAS model\t' + String(fields.droneModel || ''),
    'What Support Is Required?\t' + String(fields.issueType || ''),
    'Please Describe Your Problem/Purpose/Required Assistance In A Few Words\t' + String(fields.issueDesc || ''),
    'Date of Incident\t' + String(fields.incidentDate || ''),
    'Time of Incident\t' + String(fields.incidentTime || ''),
    'Mention the Drone Serial No (S250XX)\t' + String(fields.droneId || ''),
    'Incident Location and Weather\t' + String(fields.incidentLocationWeather || ''),
    'Evidence: Attach Files From The Incident\t' + String(fields.evidenceFormN || ''),
    "Do You Want Us To Track Your Courier? Share Your Courier Tracking ID or Courier Handling Person's Contact Info.\t" + String(fields.courierTracking || '')
  ];
  if (sample) lines.push('', 'This is a SAMPLE. No IR was created and no record was written.');
  lines.push('',
    'Please save this email for future reference. If you need to share additional information or have any questions, feel free to reply to this email or contact us at customer.relations@indrones.com.',
    '',
    "Thank you for choosing Indrones Support. We're here to assist you and ensure your concerns are resolved promptly.",
    '',
    'Best regards,',
    'The Indrones Support Team');
  return lines.join('\n');
}

function irAcknowledgementHtml(fields, ir, sample) {
  fields = fields || {};
  var name = htmlEscape(String(fields.customerName || fields.contactEmail || 'Customer').trim());
  var who = [String(fields.spoc || '').trim() || String(fields.customerName || '').trim(),
             String(fields.contactPhone || '').trim(),
             String(fields.contactEmail || '').trim()].filter(Boolean).map(function (x) { return htmlEscape(x); }).join(' | ');
  var rows = [
    ["Who's Reporting? (Pilot/Respondent Name And Contact Info)", who || '&mdash;'],
    ['Where Do You Work?', htmlEscape(String(fields.companyName || '')) || '&mdash;'],
    ['Product / UAS model', htmlEscape(String(fields.droneModel || '')) || '&mdash;'],
    ['What Support Is Required?', htmlEscape(String(fields.issueType || '')) || '&mdash;'],
    ['Please Describe Your Problem/Purpose/Required Assistance In A Few Words', htmlEscape(String(fields.issueDesc || '')).replace(/\n/g, '<br>') || '&mdash;'],
    ['Date of Incident', htmlEscape(String(fields.incidentDate || '')) || '&mdash;'],
    ['Time of Incident', htmlEscape(String(fields.incidentTime || '')) || '&mdash;'],
    ['Mention the Drone Serial No (S250XX)', htmlEscape(String(fields.droneId || '')) || '&mdash;'],
    ['Incident Location and Weather', htmlEscape(String(fields.incidentLocationWeather || '')).replace(/\n/g, '<br>') || '&mdash;'],
    ['Evidence: Attach Files From The Incident', irEvidenceHtml(fields.evidenceFormN)],
    ["Do You Want Us To Track Your Courier? Share Your Courier Tracking ID or Courier Handling Person's Contact Info.", htmlEscape(String(fields.courierTracking || '')) || '&mdash;']
  ];
  var trs = rows.map(function (r) {
    return '<tr><td style="border:1px solid #d9d9d9;padding:8px 10px;background:#f7f7f7;font-weight:600;vertical-align:top;width:42%">' + r[0] + '</td>' +
           '<td style="border:1px solid #d9d9d9;padding:8px 10px;vertical-align:top">' + (r[1] || '&mdash;') + '</td></tr>';
  }).join('');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1a1a1b">' +
    '<h2 style="font-size:18px;margin:0 0 14px">Your Incident Report (No. ' + htmlEscape(ir) + ') Has Been Registered</h2>' +
    '<p>Dear ' + name + ',</p>' +
    "<p>Thank you for submitting your incident report to Indrones Support. We've registered your report under the unique Complaint ID: <b>" + htmlEscape(ir) + '</b>.</p>' +
    '<p>Our team is currently reviewing the details of your submission. One of our representatives will get back to you within 48 hours with updates or a resolution.</p>' +
    (sample ? '<p style="background:#fff7c2;border:1px solid #e6c200;padding:8px 10px"><b>This is a sample.</b> No IR was created and no record was written.</p>' : '') +
    '<p><b>Submission Details:</b></p>' +
    '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px">' +
      '<tr><th align="left" style="border:1px solid #d9d9d9;padding:8px 10px;background:#f0f0ee">Field</th>' +
      '<th align="left" style="border:1px solid #d9d9d9;padding:8px 10px;background:#f0f0ee">Details</th></tr>' +
      trs +
    '</table>' +
    '<p>Please save this email for future reference. If you need to share additional information or have any questions, feel free to reply to this email or contact us at <a href="mailto:customer.relations@indrones.com">customer.relations@indrones.com</a>.</p>' +
    "<p>Thank you for choosing Indrones Support. We're here to assist you and ensure your concerns are resolved promptly.</p>" +
    '<p>Best regards,<br>The Indrones Support Team</p>' +
  '</div>';
}

// PRE-RELEASE TEST MODE (2026-11-21). While the owner walks the live flow as the
// customer, every acknowledgement is kept inside the
// three test mailboxes: whichever of the two internal accounts RUNS the script is
// the sender, and the other is the only CC. Flip PRE_RELEASE_ACK to false to
// restore the owner's real CC map below; nothing else has to change.
var PRE_RELEASE_ACK = true;
var PRE_RELEASE_ACK_CC = [
  'customer.relations@indrones.com',
  'monish.raza@indrones.com'
];
var PRE_RELEASE_SUBJECT_TAG = 'PRE-RELEASE TEST EMAIL';

// The owner's CC map (2026-11-08). A customer's report goes to the base desk
// list; an employee's report adds the team's extra person. The reporter is always
// the To; these are only CC.
var IR_CC_BASE = [
  'monish.raza@indrones.com',
  'ravi@indrones.com',
  'harshad@indrones.com',
  'angad.kumbhar@indrones.com',
  'ganesh.suryavanshi@indrones.com',
  'customer.relations@indrones.com',
  'vaibhav.panchal@indrones.com',
  'tushar.kadam@indrones.com',
  'lavlesh.poyarekar@indrones.com',
  'adhik.nair@indrones.com'
];
var IR_CC_TEAMS = {
  'QC/Testing Team': IR_CC_BASE,
  'R&D Team': IR_CC_BASE.concat(['apurva@indrones.com']),
  'Operations Team': IR_CC_BASE.concat(['suraj.singh@indrones.com'])
};
function irAcknowledgementCc(isEmployee, reporterTeam) {
  if (PRE_RELEASE_ACK) {
    var sender = '';
    try {
      sender = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
    } catch (e) {}
    return PRE_RELEASE_ACK_CC.filter(function (a) {
      return String(a).trim().toLowerCase() !== sender;
    });
  }
  if (!isEmployee) return IR_CC_BASE.slice();
  var team = String(reporterTeam || '').trim();
  return (IR_CC_TEAMS[team] || IR_CC_BASE).slice();
}

function sendIrAcknowledgement(to, fields, ir, sample, debug, cc) {
  if (!to) { if (debug) Logger.log('No recipient.'); return false; }
  if (!mailQuotaOk('ack')) {
    if (debug) Logger.log('Daily acknowledgement mail quota reached; the acknowledgement was not sent.');
    return false;
  }
  var prefix = PRE_RELEASE_ACK ? '[' + PRE_RELEASE_SUBJECT_TAG + '] ' : '';
  var subject = prefix + 'I-PASSBOOK query (No. ' + ir + ') has been registered with Indrones Customer Relations';
  if (sample) subject = prefix + 'I-PASSBOOK sample report (No. ' + ir + ') has been registered with Indrones Customer Relations';
  var options = {
    name: 'I-PASSBOOK',
    htmlBody: irAcknowledgementHtml(fields, ir, sample),
    replyTo: 'customer.relations@indrones.com'
  };
  if (cc && cc.length) {
    var toKey = String(to).trim().toLowerCase();
    var seen = {};
    var list = [];
    cc.forEach(function (a) {
      a = String(a || '').trim();
      var k = a.toLowerCase();
      if (!a || k === toKey || seen[k]) return;
      seen[k] = true;
      list.push(a);
    });
    if (list.length) options.cc = list.join(',');
  }
  try {
    MailApp.sendEmail(to, subject, irAcknowledgementText(fields, ir, sample), options);
    return true;
  } catch (e) {
    if (debug) Logger.log('MailApp send failed: ' + (e && e.message));
    return false;
  }
}
// EDITOR-RUN, NOT ROUTED. Sends the real acknowledgement for the most recent IR
// that has fields, preferring one with evidence, to the address you pass in (or the
// SAMPLE_ACK_TO Script Property). This is how the email format is checked without a
// customer submission. It sends no CC and creates nothing. Run it from the Apps
// Script editor after deploying this file:
//
//   sendSampleAcknowledgementToOwner('<your address>')
//
// The address is deliberately an argument/property, not a literal in this file: the
// repository must never carry an external mailbox in its source. The execution log
// names the picked IR, the mail count and the exact MailApp result.
// EDITOR-RUN helper for sendSampleAcknowledgementToOwner. If the registry has no
// fields (older IRs), read the newest intake-sheet row so the sample email still
// renders real data. Read-only.
function latestIntakeFields() {
  var grid = intakeGrid();
  if (!grid || grid.length < 2) return null;
  var header = grid[0] || [];
  var row = grid[grid.length - 1] || [];
  var get = function (names) {
    var j = headerIndex(header, names);
    return j >= 0 ? String(row[j] == null ? '' : row[j]).trim() : '';
  };
  return {
    irNumber: get(['IR Number', 'IR No']),
    dateRaised: get(['Timestamp']),
    incidentDate: get(['Date of Incident']),
    incidentTime: '',
    droneId: get(['Drone Serial No', 'Serial No', 'Drone ID', 'Serial']),
    droneModel: '',
    companyName: get(['Where Do You Work']),
    customerName: get(["Who's Reporting", 'Who is Reporting', 'Reporter']),
    contactEmail: get(['Email Address', 'Email']),
    spoc: get(['SPOC']),
    issueType: get(['What Support Do You Need?', 'What Support Is Required?', 'Support Required']),
    issueDesc: get(['Please Describe The Issue In Detail', 'Describe The Issue', 'Issue Description']),
    incidentLocationWeather: get(['Incident Location and Weather', 'Incident Location']),
    evidenceFormN: get(['Evidence: Attach Files From The Incident', 'Evidence: Attach Files']),
    courierTracking: ''
  };
}
function sendSampleAcknowledgementToOwner(to) {
  var target = String(to || '').trim() ||
    String(PropertiesService.getScriptProperties().getProperty('SAMPLE_ACK_TO') || '').trim();
  Logger.log('sendSampleAcknowledgementToOwner start; target=' + (target || '(empty)'));
  if (!target) {
    Logger.log('No target. Call sendSampleAcknowledgementToOwner with your address, or set SAMPLE_ACK_TO.');
    return 'Pass the destination address, or set the SAMPLE_ACK_TO Script Property.';
  }

  var entries = [];
  try {
    var reg = currentIRRegistry();
    entries = Object.keys(reg.irs || {}).map(function (k) { return reg.irs[k]; })
      .filter(function (r) { return r && r.fields && r.irNumber; });
    Logger.log('IR entries with fields: ' + entries.length);
  } catch (e) {
    Logger.log('Registry read failed: ' + (e && e.message));
  }

  var pick = null;
  if (entries.length) {
    entries.sort(function (a, b) {
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    var withEvidence = entries.filter(function (r) {
      return String(r.fields.evidenceFormN || '').trim();
    });
    pick = withEvidence[0] || entries[0];
  }
  if (!pick) {
    try {
      var fallback = latestIntakeFields();
      if (fallback) {
        pick = { irNumber: fallback.irNumber || 'IR-UNKNOWN', fields: fallback };
        Logger.log('Using intake-sheet fallback: ' + pick.irNumber);
      }
    } catch (e) { Logger.log('Intake fallback failed: ' + (e && e.message)); }
  }
  if (!pick) {
    Logger.log('No IR with fields found; nothing was sent.');
    return 'No IR with fields found.';
  }

  Logger.log('Picked ' + pick.irNumber + ' for ' + target);
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  Logger.log('Mail count today: ' +
    (PropertiesService.getScriptProperties().getProperty('mailcount:' + today) || 0));
  var sent = sendIrAcknowledgement(target, pick.fields, pick.irNumber, false, true);
  Logger.log('sendIrAcknowledgement returned ' + sent);
  if (!sent) {
    if (!mailQuotaOk('auth')) {
      Logger.log('Daily mail quota reached; the direct test was skipped.');
    } else {
      try {
        MailApp.sendEmail(target, 'I-PASSBOOK test', 'Test email from the I-PASSBOOK script.',
                          { name: 'I-PASSBOOK' });
        Logger.log('Direct plain test email sent.');
      } catch (e) {
        Logger.log('Direct test failed: ' + (e && e.message));
      }
    }
  }
  return sent
    ? 'Sample acknowledgement for ' + pick.irNumber + ' sent.'
    : 'The acknowledgement could not be sent. See the execution log.';
}

// Alias for the name used in the owner's note.
function sendSampleAcknowledgementEmailToOwner(to) {
  return sendSampleAcknowledgementToOwner(to);
}

// EDITOR-RUN, NOT ROUTED. Puts the test fleet on MM INDIA so the visual fleet shelf
// can be checked. It creates the company's portal record if it has never saved one,
// and it touches only that company's fleet list.
function seedMmIndiaFleet() {
  var target = sameCompanyKey('MM INDIA');
  return withRowLockOrThrow(function () {
    var st = readJsonLocked(PORTAL_STORE_FILE);
    if (!st || typeof st !== 'object') st = {};
    if (!st.companies || typeof st.companies !== 'object') st.companies = {};
    Logger.log('Company keys: ' + Object.keys(st.companies).join(' | '));
    var key = target;
    if (!st.companies[key]) {
      var found = Object.keys(st.companies).find(function (k) {
        return sameCompanyKey(k) === target;
      });
      if (found) key = found;
    }
    var rec = (st.companies[key] && typeof st.companies[key] === 'object') ? st.companies[key] : {};
    rec.fleet = [
      { sn: 'S250001', model: 'SIGMA25G', uin: 'UIN-TEST-S25G-001', cert: '' },
      { sn: 'S25P001', model: 'SIGMA 25 PRO', uin: 'UIN-TEST-S25P-001', cert: '' },
      { sn: 'S100-001', model: 'SIGMA 100', uin: 'UIN-TEST-S100-001', cert: '' },
      { sn: 'S100-002', model: 'SIGMA 100', uin: 'UIN-TEST-S100-002', cert: '' }
    ];
    st.companies[key] = rec;
    writeJsonLocked(PORTAL_STORE_FILE, st);
    Logger.log('Seeded 4 aircraft for MM INDIA under key ' + key + '.');
    return 'Seeded 4 aircraft for MM INDIA.';
  });
}

// EDITOR-RUN, NOT ROUTED. Puts the test fleet on MM INDIA so the visual fleet shelf
// ──────────────────────────────────────────────────────────────────────────────
// ADMIN NOTICES — one email per event the admin should hear about as it happens.
// ──────────────────────────────────────────────────────────────────────────────
// Today that is exactly one thing: somebody put an old value back (restoreField).
// The owner's reason for wanting it is traceability — hear about it now rather than
// reconstruct it later from a failure:
//
//   "All high level notification may come to admin, its better for traceability and
//    ease instead of waiting for failure point and then backtracing via
//    investigation, time taking."
//
// Same swallowing contract as sendAuthMail, and it matters MORE here: this runs
// AFTER a restore has already been written to the store, so a mail failure must not
// be reported as a failed restore. It returns true/false, and the caller says
// "saved, but no email was sent" in words.
//
// The recipient set is CONFIG.ADMIN_EMAILS filtered through the same
// isMailRecipientAllowed guard every other outbound mail uses, so this can never
// become a way to mail an address the app is not allowed to reach.
function sendAdminNotice(subject, body, replyTo) {
  var recipients = (CONFIG.ADMIN_EMAILS || []).filter(function (a) {
    return isMailRecipientAllowed(a);
  });
  if (!recipients.length) return false;
  if (!mailQuotaOk('notice')) return false;
  var options = { name: 'I-PASSBOOK' };
  // The VERIFIED caller, so the admin can reply straight to whoever did it. Same
  // rule as sendNudgeEmail: never a client-supplied address.
  if (replyTo) options.replyTo = replyTo;
  try {
    MailApp.sendEmail(recipients.join(','), subject, body, options);
    return true;
  } catch (e) { return false; }
}

// POST reportInspectorAlert — I-INSPECTOR's one loud path.
//
// The frontend calls this when an auto-save FAILS: the person is told on screen that
// their change is not saved, and the admin is told here, immediately, because a silent
// failure is the one kind that loses work. It is deliberately narrow: the caller is a
// verified session, the text is capped, and the recipient set is CONFIG.ADMIN_EMAILS
// through sendAdminNotice — a client can never name a recipient.
function reportInspectorAlert(params, authEmail) {
  var email = usersKey(authEmail);
  if (!email || !findUser(email)) throw new Error('Forbidden: sign in again.');
  // Customers have no Inspector; the alert path writes to the admin's mailbox
  // and spends the reserved notice quota, so it is staff-only and throttled.
  refuseCustomer(getEffectiveAccess(email), 'inspector alerts');
  if (!perUserHourQuota(email, 'inspector', 20))
    return { status: 'error', message: 'Too many inspector alerts this hour - try again later.' };
  var kind     = String(params.kind || 'alert').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'alert';
  var irNumber = String(params.irNumber || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  var sectionId= String(params.sectionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  var message  = String(params.message || '').replace(/[\r\n]+/g, ' ').slice(0, 400);
  var version  = String(params.version || '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 24);
  var subject  = 'I-PASSBOOK INSPECTOR — ' +
    (kind === 'save-failure' ? 'changes NOT saved' : 'alert');
  var body = [
    'I-INSPECTOR alert',
    '',
    'Person  : ' + email,
    'Kind    : ' + kind,
    'IR      : ' + (irNumber || '(none)'),
    'Section : ' + (sectionId || '(none)'),
    'Version : ' + (version || '(unknown)'),
    'Time    : ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm'),
    '',
    'Detail  : ' + (message || '(none)'),
    '',
    kind === 'save-failure'
      ? 'The change exists only as a local draft until the save succeeds. Contact the person.'
      : 'Open the app and review the Inspector findings.'
  ].join('\n');
  var sent = sendAdminNotice(subject, body, email);
  return { status: 'ok', mailed: !!sent };
}

// A ticket's own address in the deployed app, built from CONFIG.APP_URL and
// nothing else — see the note there on why a client-supplied URL is refused. The
// app is hash-routed, so this lands on the ticket's own screen. Returns '' when
// APP_URL is blank, and every caller must then simply leave the link out.
function irDeepLink(irNumber) {
  var base = String(CONFIG.APP_URL || '');
  if (!base) return '';
  return base + '#/tickets/' + encodeURIComponent(String(irNumber || ''));
}

// One client-supplied DISPLAY string, cleaned for a notice. Section and field
// labels live in the FRONTEND's form registry — the backend has no copy and cannot
// resolve them — so the caller sends them alongside the restore. They are shown,
// never used to resolve anything, so this trims, drops control characters, caps the
// length and falls back to the id. Same trust level as sendNudgeEmail's `context`
// and `fromName`, which are client-supplied display strings too.
function noticeLabel(raw, fallback) {
  var s = String(raw == null ? '' : raw).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > 80) s = s.substring(0, 80) + '…';
  return s || String(fallback || '');
}

// ──────────────────────────────────────────────────────────────────────────────
// LOGIN LOCKOUT — brute-force guard (matters on a shared/handed-off device).
// ──────────────────────────────────────────────────────────────────────────────
// After MAX wrong passwords within a rolling window, the account is locked for
// LOCK_MIN. Tracked per email in LOGIN_ATTEMPTS. Successful login clears it.
// After MAX wrong passwords within a rolling window, the account is locked for
// LOCK_MIN. Tracked per email in attempts.json.
// { "someone@indrones.com": { count, windowStart, lockedUntil } }
var LOGIN_MAX_FAILS = 5;
var LOGIN_WINDOW_MS = 10 * 60 * 1000;   // 10-min rolling window
var LOGIN_LOCK_MS   = 15 * 60 * 1000;   // 15-min lockout

function attemptsStore() {
  var a = readJson('attempts.json');
  return (a && typeof a === 'object') ? a : {};
}

// Record a failed attempt. Returns the lockout-until epoch ms, or null.
//
// Locked: it is a read-merge-write of one key, and two wrong guesses arriving
// together must count as two rather than one, or the lockout is trivially
// defeated by sending the guesses in parallel.
function recordFailedLogin(email) {
  var k = usersKey(email);
  if (!k) return null;
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('attempts.json') || {};
    var now = Date.now();
    var rec = store[k];
    var count = 1, windowStart = now, lockedUntil = null;
    if (rec) {
      var ws = asDate(rec.windowStart);
      if (!ws || (now - ws.getTime()) > LOGIN_WINDOW_MS) { count = 1; windowStart = now; }
      else { count = (Number(rec.count) || 0) + 1; windowStart = ws.getTime(); }
    }
    if (count >= LOGIN_MAX_FAILS) lockedUntil = now + LOGIN_LOCK_MS;
    store[k] = { count: count, windowStart: windowStart, lockedUntil: lockedUntil };
    writeJsonLocked('attempts.json', store);
    return lockedUntil;
  });
}

// Clear the attempt record on a successful login (best-effort — a failure here
// must never fail the sign-in that just succeeded).
function clearFailedLogin(email) {
  var k = usersKey(email);
  if (!k) return;
  try {
    withRowLockOrThrow(function () {
      var store = readJsonLocked('attempts.json');
      if (!store || !store[k]) return;
      delete store[k];
      writeJsonLocked('attempts.json', store);
    });
  } catch (e) { /* best-effort */ }
}

// Shared lockout gate. Returns a ready-to-return error object while the account
// is locked, else null. Used by the sign-in and device-unlock doors, which must
// be throttled identically.
function lockoutRemaining(email) {
  var rec = attemptsStore()[usersKey(email)];
  if (!rec) return null;
  var locked = asDate(rec.lockedUntil);
  if (!locked) return null;
  var now = Date.now();
  if (locked.getTime() <= now) return null;
  var mins = Math.max(1, Math.ceil((locked.getTime() - now) / 60000));
  return { status: 'error', message: 'Too many wrong attempts. Try again in ' + mins + ' min.' };
}

// ── THE PASSWORDLESS DOOR ─────────────────────────────────────────────────────
// The daily sign-in: email → emailed 6-digit code → session. No password at any
// step. This is the ONLY way in: doLoginPassword dispatches here unconditionally,
// and any `password` field from an older cached client is ignored.
//
// The enumeration rule: an account that cannot receive a session (unknown email,
// disabled) is answered with ONE and the same response — an `otpRequired` success
// whose message says a code will only arrive for an onboarded account. A differing
// message would turn this unauthenticated step into an oracle for "is this a
// real account", and the whole point of the uniform shape is that it cannot be.
var PWLESS_GENERIC_STAGE1 =
  'If this email has an onboarded account, a 6-digit sign-in code is on its way. ' +
  'Otherwise no code will arrive - ask your admin to check that your account is set up.';
var EMPLOYEE_EMAIL_DOMAIN = String(CONFIG.ALLOWED_DOMAIN || 'indrones.com').toLowerCase();

function isIndronesDomainEmail(email) {
  var k = usersKey(email);
  var at = k.lastIndexOf('@');
  return at > 0 && k.slice(at + 1) === EMPLOYEE_EMAIL_DOMAIN;
}

function passwordlessLogin(email, suppliedCode, device, version, wantResend, persistent, portal) {
  var emailKey = usersKey(email);
  var fromCustomerPortal = String(portal || '').trim().toLowerCase() === 'customer';
  // The employee OTP door is restricted to @indrones.com addresses. The customer
  // portal sends portal=customer so its external addresses keep working. Older
  // cached customer pages may omit the flag; an existing customer-scoped account is
  // still treated as customer traffic until those clients pick up the new build.
  if (!isIndronesDomainEmail(emailKey) && !fromCustomerPortal && !customerCompany(emailKey)) {
    return { status: 'error', message: 'This is not a registered INDRONES email.' };
  }
  var locked = lockoutRemaining(email);
  if (locked) return locked;

  var u = findUser(email);

  // STAGE 1 - email only, no code. Reuse the live reusable code if there is one;
  // otherwise issue + mail, all of it loginOtpStep's existing behaviour.
  if (!suppliedCode) {
    // Unknown/disabled accounts get the uniform answer BEFORE the resend branch, so
    // resend can never mail a code to a disabled account.
    if (!u || userField(u, 'status').toLowerCase() === 'disabled') {
      return { status: 'ok', otpRequired: true, codeSent: false, message: PWLESS_GENERIC_STAGE1 };
    }
    // A RESEND asks for the code that is already out to be sent AGAIN, and it is the
    // only thing that can put the same six digits in an inbox twice.
    if (wantResend) {
      var again = resendLoginCode(email);
      if (again) return again;
    }
    return loginOtpStep(email, '', userField(u, 'Name'), {});
  }

  // STAGE 2 - email + code. The code IS the credential. A wrong / expired / burned
  // code is answered by verifyAuthCode (inside loginOtpStep) - uniform for both a
  // real and an unknown email, since neither can hold a live code.
  // Disabled, missing and wrong-code all get the same refusal as redeemCodeIn:
  // stage 2 must not distinguish a disabled or purged account (or mint a session
  // for one) from "no live code".
  if (!u || userField(u, 'status').toLowerCase() === 'disabled') {
    return { status: 'error', message: 'That sign-in code is not valid or has expired - request a new code.' };
  }
  var otpInfo = {};
  var otpStep = loginOtpStep(email, suppliedCode, userField(u, 'Name'), otpInfo);
  if (otpStep) return otpStep;      // a refusal, not a verification

  // Last-login stamp, then the audit line (carrying the code's age), then the mint.
  try {
    withRowLockOrThrow(function () {
      var users = readJsonLocked('users.json');
      if (!users || !users[email]) return;
      stampSignin(users[email], version);
      writeJsonLocked('users.json', users);
    });
  } catch (e) { /* non-fatal */ }

  try {
    var signinAt = Date.now();
    withRowLockOrThrow(function () {
      appendAuditLinesLocked(SIGNIN_AUDIT_SUBJECT,
        [signinAuditLine(email, otpInfo.codeIssuedAt, device, signinAt)]);
    });
  } catch (e) { /* non-fatal */ }

  var token = mintSession(email, false);
  return { status: 'ok', sessionToken: token, email: email, access: getMyAccess(email) };
}

// POST login - ALWAYS the emailed-code door. There is no password login.
// A `password` field from an older cached client is ignored: the account is
// identified by email and proved by the 6-digit code only.
function doLoginPassword(params) {
  var email    = usersKey(params.email);
  var supplied = (params.code || '').toString().trim();
  if (!email) return { status: 'error', message: 'Enter your email.' };
  return passwordlessLogin(email, supplied, params.device, params.version, params.resend, params.persistent, params.portal);
}

// ── GOOGLE SIGN-IN — A SECOND DOOR, NEVER A REPLACEMENT ───────────────────────
//
// For anyone whose browser is already signed into their @indrones.com Workspace
// account, this reads the address Google reports for the CALLER and nothing else.
// No password, no emailed code: on this door the Workspace session IS the factor.
//
// It is deliberately additive. `doLoginPassword` above is untouched and stays a
// first-class door — the recovery path for a machine with no Google session (a
// shared laptop, a lab PC, a phone signed into a personal account), and the ONLY
// door for the external address in `_store/ids.json` → externalEmails, which no domain-
// restricted deployment will admit. Every account, including legacy rows carrying a
// mustChange flag from the retired temp-password era, is admitted here: the code door
// is the only credential and there is no password change to force. A disabled account
// is still refused.
//
// getActiveUser, NEVER getEffectiveUser. The latter returns the SCRIPT OWNER, so
// under "Execute as: Me" it would report monish.raza for every caller on earth and
// make everyone the same person. That one word is the difference between an
// identity source and a catastrophic one.
//
// This only works from a deployment whose access is "Anyone within indrones.com".
// Under plain "Anyone", getActiveUser() returns '' for every caller and the ladder
// below refuses every time — a closed door, never a broken one. See docs/05.
function googleCallerEmail() {
  try {
    var u = Session.getActiveUser();
    return usersKey(u && u.getEmail ? u.getEmail() : '');
  } catch (e) {
    return '';
  }
}

// The refusal ladder, shared by the probe and the door so the button is only ever
// offered where the door would actually open. Returns { error } to refuse, or
// { email, user } to admit.
//
// Every branch gives the SAME answer the password door gives for the same
// condition, so someone who tries both doors is never told two different things.
function googleDoorCheck() {
  return googleAccountFor(googleCallerEmail());
}

// The account ladder shared by BOTH Google doors: the old domain-scoped navigation
// and the new ID-token door below. Returns {error} or {email, user}. Kept in one
// place so the two doors can never give different answers for the same account.
function googleAccountFor(rawEmail) {
  var email = usersKey(rawEmail);
  if (!email) {
    return { error: { status: 'error', message: 'Google did not report an account for this browser. Use your email and a sign-in code instead.' } };
  }
  var at = email.lastIndexOf('@');
  if ((at === -1 ? '' : email.slice(at + 1)) !== CONFIG.ALLOWED_DOMAIN) {
    return { error: { status: 'error', message: 'Sign in with your @' + CONFIG.ALLOWED_DOMAIN + ' Google account, or use your email and a sign-in code instead.' } };
  }
  // There is still NO self-signup. A Google account is an identity, not a
  // membership: the admin provisions the row exactly as before, and this door
  // cannot create one, re-enable one, or hand one a first password.
  var u = findUser(email);
  if (!u) {
    return { error: { status: 'error', message: 'No account found for this email — ask an admin to create one.' } };
  }
  if (userField(u, 'status').toLowerCase() === 'disabled') {
    return { error: { status: 'error', message: 'This account has been disabled. Ask an admin to re-enable it.' } };
  }
  return { email: email, user: u };
}

// ── THE HANDOFF CODE — what the Google door hands back to the browser ─────────
//
// The door cannot return a session directly. It is a NAVIGATION: the browser is
// on script.google.com, not in the app, so all this deployment can do is offer the
// browser a link back to CONFIG.APP_URL — and it must carry something that proves,
// once it arrives, which Workspace account opened the door. That something is a
// handoff code, and it travels in the URL FRAGMENT (`#sso=…`) for one reason:
// fragments are never sent to a server, so the code cannot land in a proxy log, a
// CDN log or a Referer header on the way back.
//
// 32 hex characters from Utilities.getUuid — about 122 bits, so it is not
// guessable, which is what makes googleExchange safe to serve from the "Anyone"
// deployment where no Google session is attached. Unlike the emailed 6-digit code
// it needs no attempt counter: an attacker cannot walk 122 bits, and the counter
// exists only because 6 digits IS walkable.
var HANDOFF_TTL_MIN = 2;

// Look an entry up BY CODE. This is the whole reason a handoff is not the same
// thing as an emailed code: at the moment the browser comes back, the app has a
// code and not yet an email — an emailed code is looked up by the address it was
// sent to, and there is nothing to look it up by here.
function findHandoffIn(entries, code) {
  var want = String(code || '').trim();
  if (!want) return null;
  for (var i = entries.length - 1; i >= 0; i--) {
    var e = entries[i];
    if (String(e.purpose) !== 'google') continue;
    if (String(e.code) !== want) continue;
    return e;                       // used/expired entries are judged by the caller
  }
  return null;
}

// Issue one, retiring any earlier live handoff for the same address — so asking
// twice in two minutes cannot leave two working codes in the wild.
function issueHandoff(email, state) {
  return withRowLockOrThrow(function () {
    var raw = readJsonLocked('codes.json');
    var entries = pruneCodesIn((raw && raw.entries instanceof Array) ? raw.entries : []);
    var now = Date.now();
    var k = usersKey(email);
    entries.forEach(function (e) {
      if (String(e.purpose) === 'google' && usersKey(e.email) === k && !e.used) e.used = true;
    });
    var code = Utilities.getUuid().replace(/-/g, '');
    entries.push({ email: k, code: code, purpose: 'google', createdAt: now,
                   expiresAt: now + HANDOFF_TTL_MIN * 60 * 1000, attempts: 0, used: false,
                   state: String(state || '') });
    writeJsonLocked('codes.json', { entries: entries });
    return code;
  });
}

// Redeem one: single use, and it dies on the first look whatever the outcome, so
// a code that was seen by the wrong browser cannot be tried again.
//
// `used` is checked, not merely set. findHandoffIn deliberately returns a spent
// entry when the code matches — the code is the address and a caller holding a
// used one must get the same refusal as any other, rather than a different answer
// that would tell them the code was real once.
//
// The refusals deliberately do NOT say whether the code existed and expired, or
// never existed at all. Both are answered the same way because the caller here is
// unauthenticated — distinguishing them would turn this action into an oracle for
// "is this a real handoff code", which is the one thing a 122-bit secret must not
// be asked.
function redeemHandoff(code, state) {
  var refused = { error: { status: 'error', message: 'That Google sign-in link is no longer valid - click Sign in with Google again.' } };
  return withRowLockOrThrow(function () {
    var raw = readJsonLocked('codes.json');
    var entries = (raw && raw.entries instanceof Array) ? raw.entries : [];
    var found = findHandoffIn(entries, code);
    if (!found || found.used) return refused;
    found.used = true;
    writeJsonLocked('codes.json', { entries: entries });
    // An unreadable expiry refuses. There is no third answer here: a handoff is
    // either fresh enough to use or it is not, and treating "cannot tell" as fresh
    // would be the one way to make a 2-minute window unbounded.
    var exp = asDate(found.expiresAt);
    if (!exp || exp.getTime() < Date.now()) return refused;
    // Browser binding: the state the app generated before leaving for Google must
    // match the state stored with this code. A code minted for another browser
    // (login CSRF) carries a different state and is refused.
    if (found.state && String(found.state) !== String(state || '')) return refused;
    return { email: usersKey(found.email) };
  });
}

// Everything after a Google identity has been established, shared by the two
// halves so they cannot drift: the handoff door must produce exactly the session
// the direct door did — same last-login stamp, same `google sso · <device>` audit
// line, same mint. Extracted rather than copied because the two halves run on two
// DIFFERENT deployments, and a fix applied to one of two copies is a bug the next
// reader cannot see.
//
// Deliberately NO lockout bookkeeping here, in either direction. Not
// recordFailedLogin: a Workspace session is not guessable, so there is nothing to
// throttle. And not clearFailedLogin either — someone fumbling their PASSWORD must
// not be able to wash that counter away by clicking this button. The counter
// belongs to the password door, and only the password door moves it.
function mintGoogleSession(email, device, version) {
  // Re-check the account ladder inside the mint too: a handoff code can be alive
  // while the account is disabled or purged, and a session must never be minted
  // for an account that no longer exists or is disabled.
  var gate = googleAccountFor(email);
  if (gate.error) return gate.error;
  // Last-login stamp, best-effort, exactly as the password door records it:
  // failing to record it must never fail a sign-in that is already authenticated.
  try {
    withRowLockOrThrow(function () {
      var users = readJsonLocked('users.json');
      if (!users || !users[email]) return;
      stampSignin(users[email], version);
      writeJsonLocked('users.json', users);
    });
  } catch (e) { /* non-fatal */ }

  // The sign-in audit, in its OWN try and closed before the session is minted.
  // Same contract as the password door: a log that can block the door it watches
  // is worse than no log, so nothing here may throw outward. The method argument
  // is what makes the line read `google sso · <device>` instead of claiming a code
  // was redeemed on a door that has no code.
  try {
    var signinAt = Date.now();
    withRowLockOrThrow(function () {
      appendAuditLinesLocked(SIGNIN_AUDIT_SUBJECT,
        [signinAuditLine(email, null, device, signinAt, 'google')]);
    });
  } catch (e) { /* non-fatal */ }

  var token = mintSession(email, false);
  return { status: 'ok', sessionToken: token, email: email, access: getMyAccess(email) };
}

// Escape a string for HTML text or a double-quoted attribute. The identity on the
// page comes from Google and a refusal comes from CONFIG, so neither is
// client-supplied today — but the output is markup, and a value that becomes
// markup is a bug waiting for the first person to make one of them controllable.
function htmlEscape(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Where someone goes when the account on this page is the wrong one.
//
// Phones are why this exists. A browser with two Google accounts signed in feeds a
// web app its DEFAULT one, and Apps Script offers no way to ask for another, so the
// only lever is to send the person back to Google's own picker. This page is the
// place to come back TO, not the app: the app's Google button starts at the picker
// anyway, but a link from here has to name its own return address, and coming back
// here means the new account is named on this page before anything is signed in.
//
// The URL is the running deployment's own, read from the platform, so this needs no
// configuration and cannot point at the wrong copy of the script. Empty when that
// read is unavailable, and the caller drops the link rather than shipping a dead one
// — a "choose a different account" link that goes nowhere is worse than no link.
function googleSwitchUrl() {
  var self = '';
  try { self = String(ScriptApp.getService().getUrl() || ''); } catch (err) { self = ''; }
  if (!self) return '';
  return 'https://accounts.google.com/AccountChooser?continue='
       + encodeURIComponent(self + '?action=googleStart');
}

// The page the door ends on, carrying either a fresh handoff code or the reason it
// refused. It ends with ONE TAP on a real link, and both halves of that are forced
// rather than chosen:
//
//   * ContentService cannot serve HTML at all. Its MimeType list is ATOM, CSV,
//     ICAL, JAVASCRIPT, JSON, RSS, TEXT, VCARD, XML — there is no HTML member, so
//     `setMimeType(ContentService.MimeType.HTML)` passes `undefined` and the
//     response goes out as plain text. The door shipped with exactly that bug
//     once: the browser displayed the source of the redirect page instead of
//     running it. Hence HtmlService, which is for pages and nothing else.
//   * Since the 2021 IFRAME sandbox change an Apps Script page renders inside a
//     frame that may not navigate the top-level window without a user gesture
//     (`allow-top-navigation-by-user-activation` replaced `allow-top-navigation`).
//     `location.replace` from here would therefore move only the frame, leaving
//     the app inside an iframe at the wrong origin, where the URL bar and web
//     storage are broken. Google's own guidance for this is to give the user a
//     link to act on, so that is what this is.
//
// `target="_top"` is what makes the tap leave the frame. Removing it silently
// loads the app inside the sandbox, which is the failure this comment exists to
// prevent.
//
// Both branches also carry a SECOND link — "Not you? Choose a different account" —
// pointing at Google's account picker with this page as the address to come back to
// (see googleSwitchUrl). It is deliberately second and deliberately not a button:
// the page's job is still one tap to continue, and this is the way out for the
// person whose phone handed the browser the wrong account.
//
// The link target is built SERVER-SIDE from CONFIG.APP_URL and never from a request
// parameter. That is the open-redirect defence, and it is structural rather than a
// check: there is no client-supplied URL to validate, so there is nothing an
// attacker can point at their own site.
function handoffPage(code, email, message, state) {
  var base = String(CONFIG.APP_URL || '');
  var href, body;
  if (code) {
    href = base + '#sso=' + code + (state ? '&state=' + encodeURIComponent(state) : '');
    body = '<p class="who">Signed in as <strong>' + htmlEscape(email) + '</strong></p>'
         + '<a class="go" target="_top" href="' + htmlEscape(href) + '">Continue to I-PASSBOOK</a>';
  } else {
    // The refusal rides back in the fragment too, so the reason is still on screen
    // in the app after the tap — the door's own sentence is gone the moment they
    // leave it, and "Sign in with Google" with no explanation is the state this
    // branch exists to avoid.
    href = base + '#ssoerr=' + encodeURIComponent(String(message || 'Google sign-in failed.'));
    // `warn` is the ruled danger block in the stylesheet below — a refusal and a
    // confirmation are not the same sentence and must not be drawn the same way.
    body = '<p class="who warn">' + htmlEscape(message || 'Google sign-in failed.') + '</p>'
         + '<a class="go" target="_top" href="' + htmlEscape(href) + '">Back to sign in</a>';
  }
  // Both branches get it, and both need it for a real case: the account that
  // arrived is the wrong one. On the code branch that means "you picked A, you
  // wanted B"; on a refusal it means the account was fine but has no I-PASSBOOK
  // row or is disabled — all of which are things the OTHER indrones account on the
  // same phone may not share. Without this, the only way back to the picker is the
  // browser's back button, which lands on the picker only by luck.
  var sw = googleSwitchUrl();
  var alt = sw
    ? '<a class="alt" target="_top" href="' + htmlEscape(sw) + '">Not you? Choose a different account</a>'
    : '';
  // ── THE PAGE WEARS THE APP'S OWN THEME (2026-10-09) ──────────────────────────
  //
  // The owner, having just been through this door: *"the subsequent pages which we have
  // designed for transition must also be of our current app theme, there are not so
  // far."* He was right, and it was one glance to see it. This page was written before
  // INDRONES INDUSTRIAL existed and still wore the look that came before it: a `#005cad`
  // blue button and a `border-radius: 14px` card. Neither the colour nor the corner
  // appears anywhere in the app now — a person tapped a blue button on a rounded card
  // and landed in a squared-off app with an amber accent on it.
  //
  // IT CANNOT LINK THE APP'S STYLESHEETS. This page is served from script.google.com;
  // the app is served from github.io. A first screen that waited on seven cross-origin
  // stylesheets before it could paint would flicker in exactly the one place during a
  // sign-in where nothing may flicker. So every value below is a LITERAL, and the
  // comment beside it names the token it was copied from. That makes this block a
  // SECOND COPY of those tokens, and a token that moves in tokens.css, theme.css or
  // industrial.css will leave this page behind. That is the price of the theme being
  // visible at all this early, and it is worth paying — the alternative was a stranger's
  // blue.
  //
  // What is deliberately NOT carried over: the CREAM mode and the five PALETTE presets.
  // Both are stored preferences, and this page is on another origin with no storage to
  // read, so it cannot know which one this device chose. What is left is the app's
  // DEFAULT light look — and its dark mode under `prefers-color-scheme`, which is the
  // one theme signal this page can actually see.
  //
  // The head is the same THREE THINGS the app's own sign-in head is — the mark, the
  // wordmark, and the line that spells the name out — so the two screens read as one
  // product rather than as two. The expansion line carries PRODUCT, as it does
  // everywhere else the name is written in full.
  //
  // No webfont is fetched. The app's Inter would be one more cross-origin request in
  // front of a page whose entire job is one tap, and the app's own fallback stack is
  // what paints instead — which, on a phone with Inter absent, is what the app paints
  // too. The wordmark is monospace in the app's industrial skin anyway.
  var mark = base
    ? '<img class="mark" src="' + htmlEscape(base.replace(/\/?$/, '/') + 'assets/icon-mark.png') + '" alt="">'
    : '';
  var html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
           + '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
           + '<title>I-PASSBOOK | Indrones After-Sales</title>'
           + '<meta name="theme-color" content="#fdfdfd" media="(prefers-color-scheme: light)">'
           + '<meta name="theme-color" content="#1a1713" media="(prefers-color-scheme: dark)">'
           + '<style>\n'
           + ':root{\n'
           + '  --ground:#f2f2f2;       /* --surface-gray-1   light — theme.css */\n'
           + '  --panel:#fdfdfd;        /* --surface-base     light — theme.css */\n'
           + '  --line:#c4c4c4;         /* --outline-gray-2   light */\n'
           + '  --ink:#0f0f0f;          /* --ink-gray-9       light */\n'
           + '  --muted:#525252;        /* --ink-gray-6       light — industrial.css\'s --ind-muted */\n'
           + '  /* The ONE role that moves between the modes. The brand yellow is a fill, and\n'
           + '     as TEXT on a light ground it is about 1.9:1 — so light takes the ink step\n'
           + '     and dark takes the yellow itself, exactly as palette.css does. */\n'
           + '  --accent:#7a5600;       /* --ind-accent-ink   light */\n'
           + '  --bar:#ffc400;          /* --ind-yellow / --accent-bar — a FILL, so brand in both */\n'
           + '  --solid:#ffc400;        /* --btn-solid-bg */\n'
           + '  --solid-hi:#ffe066;     /* --btn-solid-bg-hover */\n'
           + '  --solid-lo:#d9a600;     /* --btn-solid-bg-active */\n'
           + '  --solid-fg:#171717;     /* --ind-on-yellow — 11.2:1 on the yellow, both modes */\n'
           + '  --danger-fg:#b41d1d;    /* --ink-red-7 / --st-danger-fg     light */\n'
           + '  --danger-fill:#ffe7e7;  /* --surface-red-2 / --st-danger-bg light */\n'
           + '  /* --accent-tint-strong and --accent-tint, resolved to this ground. A blur over\n'
           + '     a flat colour returns that flat colour, so these two lobes are what make\n'
           + '     the pane below read as glass at all — industrial.css restates them for the\n'
           + '     same reason. */\n'
           + '  --lobe-a:rgba(122,86,0,.13);\n'
           + '  --lobe-b:rgba(122,86,0,.07);\n'
           + '  --glass:rgba(255,255,255,.72); /* --glass-fill: the panel at 72%, as everywhere */\n'
           + '  --edge:rgba(255,255,255,.5);   /* --glass-edge light */\n'
           + '  --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; /* --font-mono */\n'
           + '}\n'
           + '@media (prefers-color-scheme: dark){:root{\n'
           + '  --ground:#1a1713;       /* --ind-ground dark: industrial.css points it at\n'
           + '                             --surface-base, which dark sets to the WARMED near-black */\n'
           + '  --panel:#262119;        /* --surface-elevation-1 dark — what --ind-panel resolves to */\n'
           + '  --line:#4a443c;         /* --outline-gray-2     dark */\n'
           + '  --ink:#f8f8f8;          /* --ink-gray-9         dark */\n'
           + '  --muted:#999999;        /* --ink-gray-6         dark */\n'
           + '  --accent:#ffc400;       /* --ind-accent-ink     dark */\n'
           + '  --danger-fg:#ff7575;    /* --ink-red-7          dark */\n'
           + '  --danger-fill:#592222;  /* --surface-red-2      dark */\n'
           + '  --lobe-a:rgba(255,196,0,.13);\n'
           + '  --lobe-b:rgba(255,196,0,.07);\n'
           + '  --glass:rgba(38,33,25,.72);\n'
           + '  --edge:rgba(255,255,255,.14);\n'
           + '}}\n'
           + 'html,body{margin:0}\n'
           + 'body{display:flex;align-items:center;justify-content:center;padding:24px;'
           + 'box-sizing:border-box;min-height:100vh;text-align:center;color:var(--ink);'
           + 'font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;'
           + '-webkit-font-smoothing:antialiased;'
           + 'background:radial-gradient(52rem 32rem at 12% -8%,var(--lobe-a),transparent 62%),'
           + 'radial-gradient(46rem 30rem at 92% 108%,var(--lobe-b),transparent 60%),var(--ground);'
           + 'background-attachment:fixed}\n'
           + '/* Square, and it is the single biggest move in industrial.css: the app re-points\n'
           + '   the whole radius scale to 0 inside its screens rather than zeroing corners one\n'
           + '   rule at a time. A rounded card here was the loudest thing on the page. */\n'
           + '.card{width:100%;max-width:360px;box-sizing:border-box;padding:26px 24px 28px;'
           + 'background:var(--panel);border:1px solid var(--line);'
           + 'border-top:2px solid var(--bar);'   /* the accent rule across a door's head */
           + 'box-shadow:none}\n'
           + '@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)){\n'
           + '  .card{background:var(--glass);'
           + '-webkit-backdrop-filter:blur(18px) saturate(1.5);'   /* --glass-blur */
           + 'backdrop-filter:blur(18px) saturate(1.5);'
           + 'box-shadow:inset 0 1px 0 var(--edge)}}\n'
           + '.mark{display:block;height:56px;width:auto;margin:0 auto 10px}\n'
           + '/* The mark is two flat inks on transparency — a navy word-form and a brand-yellow\n'
           + '   bolt — and this page\'s ground is genuinely dark (--ground:#1a1713), so a\n'
           + '   silhouette IS right here: the navy half would otherwise vanish into it. That is\n'
           + '   the same reversal base.css applies to the app\'s own dark sign-in card.\n'
           + '\n'
           + '   But it has to be brightness(0) invert(1), NOT a bare invert(1). A bare invert\n'
           + '   maps every channel to its complement, so brand yellow #f8c808 comes out #0737f7\n'
           + '   — electric blue — and the logo is no longer the brand\'s. Flattening to black\n'
           + '   FIRST and inverting second gives a true white silhouette that keeps the shape\n'
           + '   and drops the hue. base.css made exactly this fix for exactly this reason\n'
           + '   (smoke-shell.mjs pins it there); this page kept the old filter until now.\n'
           + '\n'
           + '   The comment that stood here described "a dark slate disc, so only its knocked-out\n'
           + '   white pieces would show" — the 2025 artwork, which is gone. That reasoning is\n'
           + '   what let the bare invert survive: it was correct for an image this page no\n'
           + '   longer loads. */\n'
           + '@media (prefers-color-scheme: dark){.mark{filter:brightness(0) invert(1)}}\n'
           + '/* The wordmark is a technical label in the industrial skin, not a wordmark:\n'
           + '   monospace, letterspaced, uppercase. The text-indent matches the tracking,\n'
           + '   because letter-spacing puts one more step AFTER the last letter than before\n'
           + '   the first, which leaves a centred word visibly off-centre to the left. */\n'
           + '.brand{margin:0;font-family:var(--mono);font-size:clamp(19px,6.4vw,24px);'
           + 'font-weight:700;letter-spacing:.22em;text-indent:.22em;'
           + 'text-transform:uppercase;color:var(--ink)}\n'
           + '.full{margin:8px 0 0;font-family:var(--mono);font-size:11px;line-height:1.6;'
           + 'letter-spacing:.14em;text-indent:.14em;text-transform:uppercase;color:var(--muted)}\n'
           + '.who{margin:20px 0 18px;color:var(--muted)}\n'
           + '.who strong{color:var(--ink);word-break:break-all}\n'
           + '/* A refusal gets a ruled block rather than a quiet grey sentence, in the same\n'
           + '   tokens .badge-danger uses — so it cannot drift from the meaning it carries.\n'
           + '   The confirmation above stays the quiet line: one of these two is an error. */\n'
           + '.who.warn{padding:10px 12px;border:1px solid var(--danger-fill);'
           + 'border-left:2px solid var(--danger-fg);background:var(--danger-fill);'
           + 'color:var(--danger-fg);font-size:14px;text-align:left}\n'
           + '.go{display:block;padding:13px 18px;background:var(--solid);color:var(--solid-fg);'
           + 'font-weight:600;text-decoration:none}\n'
           + '.go:hover{background:var(--solid-hi)}\n'
           + '.go:active{background:var(--solid-lo)}\n'
           + '.go:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n'
           + '.alt{display:block;margin-top:12px;padding:6px;font-size:14px;font-weight:600;'
           + 'color:var(--muted);text-decoration:none}\n'
           + '.alt:hover{color:var(--accent)}\n'
           + '.alt:focus-visible{outline:2px solid var(--accent);outline-offset:2px}\n'
           + '</style></head><body><div class="card">'
           + mark
           + '<p class="brand">I-PASSBOOK</p>'
           + '<p class="full">INDRONES PRODUCT AFTER SALES SERVICE BOOK</p>'
           + body + alt + '</div></body></html>';
  return HtmlService.createHtmlOutput(html);
}

// GET googleStart — the door, opened by a CLICK THAT NAVIGATES.
//
// A GET that mints something deserves the question "can a hostile page trigger
// it?". It can: `<img src="…?action=googleStart">` would make this issue a code
// into the victim's… nothing. The response is a page whose only exit is a link to a
// FIXED server-side URL; an image's response is discarded and no navigation
// happens, so the attacker neither learns the code nor moves the victim. Issuing a
// code also grants no access on its own — it must still be redeemed, from the app,
// by whoever holds it.
function doGoogleStart(e) {
  var state = (e && e.parameter) ? String(e.parameter.state || '').trim() : '';
  if (state && !/^[A-Za-z0-9_-]{16,128}$/.test(state)) state = '';
  var c = googleDoorCheck();
  if (c.error) return handoffPage(null, '', c.error.message);
  var code = issueHandoff(c.email, state);
  if (!code) return handoffPage(null, '', 'Could not start Google sign-in just now - try again.');
  return handoffPage(code, c.email, '', state);
}

// POST googleExchange — half two, on the deployment that is "Anyone".
//
// It runs on THAT deployment on purpose: the app is calling it from the browser,
// and a background call to the domain-restricted one is refused by Google before
// any of this runs. Here there is no Google identity to read and none is needed —
// the credential is the handoff code, minted a moment ago by the deployment that
// COULD read it.
function doGoogleExchange(params) {
  var res = redeemHandoff(params.code, params.state);
  if (res.error) return res.error;
  return mintGoogleSession(res.email, params.device, params.version);
}

// ── THE GOOGLE ID-TOKEN DOOR (Google Identity Services) ─────────────────────
// Why this exists: the domain-scoped deployment above reads the browser's DEFAULT
// Google account, and a phone whose default is a personal account gets Google's own
// "unable to open the file at present" page before our code runs. GIS gives the
// person a real account picker; the ID token it returns is verified here, so this
// door works whatever the browser's default account is.
//
// `tokeninfo` is Google's own verifier: it checks the token's signature and returns
// the claims. We then check aud/iss/email_verified/exp ourselves, because tokeninfo
// answers correctly for ANY valid Google token, not specifically one minted for us.
function verifyGoogleIdToken(idToken) {
  if (!CONFIG.GOOGLE_CLIENT_ID) {
    return { error: { status: 'error', message: 'Google sign-in is not configured yet.' } };
  }
  var token = String(idToken || '').trim();
  if (!token) return { error: { status: 'error', message: 'Google sign-in did not return a token.' } };
  var resp;
  try {
    resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' +
      encodeURIComponent(token), { muteHttpExceptions: true });
  } catch (e) {
    return { error: { status: 'error', message: 'Could not verify Google sign-in just now — try again.' } };
  }
  if (!resp || resp.getResponseCode() !== 200) {
    return { error: { status: 'error', message: 'Google sign-in could not be verified — try again.' } };
  }
  var info;
  try { info = JSON.parse(resp.getContentText()); } catch (e) { info = null; }
  if (!info) return { error: { status: 'error', message: 'Google sign-in returned an unreadable answer.' } };
  if (String(info.aud) !== CONFIG.GOOGLE_CLIENT_ID) {
    return { error: { status: 'error', message: 'That Google sign-in was issued for a different app.' } };
  }
  var iss = String(info.iss || '');
  if (iss !== 'accounts.google.com' && iss !== 'https://accounts.google.com') {
    return { error: { status: 'error', message: 'That Google sign-in came from an unexpected issuer.' } };
  }
  if (String(info.email_verified) !== 'true') {
    return { error: { status: 'error', message: 'That Google account\'s email is not verified.' } };
  }
  if (info.exp && Number(info.exp) <= Math.floor(Date.now() / 1000)) {
    return { error: { status: 'error', message: 'That Google sign-in has expired - try again.' } };
  }
  return { email: usersKey(info.email), exp: Number(info.exp) || 0 };
}

// A Google ID token is a bearer credential until its exp. Consume its hash once so
// a captured token cannot be replayed to mint a second session.
function consumeGoogleIdToken(idToken, expSec) {
  var token = String(idToken || '').trim();
  if (!token) return false;
  var now = Date.now();
  var keepUntil = expSec ? expSec * 1000 : now + 10 * 60 * 1000;
  if (keepUntil <= now) return false;
  var hex = '';
  try {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token);
    for (var i = 0; i < bytes.length; i++) {
      var h = ((Number(bytes[i]) || 0) + 256) % 256;
      hex += (h < 16 ? '0' : '') + h.toString(16);
    }
  } catch (e) { hex = ''; }
  // Defensive fallback: if the digest service is momentarily unavailable, still
  // consume a stable high-entropy token key rather than breaking Google sign-in.
  if (!hex) hex = String(token.length) + '-' + token.slice(-80).replace(/[^A-Za-z0-9_-]/g, '');
  var key = 'googleid:' + hex;
  return withRowLockOrThrow(function () {
    var props = PropertiesService.getScriptProperties();
    try {
      props.getKeys().forEach(function (k) {
        if (k.indexOf('googleid:') !== 0) return;
        var until = Number(props.getProperty(k) || 0);
        if (!until || until <= now) props.deleteProperty(k);
      });
    } catch (e) { /* pruning is best-effort */ }
    if (props.getProperty(key)) return false;
    try { props.setProperty(key, String(keepUntil)); } catch (e) { /* storage full: do not block login */ }
    return true;
  });
}

function doGoogleIdExchange(params) {
  var v = verifyGoogleIdToken(params.idToken);
  if (v.error) return v.error;
  var c = googleAccountFor(v.email);
  if (c.error) return c.error;
  if (!consumeGoogleIdToken(params.idToken, v.exp)) {
    return { status: 'error', message: 'That Google sign-in has already been used - try signing in again.' };
  }
  return mintGoogleSession(c.email, params.device, params.version);
}

// EDITOR-RUN, once after pasting this file. It sends a junk token on purpose: reaching
// the graceful refusal proves the deployment can reach Google, and the run is what
// makes Apps Script ask for the `script.external_request` scope the verifier needs. It
// adds no route and no client behaviour; the only side effect is the authorization
// grant. Run it from the editor's function dropdown, approve the prompt, then run it
// again — the second run logs the refusal rather than the prompt.
function authorizeGoogleVerifier() {
  Logger.log(JSON.stringify(verifyGoogleIdToken('editor-authorization-probe')));
}

// POST googleSignIn — REMOVED, and deliberately not kept "for later".
//
// It read the caller's Workspace identity from a POST body, which is unreachable:
// a browser cannot POST to the domain-restricted deployment without Google
// refusing it first (measured — see the header), and nothing else in this system
// can supply a Google session at all. It and googleSignInProbe were replaced by
// doGoogleStart + doGoogleExchange, which reach the same identity by the one route
// that works. Dead code that looks like a working door is worse than absent: the
// next person to debug this would try it first.

// The sign-in OTP gate, called from doLoginPassword on an already-verified
// password. Returns null to MEAN "carry on and mint the session", or the response
// to send back instead.
//
// Shape: the SAME code is reused for the whole working day (LOGIN_OTP_TTL_MIN,
// 8h). A user signing in on their phone at 9am and their desktop at 2pm types
// it once and never sees a second mail. So this deliberately does NOT mint a fresh
// code per attempt: it reuses the live one, and only ISSUES when there is no live
// code to reuse — otherwise the "reusable code" would be silently replaced by a
// newer one on the second sign-in of the day, and the mail already in their inbox
// would stop working.
//
// Note this is NOT marked used on success (consume=false): that is the whole
// feature. The attempt counter still applies and is shared across the day, since
// the entry is — five wrong guesses burn it and force a fresh one.
// `info` is an OUT object the caller owns, filled in only on the success path with
// the issue time of the code that was accepted — the sign-in audit needs the code's
// AGE, and this is the one place that knows a code just verified. It is optional so
// that the return contract stays exactly "a response to send, or null to carry on".
function loginOtpStep(email, supplied, name, info) {
  var code = (supplied || '').toString().trim();

  if (code) {
    var bad = verifyAuthCode(email, 'login', code, false);
    if (bad) return bad;                       // a refusal, not a verification
    // Read AFTER the verify rather than before, so the entry found is the one that
    // was just accepted; verifyAuthCode does not consume it (consume=false), so it
    // is still live and still findable. Best-effort: an unreadable store must not
    // fail a sign-in that has already been verified.
    if (info) {
      try {
        var entry = findCodeEntry(codesEntries(), email, 'login');
        info.codeIssuedAt = entry ? entry.createdAt : null;
      } catch (e) { /* age unknown — the audit says so rather than guessing */ }
    }
    return null;                               // null → verified, mint the session
  }

  // No code supplied: this is the first step of the flow. Reuse a live code if
  // there is one; issue only when there is not.
  //
  // This read is the MEMOISED one, outside any lock, and that is fine: it only
  // decides whether to ASK for a new code, and issueAuthCode re-reads under the
  // lock before it writes. If the memo were stale and we issued needlessly, the
  // 60s resend gap refuses it and the user is told to use the code already sent —
  // which is correct, because the code the memo was stale about is still live.
  var live = null;
  try {
    var found = findCodeEntry(codesEntries(), email, 'login');
    var exp = found ? asDate(found.expiresAt) : null;
    if (exp && exp.getTime() > Date.now()) live = found;
  } catch (e) { /* unreadable store → treat as no live code and issue below */ }

  if (!live) {
    var issued = issueAuthCode(email, 'login', LOGIN_OTP_TTL_MIN);
    if (!issued) {
      // No live code AND we could not issue one. It is a throttle: the per-email
      // hourly budget, the 60s resend gap, or the global hourly ceiling. Note the
      // gap counts codes of ANY purpose, so a code for another purpose requested a
      // moment ago is enough to land here.
      //
      // This is the one place the sign-in path answers with an ERROR rather than a
      // prompt, and it has to: telling the user to "enter the code we emailed you"
      // would be a plain lie — there is no code, and no way forward from that
      // screen. The message deliberately does not say which limit was hit; that is
      // admin-facing detail, not something a person signing in can act on.
      return { status: 'error', message: 'Could not send a sign-in code just now — wait a minute and try again.' };
    }
    // The lifetime is stated as a DURATION from this mail, never as "end of the
    // working day": the code expires LOGIN_OTP_TTL_MIN after it is ISSUED, so a
    // first sign-in at 2pm leaves it live until 10pm, not until 5:30pm. Saying
    // "end of the day" would be a promise the clock does not keep for anyone who
    // starts their day late. Derived from the constant so it cannot drift.
    sendLoginCodeMail(email, issued);
    return {
      status: 'ok', otpRequired: true, email: email, name: name, codeSent: true,
      message: 'We emailed you a 6-digit sign-in code.'
    };
  }

  // A live code already exists, so NONE is issued and NO mail is sent — that is the
  // whole "one code per working day" behaviour. Re-issuing here would retire the
  // live code by design (see issueAuthCode) and break the mail already sitting in
  // the user's inbox.
  return {
    status: 'ok', otpRequired: true, email: email, name: name, codeSent: false,
    message: 'Enter the sign-in code already emailed to you today.'
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// ROUTING
// ──────────────────────────────────────────────────────────────────────────────
// Every dispatch lives INSIDE the try. The old build had the pre-auth branches
// above it, which is how a thrown error there became an HTML error page that the
// frontend could only report as "Could not reach the backend".
//
// Each dispatcher has two maps: `preAuth` (self-authenticating — login, the
// password flows, the liveness probe) and `authed` (everything that needs an
// identity). Adding an action means adding one entry, not another if-branch in
// an unprotected zone.

function ping() {
  return { status: 'ok', apiVersion: CONFIG.API_VERSION, serverTime: new Date().toISOString() };
}

// Cheap liveness probe used by the frontend before it ejects anyone. Answers
// ok/alive either way — a false answer must be distinguishable from a failure.
//
// FAILS OPEN on a store error, and that is the whole point of the try/catch.
// app.js's confirmSessionAlive() resolves `!!(status === 'ok' && alive)`, so an
// ERROR answer here is read as "your session is dead" and the user is signed out.
// One unreadable sessions.json would therefore eject all twenty users inside the
// same 90-second poll window. "I could not read the store" is not "your token is
// dead", so it answers alive. A genuinely missing, expired or revoked token still
// answers alive:false, which is the answer that SHOULD eject.
function sessionCheck(e) {
  var email;
  try {
    email = requireAuth(e);
  } catch (err) {
    return { status: 'ok', alive: true, email: '',
             message: 'Session store unreadable — not signing anyone out. ' + ((err && err.message) || '') };
  }
  return { status: 'ok', alive: !!email, email: email || '' };
}

function unauthorizedResponse() {
  // The frontend's interceptor keys on this message starting with "unauthorized".
  return { status: 'error', message: 'Unauthorized: a valid sign-in is required.' };
}

// A stale cached frontend calling an action this build doesn't have gets a message
// a human can act on, instead of a bare "Unknown action".
function unknownAction(action) {
  return { status: 'error', message: 'This action is not available on the backend (' + action +
           '). The backend has been upgraded — reload the app.' };
}

function doGet(e) {
  var action = e.parameter.action || '';
  var result;
  try {
    // The Google door's first half — a NAVIGATION, so it is GET, and it answers
    // with an HtmlOutput page rather than JSON. It is checked before the preAuth map
    // because it must return that HtmlOutput and never go through buildResponse.
    if (action === 'googleStart') return doGoogleStart(e);

    var preAuth = {
      ping:         function () { return ping(); },
      sessionCheck: function () { return sessionCheck(e); },
      // The one public read of app health, and the reason the daily check can work
      // when sign-in is the thing that is broken. It takes NO argument: see the note
      // on backupPulse for why that, and the two-field response, are the design.
      backupPulse:  function () { return backupPulse(); },
    };
    if (preAuth[action]) return buildResponse(preAuth[action]());

    var email = requireAuth(e);
    if (!email) return buildResponse(unauthorizedResponse());

    var authed = {
      // getMyAccess is valid for ANY signed-in user — everyone has at least view.
      getMyAccess:   function () { return getMyAccess(email); },
      // The signed-in user's own photo, or another person's when the visibility
      // rule allows it. The target is a query parameter; the requester is the
      // verified token, never a client value.
      getProfilePhoto: function () { return getProfilePhoto(e.parameter.forEmail || email, email); },
      // The portal's own boot call. A customer's answer is their company and their
      // display name; for anyone else it is an empty scope, so the page can tell it is
      // talking to a staff account and send them to the staff app.
      getMyCustomer: function () { return getMyCustomer(email); },
      // Everything the portal's landing page paints, in the same round trip: profile,
      // library and the CR contact. Adding a call here is how a customer waits twice.
      getCustomerPortal: function () { return getCustomerPortal(email, e.parameter.company); },
      portalUsers:   function () { return portalUsersList(email); },
      getPortalActivity: function () { return getPortalActivity(email); },
      listIRs:       function () { return listIRs(email); },
      getPassbook:   function () { return getPassbook(e.parameter.irNumber, email); },
      // The analyser's optional IR picker: the log files already in that
      // ticket's By ID folder, and the bytes of one of them. Staff-only, and
      // scoped to the IR's own folder inside each function.
      listIREvidence: function () { return listIREvidenceFiles(e.parameter.irNumber, email); },
      listIRLogFolders: function () { return listIRFoldersWithLogs(email, e.parameter.refresh === '1', e.parameter.irs || ''); },
      getIREvidenceFile: function () { return getIREvidenceFile(e.parameter.fileId, e.parameter.irNumber, email); },
      getIREvidenceChunk: function () { return getIREvidenceChunk(e.parameter.fileId, e.parameter.irNumber, e.parameter.offset, e.parameter.length, email); },
      getAuditLog:   function () { return getAuditLog(e.parameter.irNumber, e.parameter.limit, e.parameter.fieldId, email); },
      // The ticket's own correspondence, read live from the email crawl's tab in the
      // intake spreadsheet. Context, not content: nobody edits a mail here, so it is
      // a plain read with no payload and no write path anywhere near it.
      listIRThreads: function () { return listIRThreads(e.parameter.irNumber, email); },
      listLegacyIRs: function () { return listLegacyIRs(email); },
      getLegacyIR:   function () { return getLegacyIR(e.parameter.irNumber, email); },
      listUsers:     function () { return listUsers(email); },
      // The team roster for the Allot picker. Any signed-in user — see listTeam for
      // why this is NOT a second gate on listUsers.
      listTeam:      function () { return listTeam(); },
      // Read-only, and admins only — it re-checks inside (see getBackupHealth); the
      // gate here is only routing, exactly as the admin POST actions are.
      getBackupHealth: function () { return getBackupHealth(email); },
    };
    result = authed[action] ? authed[action]() : unknownAction(action);
  } catch (err) {
    result = { status: 'error', message: (err && err.message) || String(err) };
  }
  return buildResponse(result);
}

function doPost(e) {
  var params = e.parameter;
  var action = params.action || '';
  var result;
  try {
    var preAuth = {
      // Self-authenticating: the credential is in the body, not a session token.
      login:          function () { return doLoginPassword(params); },
      // logout revokes the session it is handed, so it authenticates itself.
      logout:         function () { return doLogout(params.sessionToken, params.deviceToken); },
      // The Google door, half two. Self-authenticating for the same reason logout
      // is: the credential is the one-time handoff code the domain-restricted
      // deployment just minted, so there is no I-PASSBOOK token to check yet. It
      // runs on THIS deployment because it is called from the app's own browser,
      // and a background call to the domain-restricted one is refused by Google
      // before this script runs. See doGoogleStart and docs/10.
      // The Google door's handoff code and the device quick-unlock token are
      // both in the body, both self-authenticating, both refused uniformly —
      // see doGoogleExchange and doDeviceUnlock.
      googleExchange: function () { return doGoogleExchange(params); },
      // The modern Google door: a GIS ID token, verified against Google, then the
      // same account ladder and the same mint. Self-authenticating for the same
      // reason the handoff code is — the ID token is the credential.
      googleIdExchange: function () { return doGoogleIdExchange(params); },
      deviceUnlock:   function () { return doDeviceUnlock(params); },
      ping:           function () { return ping(); },
      sessionCheck:   function () { return sessionCheck(e); },
    };
    if (preAuth[action]) return buildResponse(preAuth[action]());

    var email = requireAuth(e);
    if (!email) return buildResponse(unauthorizedResponse());

    var authed = {
      createIR: function () {
        var p = {};
        Object.keys(params).forEach(function (k) { p[k] = params[k]; });
        try { p.files = JSON.parse(params.files || '[]'); } catch (e) { p.files = []; }
        return createIRFromApp(p, email);
      },
      saveSection: function () {
        var fields = JSON.parse(params.fields || '{}');
        var files  = JSON.parse(params.files  || '[]');
        // 'auto' when the app is saving on its own as the user types, 'close' when
        // a person is deliberately finishing a section. Anything else — an older
        // client, the Log Analyser push, the Overview — is treated as a human save,
        // so the timeline marker behaves exactly as it always did for them.
        var mode   = String(params.mode || '');
        // savedBy is the VERIFIED email from the credential — never a client value.
        return saveSection(params.irNumber, params.sectionId, fields, files, email, mode);
      },
      sendNudgeEmail:    function () { return sendNudgeEmail(params, email); },
      // I-INSPECTOR's save-failure notice. Authed, capped, admin-recipient only.
      reportInspectorAlert: function () { return reportInspectorAlert(params, email); },

      // Put ONE field back to an earlier audited value. `by` is the VERIFIED email,
      // never a client value — the audit line and the admin notice both name the
      // person the token belongs to. The labels are display strings only (the form
      // registry lives in the frontend); see noticeLabel.
      restoreField: function () {
        var labels = {};
        try { labels = JSON.parse(params.labels || '{}') || {}; } catch (e) { labels = {}; }
        return restoreField(params.irNumber, params.sectionId, params.fieldId,
                            params.value, params.expectCurrent, email, labels);
      },

      // Admin-only (each re-checks isAdminEmail — the gate here is only routing).
      createUser:        function () { return createUser(params, email); },
      // Onboard a customer: create the account, give it a company scope, and mail the
      // invitation. Admin-only, and it re-checks inside (see inviteCustomer).
      inviteCustomer:    function () { return inviteCustomer(params, email); },
      setCustomerCompany:function () { return setCustomerCompany(params, email); },
      // The portal's own writes. A customer may edit their company's addresses and
      // contacts, and rate a closed ticket; both derive the company from the SESSION.
      // The library, the CR contact and every aircraft/UIN are admin-only.
      saveCustomerProfile: function () { return saveCustomerProfile(params, email); },
      // The caller's OWN profile photo. No target is accepted from the body: the
      // session decides whose photo this is, so a token cannot overwrite a face.
      saveProfilePhoto:   function () { return saveProfilePhoto(params, email); },
      deleteProfilePhoto: function () { return deleteProfilePhoto(email); },
      submitFeedback:    function () { return submitCustomerFeedback(params, email); },
      savePortalUser:    function () { return savePortalUser(params, email); },
      signAcknowledgement:function () { return signAcknowledgement(params, email); },
      rateIR:              function () { return rateIR(params, email); },
      savePortalConfig:    function () { return savePortalConfig(params, email); },
      uploadPortalDocument:function () { return uploadPortalDocument(params, email); },
      // The Company & Contact register (v96). Admin-only, like everything else that
      // touches who may be scoped to what.
      saveCompany:       function () { return saveCompany(params, email); },
      deleteCompany:     function () { return deleteCompany(params, email); },
      // The Inspector's ledger (v14). NOT admin-only: CR decides, and the owner is
      // one CR member among the admins. Both functions re-check the rule inside.
      saveCorrection:    function () { return saveCorrection(params, email); },
      deleteCorrection:  function () { return deleteCorrection(params, email); },
      // I-PASSBOOK POSTMAN's one post (v15). CR or admin; the recipient set is decided HERE,
      // never by the client, and the two-hour gap is a Script Property so it survives
      // a redeploy. See sendPostmaster() for the three refusals.
      sendPostmaster:    function () { return sendPostmaster(params, email); },
      // The app's confirmation mail path stores the Gmail thread it created. The
      // sender supplies the ids; this endpoint never invents one.
      recordIRThread:    function () { requireAdmin(email); return recordIRConfirmationThread(params.irNumber, params.threadId, params.messageId); },
      bulkCreateUsers:   function () { return bulkCreateUsers(params, email); },
      setUserStatus:     function () { return setUserStatus(params, email); },
      listUsers:         function () { return listUsers(email); },
      saveDepartment:    function () { return saveDepartment(params, email); },
      deleteDepartment:  function () { return deleteDepartment(params, email); },
      setUserDepartments: function () { return setUserDepartments(params, email); },
      purgeUsers:        function () { return purgeUsers(params, email); },

      // Authenticated READS exposed over POST too, so the session token stays in
      // the request body instead of a query string that Apps Script writes to
      // its execution log. Same functions and ACLs as the GET map above.
      getMyAccess:    function () { return getMyAccess(email); },
      getProfilePhoto:function () { return getProfilePhoto(params.forEmail || email, email); },
      getMyCustomer:  function () { return getMyCustomer(email); },
      getCustomerPortal: function () { return getCustomerPortal(email, params.company); },
      portalUsers:    function () { return portalUsersList(email); },
      getPortalActivity: function () { return getPortalActivity(email); },
      listIRs:        function () { return listIRs(email); },
      getPassbook:    function () { return getPassbook(params.irNumber, email); },
      listIREvidence: function () { return listIREvidenceFiles(params.irNumber, email); },
      listIRLogFolders: function () { return listIRFoldersWithLogs(email, params.refresh === '1', params.irs || ''); },
      getIREvidenceFile: function () { return getIREvidenceFile(params.fileId, params.irNumber, email); },
      getIREvidenceChunk: function () { return getIREvidenceChunk(params.fileId, params.irNumber, params.offset, params.length, email); },
      getAuditLog:    function () { return getAuditLog(params.irNumber, params.limit, params.fieldId, email); },
      listIRThreads:  function () { return listIRThreads(params.irNumber, email); },
      listLegacyIRs:  function () { return listLegacyIRs(email); },
      getLegacyIR:    function () { return getLegacyIR(params.irNumber, email); },
      listTeam:       function () { return listTeam(); },
      getBackupHealth:function () { return getBackupHealth(email); },

      // Quick-unlock enrollment. Authed: the token minted here never leaves the
      // device, and the email comes from the verified session, never the body.
      deviceRegister: function () { return doDeviceRegister(params, email, params.sessionToken); },
      deviceRevoke:   function () { return doDeviceRevoke(params, email); },
    };
    result = authed[action] ? authed[action]() : unknownAction(action);
  } catch (err) {
    result = { status: 'error', message: (err && err.message) || String(err) };
  }
  return buildResponse(result);
}

// ──────────────────────────────────────────────────────────────────────────────
// SESSIONS — server-issued session tokens, so a signed-in device stays signed in
// without repeated sign-in prompts. Kept in `_store/sessions.json`.
// ──────────────────────────────────────────────────────────────────────────────
// The seven LIVE sections, letters A–G — Section A among them, as the inward
// checklist. What is deliberately NOT in this list is the OLD Section A, which
// became the Overview panel: nothing grants "edit on Section A" for it any more,
// because the panel is governed by the Triage flag instead. That panel's record
// still lives under the `sec-a` key (see OVERVIEW_KEY below) — the same id, and
// none of the same meaning.
//
// `sec-cost` was split out of `sec-d` on 2026-10-13 and is shown as Section D; the
// letters renumbered around it (inward is now A, investigation now C). The IDs are
// PERMISSION KEYS and did not move with the letters — see the ACCESS section below.
//
// `sec-h` and `sec-i` are retired; see SEC_TARGET_MAP below.
var SECTION_KEYS = ['sec-b','sec-c','sec-d','sec-cost','sec-e','sec-f','sec-g'];

// The Overview panel's record id. It keeps the original `sec-a` so the drafts and
// the audit history already keyed on it keep working untouched. It is NOT a
// section: it has no letter and no completion state, and it is never in
// SECTION_KEYS.
var OVERVIEW_KEY = 'sec-a';

// Retired section ids — ids that no longer exist as a section at all.
//
// `sec-h` (PDI) and `sec-i` (Logistics Dispatch) were merged away: their data now
// lives in `sec-f` (Quality Test Report) and `sec-g` (PDI Report/Dispatch Record).
// These ids survive ONLY so `saveSection` can name them when rejecting a client on a
// stale service worker that still holds the old shell and keeps posting them.
//
// ⚠ `sec-g` IS NOT IN THIS LIST, and it must never be added. The old `sec-g` (Flight
// Test) was merged into `sec-f`, but the id itself was REUSED for the new PDI
// Report/Dispatch Record section — so `sec-g` is simultaneously "an id whose old data
// went to sec-f" and "a live section id". This list is about ids that can no longer
// be written, and `sec-g` can. It used to be derived from a `SEC_TARGET_MAP` that
// carried the old→new merge mapping, which listed `sec-g: sec-f` for the merge's sake
// and thereby made the LIVE Section G unsavable — every PDI save was refused with
// "was merged into another section", on a section the frontend still shows and still
// offers a Save button for. The map had no other consumer once the sheet merge was
// deleted, so it is gone and this is a literal instead of a derivation.
var RETIRED_SECTION_IDS = ['sec-h', 'sec-i'];
// Verify a session token and return its email, or null when the session is
// missing, expired or revoked.
//
// NO SLIDE. The expiry is absolute and set at mint time, so a session ends one
// working day after sign-in however busy that day was. It used to slide forward on
// every use — which meant the people who used the app most were the ones whose
// sessions never expired, and the daily sign-in the OTP protects never happened.
// Removing the slide also removed the throttled write this path used to do, so a
// lookup is now a pure read.
//
// THROWS when the store cannot be read. That distinction is load-bearing: `null`
// means "this token is not valid", which the caller answers as `unauthorized` and
// the frontend TRUSTS by signing the user out. A store that cannot be read is not
// a statement about the token, so it must never be reported as one.
function lookupSession(token) {
  if (!token) return null;
  token = String(token).trim();
  if (!token) return null;

  var tokens = sessionsTokens();               // throws on a missing/malformed store
  var s = tokens[token];
  if (!s) return null;

  var exp = asDate(s.expiresAt);
  if (s.revokedAt || !exp) return null;
  // Legacy records minted with a client-selected long lifetime are capped to the
  // normal absolute working-day window from their creation time.
  var created = asDate(s.createdAt);
  if (created) {
    var capped = created.getTime() + CONFIG.SESSION_HOURS * 60 * 60 * 1000;
    if (exp.getTime() > capped) exp = new Date(capped);
  }
  if (exp.getTime() <= Date.now()) return null;

  return usersKey(s.email);
}

// Log out: revoke the handed-over session token, and retire the quick-unlock
// device that is signing out. The client includes its deviceToken when it has one;
// the server verifies the record belongs to the session's account before revoking
// it, so signing out on one device leaves another device's quick unlock alone.
// If no usable deviceToken is supplied (an older cached client), every device for
// the session account is revoked rather than leaving a bearer credential alive.
// Self-authenticating: revoking a token you already hold proves nothing else needed.
function doLogout(sessionToken, deviceToken) {
  if (!sessionToken) return { status: 'ok' };
  var token = String(sessionToken).trim();
  try {
    withRowLockOrThrow(function () {
      var store = readJsonLocked('sessions.json');
      if (!store || !store.tokens || !store.tokens[token]) return;
      var rec = store.tokens[token] || {};
      var email = usersKey(rec.email);
      if (!rec.revokedAt) {
        rec.revokedAt = Date.now();
        writeJsonLocked('sessions.json', store);
      }
      if (email) {
        var devs = readJsonLocked('devices.json');
        if (devs && devs.devices && typeof devs.devices === 'object') {
          var want = String(deviceToken || '').trim();
          var changed = false;
          var target = want ? devs.devices[want] : null;
          if (target && usersKey(target.email) === email) {
            if (!target.revokedAt) { target.revokedAt = Date.now(); changed = true; }
          } else if (revokeDevicesForIn(devs, email)) {
            changed = true;
          }
          if (changed) writeJsonLocked('devices.json', devs);
        }
      }
    });
  } catch (e) { /* non-fatal — the client clears its own copy either way */ }
  return { status: 'ok' };
}

// ──────────────────────────────────────────────────────────────────────────────
// ACCESS CONTROL — edit is the DEFAULT, and a department can take it away.
//
//   VIEW + COMMENT  — every signed-in user, on every section. Nothing to store.
//   EDIT            — every signed-in user too, until a department REVOKES it.
//
// This is the v95 inversion. Until then a department GRANTED edit on a subset of
// the sections and everybody else read. Now everyone edits everything, and the
// department grid is the OFF-SWITCH: unticking a box is how edit is withdrawn. The
// owner's reason is in docs/10 — audit plus restore already cover the risk, and the
// capability stays in hand for later.
//
// Departments are MANY-TO-MANY in both directions: a person may hold several
// departments, a department holds many people. DENY WINS — if ANY department a
// person holds revokes a section, they lose edit on it, whatever their other
// departments say. Without that rule a revoke would be inert for anyone holding a
// second department, and the owner's own use case — switch one person off, by
// putting them in a department of their own and unticking it — would not work at
// all. All of it lives in ONE file, `_store/access.json`:
//
//   {
//     "departments": { "qc": { name, active, revokes: {"sec-f": true}, triage,
//                              grants: {"sec-c": true},   ← LEGACY, read by nothing
//                              updatedAt, updatedBy } },
//     "memberships": { "angad.kumbhar@indrones.com": ["qc", "flight-test"] }
//   }
//
// `revokes` is a SEPARATE KEY from `grants`, and that is load-bearing rather than
// tidy. Two writers would otherwise reach a revoke stored inside `grants`:
// seedDepartments() deletes any section key not in its own list, and saveDepartment()
// replaces the whole record. Either would silently hand edit back. A sibling key that
// neither of them writes is out of reach of both. `grants` is now frozen history —
// written through untouched so a rollback stays possible, and read by nothing.
//
// Memberships are a LIST PER PERSON rather than an edge table, so reading one
// person's departments is one key read. That is the whole shape of the win: the
// sheet version needed a full scan of USER_DEPARTMENTS for every single access
// check, and getEffectiveAccess runs on every authenticated request.
//
// TRIAGE is a SECOND, INDEPENDENT AXIS beside the section revokes. A department
// may hold it without revoking anything — which is exactly what CR and Management
// do — and it is the ONE thing that still makes the Overview editable. It governs
// the ticket header (status, assignee, priority, category) and the Overview panel's
// two fields. It is kept OUT of BOTH maps so no code that walks either can mistake
// Triage for a section. The Overview is never revocable: it is not a SECTION_KEYS
// entry, so a department cannot take it from another.
//
// This file holds AUTHORITY, so it must never be reachable through saveSection's
// sentinel path: a sentinel irNumber skips every ACL check in saveSection, so a
// sentinel that resolved here would let any signed-in user rewrite the revoke
// matrix and hand themselves edit everywhere. It is not in SENTINEL_SECTIONS and
// must not be added there.
// ──────────────────────────────────────────────────────────────────────────────
function isAdminEmail(email) {
  email = usersKey(email);
  return CONFIG.ADMIN_EMAILS.map(function (a) { return usersKey(a); }).indexOf(email) > -1;
}

// The access store, normalised. Read-only helper: it answers {} for a store that
// is absent, because "no departments configured yet" is a real state on a fresh
// install. A malformed file still THROWS through readJson — an unreadable grant
// matrix must never read as "everyone is a plain user" silently.
//
// `customers` is the third map, and it is a GRANT rather than an identity: it
// answers "which ROWS may this account see", which is why it lives here beside the
// section grants and not in users.json. Two reasons, and the second is the load-
// bearing one. First, getEffectiveAccess already reads this file on every
// authenticated request (and readJson memoises it), so a scope here costs no extra
// Drive round trip; users.json would add ~0.37 s to every section save. Second,
// this file is the one place a grant cannot be written through saveSection's
// sentinel path — `accessStore` is reachable only through the admin actions — and
// a row grant is exactly the kind of thing that must never be self-serve.
//
// Shape: { '<lowercased email>': '<Company, exactly as the intake sheet spells it>' }
function accessStore() {
  var a = readJson('access.json');
  if (!a || typeof a !== 'object') return { departments: {}, memberships: {}, customers: {} };
  if (!a.departments || typeof a.departments !== 'object') a.departments = {};
  if (!a.memberships || typeof a.memberships !== 'object') a.memberships = {};
  if (!a.customers   || typeof a.customers   !== 'object') a.customers   = {};
  return a;
}

// The company an account is scoped to, or '' for everyone who is not a customer.
// This is the ONE reader of the `customers` map: a second copy of the lookup is how
// a scope check and a scope write come to disagree.
//
// Callers that are deciding whether to WITHHOLD data must let an unreadable
// access.json throw rather than fall back to '' — '' means "not a customer", and
// that is the answer that hands an outsider the whole repository. See listIRs,
// which is the one caller that must fail closed rather than open.
function customerCompany(email) {
  var k = usersKey(email);
  if (!k) return '';
  var c = accessStore().customers[k];
  return String(c == null ? '' : c).trim();
}

// Company names are typed by customers into a Google Form, so the same company
// arrives as "Tata Power", "TATA POWER " and "tata  power". The comparison is
// therefore normalised on BOTH sides — the stored scope and the sheet cell — and
// never by rewriting what is stored, so the admin can still see and correct the
// exact string they picked.
//
// Named separately because the register needs the KEY on its own: looking a company
// up in `companies.json` is "does any of this record's spellings normalise to the
// same string", which is the same question with the second value already in hand.
function sameCompanyKey(s) {
  return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
}
function sameCompany(a, b) {
  var fa = sameCompanyKey(a);
  return fa !== '' && fa === sameCompanyKey(b);
}

// ── THE COMPANY REGISTER (`_store/companies.json`) ────────────────────────────
// One record per OUTSIDE organisation, and the source of truth for who a customer
// can be scoped to:
//
//   { "companies": { "<key>": {
//       name:    "Acme Survey Pvt Ltd",          // canonical, and all the UI shows
//       email, phone, address, city, state, pincode,
//       sheets:  ["Acme Survey", "ACME SURVEY"],  // every intake spelling meaning this company
//       contacts:[{ id, name, email, phone, active }],
//       notes, updatedAt, updatedBy } } }
//
// WHY `sheets` IS THE WHOLE POINT OF THE FILE. The register is corrected by a human;
// the intake column is free text a CUSTOMER typed, and correcting a name here does
// not — and must not — rewrite anybody's ticket. If scoping compared against the
// canonical name alone, renaming a company would silently empty the portal of every
// customer already scoped to the old spelling. `sheets` is what holds the two
// together, and `companySheetNames()` below is its ONE reader.
//
// The key is a slug of the name, so it is stable across a rename and a record can be
// found by URL-ish string. Creating a second company whose slug is taken is REFUSED
// rather than silently merged — see saveCompany.
//
// This file holds no authority of its own: it says which spellings are the same
// company, and `access.json` still says who may see what. It is deliberately NOT in
// SENTINEL_SECTIONS for the same reason access.json is not — a sentinel that resolved
// here would let any signed-in user rewrite the register through saveSection.
function companiesStore() {
  var c = readJson('companies.json');
  if (!c || typeof c !== 'object') return { companies: {} };
  if (!c.companies || typeof c.companies !== 'object') c.companies = {};
  return c;
}

function companyKeyFromName(name) {
  return sameCompanyKey(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

// Every spelling the intake sheet might carry for the company an account is scoped
// to — the canonical name AND every alias — as the comparison set for `customerIRS`
// and `filterGridToCompany`.
//
// A name the register has never heard of returns itself. That is not a fallback, it
// is the state every company is in until somebody registers it: a company that exists
// only on a ticket must go on working exactly as it did before this file existed, or
// shipping the register would break portals it is meant to tidy.
function companySheetNames(scopeName) {
  var want = sameCompanyKey(scopeName);
  if (!want) return [];
  var map = companiesStore().companies;
  var keys = Object.keys(map);
  for (var i = 0; i < keys.length; i++) {
    var c = map[keys[i]] || {};
    var names = [c.name || ''].concat(c.sheets instanceof Array ? c.sheets : []);
    var hit = false;
    for (var j = 0; j < names.length && !hit; j++) hit = sameCompanyKey(names[j]) === want;
    if (!hit) continue;
    var out = [];
    names.forEach(function (n) {
      var s = String(n == null ? '' : n).trim();
      if (s && out.indexOf(s) < 0) out.push(s);
    });
    return out;
  }
  return [String(scopeName == null ? '' : scopeName).trim()];
}

// The set form of sameCompany(), for the two callers that now match a sheet cell
// against a company's whole alias list rather than one string.
function matchesAnyCompany(cell, names) {
  for (var i = 0; i < names.length; i++) if (sameCompany(cell, names[i])) return true;
  return false;
}

// The names that are NOT a company, whatever the form's dropdown offered. Skipped by
// the seed and by the "not yet in the register" list, because offering "NA" as an
// organisation to scope somebody to is exactly the mess the register exists to clear.
// Placeholder tokens only — never a real organisation, so this list can be shared.
var COMPANY_PLACEHOLDERS = ['na', 'n/a', 'nil', 'none', 'no', '-', '--', 'test', 'testing', 'x'];
function isCompanyPlaceholder(name) {
  var k = sameCompanyKey(name);
  return !k || COMPANY_PLACEHOLDERS.indexOf(k) > -1;
}

// "Flight Test" -> "flight-test". Stable keys mean renaming a department in the UI
// never orphans the people mapped to it.
function deptKeyFromName(name) {
  return String(name || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Every department key a person holds (whether or not the department is active).
function getUserDepartments(email) {
  var k = usersKey(email);
  var m = accessStore().memberships[k];
  if (!(m instanceof Array)) return [];
  var out = [];
  m.forEach(function (x) {
    var key = String(x || '').trim();
    if (key && out.indexOf(key) < 0) out.push(key);
  });
  return out;
}

// What a person's departments take AWAY, on BOTH axes.
//
// Returned together rather than from two functions because they come from the same
// departments and the same memberships: asking two questions about one record
// invites the two answers to disagree.
//
//   revokes { 'sec-f': ['Production', …] } — edit is OFF on these sections. The
//                                            department NAMES ride along so the
//                                            affected person can be told WHO switched
//                                            it off; they are explanatory and gate
//                                            nothing — `getEffectiveAccess` reads the
//                                            section as 'view' and that is the answer.
//   triage  true                           — this person may edit the ticket header
//                                            and the Overview panel
//
// DENY WINS: a section lands here if ANY held department revokes it, whatever the
// person's other departments say. Nothing in this file can grant a section back, so
// there is no union to compute — only a set to union.
//
// Deactivated departments do nothing on either axis, which is how a department is
// retired without deleting its history.
//
// `grants` is deliberately NOT returned. It is frozen legacy data now, and returning
// it would invite the truthiness read that used to live here to come back.
function departmentCapabilities(email) {
  var out = { revokes: {}, triage: false };
  var keys = getUserDepartments(email);
  if (!keys.length) return out;          // short-circuit: no departments, no 2nd read
  var depts = accessStore().departments;
  keys.forEach(function (k) {
    var d = depts[k];
    if (!d) return;                      // a membership naming a department that is gone
    if (String(d.active === undefined ? 'yes' : d.active).trim().toLowerCase() === 'no') return;
    var r = d.revokes || {};
    var label = String(d.name || k);
    SECTION_KEYS.forEach(function (s) {
      if (!r[s]) return;
      if (!out.revokes[s]) out.revokes[s] = [];
      // One department naming a section twice is one line in the note, not two.
      if (out.revokes[s].indexOf(label) < 0) out.revokes[s].push(label);
    });
    if (d.triage) out.triage = true;
  });
  return out;
}

// Resolve a user's role + per-section permissions + Triage. There is no 'none' any
// more: view+comment is universal, so the only questions this answers are which
// sections are still editable and whether the holder may triage.
//
// EDIT IS THE DEFAULT and a revoke is what removes it — the v95 inversion. The map
// below is therefore still BUILT as 'view' and then RAISED to 'edit' for every section
// no held department has switched off. The 'view' default is not a leftover: it is
// built BEFORE the department read so that a throw inside that read still leaves a
// usable, minimum-privilege profile. That ordering matters more now than it did when
// 'view' was the answer for everyone anyway — today a fallback that guessed 'edit'
// would turn "access.json is unreadable" into "the whole company may write", for the
// duration of the outage.
//
// A CUSTOMER is the one exception, and it is a different KIND of answer: they are
// scoped to rows, so every section key comes back 'none' and the existing canView()
// seam in getPassbook does the withholding with no new filter code. They are NOT
// covered by edit-for-everyone — "all users" in that rule means staff, not clients.
// Admin is tested FIRST — an admin is never also a customer, so a stale row in the
// customers map cannot quietly narrow the owner's own view of the repository.
function getEffectiveAccess(email) {
  email = (email || '').toLowerCase().trim();
  if (isAdminEmail(email)) {
    var all = {};
    SECTION_KEYS.forEach(function (s) { all[s] = 'edit'; });
    // The Overview is not a section, but it IS a gated record, so it gets a
    // permission key like any other. Without it, getPassbook's canView() filter
    // would drop the `sec-a` row for every non-admin — see getPassbook.
    all[OVERVIEW_KEY] = 'edit';
    return { role: 'admin', permissions: all, departments: [], triage: true,
             customerOf: '', revokedBy: {} };
  }

  // A customer's scope is read BEFORE the section map is built, because it changes
  // what that map is allowed to say. This read is deliberately NOT inside the
  // try/catch below: a customer must never be granted view because the scope lookup
  // failed. It cannot fail open either — accessStore() throws on a malformed file,
  // and that throw leaves this function rather than resolving to ''.
  var company = customerCompany(email);
  if (company) {
    var none = {};
    SECTION_KEYS.forEach(function (s) { none[s] = 'none'; });
    // The Overview stays readable: it is the record of the customer's OWN report and
    // of the work done on it, which is the whole promise the portal makes. It is
    // read-only for them — no Triage — so the two inputs it carries are disabled by
    // the same canEdit seam every other field uses.
    none[OVERVIEW_KEY] = 'view';
    return { role: 'customer', permissions: none, departments: [], triage: false,
             customerOf: company, revokedBy: {} };
  }

  // Default: view + comment everywhere, then EDIT on every section no department has
  // switched off. Built BEFORE the department read so that any failure below still
  // leaves a usable, minimum-privilege profile — the catch fails open on reads and
  // closed on writes, never to locked-out. `triage` is set early for the same reason:
  // a throw must not leave it undefined-but-true.
  var perms = {};
  SECTION_KEYS.forEach(function (s) { perms[s] = 'view'; });
  perms[OVERVIEW_KEY] = 'view';
  var depts = [];
  var triage = false;
  var revokedBy = {};
  try {
    depts = getUserDepartments(email);
    var caps = departmentCapabilities(email);
    SECTION_KEYS.forEach(function (s) {
      // A revoke leaves the key at 'view' — the section stays VISIBLE and commentable
      // and the pane keeps its tab. That is the difference between taking edit away
      // and taking the section away, and it is why getPassbook's canView() filter
      // needs no change: 'view' is still viewable.
      if (caps.revokes[s]) { revokedBy[s] = caps.revokes[s]; return; }
      perms[s] = 'edit';
    });
    triage = caps.triage === true;
  } catch (e) { /* keep view-only, no triage, no attribution */ }
  // Triage also turns the Overview's two inputs editable, through the SAME
  // canEdit() seam every section uses — so the frontend needs no special case.
  // The Overview is NEVER revoked: it is not in SECTION_KEYS, so neither the write
  // end nor the read end of the revoke map can name it.
  if (triage) perms[OVERVIEW_KEY] = 'edit';
  return { role: 'user', permissions: perms, departments: depts, triage: triage,
           customerOf: '', revokedBy: revokedBy };
}

// Refuse a customer at a door that is staff-only. Named rather than inlined so the
// reason is written once: these endpoints have no per-record ACL, so the ONLY thing
// standing between an outsider's token and another customer's data is this check.
function refuseCustomer(access, what) {
  if (access && access.role === 'customer')
    throw new Error('Forbidden: your account does not have access to ' + what + '.');
}

// Comment now comes WITH view — the owner's rule is "view and comment are for
// everyone". Kept as named helpers because they are the semantic seam the call
// sites below are written against.
function canView(perms, sec)    { var v = perms && perms[sec]; return v === 'view' || v === 'comment' || v === 'edit'; }
function canComment(perms, sec) { var v = perms && perms[sec]; return v === 'view' || v === 'comment' || v === 'edit'; }
function canEdit(perms, sec)    { return !!(perms && perms[sec] === 'edit'); }

// GET getMyAccess — the caller's own role/permissions. Drives the frontend's
// per-section save-button gating. Valid for every signed-in user.
function getMyAccess(email) {
  email = usersKey(email);
  var access = getEffectiveAccess(email);
  return {
    status: 'ok',
    role: access.role,
    permissions: access.permissions,
    departments: access.departments,
    triage: access.triage === true,
    // Which departments switched edit OFF on which sections — `{ 'sec-f': ['Production'] }`.
    // EXPLANATORY ONLY: the gate is `permissions`, and a section a revoke touched comes
    // back 'view' in there. This exists so the affected person can be told who did it
    // and, more to the point, be told ANYTHING — an admin bypasses canEdit entirely, so
    // the admin who set the switch can never see the pane it changed. Absent for an
    // admin and for a customer, both of whom have no revokes to report.
    revokedBy: access.revokedBy || {},
    // '' for everyone who is not a customer. The portal reads this to decide it is
    // talking to the right backend at all — see the v8 note on API_VERSION.
    customerOf: access.customerOf || '',
    apiVersion: CONFIG.API_VERSION
  };
}

// ──────────────────────────────────────────────────────────────────────────────
// PROFILE PHOTOS
// ──────────────────────────────────────────────────────────────────────────────
// The uploaded avatar lives in `_store/profile-photos/<sha256(email)>.jpg`, a
// PRIVATE folder, and is served only through this backend. Nothing is shared:
// a public Drive link would hand a customer an employee's face, which is the one
// rule the photo feature exists to enforce.
//
// WHO MAY SEE WHAT (owner, 2026-12-05):
//   · an employee's photo — any signed-in employee, never a customer;
//   · a customer's photo — that customer (and their own company's users) and staff;
//   · customer.relations@indrones.com is a LOGO, not a face, for everyone.
var PROFILE_PHOTO_FOLDER = 'profile-photos';
var PROFILE_PHOTO_MAX_BYTES = 700 * 1024;
var PROFILE_LOGO_EMAIL = 'customer.relations@indrones.com';

function profilePhotoHash(email) {
  var key = usersKey(email) || String(email || '').toLowerCase();
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key);
  return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function profilePhotoFolder(create) {
  try { return getStoreSubfolder(PROFILE_PHOTO_FOLDER, !!create); }
  catch (e) { return null; }
}

// Photos are stored as TEXT (a small JSON envelope) rather than binary. That is
// deliberate: an update becomes `setContent`, with no delete-and-recreate, so the
// backend's "nothing erases a file" rule stays true. Empty content is a removed
// photo, not a missing one.
function profilePhotoFile(email, create) {
  var folder = profilePhotoFolder(create);
  if (!folder) return null;
  var it = folder.getFilesByName(profilePhotoHash(email) + '.txt');
  return it.hasNext() ? it.next() : null;
}

function profilePhotoData(email) {
  var file = profilePhotoFile(email, false);
  if (!file) return null;
  var text = '';
  try { text = String(file.getBlob().getDataAsString() || ''); }
  catch (e) { return null; }
  if (!text) return null;
  var rec = null;
  try { rec = JSON.parse(text); } catch (e) { return null; }
  if (!rec || !rec.b64) return null;
  var mime = rec.mime === 'image/png' ? 'image/png' : 'image/jpeg';
  var updated = 0;
  try { updated = file.getLastUpdated().getTime(); } catch (e) { updated = 0; }
  return { mime: mime, base64: String(rec.b64), updatedAt: updated };
}

// GET getProfilePhoto — the photo one signed-in user may see. A customer asking
// for an employee gets nothing, not an error: the avatar falls back to initials.
function getProfilePhoto(targetEmail, authEmail) {
  targetEmail = usersKey(targetEmail || authEmail);
  authEmail = usersKey(authEmail);
  if (!validEmail(targetEmail)) return { status: 'ok', photo: '', hasPhoto: false, apiVersion: CONFIG.API_VERSION };

  // The shared support identity is a LOGO for every viewer, including customers.
  if (targetEmail === PROFILE_LOGO_EMAIL) {
    return { status: 'ok', photo: '', hasPhoto: false, logo: true, apiVersion: CONFIG.API_VERSION };
  }

  var requester = getEffectiveAccess(authEmail);
  var allowed = targetEmail === authEmail || requester.role !== 'customer';
  if (!allowed) {
    // A customer may see another user of THEIR OWN company, never another company.
    var targetCompany = '';
    try { targetCompany = customerCompany(targetEmail) || ''; } catch (e) { targetCompany = ''; }
    allowed = !!targetCompany && targetCompany === requester.customerOf;
  }
  if (!allowed) return { status: 'ok', photo: '', hasPhoto: false, hidden: true, apiVersion: CONFIG.API_VERSION };

  var got = profilePhotoData(targetEmail);
  if (!got) return { status: 'ok', photo: '', hasPhoto: false, apiVersion: CONFIG.API_VERSION };
  return {
    status: 'ok',
    photo: 'data:' + got.mime + ';base64,' + got.base64,
    hasPhoto: true,
    updatedAt: got.updatedAt,
    apiVersion: CONFIG.API_VERSION
  };
}

// POST saveProfilePhoto — the session's OWN photo, never a target from the body.
function saveProfilePhoto(params, authEmail) {
  authEmail = usersKey(authEmail);
  // The shared support identity is the company logo; it cannot be replaced with a
  // person's face, for staff or for customers.
  if (authEmail === PROFILE_LOGO_EMAIL) {
    return { status: 'error', message: 'This account uses the Indrones logo.' };
  }
  var raw = String((params && params.photo) || '');
  var m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/.exec(raw);
  if (!m) return { status: 'error', message: 'Choose a JPEG or PNG photo.' };
  var mime = m[1], b64 = m[2].replace(/\s+/g, '');
  var bytes;
  try { bytes = Utilities.base64Decode(b64); }
  catch (e) { return { status: 'error', message: 'That photo could not be read. Choose another.' }; }
  if (!bytes || !bytes.length) return { status: 'error', message: 'That photo is empty. Choose another.' };
  if (bytes.length > PROFILE_PHOTO_MAX_BYTES) {
    return { status: 'error', message: 'That photo is too large. Choose a smaller one.' };
  }
  // Apps Script's decoded bytes are SIGNED (-128..127), so 0xFF arrives as -1.
  // Comparing the raw value to 0xFF rejected every real JPEG. Mask to unsigned.
  var isJpeg = (bytes[0] & 255) === 0xFF && (bytes[1] & 255) === 0xD8 && (bytes[2] & 255) === 0xFF;
  var isPng  = (bytes[0] & 255) === 0x89 && (bytes[1] & 255) === 0x50 &&
               (bytes[2] & 255) === 0x4E && (bytes[3] & 255) === 0x47;
  if (mime === 'image/jpeg' && !isJpeg) {
    return { status: 'error', message: 'That image could not be read as a JPEG. Please choose another photo.' };
  }
  if (mime === 'image/png' && !isPng) {
    return { status: 'error', message: 'That image could not be read as a PNG. Please choose another photo.' };
  }

  var folder = profilePhotoFolder(true);
  if (!folder) return { status: 'error', message: 'The photo store is not available.' };
  var name = profilePhotoHash(authEmail) + '.txt';
  var body = JSON.stringify({ mime: mime, b64: b64, at: Date.now() });
  var file = profilePhotoFile(authEmail, false);
  if (file) file.setContent(body);
  else file = folder.createFile(name, body, MimeType.PLAIN_TEXT);
  var updated = 0;
  try { updated = file.getLastUpdated().getTime(); } catch (e) { updated = Date.now(); }
  return {
    status: 'ok',
    photo: 'data:' + mime + ';base64,' + b64,
    hasPhoto: true,
    updatedAt: updated,
    apiVersion: CONFIG.API_VERSION
  };
}

// Removing a photo writes an EMPTY file. Nothing is trashed: empty is read as
// "there is no photo", which is what the avatar falls back from.
function deleteProfilePhoto(authEmail) {
  authEmail = usersKey(authEmail);
  var file = profilePhotoFile(authEmail, false);
  if (file) file.setContent('');
  return { status: 'ok', removed: file ? 1 : 0, apiVersion: CONFIG.API_VERSION };
}

// ──────────────────────────────────────────────────────────────────────────────
// ADMIN ACTIONS — provisioning, departments, and the reset
// ──────────────────────────────────────────────────────────────────────────────
function requireAdmin(authEmail) {
  if (!isAdminEmail(authEmail)) throw new Error('Forbidden: admins only.');
}
function validEmail(email) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || '').trim());
}

// The team roster, for the Allot panel's "Assigned to" picker.
//
// Deliberately NOT listUsers. That action is requireAdmin because it carries the
// whole permission matrix and account state; the people who allot
// tickets are ordinary CR accounts, so the picker needed a read they are allowed to
// make. This one answers with TWO fields per person — a name and a mailbox — which is
// the whole of what an assignee picker needs, and it is safe for exactly that reason.
//
// Two exclusions, and neither is cosmetic:
//   · a DISABLED account is not offered, because assigning a ticket to somebody who
//     cannot sign in sends a notification nobody can act on;
//   · a CUSTOMER account is not offered, because a customer is not a colleague —
//     assigning one would mail a client a notification about somebody else's repair,
//     and a customer's token cannot read the ticket anyway.
//
// The caller's own address is included: allotting yourself a ticket is ordinary.
function listTeam() {
  var usersStore = allUsers();
  var store = accessStore();
  var team = [];
  Object.keys(usersStore).forEach(function (email) {
    var u = usersStore[email] || {};
    if (String(userField(u, 'status') || 'active').toLowerCase() === 'disabled') return;
    if (store.customers && store.customers[email]) return;
    var name = userField(u, 'name');
    team.push({ email: email, name: name || email });
  });
  team.sort(function (a, b) {
    var an = a.name.toLowerCase(), bn = b.name.toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.email < b.email ? -1 : (a.email > b.email ? 1 : 0);
  });
  return { status: 'ok', team: team, apiVersion: CONFIG.API_VERSION };
}

// GET/POST listUsers (admin) — everything the three admin tabs need, in one call.
function listUsers(authEmail) {
  requireAdmin(authEmail);
  var usersStore = allUsers();
  // Read before the loop, not after: the loop needs `customers` to label each account
  // with its scope, and `var` hoisting would otherwise make that read an undefined
  // rather than a late value. readJson memoises, so the later use costs nothing.
  var store  = accessStore();
  var users = [];
  Object.keys(usersStore).forEach(function (email) {
    var u = usersStore[email] || {};
    var access = getEffectiveAccess(email);
    var created = asDate(u.createdAt);
    var saw     = asDate(u.lastLoginAt);
    users.push({
      email: email,
      name: userField(u, 'name'),
      status: userField(u, 'status') || 'active',
      createdAt: created ? Utilities.formatDate(created, 'Asia/Kolkata', 'dd-MMM-yyyy') : '',
      lastLoginAt: saw ? Utilities.formatDate(saw, 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm') : '',
      // The build this account last signed in with. '' means "never reported" —
      // either an account that has not signed in since the field existed, or a
      // device whose cached app.js predates it. Both are shown as-is rather than
      // guessed at. No extra Drive read: users.json was already read above.
      appVersion: userField(u, 'appVersion'),
      isAdmin: isAdminEmail(email),
      departments: access.departments,
      permissions: access.permissions,
      // '' for staff, the company name for a customer account. Read off the map
      // rather than off `access` so the User Access pane can show and manage a scope
      // that getEffectiveAccess has already turned into a permission set — the scope
      // IS the raw grant, and it is the thing an admin edits.
      customerOf: String(store.customers ? (store.customers[email] || '') : '')
    });
  });
  users.sort(function (a, b) { return a.email < b.email ? -1 : (a.email > b.email ? 1 : 0); });

  // Member counts, so the Departments tab can show who a change would affect.
  var counts = {};
  Object.keys(store.memberships).forEach(function (e2) {
    var list = store.memberships[e2];
    if (!(list instanceof Array)) return;
    list.forEach(function (dk) { counts[String(dk).trim()] = (counts[String(dk).trim()] || 0) + 1; });
  });

  var departments = Object.keys(store.departments).map(function (key) {
    var d = store.departments[key] || {};
    // A FULL boolean map over SECTION_KEYS, exactly as `grants` used to be, so the
    // grid can read one cell per section without caring whether the key is absent.
    // `true` means the department has switched that section OFF.
    var revokes = {};
    SECTION_KEYS.forEach(function (s) { revokes[s] = !!(d.revokes && d.revokes[s]); });
    return {
      key: key,
      name: String(d.name || key),
      active: String(d.active === undefined ? 'yes' : d.active).toLowerCase() !== 'no',
      revokes: revokes,
      // The second axis on the same record. Kept OUT of both maps so no code that
      // walks either can mistake Triage for a section.
      triage: !!d.triage,
      members: counts[key] || 0
    };
  });
  // Deliberately NOT sorted. A JS object keeps string keys in insertion order, so
  // this comes back in the order the departments were created — which is the order
  // the Departments tab has always shown them in.

  // The company register, carried on THIS call rather than behind its own action, and
  // deliberately: the Customers tab is the only screen that reads it, that screen already
  // loads with `listUsers`, and a second action would be a second answer to "which
  // companies exist" that could disagree with this one. One read, one pane, one answer.
  //
  // Shaped for the panel and nothing else — the alias list and the contacts come whole
  // because the panel edits them whole, and `scopeCount` is precomputed here because the
  // panel cannot count scopes without re-deriving the alias match, which is exactly the
  // second implementation of companySheetNames this comment is trying to avoid.
  var companiesStoreNow = companiesStore();
  var companies = Object.keys(companiesStoreNow.companies).map(function (key) {
    var c = companiesStoreNow.companies[key] || {};
    var names = [c.name || ''].concat(c.sheets instanceof Array ? c.sheets : []);
    var scopes = 0;
    Object.keys(store.customers).forEach(function (e2) {
      if (matchesAnyCompany(store.customers[e2], names)) scopes++;
    });
    return {
      key: key,
      name: String(c.name || key),
      email: String(c.email || ''), phone: String(c.phone || ''),
      address: String(c.address || ''), city: String(c.city || ''),
      state: String(c.state || ''), pincode: String(c.pincode || ''),
      notes: String(c.notes || ''),
      sheets: (c.sheets instanceof Array ? c.sheets : []).map(function (s) { return String(s); }),
      contacts: (c.contacts instanceof Array ? c.contacts : []).map(function (ct) {
        return { id: String(ct.id || ''), name: String(ct.name || ''), email: String(ct.email || ''),
                 phone: String(ct.phone || ''), active: ct.active !== false };
      }),
      scopeCount: scopes,
      updatedAt: String(c.updatedAt || '')
    };
  });
  companies.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });

  return { status: 'ok', users: users, departments: departments, companies: companies,
           apiVersion: CONFIG.API_VERSION };
}

// ──────────────────────────────────────────────────────────────────────────────
// THE CUSTOMER DOOR — onboarding, and the portal's own boot call
// ──────────────────────────────────────────────────────────────────────────────
// A customer account is an email address outside indrones.com, created by an admin
// when a unit is handed over, and scoped to one COMPANY. See accessStore() for why the
// scope lives in access.json and getEffectiveAccess() for what it turns into.
//
// Nothing here is a new door. The invitation deliberately reuses the ordinary
// passwordless machinery the app already has, because every alternative is a second
// copy of a tested security path: the account is created exactly as a staff account is
// (createUserRow, passwordless), and the invitation carries a one-time sign-in code.
// So the only mail that ever reaches a customer is mail Indrones chose to send, no
// password ever travels, and they sign in with their email and a 6-digit code. If the
// code has expired by the time they read the mail, the portal's own sign-in door is
// the same machinery again.

// Where the portal lives. Built from CONFIG.APP_URL and nothing else — the same rule
// irDeepLink follows, and for the same reason: a URL that arrives in a request body is
// a URL an attacker chose, and this one goes into an email signed by Indrones.
//
// It is the app's ROOT, not customer.html. Since v112 a customer signs in at the app's
// own address and the portal opens there; customer.html still resolves (it is a thin
// loader), but an invitation should carry the address the owner actually wants shared.
function customerPortalUrl() {
  var base = String(CONFIG.APP_URL || '');
  if (!base) return '';
  return base.replace(/[^/]*$/, '') + 'customer.html';
}

// The portal's boot call: "who am I, and what am I scoped to". Available to any
// signed-in account, because a staff member opening the portal should get a plain
// answer rather than an error — they are told their scope is empty and sent on.
function getMyCustomer(authEmail) {
  var email   = usersKey(authEmail);
  var company = customerCompany(email);
  var u = null;
  try { u = findUser(email); } catch (e) { u = null; }
  return {
    status:     'ok',
    email:      email,
    customerOf: company,
    name:       u ? userField(u, 'name') : '',
    portalUrl:  customerPortalUrl(),
    apiVersion: CONFIG.API_VERSION
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// THE CUSTOMER PORTAL (v20) — the store, the profile, the library, the rating.
//
// `backend.gs` IS IN A PUBLIC REPOSITORY, so nothing about a real person may live in
// this file: the CR representative's name, address and number are DATA, held in
// `_store/portal.json` and editable from the Setup pane. The only names written here
// are product names, which are on the public site anyway.
//
// ONE STORE FILE, because every read here is paid for by a customer on a phone: the
// Drive store costs ~0.37 s per operation, and a portal that takes six reads to paint
// a tile row is a portal that feels broken. `portal.json`:
//
//   { "cr": { name, email, whatsapp },            // the CR person, for every customer
//     "library": [ { sku, label, url, kind } ],   // shared documents and videos
//     "companies": { "<sameCompanyKey(name)>": {
//         addresses: [ { label, text } ],
//         contacts:  [ { name, role, phone, email } ],
//         fleet:     [ { sn, model, uin, cert } ] } } }
//
// `companies` is keyed by the NORMALISED company name, exactly as the register is, so
// "Acme Survey" and "ACME SURVEY " are one profile — the same rule that decides which
// tickets a customer may see.
// ══════════════════════════════════════════════════════════════════════════════
var PORTAL_STORE_FILE = 'portal.json';

// The two SKUs that carry a DGCA type certificate today (owner, 2026-10-22). A UIN is
// per AIRCRAFT, not per model, so the certificate itself is entered against the serial
// — this list only decides which models are even offered the row.
var PORTAL_CERTIFIED_SKUS = ['SIGMA25G', 'SIGMA100'];

// One shape for all three lists. Every value is a string, trimmed, capped, and every
// row with nothing in it is DROPPED rather than stored as a blank — an empty row in a
// store is indistinguishable from a row the customer deleted.
function portalCleanList(raw, fields, maxRows, maxLen) {
  var out = [];
  if (!(raw instanceof Array)) return out;
  raw.slice(0, maxRows).forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    var one = {}, any = false;
    fields.forEach(function (f) {
      var v = String(r[f] == null ? '' : r[f]).trim().slice(0, maxLen);
      one[f] = v;
      if (v) any = true;
    });
    if (any) out.push(one);
  });
  return out;
}

function portalRead() {
  var st = readJson(PORTAL_STORE_FILE);
  return (st && typeof st === 'object') ? st : {};
}

function portalProfileFor(company) {
  var all = portalRead().companies;
  var k = sameCompanyKey(company);
  var p = (k && all && all[k]) ? all[k] : {};
  if (!p || !Object.keys(p).length) {
    // A renamed company keeps its old name as an alias, and older portal.json
    // records can still sit under that old spelling. Resolve through the
    // register's canonical names/aliases so those records never look orphaned.
    try {
      var names = companySheetNames(company);
      for (var i = 0; i < names.length; i++) {
        var kk = sameCompanyKey(names[i]);
        if (kk && all && all[kk]) { p = all[kk]; break; }
      }
    } catch (e) { /* register unavailable: keep the direct lookup */ }
  }
  var d = (p.details && typeof p.details === 'object') ? p.details : {};
  var acks = (p.acknowledgements instanceof Array ? p.acknowledgements : []).map(function (a) {
    return { id: String(a.id || ''), title: String(a.title || 'Acknowledgement'),
      url: /^https?:\/\//i.test(String(a.url || '')) ? String(a.url) : '',
      serial: String(a.serial || ''), signedAt: String(a.signedAt || ''),
      signedBy: String(a.signedBy || ''), signerName: String(a.signerName || ''),
      signedUrl: /^https?:\/\//i.test(String(a.signedUrl || '')) ? String(a.signedUrl) : '' };
  });
  return {
    acknowledgements: acks,
    details: {
      companyName:       String(d.companyName || '').slice(0, 160),
      gst:               String(d.gst || '').slice(0, 40),
      egcaId:            String(d.egcaId || '').slice(0, 60),
    registeredAddress: String(d.registeredAddress || '').slice(0, 240),
    additionalAddress: String(d.additionalAddress || '').slice(0, 240),
    additionalAddresses: (d.additionalAddresses instanceof Array ? d.additionalAddresses : [])
      .map(function (x) { return String(x || '').trim().slice(0, 240); })
      .filter(Boolean).slice(0, 6),
    contactPhone:      String(d.contactPhone || '').slice(0, 40),
    contactEmail:      String(d.contactEmail || '').slice(0, 160)
  },
    addresses: portalCleanList(p.addresses, ['label', 'text'], 8, 200),
    contacts:  portalCleanList(p.contacts, ['name', 'role', 'phone', 'email'], 8, 140),
    // Forty is a fleet, not a customer's whole history; an aircraft that has gone is
    // removed from this list, and its tickets stay readable regardless.
    fleet:     portalCleanList(p.fleet, ['sn', 'model', 'uin', 'cert'], 40, 400)
  };
}

function portalLibraryArray() {
  var st = portalRead();
  var out = [];
  (st.library instanceof Array ? st.library : []).slice(0, 120).forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    var label = String(r.label || '').trim().slice(0, 160);
    var url   = String(r.url || '').trim().slice(0, 400);
    if (!label && !url) return;
    // A stored link is only ever rendered as an href when it is http(s). Anything else
    // — a bare id, a `javascript:` string — is shown as text and never made clickable.
    if (url && !/^https?:\/\//i.test(url)) url = '';
    out.push({
      sku:      String(r.sku || '').trim().slice(0, 40),
      label:    label,
      category: String(r.category || '').trim().slice(0, 80),
      url:      url,
      kind:     String(r.kind || '').trim().toLowerCase() === 'video' ? 'video' : 'doc'
    });
  });
  return out;
}

// ── CUSTOMER USER ACCESS ─────────────────────────────────────────────────────
// The company's official customer account is the oldest scoped account. It is the
// permanent admin identity; the portal can edit its display details but never its
// email or active state. Every other customer user is self-managed immediately.
function portalOfficialEmailIn(users, customers, company) {
  var map = users || {}, cmap = customers || {};
  var best = '', bestMs = Infinity;
  Object.keys(map).forEach(function (email) {
    if (!sameCompany(cmap[email], company)) return;
    var u = map[email] || {};
    var ms = Number(u.createdAt || 0) || Infinity;
    if (!best || ms < bestMs) { best = email; bestMs = ms; }
  });
  return best;
}
function portalOfficialEmail(company) {
  return portalOfficialEmailIn(allUsers(), accessStore().customers, company);
}

// The caller's customer scope, re-derived from fresh store reads INSIDE the
// savePortalUser lock. The outer customerCompany() read only routes the request;
// an admin reassignment or disable that lands while this request waits must win.
function lockedPortalCompany(acc, users, actor) {
  var company = String((acc && acc.customers && acc.customers[actor]) || '').trim();
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  var rec = users && users[actor];
  if (!rec || String(userField(rec, 'status') || 'active').toLowerCase() === 'disabled') {
    throw new Error('Forbidden: this account is not active.');
  }
  return company;
}

function portalUsersList(authEmail) {
  var company = customerCompany(authEmail);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  var official = portalOfficialEmail(company);
  var users = allUsers();
  var out = [];
  Object.keys(users).sort().forEach(function (email) {
    if (!sameCompany(customerCompany(email), company)) return;
    var u = users[email] || {};
    out.push({
      email: email,
      name: userField(u, 'name'),
      phone: userField(u, 'phone'),
      status: String(userField(u, 'status') || 'active').toLowerCase() === 'disabled' ? 'inactive' : 'active',
      official: email === official
    });
  });
  return { status: 'ok', company: company, officialEmail: official, users: out };
}

function appendPortalNotice(company, actor, message) {
  var recipients = postmasterRecipients ? postmasterRecipients() : [];
  if (!recipients.length) return;
  return withRowLockOrThrow(function () {
    var file = sentinelStoreFile('__NUDGES__');
    var store = readJsonLocked(file) || {};
    var keyed = (store.all && typeof store.all === 'object') ? store.all : {};
    var items = (keyed.items instanceof Array) ? keyed.items : [];
    items.push({
      id: 'portal-' + Utilities.getUuid(), irNumber: '', scope: 'portal',
      sectionId: '', fieldId: '', sectionLabel: 'Customer portal', fieldLabel: 'User access',
      from: actor, fromName: actor, to: recipients.join(','), mentions: recipients,
      message: company + ': ' + message, createdAt: Date.now(), readBy: [], status: 'open',
      resolvedAt: null, resolvedBy: null
    });
    keyed.items = items; store.all = keyed; writeJsonLocked(file, store);
  });
}

function savePortalUser(params, authEmail) {
  var actor = usersKey(authEmail);
  // Outer gate only routes the request; every write below re-reads access.json
  // and users.json INSIDE the lock before deciding anything.
  var company = customerCompany(actor);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  var action = String(params.action || 'update').toLowerCase();
  var target = usersKey(params.email);
  var name = String(params.name || '').trim().slice(0, 120);
  var phone = String(params.phone || '').trim().slice(0, 40);
  var statusRaw = String(params.status || '').trim().toLowerCase();
  var notice = '';

  if (action === 'add') {
    if (!validEmail(target)) return { status: 'error', message: 'Enter a valid email address.' };
    if (findUser(target)) return { status: 'error', message: 'An account already exists for ' + target + '.' };
    // Account creation sends invitation mail from the shared quota, so cap it per
    // customer actor and per company before touching users.json or MailApp.
    if (!perUserHourQuota(actor, 'portaladd', 20))
      return { status: 'error', message: 'Too many user invitations this hour - try again later.' };
    if (!perUserHourQuota('company:' + company, 'portaladd-co', 60))
      return { status: 'error', message: 'Too many user invitations for this company this hour - try again later.' };
    try {
      // Account row and customer scope are written under the SAME lock. The caller's
      // current scope is re-derived inside it, and a failure rolls back BOTH files so
      // no unscoped user row (which resolves as staff-level access) can be left behind.
      withRowLockOrThrow(function () {
        var users = readJsonLocked('users.json') || {};
        var acc = readJsonLocked('access.json') || {};
        var freshCompany = lockedPortalCompany(acc, users, actor);
        if (users[target]) throw new Error('An account already exists for ' + target + '.');
        if (!acc.customers || typeof acc.customers !== 'object') acc.customers = {};
        var scopedAccounts = 0;
        Object.keys(acc.customers).forEach(function (e) {
          if (sameCompany(acc.customers[e], freshCompany)) scopedAccounts++;
        });
        if (scopedAccounts >= 200)
          throw new Error('This company already has the maximum number of portal accounts.');
        var hadScope = Object.prototype.hasOwnProperty.call(acc.customers, target);
        var prevScope = acc.customers[target];
        var hadUser = Object.prototype.hasOwnProperty.call(users, target);
        var prevUser = users[target];
        acc.customers[target] = freshCompany;
        writeJsonLocked('access.json', acc);
        try {
          users[target] = newUserRecord(name, authEmail, phone, Date.now());
          writeJsonLocked('users.json', users);
          appendAuditLinesLocked('PORTAL', [{
            at: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
            by: actor, action: 'user-access', company: freshCompany,
            email: target, status: 'added'
          }]);
        } catch (e) {
          // Restore the user row FIRST: if only access.json were rolled back an
          // unscoped account would remain and resolve as staff.
          try {
            if (hadUser) users[target] = prevUser;
            else delete users[target];
            writeJsonLocked('users.json', users);
          } catch (e2) { /* best effort */ }
          try {
            if (hadScope) acc.customers[target] = prevScope;
            else delete acc.customers[target];
            writeJsonLocked('access.json', acc);
          } catch (e2) { /* best effort */ }
          throw e;
        }
        company = freshCompany;
      });
      try {
        sendAuthMail(target, 'Your Indrones Customer Space account',
          'Your I-PASSBOOK access has been created.\n\nOpen ' + (customerPortalUrl() || 'the customer portal') +
          ' and sign in with this email address. We will mail you a 6-digit code; there is no password.');
      } catch (e) { /* the account exists even if the invitation cannot be sent */ }
    } catch (e) {
      return { status: 'error', message: 'Could not create the user: ' + ((e && e.message) || 'unknown error') };
    }
    notice = 'added user ' + target + (name ? ' (' + name + ')' : '');
  } else {
    if (!target || !findUser(target)) return { status: 'error', message: 'No user found for ' + target + '.' };
    // A customer may manage only accounts scoped to the same company. Staff,
    // admins and other companies' users have no matching customer scope and are
    // refused before any write; the same checks are repeated under the lock below.
    if (!sameCompany(customerCompany(target), company)) {
      return { status: 'error', message: 'Forbidden: that account does not belong to your company.' };
    }
    var preOfficial = portalOfficialEmail(company);
    if (target === preOfficial && statusRaw === 'inactive')
      return { status: 'error', message: 'The official contact account cannot be deactivated.' };
    notice = 'updated user ' + target + (name ? ' (' + name + ')' : '');
    withRowLockOrThrow(function () {
      var users = readJsonLocked('users.json') || {};
      var acc = readJsonLocked('access.json') || {};
      var freshCompany = lockedPortalCompany(acc, users, actor);
      var u = users[target];
      if (!u) throw new Error('No user found for ' + target + '.');
      var customers = (acc.customers && typeof acc.customers === 'object') ? acc.customers : {};
      if (!sameCompany(customers[target], freshCompany)) {
        throw new Error('Forbidden: that account does not belong to your company.');
      }
      var official = portalOfficialEmailIn(users, customers, freshCompany);
      if (target === official && statusRaw === 'inactive') {
        throw new Error('The official contact account cannot be deactivated.');
      }
      company = freshCompany;
      if (name) u.name = name;
      if (phone) u.phone = phone;
      var disabledNow = false;
      if (target !== official && statusRaw) {
        if (statusRaw === 'active' && u.status === 'disabled' && u.disabledBy !== 'portal') {
          throw new Error('This account was disabled by an administrator. Ask Customer Relations to re-enable it.');
        }
        u.status = statusRaw === 'inactive' ? 'disabled' : 'active';
        disabledNow = u.status === 'disabled';
        if (disabledNow) u.disabledBy = 'portal';
        else delete u.disabledBy;
      }
      writeJsonLocked('users.json', users);
      if (disabledNow) {
        // Disabling must end existing access immediately, including persistent
        // mobile sessions, registered quick-unlock devices and live codes.
        var sess = readJsonLocked('sessions.json');
        if (sess && sess.tokens && revokeSessionsForIn(sess, target)) writeJsonLocked('sessions.json', sess);
        var devs = readJsonLocked('devices.json');
        if (devs && devs.devices && revokeDevicesForIn(devs, target)) writeJsonLocked('devices.json', devs);
        revokeCodesForIn(target);
      }
      appendAuditLinesLocked('PORTAL', [{
        at: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
        by: actor, action: 'user-access', company: freshCompany,
        email: target, status: userField(u, 'status') || 'active'
      }]);
    });
  }
  try { appendPortalNotice(company, actor, notice); } catch (e) { /* notice is best-effort */ }
  return portalUsersList(authEmail);
}
// POST signAcknowledgement (customer) — the electronic delivery acknowledgement.
// The original PDF remains linked; a signed cover PDF is generated and stored beside it.
function signAcknowledgement(params, authEmail) {
  var company = customerCompany(authEmail);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  var id = String(params.id || '').trim();
  var signer = String(params.signerName || '').trim().slice(0, 160);
  if (!id) return { status: 'error', message: 'Which acknowledgement?' };
  if (!signer) return { status: 'error', message: 'Type your full name to sign.' };
  var key = sameCompanyKey(company);
  var out = withRowLockOrThrow(function () {
    var freshAcc = readJsonLocked('access.json') || {};
    var freshCompany = String((freshAcc.customers && freshAcc.customers[usersKey(authEmail)]) || '').trim();
    if (!freshCompany || !sameCompany(freshCompany, company))
      throw new Error('Forbidden: your account scope changed - try again.');
    var freshUsers = readJsonLocked('users.json') || {};
    var freshCaller = freshUsers[usersKey(authEmail)];
    if (!freshCaller || String(userField(freshCaller, 'status') || 'active').toLowerCase() === 'disabled')
      throw new Error('Forbidden: this account is not active.');
    var st = readJsonLocked(PORTAL_STORE_FILE) || {};
    var rec = st.companies && st.companies[key];
    if (!rec || !(rec.acknowledgements instanceof Array)) return { status: 'error', message: 'Acknowledgement not found.' };
    var ack = null;
    rec.acknowledgements.forEach(function (a) { if (a && a.id === id) ack = a; });
    if (!ack) return { status: 'error', message: 'Acknowledgement not found.' };
    if (ack.signedAt) return { status: 'ok', acknowledgement: ack, message: 'Already signed.' };
    var at = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    ack.signedAt = at;
    ack.signedBy = usersKey(authEmail);
    ack.signerName = signer;
    try {
      var html = '<div style="font-family:Arial;padding:32px">' +
        '<h2>Delivery Acknowledgement</h2>' +
        '<p><b>Company:</b> ' + signer.replace(/[<>&]/g, '') + '</p>' +
        '<p><b>Customer:</b> ' + company.replace(/[<>&]/g, '') + '</p>' +
        '<p><b>Document:</b> ' + String(ack.title || '').replace(/[<>&]/g, '') + '</p>' +
        '<p><b>UAS serial:</b> ' + String(ack.serial || '').replace(/[<>&]/g, '') + '</p>' +
        '<p><b>Signed by:</b> ' + signer.replace(/[<>&]/g, '') + ' &lt;' + usersKey(authEmail) + '&gt;</p>' +
        '<p><b>Signed at:</b> ' + at + ' IST</p>' +
        '<p>This electronic acknowledgement records that the customer received the UAS, its documents and understood the handover requirements.</p>' +
        '</div>';
      var pdf = HtmlService.createHtmlOutput(html).getAs(MimeType.PDF).setName('Acknowledgement - ' + company + '.pdf');
      var folder = getOrCreateSubfolder(getRootFolder(), 'I-PASSBOOK portal content');
      var file = folder.createFile(pdf);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      ack.signedUrl = file.getUrl();
    } catch (e) { /* record still stands even if a generated cover cannot be made */ }
    writeJsonLocked(PORTAL_STORE_FILE, st);
    appendAuditLinesLocked('PORTAL', [{ at: at, by: usersKey(authEmail), action: 'acknowledgement-signed',
      company: company, email: ack.serial || '', status: 'signed' }]);
    return { status: 'ok', acknowledgement: ack, message: 'Acknowledgement signed.' };
  });
  try { appendPortalNotice(company, usersKey(authEmail), 'signed an acknowledgement'); } catch (e) { /* best effort */ }
  return out;
}
// GET getPortalActivity (admin) — the employee-visible timeline for customer
// portal changes. The audit file is written by savePortalUser/saveCustomerProfile.
function getPortalActivity(authEmail) {
  requireAdmin(authEmail);
  var file = findStoreFile(STORE_AUDIT_DIR + '/PORTAL.jsonl', false);
  if (!file) return { status: 'ok', entries: [], apiVersion: CONFIG.API_VERSION };
  var out = [];
  String(file.getBlob().getDataAsString() || '').split('\n').forEach(function (line) {
    var t = line.trim();
    if (!t) return;
    try { out.push(JSON.parse(t)); } catch (e) { /* skip a bad line */ }
  });
  out.reverse();
  return { status: 'ok', entries: out.slice(0, 200), apiVersion: CONFIG.API_VERSION };
}
// POST uploadPortalDocument (admin) — the employee content gateway. The file is
// stored in a link-shared folder beside the app root; the portal only ever receives
// the URL and the metadata in portal.json.
function uploadPortalDocument(params, authEmail) {
  requireAdmin(authEmail);
  var name = cleanFileName(String(params.fileName || 'portal document.pdf'));
  var b64 = String(params.fileBase64 || '');
  if (!name || !b64) return { status: 'error', message: 'Choose a file to upload.' };
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { return { status: 'error', message: 'The file could not be read.' }; }
  var folder = getOrCreateSubfolder(getRootFolder(), 'I-PASSBOOK portal content');
  var blob = Utilities.newBlob(bytes, resolveMime(params.mimeType, name), name);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  var item = {
    sku:      String(params.sku || '').trim().slice(0, 40),
    label:    String(params.label || name).trim().slice(0, 160),
    category: String(params.category || '').trim().slice(0, 80),
    url:      file.getUrl(),
    kind:     String(params.kind || '').trim().toLowerCase() === 'video' ? 'video' : 'doc',
    uploadedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    uploadedBy: usersKey(authEmail)
  };
  var emailed = 0;
  var bulletinTo = [];
  var retiredPortalUrls = [];
  var saved = withRowLockOrThrow(function () {
    var st = readJsonLocked(PORTAL_STORE_FILE);
    if (!st || typeof st !== 'object') st = {};
    if (!(st.library instanceof Array)) st.library = [];
    var oldLibraryUrls = st.library.map(function (r) { return r && r.url; }).filter(Boolean);
    if (item.category === 'Acknowledgement') {
      var co = String(params.company || '').trim();
      if (!co) return { status: 'error', message: 'Choose the company this acknowledgement belongs to.' };
      var ck = sameCompanyKey(co);
      if (!st.companies || typeof st.companies !== 'object') st.companies = {};
      var crec = (st.companies[ck] && typeof st.companies[ck] === 'object') ? st.companies[ck] : {};
      if (!(crec.acknowledgements instanceof Array)) crec.acknowledgements = [];
      item.id = 'ack-' + Utilities.getUuid();
      item.serial = String(params.serial || '').trim().slice(0, 60);
      item.signedAt = ''; item.signedBy = ''; item.signerName = ''; item.signedUrl = '';
      crec.acknowledgements.push(item);
      st.companies[ck] = crec;
      writeJsonLocked(PORTAL_STORE_FILE, st);
      appendAuditLinesLocked('PORTAL', [{ at: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
        by: usersKey(authEmail), action: 'acknowledgement-upload', company: co, email: item.serial || '', status: 'unsigned' }]);
      return { status: 'ok', item: item, library: portalLibraryArray(), apiVersion: CONFIG.API_VERSION };
    }
    var replaced = false;
    for (var i = 0; i < st.library.length; i++) {
      var r = st.library[i];
      if (r && r.sku === item.sku && r.category === item.category && r.label === item.label) {
        st.library[i] = item; replaced = true; break;
      }
    }
    if (!replaced) st.library.push(item);
    st.library = st.library.slice(-120);
    retiredPortalUrls = collectRemovedDriveUrls(oldLibraryUrls,
      st.library.map(function (r) { return r && r.url; }).filter(Boolean));
    writeJsonLocked(PORTAL_STORE_FILE, st);
    appendAuditLinesLocked('PORTAL', [{
      at: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
      by: usersKey(authEmail), action: 'content-upload', company: 'All customers',
      email: item.sku || '', status: item.category || ''
    }]);
    if (item.category === 'Service Bulletin' && item.sku && String(params.emailUsers || '') === '1') {
      var modelKey = String(item.sku).toUpperCase().replace(/[^A-Z0-9]/g, '');
      var acc = accessStore().customers || {};
      var seen = {};
      Object.keys(st.companies || {}).forEach(function (coKey) {
        var co = st.companies[coKey] || {};
        var owns = (co.fleet || []).some(function (f) {
          return String(f.model || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === modelKey;
        });
        if (!owns) return;
        var coName = String(co.name || coKey);
        Object.keys(acc).forEach(function (email) {
          if (seen[email] || !sameCompany(acc[email], coName)) return;
          seen[email] = true;
          bulletinTo.push(email);
        });
      });
    }
    return { status: 'ok', item: item, emailed: emailed, library: portalLibraryArray(), apiVersion: CONFIG.API_VERSION };
  });
  retiredPortalUrls.forEach(function (u) { revokeDriveUrl(u); });
  if (bulletinTo.length) {
    bulletinTo.forEach(function (email) {
      try {
        if (sendAuthMail(email, '[I-PASSBOOK] Service Bulletin - ' + item.label,
          'A service bulletin has been published for ' + item.sku + ': ' + item.label +
          '. Open the customer portal to read it: ' + item.url)) emailed++;
      } catch (e) { /* one mailbox must not stop the rest */ }
    });
    saved.emailed = emailed;
  }
  return saved;
}
// GET getCustomerPortal — everything a signed-in customer's landing page needs, in ONE
// round trip: their profile, the library, and the CR contact. A staff account gets an
// empty answer rather than a refusal, exactly as getMyCustomer does.
function getCustomerPortal(authEmail, wantedCompany) {
  var email = usersKey(authEmail);
  // An ADMIN may name a company, and only an admin: the Setup pane edits one company's
  // fleet at a time and has to see what is already there before it replaces it. For
  // everyone else the company is the session's, whatever the request says.
  var company = (wantedCompany && isAdminEmail(email))
    ? String(wantedCompany).trim()
    : customerCompany(email);
  var cr = portalRead().cr;
  return {
    status:     'ok',
    company:    company,
    profile:    company ? portalProfileFor(company) : null,
    library:    portalLibraryArray(),
    cr: {
      name:     String((cr && cr.name) || '').trim(),
      email:    String((cr && cr.email) || '').trim(),
      whatsapp: String((cr && cr.whatsapp) || '').replace(/[^\d+]/g, '')
    },
    certified:  PORTAL_CERTIFIED_SKUS,
    apiVersion: CONFIG.API_VERSION
  };
}

// POST saveCustomerProfile — a customer writing THEIR OWN company's details.
//
// The company is derived from the session, never from the body: a customer cannot name
// another company's profile even by sending one. This is the one write a customer has
// besides a rating, and it touches only two lists — addresses and contacts. The fleet
// and the UIN certificates come from the desk, because a certificate is a document WE
// hold, not a claim to be self-attested.
function saveCustomerProfile(params, authEmail) {
  var email   = usersKey(authEmail);
  var company = customerCompany(email);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  var key = sameCompanyKey(company);
  if (!key) throw new Error('Forbidden: this account has no customer scope.');

  var addresses, contacts, details;
  try { addresses = JSON.parse(params.addresses || '[]'); } catch (e) { addresses = []; }
  try { contacts  = JSON.parse(params.contacts  || '[]'); } catch (e) { contacts  = []; }
  try { details   = JSON.parse(params.details   || '{}'); } catch (e) { details = {}; }
  details = (details && typeof details === 'object') ? details : {};

  var cleanAddr = portalCleanList(addresses, ['label', 'text'], 8, 200);
  var cleanCont = portalCleanList(contacts, ['name', 'role', 'phone', 'email'], 8, 140);
  var cleanDetails = {
    companyName:       String(details.companyName || '').slice(0, 160),
    gst:               String(details.gst || '').slice(0, 40),
    egcaId:            String(details.egcaId || '').slice(0, 60),
    registeredAddress: String(details.registeredAddress || '').slice(0, 240),
    additionalAddress: String(details.additionalAddress || '').slice(0, 240),
    additionalAddresses: (details.additionalAddresses instanceof Array ? details.additionalAddresses : [])
      .map(function (x) { return String(x || '').trim().slice(0, 240); })
      .filter(Boolean).slice(0, 6),
    contactPhone:      String(details.contactPhone || '').slice(0, 40),
    contactEmail:      String(details.contactEmail || '').slice(0, 160)
  };

  var result = withRowLockOrThrow(function () {
    // Re-check the caller's scope and active state under the lock: a reassignment
    // or disable that landed mid-request must not commit to the former company.
    var freshAcc = readJsonLocked('access.json') || {};
    var freshCompany = String((freshAcc.customers && freshAcc.customers[email]) || '').trim();
    if (!freshCompany || !sameCompany(freshCompany, company))
      throw new Error('Forbidden: your account scope changed - try again.');
    var freshUsers = readJsonLocked('users.json') || {};
    var freshCaller = freshUsers[email];
    if (!freshCaller || String(userField(freshCaller, 'status') || 'active').toLowerCase() === 'disabled')
      throw new Error('Forbidden: this account is not active.');
    var st = readJsonLocked(PORTAL_STORE_FILE);
    if (!st || typeof st !== 'object') st = {};
    if (!st.companies || typeof st.companies !== 'object') st.companies = {};
    var prev = (st.companies[key] && typeof st.companies[key] === 'object') ? st.companies[key] : {};
    // The fleet is the desk's, so it is carried across untouched.
    // Merge rather than replace: details/addresses/contacts/fleet are this form's
    // fields, while acknowledgements and any other portal siblings written by
    // other flows must survive a profile save untouched.
    var merged = {};
    Object.keys(prev).forEach(function (k) { merged[k] = prev[k]; });
    merged.details = cleanDetails;
    merged.addresses = cleanAddr;
    merged.contacts = cleanCont;
    merged.fleet = prev.fleet instanceof Array ? prev.fleet : [];
    merged.updatedAt = new Date().toISOString();
    merged.updatedBy = usersKey(authEmail);
    st.companies[key] = merged;
    writeJson(PORTAL_STORE_FILE, st);
    appendAuditLinesLocked('PORTAL', [{
      at: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
      by: usersKey(authEmail), action: 'company-details', company: company
    }]);
    return { status: 'ok', profile: portalProfileFor(company), apiVersion: CONFIG.API_VERSION };
  });
  try { appendPortalNotice(company, usersKey(authEmail), 'updated company details'); } catch (e) { /* notice is best-effort */ }
  return result;
}

// The feedback acknowledgement. One email, two audiences: the customer gets the
// thank-you, Customer Relations is copied so it can act on it. The layout mirrors
// the IR acknowledgement (a Field/Details table) rather than a wall of text.
function feedbackAcknowledgementText(fields) {
  fields = fields || {};
  var lines = [
    'Thank you for your I-PASSBOOK feedback',
    '',
    'Dear ' + String(fields.company || 'Customer') + ' team,',
    '',
    'Thank you for taking the time to share your feedback with Indrones. We value it:',
    'it tells us what is working and what we need to improve, and it reaches the team',
    'that can act on it.',
    '',
    'Customer Relations has been copied on this email and will review your feedback.',
    '',
    'Feedback details:',
    'Field\tDetails',
    'Company\t' + String(fields.company || ''),
    'Submitted by\t' + String(fields.from || ''),
    'Drone active and operational\t' + String(fields.droneActive || ''),
    'Operates the UAS fluently\t' + String(fields.fluency || ''),
    'Drone performance\t' + String(fields.droneRating || '') + '/5' +
      (fields.droneReason ? ' - ' + String(fields.droneReason) : ''),
    'Support and services\t' + String(fields.supportRating || '') + '/5' +
      (fields.supportReason ? ' - ' + String(fields.supportReason) : ''),
    'Operational challenges / suggestions\t' + String(fields.challenges || '-')
  ];
  if (fields.testimonial) lines.push('Willing to give a testimonial\t' + String(fields.testimonial));
  lines.push('', 'Thank you for helping us keep your fleet flying.', '',
             'Best regards,', 'The Indrones Support Team');
  return lines.join('\n');
}

function feedbackAcknowledgementHtml(fields) {
  fields = fields || {};
  var esc = function (v) { return htmlEscape(String(v == null ? '' : v)); };
  var rows = [
    ['Company', esc(fields.company)],
    ['Submitted by', esc(fields.from)],
    ['Drone active and operational', esc(fields.droneActive)],
    ['Operates the UAS fluently', esc(fields.fluency)],
    ['Drone performance', esc(String(fields.droneRating || '') + '/5' +
      (fields.droneReason ? ' — ' + String(fields.droneReason) : ''))],
    ['Support and services', esc(String(fields.supportRating || '') + '/5' +
      (fields.supportReason ? ' — ' + String(fields.supportReason) : ''))],
    ['Operational challenges / suggestions', esc(fields.challenges || '-').replace(/\n/g, '<br>')]
  ];
  if (fields.testimonial) rows.push(['Willing to give a testimonial', esc(fields.testimonial)]);
  var trs = rows.map(function (r) {
    return '<tr><td style="border:1px solid #d9d9d9;padding:8px 10px;background:#f7f7f7;font-weight:600;vertical-align:top;width:42%">' +
      r[0] + '</td><td style="border:1px solid #d9d9d9;padding:8px 10px;vertical-align:top">' +
      (r[1] || '&mdash;') + '</td></tr>';
  }).join('');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1a1a1b">' +
    '<h2 style="font-size:18px;margin:0 0 14px">Thank you for your I-PASSBOOK feedback</h2>' +
    '<p>Dear ' + esc(fields.company || 'Customer') + ' team,</p>' +
    '<p>Thank you for taking the time to share your feedback with Indrones. We value it: it tells us what is working and what we need to improve, and it reaches the team that can act on it.</p>' +
    '<p><b>Customer Relations</b> has been copied on this email and will review your feedback.</p>' +
    '<p><b>Feedback details:</b></p>' +
    '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px">' +
      '<tr><th align="left" style="border:1px solid #d9d9d9;padding:8px 10px;background:#f0f0ee">Field</th>' +
      '<th align="left" style="border:1px solid #d9d9d9;padding:8px 10px;background:#f0f0ee">Details</th></tr>' +
      trs +
    '</table>' +
    '<p>Thank you for helping us keep your fleet flying.</p>' +
    '<p>Best regards,<br>The Indrones Support Team</p>' +
  '</div>';
}


//
// The company comes from the session, never the body. The customer's words go to
// Customer Relations by email (reply-to the customer, no CC) and a copy is kept in
// portal.json under `feedback` for the desk. Nothing here touches a ticket, an IR
// number or the intake sheet.
function submitCustomerFeedback(params, authEmail) {
  var email = usersKey(authEmail);
  var company = customerCompany(email);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');

  // New form fields. The old `stars`/`message` pair is still accepted so a cached
  // portal can never fail while the page catches up.
  var droneActive = String(params.droneActive || '').trim();
  var fluency = String(params.fluency || '').trim();
  var challenges = String(params.challenges || params.message || '').trim().slice(0, 4000);
  var droneRating = Math.round(Number(params.droneRating || (params.stars ? params.stars : 0)));
  var supportRating = Math.round(Number(params.supportRating || (params.stars ? params.stars : 0)));
  var droneReason = String(params.droneReason || '').trim().slice(0, 2000);
  var supportReason = String(
    params.supportReason || (supportRating <= 3 ? (params.message || '') : '') || ''
  ).trim().slice(0, 2000);
  var testimonial = String(params.testimonial || '').trim().slice(0, 2000);

  if (droneActive !== 'Yes' && droneActive !== 'No')
    throw new Error('Tell us whether your drone is active and operational.');
  if (['Yes, perfectly', 'Yes, with some difficulties', 'No'].indexOf(fluency) < 0)
    throw new Error('Choose how fluently you can operate the UAS.');
  if (!(droneRating >= 1 && droneRating <= 5))
    throw new Error('Rate the overall performance of your drone.');
  if (!(supportRating >= 1 && supportRating <= 5))
    throw new Error('Rate our support and services.');

  var droneLow = droneRating <= 3;
  var supportLow = supportRating <= 3;
  var average = (droneRating + supportRating) / 2;
  if (droneLow && !supportLow && !droneReason)
    throw new Error("Tell us why you rated your drone's performance 3 or less.");
  if (supportLow && !supportReason)
    throw new Error('Tell us why you rated our support and services 3 or less.');
  if (average > 3 && testimonial !== 'Yes' && testimonial !== 'No')
    throw new Error('Tell us whether you would give a testimonial.');

  var cr = portalRead().cr || {};
  var inbox = String(cr.email || 'customer.relations@indrones.com').trim();
  if (!inbox || !isMailRecipientAllowed(inbox)) throw new Error('The feedback inbox is not configured.');

  var feedbackFields = {
    company: company,
    from: email,
    droneActive: droneActive,
    fluency: fluency,
    droneRating: droneRating,
    supportRating: supportRating,
    droneReason: droneReason,
    supportReason: supportReason,
    challenges: challenges,
    testimonial: average > 3 ? testimonial : ''
  };
  var body = feedbackAcknowledgementText(feedbackFields);
  var html = feedbackAcknowledgementHtml(feedbackFields);

  // The customer is the To; Customer Relations is the desk that must act on it.
  // PRE-RELEASE keeps the CC inside the three test mailboxes: the account that is
  // not sending. Once PRE_RELEASE_ACK is false the CC is always Customer Relations.
  var sender = '';
  try { sender = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase(); } catch (e) {}
  var cc = PRE_RELEASE_ACK ? irAcknowledgementCc(false, '') : [inbox];
  cc = cc.filter(function (a) {
    var k = String(a || '').trim().toLowerCase();
    return k && k !== String(email).toLowerCase() && k !== sender;
  });

  if (!perUserHourQuota(email, 'feedback', 3))
    throw new Error('Too many feedback emails this hour - try again later.');
  {
    var freshAcc = readJson('access.json') || {};
    var freshCompany = String((freshAcc.customers && freshAcc.customers[email]) || '').trim();
    if (!freshCompany || !sameCompany(freshCompany, company))
      throw new Error('Forbidden: your account scope changed - try again.');
    var freshUsers = readJson('users.json') || {};
    var freshCaller = freshUsers[email];
    if (!freshCaller || String(userField(freshCaller, 'status') || 'active').toLowerCase() === 'disabled')
      throw new Error('Forbidden: this account is not active.');
  }

  var sent = false;
  if (mailQuotaOk('feedback')) {
    try {
      var feedbackSubject = (PRE_RELEASE_ACK ? '[' + PRE_RELEASE_SUBJECT_TAG + '] ' : '') +
        'Thank you for your I-PASSBOOK feedback - ' + company + ' - ' + supportRating + '/5';
      var feedbackOptions = {
        name: 'I-PASSBOOK',
        replyTo: 'customer.relations@indrones.com',
        htmlBody: html
      };
      if (cc.length) feedbackOptions.cc = cc.join(',');
      MailApp.sendEmail(email, feedbackSubject, body, feedbackOptions);
      sent = true;
    } catch (e) { sent = false; }
  }
  if (!sent) throw new Error('Could not send the feedback just now. Try again in a moment.');


  // Keep a copy for the desk. The email is the record; this append is best-effort,
  // but it runs under the row lock like every other portal.json writer so a
  // concurrent profile/acknowledgement save cannot be clobbered.
  try {
    withRowLockOrThrow(function () {
      var st = readJsonLocked(PORTAL_STORE_FILE);
      if (!st || typeof st !== 'object') st = {};
      if (!(st.feedback instanceof Array)) st.feedback = [];
      st.feedback.push({
        company: company, email: email, droneActive: droneActive, fluency: fluency,
        challenges: challenges, droneRating: droneRating, supportRating: supportRating,
        droneReason: droneReason, supportReason: supportReason, testimonial: testimonial,
        at: new Date().toISOString()
      });
      st.feedback = st.feedback.slice(-200);
      writeJsonLocked(PORTAL_STORE_FILE, st);
    });
  } catch (e) { /* the email already carried it */ }

  return { status: 'ok', message: 'Thank you. Your feedback has reached Customer Relations.',
           apiVersion: CONFIG.API_VERSION };
}

// POST rateIR — one rating, on one ticket, once.
//
// Two refusals carry the whole value of the number: it is only taken on a ticket that
// is DELIVERED (a rating of work still in hand is an opinion about the delay), and only
// from the company that owns the ticket. Re-rating overwrites the customer's own earlier
// answer rather than stacking, so the average can never be inflated by pressing a star
// twice.
//
// `updatedAt`/`updatedBy` are deliberately NOT touched. Those two fields mean "somebody
// worked on this ticket", and companyActivity() reads them as work done — this is not.
function rateIR(params, authEmail) {
  var email   = usersKey(authEmail);
  var ir = String(params.irNumber || '').trim();
  var stars = Math.round(Number(params.stars));
  if (!ir) return { status: 'error', message: 'Which IR is this rating for?' };
  if (!(stars >= 1 && stars <= 5)) return { status: 'error', message: 'A rating is 1 to 5.' };
  if (!perUserHourQuota(email, 'rateir', 60))
    return { status: 'error', message: 'Too many ratings this hour - try again later.' };
  var key = irKey(ir);
  var company = customerCompany(email);
  if (!company) throw new Error('Forbidden: this account has no customer scope.');
  // Ownership reads the IR Repository sheet and registry, so resolve it BEFORE the
  // lock; only short store reads/re-writes belong in the global critical section.
  if (!customerOwnsIR(company, ir)) throw new Error('Forbidden: ' + ir + ' is not one of your tickets.');
  return withRowLockOrThrow(function () {
    // Re-resolve the caller's company scope INSIDE the lock, so a scope change
    // between request start and commit cannot let a stale company rate a ticket.
    var acc = readJsonLocked('access.json') || {};
    var freshCompany = String((acc.customers && acc.customers[email]) || '').trim();
    if (!freshCompany || !sameCompany(freshCompany, company)) {
      throw new Error('Forbidden: your account scope changed - try again.');
    }
    var users = readJsonLocked('users.json') || {};
    var caller = users[email];
    if (!caller || String(userField(caller, 'status') || 'active').toLowerCase() === 'disabled') {
      throw new Error('Forbidden: this account is not active.');
    }
    var store = readJsonLocked('irs.json') || {};
    var rec = store[key];
    if (!rec || typeof rec !== 'object') rec = {};
    var stage = String(rec.status || '').trim();
    if (stage !== 'Delivered') {
      return { status: 'error',
               message: 'This ticket is not closed yet, so there is nothing to rate.' };
    }
    rec.rating   = stars;
    rec.ratedAt  = new Date().toISOString();
    rec.ratedBy  = email;
    store[key] = rec;
    writeJsonLocked('irs.json', store);
    return { status: 'ok', irNumber: key, rating: stars, apiVersion: CONFIG.API_VERSION };
  });
}

// POST savePortalConfig (admin) — the Setup pane's editor for the CR contact, the
// library and one company's fleet.
//
// `company` present means "this is a fleet edit"; absent means "these are the shared
// lists". They are separate calls because they are separate panes, and a save that can
// silently rewrite the other half is the kind of thing that is only noticed later.
function savePortalConfig(params, authEmail) {
  requireAdmin(authEmail);

  var company = String(params.company || '').trim();

  if (company) {
    var fleet;
    try { fleet = JSON.parse(params.fleet || '[]'); } catch (e) { fleet = []; }
    var cleanFleet = portalCleanList(fleet, ['sn', 'model', 'uin', 'cert'], 40, 400);
    // Only http(s) links are kept for a certificate, for the same reason library links
    // are: the value ends up in an href on a public page.
    cleanFleet.forEach(function (f) {
      if (f.cert && !/^https?:\/\//i.test(f.cert)) f.cert = '';
    });
    var key = sameCompanyKey(company);
    return withRowLockOrThrow(function () {
      var st = readJsonLocked(PORTAL_STORE_FILE);
      if (!st || typeof st !== 'object') st = {};
      if (!st.companies || typeof st.companies !== 'object') st.companies = {};
      var prev = (st.companies[key] && typeof st.companies[key] === 'object') ? st.companies[key] : {};
      // Merge rather than replace: details, acknowledgements and any other
      // company siblings belong to other writers and must survive a fleet save.
      var merged = {};
      Object.keys(prev).forEach(function (k) { merged[k] = prev[k]; });
      merged.addresses = prev.addresses instanceof Array ? prev.addresses : [];
      merged.contacts  = prev.contacts  instanceof Array ? prev.contacts  : [];
      merged.fleet     = cleanFleet;
      merged.updatedAt = new Date().toISOString();
      merged.updatedBy = usersKey(authEmail);
      st.companies[key] = merged;
      writeJsonLocked(PORTAL_STORE_FILE, st);
      return { status: 'ok', fleet: portalProfileFor(company).fleet, apiVersion: CONFIG.API_VERSION };
    });
  }

  var cr, library;
  try { cr = JSON.parse(params.cr || '{}'); } catch (e) { cr = {}; }
  try { library = JSON.parse(params.library || '[]'); } catch (e) { library = []; }
  cr = (cr && typeof cr === 'object') ? cr : {};
  if (!(library instanceof Array)) library = [];

  var retiredPortalUrls = [];
  var savedConfig = withRowLockOrThrow(function () {
    var st = readJsonLocked(PORTAL_STORE_FILE);
    if (!st || typeof st !== 'object') st = {};
    var oldLibraryUrls = (st.library instanceof Array ? st.library : [])
      .map(function (r) { return r && r.url; }).filter(Boolean);
    st.cr = {
      name:     String(cr.name  || '').trim().slice(0, 120),
      email:    String(cr.email || '').trim().slice(0, 160),
      whatsapp: String(cr.whatsapp || '').replace(/[^\d+]/g, '').slice(0, 20)
    };
    st.library = library.slice(0, 120).map(function (r) {
      r = (r && typeof r === 'object') ? r : {};
      var url = String(r.url || '').trim().slice(0, 400);
      if (url && !/^https?:\/\//i.test(url)) url = '';
      return {
        sku:      String(r.sku   || '').trim().slice(0, 40),
        label:    String(r.label || '').trim().slice(0, 160),
        category: String(r.category || '').trim().slice(0, 80),
        url:      url,
        kind:     String(r.kind  || '').trim().toLowerCase() === 'video' ? 'video' : 'doc'
      };
    }).filter(function (r) { return r.label && r.url; });
    retiredPortalUrls = collectRemovedDriveUrls(oldLibraryUrls,
      st.library.map(function (r) { return r && r.url; }).filter(Boolean));
    st.updatedAt = new Date().toISOString();
    st.updatedBy = usersKey(authEmail);
    writeJson(PORTAL_STORE_FILE, st);
    return { status: 'ok', cr: st.cr, library: portalLibraryArray(), apiVersion: CONFIG.API_VERSION };
  });
  retiredPortalUrls.forEach(function (u) { revokeDriveUrl(u); });
  return savedConfig;
}

// POST inviteCustomer (admin) — onboard one customer: account, scope, invitation.
//
// THE SCOPE IS WRITTEN BEFORE THE ACCOUNT EXISTS, and that ordering is the whole
// safety of this function. An account with no scope is not an unprivileged account —
// it is an ordinary one, with view on every section and every ticket in the company
// (see getEffectiveAccess). So there must never be an instant where the account exists
// and the scope does not; writing the grant first makes the failure window the harmless
// one, an email→company mapping with no account behind it, which grants nobody anything.
// If the account creation then fails, the mapping is removed again.
function inviteCustomer(params, authEmail) {
  requireAdmin(authEmail);
  var email   = usersKey(params.email);
  var name    = (params.name || '').toString().trim();
  var company = (params.company || '').toString().trim();

  if (!validEmail(email)) return { status: 'error', message: 'Enter a valid email address.' };
  if (isAdminEmail(email)) return { status: 'error', message: 'That address is already an admin.' };
  if (findUser(email))     return { status: 'error', message: 'An account already exists for ' + email + '. Use "Set company" to give it a scope.' };
  if (!company)            return { status: 'error', message: 'Choose the company this customer belongs to — it is what decides which tickets they can see.' };

  // 1. The scope, first. See the note above.
  withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json');
    if (!store || typeof store !== 'object') store = {};
    if (!store.customers || typeof store.customers !== 'object') store.customers = {};
    store.customers[email] = company;
    writeJsonLocked('access.json', store);
  });

  // 2. The account. createUserRow takes its own lock, so this is a second, sequential
  //    one rather than a nested one.
  try {
    createUserRow(email, name, authEmail);
  } catch (err) {
    withRowLockOrThrow(function () {
      var store = readJsonLocked('access.json');
      if (store && store.customers) { delete store.customers[email]; writeJsonLocked('access.json', store); }
    });
    return { status: 'error', message: 'Could not create the account: ' + ((err && err.message) || 'unknown error') };
  }

  // 3. The invitation. NO CODE RIDES IN THIS EMAIL, and that is deliberate.
  //
  //    A customer has no password at all: they sign in with their email and a 6-digit
  //    code mailed on demand. The invitation therefore only says where to go and what
  //    to press. Issuing a code here would put a credential in an inbox days before it
  //    is used, and a first-time-password step would send them to a door the portal no
  //    longer has.
  //
  //    `mailed:false` is reported in words, never as a failed onboarding — the account
  //    and its scope are real and usable either way, and the admin can walk the
  //    customer through it.
  var link = customerPortalUrl();
  // The owner's own wording, 2026-10-22: "Welcome" rather than "Hello", I-PASSBOOK
  // named for what it is, and the three things a person needs on one line — link,
  // login email, and the fact that the password is a code we mail them.
  var body = [
    'Welcome' + (name ? ' ' + name : '') + ',',
    '',
    'I-PASSBOOK, i.e., Indrones Product After Sales Service Book portal is for you to',
    'manage your Indrones\' fleet\'s after sales activities. To access the portal, using',
    'link: ' + (link || 'https://monish-raza-87.github.io/I-PASSBOOK/') + ', login email: ' + email + ',',
    'Password: a sign-in code we email you — nothing to remember.',
    '',
    'Open the portal, enter the email address above and press Continue. We email you',
    'a 6-digit code; enter it and you are in. It stays valid for 8 hours.',
    '',
    'Signing in on a new device signs the older one out — one device per account.',
    '',
    'Not expecting this? Reply and we will remove the account.',
    '',
    'Indrones Service Desk'
  ];

  var mailed = sendAuthMail(email, 'Your Indrones Customer Space account', body.join('\n'));
  return {
    status: 'ok', email: email, company: company, mailed: !!mailed,
    message: 'Account created for ' + email + ', scoped to ' + company + '. ' +
             (mailed ? 'The invitation has been emailed.' : 'The invitation email could NOT be sent — give the customer the portal link and this email address; they sign in with a code, and there is no password to set.')
  };
}

// POST setCustomerCompany (admin) — change, or clear, one account's scope.
//
// CLEARING IS REFUSED FOR AN OUTSIDE ADDRESS, and this is the point of the function
// rather than a nicety. "No company" does not mean "no access" — it means an ordinary
// account, which sees everything. So removing the scope from a customer's address would
// silently PROMOTE them. An admin who wants a customer gone disables the account, which
// is what they actually mean.
function setCustomerCompany(params, authEmail) {
  requireAdmin(authEmail);
  var email   = usersKey(params.email);
  var company = (params.company || '').toString().trim();
  if (!email)  return { status: 'error', message: 'Which account?' };
  if (!findUser(email) && !isAdminEmail(email)) return { status: 'error', message: 'No account found for ' + email + '.' };
  if (isAdminEmail(email)) return { status: 'error', message: 'An admin is never scoped to a company.' };

  var onDomain = email.indexOf('@' + CONFIG.ALLOWED_DOMAIN) === (email.length - ('@' + CONFIG.ALLOWED_DOMAIN).length);
  if (!company && !onDomain) {
    return { status: 'error', message: 'Clearing the scope would give ' + email + ' access to every ticket. Disable the account instead, or set a different company.' };
  }

  return withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json');
    if (!store || typeof store !== 'object') store = {};
    if (!store.customers || typeof store.customers !== 'object') store.customers = {};
    if (company) store.customers[email] = company;
    else         delete store.customers[email];
    writeJsonLocked('access.json', store);
    return { status: 'ok', email: email, company: company,
             message: company ? email + ' now sees ' + company + ' tickets.' : email + ' is no longer scoped to a company.' };
  });
}

// ── THE COMPANY REGISTER, WRITTEN ─────────────────────────────────────────────
// POST saveCompany (admin) — add a company to the register, or update one.
//
// ONE write of the whole record, like saveDepartment, because the record is one
// subject: the name, the alias list and the contacts are read together by every
// screen and a partial write would be a register that disagrees with itself.
function saveCompany(params, authEmail) {
  requireAdmin(authEmail);

  var name = (params.name || '').toString().trim();
  if (!name) return { status: 'error', message: 'A company needs a name.' };
  if (isCompanyPlaceholder(name)) {
    return { status: 'error', message: '"' + name + '" is a placeholder, not a company — the register skips those on purpose.' };
  }

  var askedKey = (params.key || '').toString().trim();
  var key = askedKey || companyKeyFromName(name);
  if (!key) return { status: 'error', message: 'Could not derive a key from that name — use letters or digits.' };

  // Aliases arrive ONE PER LINE, never comma-separated: real company names carry
  // commas ("Riverside Logistics Pvt Ltd, Kolkata"), and a comma-split would quietly
  // cut one organisation into two spellings that each match nothing.
  var aliases = String(params.sheets || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);

  var contacts = [];
  try { contacts = JSON.parse(params.contacts || '[]'); } catch (e) { contacts = []; }
  if (!(contacts instanceof Array)) contacts = [];

  return withRowLockOrThrow(function () {
    var store = readJsonLocked('companies.json');
    if (!store || typeof store !== 'object') store = {};
    if (!store.companies || typeof store.companies !== 'object') store.companies = {};

    // Creating a second record for a name that is already registered is REFUSED, and
    // that refusal is the whole point of the register: two records spelling one company
    // differently is the mess this file exists to clear, and merging them afterwards is
    // a manual job. So it is caught at the door, by name.
    if (!askedKey && store.companies[key]) {
      return { status: 'error',
               message: '"' + store.companies[key].name + '" is already in the register. Open it and add this spelling as another name for it.' };
    }
    var prev = store.companies[key] || {};

    // ⚠ A RENAME KEEPS THE OLD NAME AS AN ALIAS, and that is not tidiness. Every customer
    // scoped to the old spelling is scoped to a string this file no longer calls the
    // company's name; without the alias, correcting a typo here would empty their portal
    // on the next load with nothing anywhere saying why. One spare spelling for ever is
    // cheaper than explaining that.
    if (prev.name && sameCompanyKey(prev.name) !== sameCompanyKey(name)) aliases.push(String(prev.name).trim());
    (prev.sheets instanceof Array ? prev.sheets : []).forEach(function (s) { aliases.push(String(s).trim()); });

    // The canonical name is never also an alias: it matches nothing extra and it reads
    // as though the two were somehow different. Deduped on the NORMALISED key, so
    // "ACME SURVEY" and "acme survey " cannot both be stored.
    var seen = {}; seen[sameCompanyKey(name)] = true;
    var sheets = [];
    aliases.forEach(function (a) {
      var k = sameCompanyKey(a);
      if (!k || seen[k]) return;
      seen[k] = true;
      sheets.push(a);
    });

    var kept = [];
    contacts.forEach(function (c) {
      var m = String((c && c.name) || '').trim();
      var e = String((c && c.email) || '').trim();
      if (!m && !e) return;                       // a blank row is not a contact
      kept.push({
        id:    String((c && c.id) || '').trim() || ('c' + (kept.length + 1)),
        name:  m,
        email: e,
        phone: String((c && c.phone) || '').trim(),
        // Someone who has left stays on the record, marked — deleting them would lose
        // the only note of who used to answer for this account.
        active: !(c && (c.active === false || String(c.active) === 'false'))
      });
    });

    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    store.companies[key] = {
      name:    name,
      email:   (params.email   || '').toString().trim(),
      phone:   (params.phone   || '').toString().trim(),
      address: (params.address || '').toString().trim(),
      city:    (params.city    || '').toString().trim(),
      state:   (params.state   || '').toString().trim(),
      pincode: (params.pincode || '').toString().trim(),
      notes:   (params.notes   || '').toString().trim(),
      sheets:  sheets,
      contacts: kept,
      createdAt: prev.createdAt || stamp,
      updatedAt: stamp,
      updatedBy: authEmail
    };
    writeJsonLocked('companies.json', store);

    // Every account whose scope named this company by one of its OTHER spellings is
    // re-pointed at the canonical name, in the same lock. That is what makes the
    // register the source of truth and the alias list a safety net for the tickets
    // instead of a second, competing answer. Reading access.json costs nothing extra:
    // one file, and readJson memoises it.
    var moved = 0;
    var acc = readJsonLocked('access.json');
    if (acc && acc.customers) {
      Object.keys(acc.customers).forEach(function (e2) {
        var cur = String(acc.customers[e2] || '').trim();
        if (!cur || sameCompanyKey(cur) === sameCompanyKey(name)) return;
        if (!matchesAnyCompany(cur, sheets)) return;
        acc.customers[e2] = name;
        moved++;
      });
      if (moved) writeJsonLocked('access.json', acc);
    }

    // Keep the portal record under the canonical key too, so a rename does not
    // orphan the company's details, fleet and signed acknowledgements.
    try {
      var oldPKey = prev.name ? sameCompanyKey(prev.name) : '';
      var newPKey = sameCompanyKey(name);
      if (oldPKey && newPKey && oldPKey !== newPKey) {
        var pst = readJsonLocked(PORTAL_STORE_FILE);
        if (pst && pst.companies && pst.companies[oldPKey]) {
          var oldRec = pst.companies[oldPKey];
          if (!pst.companies[newPKey]) {
            pst.companies[newPKey] = oldRec;
          } else {
            Object.keys(oldRec).forEach(function (pk) {
              if (pst.companies[newPKey][pk] === undefined) pst.companies[newPKey][pk] = oldRec[pk];
            });
          }
          delete pst.companies[oldPKey];
          writeJsonLocked(PORTAL_STORE_FILE, pst);
        }
      }
    } catch (e) { /* portal store absent/blocked: profile alias lookup still covers it */ }

    return { status: 'ok', key: key, name: name, moved: moved,
             message: (prev.name ? 'Saved ' : 'Added ') + name + '.' +
                      (sheets.length ? ' It also answers to ' + sheets.length + ' other spelling(s) on the tickets.' : '') +
                      (moved ? ' ' + moved + ' customer account(s) now read as this name.' : '') };
  });
}

// POST deleteCompany (admin) — remove one company from the register.
//
// THIS DELETES A LABEL, NEVER ACCESS, and that is why it is safe to offer. It touches
// no ticket and no customer's scope: the name simply goes back to being unregistered,
// which companySheetNames() matches by itself, exactly as it did before this file
// existed. The count of accounts still scoped to it is reported because they are the
// thing an admin will next see as a scope with no record behind it, and knowing how
// many there are is the whole of what makes that legible.
function deleteCompany(params, authEmail) {
  requireAdmin(authEmail);
  var key = (params.key || '').toString().trim();
  if (!key) return { status: 'error', message: 'Which company?' };
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('companies.json');
    var rec = store && store.companies ? store.companies[key] : null;
    if (!rec) return { status: 'ok', message: 'No such company: ' + key };
    delete store.companies[key];
    writeJsonLocked('companies.json', store);

    var all = [rec.name].concat(rec.sheets instanceof Array ? rec.sheets : []);
    var still = 0;
    var acc = readJsonLocked('access.json');
    if (acc && acc.customers) {
      Object.keys(acc.customers).forEach(function (e2) {
        if (matchesAnyCompany(String(acc.customers[e2] || ''), all)) still++;
      });
    }
    return { status: 'ok', key: key,
             message: 'Removed ' + rec.name + ' from the register.' +
                      (still ? ' ' + still + ' customer account(s) are still scoped to it and keep seeing the same tickets — set them to a company, or leave them.' : '') };
  });
}

// ── THE INSPECTOR'S CORRECTION LEDGER (`_store/corrections.json`) ──────────────
//
// I-INSPECTOR FINDS, CR DECIDES, the app REMEMBERS. One entry is one decision:
//
//   { "items": {
//       "serial:S100-V3":  { kind:'serial', from:'S100-V3', to:'S100-003', by, at },
//       "person:n:a person": { kind:'person', from:'A Person', email:'…',
//                            to:'A. PERSON FULL', by, at } } }
//
// A person key is the NAME, never the email (see correctionNameKey below).
//
// What this is NOT: a write to the intake Sheet. The client's own words stay in the
// Sheet and on the ticket's intake view; the app shows the decided value instead,
// and deleting an entry puts the raw value back. That is the owner's rule — "our app
// has to be smart", corrections made in the app only.
//
// Who may decide: an admin, or a member of the `cr` department. He is both, and his
// rule is that a reported-by name is rectified only after CR has chosen it — so the
// write is gated the way Triage is, never by a section grant.
function correctionsStore() {
  var c = readJson('corrections.json');
  if (!c || typeof c !== 'object') return { items: {} };
  if (!c.items || typeof c.items !== 'object') c.items = {};
  return c;
}

// The read that rides on listIRs. It carries no authority — it only says how two
// strings should be DISPLAYED — but it is staff-only all the same: every entry
// names the colleague who approved it, and a customer has no INSIGHTS pane.
function publicCorrections() {
  return { items: correctionsStore().items };
}

// A department switched off with active:'no' grants nothing on either axis.
// Membership in it still exists for history, but every authority check must
// resolve the department record through this active test.
function isDepartmentActive(key) {
  var d = accessStore().departments[key];
  if (!d) return false;
  return String(d.active === undefined ? 'yes' : d.active).trim().toLowerCase() !== 'no';
}

function canDecideCorrection(authEmail) {
  if (isAdminEmail(authEmail)) return true;
  return getUserDepartments(authEmail).indexOf('cr') > -1 && isDepartmentActive('cr');
}

function requireCorrectionRights(authEmail) {
  if (!canDecideCorrection(authEmail)) {
    throw new Error('Forbidden: only CR or an admin may correct a record.');
  }
}

// The SAME person key app.js's personKey() builds, so an entry written here is found
// by the reader there. Kept deliberately small; two spellings that differ only by
// case or punctuation are one person, initials are never guessed at.
//
// ⚠ THE NAME IS THE IDENTITY, NOT THE MAILBOX. One manager files for a whole team:
// one address can carry several genuinely different reporters.
// An email-keyed entry renamed every one of them at once — the bug the owner
// reported — so `email` is recorded as provenance only and never enters the key.
function correctionNameKey(v) {
  return String(v == null ? '' : v).toLowerCase()
    .replace(/[.,/\\|()_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// POST saveCorrection — record one decision. Admin or CR.
function saveCorrection(params, authEmail) {
  requireCorrectionRights(authEmail);
  var kind  = String(params.kind || '').trim();
  var to    = String(params.to == null ? '' : params.to).trim().slice(0, 120);
  var from  = String(params.from == null ? '' : params.from).trim().slice(0, 120);
  var email = String(params.email == null ? '' : params.email).toLowerCase().trim().slice(0, 160);
  var ir    = String(params.ir == null ? '' : params.ir).trim().toUpperCase().slice(0, 24);
  if (kind !== 'serial' && kind !== 'person' && kind !== 'person-email' && kind !== 'person-ir') {
    return { status: 'error', message: 'Unknown correction kind.' };
  }
  if (!to) return { status: 'error', message: 'There is nothing to save — the corrected value is blank.' };
  if (kind === 'serial' && !from) return { status: 'error', message: 'Which serial is being corrected?' };
  if (kind === 'person' && !from) return { status: 'error', message: 'Which reporter spelling is being corrected?' };
  if (kind === 'person-email' && !email) return { status: 'error', message: 'Which mailbox is being named?' };
  if (kind === 'person-ir' && !ir) return { status: 'error', message: 'Which IR is being assigned?' };

  var key;
  if (kind === 'serial') {
    key = 'serial:' + from.toUpperCase();
  } else if (kind === 'person-ir') {
    // ONE ticket, one name. This is the only kind that can tell three IRs filed from
    // the same shared mailbox apart, so it outranks every other reporter rule.
    key = 'person:ir:' + ir;
  } else if (kind === 'person-email') {
    // The mailbox's owner, used ONLY where no IR from that address names a person.
    key = 'person:e:' + email;
  } else {
    var nk = correctionNameKey(from);
    if (!nk) return { status: 'error', message: 'Which reporter spelling is being corrected?' };
    key = 'person:n:' + nk;
  }

  return withRowLockOrThrow(function () {
    var store = readJsonLocked('corrections.json');
    if (!store || typeof store !== 'object') store = {};
    if (!store.items || typeof store.items !== 'object') store.items = {};
    store.items[key] = {
      kind:  kind,
      from:  from,
      to:    to,
      email: email,
      ir:    ir,
      by:    authEmail,
      at:    new Date().toISOString()
    };
    writeJsonLocked('corrections.json', store);
    return {
      status: 'ok',
      key: key,
      corrections: { items: store.items },
      message: 'Saved. Every screen now shows "' + to + '".'
    };
  });
}

// POST deleteCorrection — undo one decision, back to what the Sheet says.
function deleteCorrection(params, authEmail) {
  requireCorrectionRights(authEmail);
  var key = String(params.key || '').trim();
  if (!key) return { status: 'error', message: 'Which correction?' };
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('corrections.json');
    var items = (store && store.items) || {};
    if (!items[key]) return { status: 'ok', corrections: { items: items }, message: 'No such correction.' };
    var was = items[key].to || '';
    delete items[key];
    if (!store || typeof store !== 'object') store = { items: items };
    store.items = items;
    writeJsonLocked('corrections.json', store);
    return {
      status: 'ok',
      corrections: { items: items },
      message: 'Removed' + (was ? ' "' + was + '"' : '') + '. The app is back to what the Sheet says.'
    };
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: sendPostmaster (v15, numbered v17) — I-PASSBOOK POSTMAN's ONE post.
// ──────────────────────────────────────────────────────────────────────────────
// The rule book's Q6 is the contract, and it is a contract about restraint:
//   · one message for everything collected, never one per finding
//   · nothing to report means NO message at all
//   · blocks and asks are never emailed
//   · nobody is added to a recipient list silently
// The text is built in the frontend from the Inspector's own scan, because the
// findings live there (the rule engine reads the mapped IR list, not the Sheet).
// What the server decides — and the client cannot — is WHO receives it, HOW OFTEN,
// the POST NUMBER, and whether the mail ceiling still allows it.
var POSTMASTER_GAP_MS = 2 * 60 * 60 * 1000;   // the owner's cadence: one post / 2 h
var POSTMASTER_LAST_KEY = 'postmaster:lastSentAt';
// THE PERMANENT SERIES. The owner's rule (2026-10-19): every post is numbered 001,
// 002, 003 … forever — never reset by a day, a month or a year — so a future pile of
// these mails can be referenced one by one without confusion. The number lives in
// Script Properties (shared by both deployments of this project) and is written only
// after a send that did not throw, so a refused or failed post does not burn a number.
var POSTMASTER_NO_KEY = 'postmaster:postNo';

function postmasterNo(no) {
  var v = Math.max(1, Number(no) || 1);
  // Three digits until the series reaches 1000, then the number stands as it is —
  // a permanent reference must never wrap.
  return v < 1000 ? ('00' + v).slice(-3) : String(v);
}

function postmasterSubject(no) {
  return 'I-PASSBOOK POSTMAN BRINGS POST NO. #' + postmasterNo(no) + ' TO CR';
}

// CR memberships + the admins, deduped, and every address put through the same
// outbound guard every other mail path uses. A client-supplied recipient is never
// read: there is no `to` parameter at all.
function postmasterRecipients() {
  var out = [], seen = {};
  function add(addr) {
    var a = String(addr || '').toLowerCase().trim();
    if (!a || seen[a]) return;
    if (!isMailRecipientAllowed(a)) return;
    seen[a] = true;
    out.push(a);
  }
  var memberships = accessStore().memberships || {};
  Object.keys(memberships).forEach(function (email) {
    var deps = memberships[email] instanceof Array ? memberships[email] : [];
    var isCr = deps.some(function (d) { return String(d || '').toLowerCase() === 'cr'; });
    if (isCr && isDepartmentActive('cr')) add(email);
  });
  (CONFIG.ADMIN_EMAILS || []).forEach(add);
  return out;
}

function sendPostmaster(params, authEmail) {
  // The same gate as the correction ledger: CR decides, the owner is CR too.
  requireCorrectionRights(authEmail);

  var body = String(params.body == null ? '' : params.body);
  var items = Math.max(0, Number(params.items || 0) || 0);
  if (!body.trim()) {
    return { status: 'error', message: 'Nothing to post — the digest is empty.' };
  }
  // A digest is text, not an upload. The cap is generous for a bad morning and
  // small enough that this path can never become a way to send a large document.
  if (body.length > 12000) body = body.slice(0, 12000) + '\n…';

  // ONE lock around read-number -> send -> write-number. Without it two taps at the
  // same moment could both pass the two-hour gap and both take the same number.
  return withRowLock(function () {
    // Re-resolve the CR recipient list INSIDE the lock, from fresh access state:
    // a member removed or department deactivated while the request waited must
    // not receive this digest, and the caller must still hold CR authority.
    try { readJsonLocked('access.json'); } catch (e) { /* fresh read best-effort */ }
    requireCorrectionRights(authEmail);
    var to = postmasterRecipients();
    if (!to.length) {
      return { status: 'error', message: 'No CR recipient is available to receive the digest.' };
    }
    var props = PropertiesService.getScriptProperties();
    var now = Date.now();
    var last = Number(props.getProperty(POSTMASTER_LAST_KEY) || 0);
    if (last && now - last < POSTMASTER_GAP_MS) {
      var mins = Math.ceil((POSTMASTER_GAP_MS - (now - last)) / 60000);
      return {
        status: 'error',
        message: 'I-PASSBOOK POSTMAN already posted inside the last two hours. The next one is allowed in ' +
                 mins + ' minute' + (mins === 1 ? '' : 's') + '.'
      };
    }

    if (!mailQuotaOkLocked('nudge')) {
      return { status: 'error', message: 'The daily mail ceiling is reached. Nothing was sent.' };
    }

    var no = Number(props.getProperty(POSTMASTER_NO_KEY) || 0) + 1;
    var subject = postmasterSubject(no);
    // The number is the FIRST line of the body as well, so a printed copy or a
    // forwarded mail still says which post it was.
    var numbered = 'I-PASSBOOK POSTMAN — POST NO. #' + postmasterNo(no) +
                   ' — sent ' + new Date(now).toISOString().replace('T', ' ').slice(0, 16) + ' UTC\n' +
                   'This line is the post\'s permanent reference in the I-PASSBOOK postman series.\n\n' +
                   body;
    try {
      MailApp.sendEmail(to.join(','), subject, numbered, { name: 'I-PASSBOOK POSTMAN' });
    } catch (e) {
      // Same contract as every other mail path: a failure returns a sentence, never
      // a 500. The timestamp and the number are written only after a send that did
      // not throw, so a failed attempt starts neither the two-hour clock nor the series.
      return { status: 'error', message: 'The mail could not be sent: ' +
               (e && e.message ? e.message : 'unknown error') + '.' };
    }
    props.setProperty(POSTMASTER_LAST_KEY, String(now));
    props.setProperty(POSTMASTER_NO_KEY, String(no));
    return {
      status: 'ok',
      postNo: no,
      subject: subject,
      to: to,
      sentAt: new Date(now).toISOString(),
      message: 'Post no. #' + postmasterNo(no) + ' was sent to ' + to.length +
               ' CR recipient' + (to.length === 1 ? '' : 's') + '.'
    };
  });
}

// POST createUser (admin) - one passwordless account. They sign in with this
// email address and a 6-digit code mailed on demand; there is no password.
function createUser(params, authEmail) {
  requireAdmin(authEmail);
  var email = usersKey(params.email);
  var name  = (params.name || '').toString().trim();
  if (!validEmail(email)) return { status: 'error', message: 'Enter a valid email address.' };
  if (findUser(email)) return { status: 'error', message: 'An account already exists for ' + email + '.' };
  if (isAdminEmail(email)) return { status: 'error', message: 'That address is already an admin.' };
  createUserRow(email, name, authEmail);
  return { status: 'ok', email: email, name: name,
           message: 'Account created. They sign in with this email address and a 6-digit code - there is no password.' };
}

// POST bulkCreateUsers (admin) — paste a list of emails.
// Split on anything whitespace/comma/semicolon, dedupe, and SKIP-AND-REPORT rather
// than abort: one typo in a 19-person paste must not throw away the other 18.
function bulkCreateUsers(params, authEmail) {
  requireAdmin(authEmail);
  var raw = (params.emails || '').toString();
  var names = (params.names || '').toString();
  var list = raw.split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
  // Unique, order preserved.
  var seen = {}, emails = [];
  list.forEach(function (e2) { if (!seen[e2]) { seen[e2] = true; emails.push(e2); } });
  if (!emails.length) return { status: 'error', message: 'Paste at least one email address.' };
  if (emails.length > 200) return { status: 'error', message: 'That is more than 200 addresses — split it into batches.' };

  // "email, Name" lines in the optional names box, so bulk onboarding can carry
  // display names without turning the main box into a CSV parser.
  var nameMap = {};
  names.split('\n').forEach(function (line) {
    var m = line.split(',');
    if (m.length >= 2) nameMap[m[0].trim().toLowerCase()] = m.slice(1).join(',').trim();
  });

  var created = [], skipped = [];
  emails.forEach(function (em) {
    if (!validEmail(em))          { skipped.push({ email: em, reason: 'not a valid email address' }); return; }
    if (isAdminEmail(em))         { skipped.push({ email: em, reason: 'already an admin' }); return; }
    if (findUser(em))             { skipped.push({ email: em, reason: 'account already exists' }); return; }
    try {
      createUserRow(em, nameMap[em] || '', authEmail);
      created.push({ email: em, name: nameMap[em] || '' });
    } catch (err) {
      skipped.push({ email: em, reason: (err && err.message) || 'failed' });
    }
  });
  return { status: 'ok', created: created, skipped: skipped,
           message: created.length + ' account(s) created' + (skipped.length ? ', ' + skipped.length + ' skipped' : '') + '.' };
}

// POST setUserStatus (admin) — enable/disable without deleting the account.
function setUserStatus(params, authEmail) {
  requireAdmin(authEmail);
  var email  = usersKey(params.email);
  var status = (params.status || '').toString().toLowerCase() === 'disabled' ? 'disabled' : 'active';
  if (isAdminEmail(email) && status === 'disabled') {
    return { status: 'error', message: 'You cannot disable an admin account.' };
  }
  return withRowLockOrThrow(function () {
    var users = readJsonLocked('users.json');
    var rec = users ? users[email] : null;
    if (!rec) return { status: 'error', message: 'No account found for ' + email + '.' };
    rec.status = status;
    if (status === 'disabled') rec.disabledBy = 'admin';
    else delete rec.disabledBy;
    writeJsonLocked('users.json', users);

    // Revoke rather than checking Status on every authenticated request.
    if (status === 'disabled') {
      var sess = readJsonLocked('sessions.json');
      if (sess && sess.tokens && revokeSessionsForIn(sess, email)) writeJsonLocked('sessions.json', sess);
      var devs = readJsonLocked('devices.json');
      if (devs && devs.devices && revokeDevicesForIn(devs, email)) writeJsonLocked('devices.json', devs);
      revokeCodesForIn(email);
    }
    // `status` is the success/failure word every caller tests — so the account's
    // new state travels as `userStatus`, NOT as a second `status` key. A duplicate
    // key here silently overwrote the 'ok' with 'disabled' and nothing noticed.
    return { status: 'ok', userStatus: status, email: email, message: email + ' is now ' + status + '.' };
  });
}

// POST saveDepartment (admin) — create a department, or update the sections it
// switches OFF.
//
// The grid posts TICKS, and a tick means "edit is ON". What is STORED is the
// complement, so `params.revokes` names the sections switched off.
function saveDepartment(params, authEmail) {
  requireAdmin(authEmail);
  var name = (params.name || '').toString().trim();
  var key  = deptKeyFromName((params.key || '').toString().trim() || name);
  if (!name && !key) return { status: 'error', message: 'A department needs a name.' };
  if (!key) return { status: 'error', message: 'Could not derive a key from that name — use letters or digits.' };

  // ⚠ `params.revokes` ABSENT is NOT the same as '{}'. Absent means the client does not
  // speak this field at all — a shell cached from before the v95 flip, whose grid still
  // posts section grants. Treating absent as '{}' would CLEAR every revoke and silently
  // hand edit back to everyone in the department, which is the worst outcome available
  // anywhere in this change; and honouring the old grants instead would leave an admin
  // unticking a box and nothing happening, which is the second worst. So a body that
  // does not mention `revokes` is REFUSED rather than guessed at — the same shape as
  // saveSection's own "Reload the app" guard on a stale shell.
  if (params.revokes === undefined || params.revokes === null) {
    return { status: 'error',
             message: 'This Access screen is out of date and cannot change permissions safely. Reload the app, then try again.' };
  }
  var posted = {};
  try { posted = JSON.parse(params.revokes || '{}'); } catch (e) { posted = {}; }

  // Filtered to SECTION_KEYS at the WRITE end, so a hand-crafted body cannot store a
  // revoke against OVERVIEW_KEY and take the Overview away from a Triager.
  // departmentCapabilities() filters again on the way out — either end alone would do,
  // and both, because the keys this map may name are exactly the keys a reader may act on.
  var sectionRevokes = {};
  SECTION_KEYS.forEach(function (s) { if (posted[s]) sectionRevokes[s] = true; });

  return withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json') || { departments: {}, memberships: {} };
    if (!store.departments) store.departments = {};
    if (!store.memberships) store.memberships = {};
    var existed = !!store.departments[key];
    var prev    = store.departments[key] || {};
    store.departments[key] = {
      name:      name || key,
      active:    (params.active === 'no' ? 'no' : 'yes'),
      revokes:   sectionRevokes,
      // Triage is its own posted field now, stored OUTSIDE both maps so no code walking
      // them can mistake Triage for a section. It used to be read out of the posted
      // `grants`; that was the last consumer of the field, and it is gone.
      triage:    params.triage === true || String(params.triage) === 'true',
      // ⚠ CARRIED THROUGH UNTOUCHED, never rebuilt from params. `grants` is frozen
      // legacy data that nothing reads, and the only reason it survives at all is that
      // a rollback to the pre-v95 backend needs it intact. Rebuilding it from a body
      // that no longer posts it would quietly destroy that rollback.
      grants:    prev.grants || {},
      updatedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
      updatedBy: authEmail
    };
    // Replaces ONE key. Writing the whole departments object would delete every other
    // department, and with it every revoke in the company.
    writeJsonLocked('access.json', store);
    return { status: 'ok', key: key, message: (existed ? 'Saved ' : 'Created ') + key };
  });
}

// POST deleteDepartment (admin) — remove the department AND every membership edge
// naming it, so no one keeps edit rights through a department that no longer exists.
function deleteDepartment(params, authEmail) {
  requireAdmin(authEmail);
  var key = (params.key || '').toString().trim();
  if (!key) return { status: 'error', message: 'Department key required.' };
  return withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json');
    if (!store || !store.departments || !store.departments[key]) {
      return { status: 'ok', message: 'No such department: ' + key };
    }
    delete store.departments[key];
    // Every membership naming it goes too. Removing the edges here is what stops a
    // dangling membership from resurrecting the grants if the key is ever recreated.
    Object.keys(store.memberships || {}).forEach(function (email) {
      var list = store.memberships[email];
      if (!(list instanceof Array)) return;
      var kept = list.filter(function (k) { return String(k).trim() !== key; });
      if (kept.length) store.memberships[email] = kept;
      else delete store.memberships[email];
    });
    writeJsonLocked('access.json', store);
    return { status: 'ok', message: 'Deleted ' + key };
  });
}

// POST setUserDepartments (admin) — replace one person's department memberships.
function setUserDepartments(params, authEmail) {
  requireAdmin(authEmail);
  var email = usersKey(params.email);
  if (!email) return { status: 'error', message: 'Email required.' };
  var keys = [];
  try { keys = JSON.parse(params.departments || '[]'); } catch (e) { keys = []; }
  if (!(keys instanceof Array)) keys = [];
  keys = keys.map(function (k) { return String(k).trim(); }).filter(Boolean);

  return withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json') || { departments: {}, memberships: {} };
    if (!store.memberships) store.memberships = {};
    // ONE key assignment, replacing exactly this person's list. The sheet version
    // deleted then re-appended rows; here the previous list is simply gone.
    if (keys.length) store.memberships[email] = keys;
    else delete store.memberships[email];
    writeJsonLocked('access.json', store);
    return { status: 'ok', email: email, departments: keys, message: email + ': ' + keys.length + ' department(s)' };
  });
}

// POST purgeUsers (admin) — the "treat this as new development" reset: remove
// every account except the admins.
//
// IRREVERSIBLE, so it is deliberately TWO calls in one endpoint:
//
//   params.dryRun === '1'  → plan only. Returns the rows that WOULD go, deletes
//                            nothing. This is what the UI calls first, so the
//                            admin can copy the backup before anything is lost.
//   otherwise              → deletes exactly that plan.
//
// It used to do both at once: the rows were deleted and the "backup" came back in
// the same response, so a dropped connection or a closed tab meant the only record
// of what had existed was gone along with the accounts — while the UI told the
// admin the rows were "shown below first". A response is not a backup. Nothing is
// destroyed now until a human has seen the list.
function purgeUsers(params, authEmail) {
  requireAdmin(authEmail);
  if (String(params.confirm || '') !== 'PURGE') {
    return { status: 'error', message: 'Refused: confirmation text did not match.' };
  }
  var dryRun = String(params.dryRun || '') === '1';

  return withRowLock(function () {
    // Pass 1 — PLAN ONLY. No writes. Read through the lock so the plan describes
    // the exact snapshot the delete pass will act on.
    var users = readJsonLocked('users.json') || {};
    var access = readJsonLocked('access.json') || {};
    var memberships = access.memberships || {};

    var plan = [];
    Object.keys(users).forEach(function (email) {
      if (!email.trim() || isAdminEmail(email)) return;
      var rec = users[email] || {};
      plan.push({
        email: email,
        name: userField(rec, 'Name'),
        createdBy: userField(rec, 'Created By'),
        createdAt: asDate(userField(rec, 'Created At'))
          ? Utilities.formatDate(asDate(userField(rec, 'Created At')), 'Asia/Kolkata', 'dd-MMM-yyyy') : ''
      });
    });
    // Sorted so the dry-run list and the confirm count are stable and readable —
    // a JSON object's key order is insertion order, not alphabetical.
    plan.sort(function (a, b) { return a.email < b.email ? -1 : (a.email > b.email ? 1 : 0); });

    if (dryRun) {
      // Counts only, plus the list. Nothing is written and nothing is locked in.
      var edgeCount = Object.keys(memberships).filter(function (e) {
        return e.trim() && !isAdminEmail(e);
      }).length;
      return { status: 'ok', dryRun: true, removed: plan, count: plan.length,
               blankRows: 0, edges: edgeCount,
               message: 'Nothing deleted. ' + plan.length + ' account(s), '
                        + edgeCount + ' membership(s) would be removed. Copy the list, then confirm.' };
    }

    // Pass 2 — delete exactly what was planned.
    // If the caller reviewed a list, refuse when the world has changed under it:
    // an irreversible delete must remove what was SEEN, or nothing at all.
    var expect = (params.expect === undefined || params.expect === '') ? null : Number(params.expect);
    if (expect !== null && expect !== plan.length) {
      return { status: 'error', message: 'The account list changed while you were reviewing it ('
               + plan.length + ' now, ' + expect + ' when you looked). Nothing was deleted — review it again.' };
    }

    // The rollback path. Written BEFORE the first destructive write, as a new file
    // — the sheet version kept a dated backup tab for exactly this, and Drive
    // revision history is not a durable substitute for these files.
    var backup = snapshotStore('purge-users', ['users.json', 'access.json', 'sessions.json']);

    plan.forEach(function (p) { delete users[p.email]; });
    writeJsonLocked('users.json', users);

    // Every membership for a removed account goes too.
    Object.keys(memberships).forEach(function (e) {
      if (!e.trim() || isAdminEmail(e)) return;
      delete memberships[e];
    });
    access.memberships = memberships;
    // The customer scope is a grant like any membership: a purged account must
    // not leave a stale company scope that a later account on the same address
    // would inherit. Purge removes every non-admin account, so every non-admin
    // customer scope goes with them.
    if (access.customers && typeof access.customers === 'object') {
      Object.keys(access.customers).forEach(function (e) {
        if (!e.trim() || isAdminEmail(e)) return;
        delete access.customers[e];
      });
    }
    writeJsonLocked('access.json', access);

    // And every outstanding code, so an unexpired 8-hour sign-in code cannot
    // mint a staff session for a removed address (or a re-created one).
    var codeRaw = readJsonLocked('codes.json');
    if (codeRaw && codeRaw.entries instanceof Array) {
      var keptCodes = codeRaw.entries.filter(function (e) { return e && isAdminEmail(e.email); });
      if (keptCodes.length !== codeRaw.entries.length) {
        writeJsonLocked('codes.json', { entries: keptCodes });
      }
    }

    // And every session, so a still-open tab can't keep working on a dead account.
    // Admins are spared here for the same reason their accounts are: revoking the
    // admin running this would sign them out mid-purge.
    var sess = readJsonLocked('sessions.json');
    if (sess && sess.tokens) {
      var now = Date.now();
      Object.keys(sess.tokens).forEach(function (t) {
        var s = sess.tokens[t];
        if (!s || s.revokedAt) return;
        if (!usersKey(s.email) || isAdminEmail(s.email)) return;
        s.revokedAt = now;
      });
      writeJsonLocked('sessions.json', sess);
    }

    // Quick-unlock device tokens die with the accounts too: a later account that
    // reuses the same mailbox must not inherit an old device's permanent bypass.
    var devs = readJsonLocked('devices.json');
    if (devs && devs.devices) {
      var devChanged = false;
      Object.keys(devs.devices).forEach(function (t) {
        var d = devs.devices[t];
        if (!d || isAdminEmail(d.email)) return;
        delete devs.devices[t];
        devChanged = true;
      });
      if (devChanged) writeJsonLocked('devices.json', devs);
    }

    return { status: 'ok', removed: plan, count: plan.length, backup: backup,
             message: 'Removed ' + plan.length + ' account(s). Admins were kept. Backup: ' + backup };
  });
}
// Reads Form Responses tab from IR Repository and returns IR list, latest first
// ──────────────────────────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────
// ACTION: listIRs
// Returns the IR Repository's Form Responses tab as a raw GRID — the header row
// followed by every data row, exactly as the sheet DISPLAYS them.
//
// Two things about this shape are deliberate, and both are load-bearing.
//
// 1. IT IS A GRID, NOT A LIST OF RECORDS. The frontend used to build these records
//    from a CSV it fetched ANONYMOUSLY from Google's gviz endpoint, because that
//    needed no login. That made every row of this sheet readable by anyone holding
//    the address — and the address is written in app.js, which a client's browser
//    downloads. The read is now token-gated like every other read here. Returning
//    the grid rather than records is what keeps that change small: mapSheetRows()
//    in app.js stays the ONLY thing that knows how a column becomes a field, so the
//    header-substring table is not duplicated here and cannot drift from it.
//
// 2. IT CARRIES NO STATUS. `__IRS__` (irs.json) owns the workflow; the sheet is the
//    customer's own words and nothing else. This used to merge in a status from the
//    app store, which meant the list read had two answers for one question — the
//    same split-brain the status bridge was cut to end. The sheet's Col D still
//    travels, as an ordinary grid cell, but the frontend no longer reads it as a
//    stage at all: since 2026-10-03 every ticket starts Open and the first stage a
//    ticket holds is one a person allotted. Col D is kept as `initialStatus`.
//
// 3. A CUSTOMER'S LIST IS NARROWED HERE, ON THE SERVER. This is the one read that
//    hands out every customer's name, email and phone, so filtering it in the
//    browser would still have posted all of it to their machine. The scope is read
//    from access.json — one memoised read, and the only store this action touches;
//    the "reads no store" rule below is about `__IRS__`, and this does not weaken it.
// ── APP-OWNED IR INTAKE ──────────────────────────────────────────────────────
// New IRs created in the app live in the registry, not the Form Responses tab.
// listIRs appends them to the sheet grid so the existing mapper sees one shape.
var APP_INTAKE_COLUMNS = [
  { key: 'irNumber',               needles: ['ir number'] },
  { key: 'dateRaised',             needles: ['timestamp', 'raised on'] },
  { key: 'incidentDate',           needles: ['date of incident'] },
  { key: 'droneId',                needles: ['drone serial', 'serial no', 'drone id'] },
  { key: 'droneModel',             needles: ['drone model'] },
  { key: 'companyName',            needles: ['where do you work', 'company name'] },
  { key: 'customerName',           needles: ["who's reporting", 'reported by'] },
  { key: 'contactPhone',           needles: ['contact phone', 'phone'] },
  { key: 'contactEmail',           needles: ['email address'] },
  { key: 'spoc',                   needles: ['spoc'] },
  { key: 'issueType',              needles: ['what support', 'support required'] },
  { key: 'issueDesc',              needles: ['please describe', 'description'] },
  { key: 'incidentLocationWeather',needles: ['incident location and weather'] },
  { key: 'evidenceFormN',          needles: ['attach files from the incident', 'incident files'] },
  { key: 'evidenceFormQ',          needles: ['attach screenshot of uav forecast', 'uav forecast'] },
  { key: 'summaryLink',            needles: ['summary'] }
];

function appIntakeRow(header, rec) {
  var fields = (rec && rec.fields && typeof rec.fields === 'object') ? rec.fields : {};
  var row = new Array(header.length);
  var h = (header || []).map(function (v) { return String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim(); });
  for (var c = 0; c < header.length; c++) {
    var val = '';
    for (var k = 0; k < APP_INTAKE_COLUMNS.length; k++) {
      var col = APP_INTAKE_COLUMNS[k];
      if (col.needles.some(function (n) { return h[c].indexOf(n) > -1; })) {
        val = fields[col.key] == null ? '' : String(fields[col.key]);
        break;
      }
    }
    row[c] = val;
  }
  return row;
}

function appIRRows(grid) {
  if (!grid || !grid.length) return grid || [];
  var out = grid.slice();
  var header = grid[0] || [];
  var irCol = irNumberColumnIndex(header);
  if (irCol < 0) return out;
  var seen = {};
  for (var r = 1; r < out.length; r++) {
    var n = normalizeIRNumber((out[r] || [])[irCol]);
    if (n) seen[n] = true;
  }
  var reg = null;
  try { reg = irRegistry(); } catch (e) { reg = null; }
  if (!reg) return out;
  Object.keys(reg.irs).sort().forEach(function (k) {
    var rec = reg.irs[k];
    if (!rec || rec.source !== 'app' || !rec.fields) return;
    var ir = normalizeIRNumber(rec.irNumber || k);
    if (!ir || seen[ir]) return;
    out.push(appIntakeRow(header, rec));
    seen[ir] = true;
  });
  return out;
}

function appNextIRNumber(current) {
  var max = 0;
  Object.keys(current || {}).forEach(function (k) {
    var m = /^IR(\d+)$/.exec(normalizeIRNumber(k) || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  // Do not wrap at IR999: keep growing into four digits rather than reusing an
  // active number and overwriting its registry record.
  return 'IR' + String(max + 1).padStart(3, '0');
}

function appSummaryText(ir, fields) {
  var lines = ['IR Summary', 'IR Number: ' + ir];
  Object.keys(fields).forEach(function (k) {
    if (k === 'summaryLink' || k === 'irNumber') return;
    var v = String(fields[k] == null ? '' : fields[k]).trim();
    if (v) lines.push(k + ': ' + v);
  });
  return lines.join('\n');
}

function createIRFromApp(params, authEmail) {
  var access = getEffectiveAccess(authEmail);
  var isCustomer = access.role === 'customer';
  var company = isCustomer ? String(access.customerOf || '').trim()
                           : String(params.companyName || '').trim();
  if (!company) throw new Error('A company is required to raise an IR.');
  var model = String(params.droneModel || '').trim();
  if (!model) throw new Error('Select the product or UAS model.');
  var modelKey = model.toUpperCase().replace(/[^A-Z0-9]/g, '');
  var isAgisoft = modelKey.indexOf('AGISOFT') > -1;
  var isRs2 = modelKey === 'OTHERRS2' || modelKey === 'RS2';
  var isAccessory = modelKey === 'OTHERACCESSORY' || modelKey === 'ACCESSORY';
  var accessoryName = String(params.accessoryName || '').trim().slice(0, 120);
  if (isAccessory && !accessoryName) throw new Error('Name the accessory or product you are reporting.');
  var displayModel = isAccessory ? ('Other accessory - ' + accessoryName)
                   : isAgisoft ? 'AGISOFT (software)'
                   : isRs2 ? 'RS2 (accessory)'
                   : model;

  // AGISOFT is software and carries no serial at all. RS2 is an accessory with its own
  // RS2-XXX serial. Any other accessory (battery, charger, bag, propeller...) needs a
  // name and no serial. The rest are airframes and follow the normal rules.
  var serial = '';
  if (isAgisoft || isAccessory) {
    serial = '';
  } else if (isRs2) {
    serial = assertSerialForModel(model, params.droneSerial);
    if (!serial) throw new Error('Enter the RS2 serial number.');
  } else if (String(params.serialFromFleet || '') === '1') {
    // A serial picked from the company's own fleet is authoritative: the desk recorded
    // it, so the format check that guards a hand-typed value must not reject it. The
    // ownership check below still proves it is this company's aircraft.
    serial = canonicalSerialValue(params.droneSerial);
  } else {
    serial = params.serialSuffix
      ? serialForModelSuffix(model, params.serialSuffix)
      : assertSerialForModel(model, params.droneSerial);
  }
  if (!serial && !isAgisoft && !isAccessory) throw new Error('Enter the UAS serial number.');
  // A customer may only report against an aircraft the company actually holds. The
  // list is the portal profile's fleet, which the desk controls. When the fleet is
  // empty (not seeded yet) manual entry is allowed rather than blocking the report.
  // AGISOFT (software), RS2 (accessory) and any other accessory are outside that list.
  if (isCustomer && !isAgisoft && !isRs2 && !isAccessory && customerFleet(company).length &&
      !customerFleetHasSerial(company, serial)) {
    throw new Error('UAS serial "' + serial + '" is not registered to your company. ' +
                    'Choose one of your aircraft from the list, or ask Customer Relations to add it.');
  }
  var issueDesc = String(params.issueDesc || '').trim();
  if (!issueDesc) throw new Error('Describe the problem before submitting.');
  var ownEmail = usersKey(authEmail);
  var contactEmail = String(params.contactEmail || '').trim() || ownEmail;
  // Acknowledgements are outbound mail from Indrones. A customer may use their
  // own account address or an approved internal/existing address, never an
  // arbitrary external mailbox (which would turn createIR into a mail relay).
  if (!validEmail(contactEmail)) throw new Error('Enter a valid contact email address.');
  if (contactEmail !== ownEmail && !isMailRecipientAllowed(contactEmail)) {
    throw new Error('Acknowledgements can only be sent to your own account email or an approved Indrones address.');
  }
  var customerName = isCustomer
    ? String((findUser(usersKey(authEmail)) && userField(findUser(usersKey(authEmail)), 'name')) || authEmail).trim()
    : String(params.customerName || '').trim();
  var reporterTeam = String(params.reporterTeam || '').trim();
  var reporterIsEmployee = /@indrones\.com$/i.test(usersKey(authEmail));

  // Bound the evidence list BEFORE any decode/upload work. Each file is capped at
  // 50 MB and the whole submission at 20 files / 100 MB so one request cannot make
  // an Apps Script run spend its whole time decoding and creating Drive files.
  var files = params.files instanceof Array ? params.files : [];
  if (files.length > 20) throw new Error('Attach at most 20 files to one IR.');
  var totalUploadBytes = 0;
  files.forEach(function (f) {
    if (!f || !f.name || !f.base64) return;
    var bytes = Math.floor(String(f.base64).length * 3 / 4);
    if (bytes > 50 * 1024 * 1024) {
      throw new Error('"' + f.name + '" is larger than 50 MB.');
    }
    totalUploadBytes += bytes;
    if (totalUploadBytes > 100 * 1024 * 1024) {
      throw new Error('Attached files add up to more than 100 MB.');
    }
  });

  // SAMPLE MODE (?sample=1 in the portal). The owner may test the whole form and the
  // email without touching master data: nothing is uploaded, no IR number is drawn, no
  // folder, summary doc, registry row or coverage row is written. The only side effect
  // is one email to the reporter (the session's own address), from the deployment
  // account, with no CC - exactly the rule given on 2026-11-08.
  if (String(params.sample || '') === '1') {
    if (!perUserHourQuota(authEmail, 'sample', 5))
      return { status: 'error', message: 'Too many sample reports this hour - try again later.' };
    var sampleRef = 'SAMPLE-' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd-HHmmss');
    var sampleFields = {
      irNumber: sampleRef,
      incidentDate: String(params.incidentDate || '').trim(),
      incidentTime: String(params.incidentTime || '').trim(),
      droneId: serial,
      droneModel: displayModel,
      accessoryName: isAccessory ? accessoryName : '',
      companyName: company,
      customerName: customerName,
      contactPhone: String(params.contactPhone || '').trim(),
    contactEmail: contactEmail,
    spoc: String(params.spoc || '').trim(),
    reporterTeam: reporterIsEmployee ? reporterTeam : '',
    issueType: String(params.issueType || '').trim(),
      issueDesc: issueDesc,
      incidentLocationWeather: String(params.incidentLocationWeather || '').trim(),
      courierTracking: String(params.courierTracking || '').trim(),
      evidenceFormN: files.map(function (f) { return f && f.name; }).filter(Boolean).join(', ')
    };
    var sampleSent = contactEmail
      ? sendIrAcknowledgement(contactEmail, sampleFields, sampleRef, true)
      : false;
    return { status: 'ok', irNumber: sampleRef, sample: true,
             message: sampleSent
               ? 'Sample emailed to ' + contactEmail + '. No IR was created.'
               : 'Sample checked, but the email could not be sent.' };
  }

  // Real submissions create Drive folders/files and send acknowledgement mail, so
  // throttle them per user and per company before reserving an IR or touching Drive.
  if (!perUserHourQuota(authEmail, 'createir', isCustomer ? 20 : 100)) {
    return { status: 'error', message: 'Too many incident reports this hour - try again later.' };
  }
  if (isCustomer && !perUserHourQuota('company:' + company, 'createir-co', 60)) {
    return { status: 'error', message: 'Too many incident reports from your company this hour - try again later.' };
  }

  var now = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
  // The IR number is chosen and RESERVED atomically under the script lock. All
  // Drive work (folder, uploads, summary/share, coverage) happens OUTSIDE it so
  // one request's files cannot hold the global lock across slow Drive operations.
  var ir = withRowLockOrThrow(function () {
    // Re-check customer scope and active status INSIDE the reservation lock so a
    // disable/reassignment that landed while this request was in flight cannot
    // reserve a real IR under the old company.
    if (isCustomer) {
      var freshAcc = readJsonLocked('access.json') || {};
      var freshScope = String((freshAcc.customers && freshAcc.customers[usersKey(authEmail)]) || '').trim();
      if (!freshScope || !sameCompany(freshScope, company))
        throw new Error('Forbidden: your account scope changed - try again.');
      var freshUsers = readJsonLocked('users.json') || {};
      var freshRec = freshUsers[usersKey(authEmail)];
      if (!freshRec || String(userField(freshRec, 'status') || 'active').toLowerCase() === 'disabled')
        throw new Error('Forbidden: this account is not active.');
    }
    readJsonLocked(IR_REGISTRY_FILE);
    var next = appNextIRNumber(currentIRRegistry());
    var reg = readJsonLocked(IR_REGISTRY_FILE);
    if (!reg || typeof reg !== 'object') reg = { irs: {} };
    if (!reg.irs || typeof reg.irs !== 'object') reg.irs = {};
    reg.irs[next] = {
      irNumber: next, source: 'app', status: 'reserved',
      folderId: '', summaryFileId: '', emailThreadId: '', emailMessageId: '',
      createdBy: usersKey(authEmail), createdAt: now, updatedAt: now,
      reserved: true, fields: {}
    };
    writeJsonLocked(IR_REGISTRY_FILE, reg);
    return next;
  });
  var fields = {
    irNumber: ir,
    dateRaised: now,
    incidentDate: String(params.incidentDate || '').trim(),
    incidentTime: String(params.incidentTime || '').trim(),
    droneId: serial,
    droneModel: displayModel,
    accessoryName: isAccessory ? accessoryName : '',
    companyName: company,
    customerName: customerName,
    contactPhone: String(params.contactPhone || '').trim(),
    contactEmail: contactEmail,
    spoc: String(params.spoc || '').trim(),
    courierTracking: String(params.courierTracking || '').trim(),
    issueType: String(params.issueType || '').trim(),
    issueDesc: issueDesc,
    incidentLocationWeather: String(params.incidentLocationWeather || '').trim(),
    evidenceFormN: '',
    evidenceFormQ: '',
    summaryLink: ''
  };
  var result = null;
  var ack = null;
  try {
    var root = null;
    try {
      root = DriveApp.getFolderById(byIdFolderId());
    } catch (e) {
      throw new Error('The evidence folder is not accessible to the service account (' +
                      ((e && e.message) || e) + '). Run diagnosePreRelease() in the editor.');
    }
    var folder = null;
    try {
      folder = findOrCreateIRFolder(root, ir);
    } catch (e) {
      throw new Error('The IR folder could not be created under the evidence folder (' +
                      ((e && e.message) || e) + '). Run diagnosePreRelease() in the editor.');
    }
    var linksN = [], linksQ = [];
    files.forEach(function (f) {
      if (!f || !f.name || !f.base64) return;
      var mime = resolveMime(f.mimeType, f.name);
      var blob = Utilities.newBlob(Utilities.base64Decode(f.base64), mime, cleanFileName(ir + ' - ' + f.name));
      var uploaded = null;
      try {
        uploaded = folder.createFile(blob);
      } catch (e) {
        throw new Error('Evidence "' + f.name + '" could not be saved (' +
                        ((e && e.message) || e) + '). Run diagnosePreRelease() in the editor.');
      }
      try {
        uploaded.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {
        // The IR must still be raised: a sharing refusal (often a domain policy that
        // blocks public links) leaves the file in the folder for the desk. But the
        // customer who uploaded it must be able to open it, so fall back to sharing
        // the single file with the reporter's own address.
        Logger.log('Evidence link sharing failed for ' + f.name + ': ' + ((e && e.message) || e));
        try {
          if (contactEmail && /@/.test(contactEmail)) {
            uploaded.addViewer(contactEmail);
            Logger.log('Evidence "' + f.name + '" shared with reporter ' + contactEmail + '.');
          }
        } catch (e2) {
          Logger.log('Evidence viewer share failed for ' + f.name + ': ' + ((e2 && e2.message) || e2));
        }
      }
      (String(f.fieldId || '') === 'evidenceFormQ' ? linksQ : linksN).push(uploaded.getUrl());
    });
    fields.evidenceFormN = linksN.join(', ');
    fields.evidenceFormQ = linksQ.join(', ');
    var summary = null;
    try {
      summary = createSummaryDocInFolder(ir, folder, appSummaryText(ir, fields));
    } catch (e) {
      throw new Error('The summary document could not be created (' +
                      ((e && e.message) || e) + '). Run diagnosePreRelease() in the editor.');
    }
    fields.summaryLink = summary.getUrl();

    withRowLockOrThrow(function () {
      var reg = readJsonLocked(IR_REGISTRY_FILE);
      if (!reg || typeof reg !== 'object') reg = { irs: {} };
      if (!reg.irs || typeof reg.irs !== 'object') reg.irs = {};
      reg.irs[ir] = {
        irNumber: ir, source: 'app', status: 'active',
        folderId: folder.getId(), summaryFileId: summary.getId(),
        emailThreadId: '', emailMessageId: '',
        createdBy: usersKey(authEmail), createdAt: now, updatedAt: now, fields: fields
      };
      writeJsonLocked(IR_REGISTRY_FILE, reg);

      var cov = readEmailCoverage(root);
      if (!cov.irs[ir]) cov.irs[ir] = { ir: ir, status: 'not_processed', updatedAt: now };
      var covFile = emailCoverageFile(root, true);
      if (covFile) covFile.setContent(JSON.stringify(cov, null, 2));
    });

    result = { status: 'ok', irNumber: ir, summaryUrl: isCustomer ? '' : summary.getUrl(),
               message: 'IR ' + ir + ' raised.' };
    ack = { to: contactEmail, fields: fields, ir: ir,
            cc: irAcknowledgementCc(reporterIsEmployee, reporterTeam) };
  } catch (e) {
    // Release this request's reservation if it failed before finalizing. The guard
    // on status === 'reserved' guarantees another ticket's active row is untouched.
    try {
      withRowLockOrThrow(function () {
        var reg = readJsonLocked(IR_REGISTRY_FILE);
        if (reg && reg.irs && reg.irs[ir] && reg.irs[ir].status === 'reserved') {
          delete reg.irs[ir];
          writeJsonLocked(IR_REGISTRY_FILE, reg);
        }
      });
    } catch (e2) { /* best effort; a reserved row has no folder and is inert */ }
    throw e;
  }
  // The acknowledgement mail is sent AFTER the lock is released: MailApp is slow
  // and mailQuotaOk takes its own lock for the daily counter.
  if (ack && ack.to) {
    try { sendIrAcknowledgement(ack.to, ack.fields, ack.ir, false, false, ack.cc); }
    catch (e) { /* the IR exists even if the acknowledgement cannot be sent */ }
  }
  return result;
}
function listIRs(authEmail) {
  var grid = intakeGrid();
  grid = appIRRows(grid);

  // Deliberately NOT wrapped in try/catch. customerCompany() throws on a malformed
  // access.json, and for THIS action that throw is the correct answer: the choice is
  // between an error and possibly handing an outsider every row in the repository,
  // and only one of those is recoverable.
  var company = customerCompany(authEmail);
  // The Inspector's ledger rides on this read so no extra round trip is paid — and
  // BEFORE the grid is mapped on the other end, because the mapper applies it. It is
  // staff-only: a customer has no INSIGHTS and no correction buttons, and every entry
  // names the colleague who approved it.
  var corrections = company ? { items: {} } : publicCorrections();
  if (!company) return { status: 'ok', grid: grid, corrections: corrections };
  return { status: 'ok', grid: filterGridToCompany(grid, company), corrections: corrections };
}

// The intake sheet as a grid, exactly as the sheet DISPLAYS it. One place, because
// three actions now read it and a second copy of "open, find the tab, get the range"
// is a second place for a bounds bug.
function intakeSheet() {
  var ss  = SpreadsheetApp.openById(requireStoreId('irRepoSheetId'));
  return ss.getSheetByName(CONFIG.IR_REPO_TAB);
}

function intakeGrid(sheet) {
  var tab = sheet || intakeSheet();
  if (!tab) throw new Error('Tab "' + CONFIG.IR_REPO_TAB + '" not found in IR Repository.');

  var lastRow = tab.getLastRow();
  var lastCol = tab.getLastColumn();
  // An empty or header-only sheet is a real state, not an error: it must answer
  // "no records" rather than throw, or a fresh install can never load its list.
  if (lastRow < 1 || lastCol < 1) return [];

  // getDisplayValues, not getValues. The mapper on the other end is written against
  // the strings a CSV carries — that is what the client typed, and what the sheet
  // shows. getValues() hands back Date objects for the timestamp columns, which
  // arrive through JSON in a different shape entirely and would make a date column
  // read as unparseable. This is the half that makes the grid a faithful stand-in
  // for the CSV it replaces.
  return tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

// Which column of the intake header row holds the IR number. Substring, never a
// letter, for the same reason companyColumnIndex below is: the form's questions have
// been reworded before. -1 when it cannot tell, and every caller then treats that as
// "owns nothing" rather than "owns everything".
function irNumberColumnIndex(headerRow) {
  var header = (headerRow || []).map(function (h) { return String(h == null ? '' : h).toLowerCase(); });
  for (var c = 0; c < header.length; c++) {
    if (header[c].indexOf('ir number') > -1) return c;
  }
  return -1;
}

// An IR number as a KEY, not as it is spelled. The Sheet's IR Number column is free
// text a human types, and both "IR 483" and "IR483" are the same ticket — app.js's
// IR_NUMBER_RE accepts both on purpose. Matching on the raw string would let a
// customer be denied their own ticket because of one stray space, and would let a
// scope check silently miss. Normalising can only ever match MORE of a company's own
// rows; it is applied after the company filter, never before it.
function irKey(v) {
  return String(v == null ? '' : v).toUpperCase().replace(/\s+/g, '');
}

// ──────────────────────────────────────────────────────────────────────────────
// THE EMAIL HISTORY — one ticket's correspondence, read from `Email_Index`.
//
// WHAT THIS IS. `Email_Index` is a tab of the SAME spreadsheet `intakeGrid` already
// opens (`_store/ids.json` → irRepoSheetId), so this reads a file the app was already
// reading: no new folder, no sharing change, no OAuth scope, no second permission.
// It is the one genuinely large piece of legacy context the app had no code for —
// 2393 messages across two mailboxes, covering 370 of the 452 tickets — and it is
// **READ, never copied**. Nothing here writes. The tab is regenerated by its own
// crawl, which lives outside this repo and outside this app, so the app must never
// treat it as a store.
//
// THE COLUMNS ARE FOUND BY NAME, NOT BY POSITION. On 2026-10-09 the header row is
// exactly `IR_No | Thread_Id | Message_Id | Date | From | To | Subject | Preview |
// Direction | Mailbox`, but that is today's shape and the crawl is not this file's
// code. A fixed index would, on the day a column is inserted, silently shift every
// field by one — the failure app.js's INTAKE_FIELDS exists to prevent.
//
// **MATCHED EXACTLY, which is the one place this differs from the two header helpers
// above.** Those use substrings because a Google Form's questions get reworded. These
// ten names are machine-written by one script and are stable, and three of them are
// two to four characters long — a substring rule would let a future `Last To` or
// `From Name` column be claimed by the wrong needle, and that failure is **a wrong
// sender on every row**, not a blank one. Exact match means a renamed column answers
// "no email" instead of answering wrongly, which is the same direction `customerIRS`
// fails in and for the same reason: a blank is a support call, a wrong value is a lie.
//
// Rows come back in SHEET ORDER, not sorted, and deliberately so: `Date` is a display
// string whose format is not this function's to guess, and the caller already sorts
// the merged timeline by a parsed instant. Sorting here on a string it cannot parse
// would order the list by an accident of formatting.
var EMAIL_THREAD_CAP = 300;

// ── The email index, remembered per ticket ───────────────────────────────────────
// The same contract as the store-id cache above, for the same reason and with the
// same limits: a **speed-up and nothing else**. CacheService may evict at any moment
// and may refuse to answer at all; every use here is inside try/catch and any failure
// falls back to the sheet read it replaced. A cache that is empty, broken or missing
// costs latency, never correctness.
//
// WHY IT IS WORTH ONE. Answering for ONE ticket means reading the whole ~24,000-cell
// tab, and without this that read is paid on every single ticket open — a cost that
// grows with the crawl, on the screen the app is used from all day. The audit side of
// the timeline reads a ~40 KB file; this is the expensive half by an order of magnitude.
//
// KEYED PER TICKET, not for the whole tab, and that is forced rather than chosen: the
// full index is roughly 400 KB of JSON and CacheService allows **100 KB per key**, so
// the tab cannot be cached in one piece. Per ticket is also the shape the queries
// actually take — every caller asks about one IR.
//
// **ONE HOUR, NOT THE HOUSE SIX.** The store-id cache above may hold an id for six hours
// because a folder cannot move; this table is rewritten by a process outside this app,
// and someone who has just re-run the crawl has to be able to see the result. An hour
// still removes almost every repeat read inside a working session while keeping that
// delay short enough to explain. The staleness is stated here because it is the only
// way this function can be wrong.
var EMAIL_CACHE_TTL_SECONDS = 3600;

function emailThreadsKey(ticket) {
  // requireStoreId() FIRST, never inside the concatenation. If it threw here it would
  // be swallowed by the caller's try/catch and a failed lookup would be CACHED under
  // the literal key 'irth:undefined:IR409' — one misconfigured deploy poisoning the
  // cache for a ticket, and two deployments sharing a namespace they should not.
  return 'irth:' + requireStoreId('irRepoSheetId') + ':' + ticket;
}

// The cached answer for one ticket, or null. A null covers both "not cached" and
// "cached but unreadable": a corrupt entry must fall through to the sheet rather than
// propagate, so the parse failure is swallowed with the miss.
function cachedEmailThreads(ticket) {
  try {
    var raw = CacheService.getScriptCache().get(emailThreadsKey(ticket));
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function rememberEmailThreads(ticket, result) {
  try {
    CacheService.getScriptCache().put(emailThreadsKey(ticket), JSON.stringify(result), EMAIL_CACHE_TTL_SECONDS);
  } catch (e) { /* a cache that cannot be written costs latency, never correctness */ }
}

// A ticket's own email correspondence, oldest-first like the index itself.
//
// The wrapper exists so that EVERY exit is remembered, including the empty ones. A
// ticket with no threads is the COMMON case — 82 of the 452 have nothing in either
// mailbox — and those are exactly the reads that would otherwise pay a full sheet
// scan for a known-empty answer.
function listIRThreads(irNumber, authEmail) {
  var want = irKey(irNumber);
  if (!want) return { status: 'ok', messages: [], truncated: false };

  // The frontend may pass any IR; a customer's portal must not be able to read the
  // correspondence of another company's ticket. Staff see every IR, as everywhere
  // else. The scope check is before the cache: a cached ticket is still private.
  var access = getEffectiveAccess(authEmail);
  var company = access.customerOf || '';
  if (company && !customerOwnsIR(company, want))
    throw new Error('Forbidden: ' + want + ' is not one of your tickets.');

  // An empty answer is cached like any other. See the note below on why this is a
  // speed-up and nothing else.
  var hit = cachedEmailThreads(want);
  if (hit) return hit;

  var result = readEmailThreadsFromSheet(want);
  rememberEmailThreads(want, result);
  return result;
}

// The read itself, once the cache has missed. Never call this directly: it pays a
// full spreadsheet open and a full grid scan, and an absent ticket is not rare.
function readEmailThreadsFromSheet(want) {
  var tab = SpreadsheetApp.openById(requireStoreId('irRepoSheetId')).getSheetByName(CONFIG.IR_EMAIL_TAB);
  // A missing tab is a real state while the crawl is being rebuilt, and it must answer
  // "no email" rather than throw: an exception here would take the whole ticket view
  // down over a feature that is context, not content.
  if (!tab) return { status: 'ok', messages: [], truncated: false };

  var lastRow = tab.getLastRow();
  var lastCol = tab.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return { status: 'ok', messages: [], truncated: false };

  // getDisplayValues, like intakeGrid and for the same reason: the reader wants what
  // the sheet shows. The crawl wrote strings, and a Date object arriving through JSON
  // in a third shape would only give the client something else to fail to parse.
  var grid = tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var col = emailIndexColumns(grid[0]);
  if (col.ir < 0) return { status: 'ok', messages: [], truncated: false };

  var cell = function (row, i) { return i < 0 ? '' : String(row[i] == null ? '' : row[i]); };

  var out = [];
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    // irKey, not string equality: the Sheet's IR number is free text a human types,
    // and both "IR 483" and "IR483" are the same ticket. Matching raw would drop a
    // ticket's mail over one stray space — the caller's own reason for irKey existing.
    if (irKey(cell(row, col.ir)) !== want) continue;
    out.push({
      threadId:  cell(row, col.thread),
      messageId: cell(row, col.message),
      date:      cell(row, col.date),
      from:      cell(row, col.from),
      to:        cell(row, col.to),
      subject:   cell(row, col.subject),
      preview:   cell(row, col.preview),
      direction: cell(row, col.direction),
      mailbox:   cell(row, col.mailbox),
    });
  }

  // The crawl appends in IR order, so an IR's rows are contiguous and its LAST rows are
  // its newest — which makes a tail slice the newest messages even though nothing here
  // parsed a date. The cap is generous: the densest thread in the index is tens of
  // messages, and the response rides the same hop every other action pays for.
  var truncated = out.length > EMAIL_THREAD_CAP;
  if (truncated) out = out.slice(out.length - EMAIL_THREAD_CAP);

  return { status: 'ok', messages: out, truncated: truncated };
}

// Which column of the email index's header row holds each of the ten fields.
//
// EXACT (trimmed, lower-cased) matches, first column wins. See the note on
// listIRThreads for why this is not the substring rule the intake helpers use.
// Every field is -1 when absent, and every reader treats -1 as "this row has nothing
// for that field" rather than falling back to a neighbour's value.
function emailIndexColumns(headerRow) {
  var header = headerRow || [];
  var at = {};
  var has = function (k) { return Object.prototype.hasOwnProperty.call(at, k); };
  for (var c = 0; c < header.length; c++) {
    var h = String(header[c] == null ? '' : header[c]).trim().toLowerCase();
    if (h && !has(h)) at[h] = c;
  }
  var pick = function (name) { return has(name) ? at[name] : -1; };
  return {
    ir:        pick('ir_no'),
    thread:    pick('thread_id'),
    message:   pick('message_id'),
    date:      pick('date'),
    from:      pick('from'),
    to:        pick('to'),
    subject:   pick('subject'),
    preview:   pick('preview'),
    direction: pick('direction'),
    mailbox:   pick('mailbox'),
  };
}

// The IR numbers the intake sheet attributes to `company` — this customer's own
// tickets, as a lookup map. Reads the intake grid once.
//
// EMPTY WHEN IT CANNOT TELL. If the company column or the IR number column cannot be
// found by header substring, this returns {}, so a customer sees no tickets at all.
// That is the deliberate direction: a customer seeing an empty list is a support
// call, and a customer seeing somebody else's fleet is a breach.
// The scope is matched through the REGISTER, not against one string: companySheetNames
// turns it into the canonical name plus every spelling the intake sheet has used for
// the same organisation, so correcting a company's name cannot cost a customer their
// tickets. See companySheetNames — and note the direction of the failure is unchanged,
// because a scope that matches nothing still returns {} rather than everything.
function customerIRS(company) {
  var names = companySheetNames(company);
  if (!names.length) return {};
  var grid = intakeGrid();
  if (!grid || grid.length < 1) return {};
  var col = companyColumnIndex(grid[0]);
  if (col < 0) return {};
  var irCol = irNumberColumnIndex(grid[0]);
  if (irCol < 0) return {};

  var own = {};
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    if (!matchesAnyCompany(row[col], names)) continue;
    var k = irKey(row[irCol]);
    if (k) own[k] = true;
  }
  // App-created IRs live in the registry, not the intake sheet, and listIRs already
  // merges them in. If this scope check did not, the portal would list a ticket and
  // then refuse to open it with "not one of your tickets" — the exact bug this closes.
  try {
    var reg = irRegistry();
    Object.keys(reg.irs || {}).forEach(function (key) {
      var rec = reg.irs[key];
      if (!rec || typeof rec !== 'object') return;
      var fields = rec.fields || {};
      if (!matchesAnyCompany(fields.companyName, names)) return;
      var n = irKey(rec.irNumber || key);
      if (n) own[n] = true;
    });
  } catch (e) { /* an unreadable registry must not widen the scope */ }
  return own;
}

// Does this one ticket belong to this customer? Used by getPassbook, which is handed
// an IR number and cannot assume the frontend only offers it legitimate ones — the
// list is narrowed server-side precisely because the client is not trusted.
function customerOwnsIR(company, irNumber) {
  var k = irKey(irNumber);
  if (!k) return false;
  return customerIRS(company)[k] === true;
}

// The aircraft the company's portal profile holds. Empty is a real answer: until the
// desk seeds a fleet, a customer has nothing to pick from and must be able to type
// the serial manually. An unreadable store is treated the same way rather than
// blocking a report.
function customerFleet(company) {
  try { return portalProfileFor(company).fleet || []; }
  catch (e) { return []; }
}

function customerFleetHasSerial(company, serial) {
  var key = serialKey(serial);
  if (!key) return false;
  return customerFleet(company).some(function (f) {
    return serialKey(f && f.sn) === key;
  });
}


//
// BY SUBSTRING, never by letter. The form's questions have been reworded before and
// a fixed column index would then silently point at the wrong field — and a wrong
// column here does not produce a wrong number, it produces the WRONG CUSTOMER'S
// TICKETS. The needle is the same one mapSheetRows uses in app.js ('Where Do You
// Work'), so the two agree on which column company lives in; the extra candidates
// are the spellings a reworded form would plausibly use.
//
// Returns -1 when it cannot tell. The caller then returns NO ROWS rather than all of
// them — see filterGridToCompany.
function companyColumnIndex(headerRow) {
  var needles = ['where do you work', 'company name', 'company', 'organisation', 'organization'];
  var header = (headerRow || []).map(function (h) { return String(h == null ? '' : h).toLowerCase(); });
  for (var n = 0; n < needles.length; n++) {
    for (var c = 0; c < header.length; c++) {
      if (header[c].indexOf(needles[n]) > -1) return c;
    }
  }
  return -1;
}

// Keep the header row, keep only the rows belonging to `company`, and give up
// entirely if the company column cannot be found. Rows arrive as display strings
// exactly as the sheet shows them, so both sides of the comparison are normalised
// by sameCompany() — through the register's alias list, like customerIRS, so this
// reader and that one can never disagree about which rows are a company's.
function filterGridToCompany(grid, company) {
  if (!grid || grid.length < 1) return [];
  var col = companyColumnIndex(grid[0]);
  if (col < 0) return [];                 // cannot tell → withhold everything
  var names = companySheetNames(company);
  if (!names.length) return [];           // an empty scope is not "every company"
  var out = [grid[0]];
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    if (matchesAnyCompany(row[col], names)) out.push(row);
  }
  return out;
}

// ──────────────────────────────────────────────────────────────────────────────
// SENTINEL STORE ALLOWLIST
// ──────────────────────────────────────────────────────────────────────────────
// Sentinel (`__`-prefixed) irNumbers skip every per-section ACL check, which is
// what lets a new app store ship without a backend redeploy. The allowlist below
// IS the access control for them, and it is load-bearing rather than tidy:
//
// Before it, ANY signed-in account — including one with no edit grant anywhere —
// could write any `__` store through saveSection, and saveSection replaces the
// whole row. One POST could therefore:
//   • blank `__NUDGES__/all` and delete every comment on every ticket, company-wide
//   • rewrite `__IRS__/<ir>` status/assignee/priority — the fields the UI treats as
//     authoritative workflow state, so decision "edit comes from departments" was
//     simply not true for them
//   • rewrite the shared dropdowns, IQC zones and @-mention directory in `__CONFIG__`
//   • host arbitrary files in the company Drive under the deployer's quota
//
// Adding a store here is a deliberate act. Prefer the narrowest key list that
// works; '*' means "keyed by a real-world id" and still validates the shape.
var SENTINEL_SECTIONS = {
  // 'theme' is the site-wide appearance allowlist: { palettes: [...], default }.
  // It is read by every signed-in user (loadPaletteConfig in app.js) but written
  // only by an admin — the write gate is isAdminEmail, checked in saveSection, not
  // this list. Adding it here is what unlocks the write at all; until this ships
  // and the backend is redeployed, the admin UI's save is rejected.
  //
  // 'analyser' is the flight-log limits: { profiles: { S25: {...}, ... } }. Same
  // shape of gate — every signed-in user needs to READ it to score a log, and only
  // an admin may write it. It lives here rather than in dataflash.js because that
  // file is served from the PUBLIC site, and these numbers are Indrones' own.
  '__CONFIG__': ['team-directory', 'inward-options', 'iqc-config', 'theme', 'analyser'],
  '__NUDGES__': ['all'],
  '__IRS__':    '*',   // one row per IR number
  '__KB__':     '*'    // one row per article id (Stage 7 — not yet written)
};

function assertSentinelWritable(irNumber, sectionId) {
  var allowed = SENTINEL_SECTIONS[irNumber];
  if (!allowed) throw new Error('Unknown app store: ' + irNumber);
  var key = String(sectionId);
  if (allowed === '*') {
    // A real-world id, and nothing else: no whitespace, quotes or slashes, so a
    // key cannot escape its namespace or become a path segment in Drive.
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) throw new Error('Invalid key for ' + irNumber + ': ' + key);
    // __IRS__ keys are real IR numbers (they become audit subjects and ticket
    // state keys); a reserved name like 'signins' or 'PORTAL' must never be a
    // sectionId there.
    if (irNumber === '__IRS__' && !/^IR\d{1,6}$/.test(key)) throw new Error('Invalid IR key for __IRS__: ' + key);
    return;
  }
  if (allowed.indexOf(key) < 0) throw new Error('Unknown key for ' + irNumber + ': ' + key);
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: getPassbook
// Returns all saved section data for a given IR number
// ──────────────────────────────────────────────────────────────────────────────
function getPassbook(irNumber, authEmail) {
  if (!irNumber) throw new Error('irNumber is required.');

  var access = getEffectiveAccess(authEmail);
  // Everyone signed in has view on every section, so this filter no longer hides
  // anything today — it is kept as the seam that re-tightens reads in one line if
  // the owner ever wants view restricted again.

  var isSentinel = String(irNumber).indexOf('__') === 0; // __NUDGES__ / __CONFIG__ app stores

  // A CUSTOMER'S READ IS NARROWED HERE. Two different jobs, and both are needed.
  //
  // First the ticket: a customer opening a real IR must be holding one of their own.
  // The list is filtered server-side (listIRs), but this action is reachable directly
  // with any IR number, so the check has to exist on this side too — otherwise the
  // narrowing on the list is decoration. Out of scope THROWS rather than returning
  // empty: an empty answer is indistinguishable from a ticket that exists and has no
  // content yet, and the customer should be told plainly that it is not theirs.
  //
  // Second the sentinels, which bypass the section filter below entirely (`isSentinel`
  // short-circuits it). Left alone, `__CONFIG__` would hand this outsider the staff
  // team directory and the flight-log limits, and `__NUDGES__` every internal comment
  // on every ticket in the company. So the sentinel arm is reduced to what the portal
  // legitimately needs and nothing else — their own tickets' state, and the theme.
  var company = access.customerOf || '';
  var customerIRs = null;
  if (company) {
    if (!isSentinel) {
      if (!customerOwnsIR(company, irNumber))
        throw new Error('Forbidden: ' + irNumber + ' is not one of your tickets.');
    } else {
      customerIRs = customerIRS(company);
    }
  }

  // UNLOCKED read, deliberately. The frontend polls a store every 90 s per user, so
  // locking reads would put ~800 requests an hour in front of one lock, and a
  // slightly stale snapshot is already what today's version returns.
  var stored;
  if (isSentinel) {
    var storeFile = sentinelStoreFile(irNumber);
    if (!storeFile) throw new Error('Unknown app store: ' + irNumber);
    stored = readJson(storeFile) || {};

    if (company) stored = narrowSentinelForCustomer(irNumber, stored, customerIRs);
  } else if (/^IR\d+$/.test(String(irNumber))) {
    stored = readIR(irNumber, false).data;
  } else {
    // Not a sentinel and not an IR number: a junk value from a stale link or a
    // half-typed hash. Empty, exactly as the sheet version answered — reads are
    // tolerant; the WRITE path is where the shape is asserted.
    stored = {};
  }

  var sections = {};
  Object.keys(stored).forEach(function (secId) {
    // Hide real sections the caller can't view. Sentinel app stores (comments,
    // dropdown config) are shared app data — visible to any user with access.
    //
    // `secId !== OVERVIEW_KEY` is load-bearing and must not be "tidied" away.
    // The Overview is not a section: it is absent from SECTION_KEYS, so
    // getEffectiveAccess never puts a `sec-a` key in any permission map. Without
    // this allowance every non-admin would lose the Overview row — the CRM fields
    // AND the legacy activity log — while the admin, who is the one testing it,
    // would still see everything. Blank Overview for 18 people, looks fine to the
    // one person looking. The Overview is shared app data, like the sentinels.
    if (!isSentinel && secId !== OVERVIEW_KEY && access.role !== 'admin' && !canView(access.permissions, secId)) return;
    var fields = stored[secId];
    sections[secId] = (fields && typeof fields === 'object') ? fields : {};
  });

  // The evidence folder link is STAFF-ONLY. A customer's portal has its own ticket
  // view and must never be handed the internal folder: it holds email text and
  // internal attachments as well as the client's own uploads. Sentinel reads have
  // no IR folder at all.
  var folderUrl = (!isSentinel && /^IR\d+$/.test(String(irNumber)) && access.role !== 'customer')
    ? byIdIRFolderUrl(irNumber)
    : '';
  return { status: 'ok', sections: sections, folderUrl: folderUrl };
}

// Reduce a sentinel app store to what a CUSTOMER may see. Returns a new object; never
// mutates the one readJson handed over, which is memoised and shared for the rest of
// this execution and would otherwise leak the reduction into every later caller.
//
// This is an ALLOWLIST, deliberately, not a blacklist of things to remove. A new key
// added to a store later — a new internal note field on a ticket, a new config
// namespace — is invisible to a customer by default and has to be admitted on purpose.
// A blacklist would leak it silently, and nothing in the codebase would look wrong.
function narrowSentinelForCustomer(irNumber, stored, ownIRs) {
  var src = (stored && typeof stored === 'object') ? stored : {};

  // Their own tickets' workflow state, and only the four facts the portal shows
  // (the fourth is the customer's own rating — added in v20).
  if (String(irNumber) === '__IRS__') {
    var out = {};
    Object.keys(src).forEach(function (key) {
      if (!ownIRs || ownIRs[irKey(key)] !== true) return;
      var rec = src[key];
      if (!rec || typeof rec !== 'object') return;
      var one = {};
      // The stage the desk has set, who is carrying it, and when it last moved.
      if (rec.status   != null) one.status   = rec.status;
      if (rec.assignee != null) one.assignee = rec.assignee;
      if (rec.updatedAt!= null) one.updatedAt= rec.updatedAt;
      // The customer's OWN rating, so the portal can show what they said and not offer
      // them the stars again. Nothing else about the row leaves — no notes, no fields.
      if (rec.rating   != null) one.rating   = rec.rating;
      out[key] = one;
    });
    return out;
  }

  // The theme, and nothing else. `__CONFIG__` also carries the staff team directory,
  // the inward/dropdown options, the IQC zones and the flight-log limits — every one
  // of them internal, and the log limits are the ones the owner asked to keep in the
  // machine and out of the repo entirely.
  if (String(irNumber) === '__CONFIG__') {
    return { theme: src.theme };
  }

  // Internal comment threads, and the knowledge base. Both are staff surfaces; the
  // portal's own input channel is the two Google Forms, by the owner's decision.
  return {};
}

// ──────────────────────────────────────────────────────────────────────────────
// The MIME type of an uploaded file, decided by its NAME first.
//
// This exists because trusting the browser's `File.type` alone silently lost
// uploads. Android's document picker — and several camera apps — hand Chrome a
// file they cannot type, so `File.type` arrives as '' (or a generic
// application/octet-stream) even for a plain JPEG. The upload loop used to skip
// any file without a MIME type, so on those phones the photo was dropped on the
// floor while the save still reported success: the thumbnail was there before
// saving and gone after a reload, with nothing to explain it. The owner hit
// exactly this on two phones.
//
// So the extension is the primary source and the declared type is the fallback,
// never the reverse. A wrong-but-plausible type (octet-stream) is what makes a
// Drive file refuse to preview, so a name we recognise always wins.
// ──────────────────────────────────────────────────────────────────────────────
function mimeFromName(name) {
  var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  var map = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg',
    png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
    heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
    pdf: 'application/pdf'
  };
  return m ? (map[m[1]] || '') : '';
}
function resolveMime(declared, name) {
  var d = String(declared || '');
  var generic = !d || d === 'application/octet-stream' || d === 'binary/octet-stream';
  var byName = mimeFromName(name);
  if (generic && byName) return byName;
  return d || byName || 'application/octet-stream';
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: saveSection
// Saves form fields + uploads files to Google Drive under IR/Section folder
// ──────────────────────────────────────────────────────────────────────────────
// Revoke public link-sharing on a Drive file URL once it is removed from a
// section attachment list or the customer library. Best-effort: a Drive error
// must not undo the save that already committed the removal.
function driveIdFromUrlForRevoke(url) {
  var s = String(url || '');
  var m = s.match(/\/file\/d\/([^/?#]+)/) || s.match(/[?&]id=([^&#]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

function revokeDriveUrl(url) {
  var id = driveIdFromUrlForRevoke(url);
  if (!id) return false;
  try {
    var file = DriveApp.getFileById(id);
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    return true;
  } catch (e) { return false; }
}

function collectRemovedDriveUrls(oldUrls, newUrls) {
  var keep = {};
  (newUrls || []).forEach(function (u) { if (u) keep[String(u).trim()] = true; });
  var out = [];
  (oldUrls || []).forEach(function (u) {
    var s = String(u || '').trim();
    if (s && !keep[s] && out.indexOf(s) < 0) out.push(s);
  });
  return out;
}

function urlListOf(v) {
  return String(v == null ? '' : v).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
}

// Voice-note links are Drive URLs only. Drop javascript:/data:/other schemes at
// the write boundary as well as re-checking them in the renderer (stored-XSS).
function sanitizeAudioLinksIn(fields) {
  if (!fields || typeof fields !== 'object') return;
  Object.keys(fields).forEach(function (k) {
    if (!/_audio_links$/.test(k)) return;
    var vals = String(fields[k] == null ? '' : fields[k]).split(',')
      .map(function (x) { return x.trim(); })
      .filter(function (x) { return /^https?:\/\//i.test(x); });
    if (vals.length) fields[k] = vals.join(', ');
    else delete fields[k];
  });
}

// Non-Triage staff may only record section progress through __IRS__. A whole-row
// post must never let them rewrite status, assignee, priority, category or the
// customer rating - those stay with Triage/admin and the rateIR endpoint. Rating
// fields are also preserved for Triage saves so a stale browser row cannot erase
// a customer's rating.
function mergeIRWorkflowSave(fields, existing, freshAccess) {
  var out = fields;
  if (freshAccess.role !== 'admin' && !freshAccess.triage) {
    out = {};
    Object.keys(existing).forEach(function (k) { out[k] = existing[k]; });
    ['done', 'na'].forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(fields, k)) return;
      var arr = Array.isArray(fields[k]) ? fields[k] : [];
      var seen = {};
      var clean = [];
      arr.forEach(function (rawId) {
        var id = String(rawId);
        if (SECTION_KEYS.indexOf(id) > -1 && !seen[id]) { seen[id] = true; clean.push(id); }
      });
      out[k] = clean;
    });
    out.updatedAt = fields.updatedAt || existing.updatedAt;
    out.updatedBy = fields.updatedBy || existing.updatedBy;
  }
  ['rating', 'ratedAt', 'ratedBy'].forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(existing, k)) out[k] = existing[k];
    else delete out[k];
  });
  return out;
}

function saveSection(irNumber, sectionId, fields, files, savedBy, mode) {
  if (!irNumber || !sectionId) throw new Error('irNumber and sectionId are required.');
  // 'auto' means the app wrote this while the user was typing. It is a real save
  // and it is durably stored — what it is NOT is an event, so it must not leave the
  // "saved" marker row that buildAuditLines writes per human save. Without this the
  // trail would carry one contentless row every couple of seconds of typing, and
  // the closes — the rows that actually matter — would be buried among them.
  var isAutoSave = String(mode || '') === 'auto';

  var access = getEffectiveAccess(savedBy);
  // READ-ONLY, and refused before anything else happens. A customer's channel into
  // Indrones is the two Google Forms, by the owner's decision — not this endpoint. Two
  // things make this check load-bearing rather than tidy: the section-permission test
  // further down is bypassed entirely for a sentinel irNumber, so without this a
  // customer could rewrite `__IRS__` and restage every ticket in the company; and
  // `savedBy` is the caller's own session email, so it is a real gate rather than a
  // label. Writing for customers is a decision to take later, not an oversight here.
  refuseCustomer(access, 'saving records');
  var isSentinel = String(irNumber).indexOf('__') === 0; // __NUDGES__ / __CONFIG__
  // Real sections require EDIT permission (admins bypass). This is the check that
  // makes "everyone can view" not become "everyone can write" — the frontend
  // disables the save buttons, but the backend never trusts a client gate.
  // Sentinel app stores (comments, dropdown config) stay writable by any signed-in
  // user: they ARE shared app data, and comments are part of view access. That
  // openness is bounded by the allowlist — see SENTINEL_SECTIONS — because an
  // unbounded sentinel write is a write to the app's own control plane.
  if (isSentinel) {
    assertSentinelWritable(irNumber, sectionId);
    // ...but for the ONE sentinel key that is control plane rather than shared data,
    // the allowlist is not enough on its own. Comments and dropdown options are safe
    // for every signed-in user to touch; the flight-log limits are not — they decide
    // whether an aircraft is cleared to fly, and a wrong number there either grounds a
    // healthy fleet or releases a bad one. So this key carries its own admin gate
    // instead of inheriting the sentinel openness above.
    //
    // INSIDE the sentinel arm, not beside it: a top-level `if` here would let a
    // sentinel write fall through into the canEdit check below, which is written for
    // real sections and rejects every sentinel key.
    if (String(irNumber) === '__CONFIG__' && access.role !== 'admin')
      throw new Error('Forbidden: only an admin may change the shared app configuration.');
  }
  else if (RETIRED_SECTION_IDS.indexOf(String(sectionId)) > -1)
    // sec-g/sec-h/sec-i were merged into sec-f/sec-g. A client on a stale service
    // worker still holds the old shell and will keep posting them; appending would
    // recreate a retired row that nothing renders. The fix is a reload, not a
    // permission, so say that instead of a bare Forbidden.
    throw new Error('Section ' + sectionId + ' was merged into another section. Reload the app to get the current version.');
  else if (access.role !== 'admin' && !canEdit(access.permissions, sectionId))
    // This branch also covers the Overview (sectionId === OVERVIEW_KEY). It is not
    // a section, but getEffectiveAccess gives it a permission key like one: 'view'
    // for everybody, 'edit' only for admins and Triage holders. So the Overview's
    // two inputs are gated here through the SAME seam every section uses — no
    // second check, and nothing to keep in sync. There is deliberately NO
    // OVERVIEW_KEY exemption on this line: exempting it would let any signed-in
    // user rewrite the ticket header, which is the one thing Triage is for.
    throw new Error('Forbidden: you do not have edit access to ' + sectionId + '.');

  // App stores never carry files. Rejecting uploads here closes the last sentinel
  // hole: the upload branch runs before any ACL is consulted and sets every file to
  // ANYONE_WITH_LINK, so a sentinel write was an unauthenticated-quota way to host
  // arbitrary public files in the company Drive.
  if (isSentinel && files && files.length > 0)
    throw new Error('App stores cannot carry file uploads.');

  // A real IR number becomes a Drive FOLDER and FILE name below, so its shape is
  // asserted here — after the ACL, before any folder or file work.
  if (!isSentinel) assertRealIR(irNumber);

  // Section A intake fields are auto-populated from the customer form and are
  // editable by NO ONE. Strip any of them from the incoming payload so a crafted
  // save can't write a divergent copy into the store. (They're displayed live from
  // the IR Repository, not from here.)
  //
  // Note what is deliberately NOT in this list: a_crmOwner and a_contactPhone,
  // which the Overview panel does write (gated on Triage by the ACL above), and
  // a_activityLog, which nobody writes — it survives only as read-only history.
  // Stripping is not what keeps it, though: this list only drops keys from the
  // INCOMING payload. What actually keeps a_activityLog is that the Overview's write
  // is a merge rather than a replace — see the critical section below.
  if (sectionId === OVERVIEW_KEY) {
    ['a_irNumber','a_droneId','a_dateRaised','a_issueType','a_issueDesc','a_customerName',
     'a_contactEmail','a_incidentLocationWeather','a_evidence','a_companyName'].forEach(function(k) {
      delete fields[k];
    });
  }

  sanitizeAudioLinksIn(fields);

  // 1. Handle file uploads - create IR folder / Section subfolder. OUTSIDE the lock:
  // base64 decode, createFile and setSharing are the slow part of a save and none of
  // them touches the store files. Holding the script lock across them would put every
  // other writer behind a Drive upload.
  var fileLinks = {};
  var uploads   = [];   // audit trail - see buildAuditLines
  var uploadedDriveFiles = [];
  if (files && files.length > 0) {
    if (files.length > 20) throw new Error('Attach at most 20 files to one section save.');
    var totalSectionUploadBytes = 0;
    files.forEach(function (f) {
      if (!f || !f.base64 || !f.name) return; // the loop below reports the missing fields
      var bytes = Math.floor(String(f.base64).length * 3 / 4);
      if (bytes > 50 * 1024 * 1024) throw new Error('"' + f.name + '" is larger than 50 MB.');
      totalSectionUploadBytes += bytes;
      if (totalSectionUploadBytes > 100 * 1024 * 1024)
        throw new Error('Attached files add up to more than 100 MB.');
    });
    if (!perUserHourQuota(savedBy, 'sectionupload', 300))
      throw new Error('Too many section uploads this hour - try again later.');
    var sectionFolder = getOrCreateSectionFolder(irNumber, sectionId);
    files.forEach(function(file) {
      // A file with no name or no contents is a broken upload, not a reason to
      // skip one quietly. Say so and let the whole save fail: the client keeps the
      // entries as a draft, and the user is told which file to re-pick. The old
      // `return` here is what made "uploads don't work" invisible.
      //
      // NOT asserted: file.mimeType. See resolveMime — an empty one is normal on
      // Android and is recoverable from the filename.
      if (!file.base64 || !file.name)
        throw new Error('A file arrived without its name or contents, so nothing was saved. Re-select the file and save again.');
      var mime     = resolveMime(file.mimeType, file.name);
      var blob     = Utilities.newBlob(Utilities.base64Decode(file.base64), mime, file.name);
      var uploaded = sectionFolder.createFile(blob);
      uploadedDriveFiles.push(uploaded);
      // Per FILE, never on the folder: the upload folders stay browsable by link,
      // while `_store/` — account records, session tokens, legacy password hashes —
      // is Restricted.
      uploaded.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      if (!fileLinks[file.fieldId]) fileLinks[file.fieldId] = [];
      fileLinks[file.fieldId].push(uploaded.getUrl());
      uploads.push({ fieldId: file.fieldId, name: file.name });
    });
    // Merge file links back into fields as comma-separated URLs
    Object.keys(fileLinks).forEach(function(fid) {
      fields[fid + '_links'] = fileLinks[fid].join(', ');
    });
  }

  // 2. ONE locked read → merge → write. Everything between here and the closing
  // brace is the critical section; Drive has no transactions, so the READ must be
  // inside it. A read taken before the lock would be merged over whatever landed in
  // between and drop that writer's save silently.
  //
  // `reopenIR` is the one thing the critical section DECIDES but must not DO: the
  // folder move is Drive work, and the rule above is that Drive work stays outside
  // the lock. It is read after the lock closes, below.
  var reopenIR = '';
  var revokedLinks = [];
  var result;
  try {
  result = withRowLockOrThrow(function () {
    var lines;
    // Re-check authority INSIDE the lock against a fresh access.json: a revoke or
    // disable that landed while this save waited must not let a stale permission
    // snapshot commit. readJsonLocked refreshes the memo getEffectiveAccess reads.
    var freshAccess;
    try { readJsonLocked('access.json'); freshAccess = getEffectiveAccess(savedBy); }
    catch (e) { throw e; }
    if (freshAccess && freshAccess.role === 'customer')
      throw new Error('Forbidden: your account does not have access to saving records.');
    if (isSentinel) {
      if (String(irNumber) === '__CONFIG__' && freshAccess.role !== 'admin')
        throw new Error('Forbidden: only an admin may change the shared app configuration.');
    } else if (freshAccess.role !== 'admin' && !canEdit(freshAccess.permissions, sectionId)) {
      throw new Error('Forbidden: you do not have edit access to ' + sectionId + '.');
    }
    if (isSentinel) {
      var storeFile = sentinelStoreFile(irNumber);
      if (!storeFile) throw new Error('Unknown app store: ' + irNumber);
      // readJsonLocked, NOT readJson: the memo may hold a copy read before the lock
      // was taken, and merging onto that copy would clobber the newer file.
      var store = readJsonLocked(storeFile) || {};
      var existing = (store[sectionId] && typeof store[sectionId] === 'object') ? store[sectionId] : {};

      if (irNumber === '__IRS__') fields = mergeIRWorkflowSave(fields, existing, freshAccess);

      // A ticket LEAVING a finished stage gets its Drive folder back from the archive.
      //
      // Decided here, and only here, because `existing` is the stored status as it
      // was BEFORE this write — the one instant the finished→open transition is
      // visible. Left to the daily sweep, a reopened ticket would keep its files
      // archived until the next run, and a new upload would land in the archive
      // beside them, which is exactly what nobody expects a reopened ticket to do.
      //
      // Both words count, through isTerminalStatus: Delivered is the stage the app
      // writes now and Close is what the same state was called before it, so a
      // ticket stored under either one is reopened the moment it stops being
      // finished — and a ticket moved from Close to Delivered is NOT a reopen.
      //
      // The reverse is deliberately NOT handled here: entering a finished stage does
      // not archive anything. That happens 30 days later, in archiveClosedIRs.
      //
      // The frontend sends the whole merged row (patchIRState), so `fields.status`
      // is the new status, not a missing key.
      if (irNumber === '__IRS__' && isTerminalStatus(existing.status) && !isTerminalStatus(fields.status)) {
        reopenIR = String(sectionId);
      }

      // __NUDGES__ is excluded at the source rather than filtered later: comments
      // already carry their own author and createdAt in the items array, and a nudge
      // save fires on every post, resolve, edit AND markRead, each writing a 500-char
      // copy of the whole comment array. That one store dominated the log.
      lines = (irNumber === '__NUDGES__')
        ? [] : buildAuditLines(irNumber, sectionId, savedBy, existing, fields, uploads);

      // THE ONE KEY. writeJson(storeFile, fields) here would wipe the sibling keys:
      // every other comment on every ticket for __NUDGES__, the team directory and
      // the dropdown config for __CONFIG__, the workflow state of all 450 tickets
      // for __IRS__. This single line is the most dangerous mis-reading of the
      // design and it is deliberate that it is a key assignment and not a write.
      store[sectionId] = fields;
      writeJsonLocked(storeFile, store);

      // The audit goes LAST, inside the same lock: a failed data write must not
      // leave an entry for a save that never happened.
      appendAuditLinesLocked(auditSubjectFor(irNumber, sectionId), lines);
      // And the journal, for the same reason and in the same place. It records the
      // WRITE — which store, which key, by whom — where the audit records the
      // CHANGE. One answers "what did IR409 look like before?", the other answers
      // "what did we touch since last night?", and a restore needs both.
      journalLocked({ by: savedBy, action: 'saveSection', ir: irNumber,
                      sec: sectionId, keys: Object.keys(fields || {}), auto: isAutoSave });
      return { status: 'ok', message: 'Section ' + sectionId + ' saved for ' + irNumber };
    }

    var ir = readIR(irNumber, true, true);
    var data = ir.data;
    var existingFields = (data[sectionId] && typeof data[sectionId] === 'object') ? data[sectionId] : {};

    // The Overview is the ONE section whose payload is a SUBSET of its record.
    // saveOverview posts a_crmOwner and a_contactPhone and nothing else, because
    // everything else in sec-a is app-owned — a_activityLog above all. Replacing the
    // record with a two-key object therefore DELETED the activity log on every
    // Overview save, which is the exact opposite of what the comment on the intake
    // strip below promises. So for the Overview: stored keys first, the posted ones
    // over them.
    //
    // Every other section must KEEP replace semantics, and that is not an oversight:
    // the client posts every field it declares, so replace and merge are the same
    // thing there — and putting a DELETED field back (restoreField) depends on a
    // missing key meaning "gone" rather than "unchanged". A global merge would make a
    // removed field unremovable. smoke-store.mjs pins that contract.
    var next = fields;
    if (sectionId === OVERVIEW_KEY) {
      next = {};
      Object.keys(existingFields).forEach(function (k) { next[k] = existingFields[k]; });
      Object.keys(fields).forEach(function (k) { next[k] = fields[k]; });
    }

    // Attachments removed from any *_links field lose their public Drive sharing
    // once this save commits. Collect the difference here and revoke outside the lock.
    Object.keys(existingFields).forEach(function (k) {
      if (!/_links$/.test(k)) return;
      collectRemovedDriveUrls(urlListOf(existingFields[k]), urlListOf(next[k]))
        .forEach(function (u) { revokedLinks.push(u); });
    });

    // Diff the STORED record against the object actually being written - never the
    // merged object against itself, which would diff to nothing and lose the very
    // two fields this save is about.
    lines = buildAuditLines(irNumber, sectionId, savedBy, existingFields, next, uploads, isAutoSave);

    data[sectionId] = next;
    writeIR(irNumber, data, ir.fileId);
    appendAuditLinesLocked(auditSubjectFor(irNumber, sectionId), lines);
    // The journal, inside the same lock — see the sentinel branch above.
    journalLocked({ by: savedBy, action: 'saveSection', ir: irNumber,
                    sec: sectionId, keys: Object.keys(next || {}), auto: isAutoSave });

    return { status: 'ok', message: 'Section ' + sectionId + ' saved for ' + irNumber };
  });
  } catch (saveErr) {
    // The locked permission re-check (or store write) failed after uploads had
    // already been created and link-shared: unpublish them before rethrowing.
    uploadedDriveFiles.forEach(function (f) {
      try { f.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e2) {}
    });
    throw saveErr;
  }
  revokedLinks.forEach(function (u) { revokeDriveUrl(u); });

  // 3. OUTSIDE the lock, and AFTER the status write has landed. The order is the
  // point: if the move went first, a failure would leave an OPEN ticket whose folder
  // is still archived, and nothing would ever retry it. This way the stored status
  // is already the truth and only the folder lags — which the next save corrects.
  //
  // A failed move does NOT fail the save. The save is already durable, so returning
  // an error here would send the user to re-save a section that saved perfectly. It
  // is said in words instead: a ticket whose files are in the wrong folder is
  // something a person should hear about while they are looking at the screen.
  if (reopenIR) {
    try {
      restoreIRFolder(reopenIR, savedBy);
    } catch (e) {
      result.message += ' (' + reopenIR + "'s folder could not be moved back out of '" +
                        CONFIG.ARCHIVE_FOLDER_NAME + "', so its files are still archived. " + e.message + ')';
    }
  }
  return result;
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: restoreField — put ONE field back to a value it held before
// ──────────────────────────────────────────────────────────────────────────────
// The other half of the audit trail. The app has always RECORDED every field change
// (buildAuditLines → audit/<IR>.jsonl); this is the first action that can undo one,
// and it exists because the owner asked for what Confluence and Google Workspace
// both have:
//
//   "a fallback safety where if someone has deleted important info thus by edit
//    history I can go and verify it and if required I can restore that version"
//
// ONE KEY, AND THAT IS THE WHOLE REASON THIS IS NOT A CALL TO saveSection. A section
// save assigns the WHOLE section object (`store[sectionId] = fields`), so restoring
// one field through it would require the caller to resend every other field in that
// section — and a screen holding a slightly stale form would silently revert all of
// them. A bug the user cannot see is worse than the typo they are trying to repair.
// This reads the store itself, inside the lock, and assigns exactly one key.
//
// The permission is saveSection's, copied VERBATIM, because a restore IS a write: a
// view-only reader may look at the history and may not rewind it, and the person who
// can retype a value by hand is exactly the person who may put an old one back.
//
// `expectCurrent` is a guard, not ceremony. Between opening the history and pressing
// the button — which is a deliberate, confirm()ed action, so the gap is real — someone
// else may have set the field to a newer value, and a blind restore would discard that
// with nobody knowing. It is the value the SERVER last told the caller this field
// holds (the newest audited value for it), compared below inside the lock against the
// same snapValue() truncation, so the two sides agree even on a value over 500 chars.
function restoreField(irNumber, sectionId, fieldId, value, expectCurrent, by, labels) {
  if (!irNumber || !sectionId || !fieldId)
    throw new Error('irNumber, sectionId and fieldId are required.');

  // Real IR sections only. A `__…__` store has a different key shape (irs.json is
  // keyed by IR number, comments.json by 'all') and its own allowlist gate, so
  // restoring into one is not a smaller version of this — it is a different action
  // and it is deliberately not offered.
  if (String(irNumber).indexOf('__') === 0)
    throw new Error('An app store cannot be restored through this action.');
  assertRealIR(irNumber);
  if (!/^[a-z]_[A-Za-z0-9_]{1,80}$/.test(String(fieldId)))
    throw new Error('Invalid field name for restore.');
  // The Overview's customer-intake fields are app-owned and read-only; the same
  // strip saveSection applies must also cover the restore path.
  if (String(sectionId) === OVERVIEW_KEY &&
      ['a_irNumber','a_droneId','a_dateRaised','a_issueType','a_issueDesc','a_customerName',
       'a_contactEmail','a_incidentLocationWeather','a_evidence','a_companyName'].indexOf(String(fieldId)) > -1)
    throw new Error('Forbidden: that intake field is read-only and cannot be restored here.');

  var access = getEffectiveAccess(by);
  if (RETIRED_SECTION_IDS.indexOf(String(sectionId)) > -1)
    throw new Error('Section ' + sectionId + ' was merged into another section. Reload the app to get the current version.');
  // Same line as saveSection's, and it covers the Overview for the same reason:
  // getEffectiveAccess folds Triage into permissions[OVERVIEW_KEY], so
  // canEdit(..., 'sec-a') is already the right check there — no special case on
  // either side, and nothing to keep in sync.
  else if (access.role !== 'admin' && !canEdit(access.permissions, sectionId))
    throw new Error('Forbidden: you do not have edit access to ' + sectionId + '.');

  if (!perUserHourQuota(by, 'restore', 30))
    throw new Error('Too many restores this hour - try again later.');

  // ── THE TRUNCATION REFUSAL. The one refusal that cannot be argued with. ──────
  //
  // snapValue caps every audited value at 500 characters and appends '…', silently
  // and irreversibly — the full old value is kept NOWHERE else, not in the store and
  // not in a backup. Writing that prefix back would corrupt the field with no error
  // and nothing to compare against afterwards.
  //
  // The test is exact: snapValue can only emit <=500 characters, or exactly 501
  // (500 + the ellipsis). So `length > 500` PROVES the value is a truncated prefix.
  // This is checked here as well as in the frontend (restoreOfferFor), because the
  // frontend's check is a courtesy and this one is the rule.
  var restoreVal = (value == null) ? '' : String(value);
  if (restoreVal.length > 500)
    throw new Error('That earlier value was too long to be recorded in full, so it can be viewed but not put back. Nothing was changed.');

  // What the caller believes the field holds right now. Compared inside the lock.
  var expect = (expectCurrent == null) ? '' : String(expectCurrent);

  var result = withRowLockOrThrow(function () {
    var ir   = readIR(irNumber, false, true);

    // No sections file means no history, so no restore can legitimately be here —
    // and `writeIR` refuses without the id readIR resolved anyway (a name lookup on
    // the write path is how a ticket gets forked in two). Say it in words instead.
    if (!ir.fileId)
      throw new Error('This IR has no saved data yet, so there is nothing to put back.');

    var data = ir.data;
    var stored = (data[sectionId] && typeof data[sectionId] === 'object') ? data[sectionId] : {};

    // A field the section has never stored, with nothing expected, is a caller
    // restoring a value that was REMOVED — the owner's own main case ("someone
    // deleted important info"). So a missing key is not an error; it is exactly
    // where a restore is supposed to put something back.
    var hasKey  = stored.hasOwnProperty(fieldId);
    var current = hasKey ? stored[fieldId] : '';

    // The field moved under the caller. Say so and change NOTHING: a restore that
    // quietly overwrote a newer value would be the exact accident this feature
    // exists to repair, committed by the tool meant to repair it.
    if (snapValue(current) !== expect)
      throw new Error('This field changed while you were looking at its history, so nothing was changed. Reopen the history and put the value back again.');

    // ONE KEY, copied key-by-key so no sibling field can be touched even if the
    // stored object carries keys this action has never heard of.
    var next = {};
    Object.keys(stored).forEach(function (k) { next[k] = stored[k]; });
    next[fieldId] = restoreVal;
    data[sectionId] = next;
    writeIR(irNumber, data, ir.fileId);

    // Same line shape as every other audit row — {t, ir, sec, by, ev, fid, old, nw}
    // — so the timeline needs no second reader.
    //
    // The event is `reverted`, and deliberately NOT `restored`: that value already
    // means "this ticket's folder came back out of the Drive archive"
    // (archiveAuditLine → restoreIRFolder), and the timeline renders it as such.
    // One word for two events is how a reader ends up unable to tell a folder move
    // from a value being put back.
    //
    // `old` is the value being REPLACED (what is there now) and `nw` is the value
    // put back — the same direction every other line reads, so "Was / Now" means
    // the same thing on this row as on a `changed` row.
    var ts = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    appendAuditLinesLocked(auditSubjectFor(irNumber, sectionId), [
      { t: ts, ir: irNumber, sec: sectionId, by: by, ev: 'reverted',
        fid: fieldId, old: snapValue(current), nw: snapValue(restoreVal) }
    ]);
    // Journalled as its own action, not as a save: "someone put a value back" is the
    // thing a person investigating a surprise wants to find, and calling it a save
    // would bury it among the hundreds of ordinary ones.
    journalLocked({ by: by, action: 'restoreField', ir: irNumber, sec: sectionId,
                    keys: [fieldId] });

    return {
      status: 'ok',
      message: 'The earlier value was put back.',
      irNumber: irNumber, sectionId: sectionId, fieldId: fieldId,
      was: snapValue(current), now: snapValue(restoreVal)
    };
  });

  // ── THE NOTICES. Both AFTER the lock, and neither may fail the restore. ──────
  //
  // The durable, atomic half of "tell the admin" is already done: the `reverted`
  // line above is inside the same lock as the write, so it cannot exist without the
  // change and cannot go missing behind it. These two are the loud half, and they
  // are deliberately outside — inside, a failure in either would report an error for
  // a restore that has ALREADY committed, and the user's retry would then be refused
  // by the `expectCurrent` guard, which is a confusing way to learn the write worked.
  // This mirrors saveSection's `reopenIR` rule: the write is durable, so what lags is
  // said in words rather than turned into a failure.
  var sectionLabel = noticeLabel(labels && labels.sectionLabel, sectionId);
  var fieldLabel   = noticeLabel(labels && labels.fieldLabel, fieldId);
  var link         = irDeepLink(irNumber);
  var notes = [];
  try {
    appendAdminNotice({
      irNumber: irNumber, sectionId: sectionId, fieldId: fieldId,
      sectionLabel: sectionLabel, fieldLabel: fieldLabel,
      by: by, was: result.was, now: result.now
    });
  } catch (e) { notes.push('the in-app notice could not be posted'); }

  var body = [
    'An earlier value was put back in a passbook.',
    '',
    'IR:        ' + irNumber,
    'Section:   ' + sectionLabel,
    'Field:     ' + fieldLabel,
    'By:        ' + by,
    'When:      ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss') + ' IST',
    '',
    'Put back:  ' + (result.now === '' ? '(empty)' : result.now),
    'It replaced: ' + (result.was === '' ? '(empty)' : result.was),
    '',
    'This is recorded in the IR’s own history, and everyone who can edit that',
    'section can put a value back — so nothing is lost by this. You are being told',
    'because knowing as it happens is easier than reconstructing it later.'
  ];
  if (link) body = body.concat(['', 'Open the ticket: ' + link]);
  if (!sendAdminNotice('[I-PASSBOOK] ' + irNumber + ' — an old value was put back', body.join('\n'), by))
    notes.push('the admin email was not sent');

  if (notes.length) result.message += ' (' + notes.join(', and ') + '.)';
  return result;
}

// The backend's only in-app notification. Everything in the bell so far has been
// minted by the CLIENT (sendComment in app.js), so this is the first record the
// server writes and it is built to match the client's shape exactly — `isForMe`
// matches on `to`/`mentions`, and renderNudgePanel reads the rest. Nothing in the
// renderer needs to change for this to appear.
//
// Takes its OWN lock, so it must never be called from inside one — nested locks are
// forbidden here (see withRowLock). It is called after restoreField's lock has been
// released, which is also what keeps a failure here from failing the restore.
//
// The id is a UUID rather than a counter: nudge ids are compared and passed around
// as strings by the client, and the client's own ids are uuid-based too.
function appendAdminNotice(n) {
  var recipients = (CONFIG.ADMIN_EMAILS || []).map(function (a) { return String(a).toLowerCase().trim(); })
    .filter(Boolean);
  if (!recipients.length) return null;
  return withRowLockOrThrow(function () {
    var file = sentinelStoreFile('__NUDGES__');
    var store = readJsonLocked(file) || {};
    // Preserve whatever else the store's 'all' key carries — the client owns this
    // key and only its `items` array is ours to append to.
    var keyed = (store.all && typeof store.all === 'object') ? store.all : {};
    var items = (keyed.items instanceof Array) ? keyed.items : [];
    items.push({
      id: 'restore-' + Utilities.getUuid(),
      irNumber: n.irNumber,
      scope: 'field',
      sectionId: n.sectionId,
      fieldId: n.fieldId,
      sectionLabel: n.sectionLabel,
      fieldLabel: n.fieldLabel,
      // `from` is the verified caller's email. The backend holds no display names —
      // the client resolves `from` to a name when it renders.
      from: n.by,
      fromName: n.by,
      to: recipients.join(','),
      mentions: recipients,
      message: 'Put an earlier value back in "' + n.fieldLabel + '" (' + n.sectionLabel + '): now "' +
               (n.now === '' ? '(empty)' : n.now) + '", replacing "' + (n.was === '' ? '(empty)' : n.was) + '".',
      createdAt: Date.now(),
      readBy: [],
      status: 'open',
      resolvedAt: null,
      resolvedBy: null
    });
    keyed.items = items;
    store.all = keyed;
    writeJsonLocked(file, store);
    return items.length;
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: sendNudgeEmail
// Sends an automatic nudge email via MailApp (no operator clicks). Restricted so
// the app can't be used to mail outside Indrones.
// ──────────────────────────────────────────────────────────────────────────────
function isMailRecipientAllowed(to) {
  var addr = String(to || '').toLowerCase().trim();
  if (!addr) return false;
  // One bare mailbox only. MailApp treats a comma/semicolon as a recipient list,
  // so a string ending in an allowed domain must not smuggle other addresses in.
  if (!/^[^\s@,;<>()"\\]+@[^\s@,;<>()"\\]+$/.test(addr)) return false;
  var suffix = '@' + CONFIG.ALLOWED_DOMAIN;
  if (addr.indexOf(suffix) === addr.length - suffix.length) return true;
  // ⚠ THE ONE SILENT-FAILURE PATH IN THE IDENTIFIER MOVE. This is the ONLY runtime
  // reader of the external address list, and it FAILS CLOSED: if the key is missing
  // from `_store/ids.json` the expression is simply `[]`, the address is denied, and
  // sendNudgeEmail() raises its usual "can only be sent to @indrones.com addresses"
  // — which reads as "the mail just didn't arrive" rather than as a config fault.
  // It must not throw (a mail path that throws leaks whether an account exists), so
  // the discovery route is seedStoreIds(), which prints the list it wrote.
  var ext = (storeIds().externalEmails || []).map(function (x) { return String(x).toLowerCase().trim(); });
  if (ext.indexOf(addr) > -1) return true;
  try { return !!findUser(addr); } catch (e) { return false; }
}

function sendNudgeEmail(params, authEmail) {
  var to       = String(params.to || '').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim();
  var fromName = String(params.fromName || authEmail || 'Someone').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').slice(0, 120);
  // irNumber rides in the Subject header. Strip line breaks and control
  // characters so a crafted value cannot inject extra mail headers (Bcc etc.).
  var irNumber = String(params.irNumber || '').replace(/[\r\n\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 60);
  var message  = params.message || '';
  var context  = params.context || '';
  // WHY A KIND AT ALL. An assignment already rides the comment machinery - the bell,
  // the unread badge and this mail - so it used to arrive with a comment's subject and
  // a comment's opening line. "You have a comment" is false for an assignment, and the
  // person reading it goes looking for a message nobody wrote. One explicit value keeps
  // the two notifications apart without inventing a second transport. Anything that is
  // not the one known alternative stays a comment, so an older client is unchanged.
  var kind     = (params.kind === 'assignment') ? 'assignment' : 'comment';
  var sectionId = (params.sectionId || '').toString();
  // Sender is the verified caller — a client can't spoof the reply-to address.
  var from     = authEmail || '';

  // No comment gate: comment comes WITH view, so every signed-in user may post one.
  // (Kept as a call to canComment so the seam survives if that ever changes.)
  var access = getEffectiveAccess(authEmail);
  // A customer does not get the internal comment thread, in either direction. Reading
  // it is refused in getPassbook; writing into it is refused here, because otherwise
  // the customer could put a message in front of staff while still being unable to see
  // the replies. Their channel into Indrones stays the two Google Forms.
  refuseCustomer(access, 'the comment thread');
  var allowed = access.role === 'admin';
  if (!allowed) {
    if (sectionId) allowed = canComment(access.permissions, sectionId);
    else allowed = SECTION_KEYS.some(function (s) { return canComment(access.permissions, s); });
  }
  if (!allowed) throw new Error('Forbidden: you do not have comment access.');

  // Accept "Name <email>" or a bare email; extract the bare address. Anything
  // else (a recipient list, extra angle brackets) is refused rather than parsed.
  if (/[<>]/.test(to)) {
    var angleMatch = to.match(/^[^<>]*<\s*([^<>]+)\s*>$/);
    if (!angleMatch) throw new Error('Enter one recipient email address.');
    to = angleMatch[1].trim();
  }

  if (!to) throw new Error('Recipient (to) is required.');

  // Recipient guard - this app must not become a way to mail outside Indrones.
  // Allowed: any @indrones.com address, anyone who actually has an account here,
  // and anything in EXTERNAL_EMAILS. That last list is the escape hatch for a
  // non-Indrones colleague who needs the mail but has no account.
  if (!isMailRecipientAllowed(to)) {
    throw new Error('Email can only be sent to @' + CONFIG.ALLOWED_DOMAIN + ' addresses or to someone with an I-PASSBOOK account.');
  }
  if (!perUserHourQuota(authEmail, 'nudge', 60)) {
    return { status: 'error', message: 'Too many notification emails this hour - the comment was saved, but no email was sent.' };
  }

  var isAssignment = (kind === 'assignment');
  var subject = '[I-PASSBOOK] ' + irNumber +
    (isAssignment ? ' — you have been assigned' : ' — you have a comment');
  var lines = [
    'Hi,',
    '',
    isAssignment
      ? fromName + ' assigned this ticket to you on I-PASSBOOK.'
      : fromName + ' mentioned you in a comment on I-PASSBOOK.',
    '',
    'IR: ' + irNumber
  ];
  if (context) lines.push('Context: ' + context);
  lines = lines.concat(['', 'Message:', message, '', '— Sent automatically via I-PASSBOOK', '']);

  var body = lines.join('\n');
  var options = { name: 'I-PASSBOOK' };
  if (from) options.replyTo = from;

  // Counted against the same daily ceiling as auth mail, from the nudge side of
  // the reserve. A visible error beats a silent one: if the day's mail is spent,
  // the comment still posts and the sender is told the notification did not go.
  if (!mailQuotaOk('nudge')) {
    return { status: 'error', message: 'Daily notification limit reached — the comment was saved, but no email was sent.' };
  }
  MailApp.sendEmail(to, subject, body, options);
  return { status: 'ok', message: 'Email sent to ' + to };
}

// ──────────────────────────────────────────────────────────────────────────────
// DRIVE HELPERS
// ──────────────────────────────────────────────────────────────────────────────
// WHERE AN IR'S OWN FOLDER LIVES — and the one place that knows it.
//
// `root/IR409` while the ticket is live, `root/Archive IRs/IR409` once it has been
// closed long enough (archiveClosedIRs). ONE resolver, because the folder is found
// BY NAME from a parent: a lookup that only ever searched the root would miss an
// archived folder entirely and CREATE A SECOND, EMPTY `root/IR409` on the next
// upload — silently splitting one ticket's files across two folders, with nothing
// anywhere reporting an error. Every path that names an IR's folder goes through
// here, including the move back on reopen.
//
// Returns { folder, archived }, or null when it exists in neither and `create` is
// false.
function findIRFolder(irNumber, create) {
  // Before any folder name is built from it — the same order saveSection uses.
  assertRealIR(irNumber);

  var rootFolder = getRootFolder();
  var inRoot = rootFolder.getFoldersByName(irNumber);
  if (inRoot.hasNext()) return { folder: inRoot.next(), archived: false };

  // Only searched when the folder is NOT in the root. `create` is deliberately NOT
  // passed through: an ordinary upload to a brand-new ticket must not bring the
  // archive folder into existence. Creating it belongs to the move, in
  // moveFolderBetween — see getArchiveFolder.
  var archive = getArchiveFolder(false);
  if (archive) {
    var inArchive = archive.getFoldersByName(irNumber);
    if (inArchive.hasNext()) return { folder: inArchive.next(), archived: true };
  }

  if (!create) return null;
  return { folder: rootFolder.createFolder(irNumber), archived: false };
}

// `root/Archive IRs` — created LAZILY. A store where nothing has been closed yet
// must not grow an empty folder just because the app might one day need one.
function getArchiveFolder(create) {
  var rootFolder = getRootFolder();
  var it = rootFolder.getFoldersByName(CONFIG.ARCHIVE_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return create ? rootFolder.createFolder(CONFIG.ARCHIVE_FOLDER_NAME) : null;
}

function getOrCreateSectionFolder(irNumber, sectionId) {
  // The IR folder wherever it now lives — NOT always the root. An upload to an
  // archived ticket lands beside the files already there.
  assertRealIR(irNumber);
  var irFolder = null;
  var evidenceRootId = byIdFolderId();
  if (evidenceRootId) {
    var evidenceRoot = DriveApp.getFolderById(evidenceRootId);
    var it = evidenceRoot.getFoldersByName(irNumber);
    irFolder = it.hasNext() ? it.next() : evidenceRoot.createFolder(irNumber);
  } else {
    irFolder = findIRFolder(irNumber, true).folder;
  }

  // Section folder: e.g., "Section B - Inward Checklist"
  var sectionLabel = getSectionLabel(sectionId);
  var sectionFolder = getOrCreateSubfolder(irFolder, sectionLabel);

  return sectionFolder;
}

function getOrCreateSubfolder(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}
// ── OLD APP UPLOADS → By ID ──────────────────────────────────────────────────
// New uploads already land in By ID/IRxxx (getOrCreateSectionFolder). Uploads made
// by older builds still sit in the app root's IRxxx folders. This is the one-time
// migration: plan first, then merge. It never deletes a file; name collisions are
// reported and left in place.
function countAppUploadTree(folder) {
  var files = 0, folders = 0;
  var walk = function (f) {
    files += listAll(f.getFiles()).length;
    listAll(f.getFolders()).forEach(function (sub) { folders++; walk(sub); });
  };
  walk(folder);
  return { files: files, folders: folders };
}

function appUploadMigrationPlan() {
  var oldRoot = null, byIdId = byIdFolderId();
  try { oldRoot = getRootFolder(); }
  catch (e) { return { error: 'OLD ROOT: ' + ((e && e.message) || String(e)), items: [] }; }
  if (!byIdId) return { error: 'BY_ID_FOLDER_ID is not set.', items: [] };
  if (oldRoot.getId() === byIdId) return { error: 'The old app root and By ID are the same folder.', items: [] };
  var byId = null;
  try { byId = DriveApp.getFolderById(byIdId); }
  catch (e) { return { error: 'BY ID: ' + ((e && e.message) || String(e)), items: [] }; }
  var items = [];
  listAll(oldRoot.getFolders()).forEach(function (folder) {
    var name = String(folder.getName());
    if (!/^IR\d+$/.test(name)) return;
    var ir = normalizeIRNumber(name);
    if (!ir) return;
    var target = byId.getFoldersByName(ir).hasNext() ? byId.getFoldersByName(ir).next() : null;
    var counts = countAppUploadTree(folder);
    items.push({ ir: ir, oldName: name, action: target ? 'merge' : 'move-folder',
                 files: counts.files, folders: counts.folders,
                 targetFolderId: target ? target.getId() : '' });
  });
  return { error: '', oldRootId: oldRoot.getId(), byIdId: byIdId, items: items };
}

function planAppUploadMigration() {
  var plan = appUploadMigrationPlan();
  if (plan.error) return report('APP UPLOAD PLAN: ' + plan.error);
  var lines = ['APP UPLOAD MIGRATION PLAN - read-only',
               'Old IR folders to reconcile: ' + plan.items.length];
  plan.items.forEach(function (x) {
    lines.push('  ' + x.ir + ' (' + x.oldName + ') → ' + x.action +
               ' · ' + x.files + ' file(s), ' + x.folders + ' subfolder(s)');
  });
  var review = byIdReviewFolder(DriveApp.getFolderById(plan.byIdId));
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HHmmss');
  review.createFile('app-upload-migration-plan-' + stamp + '.json',
                    JSON.stringify(plan, null, 2), MimeType.PLAIN_TEXT);
  lines.forEach(function (l) { report(l); });
  return 'App upload plan: ' + plan.items.length + ' old IR folder(s).';
}

function mergeAppUploadFolder(oldFolder, newFolder, result, path) {
  listAll(oldFolder.getFiles()).forEach(function (f) {
    var name = String(f.getName());
    if (hasFileInFolder(newFolder, name)) {
      result.collisions.push(path + '/' + name);
      return;
    }
    f.moveTo(newFolder);
    result.files++;
  });
  listAll(oldFolder.getFolders()).forEach(function (sub) {
    var name = String(sub.getName());
    var it = newFolder.getFoldersByName(name);
    if (it.hasNext()) {
      mergeAppUploadFolder(sub, it.next(), result, path + '/' + name);
    } else {
      sub.moveTo(newFolder);
      result.folders++;
    }
  });
}

function migrateAppUploadsToByIdApply() {
  var plan = appUploadMigrationPlan();
  if (plan.error) return report('APP UPLOAD APPLY: ' + plan.error);
  var byId = DriveApp.getFolderById(plan.byIdId);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('APP UPLOAD APPLY: another run holds the lock.');
  var result = { movedFolders: 0, movedFiles: 0, movedSubfolders: 0,
                 collisions: [], errors: [], at: new Date().toISOString() };
  try {
    var oldRoot = DriveApp.getFolderById(plan.oldRootId);
    listAll(oldRoot.getFolders()).forEach(function (folder) {
      var name = String(folder.getName());
      if (!/^IR\d+$/.test(name)) return;
      var ir = normalizeIRNumber(name);
      if (!ir) return;
      var targetIt = byId.getFoldersByName(ir);
      var target = targetIt.hasNext() ? targetIt.next() : null;
      try {
        if (!target) {
          if (name !== ir) folder.setName(ir);
          folder.moveTo(byId);
          result.movedFolders++;
          return;
        }
        mergeAppUploadFolder(folder, target, result, ir);
        if (!folder.getFiles().hasNext() && !folder.getFolders().hasNext()) {
          var review = byIdReviewFolder(byId);
          var archive = getOrCreateSubfolder(review, 'legacy-app-upload-folders');
          var destIt = archive.getFoldersByName(ir);
          var dest = destIt.hasNext() ? destIt.next() : archive.createFolder(ir);
          folder.moveTo(dest);
          result.movedFolders++;
        }
      } catch (e) {
        result.errors.push(ir + ': ' + ((e && e.message) || String(e)));
      }
    });
  } finally {
    lock.releaseLock();
  }
  var review = byIdReviewFolder(byId);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HHmmss');
  review.createFile('app-upload-migration-' + stamp + '.json',
                    JSON.stringify(result, null, 2), MimeType.PLAIN_TEXT);
  report('APP UPLOAD MIGRATION');
  report('Moved folders: ' + result.movedFolders + ' · files: ' + result.movedFiles +
         ' · subfolders: ' + result.movedSubfolders);
  report('Collisions left in place: ' + result.collisions.length +
         ' · errors: ' + result.errors.length);
  if (result.collisions.length) report('COLLISIONS: ' + result.collisions.slice(0, 50).join(', '));
  if (result.errors.length) report('ERRORS: ' + result.errors.slice(0, 50).join(' | '));
  return 'App upload migration: ' + result.movedFolders + ' folders, ' + result.movedFiles + ' files.';
}

// Drive folder label for a section's uploads. NOT the section's display name, and
// deliberate — merged sections keep the folder of their FIRST-LISTED source, so new
// uploads land beside the files already there instead of in a second folder for the
// same section:
//   sec-f (Quality Test Report) keeps 'Section F - Quality Control'  ← old sec-f
//   sec-g (PDI Report/Dispatch Record) keeps 'Section H - PDI'       ← old sec-h
// 'Section G - Flight Test' and 'Section I - Logistics Dispatch' therefore become
// HISTORICAL: still browsable in Drive, never written again. Renaming them is a
// Drive-wide mutation that needs its own editor function; until then the folder
// name simply does not match the tab letter, which is a documented wart, not a bug.
function getSectionLabel(sectionId) {
  var labels = {
    'sec-a': 'Section A - Preliminary Details',   // Overview; no uploads in practice
    'sec-b': 'Section B - Inward Checklist',
    'sec-c': 'Section C - IQC Inspection',
    'sec-d': 'Section D - Investigation',
    'sec-e': 'Section E - Production Rework',
    'sec-f': 'Section F - Quality Control',
    'sec-g': 'Section H - PDI',
  };
  return labels[sectionId] || sectionId;
}

function snapValue(v) {
  if (v == null) return '';
  var s = (typeof v === 'object') ? JSON.stringify(v) : String(v);
  return s.length > 500 ? s.substring(0, 500) + '…' : s;
}

// BUILD the audit lines for one save. Pure — it reads nothing and writes nothing,
// so the caller can hold the lock across "read the old value → build the lines →
// write the data → append the lines" as one critical section. It used to write to
// the sheet itself, and it was called BEFORE the data write, so a save that then
// failed left an audit entry for a save that never happened.
function buildAuditLines(irNumber, sectionId, savedBy, existingFields, newFields, uploads, isAutoSave) {
  var ts = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
  var lines = [];
  var isSentinel = String(irNumber).indexOf('__') === 0;
  // One "saved" marker per HUMAN section save, so even a no-change save is
  // traceable. Sentinel writes are skipped: every section save also fires
  // patchIRState(), so without this guard each save produced two marker rows, one
  // of them contentless. Workflow changes are still recorded — as the field lines
  // below, which the timeline reads by field id (`status`/`assignee`/`priority`/
  // `category`/`subCategory`), not by anything hardcoded here.
  //
  // An AUTO-save is skipped for the same reason a sentinel is: it is not an event.
  // The app now saves as the user types, so a marker here would be one row every
  // couple of seconds, all of them saying nothing, with the closes — the rows that
  // matter — buried among them. The field-level lines below are NOT suppressed:
  // every real edit is still recorded, with its own timestamp, which is the part
  // of the trail anyone actually reads.
  function line(ev, fid, oldV, newV) {
    return { t: ts, ir: irNumber, sec: sectionId, by: savedBy, ev: ev, fid: fid, old: oldV, nw: newV };
  }
  if (!isSentinel && !isAutoSave) lines.push(line('saved', '', '', ''));
  var ex = existingFields || {};
  var nw = newFields || {};
  Object.keys(nw).forEach(function(k) {
    if (/_links$/.test(k)) return;            // derived Drive-link keys — not user edits
    if (k === 'done') return;                 // completion is implied by the save row
    var had = ex.hasOwnProperty(k);
    var newJ = snapValue(nw[k]);
    if (!had) {
      // A key with an EMPTY value is not an addition. The client posts every field
      // the section declares, so on a section's first save — where the stored
      // section is still {} — a line here claimed the saver had "added" every field
      // in that section, one row per field, all naming them. That is the owner's
      // "untouched fields show my name" report, and it buried the real edits.
      // Dropping it loses nothing: an absent key and a key holding '' are the same
      // thing to every reader (snapValue maps both to ''), so the first real value
      // for this field still diffs correctly against the empty it replaced.
      if (newJ === '') return;
      lines.push(line('added', k, '', newJ));
    } else if (snapValue(ex[k]) !== newJ) {
      lines.push(line('changed', k, snapValue(ex[k]), newJ));
    }
  });
  Object.keys(ex).forEach(function(k) {
    if (/_links$/.test(k)) return;
    if (k === 'done') return;
    // The same rule in the other direction: removing a key that held nothing
    // removes nothing. A genuine deletion still records, with the value it
    // destroyed — which is what a restore reads to put the field back.
    if (!nw.hasOwnProperty(k)) {
      var wasJ = snapValue(ex[k]);
      if (wasJ === '') return;
      lines.push(line('removed', k, wasJ, ''));
    }
  });

  // Uploads leave no trace anywhere else: file keys are `*_links` (skipped above by
  // design) and Drive is never enumerated. One line per uploaded file, sharing the
  // save's timestamp.
  //
  // This does NOT reintroduce the `_links`-key noise, for four independent reasons:
  // the Field ID here is the SOURCE field (f_qcDocs), never the derived key
  // (f_qcDocs_links); a line is emitted only when a human actually picked a file;
  // the `/_links$/` skips above still suppress a spurious `added` delta on first
  // upload; and 'uploaded' is its own event value, so a reader filters on the event
  // and never on the shape of a field name. The URL is deliberately not stored: it
  // is already in fields[<fid>_links], it is long, and it is re-derivable.
  (uploads || []).forEach(function(u) {
    if (!u) return;
    lines.push(line('uploaded', u.fieldId || '', '', snapValue(u.name || '')));
  });
  return lines;
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: getAuditLog — returns the audit trail for one IR, OLDEST FIRST
// ──────────────────────────────────────────────────────────────────────────────
// Two kinds of line match, and the second is the whole reason the workflow half of
// the timeline needs no new storage:
//
//   section line   ir  === irNumber                      (an ordinary save)
//   workflow line  sec === irNumber AND ir starts with '__'
//
// Workflow writes (every __IRS__ patch) are recorded in the TICKET's own file, with
// `ir` = '__IRS__' and the real IR in `sec`. That is not a trick to make this reader
// work — it is where the entry belongs: a status change on IR409 IS IR409's history,
// and in the sheet version it was written all along, merely unreachable from here
// because the reader matched rows by one column. The `__` guard below is what keeps
// a future sentinel store from leaking into a real ticket's history.
//
// Every returned entry reports `irNumber` as the IR it is ABOUT — for a workflow
// line that is `sec`, never the store name in `ir`.
//
// The read is per-IR, so there is no whole-log scan: the file is ~40 KB and holds
// only this ticket's activity.
//
// `limit` bounds the RESPONSE. It trims from the OLDEST end, because the caller (a
// timeline) wants the most recent activity, and the file order is append-only
// chronological.
//
// `fieldId` narrows the read to ONE field's changes — the field history view, the
// right-click-a-cell equivalent the owner asked for. It filters BEFORE the cap, and
// that ordering is the whole reason the parameter exists: filtering after the trim
// would hand back "that field's changes, minus whatever older ones fell outside the
// ticket's newest 400 lines" — and the OLDEST entries are exactly the ones a
// restore reaches for. With the filter first, `limit` bounds THIS FIELD's history.
//
// A present `fieldId` matches on the line's own `fid`, which means a workflow line
// about that field (`status`, `assignee`, …) comes back with it — correct, since
// those ARE that field's history, and the reader already labels them as triage rows.
var AUDIT_RESPONSE_CAP = 400;

// ONE mapping from a stored audit line to the entry shape a client reads, so the
// reader below and every other caller of it cannot drift apart.
function auditEntryFromLine(l, irNumber) {
  var ir  = String(l.ir || '');
  var sec = String(l.sec || '');
  // A workflow line's own `ir` says `__IRS__` — the store name, not the ticket — so
  // reporting it verbatim would hand a consumer an entry it cannot attribute, and
  // make any future `e.irNumber === irNumber` filter silently drop every status
  // change. `irNumber` is the IR the line is ABOUT, in both halves.
  var isWorkflowRow = (sec === irNumber && ir.indexOf('__') === 0);
  return {
    timestamp: l.t,
    irNumber: isWorkflowRow ? sec : ir,
    sectionId: isWorkflowRow ? '' : sec,
    source: isWorkflowRow ? 'workflow' : 'section',
    savedBy: l.by, event: l.ev, fieldId: l.fid,
    oldValue: l.old, newValue: l.nw
  };
}

function getAuditLog(irNumber, limit, fieldId, authEmail) {
  if (!irNumber) throw new Error('irNumber is required.');
  // The audit trail names staff and records who changed what, and it takes a bare IR
  // number on trust — there is no per-record check to inherit. Refused outright.
  refuseCustomer(getEffectiveAccess(authEmail), 'the audit trail');
  var wantField = (fieldId == null) ? '' : String(fieldId);
  var lines = readAuditLines(auditSubjectFor(irNumber, irNumber));
  var entries = [];
  lines.forEach(function (l) {
    var ir  = String(l.ir || '');
    var sec = String(l.sec || '');
    var isSectionRow  = (ir === irNumber);
    var isWorkflowRow = (sec === irNumber && ir.indexOf('__') === 0);
    if (!isSectionRow && !isWorkflowRow) return;
    if (wantField && String(l.fid || '') !== wantField) return;
    // A row that records NOTHING is not history. Until buildAuditLines was fixed, a
    // section's first save wrote an `added` line for every field the section
    // declares — empty ones included — so every clock in that section named the
    // saver for a change nobody made. Those rows are already ON DISK for every IR
    // saved before the fix, and stored history is never rewritten (the backend is
    // under a pinned test that it erases nothing), so they are refused HERE instead.
    // Placed before the cap on purpose: dead rows must not push real ones out of
    // the newest 400, and the oldest rows are what a restore reaches for.
    if (l.ev === 'added'   && String(l.nw  || '') === '') return;
    if (l.ev === 'removed' && String(l.old || '') === '') return;
    entries.push(auditEntryFromLine(l, irNumber));
  });
  var cap = parseInt(limit, 10);
  if (isNaN(cap) || cap <= 0) cap = AUDIT_RESPONSE_CAP;
  if (cap > AUDIT_RESPONSE_CAP) cap = AUDIT_RESPONSE_CAP;
  // Ask BEFORE slicing. `entries.length === cap` after the slice says "truncated" for
  // a ticket holding exactly the cap, where nothing was hidden at all. The flag is
  // read by nothing in app.js today, which is exactly why it sat wrong: a reader
  // added later would trust it.
  var truncated = entries.length > cap;
  if (truncated) entries = entries.slice(entries.length - cap);
  return { status: 'ok', entries: entries, truncated: truncated };
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: listLegacyIRs
// The INDEX of the legacy I-PASSBOOK workbook: one row per per-IR tab (tabs named
// like "IR310 | S25P023"), each carrying its number, full tab label and a Sheets
// link. Tabs not matching /^IR\d+/ (Flow chart, index, format, etc.) are skipped.
// Token-gated.
//
// This is an INDEX and no longer carries an `embedUrl`, on purpose (2026-10-03).
// The embed URL pointed Google's own `/preview` endpoint at this workbook, which
// only works while the FILE is link-shared — and link-sharing is per FILE, not per
// tab, so it was what forced every legacy record to be readable by anyone holding
// the address, which is written in app.js and app.js is in a public repository.
// The address is out of the frontend now and the workbook is restricted, so the
// frame can never load again; dropping the URL is what stops it coming back. The
// records themselves arrive through getLegacyIR below, one at a time, read by this
// script as the file's owner.
//
// The whole-workbook `workbookUrl` is still returned, because the frontend offers
// it as a link — not a frame. It opens only for a Google account that has been
// granted access to the file.
// ──────────────────────────────────────────────────────────────────────────────
function listLegacyIRs(authEmail) {
  // The legacy workbook is the pre-IR history of every customer at once, with no
  // per-company boundary anywhere in it to filter on — the tabs are labelled by IR
  // number and nothing else. So the only safe answer for a customer is no.
  refuseCustomer(getEffectiveAccess(authEmail), 'legacy records');
  var sheetId = requireStoreId('legacySheetId');
  var ss = SpreadsheetApp.openById(sheetId);
  var sheets = ss.getSheets();
  var workbookUrl = 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit';
  var records = [];
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    var m = name.match(/^IR\s*(\d+)/i);
    if (!m) continue;
    var gid = sheets[i].getSheetId();
    records.push({
      irNumber:  'IR' + m[1],
      label:     name,
      gid:       gid,
      openUrl:   'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit#gid=' + gid
    });
  }
  records.sort(function (a, b) {
    return parseInt(b.irNumber.replace(/\D/g, ''), 10) - parseInt(a.irNumber.replace(/\D/g, ''), 10);
  });
  return { status: 'ok', workbookUrl: workbookUrl, records: records };
}

// ──────────────────────────────────────────────────────────────────────────────
// ACTION: getLegacyIR
// ONE legacy record, as the grid of cells its tab displays. This is the read that
// replaces the embedded workbook: the app renders it read-only, so the record is
// still reachable inside the app even though the file is restricted and the browser
// can no longer open it.
//
// ONE TAB AT A TIME, never the workbook. This workbook has hundreds of tabs, and
// reading them all in a single call would be a slow, heavy answer to a question
// nobody asked — the user opened one record. It also keeps the cost proportional
// to what is looked at, which is the same reason listIRs only ever returns the one
// input tab.
//
// getDisplayValues, not getValues, for the same reason it is used in listIRs: the
// strings the sheet shows are what a person expects to read, and a Date object
// through JSON arrives in a shape the renderer would have to guess at.
// ──────────────────────────────────────────────────────────────────────────────
function getLegacyIR(irNumber, authEmail) {
  refuseCustomer(getEffectiveAccess(authEmail), 'legacy records');
  var target = String(irNumber == null ? '' : irNumber).trim();
  var digits = target.replace(/^IR\s*/i, '');
  if (!/^\d+$/.test(digits)) throw new Error('getLegacyIR needs an IR number (got "' + target + '").');
  var want = parseInt(digits, 10);

  var ss = SpreadsheetApp.openById(requireStoreId('legacySheetId'));
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = sheets[i].getName();
    var m = name.match(/^IR\s*(\d+)/i);
    if (!m || parseInt(m[1], 10) !== want) continue;
    var tab = sheets[i];
    var lastRow = tab.getLastRow(), lastCol = tab.getLastColumn();
    var grid = (lastRow < 1 || lastCol < 1)
      ? []
      : tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    return {
      status:   'ok',
      irNumber: 'IR' + m[1],
      label:    name,
      gid:      tab.getSheetId(),
      // The direct link is offered alongside the rendered copy: for the few people
      // who have been granted access to the file, the original is one tap away.
      openUrl:  'https://docs.google.com/spreadsheets/d/' + requireStoreId('legacySheetId') +
                '/edit#gid=' + tab.getSheetId(),
      grid:     grid
    };
  }
  return { status: 'error', message: 'No legacy record found for ' + target + '.' };
}

// ──────────────────────────────────────────────────────────────────────────────
// EDITOR-RUN: inventoryLegacyWorkbook
//
// WHY THIS EXISTS. The app already reads the legacy workbook, but it reads ONLY the
// tabs that are named like an IR: `listLegacyIRs` above matches /^IR\s*(\d+)/i and
// skips every other tab without ever saying that it did. The owner wants the
// investigation data and the rest of the IR material from this workbook inside the
// app — and "bring the workbook's data in" cannot be planned until somebody knows
// what is actually in there. Nothing in this environment can read it (the file is
// restricted, so a read from outside 401s), which leaves exactly one way to find
// out: a function he runs once from the editor and pastes back.
//
// IT IS NOT AN ACTION. It is run from the editor, like `rehearseRestore()`, and is
// deliberately NOT routed in doGet or doPost — so it adds no API surface, is
// unreachable from the app, and does not move API_VERSION. Nothing the app does
// changes when this is pasted.
//
// IT READS AND NOTHING ELSE. No store, no Drive folder, no mail, no write of any
// kind. The workbook is opened read-only by the script's owner account, which is the
// same access `listLegacyIRs` and `getLegacyIR` already use.
//
// WHAT IT PRINTS, and why each part is there:
//   · every tab's name, in the workbook's OWN TAB ORDER — because the only check
//     that this ran against the right file is that it matches what he sees when he
//     opens the Sheet: same tab count, same names, same order;
//   · its used dimensions, so a tab that looks empty in the UI but reports 1,000
//     rows is visible for what it is;
//   · how many of its rows hold ANYTHING AT ALL — which is the number that matters,
//     and deliberately not getLastRow(): a row that was merely formatted counts as
//     the last row and holds nothing, so getLastRow() turns a stray click at row
//     5,000 into a "5,000-row" tab. Counting the rows that actually hold a value is
//     the difference between "this tab has data" and "this tab has had a scrollbar";
//   · the first row that holds anything, wherever it sits — the header. Reporting
//     its ROW is the point: a tab whose header is on row 3 has a title or a blank
//     above it, which makes it a different kind of tab from one that starts at row 1.
//
//   inventoryLegacyWorkbook()   — run from the editor; prints to the execution log
// ──────────────────────────────────────────────────────────────────────────────
function inventoryLegacyWorkbook() {
  // Reading every cell of every tab is what makes the "rows with content" count
  // truthful rather than a guess, and it is the only real cost in here — so a tab
  // over this many cells is reported by its dimensions and marked unscanned instead
  // of being read. This workbook has hundreds of tabs; the ceiling exists so one
  // pathologically formatted tab cannot turn a 30-second diagnostic into a timeout.
  var MAX_CELLS = 200000;
  // When a tab is too big to read whole, how far down to look for its header.
  var HEADER_SEARCH_ROWS = 10;

  // Tabs to look INSIDE, after the one-line summary of every tab.
  //
  // The summary answers "what is in this workbook?"; this answers the question that
  // comes next and that no summary can: "what does a ROW of it look like?" For an IR
  // tab the summary is enough, because the app already renders one. For the tabs that
  // are NOT named like an IR it is not — and those are the tabs nobody has ever seen.
  // `inventoryLegacyWorkbook` reported that `STRIVER 003` is 31x2 with its first
  // non-empty row reading "Fuselage | 1", which is a title and a column count; it did
  // not report one cell of what is under them.
  //
  // SET THIS TO [] once the screens are designed. The summary is the part worth
  // keeping and running again; the peek is a one-off, and a diagnostic that keeps
  // printing the customer's own rows forever is a liability.
  //
  // IT IS NOW []. The peek was run its one time on 2026-10-06 by reading the four
  // tabs straight out of the Sheet, so those rows are known and there is no reason
  // to print them again — nor for the owner to run this function to get them. The
  // mechanism stays: put a tab name back here if a new tab ever appears and the
  // workbook is not readable from outside.
  var PEEK_TABS = [];

  var ss = SpreadsheetApp.openById(requireStoreId('legacySheetId'));
  var sheets = ss.getSheets();

  var lines = [];
  var irTabs = 0, otherTabs = 0, errored = 0;

  lines.push('LEGACY WORKBOOK INVENTORY — "' + ss.getName() + '"');
  lines.push(sheets.length + ' tab(s), in the order they appear in the workbook. ' +
             'Each line: name — dimensions, rows holding anything, and the header row.');
  lines.push('');

  for (var i = 0; i < sheets.length; i++) {
    var tab = sheets[i];
    var name = '(unnamed)';
    var isIR = false;
    var dims = '?';
    var filled = '?';
    var header = '(none)';

    // One bad tab must not cost the whole inventory — a chart sheet or a tab this
    // account cannot open is reported as a line, not thrown as a failed run.
    try {
      name = tab.getName();
      isIR = /^IR\s*\d+/i.test(name);
      if (isIR) irTabs++; else otherTabs++;

      var lastRow = tab.getLastRow();
      var lastCol = tab.getLastColumn();
      dims = lastRow + ' rows x ' + lastCol + ' cols';

      if (lastRow < 1 || lastCol < 1) {
        filled = '0';
        header = '(empty tab)';
      } else if (lastRow * lastCol > MAX_CELLS) {
        filled = 'not scanned (over ' + MAX_CELLS + ' cells)';
        // Still worth finding the header, and cheaply: the top slice only.
        var top = tab.getRange(1, 1, Math.min(lastRow, HEADER_SEARCH_ROWS), lastCol).getDisplayValues();
        for (var t = 0; t < top.length; t++) {
          if (top[t].join('').trim() !== '') {
            header = 'header@r' + (t + 1) + ': ' + top[t].join(' | ');
            break;
          }
        }
      } else {
        var grid = tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
        var filledRows = 0, headerRow = 0, headerCells = null;
        for (var r = 0; r < grid.length; r++) {
          var row = grid[r], holds = false;
          for (var c = 0; c < row.length; c++) {
            if (String(row[c]).trim() !== '') { holds = true; break; }
          }
          if (!holds) continue;
          filledRows++;
          if (!headerRow) { headerRow = r + 1; headerCells = row; }
        }
        filled = String(filledRows);
        header = headerRow
          ? 'header@r' + headerRow + ': ' + headerCells.join(' | ')
          : '(no content)';
      }
    } catch (err) {
      errored++;
      header = 'ERROR reading this tab: ' + ((err && err.message) ? err.message : String(err));
    }

    // The [IR] / [--] tag is the split `listLegacyIRs` makes silently: the first
    // group already has a screen in the app, the second is the part nobody has seen.
    lines.push((isIR ? '[IR] ' : '[--] ') + name + ' — ' + dims + ', ' + filled +
               ' row(s) with content, ' + header);
  }

  lines.push('');
  lines.push('IR-numbered tabs (already reachable in the app): ' + irTabs +
             '   ·   other tabs: ' + otherTabs +
             (errored ? '   ·   tabs that could not be read: ' + errored : ''));

  // The peek, when one is asked for. It takes `ss` rather than opening the workbook
  // again on purpose: this file is allowed exactly five SpreadsheetApp sites and a
  // suite counts them, so a diagnostic that would make it six is a diagnostic that
  // has to justify itself. Passing the handle in does not.
  if (PEEK_TABS.length) {
    lines.push('');
    lines = lines.concat(legacyPeekLines(ss, PEEK_TABS));
  }

  // ONE report() PER LINE, not one very long one. This workbook has hundreds of tabs,
  // and a single execution-log entry of a thousand lines is exactly the thing the log
  // folds away and a copy-paste truncates — which would hand back a partial inventory
  // that looks complete. `report` is the same console.log every other editor-run
  // function uses, so this output lands in the same place as `runNightlyBackup()`'s.
  lines.forEach(function (line) { report(line); });
  return 'Inventory of ' + sheets.length + ' tab(s) printed to the execution log — ' +
         'copy it back in full.';
}

// ──────────────────────────────────────────────────────────────────────────────
// THE PEEK — the top-left corner of a named list of tabs, one line per row.
//
// It exists because a summary cannot design a screen. Knowing that `S100 TC` is 81x7
// and headed "Root Cause Analysis" says the tab is worth a screen; it does not say
// whether a row of it is one investigation, one finding, or one part. Only the columns
// do, and the columns are what this prints.
//
// IT IS HANDED THE OPEN SPREADSHEET and never opens one itself — see the note at the
// call site. Read-only, editor-run, not in the router map, and it bumps no version.
//
// WHAT IT PRINTS IS THE WORKBOOK'S OWN CONTENT, which is the customer's. It goes to
// the execution log and nowhere else: nothing here is committed, and nothing here is
// served. Read the output; do not paste it into a file.
function legacyPeekLines(ss, tabNames) {
  // How much of each tab, and how much of each cell. The point is the COLUMNS — what
  // each field is called — not the data underneath them. A 50-column form printed
  // whole is one line the log wraps into unreadability, which is the exact failure
  // this file's per-line reporting style exists to avoid.
  var MAX_ROWS = 12;
  var MAX_COLS = 24;
  var MAX_CELL = 30;

  var lines = [];
  var all = ss.getSheets();
  // Object.create(null), not {}: a tab called "constructor" would otherwise be found
  // in the prototype chain and reported as a tab that does not exist. Cheap to be
  // right about, and impossible to debug from the log if it ever happens.
  var byName = Object.create(null);
  for (var i = 0; i < all.length; i++) byName[all[i].getName()] = all[i];

  // The newest IR tab rides along, always. `FORMAT` shows the layout somebody
  // INTENDED; only a live tab shows whether that is the layout people actually fill
  // in. The two are worth reading side by side, and the newest IR is the cheapest way
  // to get the second without having to name it.
  var newest = null, newestNum = -1;
  for (var n = 0; n < all.length; n++) {
    var m = /^IR\s*(\d+)/i.exec(all[n].getName());
    if (m && Number(m[1]) > newestNum) { newestNum = Number(m[1]); newest = all[n].getName(); }
  }

  var wanted = tabNames.slice();
  if (newest && wanted.indexOf(newest) < 0) wanted.push(newest);

  lines.push('WORKBOOK PEEK — ' + wanted.length + ' tab(s), first ' + MAX_ROWS +
             ' rows x ' + MAX_COLS + ' cols. "·" = empty cell, "…" = cut off.');

  for (var t = 0; t < wanted.length; t++) {
    var want = wanted[t];
    var tab = byName[want];
    lines.push('');

    if (!tab) {
      // A near miss is the usual reason a name fails — an extra space, a different
      // case — and printing the near miss saves a trip to the workbook to find out
      // it was one character out.
      var near = [];
      for (var k = 0; k < all.length; k++) {
        if (all[k].getName().toLowerCase().indexOf(want.toLowerCase()) >= 0) {
          near.push(all[k].getName());
        }
      }
      lines.push('### ' + want + ' — NO TAB WITH THIS EXACT NAME');
      lines.push('    ' + (near.length ? 'did you mean: ' + near.join(' , ')
                                       : 'nothing in the workbook resembles it'));
      continue;
    }

    try {
      var lastRow = tab.getLastRow();
      var lastCol = tab.getLastColumn();
      var rows = Math.min(lastRow, MAX_ROWS);
      var cols = Math.min(lastCol, MAX_COLS);

      lines.push('### ' + want + ' — ' + lastRow + ' x ' + lastCol +
                 (rows < lastRow ? ', first ' + rows + ' rows' : '') +
                 (cols < lastCol ? ', first ' + cols + ' of ' + lastCol + ' cols' : ''));

      if (lastRow < 1 || lastCol < 1) {
        lines.push('    (empty tab)');
        continue;
      }

      var grid = tab.getRange(1, 1, rows, cols).getDisplayValues();
      for (var r = 0; r < grid.length; r++) {
        var cells = [], holds = false;
        for (var c = 0; c < grid[r].length; c++) {
          var v = String(grid[r][c]).replace(/\s+/g, ' ').trim();
          if (v === '') { cells.push('·'); continue; }
          holds = true;
          cells.push(v.length > MAX_CELL ? v.slice(0, MAX_CELL) + '…' : v);
        }
        // A blank row prints as one mark, not as twenty-four dots. The GAP is the
        // information — it is where a department band ends and the field labels begin
        // — and it reads at a glance only when it is one character wide.
        lines.push(holds ? 'r' + (r + 1) + ' | ' + cells.join(' | ')
                         : 'r' + (r + 1) + ' | (blank)');
      }
    } catch (err) {
      lines.push('### ' + want + ' — COULD NOT BE READ: ' +
                 ((err && err.message) ? err.message : String(err)));
    }
  }

  return lines;
}

// ──────────────────────────────────────────────────────────────────────────────
// THE EMAIL INDEX — the survey that has to happen before a line of it can be read.
//
// WHAT IS KNOWN, and this is all of it: a crawl over TWO mailboxes was run on
// 2026-10-06 and produced **2393 rows / 646 threads covering 370 of 452 IRs**, in a
// place referred to as `Email_Index`. What is NOT known is which spreadsheet holds
// it, what its columns are called, and how one row attaches to one IR. None of the
// three can be discovered from this repository: the crawl was run from an Apps
// Script editor and never committed, so there is no `Email_Index` string anywhere in
// this file, no `GmailApp` use, and no column definition to read.
//
// The owner's ask of 2026-10-09 — *"my app should be ready to fly from day 1 with all
// previous contexts"* — cannot start until that is answered. Writing an importer
// against a GUESSED schema is the one mistake this file already carries a scar for:
// the door once shipped with `ContentService.MimeType.HTML`, a member that does not
// exist, and every test passed because the test double had invented the same member.
// A guessed column mapping is that same mistake with more columns and more rows.
//
// SO: ONE RUN, ONE PASTE, AND NO EDITING. Unlike `inventoryLegacyWorkbook()`, this
// cannot be pointed at a fixed id, because the id is part of what is unknown. It
// searches for it and inventories what it finds, in one go — so a run either answers
// the question outright or comes back with the list of files to choose from.
//
// IT IS NOT AN ACTION. No route in doGet or doPost: it adds no API surface, is
// unreachable from the app, and moves no version. It reads and writes nothing — no
// store, no Drive write, no mail.
//
// **IT DOES NOT TOUCH GMAIL, deliberately.** Crawling the mailboxes again is what the
// original run already did, and asking for a Gmail scope would force every account on
// this deployment to re-authorise the whole app for a one-off survey. Drive and
// Sheets are scopes the app already holds. If the search finds nothing, the answer is
// to open the file by hand and paste its address, not to reach for the mailboxes.
//
// WHAT IT PRINTS: which account it ran as — the two mailboxes belong to different
// accounts and a file one can see the other frequently cannot — then, for each
// spreadsheet found, every tab as `name — dimensions, rows holding anything, and the
// header row`. That is `inventoryLegacyWorkbook()`'s exact line shape, kept the same
// on purpose: the only check that it ran against the right file is that the tab list
// matches what he sees when he opens the Sheet. The scan below is written out rather
// than shared with that function — that one has already been run, its output is
// recorded, and a shared helper would change its report to tidy a diagnostic.
//
// THE HEADER ROW IS THE PRIZE. `Email_Index`'s columns are what an importer has to
// map, and the row they sit on is the second thing: a header on row 3 means a title
// above it, which is a different kind of tab from one that starts at row 1.
//
//   inventoryEmailIndex()   — run from the editor; prints to the execution log
// ──────────────────────────────────────────────────────────────────────────────
function inventoryEmailIndex() {
  // A file this account can see but that holds nothing readable is a line, not a
  // failed run. Same ceiling and same reason as the workbook survey: one
  // pathologically formatted tab must not turn a 30-second diagnostic into a timeout.
  var MAX_CELLS = 200000;
  var HEADER_SEARCH_ROWS = 12;
  // Search breadth. Small on purpose — the output has to be pasted back in full, and
  // a hundred-file dump is one the execution log folds away and a copy truncates,
  // which is the exact failure this file's per-line reporting style exists to avoid.
  var MAX_FILES = 12;
  var MAX_TABS_PER_FILE = 40;
  // Both spellings are tried: Drive's query language took `title` for years and
  // `name` is the current field, and which one this deployment's Drive accepts is
  // not something to guess at when a thrown query is caught and printed either way.
  var TERMS = ['email', 'index', 'response', 'support', 'passbook'];

  var lines = [];
  var who = '(could not read)';
  try { who = Session.getActiveUser().getEmail() || '(blank)'; } catch (e) { /* keep the placeholder */ }

  lines.push('EMAIL INDEX INVENTORY — run as ' + who);
  lines.push('');

  // ── The search ───────────────────────────────────────────────────────────────
  // Deduplicated by file id, because a file called "Customer Support Index" matches
  // two of the terms and would otherwise be inventoried twice. The id is printed in
  // full: it is the one thing needed to point a reader at this file later.
  var found = [];
  var seen = {};
  lines.push('Spreadsheets this account can see whose name contains any of: ' +
             TERMS.join(', ') + '  (up to ' + MAX_FILES + ')');
  lines.push('');
  for (var t = 0; t < TERMS.length; t++) {
    var it = null;
    try {
      it = DriveApp.searchFiles("mimeType = 'application/vnd.google-apps.spreadsheet' and title contains '" + TERMS[t] + "'");
    } catch (err1) {
      try {
        it = DriveApp.searchFiles("mimeType = 'application/vnd.google-apps.spreadsheet' and name contains '" + TERMS[t] + "'");
      } catch (err2) {
        lines.push('### the Drive search for "' + TERMS[t] + '" failed: ' +
                   ((err2 && err2.message) ? err2.message : String(err2)));
        continue;
      }
    }
    while (it.hasNext() && found.length < MAX_FILES) {
      var f = it.next();
      var fid = f.getId();
      if (seen[fid]) continue;
      seen[fid] = true;
      found.push(f);
      var when = '(unknown)';
      // The zone is the literal, not `Session.getScriptTimeZone()`: every date this
      // file prints is IST by the literal, and a diagnostic that silently followed a
      // project setting nobody looks at would disagree with the survey beside it.
      try {
        when = Utilities.formatDate(f.getLastUpdated(), 'Asia/Kolkata', 'yyyy-MM-dd');
      } catch (e2) { /* keep the placeholder */ }
      lines.push('  ' + f.getName() + '   ·   id ' + fid + '   ·   updated ' + when);
    }
  }
  if (!found.length) {
    lines.push('  (none found)');
    lines.push('');
    lines.push('>>> Nothing to inventory. Either the file belongs to the OTHER mailbox\'s');
    lines.push('    account and is not shared with this one, or it is named something none');
    lines.push('    of these terms matches. Open it yourself and paste its address back.');
    lines.forEach(function (l) { report(l); });
    return 'Email Index: search only — 0 candidate(s).';
  }
  lines.push('');
  lines.push('Nothing above is written or moved. The lines below are each file\'s tabs.');
  lines.push('');

  // ── The inventory ────────────────────────────────────────────────────────────
  for (var k = 0; k < found.length; k++) {
    var file = found[k];
    lines.push('════════ ' + file.getName() + '  (id ' + file.getId() + ') ════════');
    try {
      var ss = SpreadsheetApp.openById(file.getId());
    } catch (err3) {
      lines.push('### could not be opened: ' + ((err3 && err3.message) ? err3.message : String(err3)));
      lines.push('');
      continue;
    }

    var sheets = ss.getSheets();
    lines.push(sheets.length + ' tab(s). Each: name — dimensions, rows holding anything, header row.');
    if (sheets.length > MAX_TABS_PER_FILE) {
      lines.push('(only the first ' + MAX_TABS_PER_FILE + ' are listed)');
    }
    for (var i = 0; i < sheets.length && i < MAX_TABS_PER_FILE; i++) {
      var tab = sheets[i];
      var name = '(unnamed)', dims = '?', filled = '?', header = '(none)';
      try {
        name = tab.getName();
        var lastRow = tab.getLastRow();
        var lastCol = tab.getLastColumn();
        dims = lastRow + ' rows x ' + lastCol + ' cols';
        if (lastRow < 1 || lastCol < 1) {
          filled = '0';
          header = '(empty tab)';
        } else if (lastRow * lastCol > MAX_CELLS) {
          filled = 'not scanned (over ' + MAX_CELLS + ' cells)';
          var top = tab.getRange(1, 1, Math.min(lastRow, HEADER_SEARCH_ROWS), lastCol).getDisplayValues();
          for (var q = 0; q < top.length; q++) {
            if (top[q].join('').trim() !== '') {
              header = 'header@r' + (q + 1) + ': ' + clipRow(top[q]);
              break;
            }
          }
        } else {
          // Rows holding ANYTHING, deliberately not getLastRow(): a row that was
          // merely formatted counts as the last row and holds nothing, so
          // getLastRow() turns a stray click at row 5,000 into a "5,000-row" tab.
          var grid = tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
          var filledRows = 0, headerRow = 0, headerCells = null;
          for (var r2 = 0; r2 < grid.length; r2++) {
            var row = grid[r2], holds = false;
            for (var c = 0; c < row.length; c++) {
              if (String(row[c]).trim() !== '') { holds = true; break; }
            }
            if (!holds) continue;
            filledRows++;
            if (!headerRow) { headerRow = r2 + 1; headerCells = row; }
          }
          filled = String(filledRows);
          header = headerRow
            ? 'header@r' + headerRow + ': ' + clipRow(headerCells)
            : '(no content)';
        }
      } catch (err4) {
        header = 'ERROR reading this tab: ' + ((err4 && err4.message) ? err4.message : String(err4));
      }
      lines.push('  ' + name + ' — ' + dims + ', ' + filled + ' row(s) with content, ' + header);
    }
    lines.push('');
  }

  lines.push('>>> Copy this back in full. The header rows are what an importer maps, and');
  lines.push('    the tab carrying ~2393 rows is the one the crawl built.');

  // ONE report() PER LINE, for the same reason the workbook survey does it: a single
  // thousand-line log entry is what the log folds away and a paste truncates, and a
  // truncated inventory looks like a complete one.
  lines.forEach(function (line) { report(line); });
  return 'Email Index: ' + found.length + ' file(s) surveyed — copy the log back in full.';
}

// One header row, printed so it stays ON ONE LINE. A 50-column form printed whole is
// a line the execution log wraps into unreadability, and the columns are the entire
// point of printing it — see the two surveys above.
function clipRow(cells) {
  var MAX_CELL = 46;
  var out = [];
  for (var i = 0; i < cells.length; i++) {
    var v = String(cells[i] == null ? '' : cells[i]).replace(/\s+/g, ' ').trim();
    if (v.length > MAX_CELL) v = v.slice(0, MAX_CELL - 1) + '…';
    out.push(v);
  }
  return out.join(' | ');
}


// ──────────────────────────────────────────────────────────────────────────────
// ONE-TIME SETUP — run these from the Apps Script editor, in this order.
//
//   initializeStore()      creates _store/ and seeds the empty files
//   seedDepartments()      creates any MISSING department (ADD ONLY — never changes one)
//   seedMemberships()      adds one department edge per person
//   bootstrapAdmin()       creates the admin account (passwordless)
//   seedAccounts()         creates one account per seeded member (passwordless)
//
// There is no cutover ordering problem any more, and that is worth stating plainly
// because the previous version of this file had a long comment explaining why there
// WAS one. The old order existed because (a) widening a DEPARTMENTS tab would be read
// positionally by the still-live old backend and misgrant every section, and (b) the
// APP_DATA merge rewrote rows the live app was reading. Neither exists now: there are
// no columns and no rows, `_store/` is a folder the old backend never looks at, and
// the store starts empty. The whole pre-flight/cutover split collapses into "run five
// functions, then deploy".
//
// seedAccounts() is last because it skips the admin address outright (isAdminEmail),
// so the admin's one printed password comes from bootstrapAdmin() and every other
// person's comes from seedAccounts(). Both functions are safe to re-run.
//
//   Anytime after go-live:
//     maintenancePruneSessions(), maintenancePruneAuditLog()
// ──────────────────────────────────────────────────────────────────────────────

// report() — MAKE AN EDITOR-FACING REPORT VISIBLE.
//
// These functions RETURN a human-readable report, and returning it is still right:
// it keeps them callable from a future UI, and the suites assert on the strings.
// But when you run one from the Apps Script editor, the execution log shows ONLY
// what the code logs — a returned value is never displayed. So without this, a run
// reports "Execution completed" and nothing else: no `dropped` grant list, no
// one-time admin password. Every one of those is something an operator has to READ
// to run the setup safely, which makes an un-loggable report the same as no report.
//
// Wrap EVERY report return in this. The early refusals matter most: "refusing to
// overwrite" is exactly the message that must not be swallowed.
function report(msg) {
  console.log(msg);
  return msg;
}

// Create the department names as EMPTY rows — names only, NO section grants.
// Deliberately no grants: which department may edit which section is the owner's
// call, and a guess here would hand out edit rights nobody asked for. Tick them in
// the app's Departments tab.
var SEED_DEPARTMENTS = [
  'Production', 'QC', 'Flight Test', 'IQC', 'Purchase',
  'Inventory', 'CR', 'Compliance', 'Engineering', 'Management'
];

// ──────────────────────────────────────────────────────────────────────────────
// HISTORICAL — the owner's grant mapping, supplied 2026-09-16. THE VALUES ARE NO
// LONGER READ BY ANYTHING; only the KEYS are still used, as the list of departments
// a fresh install should create.
// ──────────────────────────────────────────────────────────────────────────────
// Until v95 this drove what a department could edit: getEffectiveAccess() read the
// live grants it seeded. Since v95 edit is the DEFAULT for every staff account, so
// there is nothing left to grant — the Departments grid is now an OFF-SWITCH, and
// `revokes` (see accessStore) is where that lives. Keeping the values rather than
// deleting them because they are the only in-repo record of what the old model
// actually granted, and a rollback to the pre-v95 backend needs them still correct.
// Reproduced here in full, in the CURRENT letters (A–G, after Costing was split out
// of Investigation on 2026-10-13):
//
//   Production   A B C D E G    QC         A B C D F   Flight Test  F
//   Purchase     C D            Inventory  A C D G     Engineering  C D
//   CR           — (Triage)     Management — (Triage)  IQC / Compliance  —
//
// An empty list is a REAL answer, not an omission: CR and Management hold Triage and
// edited no section at all — that is what makes Triage a second axis rather than a
// seventh permission key. IQC and Compliance held neither.
var SEED_GRANTS = {
  'production':  ['sec-b', 'sec-c', 'sec-d', 'sec-cost', 'sec-e', 'sec-g'],
  'qc':          ['sec-b', 'sec-c', 'sec-d', 'sec-cost', 'sec-f'],
  'flight-test': ['sec-f'],
  'iqc':         [],
  'purchase':    ['sec-d', 'sec-cost'],
  'inventory':   ['sec-b', 'sec-d', 'sec-cost', 'sec-g'],
  'cr':          [],
  'compliance':  [],
  'engineering': ['sec-d', 'sec-cost'],
  'management':  []
};

// Departments that may Triage. A SEPARATE axis from the section maps, and since v95
// it is the only thing that still makes the Overview editable. Still live: a NEW
// department of one of these names is created holding Triage. It says nothing about a
// department that already exists — the seed never rewrites one.
var TRIAGE_DEPARTMENTS = ['cr', 'management'];

// ──────────────────────────────────────────────────────────────────────────────
// SEEDED MEMBERSHIPS — person ↔ department edges. Owner's list, 2026-09-16.
// ──────────────────────────────────────────────────────────────────────────────
// Purchase and Inventory get BOTH edges for all three people. That is deliberate,
// not lazy: the owner gave one list covering two departments, and the codebase's own
// rule is that inferring which person belongs to which is exactly the "a wrong guess
// grants write access silently" failure. The two departments have DIFFERENT grants
// (B/D/G vs D), so merging them would be wrong too. Both edges is faithful, and it is
// reversible in the Departments tab in seconds.
//
// IQC and Compliance are deliberately absent — nobody was named for them. They hold
// no grants anyway, so this changes nothing about anyone's access; seedMemberships()
// says so in its report so the omission reads as intentional.
var SEED_MEMBERSHIPS = {
  'production':  ['ganesh.suryavanshi', 'satish.dhanawade', 'mukesh.mane', 'nilesh.pawar'],
  'qc':          ['angad.kumbhar'],
  'flight-test': ['ankit.prajapati', 'vicky.malekar', 'angad.kumbhar'],
  'purchase':    ['vaibhav.panchal', 'purchase', 'tushar.kadam'],
  'inventory':   ['vaibhav.panchal', 'purchase', 'tushar.kadam'],
  'engineering': ['lavlesh.poyarekar', 'rushabh.rambhiya', 'ravi.maurya', 'shubham.jolapara', 'ravi'],
  'cr':          ['adhik.nair', 'monish.raza'],
  'management':  ['ravi', 'harshad']
};

function seedDepartments() {
  return report(withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json') || {};
    if (!store.departments) store.departments = {};
    if (!store.memberships) store.memberships = {};

    var ts = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
    var created = [], kept = [];

    Object.keys(SEED_GRANTS).forEach(function (key) {
      if (store.departments[key]) {
        // ⚠ ADD ONLY. This used to UPSERT — rewriting `grants`, `active` and `triage`
        // to match SEED_GRANTS and DELETING any section key that list did not name.
        // That is intolerable now: since v95 the Departments grid IS the off-switch, so
        // a re-seed would restore edit that somebody had deliberately taken away. It
        // now creates what is missing and touches NOTHING that exists — not the
        // permissions, not Triage, not the active flag — which is the rule
        // seedMemberships() has always followed. A seed that removes things is not a
        // seed.
        kept.push(key);
        return;
      }

      // A NEW department is created with edit ON everywhere, which is the v95 default
      // and therefore an EMPTY revoke set. Triage comes from TRIAGE_DEPARTMENTS — still
      // live for exactly this, and for nothing else.
      store.departments[key] = {
        name:      seedDeptName(key),
        active:    'yes',
        revokes:   {},
        triage:    TRIAGE_DEPARTMENTS.indexOf(key) > -1,
        updatedAt: ts,
        updatedBy: 'seed'
      };
      created.push(key);
    });

    // ONE key per department, written as one file. A department SEED_GRANTS does not
    // name is left untouched rather than deleted, and since v95 that is now true of the
    // named ones too.
    writeJsonLocked('access.json', store);

    var lines = [];
    lines.push(created.length ? 'Created (' + created.length + '): ' + created.join(', ') : 'Created: none');
    lines.push(kept.length ? 'Left untouched (' + kept.length + '): ' + kept.join(', ') : 'Left untouched: none');
    lines.push('');
    lines.push('ADD ONLY — this never changes a department that already exists. Not its');
    lines.push('permissions, not its Triage, not its active flag.');
    lines.push('Every staff account can edit every section by default. To take that away,');
    lines.push('untick a section for a department in User Access → Departments.');
    return lines.join('\n');
  }));
}

// ──────────────────────────────────────────────────────────────────────────────
// seedCompanies() — build the register out of the spellings the intake sheet ALREADY
// carries, so the owner corrects a list instead of typing one.
// ──────────────────────────────────────────────────────────────────────────────
// CREATE ONLY, like seedDepartments and seedMemberships: a company already registered
// keeps its name, its aliases and its contacts untouched. A re-run after the owner has
// corrected a name must not undo the correction, and that is the whole reason this is
// not an upsert.
//
// IT GROUPS BY SPELLING, NOT BY MEANING. Spellings that normalise to the same string
// become ONE company holding all of them as aliases. Two spellings that are merely
// SIMILAR — a typo, a missing word, a division tacked on the end — become two
// companies, because nothing in the sheet says they are the same organisation and
// guessing would merge two real ones and hand one of them the other's tickets. Merging
// those is a human act, done in the register: add one spelling as another name for the
// other company. The report below lists what it created so that act is easy.
//
// Nothing here is written back to the repo, and no company name is hard-coded in this
// file — every name comes out of the sheet at run time.
function seedCompanies() {
  var grid = intakeGrid();
  if (!grid || grid.length < 2) return report('Companies: the intake sheet has no rows — nothing to seed.');
  var col = companyColumnIndex(grid[0]);
  if (col < 0) return report('Companies: could not find the company column in the intake sheet (see companyColumnIndex).');

  var groups = {}, skipped = {};
  for (var r = 1; r < grid.length; r++) {
    var cell = (grid[r] || [])[col];
    var raw  = String(cell == null ? '' : cell).trim();
    if (isCompanyPlaceholder(raw)) { var p = raw || '(blank)'; skipped[p] = (skipped[p] || 0) + 1; continue; }
    var k = sameCompanyKey(raw);
    if (!groups[k]) groups[k] = { spellings: {}, rows: 0 };
    groups[k].spellings[raw] = (groups[k].spellings[raw] || 0) + 1;
    groups[k].rows++;
  }

  var store = companiesStore();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
  var created = [], kept = 0;

  Object.keys(groups).forEach(function (k) {
    var g = groups[k];
    // The canonical name is the spelling the form used MOST: it is the one an admin is
    // likeliest to recognise, and any other rule (longest, first) picks a different
    // name for no reason a human could predict.
    var best = Object.keys(g.spellings).sort(function (a, b) {
      return (g.spellings[b] - g.spellings[a]) || (a < b ? -1 : 1);
    })[0];
    var key = companyKeyFromName(best);
    if (!key) return;
    if (store.companies[key]) { kept++; return; }

    var others = Object.keys(g.spellings).filter(function (s) { return sameCompanyKey(s) !== sameCompanyKey(best); });
    store.companies[key] = {
      name: best, email: '', phone: '', address: '', city: '', state: '', pincode: '', notes: '',
      sheets: others,
      contacts: [],
      createdAt: stamp, updatedAt: stamp, updatedBy: 'seedCompanies()'
    };
    created.push(best + (others.length ? '  (+' + others.length + ' other spelling' + (others.length > 1 ? 's' : '') + ')' : '') + '  — ' + g.rows + ' ticket(s)');
  });

  if (created.length) writeJson('companies.json', store);

  var lines = [];
  lines.push('Companies seeded into _store/companies.json');
  lines.push('');
  lines.push(created.length ? 'Created (' + created.length + '):' : 'Created: none');
  created.sort().forEach(function (c) { lines.push('  · ' + c); });
  if (kept) lines.push('Left untouched: ' + kept + ' already in the register.');
  var placeholders = Object.keys(skipped);
  if (placeholders.length) lines.push('Skipped as not-a-company: ' + placeholders.join(', '));
  lines.push('');
  lines.push('ADD ONLY — this never changes a company already in the register.');
  lines.push('These are SHEET SPELLINGS grouped by exact match. Two spellings that are only');
  lines.push('SIMILAR are deliberately left as two companies — open the register in the app');
  lines.push('and add one as "another name" for the other to merge them.');
  return report(lines.join('\n'));
}

// ──────────────────────────────────────────────────────────────────────────────
// seedCompanyContacts() — attach the contact people, emails and cities from the
// client directory sheet to the companies seedCompanies() created.
// ──────────────────────────────────────────────────────────────────────────────
// ADD ONLY, and per CONTACT rather than per company: a contact whose email is already
// on the company is left alone, and a company the register does not know is reported
// rather than invented — a row here names a customer, and inventing an organisation
// from one column of a spreadsheet is how the register fills up with names that match
// nothing on a ticket.
//
// Run seedCompanies() FIRST. This reads the sheet named by `_store/ids.json` →
// `clientDirectorySheetId`.
function seedCompanyContacts() {
  // storeIds(), NOT requireStoreId(): this function's documented contract is to ANSWER
  // "not configured", never to throw. An operator running the seed before setting the
  // id needs to be told that, not handed a stack trace.
  var dirId = storeIds().clientDirectorySheetId;
  if (!dirId) return report('Contacts: no client directory sheet configured (add "clientDirectorySheetId" to _store/' + STORE_IDS_FILE + ').');
  var ss = SpreadsheetApp.openById(dirId);
  var tab = ss.getSheetByName(CONFIG.CLIENT_DIRECTORY_TAB);
  if (!tab) return report('Contacts: no tab named "' + CONFIG.CLIENT_DIRECTORY_TAB + '" in the client directory sheet.');

  var lastRow = tab.getLastRow(), lastCol = tab.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return report('Contacts: the client directory tab has no rows.');

  var grid   = tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  // Matched by HEADER SUBSTRING, the same discipline companyColumnIndex uses: a column
  // inserted in the sheet must not silently shift which field is read. `address` is
  // matched before `city` is tried by its own name, because the sheet's own header is
  // "Address/ City" — one column carrying both.
  var header = grid[0].map(function (h) { return String(h == null ? '' : h).toLowerCase(); });
  var find = function (needles) {
    for (var n = 0; n < needles.length; n++)
      for (var c = 0; c < header.length; c++) if (header[c].indexOf(needles[n]) > -1) return c;
    return -1;
  };
  var colCustomer = find(['customer']);
  var colContact  = find(['contact']);
  var colEmail    = find(['email']);
  var colPlace    = find(['address', 'city']);
  if (colCustomer < 0) return report('Contacts: no "Customer" column in the client directory tab.');

  var store = companiesStore();
  var byKey = {};                                  // normalised company spelling -> register key
  Object.keys(store.companies).forEach(function (key) {
    var c = store.companies[key] || {};
    [c.name || ''].concat(c.sheets instanceof Array ? c.sheets : []).forEach(function (n) {
      var k = sameCompanyKey(n);
      if (k && !byKey[k]) byKey[k] = key;
    });
  });

  var added = 0, matched = 0, unknown = {}, noContact = 0;
  var nextId = function (c) { return 'c' + ((c.contacts instanceof Array ? c.contacts.length : 0) + 1) + '-' + Date.now().toString(36); };
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');

  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var at = function (i) { return i < 0 ? '' : String(row[i] == null ? '' : row[i]).trim(); };
    var cust = at(colCustomer);
    if (isCompanyPlaceholder(cust)) continue;
    var key = byKey[sameCompanyKey(cust)];
    if (!key) { var d = cust; unknown[d] = (unknown[d] || 0) + 1; continue; }
    matched++;

    var cname = at(colContact), cemail = at(colEmail), place = at(colPlace);
    if (isCompanyPlaceholder(cname)) { cname = ''; }               // "NA" is not a person
    if (isCompanyPlaceholder(cemail)) { cemail = ''; }
    var rec = store.companies[key];
    if (!(rec.contacts instanceof Array)) rec.contacts = [];
    if (place && !rec.city) rec.city = place;

    if (!cname && !cemail) { noContact++; continue; }
    var dupe = false;
    rec.contacts.forEach(function (c) {
      if (cemail && sameCompanyKey(c.email) === sameCompanyKey(cemail)) dupe = true;
      if (!cemail && cname && sameCompanyKey(c.name) === sameCompanyKey(cname)) dupe = true;
    });
    if (dupe) continue;
    rec.contacts.push({ id: nextId(rec), name: cname, email: cemail, phone: '', active: true });
    rec.updatedAt = stamp;
    rec.updatedBy = 'seedCompanyContacts()';
    added++;
  }

  if (added) writeJson('companies.json', store);

  var lines = [];
  lines.push('Contacts seeded from "' + CONFIG.CLIENT_DIRECTORY_TAB + '"');
  lines.push('');
  lines.push('Rows read: ' + (grid.length - 1) + ' · matched a registered company: ' + matched);
  lines.push('Contacts added: ' + added + ' · rows with no contact person: ' + noContact);
  var unknownNames = Object.keys(unknown);
  if (unknownNames.length) {
    lines.push('');
    lines.push('⚠ ' + unknownNames.length + ' company spelling(s) on this sheet are NOT in the register,');
    lines.push('so nothing was attached to them. They appear in the app as "not yet in the register"');
    lines.push('where they can be added or merged by hand:');
    unknownNames.sort().forEach(function (n) { lines.push('  · ' + n + '  (' + unknown[n] + ' row(s))'); });
  }
  lines.push('');
  lines.push('ADD ONLY — a contact whose email is already on the company is left alone.');
  return report(lines.join('\n'));
}

// "flight-test" -> "Flight Test" for the display Name.
function seedDeptName(key) {
  var i = SEED_DEPARTMENTS.map(deptKeyFromName).indexOf(key);
  return i > -1 ? SEED_DEPARTMENTS[i] : key;
}

// ──────────────────────────────────────────────────────────────────────────────
// seedMemberships() — add the owner's person↔department edges, ADD ONLY.
// ──────────────────────────────────────────────────────────────────────────────
// Deliberately NOT setUserDepartments(): that REPLACES one person's whole list, which
// is right for an admin editing that person and wrong for a seed, because it would
// wipe any edge somebody added between the seed being written and being run. This
// only ever adds, and says so in its report — "nothing removed" is the property the
// operator needs to trust before running it.
function seedMemberships() {
  return report(withRowLockOrThrow(function () {
    var store = readJsonLocked('access.json') || {};
    if (!store.departments) store.departments = {};
    if (!store.memberships) store.memberships = {};

    var added = 0, already = 0, addedEmails = {};
    // Deterministic department order, so the report reads the same on every run.
    Object.keys(SEED_GRANTS).forEach(function (key) {
      var people = SEED_MEMBERSHIPS[key] || [];
      people.forEach(function (local) {
        var email = local.indexOf('@') > -1 ? local.toLowerCase() : local.toLowerCase() + '@' + CONFIG.ALLOWED_DOMAIN;
        var list  = (store.memberships[email] instanceof Array) ? store.memberships[email] : [];
        if (list.indexOf(key) > -1) { already++; return; }
        list.push(key);
        store.memberships[email] = list;
        addedEmails[email] = true;
        added++;
      });
    });

    writeJsonLocked('access.json', store);

    // Accounts that cannot sign in yet. The edge is still correct — department
    // capabilities read memberships directly — but User Access will list a member
    // with no account, so say which ones.
    var noAccount = Object.keys(addedEmails).filter(function (email) {
      try { return !findUser(email); } catch (e) { return false; }
    });

    var lines = [];
    lines.push('Added ' + added + ' membership(s); ' + already + ' already present. Nothing removed.');
    lines.push('Departments seeded: ' + Object.keys(SEED_GRANTS).filter(function (k) {
      return (SEED_MEMBERSHIPS[k] || []).length;
    }).join(', '));
    lines.push('Purchase AND Inventory each list all three of vaibhav.panchal, purchase, tushar.kadam — intentional.');
    lines.push('IQC and Compliance have no members — intentional (nobody was named for them).');
    lines.push(noAccount.length
      ? 'Added but NOT YET SIGN-IN-ABLE (' + noAccount.length + '): ' + noAccount.join(', ') +
        ' — the edge is correct, they just have no account yet.'
      : 'Every added email already has an account.');
    return lines.join('\n');
  }));
}

// ──────────────────────────────────────────────────────────────────────────────
// seedAccounts() — one passwordless account per seeded member.
// ──────────────────────────────────────────────────────────────────────────────
// Run AFTER seedDepartments() and seedMemberships(), and after bootstrapAdmin().
//
// The roster is the UNION OF SEED_MEMBERSHIPS ITSELF, not a second copy of it. A
// duplicate list would drift the moment somebody joins, and this way every seeded
// department edge is guaranteed an account to attach to — which is the one thing
// seedMemberships() cannot do, and why it prints the addresses that have none.
//
// ADD ONLY, like the other seeds: an existing account is SKIPPED, never rewritten.
// There is no password to issue or copy out of the log: every account signs in
// with its email and a 6-digit code mailed on request.
function seedAccounts() {
  // Unique addresses, sorted, so the report reads identically on every run.
  var emails = [];
  Object.keys(SEED_GRANTS).forEach(function (key) {
    (SEED_MEMBERSHIPS[key] || []).forEach(function (local) {
      var email = local.indexOf('@') > -1
        ? local.toLowerCase()
        : local.toLowerCase() + '@' + CONFIG.ALLOWED_DOMAIN;
      if (emails.indexOf(email) < 0) emails.push(email);
    });
  });
  emails.sort();

  var created = [], skipped = [];
  emails.forEach(function (email) {
    if (isAdminEmail(email)) {
      skipped.push(email + ' - admin; bootstrapAdmin() creates this one');
      return;
    }
    if (!validEmail(email)) {
      skipped.push(email + ' - not a valid email address');
      return;
    }
    if (findUser(email)) {
      skipped.push(email + ' - account already exists');
      return;
    }
    // createUserRow takes its own lock and adds ONE key to users.json, so this
    // loop must NOT hold the lock itself - a nested lock is refused, not queued.
    try {
      createUserRow(email, displayNameFor(email), 'seedAccounts');
      created.push({ email: email });
    } catch (err) {
      skipped.push(email + ' - ' + ((err && err.message) || 'failed'));
    }
  });

  var lines = [];
  lines.push('Created ' + created.length + ' passwordless account(s). Each signs in with their email and a 6-digit code.');
  created.forEach(function (c) { lines.push(c.email); });
  if (skipped.length) {
    lines.push('');
    lines.push('Skipped (' + skipped.length + '):');
    skipped.forEach(function (s) { lines.push('  ' + s); });
  }
  return report(lines.join('\n'));
}

function displayNameFor(email) {
  var local = String(email).split('@')[0];
  if (local.indexOf('.') < 0) return '';
  return local.split('.').map(function (part) {
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(' ');
}


// Ensure the admin has a passwordless account. If the record is missing it is
// created through createUserRow; if it exists, only its status is ensured active.
function bootstrapAdmin() {
  var email = (CONFIG.ADMIN_EMAILS[0] || '').toLowerCase().trim();
  if (!email) return report('No CONFIG.ADMIN_EMAILS configured.');
  if (findUser(email)) {
    return report(withRowLockOrThrow(function () {
      var users = readJsonLocked('users.json') || {};
      var rec = users[usersKey(email)];
      if (!rec) return 'Admin ' + email + ' vanished mid-run.';
      rec.status = 'active';
      users[usersKey(email)] = rec;
      writeJsonLocked('users.json', users);
      return 'Admin ' + email + ' already exists - ensured active.';
    }));
  }
  createUserRow(email, 'Monish Raza', 'bootstrap');
  return report('Created admin ' + email + '. They sign in with their email and a 6-digit code - there is no password.');
}

// Delete long-expired session records. Safe anytime; nothing calls it automatically
// except a best-effort prune at sign-in.
function maintenancePruneSessions() {
  pruneSessions();
  return report('Pruned expired sessions.');
}

// ──────────────────────────────────────────────────────────────────────────────
// MAINTENANCE: pruneAuditLog — drop audit entries older than the retention window
// ──────────────────────────────────────────────────────────────────────────────
// MANUAL, never automatic. The audit trail is the app's evidence of who changed
// what; shrinking it behind anyone's back would be the wrong default, so this is a
// lever an operator pulls on purpose, alongside maintenancePruneSessions().
//
// 400 days, not 90: the Sheet is the system of record for a warranty period, and
// the log is what answers "who changed this and when" a year later.
var AUDIT_RETENTION_DAYS = 400;

// Per-IR files made this cheaper and safer than the tab version: only the affected
// tickets are rewritten, where the old code rewrote one whole tab.
//
// THE RETENTION RULE, and the wart that used to be in it. Pruning is per-subject,
// so an entry older than 400 days could go while its ticket was still open — the
// audit records no open/closed state, so a "smarter rule" was not available here.
//
// It is available now, from a different direction: the IR's own existence is a
// fact this function can just look up. The owner's rule for the field history is
//
//   "Till IR records are being kept in drive, so the history."
//
// so a per-TICKET file is skipped entirely while that IR is still in the store, at
// any age. This is the piece that makes the field-history promise true rather than
// true-until-somebody-runs-a-maintenance-lever: an old value on a live ticket stays
// puttable-back past 400 days, which is precisely the case a restore is for.
//
// Liveness is decided through the SAME read runArchiveSweep uses for the same
// question (`__IRS__` → irs.json), plus sections/index.json — the map of every IR
// with stored data. The second read matters: a ticket that has saved a section but
// has no workflow row yet is invisible to the sweep and utterly alive, and it is
// exactly the ticket a young, half-filled IR is. Erring is toward KEEPING
// throughout — an unreadable store, an IR in neither map, or a file whose name is
// not an IR all leave that file alone.
//
// Sentinel subjects (signins, config, nudges, kb) are NOT ticket files and keep
// today's behaviour — there is no "is it still live?" for a sign-in log.
function maintenancePruneAuditLog() {
  return report(withRowLockOrThrow(function () {
    var folder = getStoreSubfolder(STORE_AUDIT_DIR, false);
    if (!folder) return 'No audit/ folder — nothing to prune.';

    // Two store reads for the whole run, under the same lock. A key that is not an
    // IR number is filtered out rather than trusted: irs.json keys are validated on
    // write as real-world ids, not as IR numbers.
    var live = {};
    var irsStore = readJsonLocked(sentinelStoreFile('__IRS__')) || {};
    Object.keys(irsStore).forEach(function (k) { if (/^IR\d+$/.test(k)) live[k] = true; });
    var idx = readSectionsIndex(true);
    Object.keys(idx.irs || {}).forEach(function (k) { if (/^IR\d+$/.test(k)) live[k] = true; });

    var cutoff = Date.now() - (AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    var files = folder.getFiles();
    var prunedFiles = 0, prunedLines = 0, keptLines = 0, unreadable = 0;
    var skippedLive = 0;

    while (files.hasNext()) {
      var file = files.next();
      var subject = String(file.getName()).replace(/\.jsonl$/, '');

      // A LIVE TICKET'S HISTORY IS NOT PRUNABLE. Skipped before the file is even
      // read — there is nothing to decide line by line.
      if (/^IR\d+$/.test(subject) && live[subject]) {
        skippedLive++;
        continue;
      }

      var lines = parseAuditLines(file.getBlob().getDataAsString(), subject);
      if (!lines.length) continue;
      // `parseAuditLines` turns an unparseable line into a visible placeholder with
      // no timestamp; parseAuditTimestamp answers null for it and it is KEPT, never
      // guessed at. Deleting a line nobody can read is how evidence disappears.
      var keep = lines.filter(function (l) {
        var ms = parseAuditTimestamp(l.t);
        if (ms === null) { unreadable++; return true; }
        return ms >= cutoff;
      });
      var gone = lines.length - keep.length;
      if (!gone) { keptLines += lines.length; continue; }

      // One locked rewrite of this subject's file. The lock is held across the whole
      // loop, which is why there is no read-merge-write race between two tickets.
      file.setContent(keep.map(function (l) { return JSON.stringify(l); }).join('\n') + (keep.length ? '\n' : ''));
      prunedFiles++;
      prunedLines += gone;
      keptLines += keep.length;
    }

    // The skip is REPORTED, not silent: a run that prunes fewer lines than the
    // operator expects should say why, or the next person concludes the rule is
    // broken and "fixes" it.
    var skipNote = skippedLive
      ? ' ' + skippedLive + ' audit file(s) belonging to a LIVE IR were left untouched — the history ' +
        'is kept as long as the ticket is (see the retention note above), so those entries do not expire on age.'
      : '';

    if (!prunedLines) {
      return 'Nothing older than ' + AUDIT_RETENTION_DAYS + ' days. Audit unchanged.' + skipNote;
    }
    return 'Pruned ' + prunedLines + ' audit entr(y/ies) older than ' + AUDIT_RETENTION_DAYS +
           ' days across ' + prunedFiles + ' ticket file(s). ' + keptLines + ' entr(y/ies) kept' +
           (unreadable ? ', including ' + unreadable + ' unreadable line(s) kept on purpose.' : '.') +
           skipNote;
  }));
}

// ──────────────────────────────────────────────────────────────────────────────
// COSTING FIELD MIGRATION — editor-run, dry-run by default, NO route.
// ──────────────────────────────────────────────────────────────────────────────
// When Costing split out of Investigation on 2026-10-13, the three fields kept
// their ids (`d_repairTable`, `d_leadTime`, `d_goAhead`) so every comment anchor
// and every audit row still resolves. The price is that a ticket saved before the
// split holds them under `sec-d`, while the registry says their home is `sec-cost`.
// The app READS them through FIELD_SECTION_INDEX on open and carries them forward
// on an Investigation save, so nothing is lost today. This is the tidy-up: move the
// three values to their declared home, once, deliberately.
//
// WHY DRY RUN IS THE DEFAULT. This writes across live tickets. A function whose
// first run mutates 450 files is not something an operator should discover by
// accidentally selecting it. `migrateCostingFields(true)` is the one-word edit
// that applies it, and the plan it prints first is the thing to read.
//
// CONFLICTS ARE LEFT ALONE. If both sections hold a non-empty, DIFFERENT value for
// one field, this refuses that field and reports it. The newer value cannot be
// guessed from the file alone, and a migration that picks one silently is a data
// loss in the one place the operator was trying to make the data better.
//
// It takes the lock PER TICKET, not for the whole run: a few hundred Drive reads
// and writes under one lock would hold every writer out for minutes and risk the
// script timeout. Each ticket is atomic on its own; a concurrent save either lands
// before this read or after this write, never in between. Re-running is safe
// because a moved field is no longer under `sec-d`.
function costingMigrationEmpty(v) {
  if (v == null) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v).length === 0;
  return String(v).trim() === '';
}
function costingMigrationKey(v) {
  return (typeof v === 'object') ? JSON.stringify(v) : String(v);
}
function planCostingMigration(data) {
  var next = JSON.parse(JSON.stringify(data || {}));
  var from = (next['sec-d'] && typeof next['sec-d'] === 'object') ? next['sec-d'] : null;
  if (!from) return { data: next, moves: [], conflicts: [] };
  var to = (next['sec-cost'] && typeof next['sec-cost'] === 'object') ? next['sec-cost'] : {};
  var fields = ['d_repairTable', 'd_leadTime', 'd_goAhead'];
  var moves = [], conflicts = [];
  fields.forEach(function (fid) {
    if (!Object.prototype.hasOwnProperty.call(from, fid)) return;
    var source = from[fid];
    if (costingMigrationEmpty(source)) return;         // nothing worth carrying
    var already = Object.prototype.hasOwnProperty.call(to, fid) ? to[fid] : null;
    if (!costingMigrationEmpty(already)) {
      if (costingMigrationKey(already) === costingMigrationKey(source)) {
        // The same value already landed at the new home. Removing the duplicate is
        // the whole move; writing it again would be a no-op audit row.
        moves.push({ field: fid, value: source, already: true });
      } else {
        conflicts.push({ field: fid });
      }
      return;
    }
    to[fid] = source;
    moves.push({ field: fid, value: source, already: false });
  });
  moves.forEach(function (m) { delete from[m.field]; });
  if (!Object.keys(from).length) delete next['sec-d'];
  if (moves.length) next['sec-cost'] = to;
  return { data: next, moves: moves, conflicts: conflicts };
}
function migrateCostingFields(apply) {
  var dry = apply !== true;
  var idx = readSectionsIndex(false);
  var irs = Object.keys(idx.irs || {}).filter(function (k) { return /^IR\d+$/.test(k); }).sort();
  var changed = [], conflicts = [], failed = [];
  irs.forEach(function (irNumber) {
    try {
      var plan;
      if (dry) {
        plan = planCostingMigration(readIR(irNumber, false, false).data);
      } else {
        plan = withRowLockOrThrow(function () {
          var ir = readIR(irNumber, false, true);
          var p = planCostingMigration(ir.data);
          if (!p.moves.length) return p;
          var ts = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss');
          var by = 'system (costing migration)';
          var lines = [];
          p.moves.forEach(function (m) {
            if (!m.already) {
              lines.push({ t: ts, ir: irNumber, sec: 'sec-cost', by: by,
                           ev: 'added', fid: m.field, old: '', nw: snapValue(m.value) });
            }
            lines.push({ t: ts, ir: irNumber, sec: 'sec-d', by: by,
                         ev: 'removed', fid: m.field, old: snapValue(m.value), nw: '' });
          });
          writeIR(irNumber, p.data, ir.fileId);
          appendAuditLinesLocked(irNumber, lines);
          journalLocked({ by: by, action: 'migrateCostingFields', ir: irNumber,
                          sec: 'sec-d', keys: p.moves.map(function (m) { return m.field; }) });
          return p;
        });
      }
      if (plan.moves.length) changed.push({ ir: irNumber, fields: plan.moves.map(function (m) { return m.field; }) });
      if (plan.conflicts.length) conflicts.push({ ir: irNumber, fields: plan.conflicts.map(function (c) { return c.field; }) });
    } catch (e) {
      failed.push(irNumber + ': ' + e.message);
      // A dry run has written nothing, so continuing is safe. An APPLY run has
      // already committed this ticket or refused it; either way the next ticket is
      // independent, and stopping would only hide the rest of the plan.
    }
  });
  // Returned as ONE text block AND logged line by line. The editor shows only the
  // log, but a suite (and a person pasting the result) gets the whole plan back.
  var out = [];
  var say = function (s) { out.push(String(s)); report(s); };
  say(dry ? 'COSTING MIGRATION - DRY RUN (nothing written)' : 'COSTING MIGRATION - APPLIED');
  say('Tickets scanned: ' + irs.length);
  changed.forEach(function (c) { say('  ' + c.ir + '  <- ' + c.fields.join(', ')); });
  conflicts.forEach(function (c) {
    say('  CONFLICT ' + c.ir + '  both sections hold a value for: ' + c.fields.join(', ') + ' (left untouched)');
  });
  failed.forEach(function (f) { say('  FAILED ' + f); });
  say((dry ? 'Would move' : 'Moved') + ' costing field(s) on ' + changed.length +
      ' ticket(s); ' + conflicts.length + ' conflict(s); ' + failed.length + ' failure(s).');
  return out.join('\n');
}

// ──────────────────────────────────────────────────────────────────────────────
// EVIDENCE FOLDER AUDITS — editor-run, read-only, NOT routed.
// ──────────────────────────────────────────────────────────────────────────────
// The owner's By ID folder is the evidence database: form attachments N/Q, the
// summary doc, app uploads, email text/attachments, inward/dispatch files. These
// two functions answer "is what we think is there actually there?" without moving
// a byte. They are deliberately NOT actions: an audit reachable from the app would
// be a new API surface for a question an operator asks from the editor.
// manifest.json, per IR folder — the crawler/app will write it, the app reads it:
//
//   { ir, folderId, updatedAt,
//     items: [{ source: 'form'|'app'|'email'|'chat'|'inward'|'dispatch',
//               kind: 'file'|'email'|'summary'|'folder',
//               name, fileId, messageId, threadId,
//               at, from, to, subject, sha256 }] }
//
// It is an INDEX, not a copy: the bytes stay where they are, and a later RAG pass
// can enumerate the folder without re-crawling the mailbox.
var IR_FOLDER_MANIFEST_NAME = 'manifest.json';

function evidenceColumnIndexes(headerRow) {
  var header = (headerRow || []).map(function (h) { return String(h == null ? '' : h).toLowerCase(); });
  function find(needles) {
    for (var n = 0; n < needles.length; n++) {
      for (var c = 0; c < header.length; c++) {
        if (header[c].indexOf(needles[n]) > -1) return c;
      }
    }
    return -1;
  }
  var all = [];
  for (var c = 0; c < header.length; c++) {
    if (header[c].indexOf('evidence') > -1 || header[c].indexOf('attach') > -1 ||
        header[c].indexOf('file response') > -1) all.push(c);
  }
  return {
    n: find(['evidence: attach files from the incident', 'attach files from the incident']),
    q: find(['evidence: attach screenshot of uav forecast', 'attach screenshot of uav forecast', 'uav forecast']),
    all: all
  };
}

// Every file id a cell could name: a Drive URL, an `id=` URL, or a bare id. The
// form's evidence cell is free text written by Google Forms, so both shapes occur.
function driveFileIdsInCell(value) {
  var out = [], seen = {};
  function add(id) {
    if (!id || seen[id]) return;
    seen[id] = true;
    out.push(id);
  }
  var text = String(value == null ? '' : value);
  (text.match(/https?:\/\/[^\s,]+/g) || []).forEach(function (url) {
    var m = url.match(/\/d\/([-\w]{25,})/) || url.match(/[?&]id=([-\w]{25,})/);
    if (m) add(m[1]);
  });
  text.split(/[\s,]+/).forEach(function (token) {
    token = String(token).trim();
    if (/^[-\w]{25,}$/.test(token)) add(token);
  });
  return out;
}

// Is this file anywhere under `folderId`? Walking parents rather than comparing the
// immediate parent means an IR file filed in a section subfolder still counts as
// "in the IR folder" - which it is - while a file in another IR's folder does not.
function fileIsUnderFolder(file, folderId) {
  var stack = listAll(file.getParents()), seen = {}, steps = 0;
  while (stack.length && steps < 30) {
    steps++;
    var f = stack.pop();
    if (!f) continue;
    var id = String(f.getId());
    if (id === String(folderId)) return true;
    if (seen[id]) continue;
    seen[id] = true;
    stack = stack.concat(listAll(f.getParents()));
  }
  return false;
}

// One IR folder's file and subfolder names, for the inventory. Google Docs show the
// name the form script gave them (`IR409.docx`) even though the MIME type is a Doc.
function irFolderContents(folder) {
  var files = listAll(folder.getFiles()).map(function (f) { return String(f.getName()); });
  var subs = listAll(folder.getFolders()).map(function (f) { return String(f.getName()); });
  return { files: files, subs: subs };
}

// Read the optional manifest a crawler/app writes. A missing or unreadable manifest
// is null, never a throw: this is a readout, not a gate.
function readIRFolderManifest(irNumber) {
  var id = byIdIRFolderId(irNumber);
  if (!id) return null;
  try {
    var it = DriveApp.getFolderById(id).getFilesByName(IR_FOLDER_MANIFEST_NAME);
    if (!it.hasNext()) return null;
    return JSON.parse(it.next().getBlob().getDataAsString());
  } catch (e) { return null; }
}

// EDITOR-RUN: are the form's N/Q evidence files actually inside By ID/IRxxx?
//
// READ-ONLY. It never moves, copies or re-shares anything. The form script is the
// writer; this exists because the form script can fail on one file (quota, a share
// change, a deleted parent) and the Sheet still shows a working-looking link. A
// missing file and a file left in the wrong folder are different failures and are
// counted separately.
function auditFormEvidence() {
  var rootId = byIdFolderId();
  if (!rootId) return report('EVIDENCE AUDIT: BY_ID_FOLDER_ID is not set. Run setByIdFolder(\'<the By ID folder id>\') first.');
  var root = null;
  try { root = DriveApp.getFolderById(rootId); }
  catch (e) { return report('EVIDENCE AUDIT: could not open the By ID folder: ' + ((e && e.message) || String(e))); }

  var grid = intakeGrid();
  if (!grid || grid.length < 2) return report('EVIDENCE AUDIT: the intake sheet has no data rows.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var cols = evidenceColumnIndexes(header);
  if (irCol < 0) return report('EVIDENCE AUDIT: no IR Number column in the intake header.');
  if (cols.n < 0 && cols.q < 0) return report('EVIDENCE AUDIT: could not find either evidence column (N or Q) by header.');

  var lines = [];
  var rows = 0, cells = 0, ids = 0, inPlace = 0, misplaced = 0, missing = 0, textOnly = 0, noIR = 0;
  var wrong = [], gone = [], noFolder = {};

  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = irKey(row[irCol]);
    if (!ir) { noIR++; continue; }
    if (!/^IR\d+$/.test(ir)) { noIR++; continue; }
    rows++;

    var folderIt = root.getFoldersByName(ir);
    var irFolder = folderIt.hasNext() ? folderIt.next() : null;
    if (!irFolder) noFolder[ir] = true;

    [cols.n, cols.q].forEach(function (c) {
      if (c < 0) return;
      var cell = String(row[c] == null ? '' : row[c]).trim();
      if (!cell) return;
      cells++;
      var fileIds = driveFileIdsInCell(cell);
      if (!fileIds.length) { textOnly++; return; }
      fileIds.forEach(function (id) {
        ids++;
        var file = null;
        try { file = DriveApp.getFileById(id); } catch (e) { file = null; }
        if (!file) { missing++; gone.push('  ' + ir + '  file id ' + id + '  NOT FOUND'); return; }
        if (!irFolder) { misplaced++; wrong.push('  ' + ir + '  "' + file.getName() + '"  has no ' + ir + ' folder'); return; }
        if (fileIsUnderFolder(file, irFolder.getId())) { inPlace++; return; }
        misplaced++;
        var parents = listAll(file.getParents()).map(function (p) { return p.getName(); });
        wrong.push('  ' + ir + '  "' + file.getName() + '"  is under: ' + (parents.join(' > ') || '(unknown)'));
      });
    });
  }

  lines.push('FORM EVIDENCE AUDIT - read-only, nothing moved');
  lines.push('By ID folder: ' + root.getName());
  lines.push('Rows with an IR: ' + rows + ' · evidence cells: ' + cells + ' · file links: ' + ids);
  lines.push('In the IR folder: ' + inPlace + ' · misplaced: ' + misplaced + ' · missing: ' + missing +
             ' · text-only cells: ' + textOnly + ' · rows with no IR: ' + noIR);
  if (Object.keys(noFolder).length) lines.push('IR folders that do not exist yet: ' + Object.keys(noFolder).join(', '));
  if (wrong.length) { lines.push(''); lines.push('MISPLACED:'); lines = lines.concat(wrong); }
  if (gone.length) { lines.push(''); lines.push('MISSING FILES:'); lines = lines.concat(gone); }
  lines.push('');
  lines.push('Nothing was moved, copied or re-shared. Fix the source files by hand or ask for a migration plan.');
  lines.forEach(function (l) { report(l); });
  return 'Form evidence audit: ' + inPlace + ' in place, ' + misplaced + ' misplaced, ' + missing + ' missing.';
}

// EDITOR-RUN: what is actually inside each IR folder under By ID?
//
// READ-ONLY. It reports the folder name, file count, subfolder names, whether the
// form script's summary doc is present, and whether a manifest exists. This is the
// baseline the email crawler and the app uploads will extend, and the thing to look
// at before any "where did that file go?" question.
function auditIRFolders() {
  var rootId = byIdFolderId();
  if (!rootId) return report('FOLDER AUDIT: BY_ID_FOLDER_ID is not set. Run setByIdFolder(\'<the By ID folder id>\') first.');
  var root = null;
  try { root = DriveApp.getFolderById(rootId); }
  catch (e) { return report('FOLDER AUDIT: could not open the By ID folder: ' + ((e && e.message) || String(e))); }

  var folders = listAll(root.getFolders());
  var irFolders = folders.filter(function (f) { return /^IR\d+$/.test(String(f.getName())); });
  var other = folders.filter(function (f) { return !/^IR\d+$/.test(String(f.getName())); });
  var lines = ['IR FOLDER AUDIT - read-only, nothing moved',
               'By ID folder: ' + root.getName(),
               'IR folders: ' + irFolders.length + ' · other folders: ' + other.length +
               (other.length ? ' (' + other.map(function (f) { return f.getName(); }).join(', ') + ')' : '')];
  var withSummary = 0, withManifest = 0;
  irFolders.sort(function (a, b) { return a.getName() < b.getName() ? -1 : 1; }).forEach(function (f) {
    var ir = String(f.getName());
    var c = irFolderContents(f);
    var summary = c.files.indexOf(ir + '.docx') > -1;
    var manifest = c.files.indexOf(IR_FOLDER_MANIFEST_NAME) > -1;
    if (summary) withSummary++;
    if (manifest) withManifest++;
    lines.push('  ' + ir + '  files ' + c.files.length + '  subfolders ' + (c.subs.length ? c.subs.join(' / ') : '-') +
               '  summary ' + (summary ? 'yes' : 'NO') + '  manifest ' + (manifest ? 'yes' : 'NO'));
  });
  lines.push('');
  lines.push('Summary docs present: ' + withSummary + ' of ' + irFolders.length +
             ' · manifests present: ' + withManifest + ' of ' + irFolders.length);
  lines.push('No file was moved, copied or re-shared.');
  lines.forEach(function (l) { report(l); });
  return 'IR folder audit: ' + irFolders.length + ' folder(s), ' + withSummary + ' with a summary doc.';
}

// Read the sign-in audit — `audit/signins.jsonl`, written on every successful
// sign-in by doLoginPassword. An operator lever run from the editor, in the same
// spirit as maintenancePruneAuditLog: the value of the record is that it EXISTS and
// can be produced on demand, so this prints the window to the execution log rather
// than living on a screen nobody opens. Read-only, so it takes no lock.
//
// What it answers is the question the log was added for: was this one person signing
// in twice a day, or was one code used from two places? A line whose code was issued
// hours before it was redeemed is the one to look at.
function reportRecentSignins(days) {
  var windowDays = Number(days) > 0 ? Number(days) : 1;
  var cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  var lines = readAuditLines(SIGNIN_AUDIT_SUBJECT).filter(function (l) {
    var ms = parseAuditTimestamp(l.t);
    return ms !== null && ms >= cutoff;
  });
  if (!lines.length) return report('No sign-ins recorded in the last ' + windowDays + ' day(s).');
  report('Signed in during the last ' + windowDays + ' day(s):');
  lines.forEach(function (l) {
    report('  ' + String(l.t) + '   ' + String(l.by) + '   ' + String(l.nw));
  });
  return report(lines.length + ' sign-in(s) in the last ' + windowDays + ' day(s).');
}

// ──────────────────────────────────────────────────────────────────────────────
// ARCHIVE — move a CLOSED ticket's Drive folder out of the working set.
//
// The owner binds `root/Archive IRs` to the company server, so what lands there is
// synced off Drive. NOTHING HERE ERASES ANYTHING: the sweep MOVES a folder and
// stops. Erasing is a separate decision the owner has deliberately deferred until
// they can see whether Drive space is actually a problem — so do not add it here
// without being asked, and do not "tidy up" what is already in the archive.
//
// The folder KEEPS ITS NAME (`Archive IRs/IR409`, section subfolders intact), and
// every passbook link keeps working: a stored link is a file-id URL, and a move
// does not change a file's id.
// ──────────────────────────────────────────────────────────────────────────────

// How long a ticket must have been closed before its folder is swept. A month means
// a close-then-reopen inside the reporting period never moves anything, which is the
// common case; the reopen path in saveSection covers the rest immediately.
var ARCHIVE_AFTER_DAYS = 30;

// Per run, and deliberately small. The first sweep is something the owner WATCHES
// land in Drive, and sixty simultaneous folder moves is not a thing anyone can
// verify. Re-running continues where this left off — the sweep is idempotent.
var ARCHIVE_MAX_PER_RUN = 10;

// The audit line for an archive move. Same shape buildAuditLines emits for a
// workflow write — `ir` is the STORE name, the ticket is in `sec` — so the timeline
// reads it with no special case. The audit schema has no free-text field, so `nw`
// carries the location and `fid` is '' exactly as `uploaded` does.
function archiveAuditLine(irNumber, ev, newValue, by) {
  return {
    t: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    ir: '__IRS__', sec: String(irNumber), by: by || '',
    ev: ev, fid: '', old: '', nw: String(newValue || '')
  };
}

// Who to record against an archive move. The audit schema's `by` is its one free
// field, so the actor belongs there: a hand-run sweep records the person who ran
// it, a trigger run records the trigger's owner, and an environment with no Session
// (the test harness) records the sweep itself rather than throwing.
function sweepActor() {
  try {
    var email = Session.getEffectiveUser().getEmail();
    if (email) return email;
  } catch (e) { /* no Session in this environment — fall through */ }
  return 'archive sweep';
}

// The move itself, given the folder. Split out because the sweep has already LISTED
// the archive and holds the folder handle — re-finding it by name would be a second
// search for something it is already holding.
function moveFolderBetween(folder, toArchive) {
  var destination = toArchive
    ? getArchiveFolder(true)
    : getRootFolder();
  // `moveTo`, not copy-and-delete. A file's id is unchanged by a move, so the links
  // already saved in the passbook keep resolving — which is the whole reason
  // archiving a ticket that is still readable is safe.
  folder.moveTo(destination);
}

// Move one IR's folder between the root and `Archive IRs`. BOTH directions, one
// implementation: the reopen path and the sweep have to agree on what "archived"
// means, and two copies of that would drift.
//
// Returns 'archived' | 'restored', or null when the folder is already where it was
// asked to go — the common case for a sweep that runs every day.
function moveIRFolder(irNumber, toArchive) {
  var found = findIRFolder(irNumber, false);
  if (!found) return null;                          // no folder yet — nothing to move
  if (found.archived === !!toArchive) return null;  // already there
  moveFolderBetween(found.folder, toArchive);
  return toArchive ? 'archived' : 'restored';
}

// The reopen half, called from saveSection AFTER the new status has been stored.
// Takes its own lock for the audit append — NOT a nested one: saveSection's lock has
// already been released by the time this runs.
function restoreIRFolder(irNumber, by) {
  var did = moveIRFolder(irNumber, false);
  if (!did) return null;
  withRowLockOrThrow(function () {
    appendAuditLinesLocked(irNumber,
      [archiveAuditLine(irNumber, 'restored', 'Moved back to the main folder', by)]);
  });
  return did;
}

// THE SWEEP. Run it from the Apps Script editor, or let the trigger that
// installArchiveTrigger() sets up run it daily.
//
// It RECONCILES rather than only archiving: a folder in the archive whose ticket is
// no longer closed comes back, and a folder in the root whose ticket has been closed
// for ARCHIVE_AFTER_DAYS goes out. The direction is decided from the STATUS and from
// where the folder actually IS — never from a stored "archived" flag, which would be
// a second source of truth and would start lying the first time anyone dragged a
// folder in the Drive UI.
//
// This wrapper exists so the function can NEVER THROW. A trigger that throws sends
// the owner a failure email every single night, and a nightly email nobody can act
// on is how a real failure goes unread for a month.
function archiveClosedIRs() {
  try {
    return report(runArchiveSweep());
  } catch (e) {
    // The lock being busy is the likeliest cause by far, and it is not a fault:
    // the moves simply did not happen and the next run will do them.
    return report('Archive sweep did not run — ' + e.message + '\n' +
                  'Nothing was erased, and nothing that was already archived was touched. ' +
                  'The next run picks up where this one stopped.');
  }
}

function runArchiveSweep() {
  var by = sweepActor();

  // ── Phase 1: the statuses, under the lock. Nothing but a store read.
  var store = withRowLockOrThrow(function () {
    return readJsonLocked(sentinelStoreFile('__IRS__')) || {};
  });

  // ── Phase 2: where the folders ACTUALLY are, outside the lock. ONE listing of the
  // archive rather than a name search per ticket: ~450 searches a night would be
  // both slower and less reliable than reading one folder's children, and Drive's
  // name search is the eventually-consistent one (see the note on readSectionsIndex).
  var archiveFolder = getArchiveFolder(false);
  var inArchive = {};
  if (archiveFolder) {
    var kids = archiveFolder.getFolders();
    while (kids.hasNext()) {
      var kid = kids.next();
      var name = String(kid.getName());
      if (/^IR\d+$/.test(name)) inArchive[name] = kid;
    }
  }

  // ── Phase 3: decide. Both directions, from the status alone.
  var cutoff = Date.now() - (ARCHIVE_AFTER_DAYS * 24 * 60 * 60 * 1000);
  var candidates = [], restore = [], waiting = 0, noClock = 0, skippedKeys = [];
  var known = {};

  Object.keys(store).forEach(function (irNumber) {
    // An irs.json key is validated on write as a real-world id, NOT as an IR
    // number, so a junk key is possible and has to be filtered here rather than
    // handed to findIRFolder — which asserts the shape and would throw the whole
    // run away over one bad key.
    if (!/^IR\d+$/.test(irNumber)) { skippedKeys.push(irNumber); return; }
    known[irNumber] = true;

    var row = store[irNumber];
    // `statusOwned` is load-bearing. Without it, a status inherited from the Sheet's
    // Col D would read as the app's own decision, and a ticket nobody closed in the
    // app could have its folder archived.
    //
    // The stage itself is matched through isTerminalStatus, so BOTH words still
    // count: 'Delivered' (what the app writes now) and 'Close' (what the same state
    // was called before the vocabulary changed, and what every already-archived or
    // long-closed ticket still holds). Pinning the new word alone would leave every
    // historical ticket outside the sweep, and the only symptom would be folders
    // that never move — the quietest possible failure.
    var closed = !!(row && typeof row === 'object' && row.statusOwned && isTerminalStatus(row.status));

    // Archived, but no longer closed. The reopen hook in saveSection runs on the
    // app's own status change and normally gets there first — but it CAN fail (and
    // says so in the save's own message), and a status corrected by hand writes no
    // hook at all. Reconciling here is what makes either case heal within a day.
    if (inArchive[irNumber] && !closed) { restore.push(irNumber); return; }
    if (!closed) return;

    // An unusable `statusAt` is NOT guessed at. The field arrived with statusOwned,
    // so a stored Close (or Delivered) can predate it; that ticket waits for the
    // owner to sweep it by hand rather than being archived on an invented date.
    var at = Number(row.statusAt);
    if (!isFinite(at) || at <= 0) { noClock++; return; }

    if (at > cutoff) { waiting++; return; }
    if (inArchive[irNumber]) return;         // already out there — nothing to do
    candidates.push({ ir: irNumber, closedAt: at });
  });

  // A folder in the archive for an IR with NO row at all. That is not a closed
  // ticket by any reading, so it comes back: an IR missing from the store is one
  // whose status nobody knows, and the archived folder is where its evidence lives.
  Object.keys(inArchive).forEach(function (irNumber) {
    if (!known[irNumber]) restore.push(irNumber);
  });

  candidates.sort(function (a, b) { return a.closedAt - b.closedAt; });   // oldest first
  var batch = candidates.slice(0, ARCHIVE_MAX_PER_RUN);

  // ── Phase 4: move, outside the lock.
  var moved = [], returned = [], failed = [], noFolder = [];
  batch.forEach(function (c) {
    try {
      if (moveIRFolder(c.ir, true)) moved.push(c.ir);
      else noFolder.push(c.ir);      // no Drive folder — a ticket with no uploads yet
    } catch (e) {
      failed.push(c.ir + ': ' + e.message);
    }
  });
  restore.forEach(function (irNumber) {
    try {
      // The handle from Phase 2, not a fresh search for something already in hand.
      moveFolderBetween(inArchive[irNumber], false);
      returned.push(irNumber);
    } catch (e) {
      failed.push(irNumber + ' (back): ' + e.message);
    }
  });

  // ── Phase 5: the audit, ONE lock for the whole batch rather than one per ticket,
  // and only for folders that ACTUALLY moved: the log must never claim a move that
  // did not happen.
  if (moved.length || returned.length) {
    withRowLockOrThrow(function () {
      moved.forEach(function (irNumber) {
        appendAuditLinesLocked(irNumber,
          [archiveAuditLine(irNumber, 'archived', 'Moved to ' + CONFIG.ARCHIVE_FOLDER_NAME, by)]);
      });
      returned.forEach(function (irNumber) {
        appendAuditLinesLocked(irNumber,
          [archiveAuditLine(irNumber, 'restored', 'Moved back to the main folder', by)]);
      });
    });
  }

  var tail = [];
  if (moved.length)          tail.push('Archived: ' + moved.join(', '));
  if (returned.length)       tail.push('Restored: ' + returned.join(', '));
  if (candidates.length > batch.length)
    tail.push((candidates.length - batch.length) + ' more are ready — run again to continue.');
  if (waiting)               tail.push(waiting + ' closed ticket(s) not yet ' + ARCHIVE_AFTER_DAYS + ' days old.');
  if (noClock)               tail.push(noClock + ' closed ticket(s) have no usable close date — sweep those by hand.');
  if (noFolder.length)       tail.push('No Drive folder, so nothing to move: ' + noFolder.join(', '));
  if (failed.length)         tail.push('FAILED, left where they were: ' + failed.join(' | '));
  if (skippedKeys.length)    tail.push('Skipped, not IR numbers: ' + skippedKeys.join(', '));
  if (!tail.length)          tail.push('Nothing to do.');

  return 'Archive sweep — archived ' + moved.length + ', restored ' + returned.length +
         ' (cap ' + ARCHIVE_MAX_PER_RUN + ' archived per run).\n' + tail.join('\n');
}

// Install the daily trigger. Run ONCE from the Apps Script editor.
//
// It must be run by the account that OWNS the Drive folder, because a trigger
// executes as the user who created it. Installed from any other account it fails
// every night with a permission error nobody is there to read.
//
// Idempotent: a second run reports the trigger it found rather than adding another.
// Two triggers would just mean two sweeps a day, silently.
function installArchiveTrigger() {
  var existing = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'archiveClosedIRs';
  });
  if (existing.length) {
    return report('Already installed — ' + existing.length +
                  ' trigger(s) call archiveClosedIRs. Nothing changed.');
  }
  ScriptApp.newTrigger('archiveClosedIRs').timeBased().everyDays(1).atHour(2).create();
  return report('Installed. archiveClosedIRs runs daily around 02:00, in the script\'s own time zone (' +
                Session.getScriptTimeZone() + '), as ' + Session.getEffectiveUser().getEmail() + '.\n' +
                'Until this existed, folders were archived ONLY when someone ran the sweep by hand.');
}

// Remove it again. Installed-but-unwanted is a state worth being able to leave, and
// without this the only way out is the Triggers page.
function removeArchiveTrigger() {
  var found = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'archiveClosedIRs';
  });
  if (!found.length) return report('No archive trigger installed. Nothing changed.');
  found.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  return report('Removed ' + found.length + ' archive trigger(s). ' +
                'Folders already moved to "' + CONFIG.ARCHIVE_FOLDER_NAME + '" stay where they are.');
}

// ──────────────────────────────────────────────────────────────────────────────
// KEEPING THE BACKEND AWAKE — removing the cold start instead of hiding it.
//
// Apps Script shuts a script down when nobody is using it, and the next caller pays
// the entire start-up BEFORE one line of our code runs. Measured against the live
// deployments on 2026-09-21 with the trivially cheap `ping`: after 5.5 minutes of
// idle the first call took **29.2 seconds**, and the calls right behind it still
// took 15.2s and 22.4s — the container is not merely slow to answer, it is slow to
// arrive. Warm, the same call answers in 1.5–3.7s.
//
// Nothing in this file is what is slow. It is the platform, and no amount of
// trimming here touches it. `warmBackend()` in app.js OVERLAPS the start-up with
// time the person was already spending on the sign-in screen, which helps only when
// they spend longer there than the start-up takes — and someone who types their
// email quickly does not, and the Google door's round trip can meet two of these,
// one at each deployment.
//
// The one lever that removes it is a time-driven trigger calling a function that
// does nothing: a script with a live execution is not idle, so it is never shut
// down. The interval has to be SHORTER THAN THE IDLE WINDOW, which is why this is
// every minute and not the every-five-minutes that looks tidier — 5.5 minutes idle
// was already measured cold, so a five-minute timer is a timer that arrives late.
// 1,440 runs a day at well under a second each is a few minutes against the
// Workspace allowance of six hours of trigger runtime, and keepBackendWarm() cannot
// throw, so it cannot send anyone a failure email.
//
// WHAT THIS DOES NOT PROVE. One trigger belongs to the script, and whether it also
// keeps the DOMAIN-SCOPED Google door warm cannot be checked from outside — an
// unauthenticated request to that deployment is turned away by Google before our
// code runs, so there is no way to observe it from here. The door's round trip also
// includes Google's account picker and a tap, which gives it a window of its own.
// If the first sign-in of the day is still slow after this is installed, this is the
// assumption to doubt first.
//
// keepBackendWarm() MUST STAY EMPTY. Every millisecond in it is billed 1,440 times
// a day, and every Drive read it made would be a thing that can fail.
//
//   installKeepWarmTrigger()  — run once from the editor; safe to re-run
//   removeKeepWarmTrigger()   — stops it, and the cold start comes back
function keepBackendWarm() {
  // Deliberately does nothing at all. See the note above before adding anything.
}

function installKeepWarmTrigger() {
  var existing = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'keepBackendWarm';
  });
  if (existing.length) {
    return report('Already installed — ' + existing.length +
                  ' trigger(s) call keepBackendWarm. Nothing changed.');
  }
  ScriptApp.newTrigger('keepBackendWarm').timeBased().everyMinutes(1).create();
  return report('Installed. keepBackendWarm now runs every minute, as ' +
                Session.getEffectiveUser().getEmail() + ', which keeps the backend awake.\n' +
                'Until this existed, the first sign-in after a quiet spell paid the whole cold ' +
                'start — measured at 29.2 seconds after 5.5 minutes idle. Run ' +
                'removeKeepWarmTrigger() to stop it.');
}

function removeKeepWarmTrigger() {
  var found = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === 'keepBackendWarm';
  });
  if (!found.length) return report('No keep-warm trigger installed. Nothing changed.');
  found.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  return report('Removed ' + found.length + ' keep-warm trigger(s). The backend goes cold again ' +
                'after a few minutes quiet, so the first sign-in of the day will be slow again.');
}

// Parse the app's 'dd-MMM-yyyy HH:mm:ss' stamp into epoch ms, or null.
// Date.parse() returns NaN for this format in V8 — it would silently scramble any
// ordering or cutoff built on it, so the format is parsed explicitly here.
function parseAuditTimestamp(v) {
  if (v instanceof Date) return v.getTime();
  var m = String(v || '').match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})[ T](\d{1,2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  var mon = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase());
  if (mon < 0) return null;
  return new Date(parseInt(m[3], 10), mon, parseInt(m[1], 10),
                  parseInt(m[4], 10), parseInt(m[5], 10), parseInt(m[6], 10)).getTime();
}

// ──────────────────────────────────────────────────────────────────────────────
// RESPONSE HELPER — Always return CORS-friendly JSON
// ──────────────────────────────────────────────────────────────────────────────
function buildResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// ──────────────────────────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────
// EVIDENCE NORMALIZATION — PLAN ONLY, then a separate apply.
// ──────────────────────────────────────────────────────────────────────────────
// The owner's invariant, 2026-10-27: every IR that exists in Form Responses has
//   · one `By ID/IRxxx/` folder at the By ID root,
//   · a summary doc inside it,
//   · that summary's link in the response sheet (column B, or the Summary header),
//   · its evidence files directly inside the folder.
// Same evidence may live in more than one IR folder when it genuinely belongs to
// more than one IR for that client/drone. Files are never deleted.
//
// This planner reads the sheet and the whole By ID tree and writes ONE JSON plan
// under `By ID/_review/`. It moves, renames, creates and deletes NOTHING.
var NORMALIZATION_REVIEW_FOLDER = '_review';
var NO_SHEET_FOLDER_NAME = 'Folders of IRs Not In Response Sheet';

function normalizeIRNumber(raw) {
  var s = String(raw == null ? '' : raw).toUpperCase().replace(/\s+/g, '');
  var m = /^IR(\d+)$/.exec(s);
  if (!m) return '';
  return 'IR' + String(parseInt(m[1], 10)).padStart(3, '0');
}

function irNumbersInName(name) {
  var out = [], re = /IR\s*(\d+)/ig, m;
  var text = String(name == null ? '' : name);
  while ((m = re.exec(text))) {
    var v = normalizeIRNumber('IR' + m[1]);
    if (v && out.indexOf(v) < 0) out.push(v);
  }
  return out;
}

function summaryColumnIndex(headerRow) {
  var header = headerRow || [];
  for (var c = 0; c < header.length; c++) {
    if (String(header[c] == null ? '' : header[c]).trim().toLowerCase() === 'summary') return c;
  }
  return 1; // column B
}

// Every folder under By ID. The quarantine folder is deliberately not descended:
// once a no-sheet folder is moved there, a later plan must not process it again.
function collectByIDFolders(root) {
  var out = [], seen = {};
  function walk(folder, path, parentId, depth) {
    if (!folder || depth > 12) return;
    var id = folder.getId();
    if (seen[id]) return;
    seen[id] = true;
    var name = folder.getName();
    if (name === NO_SHEET_FOLDER_NAME) return;
    var irs = irNumbersInName(name);
    out.push({
      folder: folder, id: id, name: name, path: path, parentId: parentId,
      depth: depth, ir: irs[0] || '', irs: irs, multi: irs.length > 1,
      exact: irs.length === 1 && /^IR\d+$/i.test(name)
    });
    listAll(folder.getFolders()).forEach(function (sub) {
      walk(sub, path + '/' + sub.getName(), id, depth + 1);
    });
  }
  walk(root, root.getName(), '', 0);
  return out;
}

function folderIsEmpty(folder) {
  return !folder.getFiles().hasNext() && !folder.getFolders().hasNext();
}

function folderFileCount(folder) {
  return listAll(folder.getFiles()).length;
}

function folderSubfolderNames(folder) {
  return listAll(folder.getFolders()).map(function (f) { return f.getName(); });
}

function hasFileInFolder(folder, name) {
  try { return folder.getFilesByName(name).hasNext(); }
  catch (e) { return false; }
}

function cleanFileName(name) {
  return String(name == null ? '' : name).replace(/[\/:*?"<>|]+/g, '_').trim().slice(0, 240) || 'attachment';
}

function uniqueFileName(folder, name) {
  var clean = cleanFileName(name);
  if (!hasFileInFolder(folder, clean)) return clean;
  var dot = clean.lastIndexOf('.');
  var base = dot > 0 ? clean.slice(0, dot) : clean;
  var ext = dot > 0 ? clean.slice(dot) : '';
  for (var i = 2; i < 500; i++) {
    var candidate = base + ' (' + i + ')' + ext;
    if (!hasFileInFolder(folder, candidate)) return candidate;
  }
  return base + ' (' + Date.now() + ')' + ext;
}

function collectFormEvidenceSource(folder, path, out) {
  listAll(folder.getFiles()).forEach(function (file) {
    out.push({ file: file, path: path.slice(), name: file.getName() });
  });
  listAll(folder.getFolders()).forEach(function (sub) {
    collectFormEvidenceSource(sub, path.concat([sub.getName()]), out);
  });
  return out;
}

// The deepest folder that names an IR wins. A folder such as
// `IR244/IR251, IR244` returns both IRs, so its files are copied to both.
function formEvidenceIRs(path, fileName) {
  for (var i = path.length - 1; i >= 0; i--) {
    var irs = irNumbersInName(path[i]);
    if (irs.length) return irs;
  }
  return irNumbersInName(fileName);
}

function formResponseEvidenceEntries() {
  var sourceId = formResponseEvidenceFolderId();
  if (!sourceId) throw new Error(FORM_EVIDENCE_FOLDER_PROPERTY + ' is not set. Run setFormResponseEvidenceFolder(<url>) once.');
  var source = DriveApp.getFolderById(sourceId);
  return { folder: source, entries: collectFormEvidenceSource(source, [], []) };
}

// The sheet is the authority when a Form upload sits outside an IR folder or has
// no IR in its name. Map every N/Q file id to the IR row that links it.
function sheetEvidenceIRMap() {
  var map = {};
  try {
    var sheet = intakeSheet();
    var grid = intakeGrid(sheet);
    if (!grid || grid.length < 2) return map;
    var irCol = irNumberColumnIndex(grid[0]);
    if (irCol < 0) return map;
    for (var r = 1; r < grid.length; r++) {
      var row = grid[r] || [];
      var ir = normalizeIRNumber(row[irCol]);
      if (!ir) continue;
      // Scan EVERY column. The form has added evidence questions outside N/Q;
      // the owner confirmed the IR086 file lives in O84.
      for (var c = 0; c < row.length; c++) {
        driveFileIdsInCell(row[c]).forEach(function (id) {
          if (!map[id]) map[id] = [];
          if (map[id].indexOf(ir) < 0) map[id].push(ir);
        });
      }
    }
  } catch (e) { /* no sheet answer: the path mapping still works */ }
  return map;
}

function evidenceIRsForFile(file, path, name, sheetMap) {
  var out = [];
  (sheetMap[file.getId()] || []).forEach(function (ir) { if (out.indexOf(ir) < 0) out.push(ir); });
  formEvidenceIRs(path, name).forEach(function (ir) { if (out.indexOf(ir) < 0) out.push(ir); });
  return out;
}

function auditFormResponseEvidence() {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('FORM EVIDENCE AUDIT: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('FORM EVIDENCE AUDIT: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('FORM EVIDENCE AUDIT: BY_ID_FOLDER_ID is not set.');

  var stats = { files: entries.length, already: 0, missing: 0, noIR: 0, missingFolders: 0 };
  var samples = [], sheetMap = sheetEvidenceIRMap();
  entries.forEach(function (e) {
    var irs = evidenceIRsForFile(e.file, e.path, e.name, sheetMap);
    if (!irs.length) { stats.noIR++; return; }
    var anyMissing = false;
    irs.forEach(function (ir) {
      var it = root.getFoldersByName(ir);
      if (!it.hasNext()) { stats.missingFolders++; anyMissing = true; return; }
      if (!fileIsUnderFolder(e.file, it.next().getId())) anyMissing = true;
    });
    if (anyMissing) {
      stats.missing++;
      if (samples.length < 100) samples.push(e.path.concat([e.name]).join('/'));
    } else {
      stats.already++;
    }
  });

  var lines = ['FORM EVIDENCE AUDIT - read-only',
               'Source: ' + source.getName() + ' (' + source.getUrl() + ')',
               'Files: ' + stats.files + ' · already in By ID: ' + stats.already +
               ' · to import: ' + stats.missing + ' · no IR in path: ' + stats.noIR +
               ' · target folders missing: ' + stats.missingFolders];
  if (samples.length) {
    lines.push('To import (first ' + samples.length + '):');
    samples.forEach(function (s) { lines.push('  ' + s); });
  }
  lines.forEach(function (l) { report(l); });
  return 'Form evidence audit: ' + stats.missing + ' to import, ' + stats.noIR + ' without an IR.';
}

// Read-only list of the files the normal importer cannot place: no IR in the
// folder path and no IR in the file name. These are the files that need a manual
// mapping or a serial-based mapping. Nothing is moved.
function listFormResponseFilesWithoutIR() {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('UNMATCHED FORM FILES: ' + ((e && e.message) || String(e))); }

  var lines = ['UNMATCHED FORM FILES - read-only', 'Source: ' + source.getName()];
  var found = 0, sheetMap = sheetEvidenceIRMap();
  entries.forEach(function (e) {
    if (evidenceIRsForFile(e.file, e.path, e.name, sheetMap).length) return;
    found++;
    var created = '';
    try { created = Utilities.formatDate(e.file.getDateCreated(), 'Asia/Kolkata', 'dd-MMM-yyyy'); }
    catch (err) { created = '?'; }
    lines.push('  ' + e.path.concat([e.name]).join('/') +
               ' | ' + Math.round(e.file.getSize() / 1024) + ' KB | ' + created +
               ' | id: ' + e.file.getId());
  });
  lines.push('');
  lines.push('Files with no IR in folder or file name: ' + found);
  lines.push('Nothing was moved. Send this list for mapping.');
  lines.forEach(function (l) { report(l); });
  return 'Unmatched Form files: ' + found + '.';
}

// Moves only the files that neither path/name nor the sheet N/Q link can place
// into `By ID/_review/unmatched-form-files/`. Nothing is deleted and no file is
// assigned to an IR; this is a holding area for manual mapping.
function moveUnmatchedFormFilesApply() {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('MOVE UNMATCHED: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('MOVE UNMATCHED: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('MOVE UNMATCHED: BY_ID_FOLDER_ID is not set.');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('MOVE UNMATCHED: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var it = review.getFoldersByName('unmatched-form-files');
  var target = it.hasNext() ? it.next() : review.createFolder('unmatched-form-files');
  var sheetMap = sheetEvidenceIRMap();
  var lines = ['MOVE UNMATCHED FORM FILES - no deletion', 'Source: ' + source.getName()];
  var moved = 0, skipped = 0, failed = 0;
  try {
    entries.forEach(function (e) {
      if (evidenceIRsForFile(e.file, e.path, e.name, sheetMap).length) return;
      try {
        var original = e.file.getName();
        var name = uniqueFileName(target, original);
        e.file.moveTo(target);
        if (name !== original) e.file.setName(name);
        moved++;
        if (moved <= 100) lines.push('  ' + e.name + ' -> ' + name);
      } catch (err) {
        failed++;
        if (failed <= 20) lines.push('  ' + e.name + ' failed: ' + ((err && err.message) || String(err)));
      }
    });
  } finally {
    lock.releaseLock();
  }
  lines.push('Moved: ' + moved + ' · skipped mapped: ' + skipped + ' · failed: ' + failed);
  lines.push('They are in By ID/_review/unmatched-form-files. No IR was assigned.');
  lines.forEach(function (l) { report(l); });
  return 'Moved unmatched Form files: ' + moved + ', failed: ' + failed + '.';
}

function headerIndex(header, needles) {
  var h = (header || []).map(function (v) { return String(v == null ? '' : v).toLowerCase(); });
  for (var n = 0; n < needles.length; n++) {
    for (var c = 0; c < h.length; c++) {
      if (h[c].indexOf(needles[n]) > -1) return c;
    }
  }
  return -1;
}

function serialKey(v) {
  return String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// The owner's serial formats, copied from the app's canonicalSerial:
// S25XXX, S75XXX, S25PXXX, S100-XXX, and the R&D version forms. A specific
// filename typo the owner confirmed is kept in the alias table rather than
// guessed by a broad rule.
var SERIAL_FILE_ALIASES = { 'S24008': 'S25008' };

// Owner-confirmed one-off mappings for the 67 Form files that cannot be inferred
// safely. These are exact/prefix names, not heuristics.
var MANUAL_FORM_EVIDENCE_MAP = {
  '00000115 - Sanjay Prajapati.BIN': 'IR086',
  'S25022 20 Dec, 2023': 'IR048',
  'S24008-01': 'IR046',
  'S25008': 'IR046',
  '19 Dec 23 Good Flight': 'IR048'
};

function manualFormIR(name) {
  var s = String(name == null ? '' : name);
  if (MANUAL_FORM_EVIDENCE_MAP[s]) return MANUAL_FORM_EVIDENCE_MAP[s];
  var keys = Object.keys(MANUAL_FORM_EVIDENCE_MAP);
  for (var i = 0; i < keys.length; i++) {
    if (s.indexOf(keys[i]) === 0) return MANUAL_FORM_EVIDENCE_MAP[keys[i]];
  }
  return '';
}

function canonicalSerialValue(raw) {
  var s = String(raw == null ? '' : raw).toUpperCase().trim();
  if (!s) return '';
  var alias = SERIAL_FILE_ALIASES[serialKey(s)];
  if (alias) s = alias;
  var c75 = /^S75[-_ .]?([A-Z]{4,})$/.exec(s);
  if (c75 && !/^V\d+$/.test(c75[1])) return 'S75-' + c75[1];
  var rd = /^(S100|S25P|S75|S25)[-_ .]?V[-_ .]?(\d{1,2})(?:\s*R\s*&\s*D)?$/.exec(s);
  if (rd) return rd[1] + '-V' + String(Number(rd[2]));
  // RS2 is an accessory with its own RS2-XXX serial, so it is canonicalised
  // separately from the airframes and never goes through a Sigma prefix.
  var rs2 = /^RS2[-_ .]?(\d{1,3})$/.exec(s);
  if (rs2) return 'RS2-' + ('00' + rs2[1]).slice(-3);
  var m = /^(S100|S25P|S75|S25)[-_ .]?(\d{1,3})$/.exec(s);
  if (!m) return s;
  var head = m[1] === 'S100' ? 'S100-' : m[1];
  return head + ('00' + m[2]).slice(-3);
}

// ── SERIAL NOMENCLATURE (shared rule for every intake path) ──────────────────
// The model chooses the fixed prefix; the user only supplies the numeric body.
// SIGMA 25 / SIGMA25G -> S25XXX, SIGMA 25 PRO -> S25PXXX,
// SIGMA 100 -> S100-XXX, SIGMA 75 -> S75XXX.
function serialModelPrefix(model) {
  var m = String(model == null ? '' : model).toUpperCase();
  if (/SIGMA\s*25\s*PRO/.test(m)) return 'S25P';
  if (/SIGMA\s*100/.test(m)) return 'S100-';
  if (/SIGMA\s*75/.test(m)) return 'S75';
  if (/SIGMA\s*25\s*G|SIGMA\s*25G|SIGMA\s*25/.test(m)) return 'S25';
  return '';
}

function serialForModelSuffix(model, suffix) {
  var prefix = serialModelPrefix(model);
  var digits = String(suffix == null ? '' : suffix).replace(/[^0-9]/g, '');
  var n = Number(digits);
  if (!prefix || !digits || digits.length > 3 || !isFinite(n) || n < 1 || n > 999) return '';
  return prefix + ('00' + String(n)).slice(-3);
}

function serialNomenclatureProblem(serial) {
  var s = canonicalSerialValue(serial);
  if (!s) return '';
  if (/^S75-[A-Z]{4,}$/.test(s)) return '';
  // XXX is a natural-number body: 000 is not a serial, it is a placeholder. The
  // suffix form already refuses it; this keeps a hand-typed full serial honest too.
  if (/^(?:S100-|S25P|S75|S25)000$/.test(s)) return 'the serial body cannot be 000; use 001-999';
  if (/^RS2/.test(s)) {
    if (/^RS2-000$/.test(s)) return 'the RS2 serial body cannot be 000; use 001-999';
    return /^RS2-\d{3}$/.test(s) ? '' : 'RS2 serials read RS2-XXX (001-999)';
  }
  if (/^S100/.test(s)) return /^S100-\d{3}$/.test(s) || /^S100-V\d{1,2}$/.test(s) ? '' : 'SIGMA 100 serials read S100-XXX (R&D: S100-Vn)';
  if (/^S25P/.test(s)) return /^S25P\d{3}$/.test(s) || /^S25P-V\d{1,2}$/.test(s) ? '' : 'SIGMA 25 PRO serials read S25PXXX (R&D: S25P-Vn)';
  if (/^S75/.test(s)) return /^S75\d{3}$/.test(s) || /^S75-V\d{1,2}$/.test(s) ? '' : 'SIGMA 75 serials read S75XXX (R&D: S75-Vn)';
  if (/^S25/.test(s)) return /^S25\d{3}$/.test(s) || /^S25-V\d{1,2}$/.test(s) ? '' : 'SIGMA 25 serials read S25XXX (R&D: S25-Vn)';
  return '';
}

function serialMatchesModel(model, serial) {
  var prefix = serialModelPrefix(model);
  var s = canonicalSerialValue(serial);
  if (!prefix || !s) return true;
  if (prefix === 'S25') return /^S25\d{3}$/.test(s) || /^S25-V\d{1,2}$/.test(s);
  if (prefix === 'S25P') return /^S25P\d{3}$/.test(s) || /^S25P-V\d{1,2}$/.test(s);
  if (prefix === 'S100-') return /^S100-\d{3}$/.test(s) || /^S100-V\d{1,2}$/.test(s);
  if (prefix === 'S75') return /^S75\d{3}$/.test(s) || /^S75-V\d{1,2}$/.test(s);
  return s.indexOf(prefix) === 0;
}

function assertSerialForModel(model, serial) {
  var s = canonicalSerialValue(serial);
  var why = serialNomenclatureProblem(s);
  if (why) throw new Error('UAS serial "' + String(serial == null ? '' : serial) + '" is not valid: ' + why + '.');
  if (!serialMatchesModel(model, s))
    throw new Error('UAS serial "' + s + '" does not match ' + String(model || 'the selected model') + '.');
  return s;
}

// Read-only: list existing IRs whose serial is malformed or auto-normalisable.
function auditSerialNomenclature() {
  var sheet = null, grid = null;
  try { sheet = intakeSheet(); grid = intakeGrid(sheet); }
  catch (e) { return report('SERIAL AUDIT: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  if (!grid || grid.length < 2) return report('SERIAL AUDIT: no rows.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var snCol = headerIndex(header, ['drone serial', 'serial no', 'drone id', 'serial']);
  var modelCol = headerIndex(header, ['drone model', 'model']);
  if (irCol < 0 || snCol < 0) return report('SERIAL AUDIT: no IR or serial column.');
  var malformed = [], fixable = [], free = [], byModel = {}, canonical = 0;
  for (var r = 1; r < grid.length; r++) {
    var ir = normalizeIRNumber((grid[r] || [])[irCol]);
    if (!ir) continue;
    var raw = String((grid[r] || [])[snCol] == null ? '' : grid[r][snCol]).trim();
    var model = modelCol >= 0 ? String((grid[r] || [])[modelCol] == null ? '' : grid[r][modelCol]).trim() : '';
    if (!raw) continue;
    byModel[model || '(blank)'] = (byModel[model || '(blank)'] || 0) + 1;
    // Free-written equipment names (DJI, MAVIC, FIGHTER...) are outside R-108;\n    // only values that look like one of our serial prefixes are normalised/asked.\n    if (!/^S(100|25P|25|75)/i.test(raw)) { free.push({ ir: ir, raw: raw, model: model }); continue; }\n    var canon = canonicalSerialValue(raw);
    var why = serialNomenclatureProblem(canon);
    if (why) malformed.push({ ir: ir, raw: raw, model: model, why: why });
    else if (canon !== raw) fixable.push({ ir: ir, raw: raw, canonical: canon, model: model });
    else canonical++;
  }
  var lines = ['SERIAL NOMENCLATURE AUDIT - read-only',
               'Rows with a serial: ' + Object.keys(byModel).reduce(function (n, k) { return n + byModel[k]; }, 0),
               'Already canonical: ' + canonical,
               'Auto-normalisable: ' + fixable.length,
               'Malformed / needs CR: ' + malformed.length,
               'Free-written / out of scope: ' + free.length];
  Object.keys(byModel).sort().forEach(function (m) { lines.push('  ' + m + ': ' + byModel[m]); });
  fixable.slice(0, 30).forEach(function (x) { lines.push('  FIX ' + x.ir + ': ' + x.raw + ' -> ' + x.canonical); });
  malformed.slice(0, 30).forEach(function (x) { lines.push('  ASK ' + x.ir + ': ' + x.raw + ' (' + x.model + ') - ' + x.why); });
  lines.forEach(function (l) { report(l); });
  return 'Serial audit: ' + fixable.length + ' fixable, ' + malformed.length + ' malformed.';
}
function serialTokens(text) {
  var out = [], seen = {};
  var s = String(text == null ? '' : text);
  // The lookahead prevents "S25022 20 Dec" becoming S2502220. Each branch stops
  // at the real serial length; a separate S\\d{5} branch catches the S24008 typo
  // so the alias table can correct it.
  var re = /(S100[-\s]?\d{1,3}|S100[-\s]?V\d{1,2}|S25P[-\s]?\d{1,3}|S25P[-\s]?V\d{1,2}|S75[-\s]?\d{1,3}|S75[-\s]?V\d{1,2}|S25[-\s]?\d{1,3}|S25[-\s]?V\d{1,2}|S\d{5}|SIG[A-Z0-9]{4,})(?![0-9])/ig, m;
  while ((m = re.exec(s))) {
    var canonical = canonicalSerialValue(m[1]);
    var k = serialKey(canonical);
    if (k && !seen[k]) { seen[k] = true; out.push(k); }
  }
  return out;
}

function dayMs(value) {
  if (value instanceof Date) return value.getTime();
  var s = String(value == null ? '' : value).trim();
  if (!s) return null;
  var t = parseAuditTimestamp(s);
  if (t !== null) return t;
  if (/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(s)) t = parseAuditTimestamp(s + ' 00:00:00');
  if (t !== null) return t;
  var d = Date.parse(s);
  return isNaN(d) ? null : d;
}

function chooseIRBySerial(candidates, fileDay) {
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  if (fileDay === null) return null;
  var scored = candidates.map(function (c) {
    return { c: c, days: c.dateMs === null ? 99999 : Math.abs(c.dateMs - fileDay) / 86400000 };
  }).sort(function (a, b) { return a.days - b.days; });
  if (scored[0].days > 60) return null;
  if (scored.length > 1 && scored[1].days - scored[0].days < 15) return null;
  return scored[0].c;
}

function mapUnmatchedFormFilesBySerialApply() { return mapUnmatchedFormFilesBySerialCore(true); }
function auditUnmatchedFormFilesBySerial() { return mapUnmatchedFormFilesBySerialCore(false); }

function mapUnmatchedFormFilesBySerialCore(apply) {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('SERIAL MAP: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('SERIAL MAP: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('SERIAL MAP: BY_ID_FOLDER_ID is not set.');

  var sheet = null, grid = null;
  try {
    sheet = intakeSheet();
    grid = intakeGrid(sheet);
  } catch (e) { return report('SERIAL MAP: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  if (!grid || grid.length < 2) return report('SERIAL MAP: response sheet has no rows.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var droneCol = headerIndex(header, ['drone serial', 'serial no', 'drone id', 'serial']);
  var tsCol = headerIndex(header, ['timestamp']);
  var incCol = headerIndex(header, ['date of incident']);
  if (irCol < 0 || droneCol < 0) return report('SERIAL MAP: no IR or Drone Serial column.');

  var bySerial = {};
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = normalizeIRNumber(row[irCol]);
    if (!ir) continue;
    var k = serialKey(row[droneCol]);
    // Evidence is dated by the incident, not by when the form was raised.
    var dateMs = incCol >= 0 ? dayMs(row[incCol]) : null;
    if (dateMs === null && tsCol >= 0) dateMs = dayMs(row[tsCol]);
    if (!k) continue;
    if (!bySerial[k]) bySerial[k] = [];
    bySerial[k].push({ ir: ir, dateMs: dateMs });
  }

  var sheetMap = sheetEvidenceIRMap();
  var archive = null;
  if (apply) {
    var review = byIdReviewFolder(root);
    var it = review.getFoldersByName('unmatched-form-files');
    archive = it.hasNext() ? it.next() : review.createFolder('unmatched-form-files');
  }
  var lock = apply ? LockService.getScriptLock() : null;
  if (lock && !lock.tryLock(30000)) return report('SERIAL MAP: another run holds the lock.');

  var lines = ['SERIAL MAP - ' + (apply ? 'APPLY' : 'DRY RUN'), 'Source: ' + source.getName()];
  var matched = 0, archived = 0, failed = 0, decisions = [];
  try {
    entries.forEach(function (e) {
      if (evidenceIRsForFile(e.file, e.path, e.name, sheetMap).length) return;
      var manualIR = manualFormIR(e.name);
      var tokens = serialTokens(e.path.concat([e.name]).join(' '));
      var candidates = [], seen = {};
      tokens.forEach(function (k) {
        (bySerial[k] || []).forEach(function (c) {
          if (!seen[c.ir]) { seen[c.ir] = true; candidates.push(c); }
        });
      });
      var fileDay = dayMs(e.name);
      if (fileDay === null) {
        try { fileDay = e.file.getDateCreated().getTime(); } catch (err) { fileDay = null; }
      }
      // No serial means no automatic placement. Owner-confirmed cases are in
      // MANUAL_FORM_EVIDENCE_MAP; everything else goes to review.
      var pick = manualIR ? { ir: manualIR } : chooseIRBySerial(candidates, fileDay);
      if (pick) {
        matched++;
        lines.push('  ' + (manualIR ? 'MANUAL MATCH ' : 'MATCH ') + e.name + ' -> ' + pick.ir +
                   (manualIR ? ' (owner-confirmed)' : ' (serial ' + tokens.join(',') + ')'));
        decisions.push({ file: e.name, path: e.path.join('/'), action: 'match', ir: pick.ir,
                         reason: manualIR ? 'owner-confirmed' : 'serial/date',
                         serials: tokens, candidates: candidates.map(function (c) { return c.ir; }) });
        if (apply) {
          try {
            var folder = findOrCreateIRFolder(root, pick.ir);
            var original = e.file.getName();
            var name = uniqueFileName(folder, original);
            e.file.moveTo(folder);
            if (name !== original) e.file.setName(name);
          } catch (err2) { failed++; lines.push('  MATCH FAILED ' + e.name + ': ' + err2.message); }
        }
      } else {
        archived++;
        lines.push('  ARCHIVE ' + e.name + (candidates.length ? ' (ambiguous: ' +
                   candidates.map(function (c) { return c.ir; }).join(',') + ')' : ' (no serial)'));
        decisions.push({ file: e.name, path: e.path.join('/'), action: 'archive',
                         candidates: candidates.map(function (c) { return c.ir; }),
                         reason: candidates.length ? 'ambiguous' : 'no serial' });
        if (apply) {
          try {
            var original2 = e.file.getName();
            var name2 = uniqueFileName(archive, original2);
            e.file.moveTo(archive);
            if (name2 !== original2) e.file.setName(name2);
          } catch (err3) { failed++; lines.push('  ARCHIVE FAILED ' + e.name + ': ' + err3.message); }
        }
      }
    });
    if (apply) {
      try {
        var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
        var mapFile = review.createFile('unmatched-form-map-' + stamp + '.json',
          JSON.stringify(decisions, null, 2), MimeType.PLAIN_TEXT);
        lines.push('Mapping report: ' + mapFile.getUrl());
      } catch (e) { lines.push('Mapping report failed: ' + ((e && e.message) || String(e))); }
    }
  } finally {
    if (lock) lock.releaseLock();
  }
  lines.push('Matched: ' + matched + ' A� archived: ' + archived + ' A� failed: ' + failed);
  if (!apply) lines.push('Dry run only. Nothing moved.');
  lines.forEach(function (l) { report(l); });
  return 'Serial map: ' + matched + ' matched, ' + archived + ' archived, ' + failed + ' failed.';
}

// Final, owner-approved disposition of the 67 Form files: the five explicitly
// decided files go to their IR folders; every other file is archived. No file is
// deleted. This does not use heuristics.
function archiveRemainingFormFilesApply() {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('FORM FILES FINAL: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('FORM FILES FINAL: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('FORM FILES FINAL: BY_ID_FOLDER_ID is not set.');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('FORM FILES FINAL: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var it = review.getFoldersByName('unmatched-form-files');
  var archive = it.hasNext() ? it.next() : review.createFolder('unmatched-form-files');
  var actions = [], matched = 0, archived = 0, failed = 0;
  try {
    entries.forEach(function (e) {
      var manual = manualFormIR(e.name);
      var target = null, action = '';
      try {
        if (manual) { target = findOrCreateIRFolder(root, manual); action = 'match'; }
        else { target = archive; action = 'archive'; }
        var original = e.file.getName();
        var name = uniqueFileName(target, original);
        e.file.moveTo(target);
        if (name !== original) e.file.setName(name);
        if (manual) matched++; else archived++;
        actions.push({ file: original, fileId: e.file.getId(), action: action,
                       ir: manual || '', destination: target.getName(), finalName: name });
      } catch (err) {
        failed++;
        actions.push({ file: e.name, fileId: e.file.getId(), action: action || 'unknown',
                       ir: manual || '', error: (err && err.message) || String(err) });
      }
    });
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
    var reportFile = review.createFile('form-files-final-' + stamp + '.json',
      JSON.stringify(actions, null, 2), MimeType.PLAIN_TEXT);
    report('FORM FILES FINAL - APPLY');
    report('Matched to IR: ' + matched + ' · archived: ' + archived + ' · failed: ' + failed);
    report('Report: ' + reportFile.getUrl());
    actions.forEach(function (x) { report('  ' + JSON.stringify(x)); });
    return 'Form files final: ' + matched + ' matched, ' + archived + ' archived, ' + failed + ' failed.';
  } finally {
    lock.releaseLock();
  }
}

function importFormResponseEvidenceApply() {
  var source = null, entries = [];
  try {
    var got = formResponseEvidenceEntries();
    source = got.folder;
    entries = got.entries;
  } catch (e) { return report('FORM EVIDENCE IMPORT: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('FORM EVIDENCE IMPORT: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('FORM EVIDENCE IMPORT: BY_ID_FOLDER_ID is not set.');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('FORM EVIDENCE IMPORT: another run holds the lock.');
  var moved = 0, copied = 0, skipped = 0, noIR = 0, failed = 0;
  var lines = ['FORM EVIDENCE IMPORT - sheet untouched', 'Source: ' + source.getName()];
  var sheetMap = sheetEvidenceIRMap();
  try {
    entries.forEach(function (e) {
      var irs = evidenceIRsForFile(e.file, e.path, e.name, sheetMap);
      if (!irs.length) { noIR++; return; }
      var targets = [];
      irs.forEach(function (ir) { targets.push({ ir: ir, folder: findOrCreateIRFolder(root, ir) }); });
      var primary = null;
      for (var i = 0; i < targets.length; i++) {
        if (fileIsUnderFolder(e.file, targets[i].folder.getId())) { primary = targets[i]; break; }
      }
      if (!primary) primary = targets[0];
      try {
        var inPrimary = fileIsUnderFolder(e.file, primary.folder.getId());
        if (!inPrimary) {
          e.file.moveTo(primary.folder);
          moved++;
        } else {
          skipped++;
        }
        targets.forEach(function (t) {
          if (t.ir === primary.ir) return;
          if (fileIsUnderFolder(e.file, t.folder.getId())) { skipped++; return; }
          if (hasFileInFolder(t.folder, e.name)) { skipped++; return; }
          e.file.makeCopy(e.name, t.folder);
          copied++;
        });
      } catch (err) {
        failed++;
        if (failed <= 20) lines.push('  ' + e.path.concat([e.name]).join('/') + ' failed: ' + ((err && err.message) || String(err)));
      }
    });
  } finally {
    lock.releaseLock();
  }
  lines.push('Files moved: ' + moved + ' · copies: ' + copied + ' · skipped: ' + skipped +
             ' · no IR: ' + noIR + ' · failed: ' + failed);
  lines.push('Rerun if needed; files already under the target are skipped.');
  lines.forEach(function (l) { report(l); });
  return 'Form evidence imported: ' + moved + ' moved, ' + copied + ' copied.';
}

// Read-only readiness check: does the sheet's IR spelling agree with the folder
// spelling the normalizer uses? IR3 vs IR003 is the dangerous case.
function auditIRNormalization() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('IR NORMALIZATION: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('IR NORMALIZATION: BY_ID_FOLDER_ID is not set.');
  var grid = null;
  try { grid = intakeGrid(); }
  catch (e) { return report('IR NORMALIZATION: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  if (!grid || grid.length < 2) return report('IR NORMALIZATION: response sheet has no rows.');
  var irCol = irNumberColumnIndex(grid[0]);
  if (irCol < 0) return report('IR NORMALIZATION: no IR Number column.');

  var sheetNorm = {}, mismatches = [];
  for (var r = 1; r < grid.length; r++) {
    var raw = String((grid[r] || [])[irCol] == null ? '' : (grid[r] || [])[irCol]).trim();
    if (!raw) continue;
    var key = irKey(raw);
    var norm = normalizeIRNumber(raw);
    if (!norm) continue;
    sheetNorm[norm] = true;
    if (key !== norm) mismatches.push(raw + ' -> irKey=' + key + ', folder=' + norm);
  }

  var folderMap = {}, folderNorm = {};
  listAll(root.getFolders()).forEach(function (f) {
    var irs = irNumbersInName(f.getName());
    if (irs.length !== 1) return;
    var ir = irs[0];
    folderNorm[ir] = true;
    if (!folderMap[ir]) folderMap[ir] = [];
    folderMap[ir].push(f.getName());
  });
  var duplicates = Object.keys(folderMap).filter(function (ir) { return folderMap[ir].length > 1; }).sort();
  var missing = Object.keys(sheetNorm).filter(function (ir) { return !folderNorm[ir]; }).sort();
  var noSheet = Object.keys(folderNorm).filter(function (ir) { return !sheetNorm[ir]; }).sort();
  var lines = ['IR NORMALIZATION CHECK - read-only',
               'Sheet IRs: ' + Object.keys(sheetNorm).length,
               'Normalized root IR folders: ' + Object.keys(folderNorm).length,
               'Spelling mismatches: ' + mismatches.length,
               'Sheet IRs with no root folder: ' + missing.length,
               'Root folders with no sheet row: ' + noSheet.length,
               'Duplicate root folders for one IR: ' + duplicates.length];
  mismatches.slice(0, 100).forEach(function (m) { lines.push('  MISMATCH ' + m); });
  missing.slice(0, 100).forEach(function (ir) { lines.push('  MISSING FOLDER ' + ir); });
  noSheet.slice(0, 100).forEach(function (ir) { lines.push('  NO SHEET ROW ' + ir); });
  duplicates.slice(0, 100).forEach(function (ir) {
    lines.push('  DUPLICATE FOLDER ' + ir + ': ' + folderMap[ir].join(' | '));
  });
  lines.forEach(function (l) { report(l); });
  return 'IR normalization: ' + mismatches.length + ' mismatches, ' + missing.length + ' missing, ' +
         noSheet.length + ' no-sheet, ' + duplicates.length + ' duplicate folders.';
}

// Read-only details for the two cases the summary check cannot resolve:
// several root folders for one IR, and root folders with no sheet row.
function auditRootIRFolders() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('ROOT IR DETAIL: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('ROOT IR DETAIL: BY_ID_FOLDER_ID is not set.');
  var grid = null;
  try { grid = intakeGrid(); }
  catch (e) { return report('ROOT IR DETAIL: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  var irCol = grid && grid.length ? irNumberColumnIndex(grid[0]) : -1;
  if (irCol < 0) return report('ROOT IR DETAIL: no IR Number column.');
  var sheetSet = {};
  for (var r = 1; r < grid.length; r++) {
    var ir = normalizeIRNumber((grid[r] || [])[irCol]);
    if (ir) sheetSet[ir] = true;
  }

  var byIR = {};
  listAll(root.getFolders()).forEach(function (f) {
    var irs = irNumbersInName(f.getName());
    if (irs.length !== 1) return;
    var ir = irs[0];
    if (!byIR[ir]) byIR[ir] = [];
    byIR[ir].push(f);
  });
  var lines = ['ROOT IR DETAIL - read-only', 'Sheet IRs: ' + Object.keys(sheetSet).length,
               'Root IR folders: ' + Object.keys(byIR).length];
  function detail(folder) {
    var files = listAll(folder.getFiles()).map(function (f) { return f.getName(); });
    lines.push('    name: ' + folder.getName());
    lines.push('    id: ' + folder.getId());
    lines.push('    url: ' + folder.getUrl());
    lines.push('    files: ' + files.length + (files.length ? ' | ' + files.slice(0, 20).join(' ; ') : ''));
    lines.push('    subfolders: ' + (folderSubfolderNames(folder).join(' ; ') || 'none'));
    var s = summaryDocInFolder(folder, irNumbersInName(folder.getName())[0]);
    lines.push('    summary: ' + (s ? s.file.getName() + ' | ' + s.file.getUrl() : 'none'));
  }
  Object.keys(byIR).sort().forEach(function (ir) {
    var list = byIR[ir];
    var noSheet = !sheetSet[ir];
    if (list.length < 2 && !noSheet) return;
    lines.push('');
    lines.push((list.length > 1 ? 'DUPLICATE ' : 'NO SHEET ROW ') + ir +
               (noSheet ? ' | no Form Responses row' : ''));
    list.forEach(detail);
  });
  lines.forEach(function (l) { report(l); });
  return 'Root IR detail: ' + Object.keys(byIR).length + ' IR groups.';
}

// Owner-approved repair: merge duplicate root IR folders into one, and move
// no-sheet root folders to _review/archived-no-sheet. Files are never deleted.
function repairRootFoldersApply() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('ROOT REPAIR: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('ROOT REPAIR: BY_ID_FOLDER_ID is not set.');
  var grid = null;
  try { grid = intakeGrid(); }
  catch (e) { return report('ROOT REPAIR: could not read the response sheet: ' + ((e && e.message) || String(e))); }
  var irCol = grid && grid.length ? irNumberColumnIndex(grid[0]) : -1;
  if (irCol < 0) return report('ROOT REPAIR: no IR Number column.');
  var sheetSet = {};
  for (var r = 1; r < grid.length; r++) {
    var ir = normalizeIRNumber((grid[r] || [])[irCol]);
    if (ir) sheetSet[ir] = true;
  }

  var byIR = {};
  listAll(root.getFolders()).forEach(function (f) {
    var irs = irNumbersInName(f.getName());
    if (irs.length !== 1) return;
    if (!byIR[irs[0]]) byIR[irs[0]] = [];
    byIR[irs[0]].push(f);
  });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('ROOT REPAIR: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var archive = null, empty = null;
  var a = review.getFoldersByName('archived-no-sheet');
  archive = a.hasNext() ? a.next() : review.createFolder('archived-no-sheet');
  var eit = review.getFoldersByName('merged-empty-roots');
  empty = eit.hasNext() ? eit.next() : review.createFolder('merged-empty-roots');
  var actions = [], failed = 0, merged = 0, archived = 0;

  function moveContents(from, to) {
    listAll(from.getFiles()).forEach(function (f) {
      try {
        var original = f.getName();
        var name = uniqueFileName(to, original);
        f.moveTo(to);
        if (name !== original) f.setName(name);
        actions.push({ action: 'move', file: original, from: from.getName(), to: to.getName() });
      } catch (err) { failed++; actions.push({ action: 'move', file: f.getName(), from: from.getName(), error: err.message }); }
    });
    listAll(from.getFolders()).forEach(function (sub) {
      if (irNumbersInName(sub.getName()).length) {
        actions.push({ action: 'left', folder: sub.getName(), reason: 'IR-named subfolder' });
        return;
      }
      moveContents(sub, to);
      if (folderIsEmpty(sub)) {
        try { sub.moveTo(empty); actions.push({ action: 'archive-empty', folder: sub.getName() }); }
        catch (err) { failed++; actions.push({ action: 'archive-empty', folder: sub.getName(), error: err.message }); }
      }
    });
  }

  try {
    Object.keys(byIR).sort().forEach(function (ir) {
      var list = byIR[ir];
      if (!sheetSet[ir]) {
        list.forEach(function (f) {
          try { f.moveTo(archive); archived++; actions.push({ action: 'archive-no-sheet', folder: f.getName(), id: f.getId() }); }
          catch (err) { failed++; actions.push({ action: 'archive-no-sheet', folder: f.getName(), error: err.message }); }
        });
        return;
      }
      if (list.length < 2) return;
      var canonical = list.filter(function (f) { return !!summaryDocInFolder(f, ir); })[0] || list[0];
      list.forEach(function (f) {
        if (f.getId() === canonical.getId()) return;
        moveContents(f, canonical);
        if (folderIsEmpty(f)) {
          try { f.moveTo(empty); actions.push({ action: 'archive-merged-root', folder: f.getName(), id: f.getId() }); }
          catch (err) { failed++; actions.push({ action: 'archive-merged-root', folder: f.getName(), error: err.message }); }
        } else {
          actions.push({ action: 'left', folder: f.getName(), reason: 'not empty after merge' });
        }
        merged++;
      });
    });
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
    var reportFile = review.createFile('root-folder-repair-' + stamp + '.json',
      JSON.stringify({ actions: actions, failed: failed }, null, 2), MimeType.PLAIN_TEXT);
    report('ROOT REPAIR - APPLY');
    report('Merged duplicate folders: ' + merged + ' · archived no-sheet: ' + archived + ' · failed: ' + failed);
    report('Report: ' + reportFile.getUrl());
    actions.forEach(function (x) { report('  ' + JSON.stringify(x)); });
    return 'Root repair: ' + merged + ' merged, ' + archived + ' archived, ' + failed + ' failed.';
  } finally {
    lock.releaseLock();
  }
}

// Email conversation text, from the same Email_Index the app already reads.
// The crawl's rows are oldest-first per IR; this preserves that order. The index
// carries a PREVIEW, not the full body, so the file says that explicitly rather
// than pretending a truncated preview is the whole message.
function emailIndexSheetForEvidence() {
  var ss = null;
  try {
    var tab = intakeSheet();
    if (tab) ss = tab.getParent();
  } catch (e) { /* another account may not be able to read the private store */ }
  if (!ss) {
    var direct = '';
    try { direct = PropertiesService.getScriptProperties().getProperty(EMAIL_IMPORT_SHEET_PROPERTY) || ''; }
    catch (e) { direct = ''; }
    if (direct) {
      try { ss = SpreadsheetApp.openById(direct); }
      catch (e) { ss = null; }
    }
  }
  return ss ? ss.getSheetByName(CONFIG.IR_EMAIL_TAB) : null;
}

function emailIndexRowsForEvidence() {
  var tab = emailIndexSheetForEvidence();
  if (!tab) return null;
  var lastRow = tab.getLastRow(), lastCol = tab.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return { rows: [], col: null };
  var grid = tab.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var col = emailIndexColumns(grid[0]);
  if (col.ir < 0) return { rows: [], col: col };
  var cell = function (row, i) { return i < 0 ? '' : String(row[i] == null ? '' : row[i]); };
  var rows = [];
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = normalizeIRNumber(cell(row, col.ir));
    if (!ir) continue;
    rows.push({
      ir: ir,
      threadId: cell(row, col.thread),
      messageId: cell(row, col.message),
      date: cell(row, col.date),
      from: cell(row, col.from),
      to: cell(row, col.to),
      subject: cell(row, col.subject),
      preview: cell(row, col.preview),
      direction: cell(row, col.direction),
      mailbox: cell(row, col.mailbox)
    });
  }
  return { rows: rows, col: col };
}

function emailConversationText(ir, messages) {
  var lines = [
    'I-PASSBOOK email evidence',
    'IR: ' + ir,
    'Generated: ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    'Source: Email_Index (message metadata and previews; the index does not store full bodies)',
    'Order: oldest first, as stored by the crawl',
    'Messages: ' + messages.length,
    '============================================================'
  ];
  messages.forEach(function (m) {
    lines.push('');
    lines.push((m.date || '(no date)') + ' | ' + (m.direction || '(no direction)') +
               ' | mailbox: ' + (m.mailbox || '(unknown)'));
    lines.push('From: ' + (m.from || ''));
    lines.push('To: ' + (m.to || ''));
    lines.push('Subject: ' + (m.subject || ''));
    lines.push('Preview: ' + (m.preview || '(no preview stored)'));
    lines.push('Thread: ' + (m.threadId || '') + ' | Message: ' + (m.messageId || ''));
    lines.push('------------------------------------------------------------');
  });
  return lines.join('\n');
}

function syncEmailConversationsApply() {
  var got = null;
  try { got = emailIndexRowsForEvidence(); }
  catch (e) { return report('EMAIL TEXT: could not read Email_Index: ' + ((e && e.message) || String(e))); }
  if (!got) return report('EMAIL TEXT: Email_Index tab not found.');
  if (!got.rows.length) return report('EMAIL TEXT: Email_Index has no usable rows.');

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL TEXT: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL TEXT: BY_ID_FOLDER_ID is not set.');

  var byIR = {};
  got.rows.forEach(function (m) {
    if (!byIR[m.ir]) byIR[m.ir] = [];
    byIR[m.ir].push(m);
  });
  var irs = Object.keys(byIR).sort();

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL TEXT: another run holds the lock.');
  var created = 0, updated = 0, failed = 0;
  var lines = ['EMAIL CONVERSATION TEXT - sheet untouched',
               'IRs with email: ' + irs.length + ' · messages: ' + got.rows.length];
  try {
    irs.forEach(function (ir) {
      try {
        var folder = findOrCreateIRFolder(root, ir);
        var name = ir + ' - Email Conversation.txt';
        var content = emailConversationText(ir, byIR[ir]);
        var it = folder.getFilesByName(name);
        if (it.hasNext()) {
          it.next().setContent(content);
          updated++;
        } else {
          folder.createFile(name, content, MimeType.PLAIN_TEXT);
          created++;
        }
      } catch (e) {
        failed++;
        if (failed <= 20) lines.push('  ' + ir + ' failed: ' + ((e && e.message) || String(e)));
      }
    });
  } finally {
    lock.releaseLock();
  }
  lines.push('Created: ' + created + ' · updated: ' + updated + ' · failed: ' + failed);
  if (failed) lines.push('Rerun; existing files are updated in place.');
  lines.forEach(function (l) { report(l); });
  return 'Email conversation text: ' + created + ' created, ' + updated + ' updated.';
}

// ── CANONICAL EMAIL SOURCES AND MERGE ────────────────────────────────────────
// The IR folder gets ONE text file. Per-mailbox full sources live under
// `_review/email-source/<account>/IRxxx.json`; old text layers are archived.
var _emailSourceRootMemo = null;
var _emailSourceAccountMemo = {};

function emailSourceRoot(root, create) {
  if (_emailSourceRootMemo) return _emailSourceRootMemo;
  var review = byIdReviewFolder(root);
  var found = create ? getOrCreateSubfolder(review, 'email-source')
                     : (function () { var it = review.getFoldersByName('email-source'); return it.hasNext() ? it.next() : null; })();
  if (found) _emailSourceRootMemo = found;
  return found;
}

function emailAccountLabel(account) {
  return cleanFileName(account).replace(/@/g, '_at_');
}

function emailSourceAccountFolder(root, account, create) {
  var name = emailAccountLabel(account);
  if (_emailSourceAccountMemo[name]) return _emailSourceAccountMemo[name];
  var base = emailSourceRoot(root, create);
  if (!base) return null;
  var folder = create ? getOrCreateSubfolder(base, name)
                     : (function () { var it = base.getFoldersByName(name); return it.hasNext() ? it.next() : null; })();
  if (folder) _emailSourceAccountMemo[name] = folder;
  return folder;
}

function readEmailSource(root, account, ir) {
  var folder = emailSourceAccountFolder(root, account, false);
  if (!folder) return [];
  var it = folder.getFilesByName(ir + '.json');
  if (!it.hasNext()) return [];
  try {
    var d = JSON.parse(it.next().getBlob().getDataAsString());
    return (d && d.messages instanceof Array) ? d.messages : [];
  } catch (e) { return []; }
}

function writeEmailSource(root, account, ir, messages) {
  var folder = emailSourceAccountFolder(root, account, true);
  var it = folder.getFilesByName(ir + '.json');
  var existing = [];
  if (it.hasNext()) {
    try {
      var d = JSON.parse(it.next().getBlob().getDataAsString());
      existing = (d && d.messages instanceof Array) ? d.messages : [];
    } catch (e) { existing = []; }
  }
  var byKey = {};
  existing.concat(messages || []).forEach(function (m) {
    var key = m.rfcMessageId || (m.dateMs + '|' + m.from + '|' + m.to + '|' + m.subject + '|' + m.body);
    if (!byKey[key]) byKey[key] = m;
  });
  var out = Object.keys(byKey).map(function (k) { return byKey[k]; });
  out.sort(function (a, b) { return (a.dateMs || 0) - (b.dateMs || 0); });
  var f = it.hasNext() ? it.next() : folder.createFile(ir + '.json', '{}', MimeType.PLAIN_TEXT);
  f.setContent(JSON.stringify({ ir: ir, account: account, messages: out }, null, 2));
  return out;
}

function parseCompleteEmailMessages(file, accountLabel) {
  var text = '';
  try { text = file.getBlob().getDataAsString(); } catch (e) { return []; }
  var lines = String(text).split(/\r?\n/);
  var out = [], cur = null, inBody = false;
  lines.forEach(function (line) {
    var m = /^(\d{2}-[A-Za-z]{3}-\d{4} \d{2}:\d{2}:\d{2}) \| (.+)$/.exec(line);
    if (m) {
      if (cur) out.push(cur);
      cur = { date: m[1], dateMs: parseAuditTimestamp(m[1]), messageId: m[2],
              mailbox: accountLabel, sourceAccount: accountLabel, from: '', to: '', cc: '', subject: '', body: [], attachments: [] };
      inBody = false;
      return;
    }
    if (!cur) return;
    if (/^From: /.test(line)) { cur.from = line.substring(6); return; }
    if (/^To: /.test(line)) { cur.to = line.substring(4); return; }
    if (/^Cc: /.test(line)) { cur.cc = line.substring(4); return; }
    if (/^Subject: /.test(line)) { cur.subject = line.substring(9); return; }
    if (/^Message-Id: /.test(line)) { cur.messageId = line.substring(12); return; }
    if (/^Body:/.test(line)) { inBody = true; return; }
    if (/^-{10,}/.test(line)) { out.push(cur); cur = null; inBody = false; return; }
    if (inBody) cur.body.push(line);
  });
  if (cur) out.push(cur);
  out.forEach(function (m) { m.body = m.body.join('\n'); });
  return out;
}

function emailMessageKey(m) {
  return m.rfcMessageId || (m.dateMs + '|' + m.from + '|' + m.to + '|' + m.subject + '|' + m.body);
}

function emailConversationCanonicalText(ir, messages) {
  var mailboxes = {}, sources = {};
  messages.forEach(function (m) { mailboxes[m.mailbox || 'unknown'] = true; sources[m.sourceAccount || m.mailbox || 'unknown'] = true; });
  var out = [
    'I-PASSBOOK email conversation',
    'IR: ' + ir,
    'Mailboxes: ' + Object.keys(mailboxes).sort().join(', '),
    'Sources: ' + Object.keys(sources).sort().join(', '),
    'Messages: ' + messages.length,
    'Generated: ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    '============================================================'
  ];
  messages.forEach(function (m) {
    out.push('');
    out.push((m.date || '') + ' | ' + (m.mailbox || 'unknown') + ' | ' + (m.messageId || ''));
    out.push('From: ' + (m.from || ''));
    out.push('To: ' + (m.to || ''));
    if (m.cc) out.push('Cc: ' + m.cc);
    out.push('Subject: ' + (m.subject || ''));
    if (m.rfcMessageId) out.push('Message-ID: ' + m.rfcMessageId);
    out.push('Body:');
    out.push(String(m.body || '').slice(0, 120000));
    out.push('------------------------------------------------------------');
  });
  return out.join('\n');
}

function emailCurrentIRs(root, coverage) {
  try {
    var reg = currentIRRegistry();
    if (reg && Object.keys(reg).length) return reg;
  } catch (e) { /* fall through to the shared ledger */ }
  var out = {};
  Object.keys((coverage && coverage.irs) || {}).forEach(function (ir) { out[ir] = { ir: ir }; });
  if (Object.keys(out).length) return out;
  listAll(root.getFolders()).forEach(function (f) {
    irNumbersInName(f.getName()).forEach(function (ir) { if (!out[ir]) out[ir] = { ir: ir, folderId: f.getId() }; });
  });
  return out;
}
function emailConversationSourceStamp(root, accounts, ir) {
  var parts = [], present = [];
  if (!accounts || !accounts.length) {
    var base = emailSourceRoot(root, false);
    if (base) accounts = listAll(base.getFolders()).map(function (f) { return f.getName(); });
  }
  accounts.forEach(function (a) {
    var folder = emailSourceAccountFolder(root, a, false);
    if (!folder) return;
    var it = folder.getFilesByName(ir + '.json');
    if (!it.hasNext()) return;
    parts.push(a + ':' + it.next().getLastUpdated().getTime());
    present.push(a);
  });
  return { stamp: parts.join('|'), accounts: present };
}

function mergeOneEmailConversation(root, ir, accounts, coverage, supersededRoot) {
  var src = emailConversationSourceStamp(root, accounts, ir);
  var rec = coverage.irs[ir];
  if (rec && rec.status === 'canonical_ready' && rec.sourceStamp === src.stamp) {
    return 'done';
  }
  var folder = null;
  try { folder = root.getFoldersByName(ir).hasNext() ? root.getFoldersByName(ir).next() : null; } catch (e) { folder = null; }
  if (!folder) return 'none';
  var canonicalName = ir + ' - Email Conversation.txt';
  var firstPass = !(rec && rec.sourceStamp);
  var folderFiles = firstPass ? listAll(folder.getFiles()) : [];

  var messages = [];
  accounts.forEach(function (a) {
    readEmailSource(root, a, ir).forEach(function (m) { messages.push(m); });
  });
  folderFiles.forEach(function (f) {
    var name = String(f.getName());
    if (!/ - Email Conversation - (Complete|Full) - /.test(name)) return;
    var label = (name.split(' - Email Conversation - ')[1] || '').replace(/\.txt$/, '');
    var parsed = parseCompleteEmailMessages(f, label);
    if (parsed.length) {
      writeEmailSource(root, label, ir, parsed);
      parsed.forEach(function (m) { messages.push(m); });
    }
  });
  if (!messages.length) {
    if (rec && rec.accounts && Object.keys(rec.accounts).length >= 2) {
      rec.status = 'searched_no_hits';
      rec.updatedAt = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss');
    }
    return 'none';
  }

  var byKey = {};
  messages.forEach(function (m) { if (!byKey[emailMessageKey(m)]) byKey[emailMessageKey(m)] = m; });
  var merged = Object.keys(byKey).map(function (k) { return byKey[k]; });
  merged.sort(function (a, b) { return (a.dateMs || 0) - (b.dateMs || 0); });

  var existingIt = folder.getFilesByName(canonicalName);
  var existingFile = existingIt.hasNext() ? existingIt.next() : null;
  var oldText = '', oldCount = 0;
  if (existingFile) {
    if (rec && rec.sourceStamp && rec.messageCount) {
      oldCount = Number(rec.messageCount) || 0;
    } else {
      try {
        oldText = existingFile.getBlob().getDataAsString();
        var cm = /Messages:\s*(\d+)/.exec(oldText);
        if (cm) oldCount = parseInt(cm[1], 10);
      } catch (e) { oldText = ''; oldCount = 0; }
    }
  }
  if (oldCount && merged.length < oldCount) {
    var partial = folder.getFilesByName(ir + ' - Email Conversation - Partial.txt');
    var ptext = emailConversationCanonicalText(ir, merged);
    if (partial.hasNext()) partial.next().setContent(ptext);
    else folder.createFile(ir + ' - Email Conversation - Partial.txt', ptext, MimeType.PLAIN_TEXT);
    rec = coverage.irs[ir] || (coverage.irs[ir] = { ir: ir });
    rec.status = 'partial';
    rec.updatedAt = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss');
    return 'partial';
  }

  var destIt = supersededRoot.getFoldersByName(ir);
  var dest = destIt.hasNext() ? destIt.next() : supersededRoot.createFolder(ir);
  if (existingFile && oldText && oldText.indexOf('I-PASSBOOK email conversation') !== 0) {
    var oldName = ir + ' - Email Conversation - old-preview.txt';
    if (!hasFileInFolder(dest, oldName)) dest.createFile(oldName, oldText, MimeType.PLAIN_TEXT);
  }
  var text = emailConversationCanonicalText(ir, merged);
  var cfile = existingFile || folder.createFile(canonicalName, text, MimeType.PLAIN_TEXT);
  cfile.setContent(text);

  folderFiles.forEach(function (f) {
    var n = String(f.getName());
    if (n === canonicalName) return;
    if (!/ - Email Conversation - (Complete|Full|Partial) - | - Email Conversation - Partial\.txt$/.test(n)) return;
    try { f.moveTo(dest); } catch (e) { /* keep going */ }
  });

  var sourceKeys = {};
  merged.forEach(function (m) { sourceKeys[m.sourceAccount || m.mailbox || 'unknown'] = true; });
  var finalSrc = emailConversationSourceStamp(root, accounts, ir);
  rec = coverage.irs[ir] || (coverage.irs[ir] = { ir: ir });
  rec.status = 'canonical_ready';
  rec.sources = Object.keys(sourceKeys);
  rec.sourceStamp = finalSrc.stamp;
  rec.messageCount = merged.length;
  rec.updatedAt = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss');
  return oldCount ? 'updated' : 'created';
}

function mergeEmailConversationsApply() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL MERGE: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL MERGE: BY_ID_FOLDER_ID is not set.');
  var coverage = readEmailCoverage(root);
  var current = emailCurrentIRs(root, coverage);
  var sourceRoot = emailSourceRoot(root, false);
  var accounts = [];
  if (sourceRoot) accounts = listAll(sourceRoot.getFolders()).map(function (f) { return f.getName(); });

  var keys = Object.keys(current).sort();
  var props = PropertiesService.getScriptProperties();
  var cursorKey = 'EMAIL_MERGE_CURSOR';
  var mergeDoneKey = 'EMAIL_MERGE_DONE';
  try { props.deleteProperty(mergeDoneKey); } catch (e) { /* non-fatal */ }
  var start = parseInt(props.getProperty(cursorKey) || '0', 10);
  if (!isFinite(start) || start < 0 || start >= keys.length) start = 0;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL MERGE: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var supersededRoot = getOrCreateSubfolder(review, 'superseded-email');
  var created = 0, updated = 0, skipped = 0, failed = 0, done = 0, processed = 0;
  var deadline = Date.now() + (4 * 60 * 1000);
  var lines = ['EMAIL MERGE - one canonical file per IR', 'Start: ' + start + ' of ' + keys.length];
  var i = start;
  try {
    for (; i < keys.length; i++) {
      if (Date.now() > deadline) { lines.push('Time budget reached; the every-minute trigger will continue.'); break; }
      props.setProperty(cursorKey, String(i));
      var status = 'error';
      try { status = mergeOneEmailConversation(root, keys[i], accounts, coverage, supersededRoot); }
      catch (e) { failed++; lines.push('  ERROR ' + keys[i] + ': ' + ((e && e.message) || String(e))); }
      if (status === 'created') created++;
      else if (status === 'updated') updated++;
      else if (status === 'partial') skipped++;
      else if (status === 'done') done++;
      else if (status === 'error') failed++;
      props.setProperty(cursorKey, String(i + 1));
      processed++;
      if (processed % 10 === 0) emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
    }
    emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
    if (i >= keys.length) {
      props.setProperty(cursorKey, '0');
      props.setProperty(mergeDoneKey, '1');
      removeEmailMergeTriggers();
    } else {
      props.deleteProperty(mergeDoneKey);
      // Self-chaining: one manual run is enough; the every-minute trigger
      // continues from the cursor until the last IR, then removes itself.
      ensureEmailMergeTrigger();
    }
  } finally {
    lock.releaseLock();
  }
  lines.push('Created: ' + created + ' | updated: ' + updated + ' | done: ' + done +
             ' | partial: ' + skipped + ' | failed: ' + failed);
  lines.push(i >= keys.length ? 'Batch complete; cursor reset.' :
             'Next cursor: ' + i + ' of ' + keys.length + ' — continuing automatically.');
  lines.forEach(function (l) { report(l); });
  return 'Email merge: ' + created + ' created, ' + updated + ' updated, ' + done + ' done, ' + skipped + ' partial.';
}

function emailAttachmentAlreadyInFolder(folder, originalName) {
  var clean = cleanFileName(originalName);
  var files = listAll(folder.getFiles());
  return files.some(function (f) {
    var n = String(f.getName());
    return n === clean || n.slice(-(clean.length + 3)) === ' - ' + clean;
  });
}

function messageMentionsIR(msg, ir) {
  try {
    var text = String(msg.getSubject() || '') + ' ' + String(msg.getPlainBody() || '');
    return irNumbersInName(text).indexOf(ir) >= 0;
  } catch (e) { return false; }
}

function searchEmailSourceForIRApply() {
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  if (!me) return report('EMAIL SEARCH: no running account.');
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL SEARCH: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL SEARCH: BY_ID_FOLDER_ID is not set.');
  var coverage = readEmailCoverage(root);
  var current = emailCurrentIRs(root, coverage);
  var searched = 0, found = 0, failed = 0, stopped = false;
  var deadline = Date.now() + (4 * 60 * 1000);
  var props = PropertiesService.getScriptProperties();
  var doneKey = 'EMAIL_SEARCH_DONE_' + emailAccountLabel(me);
  try { props.deleteProperty(doneKey); } catch (e) { /* non-fatal */ }
  try { props.deleteProperty('EMAIL_MERGE_DONE'); } catch (e) { /* non-fatal */ }
  var lines = ['EMAIL SEARCH - ' + me + ' (IR-related only)'];
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL SEARCH: another run holds the lock.');
  try {
    Object.keys(current).sort().forEach(function (ir) {
      if (Date.now() > deadline) { stopped = true; return; }
      var existingRec = coverage.irs[ir] || (coverage.irs[ir] = { ir: ir });
      if (existingRec.accounts && existingRec.accounts[me]) return;
      var folder = null;
      try { folder = root.getFoldersByName(ir).hasNext() ? root.getFoldersByName(ir).next() : null; } catch (e) { folder = null; }
      if (!folder) {
        try { folder = findOrCreateIRFolder(root, ir); } catch (e) { failed++; return; }
      }
      var canonical = folder.getFilesByName(ir + ' - Email Conversation.txt');
      if (canonical.hasNext()) {
        var ctext = '';
        try { ctext = canonical.next().getBlob().getDataAsString(); } catch (e) { ctext = ''; }
        var sm = /^Sources:\s*(.*)$/m.exec(ctext);
        if (sm) {
          var have = {};
          sm[1].split(',').forEach(function (s) { have[String(s).trim()] = true; });
          if (have[me] || have[emailAccountLabel(me)]) {
            if (!existingRec.accounts) existingRec.accounts = {};
            existingRec.accounts[me] = { searchedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss'),
                                         found: null, skipped: 'already-in-canonical' };
            searched++;
            if (searched % 25 === 0) emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
            return;
          }
        }
      }
      var threads = [];
      try {
        var q = ['"' + ir + '"',
                 '"' + ir.replace(/^IR0+/, 'IR') + '"',
                 '"' + ir.replace(/^IR/, 'IR ') + '"'].join(' OR ');
        threads = GmailApp.search(q, 0, 20);
        if (!threads.length) threads = GmailApp.search(ir, 0, 20);
      } catch (e) { failed++; return; }
      var messages = [];
      threads.forEach(function (thread) {
        var tmsgs = [];
        try { tmsgs = thread.getMessages(); } catch (e) { return; }
        var relevant = tmsgs.some(function (m) { return messageMentionsIR(m, ir); });
        if (!relevant) return;
        tmsgs.forEach(function (msg) {
          var body = '';
          try { body = msg.getPlainBody() || ''; } catch (e) { body = ''; }
          var rfc = '';
          try { rfc = msg.getHeader('Message-ID') || ''; } catch (e) { rfc = ''; }
          var date = msg.getDate();
          messages.push({
            date: Utilities.formatDate(date, 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
            dateMs: date.getTime(), messageId: msg.getId(), rfcMessageId: rfc,
            threadId: msg.getThread().getId(), mailbox: me, sourceAccount: me,
            from: msg.getFrom() || '', to: msg.getTo() || '', cc: msg.getCc() || '',
            subject: msg.getSubject() || '', body: body, attachments: []
          });
          try {
            msg.getAttachments().forEach(function (att, idx) {
              if (att.getSize() > 30 * 1024 * 1024) return;
              var nm = cleanFileName(ir + ' - ' + msg.getId() + ' - ' + (idx + 1) + ' - ' + att.getName());
              if (hasFileInFolder(folder, nm) || emailAttachmentAlreadyInFolder(folder, att.getName())) return;
              var blob = att.copyBlob();
              blob.setName(nm);
              folder.createFile(blob);
            });
          } catch (e) { /* attachments are best-effort */ }
        });
      });
      if (messages.length) {
        writeEmailSource(root, me, ir, messages);
        found++;
      }
      var rec = coverage.irs[ir] || (coverage.irs[ir] = { ir: ir });
      if (!rec.accounts) rec.accounts = {};
      rec.accounts[me] = { searchedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss'),
                          found: messages.length };
      searched++;
      if (searched % 25 === 0) {
        emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
      }
    });
    emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
  } finally {
    lock.releaseLock();
  }
  lines.push('IRs searched: ' + searched + ' · with messages: ' + found + ' · failed: ' + failed);
  if (stopped) lines.push('Time budget reached; rerun to continue.');
  else lines.push('All current IRs already searched for this mailbox.');
  try { if (stopped) props.deleteProperty(doneKey); else props.setProperty(doneKey, '1'); }
  catch (e) { /* non-fatal */ }
  lines.forEach(function (l) { report(l); });
  return 'Email search: ' + searched + ' searched, ' + found + ' found.';
}

// ── DAILY INCREMENTAL EMAIL SYNC ─────────────────────────────────────────────
// The one-time backfill is not a subscription. This pass keeps it current:
//   · every current IR gets a coverage slot, including IRs added after the seed;
//   · recent Gmail threads are scanned for new messages and for replies in an
//     existing IR thread that do not repeat the IR number;
//   · only messages that belong to a current IR are written;
//   · source JSON is deduped by message id/RFC id and attachments by filename;
//   · the canonical file is rebuilt only for IRs that actually changed.
var EMAIL_SYNC_LAST_PREFIX = 'emailSyncLast:';
var EMAIL_SYNC_OVERLAP_MS = 24 * 60 * 60 * 1000;
var EMAIL_SYNC_INITIAL_DAYS = 7;

function emailSyncLastKey(me) { return EMAIL_SYNC_LAST_PREFIX + emailAccountLabel(me); }

function emailSyncMessageObject(msg, me) {
  var body = '';
  try { body = msg.getPlainBody() || ''; } catch (e) { body = ''; }
  var rfc = '';
  try { rfc = msg.getHeader('Message-ID') || ''; } catch (e) { rfc = ''; }
  var date = msg.getDate();
  return {
    date: Utilities.formatDate(date, 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    dateMs: date.getTime(), messageId: msg.getId(), rfcMessageId: rfc,
    threadId: msg.getThread().getId(), mailbox: me, sourceAccount: me,
    from: msg.getFrom() || '', to: msg.getTo() || '', cc: msg.getCc() || '',
    subject: msg.getSubject() || '', body: body, attachments: []
  };
}

function saveEmailAttachmentsForIR(root, ir, msg) {
  var folder = findOrCreateIRFolder(root, ir);
  try {
    msg.getAttachments().forEach(function (att, idx) {
      if (att.getSize() > 30 * 1024 * 1024) return;
      var nm = cleanFileName(ir + ' - ' + msg.getId() + ' - ' + (idx + 1) + ' - ' + att.getName());
      if (hasFileInFolder(folder, nm) || emailAttachmentAlreadyInFolder(folder, att.getName())) return;
      var blob = att.copyBlob();
      blob.setName(nm);
      folder.createFile(blob);
    });
  } catch (e) { /* attachments are best-effort */ }

  // A LARGE LOG IS USUALLY A DRIVE LINK, NOT AN ATTACHMENT. Gmail's attachment
  // ceiling is 25 MB; an 80 MB DataFlash file is shared as a Drive file or folder
  // and the plain-text body often shows only its NAME. Scan the HTML body too, and
  // copy with makeCopy so the bytes never enter this script.
  try {
    var body = '';
    try { body = String(msg.getBody() || '') + '\n' + String(msg.getPlainBody() || ''); }
    catch (e) { body = ''; }
    body = body.replace(/&amp;/g, '&');
    var fileRe = /https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^"'\s]*?&)?id=)([-\w]{25,})/g;
    var folderRe = /https?:\/\/drive\.google\.com\/(?:drive\/)?(?:u\/\d+\/)?folders\/([-\w]{25,})/g;
    var m;
    fileRe.lastIndex = 0;
    while ((m = fileRe.exec(body))) {
      try {
        var f = DriveApp.getFileById(m[1]);
        var name = f.getName();
        if (!/\.(bin|log|tlog)$/i.test(name)) continue;
        if (hasFileInFolder(folder, name) || emailAttachmentAlreadyInFolder(folder, name)) continue;
        f.makeCopy(uniqueFileName(folder, name), folder);
      } catch (e) { /* one link must not stop the rest */ }
    }
    folderRe.lastIndex = 0;
    while ((m = folderRe.exec(body))) {
      try { copyEmailDriveFolder(folder, DriveApp.getFolderById(m[1]), 0); }
      catch (e) { /* inaccessible folder */ }
    }
  } catch (e) { /* evidence links are best-effort */ }
}

function copyEmailDriveFolder(target, src, depth) {
  if (!src || depth > 2) return;
  listAll(src.getFiles()).forEach(function (f) {
    var name = f.getName();
    if (!/\.(bin|log|tlog)$/i.test(name)) return;
    if (hasFileInFolder(target, name) || emailAttachmentAlreadyInFolder(target, name)) return;
    try { f.makeCopy(uniqueFileName(target, name), target); } catch (e) { /* skip */ }
  });
  listAll(src.getFolders()).forEach(function (sub) {
    copyEmailDriveFolder(target, sub, depth + 1);
  });
}

function syncNewEmailApply() {
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  if (!me) return report('EMAIL SYNC: no running account.');
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL SYNC: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL SYNC: BY_ID_FOLDER_ID is not set.');

  var coverage = readEmailCoverage(root);
  var current = emailCurrentIRs(root, coverage);
  var newSlots = 0;
  Object.keys(current).forEach(function (ir) {
    if (!coverage.irs[ir]) { coverage.irs[ir] = { ir: ir, status: 'not_processed' }; newSlots++; }
  });

  var sourceRoot = emailSourceRoot(root, false);
  var accounts = sourceRoot ? listAll(sourceRoot.getFolders()).map(function (f) { return f.getName(); }) : [];
  var meLabel = emailAccountLabel(me);
  if (!accounts.some(function (a) { return a === me || a === meLabel; })) accounts.push(me);

  var props = PropertiesService.getScriptProperties();
  var lastKey = emailSyncLastKey(me);
  var runStart = Date.now();
  var last = Number(props.getProperty(lastKey) || 0);
  if (!isFinite(last) || last <= 0) last = runStart - (EMAIL_SYNC_INITIAL_DAYS * 24 * 60 * 60 * 1000);
  var afterDate = Utilities.formatDate(new Date(Math.max(0, last - EMAIL_SYNC_OVERLAP_MS)),
                                      'Asia/Kolkata', 'yyyy/MM/dd');
  var query = 'after:' + afterDate + ' -in:chats';

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL SYNC: another run holds the lock.');
  var changed = {}, processed = 0, stopped = false, failed = 0;
  var lastProcessed = last;
  var lines = ['EMAIL SYNC - ' + me, 'New coverage slots: ' + newSlots];
  try {
    var threads = [], start = 0;
    while (start < 500) {
      var batch = GmailApp.search(query, start, 100);
      threads = threads.concat(batch);
      if (batch.length < 100) break;
      start += 100;
    }

    var entries = [];
    threads.forEach(function (thread) {
      var msgs = [];
      try { msgs = thread.getMessages(); } catch (e) { return; }
      var irs = {};
      msgs.forEach(function (m) {
        var text = '';
        try { text = String(m.getSubject() || '') + ' ' + String(m.getPlainBody() || ''); } catch (e) { text = ''; }
        irNumbersInName(text).forEach(function (ir) { if (current[ir]) irs[ir] = true; });
      });
      if (!Object.keys(irs).length) return;
      msgs.forEach(function (m) {
        var t = m.getDate().getTime();
        if (t <= last) return;
        entries.push({ msg: m, irs: Object.keys(irs) });
      });
    });
    entries.sort(function (a, b) { return a.msg.getDate().getTime() - b.msg.getDate().getTime(); });

    var deadline = Date.now() + (4 * 60 * 1000);
    entries.forEach(function (entry) {
      if (Date.now() > deadline) { stopped = true; return; }
      var dateMs = entry.msg.getDate().getTime();
      entry.irs.forEach(function (ir) {
        var m = emailSyncMessageObject(entry.msg, me);
        if (!changed[ir]) changed[ir] = [];
        changed[ir].push(m);
        saveEmailAttachmentsForIR(root, ir, entry.msg);
      });
      lastProcessed = Math.max(lastProcessed, dateMs);
      processed++;
    });

    var review = byIdReviewFolder(root);
    var supersededRoot = getOrCreateSubfolder(review, 'superseded-email');
    Object.keys(changed).sort().forEach(function (ir) {
      try {
        writeEmailSource(root, me, ir, changed[ir]);
        var rec = coverage.irs[ir] || (coverage.irs[ir] = { ir: ir });
        if (!rec.accounts) rec.accounts = {};
        rec.accounts[me] = { syncedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MM-yyyy HH:mm:ss'),
                            found: changed[ir].length };
        mergeOneEmailConversation(root, ir, accounts, coverage, supersededRoot);
      } catch (e) {
        failed++;
        lines.push('  ERROR ' + ir + ': ' + ((e && e.message) || String(e)));
      }
    });
    emailCoverageFile(root, true).setContent(JSON.stringify(coverage, null, 2));
    var nextLast = failed ? last : (stopped ? lastProcessed : (runStart - 60 * 1000));
    props.setProperty(lastKey, String(nextLast));
  } catch (e) {
    lines.push('ERROR: ' + ((e && e.message) || String(e)));
  } finally {
    lock.releaseLock();
  }
  lines.push('Messages: ' + processed + ' · IRs changed: ' + Object.keys(changed).length +
             ' · failed: ' + failed);
  lines.push(stopped ? 'Time budget reached; next run continues from ' + lastProcessed + '.'
                     : 'Sync complete through ' + Utilities.formatDate(new Date(runStart), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss') + '.');
  lines.forEach(function (l) { report(l); });
  return 'Email sync: ' + processed + ' messages, ' + Object.keys(changed).length + ' IRs changed.';
}

function removeDailyEmailSync() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runDailyEmailSync') ScriptApp.deleteTrigger(t);
  });
}

function installDailyEmailSync() {
  removeDailyEmailSync();
  ScriptApp.newTrigger('runDailyEmailSync').timeBased().atHour(2).nearMinute(30).everyDays(1).create();
  return report('Daily email sync installed at 02:30. Run it once now, then it will continue by itself.');
}

function runDailyEmailSync() { return syncNewEmailApply(); }
function removeEmailSearchAutoRun() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runEmailSearchAuto') ScriptApp.deleteTrigger(t);
  });
}

// The merge has its own every-minute chain, the same idea as the email backfill:
// a 4-minute batch leaves the trigger in place, and the last batch removes it.
// `runEmailMergeAuto` is the old 5-minute trigger and is migrated away here.
var EMAIL_MERGE_TRIGGER = 'continueEmailMerge';

function emailMergeTriggerCount() {
  var found = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === EMAIL_MERGE_TRIGGER) found++;
    });
  } catch (e) { /* no trigger access */ }
  return found;
}

function removeEmailMergeTriggers() {
  var removed = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      var h = t.getHandlerFunction();
      if (h === EMAIL_MERGE_TRIGGER || h === 'runEmailMergeAuto') {
        ScriptApp.deleteTrigger(t);
        removed++;
      }
    });
  } catch (e) { /* no trigger access; the chain simply stops */ }
  return removed;
}

function ensureEmailMergeTrigger() {
  removeEmailMergeAutoRun();
  if (emailMergeTriggerCount()) return true;
  try {
    ScriptApp.newTrigger(EMAIL_MERGE_TRIGGER).timeBased().everyMinutes(1).create();
    return true;
  } catch (e) {
    report('EMAIL MERGE: could not install the every-minute trigger: ' +
           ((e && e.message) || String(e)) + '\nRun mergeEmailConversationsApply() again to resume.');
    return false;
  }
}

function removeEmailMergeAutoRun() {
  removeEmailMergeTriggers();
}

function startEmailMergeApply() {
  PropertiesService.getScriptProperties().deleteProperty('EMAIL_MERGE_DONE');
  removeEmailMergeTriggers();
  ensureEmailMergeTrigger();
  return mergeEmailConversationsApply();
}

function continueEmailMerge() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('EMAIL_MERGE_DONE') === '1') {
    removeEmailMergeTriggers();
    return report('EMAIL MERGE: complete; the every-minute trigger has been removed.');
  }
  return mergeEmailConversationsApply();
}

function showEmailMergeProgress() {
  var props = PropertiesService.getScriptProperties();
  var irs = [];
  try { irs = emailBackfillIRList(); } catch (e) { irs = []; }
  var total = irs.length;
  var cursor = parseInt(props.getProperty('EMAIL_MERGE_CURSOR') || '0', 10) || 0;
  if (cursor > total) cursor = total;
  var done = props.getProperty('EMAIL_MERGE_DONE') === '1';
  var processed = done ? total : cursor;
  var lines = ['EMAIL MERGE PROGRESS',
               'Total IRs: ' + total,
               'Processed: ' + processed + ' of ' + total + ' · left: ' + (total - processed) +
               (done ? ' · COMPLETE' : ''),
               'Next: ' + (done || processed >= total ? 'none' : irs[processed]),
               'Every-minute trigger: ' + (emailMergeTriggerCount() ? 'installed' : 'none')];
  lines.forEach(function (l) { report(l); });
  return 'Email merge: ' + (done ? 'complete' : processed + ' of ' + total + ', next ' + (irs[processed] || 'none'));
}

function installEmailSearchAutoRun() {
  removeEmailSearchAutoRun();
  var key = 'EMAIL_SEARCH_DONE_' + emailAccountLabel(Session.getEffectiveUser().getEmail() || '');
  if (PropertiesService.getScriptProperties().getProperty(key) === '1') {
    return report('Email search is already complete for this mailbox; no trigger installed.');
  }
  ScriptApp.newTrigger('runEmailSearchAuto').timeBased().everyMinutes(5).create();
  return report('Email search auto-run installed: every 5 minutes. Remove with removeEmailSearchAutoRun().');
}

function installEmailMergeAutoRun() {
  removeEmailMergeTriggers();
  if (PropertiesService.getScriptProperties().getProperty('EMAIL_MERGE_DONE') === '1') {
    return report('Email merge is already complete; no trigger installed.');
  }
  ensureEmailMergeTrigger();
  return report('Email merge auto-run installed: every minute. Remove with removeEmailMergeAutoRun().');
}

function runEmailSearchAuto() {
  var me = Session.getEffectiveUser().getEmail() || '';
  var key = 'EMAIL_SEARCH_DONE_' + emailAccountLabel(me);
  if (PropertiesService.getScriptProperties().getProperty(key) === '1') {
    removeEmailSearchAutoRun();
    return;
  }
  try { searchEmailSourceForIRApply(); } catch (e) { /* leave trigger for the next run */ }
  if (PropertiesService.getScriptProperties().getProperty(key) === '1') removeEmailSearchAutoRun();
}

function runEmailMergeAuto() {
  if (PropertiesService.getScriptProperties().getProperty('EMAIL_MERGE_DONE') === '1') {
    removeEmailMergeAutoRun();
    return;
  }
  try { mergeEmailConversationsApply(); } catch (e) { /* leave trigger for the next run */ }
  if (PropertiesService.getScriptProperties().getProperty('EMAIL_MERGE_DONE') === '1') removeEmailMergeAutoRun();
}
function mailboxIsForCurrent(mailbox, email) {
  var mb = String(mailbox == null ? '' : mailbox).trim().toLowerCase();
  var me = String(email == null ? '' : email).trim().toLowerCase();
  if (!mb || !me) return true;
  if (mb.indexOf('@') > -1) return mb === me;
  var local = me.split('@')[0];
  return mb.indexOf(local) > -1 || local.indexOf(mb) > -1;
}

// Full bodies, from Gmail. GmailApp only reads the mailbox of the account that
// runs this, so the file is per mailbox: one account writes its own file, the
// other mailbox's file is written when the other account runs it. Messages that
// cannot be read are skipped, never replaced with a preview pretending to be full.
function syncEmailFullConversationsApply() {
  var got = null;
  try { got = emailIndexRowsForEvidence(); }
  catch (e) { return report('EMAIL FULL TEXT: could not read Email_Index: ' + ((e && e.message) || String(e))); }
  if (!got) return report('EMAIL FULL TEXT: Email_Index tab not found.');
  if (!got.rows.length) return report('EMAIL FULL TEXT: Email_Index has no usable rows.');

  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL FULL TEXT: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL FULL TEXT: BY_ID_FOLDER_ID is not set.');

  var groups = {};
  got.rows.forEach(function (m) {
    if (!m.messageId) return;
    if (!mailboxIsForCurrent(m.mailbox, me)) return;
    var label = cleanFileName(m.mailbox || 'unknown').replace(/@/g, '_at_');
    var key = m.ir + '|' + label;
    if (!groups[key]) groups[key] = { ir: m.ir, label: label, messages: [] };
    groups[key].messages.push(m);
  });
  var keys = Object.keys(groups).sort();

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMAIL FULL TEXT: another run holds the lock.');
  var created = 0, updated = 0, denied = 0, failed = 0, bodies = 0;
  var lines = ['EMAIL FULL TEXT - Gmail read, per mailbox', 'Account: ' + (me || '(unknown)'),
               'IR/mailbox groups: ' + keys.length];
  try {
    keys.forEach(function (key) {
      var g = groups[key];
      var out = [
        'I-PASSBOOK full email conversation',
        'IR: ' + g.ir,
        'Mailbox: ' + g.label,
        'Generated: ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
        'Order: oldest first, as stored by the crawl',
        '============================================================'
      ];
      var groupBodies = 0;
      g.messages.forEach(function (m) {
        var msg = null;
        try { msg = GmailApp.getMessageById(m.messageId); }
        catch (e) { denied++; return; }
        var body = '';
        try { body = msg.getPlainBody() || ''; }
        catch (e) { body = ''; }
        if (!body) body = '(no plain-text body returned by Gmail)';
        bodies++;
        groupBodies++;
        out.push('');
        out.push((m.date || '(no date)') + ' | ' + (m.direction || '') + ' | ' + (m.mailbox || ''));
        out.push('From: ' + (m.from || ''));
        out.push('To: ' + (m.to || ''));
        out.push('Subject: ' + (m.subject || ''));
        out.push('Message-Id: ' + m.messageId);
        out.push('Body:');
        out.push(String(body).slice(0, 120000));
        out.push('------------------------------------------------------------');
      });
      if (!groupBodies) return;
      var content = out.join('\n');
      var folder = null;
      try { folder = findOrCreateIRFolder(root, g.ir); }
      catch (e) { failed++; return; }
      var name = g.ir + ' - Email Conversation - Full - ' + g.label + '.txt';
      try {
        var it = folder.getFilesByName(name);
        if (it.hasNext()) { it.next().setContent(content); updated++; }
        else { folder.createFile(name, content, MimeType.PLAIN_TEXT); created++; }
      } catch (e) { failed++; }
    });
  } finally {
    lock.releaseLock();
  }

  lines.push('Bodies read: ' + bodies + ' · files created: ' + created + ' · updated: ' + updated +
             ' · denied: ' + denied + ' · failed: ' + failed);
  lines.push('Run this again as the other mailbox account to create that mailbox file.');
  lines.forEach(function (l) { report(l); });
  return 'Full email text: ' + created + ' created, ' + updated + ' updated, ' + denied + ' denied.';
}

// The row-per-message file above can only include messages the crawl indexed.
// This pass follows the Thread_Id instead and asks Gmail for EVERY message in
// the thread, so a thread with 15 messages produces 15 bodies even when the
// index carried only the first one.
function gmailThreadId(value) {
  var s = String(value == null ? '' : value).trim();
  var m = /thread-[fu]:(\d+)/i.exec(s);
  return m ? m[1] : s;
}

function testEmailThreadAccess() {
  var got = null;
  try { got = emailIndexRowsForEvidence(); }
  catch (e) { return report('THREAD CHECK: could not read Email_Index: ' + ((e && e.message) || String(e))); }
  if (!got) return report('THREAD CHECK: Email_Index tab not found.');
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  var rows = got.rows.filter(function (m) {
    return !!m.messageId && mailboxIsForCurrent(m.mailbox, me);
  });
  if (!rows.length) rows = got.rows.filter(function (m) { return !!m.messageId; }).slice(0, 5);
  rows = rows.slice(0, 5);
  var lines = ['THREAD ACCESS CHECK - read-only', 'Account: ' + (me || '(unknown)'),
               'Sample rows: ' + rows.length];
  rows.forEach(function (m) {
    var raw = String(m.threadId == null ? '' : m.threadId);
    var stripped = gmailThreadId(raw);
    var tries = [];
    [raw, stripped].forEach(function (v) {
      if (!v || tries.some(function (t) { return t.id === v; })) return;
      try {
        var th = GmailApp.getThreadById(v);
        tries.push({ id: v, ok: true, count: th.getMessageCount(), got: th.getMessages().length });
      } catch (e) { tries.push({ id: v, ok: false, error: (e && e.message) || String(e) }); }
    });
    try {
      var msg = GmailApp.getMessageById(m.messageId);
      var th2 = msg.getThread();
      tries.push({ id: 'message.getThread', ok: true, threadId: th2.getId(),
                   count: th2.getMessageCount(), got: th2.getMessages().length });
    } catch (e) {
      tries.push({ id: 'message.getThread', ok: false, error: (e && e.message) || String(e) });
    }
    lines.push('  ' + m.ir + ' | ' + (m.date || '') + ' | ' + (m.subject || '') +
               ' | message=' + m.messageId);
    lines.push('    raw=' + raw + ' stripped=' + stripped);
    tries.forEach(function (t) {
      lines.push('    ' + (t.ok ? 'OK ' : 'FAIL ') + t.id +
                 (t.ok ? ' count=' + t.count + ' got=' + t.got + (t.threadId ? ' thread=' + t.threadId : '') : ' ' + t.error));
    });
  });
  lines.forEach(function (l) { report(l); });
  return 'Thread access check: ' + rows.length + ' sampled.';
}

var EMAIL_THREAD_CURSOR_PROPERTY = 'EMAIL_THREAD_CURSOR';
var EMAIL_THREAD_DONE_PROPERTY = 'EMAIL_THREAD_DONE';
var EMAIL_THREAD_BATCH = 50;

function syncEmailThreadConversationsApply() { return syncEmailThreadConversationsCore(30000); }

function syncEmailThreadConversationsCore(lockWaitMs) {
  var got = null;
  try { got = emailIndexRowsForEvidence(); }
  catch (e) { return report('EMAIL THREADS: could not read Email_Index: ' + ((e && e.message) || String(e))); }
  if (!got) return report('EMAIL THREADS: Email_Index tab not found.');
  if (!got.rows.length) return report('EMAIL THREADS: Email_Index has no usable rows.');

  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL THREADS: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL THREADS: BY_ID_FOLDER_ID is not set.');

  var groups = {};
  got.rows.forEach(function (m) {
    if (!mailboxIsForCurrent(m.mailbox, me)) return;
    var label = cleanFileName(m.mailbox || 'unknown').replace(/@/g, '_at_');
    var key = m.ir + '|' + label;
    if (!groups[key]) groups[key] = { ir: m.ir, label: label, threads: [], messages: [] };
    var g = groups[key];
    var tid = gmailThreadId(m.threadId);
    if (tid && g.threads.indexOf(tid) < 0) g.threads.push(tid);
    if (m.messageId && g.messages.indexOf(m.messageId) < 0) g.messages.push(m.messageId);
  });
  var keys = Object.keys(groups).sort();
  var props = PropertiesService.getScriptProperties();
  var cursorKey = EMAIL_THREAD_CURSOR_PROPERTY + ':' + (me || 'unknown');
  var doneKey = EMAIL_THREAD_DONE_PROPERTY + ':' + (me || 'unknown');
  var fingerprint = got.rows.length + ':' + (got.rows.length ? got.rows[got.rows.length - 1].messageId : '');
  if (!props.getProperty(cursorKey) && props.getProperty(doneKey) === fingerprint) {
    return report('EMAIL THREADS: already complete for this mailbox; no new Email_Index rows.');
  }
  var start = parseInt(props.getProperty(cursorKey) || '0', 10);
  if (!(start >= 0) || start >= keys.length) start = 0;
  var end = Math.min(keys.length, start + EMAIL_THREAD_BATCH);

  var lock = LockService.getScriptLock();
  var wait = typeof lockWaitMs === 'number' ? lockWaitMs : 30000;
  if (!lock.tryLock(wait)) return report('EMAIL THREADS: another run holds the lock.');
  var created = 0, updated = 0, denied = 0, failed = 0, bodies = 0, threadCount = 0;
  var lines = ['EMAIL COMPLETE THREADS - Gmail read, per mailbox', 'Account: ' + (me || '(unknown)'),
               'IR/mailbox groups ' + (start + 1) + '-' + end + ' of ' + keys.length];
  try {
    for (var ki = start; ki < end; ki++) {
      var key = keys[ki];
      var g = groups[key];
      var seen = {}, messages = [];
      g.threads.forEach(function (tid) {
        var thread = null;
        try { thread = GmailApp.getThreadById(tid); }
        catch (e) { denied++; return; }
        if (!thread) { denied++; return; }
        threadCount++;
        try {
          thread.getMessages().forEach(function (msg) {
            var id = msg.getId();
            if (!seen[id]) { seen[id] = true; messages.push(msg); }
          });
        } catch (e) { denied++; }
      });
      g.messages.forEach(function (mid) {
        if (seen[mid]) return;
        try {
          var msg = GmailApp.getMessageById(mid);
          if (msg) { seen[mid] = true; messages.push(msg); }
        } catch (e) { denied++; }
      });
      if (!messages.length) continue;
      messages.sort(function (a, b) { return a.getDate().getTime() - b.getDate().getTime(); });

      var out = [
        'I-PASSBOOK complete email thread',
        'IR: ' + g.ir,
        'Mailbox: ' + g.label,
        'Generated: ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
        'Source: Gmail threads referenced by Email_Index; all messages in each thread',
        'Messages: ' + messages.length,
        '============================================================'
      ];
      messages.forEach(function (msg) {
        var body = '';
        try { body = msg.getPlainBody() || ''; } catch (e) { body = ''; }
        if (!body) body = '(no plain-text body returned by Gmail)';
        bodies++;
        out.push('');
        out.push(Utilities.formatDate(msg.getDate(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss') + ' | ' + msg.getId());
        out.push('From: ' + (msg.getFrom() || ''));
        out.push('To: ' + (msg.getTo() || ''));
        out.push('Subject: ' + (msg.getSubject() || ''));
        out.push('Body:');
        out.push(String(body).slice(0, 120000));
        out.push('------------------------------------------------------------');
      });

      var folder = null;
      try { folder = findOrCreateIRFolder(root, g.ir); }
      catch (e) { failed++; continue; }
      var name = g.ir + ' - Email Conversation - Complete - ' + g.label + '.txt';
      try {
        var it = folder.getFilesByName(name);
        if (it.hasNext()) {
          var existing = it.next();
          var oldText = '';
          try { oldText = existing.getBlob().getDataAsString(); } catch (err) { oldText = ''; }
          var oldCount = 0;
          var countMatch = /Messages:\s*(\d+)/.exec(oldText);
          if (countMatch) oldCount = parseInt(countMatch[1], 10);
          if (oldCount && messages.length < oldCount) {
            var partialName = name.replace(/\.txt$/, ' - Partial.txt');
            var pit = folder.getFilesByName(partialName);
            if (pit.hasNext()) pit.next().setContent(out.join('\n'));
            else folder.createFile(partialName, out.join('\n'), MimeType.PLAIN_TEXT);
            failed++;
            report('EMAIL THREADS: ' + g.ir + ' would shrink from ' + oldCount +
                   ' to ' + messages.length + '; kept Complete and wrote Partial.');
          } else {
            existing.setContent(out.join('\n'));
            updated++;
          }
        } else { folder.createFile(name, out.join('\n'), MimeType.PLAIN_TEXT); created++; }
      } catch (e) { failed++; }
    }
    if (end < keys.length) props.setProperty(cursorKey, String(end));
    else { props.deleteProperty(cursorKey); props.setProperty(doneKey, fingerprint); }
  } finally {
    lock.releaseLock();
  }

  lines.push('Threads read: ' + threadCount + ' A� bodies: ' + bodies +
             ' A� created: ' + created + ' A� updated: ' + updated +
             ' A� denied: ' + denied + ' A� failed: ' + failed);
  if (end < keys.length) lines.push('Batch complete. Run again for the next ' + EMAIL_THREAD_BATCH + ' groups.');
  else lines.push('All threads complete for this mailbox.');
  lines.push('Run this again under the other mailbox to make its complete file too.');
  lines.forEach(function (l) { report(l); });
  return 'Complete email threads: ' + created + ' created, ' + updated + ' updated.';
}

function resetEmailThreadCursor() {
  try {
    var props = PropertiesService.getScriptProperties();
    props.getKeys().forEach(function (k) {
      if (k.indexOf(EMAIL_THREAD_CURSOR_PROPERTY) === 0 || k.indexOf(EMAIL_THREAD_DONE_PROPERTY) === 0) props.deleteProperty(k);
    });
  } catch (e) { /* nothing to reset */ }
  return report('Email thread cursors reset. Each mailbox starts at group 1.');
}

function removeEmailThreadAutoRun() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'autoSyncEmailThreads') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  return report('Automatic complete-thread runs removed: ' + removed + '.');
}

function installEmailThreadAutoRun() {
  removeEmailThreadAutoRun();
  ScriptApp.newTrigger('autoSyncEmailThreads')
    .timeBased().everyMinutes(10).create();
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  return report('Automatic complete-thread runs installed for ' + (me || 'this account') +
                '.\nIt runs every 10 minutes and stops itself when this mailbox is complete.' +
                '\nInstall it once under the other mailbox account too.');
}

function autoSyncEmailThreads() {
  syncEmailThreadConversationsCore(0);
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  var key = EMAIL_THREAD_CURSOR_PROPERTY + ':' + (me || 'unknown');
  var pending = '';
  try { pending = PropertiesService.getScriptProperties().getProperty(key) || ''; }
  catch (e) { pending = ''; }
  if (!pending) removeEmailThreadAutoRun();
}

function emailDailyHasPending() {
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || 'unknown'; } catch (e) { me = 'unknown'; }
  var props = PropertiesService.getScriptProperties();
  var t = props.getProperty(EMAIL_THREAD_CURSOR_PROPERTY + ':' + me);
  var a = props.getProperty(EMAIL_ATTACH_CURSOR_PROPERTY + ':all:' + me);
  return !!(t || a);
}

function removeDailyEmailIngest() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runDailyEmailIngest') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  return report('Daily email ingest triggers removed: ' + removed + '.');
}

function installDailyEmailIngest() {
  removeDailyEmailIngest();
  removeEmailAttachmentAutoRun();
  removeEmailThreadAutoRun();
  ScriptApp.newTrigger('runDailyEmailIngest')
    .timeBased().atHour(2).nearMinute(30).everyDays(1).create();
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  return report('Daily email ingest installed for ' + (me || 'this account') +
                '.\nRuns about 02:30 daily, processes full threads and attachments, and keeps its progress.' +
                '\nInstall it once under the other mailbox account too.');
}

function runDailyEmailIngest() {
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  var started = Date.now();
  var rounds = 0;
  report('DAILY EMAIL INGEST - ' + (me || 'unknown account'));
  // New mail first: this is the pass that follows Drive FILE/FOLDER links and
  // saves attachments. The thread/attachment passes below are for the historical
  // crawl and run in batches.
  try { syncNewEmailApply(); } catch (e) { report('DAILY EMAIL INGEST: recent-mail pass failed: ' + ((e && e.message) || String(e))); }
  // 20 rounds x (50 thread groups + 250 attachment rows) fits comfortably in
  // one daily window and resumes from the cursors if it does not.
  while (Date.now() - started < 20 * 60 * 1000 && rounds < 20) {
    syncEmailThreadConversationsCore(0);
    importEmailAttachmentsCore(true, 0);
    rounds++;
    if (!emailDailyHasPending()) break;
  }
  report('Daily email ingest finished for now. Rounds: ' + rounds +
         ' · pending: ' + (emailDailyHasPending() ? 'yes' : 'no'));
}

// Email attachments. This is the ONE Gmail read in the backend, and it is
// editor-run only. Gmail scope is required; the account running it must be able
// to read that message, so a customer.relations message may be denied unless the
// account has delegated access. Batched by Script Property cursor so a run limit
// does not lose progress; rerun until the log says "complete".
var EMAIL_ATTACH_CURSOR_PROPERTY = 'EMAIL_ATTACH_CURSOR';
var EMAIL_ATTACH_BATCH = 250;

function resetEmailAttachmentCursor() {
  try {
    var props = PropertiesService.getScriptProperties();
    props.getKeys().forEach(function (k) {
      if (k.indexOf(EMAIL_ATTACH_CURSOR_PROPERTY) === 0) props.deleteProperty(k);
    });
  } catch (e) { /* nothing to reset */ }
  return report('Email attachment cursors reset. Each mailbox starts at row 1.');
}

function importEmailAttachmentsApply() { return importEmailAttachmentsCore(false); }

// The safe/no-trust mode: ignore the Mailbox column and attempt EVERY row with
// the account that is running. Attachments the account can open are saved; the
// rest are counted as denied. Run it under each mailbox account.
function importEmailAttachmentsAllApply() { return importEmailAttachmentsCore(true); }

function importEmailAttachmentsCore(ignoreMailbox, lockWaitMs) {
  var got = null;
  try { got = emailIndexRowsForEvidence(); }
  catch (e) { return report('EMAIL ATTACHMENTS: could not read Email_Index: ' + ((e && e.message) || String(e))); }
  if (!got) return report('EMAIL ATTACHMENTS: Email_Index tab not found.');
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  var rows = got.rows.filter(function (m) {
    return !!m.messageId && (ignoreMailbox || mailboxIsForCurrent(m.mailbox, me));
  });
  if (!rows.length) return report('EMAIL ATTACHMENTS: no messages in Email_Index belong to ' +
                                  (me || 'this account') + '. Run this as the other mailbox account.');

  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL ATTACHMENTS: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL ATTACHMENTS: BY_ID_FOLDER_ID is not set.');

  var props = PropertiesService.getScriptProperties();
  var cursorKey = EMAIL_ATTACH_CURSOR_PROPERTY + ':' + (ignoreMailbox ? 'all:' : '') + (me || 'unknown');
  var start = parseInt(props.getProperty(cursorKey) || '0', 10);
  if (!(start >= 0) || start >= rows.length) start = 0;
  var end = Math.min(rows.length, start + EMAIL_ATTACH_BATCH);

  var lock = LockService.getScriptLock();
  var wait = typeof lockWaitMs === 'number' ? lockWaitMs : 30000;
  if (!lock.tryLock(wait)) return report('EMAIL ATTACHMENTS: another run holds the lock.');
  var saved = 0, skipped = 0, denied = 0, errors = 0, seen = {};
  var lines = ['EMAIL ATTACHMENTS - Gmail read, editor-run',
               'Mode: ' + (ignoreMailbox ? 'ALL rows, ignore Mailbox column' : 'this mailbox only'),
               'Account: ' + (me || '(unknown)'),
               'Rows ' + (start + 1) + '-' + end + ' of ' + rows.length];
  try {
    for (var i = start; i < end; i++) {
      var m = rows[i];
      if (seen[m.messageId]) continue;
      seen[m.messageId] = true;
      var folder = null;
      try { folder = findOrCreateIRFolder(root, m.ir); }
      catch (e) { errors++; continue; }
      var message = null;
      try { message = GmailApp.getMessageById(m.messageId); }
      catch (e) {
        denied++;
        if (denied <= 10) lines.push('  ' + m.ir + ' / ' + m.messageId + ' denied: ' + ((e && e.message) || String(e)));
        continue;
      }
      var attachments = [];
      try { attachments = message.getAttachments(); }
      catch (e) { errors++; continue; }
      attachments.forEach(function (att, idx) {
        try {
          if (att.getSize() > 30 * 1024 * 1024) { skipped++; return; }
          var oldName = cleanFileName(m.ir + ' - ' + m.messageId + ' - ' + att.getName());
          if (hasFileInFolder(folder, oldName)) { skipped++; return; }
          var name = idx === 0 ? oldName
            : cleanFileName(m.ir + ' - ' + m.messageId + ' - ' + (idx + 1) + ' - ' + att.getName());
          if (hasFileInFolder(folder, name)) { skipped++; return; }
          var blob = att.copyBlob();
          blob.setName(name);
          folder.createFile(blob);
          saved++;
        } catch (e) {
          errors++;
          if (errors <= 10) lines.push('  ' + m.ir + ' attachment failed: ' + ((e && e.message) || String(e)));
        }
      });
    }
    if (end < rows.length) props.setProperty(cursorKey, String(end));
    else props.deleteProperty(cursorKey);
  } finally {
    lock.releaseLock();
  }
  lines.push('Saved: ' + saved + ' · skipped: ' + skipped + ' · denied: ' + denied + ' · failed: ' + errors);
  if (end < rows.length) {
    lines.push('Batch complete. Run importEmailAttachmentsApply() again for the next ' +
               EMAIL_ATTACH_BATCH + ' rows.');
  } else {
    lines.push('Import complete.');
  }
  if (denied) {
    lines.push(ignoreMailbox
      ? 'Denied messages are not readable by this account. Run this all-rows mode under the other mailbox account.'
      : 'Some messages were denied. Grant this account access to that mailbox, run resetEmailAttachmentCursor(), then rerun.');
  }
  lines.forEach(function (l) { report(l); });
  return 'Email attachments: ' + saved + ' saved, ' + skipped + ' skipped, ' + denied + ' denied.';
}

// Automatic attachment runs. Install this under EACH mailbox account; the trigger
// runs as that account, so it reads that mailbox. The trigger removes itself when
// that account's all-rows cursor disappears (Import complete).
// ── ONE IR'S EMAIL EVIDENCE, ON DEMAND ───────────────────────────────────────
// The owner, 2026-12-03: IR514's acknowledgement names three .bin files from the
// email chain, but none of them is in By ID/IR514, so the analyser cannot see them.
// The daily sync only walks messages AFTER its cursor and the attachment importer
// only walks Email_Index rows; a reply that arrived between those two windows, or
// an attachment over the old 20 MB cap, can sit in Gmail unseen for ever.
//
// This is the targeted lever. It searches the running mailbox for the IR number,
// then reads attachments and Drive links from THOSE THREADS — not only from the
// message that names the IR, because a reply often carries the logs and no text.
// It only ever COPIES into By ID/IRxxx; it never moves or deletes a mail or a file.
//
// Run it under each mailbox account. `apply` false is the dry run.
function auditEmailEvidenceForIR(irNumber) { return importEmailEvidenceForIRCore(irNumber, false); }
function importEmailEvidenceForIRApply(irNumber) { return importEmailEvidenceForIRCore(irNumber, true); }

function importEmailEvidenceForIRCore(irNumber, apply, quiet) {
  var ir = normalizeIRNumber(irNumber);
  if (!ir) {
    var why = 'EMAIL EVIDENCE: which IR? Expected the form IR514.';
    return quiet ? { ir: '', error: why } : report(why);
  }
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('EMAIL EVIDENCE: could not open By ID: ' + ((e && e.message) || String(e))); }
  if (!root) return report('EMAIL EVIDENCE: BY_ID_FOLDER_ID is not set.');

  var folder = null;
  var it = root.getFoldersByName(ir);
  if (it.hasNext()) folder = it.next();
  else if (apply) folder = root.createFolder(ir);
  if (!folder && !apply) {
    var noFolder = 'EMAIL EVIDENCE: ' + ir + ' has no folder yet. Run the apply step.';
    return quiet ? { ir: ir, error: noFolder, saved: 0, skipped: 0, tooBig: 0, denied: 0 } : report(noFolder);
  }

  var digits = ir.replace(/^IR0*/, 'IR');
  var queries = ['"' + ir + '"', '"' + digits + '"', '"IR ' + digits.replace(/^IR/, '') + '"'];
  var threads = [], seenThreads = {};
  queries.forEach(function (q) {
    try {
      GmailApp.search(q, 0, 50).forEach(function (t) {
        var id = t.getId();
        if (seenThreads[id]) return;
        seenThreads[id] = true;
        threads.push(t);
      });
    } catch (e) { /* one bad query must not stop the others */ }
  });

  var lines = ['EMAIL EVIDENCE — ' + ir, 'Account: ' + (me || '(unknown)'),
               'Mode: ' + (apply ? 'APPLY' : 'DRY RUN'),
               'Threads found: ' + threads.length];
  var saved = 0, skipped = 0, denied = 0, tooBig = 0, seenFiles = {};
  var conversation = [];
  var conversationUpdated = false;

  function saveBlob(name, blob, where) {
    if (!/\.(bin|log|tlog)$/i.test(name)) return;
    var key = String(name).toLowerCase();
    if (seenFiles[key]) { skipped++; return; }
    seenFiles[key] = true;
    if (hasFileInFolder(folder, name) || emailAttachmentAlreadyInFolder(folder, name)) {
      skipped++;
      lines.push('  already there: ' + name);
      return;
    }
    if (!apply) {
      saved++;
      lines.push('  WOULD SAVE: ' + name + ' (' + Math.round(blob.getBytes().length / 1024) + ' KB) from ' + where);
      return;
    }
    try {
      var finalName = uniqueFileName(folder, name);
      blob.setName(finalName);
      folder.createFile(blob);
      saved++;
      lines.push('  saved: ' + finalName + ' from ' + where);
    } catch (e) {
      denied++;
      lines.push('  DENIED: ' + name + ' - ' + ((e && e.message) || String(e)));
    }
  }

  function saveDriveFile(file, where) {
    var name = file.getName();
    if (!/\.(bin|log|tlog)$/i.test(name)) return;
    var key = String(name).toLowerCase();
    if (seenFiles[key]) { skipped++; return; }
    seenFiles[key] = true;
    if (hasFileInFolder(folder, name) || emailAttachmentAlreadyInFolder(folder, name)) {
      skipped++;
      lines.push('  already there: ' + name);
      return;
    }
    var size = file.getSize ? file.getSize() : 0;
    if (!apply) {
      saved++;
      lines.push('  WOULD SAVE: ' + name + ' (' + Math.round(size / 1024 / 1024) + ' MB) from ' + where);
      return;
    }
    try {
      // makeCopy is a SERVER-SIDE copy. It never pulls the bytes into this script,
      // which is the only way an 80 MB log can be brought in without hitting the
      // execution memory limit. The original Drive file is left where it is.
      file.makeCopy(uniqueFileName(folder, name), folder);
      saved++;
      lines.push('  saved: ' + name + ' (' + Math.round(size / 1024 / 1024) + ' MB) from ' + where);
    } catch (e) {
      denied++;
      lines.push('  DENIED: ' + name + ' - ' + ((e && e.message) || String(e)));
    }
  }

  // A customer often shares one FOLDER containing several logs. Walk it (two
  // levels is enough for the date/serial subfolders people use) and copy each log.
  function saveDriveFolder(driveFolder, where, depth) {
    if (!driveFolder || depth > 2) return;
    listAll(driveFolder.getFiles()).forEach(function (f) { saveDriveFile(f, where); });
    listAll(driveFolder.getFolders()).forEach(function (sub) {
      saveDriveFolder(sub, where + '/' + sub.getName(), depth + 1);
    });
  }

  threads.forEach(function (thread) {
    var msgs = [];
    try { msgs = thread.getMessages(); } catch (e) { denied++; return; }
    var threadText = msgs.map(function (m) {
      try {
        return String(m.getSubject() || '') + ' ' + String(m.getPlainBody() || '') + ' ' + String(m.getBody() || '');
      } catch (e) { return ''; }
    }).join(' ');
    if (irNumbersInName(threadText).indexOf(ir) < 0) return;

    msgs.forEach(function (msg) {
      try { conversation.push(emailSyncMessageObject(msg, me)); } catch (e) { /* one unreadable message */ }
      var label = '';
      try { label = String(msg.getSubject() || '') + ' · ' + msg.getDate().toISOString().slice(0, 10); }
      catch (e) { label = 'message'; }
      var atts = [];
      try { atts = msg.getAttachments(); } catch (e) { denied++; atts = []; }
      atts.forEach(function (att) {
        var size = att.getSize ? att.getSize() : 0;
        if (size > 30 * 1024 * 1024) {
          tooBig++;
          lines.push('  TOO BIG (' + Math.round(size / 1024 / 1024) + ' MB): ' + att.getName());
          return;
        }
        saveBlob(att.getName(), att.copyBlob(), label);
      });

      // The customer usually shares a large log as a DRIVE FILE or a DRIVE FOLDER
      // link, not as an attachment; an 80 MB file cannot be a Gmail attachment.
      // Gmail's rendered HTML is where the link lives, while getPlainBody() often
      // keeps only the filename — so scan BOTH. `&amp;` is decoded first because
      // the href in the HTML carries `&amp;`.
      var body = '';
      try { body = String(msg.getBody() || '') + '\n' + String(msg.getPlainBody() || ''); }
      catch (e) { body = ''; }
      body = body.replace(/&amp;/g, '&');
      var fileRe = /https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^"'\s]*?&)?id=)([-\w]{25,})/g;
      var folderRe = /https?:\/\/drive\.google\.com\/(?:drive\/)?(?:u\/\d+\/)?folders\/([-\w]{25,})/g;
      var m;
      fileRe.lastIndex = 0;
      while ((m = fileRe.exec(body))) {
        var file = null;
        try { file = DriveApp.getFileById(m[1]); } catch (e) { file = null; }
        if (!file) { denied++; lines.push('  FILE LINK NOT ACCESSIBLE: ' + m[1]); continue; }
        saveDriveFile(file, 'Drive file · ' + label);
      }
      folderRe.lastIndex = 0;
      while ((m = folderRe.exec(body))) {
        var shared = null;
        try { shared = DriveApp.getFolderById(m[1]); } catch (e) { shared = null; }
        if (!shared) { denied++; lines.push('  FOLDER LINK NOT ACCESSIBLE: ' + m[1]); continue; }
        saveDriveFolder(shared, 'Drive folder "' + shared.getName() + '" · ' + label, 0);
      }
    });
  });

  // The thread also carries the IR's correspondence. Write it through the SAME
  // source/merge path the daily sync uses, so a targeted repair creates the
  // `IRxxx - Email Conversation.txt` instead of leaving the folder with evidence
  // and no conversation.
  if (apply && conversation.length) {
    try {
      writeEmailSource(root, me, ir, conversation);
      var cov = readEmailCoverage(root);
      var supersededRoot = getOrCreateSubfolder(byIdReviewFolder(root), 'superseded-email');
      // Merge EVERY account's source, not just the one running now. Otherwise the
      // second mailbox's run would rebuild the canonical file from its own source
      // alone and drop the first mailbox's messages.
      var sourceRoot = emailSourceRoot(root, false);
      var accounts = sourceRoot
        ? listAll(sourceRoot.getFolders()).map(function (f) { return f.getName(); })
        : [];
      if (accounts.indexOf(me) < 0) accounts.push(me);
      mergeOneEmailConversation(root, ir, accounts, cov, supersededRoot);
      emailCoverageFile(root, true).setContent(JSON.stringify(cov, null, 2));
      conversationUpdated = true;
    } catch (e) {
      lines.push('  conversation could not be written: ' + ((e && e.message) || String(e)));
    }
  }

  lines.push('Saved: ' + saved + ' · already there: ' + skipped +
             ' · too big: ' + tooBig + ' · denied/not found: ' + denied +
             (apply ? ' · conversation: ' + (conversationUpdated ? 'updated' : 'not found') : ''));
  if (!apply) lines.push('Dry run only. Run importEmailEvidenceForIRApply(\'' + ir + '\') to copy.');
  if (!saved && !apply) lines.push('If nothing was found here, run this under the other mailbox account; then try importFormResponseEvidenceApply() for evidence filed with the form.');
  if (quiet) {
    return { ir: ir, saved: saved, skipped: skipped, tooBig: tooBig, denied: denied,
             threads: threads.length, lines: lines };
  }
  lines.forEach(function (l) { report(l); });
  return 'Email evidence ' + ir + ': ' + saved + ' saved, ' + skipped + ' already there, ' + tooBig + ' too big, ' + denied + ' denied.';
}

// ── THE WHOLE MAILBOX, ONE TICKET AT A TIME ─────────────────────────────────
// The targeted lever above fixes one IR. This walks every current IR through the
// same code, so a reply that was missed before the Drive links/folder handling
// existed is picked up without knowing which ticket it was.
//
// ONE CLICK FINISHES THE WHOLE MAILBOX. Each run processes IRs for about four
// minutes, saves its cursor, then leaves an every-minute trigger to continue from
// that cursor. A recurring trigger is already scheduled while the run is working,
// so a run killed at the execution limit cannot break the chain. Overlapping
// firings are harmless: they fail the lock in under a second and exit. The
// trigger is deleted when the last IR is done.
//
// EVERY ACCOUNT HAS ITS OWN CURSOR AND MODE, because Script Properties are shared
// by every editor of the project: `...CURSOR:<apply|audit>:<account>` and
// `...MODE:<account>`. The two mailboxes are separate passes over the same IRs;
// running the second one never rewinds the first. Both apply and audit keep their
// own cursor too, so a dry run never makes the apply run skip tickets.
//
// The run log prints EVERY IR it checked plus a `DONE: n of N · LEFT: m · next:
// IRxxx` line. `showEmailEvidenceBackfillProgress()` prints the same counts for
// every account that has ever run.
//
// It is deliberately editor-run. It performs one Gmail search per IR and a copy
// per file; a browser action would time out and would put that power behind a
// token instead of the editor's own account.
var EMAIL_BACKFILL_CURSOR_PREFIX = 'EMAIL_EVIDENCE_BACKFILL_CURSOR';
var EMAIL_BACKFILL_MODE_PROPERTY = 'EMAIL_EVIDENCE_BACKFILL_MODE';
var EMAIL_BACKFILL_TRIGGER = 'continueEmailEvidenceBackfill';
var EMAIL_BACKFILL_BUDGET_MS = 4 * 60 * 1000; // stop well inside the 6-minute cap

function auditEmailEvidenceBackfill() { return startEmailEvidenceBackfill(false); }
function backfillEmailEvidenceApply()  { return startEmailEvidenceBackfill(true); }

function startEmailEvidenceBackfill(apply) {
  // Record the mode before taking the lock: if another run is still finishing,
  // it will re-arm the next trigger in this mode, so a click during the gap is
  // not lost. The fresh run itself removes any stale trigger once it owns the lock.
  PropertiesService.getScriptProperties()
    .setProperty(emailBackfillModeKey(), apply ? 'apply' : 'audit');
  return chainEmailEvidenceBackfill(apply, true);
}

// The trigger handler. It reads the mode from Script Properties rather than its
// event, so a re-armed trigger after a died execution still knows whether it is
// copying or only reporting.
function continueEmailEvidenceBackfill() {
  // A trigger runs as the account that created it, so this reads THAT account's
  // mode. The two mailboxes therefore never overwrite each other's chain.
  var mode = PropertiesService.getScriptProperties().getProperty(emailBackfillModeKey()) || '';
  if (mode !== 'apply' && mode !== 'audit') {
    removeEmailBackfillTriggers();
    return report('EMAIL EVIDENCE BACKFILL: nothing left to continue.');
  }
  return chainEmailEvidenceBackfill(mode === 'apply', false);
}

function stopEmailEvidenceBackfill() {
  removeEmailBackfillTriggers();
  PropertiesService.getScriptProperties().deleteProperty(emailBackfillModeKey());
  return report('Email evidence backfill stopped for ' + emailBackfillAccount() +
                '. Progress is kept, so starting it again resumes.');
}

// The answer to "how many are done and how many are left?" — per account, not
// one shared counter. Run this from either mailbox; it reads every account's
// cursor from the shared project properties.
function showEmailEvidenceBackfillProgress() {
  var props = PropertiesService.getScriptProperties();
  var irs = [];
  try { irs = emailBackfillIRList(); } catch (e) { irs = []; }
  var total = irs.length;
  var rows = emailBackfillProgressRows();
  var triggers = emailBackfillTriggerCount();
  var me = emailBackfillAccount();
  var accounts = Object.keys(rows).map(function (k) { return rows[k].account; })
    .filter(function (a, i, all) { return all.indexOf(a) === i; }).sort();

  var lines = ['EMAIL EVIDENCE BACKFILL PROGRESS',
               'Current IRs: ' + total,
               'Running as: ' + me,
               'Every-minute trigger: ' + (triggers ? 'installed' : 'none')];
  if (!accounts.length) {
    lines.push('');
    lines.push('No per-account progress recorded yet. Start backfillEmailEvidenceApply() once.');
  }
  accounts.forEach(function (label) {
    lines.push('');
    lines.push(label.replace(/_at_/g, '@') + (label === emailAccountLabel(me) ? '  (this account)' : ''));
    ['apply', 'audit'].forEach(function (m) {
      var r = rows[label + '|' + m];
      var n = r ? r.done : 0;
      if (n > total) n = total;
      var text = (m === 'apply' ? 'APPLY' : 'AUDIT') + ': ' + n + ' of ' + total + ' done · ' +
                 (total - n) + ' left';
      if (total && n >= total) text += ' · COMPLETE';
      else if (n < total) text += ' · next ' + irs[n];
      lines.push('  ' + text);
    });
  });
  lines.push('');
  lines.push('Each mailbox is its own pass; a file already present is skipped, never duplicated.');
  lines.forEach(function (l) { report(l); });
  return 'Backfill progress: ' + accounts.length + ' account(s), ' +
         (triggers ? 'trigger installed.' : 'no trigger.');
}
function showEmailEvidenceBackfillStatus() { return showEmailEvidenceBackfillProgress(); }

function chainEmailEvidenceBackfill(apply, fresh) {
  // Two runs must never walk the same cursor: the every-minute trigger can land
  // while the manual run is still finishing. The second one exits immediately and
  // the recurring trigger stays in place for the next minute.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(2000)) {
    // The other mailbox may be mid-slice. Keep THIS account's every-minute
    // trigger alive so it retries by itself instead of needing another click.
    ensureEmailBackfillTrigger();
    return report('EMAIL EVIDENCE BACKFILL: another run is active right now. ' +
                  emailBackfillAccount() + ' will retry on the next minute.');
  }
  var props = PropertiesService.getScriptProperties();
  try {
    // A manual start resumes a partial cursor. It only rewinds when the cursor
    // is already at the end, which is the "run it again after a completed pass"
    // case. A trigger continuation never rewinds.
    if (fresh) removeEmailBackfillTriggers();
    ensureEmailBackfillTrigger();
    var result = backfillEmailEvidenceCore(apply, fresh);
    if (result && result.done) {
      removeEmailBackfillTriggers();
      props.deleteProperty(emailBackfillModeKey());
      // The cursor is deliberately LEFT at the total. That is what lets the
      // progress report say "483 of 483 done" after the chain stops.
      console.log('EMAIL EVIDENCE BACKFILL: complete. The every-minute trigger has been removed.');
    } else {
      // Idempotent: keeps the one trigger that is already there.
      ensureEmailBackfillTrigger();
      report('EMAIL EVIDENCE BACKFILL: continuing automatically on the next minute.');
    }
    return (result && result.message) || '';
  } finally {
    lock.releaseLock();
  }
}

// The cursor is PER ACCOUNT. Script Properties are shared by every editor of
// the project, so a single key made the second mailbox overwrite the first one's
// progress and made the report unable to say who had done what.
function emailBackfillAccount() {
  var me = '';
  try { me = Session.getEffectiveUser().getEmail() || ''; } catch (e) { /* unknown */ }
  return me || 'unknown';
}

function emailBackfillCursorKey(apply) {
  return EMAIL_BACKFILL_CURSOR_PREFIX + ':' + (apply ? 'apply' : 'audit') + ':' +
         emailAccountLabel(emailBackfillAccount());
}

function emailBackfillModeKey() {
  return EMAIL_BACKFILL_MODE_PROPERTY + ':' + emailAccountLabel(emailBackfillAccount());
}

// Every account+mode cursor in the project, for the progress report. A key is
// `EMAIL_EVIDENCE_BACKFILL_CURSOR:<mode>:<account-label>`.
function emailBackfillProgressRows() {
  var props = PropertiesService.getScriptProperties();
  var keys = [];
  try { keys = props.getKeys(); } catch (e) { keys = []; }
  var prefix = EMAIL_BACKFILL_CURSOR_PREFIX + ':';
  var rows = {};
  keys.forEach(function (k) {
    if (k.indexOf(prefix) !== 0) return;
    var parts = k.slice(prefix.length).split(':');
    if (parts.length < 2) return;                 // the old shared cursor
    var mode = parts[0];
    if (mode !== 'apply' && mode !== 'audit') return;
    var account = parts.slice(1).join(':');
    var n = parseInt(props.getProperty(k) || '0', 10);
    if (!isFinite(n) || n < 0) n = 0;
    rows[account + '|' + mode] = { account: account, mode: mode, done: n };
  });
  return rows;
}

// The IR list for the backfill. The registry lives in `_store/`, which is private
// to the owner account; the other mailbox account cannot read it. So prefer the
// By ID folder list (the evidence root is shared with that account) and only then
// fall back to the registry. This is the same fallback `emailCurrentIRs` uses for
// the email search, kept in one place so the backfill works under either account.
function emailBackfillIRList() {
  var current = null;
  try {
    var root = DriveApp.getFolderById(byIdFolderId());
    if (root) current = emailCurrentIRs(root, null);
  } catch (e) { current = null; }
  if (!current || !Object.keys(current).length) {
    current = currentIRRegistry();
  }
  return Object.keys(current || {}).sort();
}

function emailBackfillTriggerCount() {
  var found = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === EMAIL_BACKFILL_TRIGGER) found++;
    });
  } catch (e) { /* no trigger access */ }
  return found;
}

function removeEmailBackfillTriggers() {
  var removed = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === EMAIL_BACKFILL_TRIGGER) {
        ScriptApp.deleteTrigger(t);
        removed++;
      }
    });
  } catch (e) { /* no trigger access; the chain simply stops */ }
  return removed;
}

function ensureEmailBackfillTrigger() {
  if (emailBackfillTriggerCount()) return true;
  try {
    ScriptApp.newTrigger(EMAIL_BACKFILL_TRIGGER).timeBased().everyMinutes(1).create();
    return true;
  } catch (e) {
    report('EMAIL EVIDENCE BACKFILL: could not install the every-minute trigger: ' +
           ((e && e.message) || String(e)) + '\nRun the same function again to resume.');
    return false;
  }
}

function backfillEmailEvidenceCore(apply, fresh) {
  var startedAt = Date.now();
  var irs = emailBackfillIRList();
  if (!irs.length) {
    var empty = 'EMAIL BACKFILL: no current IRs.';
    report(empty);
    return { done: true, message: empty };
  }

  var props = PropertiesService.getScriptProperties();
  var key = emailBackfillCursorKey(apply);
  var start = parseInt(props.getProperty(key) || '0', 10);
  if (!(start >= 0)) start = 0;
  if (start > irs.length) start = irs.length;
  // A manual start on an already-finished pass means "do it again", not "stop".
  // A continuation (fresh=false) on a finished pass means the chain is done.
  // Write 0 immediately so a kill during the first IR cannot look "finished".
  if (fresh && start >= irs.length) { start = 0; props.setProperty(key, '0'); }

  var me = emailBackfillAccount();
  var agg = { saved: 0, skipped: 0, tooBig: 0, denied: 0, withEvidence: 0, errors: 0, processed: 0 };
  var lines = ['EMAIL EVIDENCE BACKFILL — ' + (apply ? 'APPLY' : 'DRY RUN'),
               'Account: ' + me,
               'Progress: ' + start + ' of ' + irs.length + ' already done · ' +
               (start < irs.length ? 'this run starts at ' + irs[start] : 'already complete')];
  var end = start;
  for (var i = start; i < irs.length; i++) {
    // Stop early enough to report and re-arm. A single ticket can still overrun;
    // the per-ticket cursor covers that case.
    if (i > start && Date.now() - startedAt > EMAIL_BACKFILL_BUDGET_MS) break;
    var r = importEmailEvidenceForIRCore(irs[i], apply, true);
    if (!r || typeof r !== 'object' || r.error) {
      agg.errors++;
      agg.processed++;
      lines.push('  ' + irs[i] + ': ERROR ' + ((r && r.error) || 'no answer'));
    } else {
      agg.saved += r.saved; agg.skipped += r.skipped;
      agg.tooBig += r.tooBig; agg.denied += r.denied;
      agg.processed++;
      if (r.saved || r.denied || r.tooBig) agg.withEvidence++;
      // Every IR is printed, even a clean zero. That is the line that answers
      // "which IR was checked?" — hiding the zeros made a working run look stuck.
      lines.push('  ' + irs[i] + ': ' + (apply ? 'saved ' : 'would save ') + r.saved +
                 ' · already ' + r.skipped + ' · too big ' + r.tooBig + ' · denied ' + r.denied);
    }
    // Save progress per IR. An interrupted ticket is simply retried, and the
    // copy/skip checks are idempotent.
    props.setProperty(key, String(i + 1));
    end = i + 1;
  }

  var done = end >= irs.length;
  lines.push('This run: ' + agg.processed + ' IR(s) · ' + (apply ? 'saved ' : 'would save ') + agg.saved +
             ' · already there: ' + agg.skipped + ' · too big: ' + agg.tooBig +
             ' · denied: ' + agg.denied + ' · IRs with something: ' + agg.withEvidence +
             (agg.errors ? ' · errors: ' + agg.errors : ''));
  lines.push('DONE: ' + end + ' of ' + irs.length + ' · LEFT: ' + (irs.length - end) +
             (end ? ' · last: ' + irs[end - 1] : '') +
             (done ? '' : ' · next: ' + irs[end]));
  if (done) {
    lines.push('All ' + irs.length + ' current IRs processed for ' + me + '.');
    if (!apply) lines.push('Dry run only. Run backfillEmailEvidenceApply() to copy.');
  } else {
    lines.push('Continuing automatically on the next minute — you can close this tab.');
  }
  lines.forEach(function (l) { report(l); });
  return {
    done: done,
    message: 'Email evidence backfill: ' + agg.processed + ' IR(s), ' + agg.saved +
             (apply ? ' saved' : ' to save') + ', ' + agg.denied + ' denied, ' +
             agg.tooBig + ' too big.' + (done ? ' Complete.' : ' Continuing automatically.')
  };
}

function resetEmailEvidenceBackfill() {
  try {
    var props = PropertiesService.getScriptProperties();
    props.getKeys().forEach(function (k) {
      if (k.indexOf(EMAIL_BACKFILL_CURSOR_PREFIX) === 0) props.deleteProperty(k);
      if (k.indexOf(EMAIL_BACKFILL_MODE_PROPERTY) === 0) props.deleteProperty(k);
    });
  } catch (e) { /* nothing to reset */ }
  removeEmailBackfillTriggers();
  return report('Email evidence backfill reset. Every account\'s cursors are cleared and the chain ' +
                'is stopped; the next run starts at the first IR.');
}

// Clear the incremental email-sync watermark so the next syncNewEmailApply()
// rescans the last EMAIL_SYNC_INITIAL_DAYS. The targeted IR lever above is the
// better tool for one ticket; this is for "the reply arrived while the trigger was
// off" and is safe because files are deduped by name on the way in.
function resetEmailSyncCursor() {
  var props = PropertiesService.getScriptProperties();
  var cleared = 0;
  try {
    props.getKeys().forEach(function (k) {
      if (k.indexOf(EMAIL_SYNC_LAST_PREFIX) === 0) { props.deleteProperty(k); cleared++; }
    });
  } catch (e) { /* nothing to clear */ }
  return report('Email sync cursor(s) reset: ' + cleared + '. The next sync scans the last ' +
                EMAIL_SYNC_INITIAL_DAYS + ' days for this mailbox.');
}

function removeEmailAttachmentAutoRun() {
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'autoImportEmailAttachments') {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  return report('Automatic attachment runs removed: ' + removed + '.');
}

function installEmailAttachmentAutoRun() {
  removeEmailAttachmentAutoRun();
  ScriptApp.newTrigger('autoImportEmailAttachments')
    .timeBased().everyMinutes(10).create();
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  return report('Automatic attachment runs installed for ' + (me || 'this account') +
                '.\nIt runs every 10 minutes in ALL-rows mode and stops itself when complete.' +
                '\nInstall it once under the other mailbox account too.');
}

function autoImportEmailAttachments() {
  importEmailAttachmentsCore(true, 0);
  var me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { /* unknown */ }
  var key = EMAIL_ATTACH_CURSOR_PROPERTY + ':all:' + (me || 'unknown');
  var pending = '';
  try { pending = PropertiesService.getScriptProperties().getProperty(key) || ''; }
  catch (e) { pending = ''; }
  if (!pending) removeEmailAttachmentAutoRun();
}

function summaryDocInFolder(folder, ir) {
  try {
    var it = folder.getFilesByName(ir + '.docx');
    while (it.hasNext()) {
      var f = it.next();
      if (f.getMimeType() === MimeType.GOOGLE_DOCS) return { file: f, folder: folder };
    }
  } catch (e) { /* a folder that cannot be read does not fail the plan */ }
  return null;
}

function driveFileIdFromUrl(url) {
  var ids = driveFileIdsInCell(url);
  return ids.length ? ids[0] : '';
}

// A Summary cell may hold a visible URL, or a link whose display text is a word.
// getDisplayValues() returns only the display text, so the rich-text link is the
// second source. This is why IR262/IR263 looked like "link but no doc": the cell
// had a hyperlink, not a visible URL.
function summaryDocText(file) {
  try {
    return String(DocumentApp.openById(file.getId()).getBody().getText() || '');
  } catch (e) { return ''; }
}

function summaryDocMentionsIR(text, ir) {
  return irNumbersInName(text).indexOf(ir) >= 0;
}

function normalizeSummaryText(text) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toLowerCase();
}

function summaryLinkForRow(sheet, row, col, displayText) {
  var text = String(displayText == null ? '' : displayText).trim();
  if (driveFileIdFromUrl(text)) return text;
  if (!sheet || !row || !col) return text;
  try {
    var cell = sheet.getRange(row, col);
    var formula = cell.getFormula ? cell.getFormula() : '';
    var fm = /HYPERLINK\(\s*"([^"]+)"/i.exec(formula);
    if (fm && driveFileIdFromUrl(fm[1])) return fm[1];
    if (!cell.getRichTextValue) return text;
    var rich = cell.getRichTextValue();
    var url = (rich && rich.getLinkUrl) ? rich.getLinkUrl() : '';
    if (url) return url;
    var runs = (rich && rich.getRuns) ? rich.getRuns() : [];
    for (var i = 0; i < runs.length; i++) {
      var u = runs[i].getLinkUrl ? runs[i].getLinkUrl() : '';
      if (u) return u;
    }
  } catch (e) { /* fall back to the display text */ }
  return text;
}

function byIdReviewFolder(root) {
  var it = root.getFoldersByName(NORMALIZATION_REVIEW_FOLDER);
  return it.hasNext() ? it.next() : root.createFolder(NORMALIZATION_REVIEW_FOLDER);
}

// READ-ONLY except for the plan file in `_review/`. Run from the editor.
function planEvidenceNormalization() {
  var rootId = byIdFolderId();
  if (!rootId) return report('NORMALIZATION PLAN: BY_ID_FOLDER_ID is not set.');
  var root = null;
  try { root = DriveApp.getFolderById(rootId); }
  catch (e) { return report('NORMALIZATION PLAN: could not open the By ID folder: ' + ((e && e.message) || String(e))); }
  var byIdRootId = root.getId();

  var sheet = null;
  try { sheet = intakeSheet(); }
  catch (e) { return report('NORMALIZATION PLAN: could not open the intake sheet: ' + ((e && e.message) || String(e))); }
  if (!sheet) return report('NORMALIZATION PLAN: tab "' + CONFIG.IR_REPO_TAB + '" was not found.');
  var grid = intakeGrid(sheet);
  if (!grid || grid.length < 2) return report('NORMALIZATION PLAN: the intake sheet has no data rows.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var evCols = evidenceColumnIndexes(header);
  var sumCol = summaryColumnIndex(header);
  if (irCol < 0) return report('NORMALIZATION PLAN: no IR Number column in the intake header.');

  var byIR = {}, fileRefs = {};
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = normalizeIRNumber(row[irCol]);
    if (!ir) continue;
    var rec = byIR[ir] || { ir: ir, fileIds: {}, rows: [] };
    var summaryText = String(row[sumCol] == null ? '' : row[sumCol]).trim();
    rec.rows.push({
      row: r + 1,
      summary: summaryText,
      summaryUrl: summaryText ? summaryLinkForRow(sheet, r + 1, sumCol + 1, summaryText) : ''
    });
    var evidenceCols = evCols.all.length ? evCols.all : [evCols.n, evCols.q];
    evidenceCols.forEach(function (c) {
      if (c < 0) return;
      driveFileIdsInCell(row[c]).forEach(function (id) {
        rec.fileIds[id] = true;
        if (!fileRefs[id]) fileRefs[id] = [];
        if (fileRefs[id].indexOf(ir) < 0) fileRefs[id].push(ir);
      });
    });
    byIR[ir] = rec;
  }
  var sheetSet = {};
  Object.keys(byIR).forEach(function (ir) { sheetSet[ir] = true; });

  var inventory = collectByIDFolders(root);
  var byId = {};
  inventory.forEach(function (f) { byId[f.id] = f; });

  var plan = {
    generatedAt: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd-MMM-yyyy HH:mm:ss'),
    byIdFolderId: byIdRootId,
    byIdName: root.getName(),
    createFolders: [], renameFolders: [], moveFolders: [], mergeFolders: [],
    flattenFolders: [], emptyFolders: [], moveFiles: [],
    multiIRFolders: [], multiIRFiles: [],
    noSheetFolders: [], quarantineFolders: [],
    createSummaries: [], fixSummaryDocs: [], moveSummaries: [],
    duplicateSummaries: [], sheetLinks: [],
    conflicts: {
      missingFiles: [], summaryLinkWithoutDoc: [], folderIRsNotInSheet: [],
      summaryContentMismatch: []
    },
    counts: {}
  };

  // Multi-IR folder names are split, never merged into the first IR they name.
  inventory.forEach(function (f) {
    if (!f.multi) return;
    var notInSheet = f.irs.filter(function (x) { return !sheetSet[x]; });
    plan.multiIRFolders.push({
      id: f.id, path: f.path, irs: f.irs, fileCount: folderFileCount(f.folder),
      irsNotInSheet: notInSheet
    });
  });

  var groups = {};
  inventory.forEach(function (f) {
    if (!f.ir || f.multi) return;
    if (!groups[f.ir]) groups[f.ir] = [];
    groups[f.ir].push(f);
  });

  // No-sheet folders are inspected and quarantined, not normalised.
  Object.keys(groups).forEach(function (ir) {
    if (sheetSet[ir]) return;
    plan.conflicts.folderIRsNotInSheet.push(ir);
    groups[ir].forEach(function (f) {
      var subs = folderSubfolderNames(f.folder);
      var files = listAll(f.folder.getFiles());
      var fileCount = files.length;
      var otherIR = subs.some(function (n) {
        return irNumbersInName(n).some(function (x) { return x !== ir; });
      });
      var otherIRInFiles = files.some(function (ff) {
        return irNumbersInName(ff.getName()).some(function (x) { return x !== ir; });
      });
      var entry = {
        id: f.id, path: f.path, ir: ir, fileCount: fileCount, subfolders: subs,
        files: files.map(function (ff) { return ff.getName(); }),
        safe: !otherIR && !otherIRInFiles && fileCount > 0,
        reason: otherIR ? 'contains a subfolder naming another IR'
              : otherIRInFiles ? 'contains a file name naming another IR'
              : (fileCount ? '' : 'empty')
      };
      plan.noSheetFolders.push(entry);
      if (entry.safe) plan.quarantineFolders.push({ id: f.id, path: f.path, ir: ir });
    });
  });

  var inPlace = 0;
  Object.keys(byIR).sort().forEach(function (ir) {
    var group = groups[ir] || [];
    var rec = byIR[ir];

    // 1. Canonical IR folder at the By ID root.
    var exactRoot = group.filter(function (f) { return f.parentId === byIdRootId && f.exact; });
    var canonical = null;
    if (exactRoot.length) {
      canonical = exactRoot.filter(function (f) { return !!summaryDocInFolder(f.folder, ir); })[0] || exactRoot[0];
      if (canonical.name !== ir) {
        plan.renameFolders.push({ id: canonical.id, from: canonical.name, to: ir, path: canonical.path });
      }
    } else {
      var rootFolders = group.filter(function (f) { return f.parentId === byIdRootId; });
      if (rootFolders.length) {
        canonical = rootFolders.filter(function (f) { return !!summaryDocInFolder(f.folder, ir); })[0] || rootFolders[0];
        plan.renameFolders.push({ id: canonical.id, from: canonical.name, to: ir, path: canonical.path });
      } else {
        var nested = group.filter(function (f) { return f.parentId !== byIdRootId; });
        if (nested.length) {
          canonical = nested.filter(function (f) { return !!summaryDocInFolder(f.folder, ir); })[0] || nested[0];
          plan.moveFolders.push({ id: canonical.id, fromPath: canonical.path, to: ir });
        } else {
          plan.createFolders.push(ir);
        }
      }
    }

    // 2. Duplicates are merged; a non-empty one is deleted only after the merge.
    group.forEach(function (f) {
      if (canonical && f.id === canonical.id) return;
      plan.mergeFolders.push({ id: f.id, path: f.path, ir: ir });
      if (folderIsEmpty(f.folder)) plan.emptyFolders.push({ id: f.id, path: f.path, ir: ir });
    });

    // 3. Non-IR subfolders inside the canonical folder are flattened. A subfolder
    //    that names an IR is either another IR or a multi-IR folder; both have their
    //    own plan entries and must not be flattened here.
    if (canonical) {
      inventory.forEach(function (f) {
        if (f.parentId !== canonical.id || f.ir) return;
        plan.flattenFolders.push({ id: f.id, path: f.path, ir: ir });
        if (folderIsEmpty(f.folder)) plan.emptyFolders.push({ id: f.id, path: f.path, ir: ir });
      });
    }

    // 4. Summaries. Find one already in the group; otherwise follow the sheet's
    //    summary link to the real document (IR137 is named IR001.docx).
    var summary = canonical ? summaryDocInFolder(canonical.folder, ir) : null;
    var summaryFrom = summary ? canonical : null;
    var foundSummaries = [];
    group.forEach(function (f) {
      var s = summaryDocInFolder(f.folder, ir);
      if (s) foundSummaries.push({ s: s, folder: f });
    });
    if (!summary && foundSummaries.length) {
      summary = foundSummaries[0].s;
      summaryFrom = foundSummaries[0].folder;
    }
    if (summary && summaryFrom && (!canonical || summaryFrom.id !== canonical.id)) {
      plan.moveSummaries.push({ fileId: summary.file.getId(), ir: ir,
                                fromFolderId: summaryFrom.id,
                                toFolderId: canonical ? canonical.id : null });
    }
    if (foundSummaries.length > 1) {
      var keepId = summaryFrom ? summaryFrom.id : '';
      var keepText = summaryFrom ? summaryDocText(summaryFrom.file) : '';
      foundSummaries.forEach(function (x) {
        if (x.folder.id === keepId) return;
        var text = summaryDocText(x.s.file);
        var sameText = !!(normalizeSummaryText(keepText) && normalizeSummaryText(text) &&
                          normalizeSummaryText(keepText) === normalizeSummaryText(text));
        plan.duplicateSummaries.push({
          fileId: x.s.file.getId(), ir: ir, fromPath: x.folder.path, sameText: sameText
        });
        if (keepText && text && !sameText) {
          plan.conflicts.summaryContentMismatch.push({
            ir: ir, fileId: x.s.file.getId(), currentName: x.s.file.getName(),
            reason: 'duplicate summary text differs from the canonical summary'
          });
        }
      });
    }

    var linkRows = rec.rows.filter(function (x) { return !!x.summary; });
    var hasAnySummaryLink = linkRows.length > 0;
    if (!summary && hasAnySummaryLink) {
      var fileId = driveFileIdFromUrl(linkRows[0].summaryUrl || linkRows[0].summary);
      var f = null;
      try { f = fileId ? DriveApp.getFileById(fileId) : null; } catch (e) { f = null; }
      if (f) {
        var docText = summaryDocText(f);
        var contentOK = summaryDocMentionsIR(docText, ir);
        plan.fixSummaryDocs.push({
          ir: ir, fileId: f.getId(), currentName: f.getName(), targetName: ir + '.docx',
          fromParents: listAll(f.getParents()).map(function (p) { return p.getName(); }),
          toFolderId: canonical ? canonical.id : null,
          contentOK: contentOK, contentHead: docText.slice(0, 200)
        });
        if (!contentOK) {
          plan.conflicts.summaryContentMismatch.push({
            ir: ir, fileId: f.getId(), currentName: f.getName(),
            reason: 'summary doc does not name ' + ir
          });
        }
      } else {
        plan.conflicts.summaryLinkWithoutDoc.push(ir);
      }
    }
    if (!summary && !hasAnySummaryLink) {
      plan.createSummaries.push({ ir: ir, row: rec.rows[0].row });
    }

    // 5. Sheet links: only BLANK cells are filled.
    rec.rows.forEach(function (x) {
      if (x.summary) return;
      plan.sheetLinks.push({
        ir: ir, row: x.row,
        needsSummary: !summary && !plan.fixSummaryDocs.some(function (d) { return d.ir === ir; }),
        url: summary ? summary.file.getUrl() : ''
      });
    });

    // 6. Evidence named by the sheet. A file already directly at the canonical root
    //    is in place; anything deeper is flattened. A file referenced by more than
    //    one IR gets a copy in each IR folder (the owner permits the duplication).
    Object.keys(rec.fileIds).sort().forEach(function (fid) {
      var file = null;
      try { file = DriveApp.getFileById(fid); } catch (e) { file = null; }
      if (!file) { plan.conflicts.missingFiles.push({ fileId: fid, ir: ir }); return; }
      var refs = fileRefs[fid] || [ir];
      if (refs.length > 1) {
        plan.multiIRFiles.push({ fileId: fid, name: file.getName(), irs: refs });
        return;
      }
      var parents = listAll(file.getParents());
      var atRoot = canonical && parents.some(function (p) { return p.getId() === canonical.id; });
      if (atRoot) { inPlace++; return; }
      plan.moveFiles.push({
        fileId: fid, name: file.getName(), ir: ir,
        from: parents.map(function (p) { return byId[p.getId()] ? byId[p.getId()].path : p.getName(); }),
        toFolderId: canonical ? canonical.id : null
      });
    });
  });

  plan.counts = {
    sheetIRs: Object.keys(byIR).length,
    folderIRs: Object.keys(groups).length,
    createFolders: plan.createFolders.length,
    renameFolders: plan.renameFolders.length,
    moveFolders: plan.moveFolders.length,
    mergeFolders: plan.mergeFolders.length,
    flattenFolders: plan.flattenFolders.length,
    emptyFolders: plan.emptyFolders.length,
    filesAlreadyInPlace: inPlace,
    filesToMove: plan.moveFiles.length,
    multiIRFiles: plan.multiIRFiles.length,
    multiIRFolders: plan.multiIRFolders.length,
    noSheetFolders: plan.noSheetFolders.length,
    quarantineFolders: plan.quarantineFolders.length,
    missingFiles: plan.conflicts.missingFiles.length,
    summariesToCreate: plan.createSummaries.length,
    summaryDocsToFix: plan.fixSummaryDocs.length,
    sheetLinksToWrite: plan.sheetLinks.length,
    duplicateSummaries: plan.duplicateSummaries.length,
    summaryLinkWithoutDoc: plan.conflicts.summaryLinkWithoutDoc.length,
    summaryContentMismatch: plan.conflicts.summaryContentMismatch.length,
    folderIRsNotInSheet: plan.conflicts.folderIRsNotInSheet.length
  };

  var review = byIdReviewFolder(root);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
  var planFile = review.createFile('evidence-plan-' + stamp + '.json',
    JSON.stringify(plan, null, 2), MimeType.PLAIN_TEXT);

  var lines = [];
  lines.push('EVIDENCE NORMALIZATION PLAN - read-only, no evidence moved');
  lines.push('By ID: ' + root.getName() + ' · plan file: ' + planFile.getUrl());
  lines.push('');
  lines.push('Sheet IRs: ' + plan.counts.sheetIRs + ' · IR folders: ' + plan.counts.folderIRs +
             ' · folders with no sheet row: ' + plan.counts.folderIRsNotInSheet);
  lines.push('Folders: create ' + plan.counts.createFolders + ' · rename ' + plan.counts.renameFolders +
             ' · move to root ' + plan.counts.moveFolders + ' · merge duplicates ' + plan.counts.mergeFolders +
             ' · flatten non-IR subfolders ' + plan.counts.flattenFolders +
             ' · empty candidates ' + plan.counts.emptyFolders);
  lines.push('Files: already at IR root ' + plan.counts.filesAlreadyInPlace +
             ' · to move ' + plan.counts.filesToMove +
             ' · multi-IR files/copies ' + plan.counts.multiIRFiles +
             ' · multi-IR folders ' + plan.counts.multiIRFolders +
             ' · missing ' + plan.counts.missingFiles);
  lines.push('Summaries: create ' + plan.counts.summariesToCreate +
             ' · docs to fix/move ' + plan.counts.summaryDocsToFix +
             ' · blank sheet links to fill ' + plan.counts.sheetLinksToWrite +
             ' · duplicate summaries ' + plan.counts.duplicateSummaries +
             ' · link but no doc ' + plan.counts.summaryLinkWithoutDoc +
             ' · content mismatches ' + plan.counts.summaryContentMismatch);
  lines.push('No-sheet folders: ' + plan.counts.noSheetFolders + ' found, ' +
             plan.counts.quarantineFolders + ' safe to quarantine');
  lines.push('');
  function sample(label, arr, max) {
    if (!arr.length) return;
    max = max || 8;
    lines.push(label + ':');
    arr.slice(0, max).forEach(function (x) {
      if (typeof x === 'string') { lines.push('  ' + x); return; }
      lines.push('  ' + (x.path || x.fromPath || x.ir || '') +
                 (x.to ? ' -> ' + x.to : '') +
                 (x.irs ? ' (' + x.irs.join(', ') + ')' : ''));
    });
    if (arr.length > max) lines.push('  … ' + (arr.length - max) + ' more in the plan file');
  }
  sample('Rename', plan.renameFolders);
  sample('Move nested IR folders', plan.moveFolders);
  sample('Merge duplicates', plan.mergeFolders);
  sample('Flatten subfolders', plan.flattenFolders);
  sample('Multi-IR folders', plan.multiIRFolders, 100);
  sample('Multi-IR files', plan.multiIRFiles, 100);
  sample('No-sheet folders', plan.noSheetFolders, 100);
  sample('Quarantine', plan.quarantineFolders, 100);
  sample('Summary docs to fix', plan.fixSummaryDocs, 100);
  sample('Duplicate summaries', plan.duplicateSummaries, 100);
  sample('Summary content mismatches', plan.conflicts.summaryContentMismatch, 100);
  sample('Missing files', plan.conflicts.missingFiles);
  sample('Link but no doc', plan.conflicts.summaryLinkWithoutDoc);
  lines.push('');
  if (plan.counts.summaryContentMismatch) {
    lines.push('STOP: ' + plan.counts.summaryContentMismatch +
               ' summary doc(s) do not match their IR. Inspect before applying.');
  }
  lines.push('Review the plan file. Nothing has been moved. The apply step is separate.');
  lines.forEach(function (l) { report(l); });
  return 'Normalization plan written: ' + planFile.getUrl();
}

// Editor-run diagnostics for a plan already on disk. It reads the plan file and the
// Summary cells only; it never writes. Run with no argument to use the newest plan.
function latestEvidencePlanFile() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); } catch (e) { return null; }
  var it = root.getFoldersByName(NORMALIZATION_REVIEW_FOLDER);
  if (!it.hasNext()) return null;
  var files = listAll(it.next().getFiles()).filter(function (f) {
    return /^evidence-plan-.*\.json$/.test(f.getName());
  });
  files.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  return files.length ? files[0] : null;
}

function summaryCellReportForIR(sheet, ir) {
  if (!sheet) return [];
  var grid = intakeGrid(sheet);
  if (!grid || grid.length < 2) return [];
  var irCol = irNumberColumnIndex(grid[0]);
  var sumCol = summaryColumnIndex(grid[0]);
  if (irCol < 0) return [];
  var out = [];
  for (var r = 1; r < grid.length; r++) {
    if (irKey(grid[r][irCol]) !== ir) continue;
    var cell = sheet.getRange(r + 1, sumCol + 1);
    var rich = cell.getRichTextValue ? cell.getRichTextValue() : null;
    var runs = (rich && rich.getRuns) ? rich.getRuns() : [];
    var runOut = runs.map(function (run) {
      return { text: run.getText ? run.getText() : '', url: run.getLinkUrl ? run.getLinkUrl() : '' };
    });
    var link = (rich && rich.getLinkUrl) ? rich.getLinkUrl() : '';
    var candidates = [cell.getDisplayValue(), cell.getFormula(), link]
      .concat(runOut.map(function (x) { return x.url; }));
    var ids = [];
    candidates.forEach(function (c) {
      driveFileIdsInCell(c).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
    });
    out.push({
      row: r + 1,
      display: cell.getDisplayValue(),
      formula: cell.getFormula(),
      link: link,
      runs: runOut,
      ids: ids
    });
  }
  return out;
}

function inspectEvidencePlan(planFileId) {
  var file = null;
  var raw = String(planFileId == null ? '' : planFileId).trim();
  var id = driveFileIdFromUrl(raw) || (/^[-\w]{25,}$/.test(raw) ? raw : '');
  if (id) {
    try { file = DriveApp.getFileById(id); } catch (e) { file = null; }
  }
  if (!file) file = latestEvidencePlanFile();
  if (!file) return report('INSPECT PLAN: no evidence-plan-*.json found under By ID/' +
                           NORMALIZATION_REVIEW_FOLDER + '.');

  var plan = null;
  try { plan = JSON.parse(file.getBlob().getDataAsString()); }
  catch (e) { return report('INSPECT PLAN: could not read ' + file.getUrl() + ': ' + ((e && e.message) || String(e))); }

  var sheet = null;
  try { sheet = intakeSheet(); } catch (e) { sheet = null; }
  function oneLine(text) {
    return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 300);
  }
  function list(label, arr, fn) {
    if (!arr || !arr.length) return;
    lines.push(label + ':');
    arr.forEach(function (x) { lines.push('  ' + fn(x)); });
  }

  var lines = [];
  lines.push('INSPECT PLAN - read-only');
  lines.push('Plan: ' + file.getUrl());
  lines.push('Counts: ' + JSON.stringify(plan.counts || {}));
  lines.push('');

  list('Summary content mismatches', plan.conflicts && plan.conflicts.summaryContentMismatch, function (x) {
    return x.ir + ' | ' + (x.currentName || '') + ' | ' + (x.reason || '') +
           ' | head: ' + oneLine(x.contentHead);
  });
  list('Summary docs to fix/move', plan.fixSummaryDocs, function (x) {
    return x.ir + ' | ' + x.currentName + ' -> ' + x.targetName +
           ' | contentOK: ' + x.contentOK + ' | head: ' + oneLine(x.contentHead);
  });
  lines.push('Link but no doc:');
  (plan.conflicts && plan.conflicts.summaryLinkWithoutDoc || []).forEach(function (ir) {
    var cells = summaryCellReportForIR(sheet, ir);
    if (!cells.length) { lines.push('  ' + ir + ' | no Summary cell found'); return; }
    cells.forEach(function (c) {
      lines.push('  ' + ir + ' | row ' + c.row + ' | display: ' + oneLine(c.display) +
                 ' | formula: ' + oneLine(c.formula) + ' | link: ' + oneLine(c.link) +
                 ' | ids: ' + (c.ids.join(', ') || 'none'));
      if (c.runs.length) {
        c.runs.forEach(function (run) {
          lines.push('      run: "' + oneLine(run.text) + '" -> ' + oneLine(run.url));
        });
      }
    });
  });
  list('No-sheet folders', plan.noSheetFolders, function (x) {
    return x.path + ' | safe: ' + x.safe + ' | ' + (x.reason || '') +
           ' | files: ' + ((x.files || []).join(' ; ') || 'none') +
           ' | subfolders: ' + ((x.subfolders || []).join(' ; ') || 'none');
  });
  list('Duplicate summaries', plan.duplicateSummaries, function (x) {
    return x.ir + ' | ' + x.fromPath + ' | sameText: ' + x.sameText;
  });
  list('Multi-IR folders', plan.multiIRFolders, function (x) {
    return x.path + ' | ' + (x.irs || []).join(', ');
  });
  lines.push('');
  lines.forEach(function (l) { report(l); });
  return 'Plan inspected: ' + file.getUrl();
}

// Targeted, owner-approved repair. It writes ONLY: new summary Docs, the four
// Summary cells, and a rename of a same-named WRONG doc (never a delete). It is
// editor-run, not routed. Run repairFlaggedSummaries() for a dry run, then
// repairFlaggedSummariesApply() to write.
var SUMMARY_REPAIR_IRS = ['IR003', 'IR137', 'IR262', 'IR263'];

function summaryDocBodyForRow(header, row, ir, evCols, sumCol) {
  var lines = ['IR Summary', 'IR Number: ' + ir];
  for (var c = 0; c < header.length; c++) {
    if (c === sumCol || c === evCols.n || c === evCols.q) continue;
    var label = String(header[c] == null ? '' : header[c]).trim();
    var value = String(row[c] == null ? '' : row[c]).trim();
    if (!label || !value) continue;
    var low = label.toLowerCase();
    if (low.indexOf('summary') > -1 || low.indexOf('ir number') > -1) continue;
    lines.push(label + ': ' + value);
  }
  return lines.join('\n');
}

function findOrCreateIRFolder(root, ir) {
  var it = root.getFoldersByName(ir);
  if (it.hasNext()) return it.next();
  return root.createFolder(ir);
}

function existingCorrectSummaryDoc(folder, ir) {
  var it = folder.getFilesByName(ir + '.docx');
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() !== MimeType.GOOGLE_DOCS) continue;
    if (summaryDocMentionsIR(summaryDocText(f), ir)) return f;
  }
  return null;
}

function supersedeWrongSummaryDocs(folder, ir, stamp) {
  var out = [];
  var it = folder.getFilesByName(ir + '.docx');
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() !== MimeType.GOOGLE_DOCS) continue;
    if (summaryDocMentionsIR(summaryDocText(f), ir)) continue;
    f.setName(ir + '-superseded-' + stamp + '.docx');
    out.push(f.getName());
  }
  return out;
}

function createSummaryDocInFolder(ir, folder, content) {
  var doc = DocumentApp.create(ir + '.docx');
  doc.getBody().setText(content);
  doc.saveAndClose();
  var file = DriveApp.getFileById(doc.getId());
  file.moveTo(folder);
  return file;
}

function linkSummaryCellToFile(cell, file) {
  function q(s) { return String(s).replace(/"/g, '""'); }
  cell.clearContent();
  cell.setFormula('=HYPERLINK("' + q(file.getUrl()) + '","' + q(file.getName()) + '")');
}

function repairFlaggedSummaries() { return repairFlaggedSummariesCore(false); }

function repairFlaggedSummariesApply() { return repairFlaggedSummariesCore(true); }

function repairFlaggedSummariesCore(apply) {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('SUMMARY REPAIR: could not open By ID: ' + ((e && e.message) || String(e))); }

  var sheet = null;
  try { sheet = intakeSheet(); }
  catch (e) { return report('SUMMARY REPAIR: could not open the response sheet: ' + ((e && e.message) || String(e))); }
  if (!sheet) return report('SUMMARY REPAIR: tab "' + CONFIG.IR_REPO_TAB + '" was not found.');

  var grid = intakeGrid(sheet);
  if (!grid || !grid.length) return report('SUMMARY REPAIR: the response sheet is empty.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var sumCol = summaryColumnIndex(header);
  var evCols = evidenceColumnIndexes(header);
  if (irCol < 0) return report('SUMMARY REPAIR: no IR Number column in the response sheet.');

  var rowsByIR = {};
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = normalizeIRNumber(row[irCol]);
    if (!ir) continue;
    if (!rowsByIR[ir]) rowsByIR[ir] = [];
    rowsByIR[ir].push({ row: r + 1, values: row });
  }

  var actions = SUMMARY_REPAIR_IRS.map(function (ir) {
    var rows = rowsByIR[ir] || [];
    return {
      ir: ir,
      rows: rows,
      content: rows.length
        ? summaryDocBodyForRow(header, rows[0].values, ir, evCols, sumCol)
        : 'IR Summary\nIR Number: ' + ir +
          '\nNo Form Responses row was found for this IR; this summary was created from its folder.'
    };
  });

  var lines = ['SUMMARY REPAIR - ' + (apply === true ? 'APPLY' : 'DRY RUN')];
  actions.forEach(function (a) {
    lines.push('  ' + a.ir + ' | rows: ' + a.rows.length +
               ' | content: ' + a.content.split('\n').slice(0, 3).join(' / '));
  });
  if (apply !== true) {
    lines.push('Nothing written. Run repairFlaggedSummariesApply() to apply.');
    lines.forEach(function (l) { report(l); });
    return 'Summary repair dry run.';
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('SUMMARY REPAIR: another run holds the lock.');
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
  try {
    actions.forEach(function (a) {
      try {
        var folder = findOrCreateIRFolder(root, a.ir);
        var file = existingCorrectSummaryDoc(folder, a.ir);
        if (!file) {
          var old = supersedeWrongSummaryDocs(folder, a.ir, stamp);
          file = createSummaryDocInFolder(a.ir, folder, a.content);
          if (old.length) lines.push('  ' + a.ir + ' | renamed wrong doc(s): ' + old.join(', '));
        }
        if (!summaryDocMentionsIR(summaryDocText(file), a.ir)) {
          throw new Error('created summary does not name ' + a.ir);
        }
        a.rows.forEach(function (r) {
          linkSummaryCellToFile(sheet.getRange(r.row, sumCol + 1), file);
        });
        lines.push('  ' + a.ir + ' | ' + file.getUrl() +
                   ' | linked cells: ' + a.rows.length);
      } catch (e) {
        lines.push('  ' + a.ir + ' | ERROR: ' + ((e && e.message) || String(e)));
      }
    });
  } finally {
    lock.releaseLock();
  }
  lines.push('Done. Re-run planEvidenceNormalization() later to confirm.');
  lines.forEach(function (l) { report(l); });
  return 'Summary repair applied.';
}

// Fills every BLANK Summary cell in the response sheet. It reuses a correct
// `IRxxx.docx` in the IR's folder; otherwise it creates one from that row's
// displayed fields. Blank cells only: it never overwrites an existing link.
// Run fillAllSummaryLinksApply() from the editor. It is resumable: rerun it if
// the execution limit is reached, and it will only fill what is still blank.
function summaryFoldersForIR(root, inventory, ir) {
  var exactRoot = [], exactAny = [], irRoot = [], irAny = [];
  inventory.forEach(function (f) {
    if (f.ir !== ir) return;
    if (f.name === ir && f.parentId === root.getId()) exactRoot.push(f);
    else if (f.name === ir) exactAny.push(f);
    else if (f.parentId === root.getId()) irRoot.push(f);
    else irAny.push(f);
  });
  return exactRoot.concat(exactAny, irRoot, irAny);
}

function fillAllSummaryLinksApply() {
  var root = null;
  try { root = DriveApp.getFolderById(byIdFolderId()); }
  catch (e) { return report('FILL SUMMARIES: could not open By ID: ' + ((e && e.message) || String(e))); }

  var sheet = null;
  try { sheet = intakeSheet(); }
  catch (e) { return report('FILL SUMMARIES: could not open the response sheet: ' + ((e && e.message) || String(e))); }
  if (!sheet) return report('FILL SUMMARIES: tab "' + CONFIG.IR_REPO_TAB + '" was not found.');

  var grid = intakeGrid(sheet);
  if (!grid || !grid.length) return report('FILL SUMMARIES: the response sheet is empty.');
  var header = grid[0];
  var irCol = irNumberColumnIndex(header);
  var sumCol = summaryColumnIndex(header);
  var evCols = evidenceColumnIndexes(header);
  if (irCol < 0) return report('FILL SUMMARIES: no IR Number column in the response sheet.');

  var blankRowsByIR = {}, firstRowByIR = {}, blankCount = 0;
  for (var r = 1; r < grid.length; r++) {
    var row = grid[r] || [];
    var ir = normalizeIRNumber(row[irCol]);
    if (!ir) continue;
    if (!firstRowByIR[ir]) firstRowByIR[ir] = { row: r + 1, values: row };
    var cell = sheet.getRange(r + 1, sumCol + 1);
    if (String(cell.getDisplayValue() == null ? '' : cell.getDisplayValue()).trim()) continue;
    if (!blankRowsByIR[ir]) blankRowsByIR[ir] = [];
    blankRowsByIR[ir].push(r + 1);
    blankCount++;
  }
  var irs = Object.keys(blankRowsByIR).sort();
  if (!irs.length) return report('FILL SUMMARIES: no blank Summary cells.');

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('FILL SUMMARIES: another run holds the lock.');
  var inventory = collectByIDFolders(root);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd-HHmmss');
  var lines = ['FILL SUMMARIES - APPLY', 'Blank cells: ' + blankCount + ' across ' + irs.length + ' IR(s)'];
  var created = 0, reused = 0, linked = 0;
  try {
    irs.forEach(function (ir) {
      try {
        var folders = summaryFoldersForIR(root, inventory, ir);
        var folder = folders.length ? folders[0].folder : findOrCreateIRFolder(root, ir);
        var file = null, wasNew = false;
        for (var i = 0; i < folders.length; i++) {
          file = existingCorrectSummaryDoc(folders[i].folder, ir);
          if (file) break;
        }
        if (!file) {
          supersedeWrongSummaryDocs(folder, ir, stamp);
          file = createSummaryDocInFolder(ir, folder,
            summaryDocBodyForRow(header, firstRowByIR[ir].values, ir, evCols, sumCol));
          created++;
          wasNew = true;
        } else {
          reused++;
        }
        if (!summaryDocMentionsIR(summaryDocText(file), ir)) {
          throw new Error('summary does not name ' + ir);
        }
        var wrote = 0;
        blankRowsByIR[ir].forEach(function (rowNo) {
          var cell = sheet.getRange(rowNo, sumCol + 1);
          if (String(cell.getDisplayValue() == null ? '' : cell.getDisplayValue()).trim()) return;
          linkSummaryCellToFile(cell, file);
          wrote++;
          linked++;
        });
        lines.push('  ' + ir + ' | ' + file.getUrl() + ' | linked ' + wrote +
                   ' | ' + (wasNew ? 'new' : 'existing'));
      } catch (e) {
        lines.push('  ' + ir + ' | ERROR: ' + ((e && e.message) || String(e)));
      }
    });
  } finally {
    lock.releaseLock();
  }

  var remaining = 0;
  for (var rr = 1; rr < grid.length; rr++) {
    var c = sheet.getRange(rr + 1, sumCol + 1);
    if (!String(c.getDisplayValue() == null ? '' : c.getDisplayValue()).trim()) remaining++;
  }
  lines.push('Created ' + created + ', reused ' + reused + ', linked ' + linked +
             ' cell(s), remaining blank: ' + remaining);
  lines.push('Done. Rerun fillAllSummaryLinksApply() if anything remains blank.');
  lines.forEach(function (l) { report(l); });
  return 'Summary cells filled: ' + linked + ', remaining blank: ' + remaining;
}

// FOLDER APPLY - the plan's evidence side, resumable and idempotent.
// It never writes a sheet cell and never deletes a FILE. It trashes only folders
// that are empty after their contents were moved. Rerun it if the execution limit
// is reached: files already in the target and folders already moved are skipped.
function folderIsUnder(folder, parentId) {
  return listAll(folder.getParents()).some(function (p) { return p.getId() === parentId; });
}

function fileIsInFolder(file, folderId) {
  return listAll(file.getParents()).some(function (p) { return p.getId() === folderId; });
}

function flattenNonIRSubfolders(irFolder) {
  var moved = 0, trashed = 0, skipped = [];
  function walk(sub) {
    listAll(sub.getFolders()).forEach(function (child) {
      if (irNumbersInName(child.getName()).length) return;
      walk(child);
    });
    listAll(sub.getFiles()).forEach(function (f) {
      try {
        if (!fileIsInFolder(f, irFolder.getId())) { f.moveTo(irFolder); moved++; }
      } catch (e) {
        skipped.push(sub.getName() + ' / ' + f.getName() + ': ' + ((e && e.message) || String(e)));
      }
    });
    if (folderIsEmpty(sub)) {
      try { sub.setTrashed(true); trashed++; }
      catch (e) { skipped.push(sub.getName() + ': ' + ((e && e.message) || String(e))); }
    }
  }
  listAll(irFolder.getFolders()).forEach(function (sub) {
    if (irNumbersInName(sub.getName()).length) return;
    walk(sub);
  });
  return { moved: moved, trashed: trashed, skipped: skipped };
}

function applyEvidenceNormalizationApply() {
  var planFile = latestEvidencePlanFile();
  if (!planFile) return report('FOLDER APPLY: no evidence-plan-*.json found.');
  var plan = null;
  try { plan = JSON.parse(planFile.getBlob().getDataAsString()); }
  catch (e) { return report('FOLDER APPLY: could not read plan: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(plan.byIdFolderId || byIdFolderId()); }
  catch (e) { return report('FOLDER APPLY: could not open By ID: ' + ((e && e.message) || String(e))); }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('FOLDER APPLY: another run holds the lock.');
  var lines = ['FOLDER APPLY - evidence only, sheet untouched', 'Plan: ' + planFile.getUrl()];
  var did = { create: 0, rename: 0, move: 0, merge: 0, files: 0, flatten: 0, trash: 0, quarantine: 0, dup: 0 };
  var skip = { missing: 0, occupied: 0, failed: 0 };
  var canonical = {};

  function rebuildCanonical() {
    canonical = {};
    listAll(root.getFolders()).forEach(function (f) {
      var irs = irNumbersInName(f.getName());
      if (irs.length !== 1 || f.getName() !== irs[0]) return;
      if (!canonical[irs[0]]) canonical[irs[0]] = f;
    });
  }

  try {
    var all = collectByIDFolders(root), hasIR = {};
    all.forEach(function (f) { if (f.ir) hasIR[f.ir] = true; });

    (plan.createFolders || []).forEach(function (ir) {
      if (hasIR[ir]) return;
      try { root.createFolder(ir); hasIR[ir] = true; did.create++; }
      catch (e) { skip.failed++; lines.push('  create ' + ir + ' ERROR: ' + e.message); }
    });

    (plan.renameFolders || []).forEach(function (a) {
      try {
        var f = DriveApp.getFolderById(a.id);
        if (f.getName() !== a.to) { f.setName(a.to); did.rename++; }
      } catch (e) { skip.missing++; }
    });
    (plan.moveFolders || []).forEach(function (a) {
      try {
        var f = DriveApp.getFolderById(a.id);
        if (!folderIsUnder(f, root.getId())) { f.moveTo(root); did.move++; }
      } catch (e) { skip.missing++; }
    });

    rebuildCanonical();

    (plan.mergeFolders || []).forEach(function (a) {
      var to = canonical[a.ir];
      if (!to) { skip.missing++; return; }
      var from = null;
      try { from = DriveApp.getFolderById(a.id); } catch (e) { skip.missing++; return; }
      if (from.getId() === to.getId()) return;
      try {
        listAll(from.getFiles()).forEach(function (f) {
          if (!fileIsInFolder(f, to.getId())) { f.moveTo(to); did.files++; }
        });
        listAll(from.getFolders()).forEach(function (sub) {
          if (irNumbersInName(sub.getName()).length) {
            lines.push('  merge ' + a.path + ' left IR subfolder: ' + sub.getName());
            return;
          }
          if (!folderIsUnder(sub, to.getId())) { sub.moveTo(to); did.move++; }
        });
        if (folderIsEmpty(from)) {
          try { from.setTrashed(true); did.trash++; }
          catch (e) { skip.failed++; lines.push('  trash ' + a.path + ' denied: ' + e.message); }
        }
        did.merge++;
      } catch (e) { skip.failed++; lines.push('  merge ' + a.path + ' ERROR: ' + e.message); }
    });

    (plan.moveFiles || []).forEach(function (a) {
      var target = null;
      try { target = a.toFolderId ? DriveApp.getFolderById(a.toFolderId) : canonical[a.ir]; }
      catch (e) { target = canonical[a.ir]; }
      if (!target) { skip.missing++; return; }
      try {
        var f = DriveApp.getFileById(a.fileId);
        if (!fileIsInFolder(f, target.getId())) { f.moveTo(target); did.files++; }
      } catch (e) { skip.missing++; }
    });

    rebuildCanonical();
    Object.keys(canonical).forEach(function (ir) {
      try {
        var r = flattenNonIRSubfolders(canonical[ir]);
        did.flatten += r.moved;
        did.trash += r.trashed;
        (r.skipped || []).forEach(function (s) { lines.push('  flatten ' + ir + ' skipped: ' + s); });
      } catch (e) {
        skip.failed++;
        lines.push('  flatten ' + ir + ' ERROR: ' + ((e && e.message) || String(e)));
      }
    });

    var quarantine = null;
    if ((plan.quarantineFolders || []).length) {
      var qit = root.getFoldersByName(NO_SHEET_FOLDER_NAME);
      quarantine = qit.hasNext() ? qit.next() : root.createFolder(NO_SHEET_FOLDER_NAME);
    }
    (plan.quarantineFolders || []).forEach(function (a) {
      try {
        var f = DriveApp.getFolderById(a.id);
        if (folderIsUnder(f, quarantine.getId())) return;
        f.moveTo(quarantine);
        did.quarantine++;
      } catch (e) { skip.missing++; }
    });

    if ((plan.duplicateSummaries || []).length) {
      var review = byIdReviewFolder(root);
      var dit = review.getFoldersByName('duplicate-summaries');
      var dupFolder = dit.hasNext() ? dit.next() : review.createFolder('duplicate-summaries');
      (plan.duplicateSummaries || []).forEach(function (a) {
        if (a.sameText !== true) return;
        try {
          var f = DriveApp.getFileById(a.fileId);
          if (folderIsUnder(f, dupFolder.getId())) return;
          f.moveTo(dupFolder);
          did.dup++;
        } catch (e) { skip.missing++; }
      });
    }

    (plan.emptyFolders || []).forEach(function (a) {
      try {
        var f = DriveApp.getFolderById(a.id);
        if (!folderIsEmpty(f)) { skip.occupied++; return; }
        try { f.setTrashed(true); did.trash++; }
        catch (e) { skip.failed++; lines.push('  empty ' + a.path + ' denied: ' + e.message); }
      } catch (e) { skip.missing++; }
    });
  } finally {
    lock.releaseLock();
  }

  lines.push('Created folders: ' + did.create + ' · renamed: ' + did.rename +
             ' · moved folders: ' + did.move + ' · merged: ' + did.merge);
  lines.push('Files moved: ' + did.files + ' · flattened files: ' + did.flatten +
             ' · empty folders trashed: ' + did.trash);
  lines.push('Quarantined folders: ' + did.quarantine + ' · duplicate summaries moved: ' + did.dup);
  lines.push('Skipped missing: ' + skip.missing + ' · occupied: ' + skip.occupied +
             ' · failed: ' + skip.failed);
  if ((plan.multiIRFolders || []).length) {
    lines.push('Multi-IR folders still need a split (not touched):');
    plan.multiIRFolders.forEach(function (x) { lines.push('  ' + x.path + ' (' + (x.irs || []).join(', ') + ')'); });
  }
  lines.push('Done. Rerun applyEvidenceNormalizationApply() if anything failed; it is idempotent.');
  lines.forEach(function (l) { report(l); });
  return 'Folder apply done: ' + did.files + ' files, ' + did.flatten + ' flattened, ' + did.trash + ' empty folders.';
}

// The shared-drive account can MOVE evidence but cannot TRASH folders. This pass
// clears the empty shells a denied trash left behind by moving them to
// `_review/empty-folders/`. It moves only folders that are empty, never a file,
// and never a canonical root IRxxx folder.
function cleanupEmptyFoldersApply() {
  var planFile = latestEvidencePlanFile();
  if (!planFile) return report('EMPTY CLEANUP: no evidence-plan-*.json found.');
  var plan = null;
  try { plan = JSON.parse(planFile.getBlob().getDataAsString()); }
  catch (e) { return report('EMPTY CLEANUP: could not read plan: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(plan.byIdFolderId || byIdFolderId()); }
  catch (e) { return report('EMPTY CLEANUP: could not open By ID: ' + ((e && e.message) || String(e))); }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('EMPTY CLEANUP: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var it = review.getFoldersByName('empty-folders');
  var target = it.hasNext() ? it.next() : review.createFolder('empty-folders');
  var lines = ['EMPTY CLEANUP - moving empty shells to _review/empty-folders', 'Plan: ' + planFile.getUrl()];
  var moved = 0, left = 0;
  var seen = {};

  function dispose(folder, label) {
    if (!folder || seen[folder.getId()]) return;
    seen[folder.getId()] = true;
    if (!folderIsEmpty(folder)) { left++; return; }
    try {
      folder.moveTo(target);
      moved++;
    } catch (e) {
      left++;
      lines.push('  ' + label + ' left: ' + ((e && e.message) || String(e)));
    }
  }

  try {
    (plan.mergeFolders || []).forEach(function (a) {
      try { dispose(DriveApp.getFolderById(a.id), a.path); } catch (e) { left++; }
    });
    (plan.flattenFolders || []).forEach(function (a) {
      try { dispose(DriveApp.getFolderById(a.id), a.path); } catch (e) { left++; }
    });

    listAll(root.getFolders()).forEach(function (base) {
      var irs = irNumbersInName(base.getName());
      if (irs.length !== 1 || base.getName() !== irs[0]) return;
      function walk(sub) {
        listAll(sub.getFolders()).forEach(function (child) { walk(child); });
        if (irNumbersInName(sub.getName()).length) return;
        dispose(sub, base.getName() + '/' + sub.getName());
      }
      listAll(base.getFolders()).forEach(function (sub) {
        if (irNumbersInName(sub.getName()).length) return;
        walk(sub);
      });
    });
  } finally {
    lock.releaseLock();
  }

  lines.push('Moved empty folders: ' + moved + ' · left non-empty or denied: ' + left);
  lines.push('No file or canonical IRxxx folder was moved.');
  lines.forEach(function (l) { report(l); });
  return 'Empty cleanup: moved ' + moved + ', left ' + left + '.';
}

// Splits a folder whose name lists several IRs into one root IRxxx folder per IR.
// The first target gets the original file; every other target gets a copy, which
// the owner explicitly allows when evidence belongs to more than one IR. No file
// is deleted. The empty multi-IR folder moves to `_review/empty-folders/`.
function collectFilesRecursively(folder, out) {
  listAll(folder.getFiles()).forEach(function (f) { out.push(f); });
  listAll(folder.getFolders()).forEach(function (sub) {
    if (irNumbersInName(sub.getName()).length) return;
    collectFilesRecursively(sub, out);
  });
  return out;
}

function splitMultiIRFoldersApply() {
  var planFile = latestEvidencePlanFile();
  if (!planFile) return report('MULTI-IR SPLIT: no evidence-plan-*.json found.');
  var plan = null;
  try { plan = JSON.parse(planFile.getBlob().getDataAsString()); }
  catch (e) { return report('MULTI-IR SPLIT: could not read plan: ' + ((e && e.message) || String(e))); }

  var root = null;
  try { root = DriveApp.getFolderById(plan.byIdFolderId || byIdFolderId()); }
  catch (e) { return report('MULTI-IR SPLIT: could not open By ID: ' + ((e && e.message) || String(e))); }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return report('MULTI-IR SPLIT: another run holds the lock.');
  var review = byIdReviewFolder(root);
  var it = review.getFoldersByName('empty-folders');
  var emptyTarget = it.hasNext() ? it.next() : review.createFolder('empty-folders');
  var lines = ['MULTI-IR SPLIT - copy, never delete', 'Plan: ' + planFile.getUrl()];
  var made = 0, copied = 0, moved = 0, left = 0;

  function targetFor(ir) { return findOrCreateIRFolder(root, ir); }
  function hasFile(folder, name) {
    var hit = false;
    var files = folder.getFilesByName(name);
    while (files.hasNext()) { files.next(); hit = true; break; }
    return hit;
  }

  try {
    (plan.multiIRFolders || []).forEach(function (m) {
      var multi = null;
      try { multi = DriveApp.getFolderById(m.id); } catch (e) { left++; return; }
      var irs = (m.irs || []).filter(function (ir) {
        return (m.irsNotInSheet || []).indexOf(ir) < 0;
      });
      if (!irs.length) { lines.push('  ' + m.path + ' skipped: no sheet IR'); left++; return; }

      var primary = irs[0];
      var parent = listAll(multi.getParents())[0];
      if (parent && irs.indexOf(parent.getName()) > -1) primary = parent.getName();

      var targets = {};
      irs.forEach(function (ir) { targets[ir] = targetFor(ir); });
      var files = collectFilesRecursively(multi, []);
      lines.push('  ' + m.path + ' -> ' + irs.join(', ') + ' | files: ' + files.length);
      files.forEach(function (f) {
        try {
          var first = targets[primary];
          if (first && !fileIsInFolder(f, first.getId())) { f.moveTo(first); moved++; }
          irs.forEach(function (ir) {
            if (ir === primary) return;
            var to = targets[ir];
            if (hasFile(to, f.getName())) return;
            f.makeCopy(f.getName(), to);
            copied++;
          });
        } catch (e) {
          left++;
          lines.push('  ' + m.path + ' / ' + f.getName() + ' failed: ' + ((e && e.message) || String(e)));
        }
      });

      function clearEmpty(sub) {
        listAll(sub.getFolders()).forEach(function (child) {
          clearEmpty(child);
          if (irNumbersInName(child.getName()).length) return;
          if (!folderIsEmpty(child)) return;
          try { child.moveTo(emptyTarget); }
          catch (e) { lines.push('  ' + m.path + ' / ' + child.getName() + ' empty, left: ' + e.message); }
        });
      }
      clearEmpty(multi);
      if (folderIsEmpty(multi)) {
        try { multi.moveTo(emptyTarget); made++; }
        catch (e) { left++; lines.push('  ' + m.path + ' empty but not moved: ' + e.message); }
      } else {
        left++;
        lines.push('  ' + m.path + ' still non-empty; inspect its subfolders');
      }
    });
  } finally {
    lock.releaseLock();
  }

  lines.push('Multi-IR folders emptied: ' + made + ' · files moved: ' + moved +
             ' · copies made: ' + copied + ' · left: ' + left);
  lines.forEach(function (l) { report(l); });
  return 'Multi-IR split: ' + made + ' emptied, ' + copied + ' copies.';
}
