# 14 - Firebase Chat Security & Architecture Review

**Prepared for:** Indrones Workspace / Google Cloud administrator  
**Prepared by:** I-PASSBOOK development  
**Document date:** 2026-12-22  
**Status:** For administrator review and approval. Production Chat is **not live yet**; it is hidden on the public app until a backend is configured.

> This document contains no passwords, API keys, service-account keys, or other secrets.
> It explains **why** I-PASSBOOK needs an additional realtime backend for Chat, **what** runs where, **who** can see which conversations, and **what we need from the administrator** (including two ways to satisfy Google Workspace org policy safely).

---

## 1. Executive summary

- I-PASSBOOK's system of record is already Google Workspace: **Google Apps Script** (`backend.gs`) plus a private **Google Drive** JSON store, with existing sign-in, access control, audit trail, nightly backups and archive folders. That stays unchanged.
- I-PASSBOOK needs **real-time, multi-user chat** for employees, customers and the support pool. Apps Script + Drive JSON is reliable for records, but it is **not a realtime messaging database**: Apps Script has cold starts, request-per-execution quotas, no WebSocket/change-push, and polling Drive every few seconds for every open chat would be slow, quota-heavy and expensive in complexity.
- The planned production Chat transport is **Firebase Realtime Database (RTDB) + Firebase Authentication** on the **Spark (free) plan**, with chat **attachments staying in Google Drive**, not Firebase Storage.
- Already created Firebase project:
  - **Project ID:** `i-passbook-1bac5`
  - **Realtime Database URL:** `https://i-passbook-1bac5-default-rtdb.asia-southeast1.firebasedatabase.app`
  - **RTDB region:** `asia-southeast1` (Singapore)
  - **Plan:** Spark (no billing account / no card)
- A staging Chat UI/backend contract already exists in the app code (`chat.js`, `chat.css`, `tools/chat-server.mjs` is a local staging reference only). Production Chat is **disabled** on the public site (`CONFIG.CHAT_URL` is empty), so no user is currently using Firebase for live chat.
- **Current blocker:** IAM Service Account key creation is blocked by the organisation policy `iam.disableServiceAccountKeyCreation`:
  > `Key creation is not allowed on this service account. Please check if service account key creation is restricted by organization policies.`
- We need the administrator to review this design and choose one of the two authentication-signing options in §9:
  1. **Option 2 (preferred): keyless signing** using IAM Credentials API `signBlob` with least-privilege `Service Account Token Creator` — **no private key is downloaded or stored**.
  2. **Option 1: service-account key exception** for this one project/service account, with key stored in Apps Script Script Properties and rotated — simpler per Firebase docs, but weaker from a key-custody perspective.

---

## 2. Why does I-PASSBOOK need Firebase?

### 2.1 What Chat is for

Chat gives employees, support and customers a direct conversation channel beside the existing IR/passbook record:

- Employees can start internal DMs/group chats with other active employees.
- Support pool members can receive and answer live customer conversations.
- Customers have their own support thread and a shared company thread.
- Chats can be tagged with IR numbers (`IRxxx`) so the conversation context appears beside that ticket and is archived with it.
- Messages, typing state, reads and attachments need to arrive in near real time across devices.

### 2.2 Why Apps Script + Drive alone is not a good fit for realtime chat

| Requirement | Apps Script + Drive JSON |
|---|---|
| Instant message delivery | No push/WebSocket; every client would poll. |
| Concurrent writers | Each open chat polling/writing multiplies executions; Apps Script has execution quotas and script locks. |
| Typing/presence/read receipts | Would require high-frequency polling and conflict handling. |
| Cold start | Apps Script is evicted after idle; the next poll/request pays a cold start, which feels broken in a chat. |
| Drive file store | Drive JSON is excellent as an authoritative record/backup, not as a per-message realtime message queue. |
| Attachments | Drive is the right place and stays the right place. |

We are **not** moving tickets, audit history, users, access control or backups to Firebase. Only live Chat transport/state is being added as a separate service.

### 2.3 Why Firebase Realtime Database + Auth

- **Managed realtime sync** over WebSocket/SSE, offline caching and reconnect built in.
- **Google-owned service**, already inside our Google Workspace/Google Cloud world, with IAM auditability and regional RTDB instance selection.
- **Spark free plan**: no card, no automatic billing; quotas are hard limits rather than surprise bills.
- **Firebase Authentication custom tokens** let us keep I-PASSBOOK's existing Apps Script sign-in (employee Google door / customer portal session) as the only sign-in authority; Firebase only receives a short-lived token for the already-authenticated user.
- **Fine-grained RTDB Security Rules** can enforce per-thread visibility and validation on every read/write, without Cloud Functions (Spark does not include Cloud Functions).
- **No Firebase Storage**: attachments stay in the existing company Drive under existing permissions and existing `By ID/IRxxx/...` folder rules, so we do not duplicate customer files with a second storage vendor.

---

## 3. Current architecture (as-is) and proposed boundary

### 3.1 As-is

```text
Browser / PWA (Cloudflare Pages)
   │
   ├── existing sign-in + session ─────► Google Apps Script (backend.gs)
   │                                      │
   │                                      ├── private Google Drive store (_store/)
   │                                      ├── By ID/IRxxx/ evidence folders
   │                                      └── Sheet/Form intake (client data)
   │
   └── Chat UI (currently hidden on live because CHAT_URL is blank)
```

### 3.2 Planned production Chat boundary

```text
Browser / PWA
   │
   ├─ 1. Existing I-PASSBOOK session (Apps Script auth) ─────┐
   │                                                         ▼
   │                                             Apps Script backend.gs
   │                                              ├─ verifies session + role
   │                                              ├─ mints short-lived Firebase custom token
   │                                              ├─ manages ACL/membership sync + support pool
   │                                              ├─ handles Drive attachment upload/proxy
   │                                              ├─ mirrors/archives chat to Drive (IR folders)
   │                                              └─ nightly backup / health
   │
   ├─ 2. exchange custom token with Firebase Auth
   │      (Identity Toolkit, public Web API key, domain-restricted)
   │
   ├─ 3. realtime reads/writes ───────────────► Firebase Realtime Database
   │                                             (Spark, Singapore)
   │                                             ├─ conversations / messages / typing / readAt
   │                                             ├─ IR tags / ACLs
   │                                             └─ attachment metadata only (no file bytes)
   │
   └─ 4. attachment download/upload ───────────► Apps Script ↔ existing Google Drive
```

**Trust boundary statement:** Firebase is a live messaging transport and live conversation store. Apps Script + Drive remains the identity authority, audit/archive system, attachment custodian and admin control plane. A compromise of a client token can only do what RTDB Rules allow for that user; it cannot read Drive, tickets, audit logs or other threads.

---

## 4. Data model and data minimisation

### 4.1 What goes into Firebase RTDB

Planned data (no file bytes, no credentials):

- Conversation metadata: ID, type (`internal`, `customer_person`, `customer_company`), title, company/customer linkage where needed, member UIDs, IR labels, timestamps, handled-by support member.
- Messages: ID, conversation ID, sender UID/display name/role, text, timestamp, client-generated idempotency ID, attachment metadata references (name, MIME type, size, Drive file ID/access reference — not bytes).
- Per-user read markers (`readAt`), typing indicators, presence/last-seen if retained.
- ACL / visibility records and support-pool membership maintained by Apps Script (read-only to clients).

### 4.2 What does **not** go into Firebase

- Attachment bytes — stay in existing company Google Drive.
- Passwords, OTPs, Apps Script session tokens, service-account keys, Firebase private/admin credentials.
- Ticket/passbook sections, audit trail, user access matrix, backups.
- Customer intake forms and other Sheets data.

### 4.3 Retention / archival

- IR-tagged chats are mirrored/archived into the existing Drive archive tree under the IR's `chat/` folder (`By ID/IRxxx/chat/` in production; the staging server already mirrors to `by-id/<IR>/chat/`), so ticket history survives even if Firebase data is later pruned.
- Proposed retention: keep live RTDB threads only while active; archive IR-tagged threads to Drive; schedule older/non-IR threads per approved retention policy. Final retention length and deletion workflow need admin/legal confirmation (§11).
- Backup: produce periodic Apps Script JSON export into the existing `I-PASSBOOK backups` Drive area (and verify restore) rather than relying only on the Firebase console. Spark has no uptime SLA.

### 4.4 Data residency / privacy flag

The RTDB instance is in **`asia-southeast1` (Singapore)**. The company's Drive/store data is in Google Workspace. If Indrones policy or the DPDP Act/contractual obligations require chat content to remain in India (or in a specific region), that must be decided **before** launch. Alternatives if India residency is mandatory are covered in §12 (for example a Mumbai-region Supabase project or a self-hosted backend). This is an administrator/compliance decision, not a technical default to hide.

---

## 5. Identity, roles and visibility model

### 5.1 Authentication flow (existing sign-in stays authoritative)

1. User signs in as today (employee Google door or customer portal session). Apps Script validates the session and active account.
2. Browser asks Apps Script for a chat token (`chatToken` action, to be implemented).
3. Apps Script verifies role, active status, company and support membership, then mints a **short-lived Firebase custom token** for a stable UID (employee/customer), with minimal custom claims where needed.
4. Browser exchanges the custom token with Firebase Identity Toolkit (using the public Web API key) for a Firebase ID token + refresh token.
5. Realtime access uses the ID token. No Firebase passwords/OTPs are introduced; no one signs in to Firebase directly.

**Revocation:** signing out/disabling an employee in I-PASSBOOK must stop new chat tokens; for immediate revocation, Apps Script updates RTDB ACLs and disables/revokes the Firebase user/refresh tokens. Final implementation will hook this into the existing sign-out/deactivation path.

### 5.2 Conversation visibility matrix (locked product policy)

| Conversation type | Who can read/reply | Important restriction |
|---|---|---|
| **Personal customer thread** (`customer_person`) | The specific customer (matching company + email) and the **support pool** | Other operators in the same customer company **cannot** read another operator's personal thread. |
| **Company group** (`customer_company`) | Customers of that company and the support pool | Shared company-visible support group. |
| **Internal DM / group** (`internal`) | Only listed employee members | Customers can never access internal chats. |
| **IR-tagged context** | Any employee who can already view that IR can see the tagged conversation context (read-only outside the conversation's normal membership) | IR tag never widens edit/reply rights; only support pool can reply in live customer chat, and personal company-operator thread privacy still holds. |
| **Live customer chat replies** | **Only the support pool can reply** to live customer conversations; other employees do not get live customer threads. | Support pool is configured server-side (currently `monish.raza@indrones.com`, `ravi@indrones.com`, `adhik.nair@indrones.com`, `angad.kumbhar@indrones.com`). |

### 5.3 How this is enforced

- Client UI already hides disallowed categories, but **UI is not the security boundary**.
- Apps Script owns an authoritative ACL map in RTDB (e.g. per-conversation membership / support-pool flags), written only by the server-side service identity; clients cannot edit ACL nodes.
- RTDB Security Rules check `auth.uid` against that ACL on every read/write, plus field-level validation and size caps.
- Rules and their tests will be checked into the repo and run against the Firebase Rules emulator before any production deploy. No rules will be “tested live first”.

---

## 6. Security controls planned

### 6.1 Firebase Authentication and API key
- Keep existing I-PASSBOOK authentication; Firebase Auth is used only for custom-token exchange.
- Firebase custom tokens are short-lived, single-user, and minted only after Apps Script session validation.
- Firebase **Web API key is not a secret** by itself; it is an app identifier. Hardening:
  - Restrict the key in Google Cloud Console to **HTTP referrers** for `https://monish-raza-87.github.io/I-PASSBOOK/*` (and explicit staging origin if needed; no wildcard `*` in production).
  - Restrict to only the Firebase Auth APIs required (Identity Toolkit + Secure Token; add Firebase Installations only if using the Firebase SDK).
  - Add only the deployment host to Firebase Auth **Authorized domains**; use a separate project for staging or remove localhost entries before launch.
- No Firebase admin SDK credentials ever ship to the browser.

### 6.2 RTDB Security Rules
- Default deny at the database root; every readable/writable path must be explicitly granted.
- Read/write membership checks via server-managed ACL; clients can never write `acl`, `supportPool`, roles or archive markers.
- Message validation: allowed keys only, string length caps, no arbitrary nested objects, timestamp validation, conversation existence check, sender identity must equal `auth.uid`.
- Attachments: only metadata references written after Apps Script upload; clients cannot write arbitrary Drive URLs.
- Rules reviewed + emulator tests for: customer isolation (including same-company operators), non-support employee denial on customer threads, internal DM isolation, IR access checks, write spoofing, oversized payloads, deletion denial.

### 6.3 Attachment security
- Attachments stay in company Drive under restricted permissions; access goes through Apps Script with session + thread-membership checks (never public “anyone with link” URLs).
- Enforce size/count limits (current staging: max 5 files/message, 20 MB/file); MIME allowlist/validation and filename sanitisation; consider malware/abuse policy for external customer files.
- No Firebase Storage / no public bucket.

### 6.4 Transport and encryption
- All traffic is HTTPS/TLS (Cloudflare Pages is HTTPS; Firebase uses HTTPS/WSS).
- Data at rest is encrypted by Google's managed encryption for Firebase/Drive.
- Avoid long-lived tokens in URLs; prefer Authorization header / Firebase SDK WebSocket over query-string tokens. (This is a specific review point because the staging contract used `EventSource` with a token query parameter; production adapter must not copy that pattern.)

### 6.5 Optional additional hardening
- Firebase App Check (reCAPTCHA v3 / web) can be added after launch to reduce token replay/automated abuse; it complements, never replaces, Auth + RTDB Rules.
- Message length limit (e.g. 8,000 characters) and per-message attachment limits (5 files, 20 MB each) enforced in both UI and server/rules checks.
- Limit Google Cloud/Firebase console access to the smallest admin group; enable/admin-review Cloud Audit Logs; do not give broad Editor/Owner to developers who only need deployment access.

### 6.6 Logging, audit and monitoring
- Existing I-PASSBOOK audit/timeline stays in Drive for section/ticket actions.
- Apps Script `chatToken` mint events, ACL changes and attachment access are logged in Apps Script executions (admin-owned).
- Firebase/Google Cloud audit logs/usage dashboard cover RTDB usage and Auth events; alert on quota/usage anomalies.
- Planned periodic Drive archive/backup + health check, with a documented restore rehearsal.

### 6.7 Kill switch / incident response
- Production Chat is feature-flagged and hidden when `CONFIG.CHAT_URL` is unset. Removing/blanking the config hides Chat immediately; existing messages remain archived in Drive.
- If Firebase credentials or a token are suspected compromised: revoke/delete the service-account key or remove the `signBlob`/Token Creator grant, rotate the public API key/restrictions, disable/delete the Firebase project or RTDB rules to deny-all, and invalidate app sessions. No data in Drive is dependent on Firebase for existing ticket integrity.
- The planned IAM `signBlob` approach is auditable and revocable by removing the IAM role; no long-lived private key to leak.

---

## 7. Free-tier limits, availability and cost guardrails

Checked at planning time against Google/Firebase Spark documentation; confirm current numbers in the console before launch because free-tier terms move.

| Resource | Spark (free) | Fit for I-PASSBOOK |
|---|---|---|
| Billing | No billing account/card | Strongest guard against accidental spend |
| Realtime Database simultaneous connections | **100** | Enough for initial internal staff/support pool; monitor if customer Chat opens broadly. |
| RTDB storage | **1 GiB** | Text/metadata only; attachments are in Drive. Expected well under limit. |
| RTDB download | **10 GiB/month** | Text messages are tiny; monitor usage. |
| Cloud Functions | Not included (paid Blaze required) | We deliberately do not depend on them. |
| Cloud Storage | Not included | Attachments stay in Drive. |
| Uptime SLA | **None on Spark** | Treat as best-effort live layer with Drive archive/backup as durability path. |

**Cost safety:** staying on Spark means no card and hard quota stops rather than unexpected charges. If the project outgrows Spark (e.g. >100 concurrent users or high download), the admin must explicitly approve a paid plan or we switch transport (see §12). We will not enable Blaze silently.

---

## 8. Why not just move everything to Firebase?

We are **not** proposing a full migration. `docs/12 - Backend Hosting Decision.md` decided to keep Apps Script + Drive as the ticket store because:
- Drive store has audit trail, nightly backup with restore rehearsal, private folder conventions, dual-account split and owner-readable files.
- Migrating would lose or require rebuilding those guarantees; this project is not large enough to justify it.
- Firebase is only justified for **Chat** because Chat needs realtime push, transient presence/typing state and low-latency message sync — a different workload from passbook records.

---

## 9. What we need from the administrator

### 9.1 Confirm ownership and project setup
- Confirm project `i-passbook-1bac5` is owned by the **Indrones organisation/Workspace** (not a personal account), or create/transfer it to the company Cloud org.
- Confirm whether a separate **staging Firebase project** should be used for testing (recommended; avoids test data/authorized domains mixing with production).
- Confirm RTDB location **Singapore (`asia-southeast1`)** is acceptable, or raise data-residency requirement before launch.
- Confirm whether Chat launch is internal employees/support only or also customer portal users (affects 100-connection limit, retention and privacy notice).

### 9.2 Choose token-signing method (the actual blocker)
Apps Script needs to create Firebase **custom tokens**. Firebase custom token creation requires signing a JWT. The two safe ways are:

#### Option 2 — Keyless signing via IAM Credentials `signBlob` (recommended)
No service-account key file is created or stored anywhere.

What the administrator needs to do:
1. Enable **IAM Credentials API** (`iamcredentials.googleapis.com`) on project `i-passbook-1bac5` (and any chosen staging project).
2. Identify/create a dedicated service account for I-PASSBOOK signing, e.g. `ipassbook-chat-signer@i-passbook-1bac5.iam.gserviceaccount.com`.
3. Grant only the required signing permission to the identity that executes the Apps Script deployment (currently the script owner/executing Workspace account; confirm exact identity from Apps Script deployment settings):
   - role **Service Account Token Creator** (`roles/iam.serviceAccountTokenCreator`) scoped to that dedicated service account (or the minimal `iam.serviceAccounts.signBlob` permission).
   - If Apps Script itself reads/writes RTDB for ACL/archive work, grant only the specific Firebase/RTDB role needed; do **not** grant Owner/Editor at project level.
4. Add the Apps Script OAuth scope `https://www.googleapis.com/auth/cloud-platform` in the script manifest / re-authorize the script after approval (admin may need to approve re-consent/Workspace OAuth allowlisting).
5. Store non-secret identifiers in Apps Script **Script Properties**:
   - `FIREBASE_PROJECT_ID` = `i-passbook-1bac5`
   - `FIREBASE_DATABASE_URL` = `https://i-passbook-1bac5-default-rtdb.asia-southeast1.firebasedatabase.app`
   - `FIREBASE_SERVICE_ACCOUNT_EMAIL` = the dedicated signer service-account email
   - `FIREBASE_WEB_API_KEY` = public Web API key (restricted as §6.1)
6. No private key is stored. Access is revocable by removing the IAM role; signing calls are auditable in Cloud IAM/audit logs.

**Why admin may prefer Option 2:** it respects the org policy against downloadable service-account keys, avoids secret sprawl/rotation, and limits blast radius if the Apps Script project is ever exposed.

#### Option 1 — Exception for service-account key creation
Appropriate only if IAM Credentials/signBlob route cannot be approved or does not work with Apps Script in your org.

What the administrator would do:
1. Approve a narrow exception to the org policy `iam.disableServiceAccountKeyCreation` for this project/service account (or issue a key under controlled process).
2. Generate a JSON key for the dedicated Firebase service account and place the private key only in Apps Script **Script Properties** (e.g. `FIREBASE_SERVICE_ACCOUNT_JSON`) — never in the repo, frontend, Drive shared files or screenshots.
3. Restrict who can edit the Apps Script project/Script Properties; rotate keys on a schedule (e.g. 90 days) and immediately on any suspected exposure; monitor Cloud audit logs for key creation/use.

**Our recommendation:** Option 2 (keyless `signBlob`). Option 1 carries the exact risk that org policy is designed to avoid. We have not created or stored any key; we stopped at the blocked attempt.

### 9.3 Security approvals/checks before launch
- Review the completed RTDB Security Rules and emulator test results.
- Confirm Google Cloud API key restrictions (HTTP referrers + API scope) and Firebase Auth authorized domains.
- Confirm Drive attachment permissions remain private and access is through Apps Script checks.
- Confirm retention, archival to `By ID/IRxxx/chat/`, backup/export and restore procedure.
- Approve/admin review of support-pool membership and customer/employee privacy notice for chat monitoring/retention.
- Confirm incident/revocation procedure (who disables project/IAM role).
- If any policy requires India-only data residency, stop here and decide alternative in §12 before creating production data.

### 9.4 Information needed back from admin
- Choice: **Option 2** or **Option 1**.
- Confirmation of project ownership / whether to keep `i-passbook-1bac5` and whether a staging project is needed.
- Restricted **Firebase Web API key** (the key itself is public, but admin can create/restrict it).
- The service-account email and IAM grant confirmation for Option 2 (or key delivery process for Option 1).
- Data residency / retention / internal-vs-customer launch decision.

---

## 10. Implementation plan after approval (what will be built)

1. **Firebase project configuration** — SPARK confirmed, RTDB rules deployed with default-deny, Auth authorized domains, restricted Web API key, RTDB emulator rules tests.
2. **Apps Script `chatToken`** — validates current I-PASSBOOK session, active account/role/company/support pool, mints short-lived Firebase custom token using approved signing option; token refresh/revocation hooks; no secrets in client.
3. **ACL/membership sync** — Apps Script owns RTDB ACL, thread membership, support pool, IR visibility; clients read-only on ACL.
4. **`chat.js` production adapter** — replaces staging REST/SSE base with Firebase Auth/RTDB transport; keep existing UI and optimistic send/retry; use Authorization header/Firebase SDK (not token in URL).
5. **Attachments** — existing Drive upload/proxy path with thread-membership check; RTDB stores metadata only; test PDF/image/log upload limits and private access.
6. **Archive, audit and backup** — Apps Script mirrors messages/attachments to Drive `By ID/IRxxx/chat/`; periodic JSON backup + restore rehearsal; retention cleanup per approved policy.
7. **Notifications** — in-app mention/comment/nudge integration where needed; email stays on existing Apps Script rules; no Firebase Cloud Functions.
8. **Security testing** — emulator rules tests, negative tests (cross-company, same-company personal thread isolation, non-support denial, spoofed sender, oversized message/attachment), token expiry/revocation test, offline/reconnect test, quota monitoring.
9. **Pilot** — internal support pool + employees first, then customer portal if approved; keep Chat hidden behind feature/config until pilot passes; rollback = unset `CHAT_URL`/disable flag + archive remains in Drive.

---

## 11. Decision checklist for the administrator

| # | Question | Decision needed |
|---|---|---|
| 1 | Is `i-passbook-1bac5` owned by the Indrones org, and do we need a separate staging project? | Yes/No + project choice |
| 2 | Do we approve **Option 2 keyless `signBlob`** (preferred) or require Option 1 key exception? | Option 2 / Option 1 |
| 3 | RTDB region Singapore acceptable under data policy/DPDP? If not, alternative required before launch. | Accept / Reject |
| 4 | Launch scope: internal employees/support first, or customer chat also at launch? | Scope |
| 5 | Chat retention period + archive-to-Drive requirement; who approves deletion? | Retention policy |
| 6 | Support-pool membership and who may add/remove support agents? | Approval/owner |
| 7 | Restricted Web API key + allowed domains (production only; staging separate). | Key/admin setup |
| 8 | Who owns incident response (revoke IAM/key/disable Firebase) and backup restore review? | Owner |

---

## 12. Alternatives if Firebase cannot be approved

Firebase Spark was chosen as the lowest-code, lowest-cost option, but it is not the only one. If org policy or data residency blocks it, compare:

| Option | Cost / free limits | Pros | Cons / admin considerations |
|---|---|---|---|
| **Firebase RTDB + Auth (Spark)** — proposed | Free; 100 concurrent connections, 1 GiB stored, 10 GiB/month download; no card; no SLA | Google ecosystem, mature realtime, minimal new operations | Singapore region; service-account signing approval needed; 100 concurrent cap on Spark |
| **Cloudflare Workers + Durable Objects (SQLite)** | Free plan: ~100k requests/day, 5 GB storage, WebSocket hibernation, 32,768 connections per object; no inactivity pause | No Google service-account key dependency; global edge; reliable; fully code-owned; no card required on free plan | Must build/maintain small Worker + auth bridge + backup; Cloudflare is a new vendor; data residency/cloud review required |
| **Supabase Free (Postgres + RLS + Realtime)** | Free: 500 MB DB, 2M realtime messages/month, 200 concurrent connections; project pauses after 1 week inactivity (mitigate with scheduled keepalive) | Fastest managed SQL + realtime + admin dashboard; Mumbai region potentially available | Inactivity pause; auth bridge/custom JWT needed; another vendor; verify region/backups |
| **Self-hosted PocketBase / Matrix / custom Node** | Software free; server/bandwidth/maintenance costs | Full control over location | Needs a reliable always-on server, backups, patching, monitoring; not appropriate for a zero-budget no-ops setup without an owner |
| **Apps Script-only polling** | Free | No new vendor | Poor chat UX, quota-heavy, cold starts; rejected for realtime Chat |
| **LiveKit/Ably/Pusher (transport only)** | Free tiers | Good realtime transport | Still need persistence/auth/ACL/archive; more glue than Firebase/Supabase |

**Recommendation order:** proceed with Firebase Option 2 if admin can approve; else **Cloudflare Workers + Durable Objects** as best fully free/no-pause alternative; Supabase Free only if SQL/admin features are worth a keepalive and vendor review.

---

## 13. Evidence and existing references

- `docs/02 - Architecture & Data Flow.md` — existing Apps Script + Drive architecture.
- `docs/04 - Backend API Reference.md` — backend actions, auth/session, audit/backup.
- `docs/10 - Auth & Access Model.md` — existing Roles, departments, customer scope and access model.
- `docs/12 - Backend Hosting Decision.md` — decision to keep Apps Script + Drive as system of record.
- `docs/07 - Known Issues & TODO.md` — backup/archive/audit guarantees and constraints.
- Staging-only chat implementation: `chat.js`, `chat.css`, `tools/chat-server.mjs` (local reference only; not production).
- Planned production files to be added after approval: `backend.gs` `chatToken`/ACL/archive actions, Firebase RTDB rules + tests, `chat.js` adapter, deployment config.

## 14. Pre-launch security audit (Cloudflare security-audit skill)

**Date:** 22 Dec 2026. **Scope:** the complete I-PASSBOOK application code at commit `f83211f` (39 units / 113 files, including `backend.gs`, `app.js`, `portal.js`, `chat.js`, `dataflash.js`, HTML/CSS/PWA and review pages). The audit was read-only and ran with the Cloudflare `security-audit-skill` (skill version `095116d14429`, model `opencode-go/deepseek-v4.1-flash`, reasoning effort high).

### 14.1 Steps and result

- **Completed:** unit review (39/39 units), second check of every finding, cross-unit pass round 1, lifecycle pass (state map + 16 flow reviews), history lens (5 security-fix commits), variant search (10 prompts), consolidated final report.
- **Final consolidated report:** **68 findings** - critical 0, high 18, medium 28, low 22; plus 1 primitive, 7 facts for the owners and 21 refuted / not-security items. Full report (outside this repository): `ipassbook-security-audit/run-1/FINAL-REPORT.md` and `final.json`.
- **Not run / not applicable:** cross-unit round 2 (no context repositories were available; one deployed-settings fact remains for the owner), entry-point pass (optional; not required by the advisor), dependency reachability/OSV and dependency-parser passes (the shipped app has no third-party runtime package lockfile; no dependency sources to fetch).
- **Owner fact to verify:** the Form Responses spreadsheet (`irRepoSheetId`) and legacy workbook (`legacySheetId`) should be confirmed as **Restricted** in Google Drive, shared only with the script owner.

### 14.2 Security fixes applied after the audit

The audit read the pre-fix snapshot; the following fixes are now in the working tree and the full smoke suite passes:

- **Auth and account lifecycle:** customers can no longer update or disable accounts outside their company or staff/admin accounts; portal disablement/purge now revokes sessions, quick-unlock device tokens, outstanding login codes and customer scopes; session minting re-checks that the account still exists and is active inside the same lock (closes disable/purge races); Google handoff codes are bound to a random browser state and re-check account status before minting; malformed/mismatched SSO returns show a normal sign-in error; no client `persistent` flag can extend a session — every sign-in path (email code, Google, quick unlock) gets the same 8h30m absolute lifetime and legacy long-lived session records are capped on read; failed device tokens no longer lock the email out; quick-unlock records are account-bound and cleared on explicit sign-out, and explicit sign-out now revokes the signing-out device's server-side token too (older clients without a device token revoke all account device tokens).
- **Session state and storage:** staff/portal drafts are account-scoped and cleared at sign-out; in-page session end/login resets in-memory IR list, open ticket, corrections, state, log analyser report, comments, staff config caches and the chat overlay; customer accounts cannot open the staff Setup or Log analyser routes; sign-out logout uses `keepalive` so the reload cannot cancel revocation.
- **Token transport:** authenticated frontend reads now POST their token in the request body instead of appending `sessionToken` to GET query strings; the chat client uses `Authorization` headers for API calls, attachment downloads and SSE (fetch-stream instead of a token-bearing EventSource URL); non-raster chat attachments download rather than render inline.
- **Output/XSS:** stored evidence/summary/folder URLs pass the `http(s)` `safeUrl` allowlist before use in links/iframes; public intake summary link is scheme-checked; chat unread count is numeric/escaped; stored flight-log report rendering escapes text and coerces score/parameter/meta numbers before `innerHTML`; vendored SVG illustrations are sanitized at build time with a generated-page guard that also catches slash-delimited handlers; chat API attachment downloads use authenticated fetch.
- **Mail, backup, exports and privacy:** nightly backup root is forced **PRIVATE** (including existing folders), credential stores (`sessions.json`, `devices.json`, `codes.json`, `attempts.json`) are excluded from new backups (rehearsal runs inside the now-private root); spreadsheet cells are neutralised against CSV/formula injection; mail quota counter and per-account quotas are atomic under the script lock with reserved class ceilings; acknowledgement `contactEmail` is validated/limited; comment subject strips CR/LF/control characters; inspector alerts refuse customers and are throttled; feedback testimonial is capped; FAQ/privacy/terms/app/preview pages use self-hosted Inter (`assets/fonts/inter.css`, OFL) so no page contacts Google Fonts; the real customer Gmail address was removed from public test fixtures and a source comment.
- **Data integrity and sentinels:** IR number allocation moved inside the script lock; feedback and portal writes locked and merged so acknowledgements/profiles/fleet survive; company rename migrates/aliases portal records; `restoreField` validates field names and refuses locked Overview intake fields; all `__CONFIG__` writes are admin-only; `__IRS__` keys must be real IR numbers and audit subject names are constrained; saveSection and rateIR re-check permissions/scope inside the lock (rateIR resolves ticket ownership before the lock); portal user add/update re-derives caller and target scope from fresh locked reads and rolls back both users.json and access.json on audit failure; `createIRFromApp` bounds evidence uploads (20 files / 100 MB total) and moves Drive decode/upload work outside the lock; postmaster recipients/authority are resolved inside the lock; deactivated CR departments lose correction/postmaster authority.
- **Log analyser:** FMT redefinitions are bounded and capped; decoded field widths are checked against declared frame length; reserved column names cannot overwrite internal metadata; orphan sync-byte carry is bounded (no quadratic copy); attitude wrap-around is O(1).

### 14.3 Residual limitations and owner actions

- **Deploy order:** paste the updated `backend.gs` into **both** Apps Script deployments first (main backend and the Google door deployment), then push the updated frontend. The frontend now sends authenticated reads as POST FormData (so tokens stay out of URLs/logs), which the old backend does not route; deploying the frontend before the backend would break reads. After deploy, confirm the backup root and dated folders are private. Old backup folders created under the former DOMAIN_WITH_LINK setting can still contain historical session/device/code files - delete old backup folders (or rotate by disabling/re-enabling sessions/devices) as a cleanup.
- **Accepted product decisions:** uploaded evidence and acknowledgement files remain link-readable by design so customers can open Drive links without an app session (documented in `docs/07`); backups of those files inherit the Drive link model. Staff/portal session tokens persist in localStorage with the absolute 8h30m expiry and explicit Sign Out, with no idle timeout (owner's documented trade-off); in-memory and draft state are now account-isolated.
- **Quick unlock:** the local record is cleared on explicit sign-out and account switch, and the backend revokes the signing-out device's enrolled token on explicit sign-out (or all account devices for an older client that cannot name it), plus password reset, disable and purge. Device unlock sessions use the same 8h30m absolute lifetime as every other sign-in. A valid enrolled device token is still a bearer credential for `deviceUnlock` while it remains live; server-side WebAuthn assertion verification remains a follow-up hardening item.
- **Chat:** production Chat remains **disabled** (`CONFIG.CHAT_URL` empty) until the Firebase decision in this document is approved. `tools/chat-server.mjs` remains a loopback-only staging reference; the production Firebase implementation must enforce server-side attachment MIME/`Content-Disposition`/`nosniff`, conversation visibility filters, listener/session TTL and revocation as planned in sections 5-6.

**End of review document.**
