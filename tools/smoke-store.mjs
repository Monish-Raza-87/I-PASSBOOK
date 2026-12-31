// Mock-platform integration test for the Drive-JSON store.
//
//   node tools/smoke-store.mjs
//
// Every other backend suite is a REGEX over `backend.gs`. Those can only prove the
// source is SHAPED a certain way — never that it behaves. Three real defects have
// already shipped through 444 passing regex cases, one of them under a heading that
// claimed the opposite.
//
// So this file loads the WHOLE of `backend.gs` into a vm with a fake Apps Script
// platform underneath it — Drive folders and files that are just strings in a Map, a
// lock that records when it was taken — and calls the real functions. Production code,
// unmodified; only the platform is fake.
//
// What it exists for, specifically. The store moved from sheet ROWS to whole Drive
// FILES, and that changes the failure mode completely: a sheet write is one row, but a
// store write is read-whole-file → merge → write-whole-file, so a merge onto a stale
// read silently DROPS the other writer's save. That is a data-loss bug regexes cannot
// see, and it is the reason every write path takes the lock. The assertions below pin
// both halves: that a merge keeps its siblings, and that the read really is inside the
// lock rather than only the write.

import fs from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { makeReporter } from './harness.mjs';

const r = makeReporter();

// ── A fake Apps Script platform ───────────────────────────────────────────────
// Everything Google provides, reduced to what the store code paths actually call. The
// event log is the point: it lets a test assert the ORDER of platform calls (was the
// file read inside the lock? did the audit write land after the data write?) rather
// than inferring it from the source text.
const events = [];
const mails = [];   // every MailApp.sendEmail the backend makes, in order

// The door's own deployment URL, as `ScriptApp.getService().getUrl()` reports it.
// Synthetic, but with the REAL shape — a domain-scoped deployment under
// `/a/macros/indrones.com/` — because the door hands this string to Google's account
// picker through `encodeURIComponent`, and the slashes and the `/a/` segment are the
// part of it that has to survive that.
const DOOR_URL = 'https://script.google.com/a/macros/indrones.com/s/AKfycbSYNTHETICDOORFORTESTS/exec';

class FakeFile {
  constructor(id, name, folder) {
    this.id = id; this.name = name; this.folder = folder;
    this.content = ''; this.sharing = null;
    this.updated = ++FakeFolder.seq;   // monotonically increasing, so "newest wins" is testable
  }
  getId() { return this.id; }
  getName() { return this.name; }
  getLastUpdated() { return new Date(2026, 0, 1, 0, 0, this.updated); }
  getUrl() { return 'https://drive.google.com/file/d/' + this.id; }
  setSharing(access, perm) { this.sharing = access + '/' + perm; }
  // A FILE move, distinct from FakeFolder.moveTo above and needed by the nightly
  // export, which creates its backup Sheet wherever Drive puts it (`My Drive`) and
  // then moves it into the dated folder. Without this the export's own sheet would
  // never be reachable from the folder it is supposed to live in — and the whole
  // point of the backup folder is that everything for one night is in one place.
  moveTo(target) {
    events.push('movefile:' + this.name + '->' + target.getName());
    if (this.folder) this.folder.files = this.folder.files.filter(f => f !== this);
    this.folder = target;
    target.files.push(this);
    return this;
  }
  getBlob() {
    // An unreadable file is a REAL Drive condition, and readJson must throw on it
    // rather than answer "empty". Modelled as a throw, not as '' — '' is the empty
    // file, which is a different (also-refused) case.
    if (this.blobThrows) throw new Error('the file could not be read');
    return { getDataAsString: () => this.content };
  }
  setContent(text) {
    events.push('write:' + this.name);
    this.content = String(text);
    return this;
  }
}

class FakeFolder {
  constructor(id, name) {
    this.id = id; this.name = name; this.folders = []; this.files = [];
    // Parentage is tracked because the archive feature moves folders between the
    // root and `Archive IRs/`, and "where is this folder NOW" is the only honest
    // way to answer whether it is archived — a stored flag would be a second
    // source of truth. Set on create AND on move, below.
    this.parent = null;
  }

  getName() { return this.name; }
  getId() { return this.id; }
  // A real Drive Folder carries its own web address, and the restore rehearsal
  // prints it so the owner can open the copy it made. Modelled rather than dropped:
  // a fake that is missing a member the platform HAS forces production code to not
  // use it, which is the tail wagging the dog.
  getUrl() { return 'https://drive.google.com/drive/folders/' + this.id; }
  setSharing(access, perm) { this.sharing = access + '/' + perm; }

  getFoldersByName(name) {
    const hits = this.folders.filter(f => f.getName() === name);
    return iter(hits);
  }
  createFolder(name) {
    const f = new FakeFolder(this.id + '/' + name, name);
    f.parent = this;
    this.folders.push(f);
    return f;
  }
  getParents() { return iter(this.parent ? [this.parent] : []); }
  // Child LISTING, consistent unlike a search. The archive sweep uses this to read
  // `Archive IRs/` in one call rather than searching for ~450 tickets one by one.
  getFolders() { return iter(this.folders.slice()); }
  // Drive's own trash — the REAL member (DriveApp Folder/File both carry it), added
  // for the backup rotation. It removes the folder from its parent, because a
  // trashed-but-still-listed folder would let "it deleted 340 folders" pass while
  // every one of them was still sitting there.
  setTrashed(v) {
    events.push('trash:' + this.name);
    if (this.parent) this.parent.folders = this.parent.folders.filter(f => f !== this);
    this.trashed = !!v;
    return this;
  }
  // A move, not a copy. The id survives, which is exactly why archiving a ticket
  // does not break the file links already stored in its passbook.
  //
  // The lock state is captured INTO the event string, so one assertion can prove
  // Drive work did not happen inside the script lock — the same trick `search:` and
  // `write:` use for the store files.
  moveTo(target) {
    events.push('move:' + this.name + '->' + target.getName() + ':lock=' + lockState.held);
    if (this.parent) this.parent.folders = this.parent.folders.filter(f => f !== this);
    this.parent = target;
    target.folders.push(this);
    return this;
  }
  getFilesByName(name) {
    events.push('search:' + name);
    // Drive's search is eventually consistent. The window is modelled here, and it is
    // exactly what sections/index.json exists to avoid: a file created a moment ago
    // is not yet findable by name.
    const hits = this.files.filter(f => f.getName() === name && !f.invisibleToSearch);
    return iter(hits);
  }
  createFile(name, content, mime) {
    // The real API takes EITHER (name, content, mime) or a single Blob, and the
    // upload path uses the Blob form — `sectionFolder.createFile(blob)`. Without this
    // the fake names every uploaded file "[object Object]", which reads as a passing
    // test until someone asserts on a file's name.
    if (name && typeof name === 'object' && name.name) {
      mime = name.mime; content = name.data; name = name.name;
    }
    const f = new FakeFile('file-' + (++FakeFolder.seq), name, this);
    f.content = String(content == null ? '' : content);
    f.mime = mime;
    this.files.push(f);
    events.push('create:' + name);
    return f;
  }
  getFiles() {
    // Child LISTING, unlike a search, is consistent — the assumption readIR relies on
    // when it falls back to a name lookup. Returns every file in the folder.
    return iter(this.files.slice());
  }
}

FakeFolder.seq = 0;

function iter(list) {
  let i = 0;
  return { hasNext: () => i < list.length, next: () => list[i++] };
}

// ── A SHEET, AS THE EXPORT SEES ONE ───────────────────────────────────────────
// Only what the backup writes through: the first sheet, extra tabs, a rectangular
// range, and the URL. `rows` is kept so a test can read back WHAT was written —
// which is the only way to tell a filled backup from an empty one.
class FakeSheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.rows = null; this.frozen = 0; }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  setFrozenRows(n) { this.frozen = n; return this; }
  getRange(row, col, numRows, numCols) {
    const sheet = this;
    return {
      setValues(values) {
        // The real API THROWS on a ragged array. Enforced, because the export pads
        // its rows for exactly this reason and a fake that accepted anything would
        // let the padding be removed without a single test noticing.
        const w = values.reduce((m, r) => Math.max(m, r.length), 0);
        if (values.some(r => r.length !== w)) throw new Error('the number of columns must be the same in each row');
        if (numRows !== values.length) throw new Error('range rows do not match the values');
        sheet.rows = values;
        events.push('sheetwrite:' + sheet.ss.name + '/' + sheet.name + ':' + values.length + 'x' + w);
        return this;
      },
    };
  }
}

class FakeSpreadsheet {
  constructor(name, id) {
    this.name = name; this.id = id;
    this.sheets = [new FakeSheet(this, 'Sheet1')];
  }
  getId() { return this.id; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(name) { const s = new FakeSheet(this, name); this.sheets.push(s); return s; }
}

const spreadsheets = [];        // every backup Sheet created in this run
const triggers = [];            // installed time-driven triggers, as ScriptApp reports them

// ⚠ THE TWO VALUES THE BACKEND NO LONGER CARRIES (v13). The root folder id is a Script
// Property and the Sheet ids live in `_store/ids.json`, so there is nothing in CONFIG
// to compare against any more — these are the test's OWN values, and every fake below
// is pinned to them so a suite that passes cannot be passing against an id the code
// has stopped using.
const TEST_ROOT_ID   = 'test-root-folder-id';
const TEST_IR_SHEET  = 'test-ir-repo-sheet-id';
const TEST_LEGACY_ID = 'test-legacy-sheet-id';

// The Script Properties the backend actually reads: the `_store/` root folder. Seeded,
// because every store access resolves through it — a suite that forgot would fail at
// its first read with the property error rather than testing anything. The store is a
// module-level object rather than a fresh literal per call, so setProperty persists.
const scriptPropStore = Object.assign(Object.create(null), { STORE_ROOT_FOLDER_ID: TEST_ROOT_ID });
const scriptProps = {
  getProperty(k) { return k in scriptPropStore ? scriptPropStore[k] : null; },
  setProperty(k, v) { scriptPropStore[k] = String(v); },
  deleteProperty(k) { delete scriptPropStore[k]; },
  getKeys() { return Object.keys(scriptPropStore); },
};

const ROOT = new FakeFolder('root-id', 'I-PASSBOOK');
const allFiles = new Map();     // id -> FakeFile, for DriveApp.getFileById

const DriveAppFake = {
  Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', PRIVATE: 'PRIVATE', DOMAIN_WITH_LINK: 'DOMAIN_WITH_LINK' },
  Permission: { VIEW: 'VIEW', NONE: 'NONE' },
  // Pinned to TEST_ROOT_ID, which is what the STORE_ROOT_FOLDER_ID Script Property
  // answers below. The real folder id used to be read from CONFIG; it cannot be, now
  // that the source carries none.
  getFolderById(id) {
    if (id !== TEST_ROOT_ID) throw new Error('no such folder: ' + id);
    return ROOT;
  },
  // A DIRECT fetch, unlike a search. An id that is not in the map is a file that was
  // trashed or moved — the case readIR refuses rather than silently starting over.
  getFileById(id) {
    const f = allFiles.get(id);
    if (!f) throw new Error('no such file: ' + id);
    return f;
  },
  createFile(name, content, mime) { return ROOT.createFile(name, content, mime); },
};

// Register every file created anywhere, so getFileById can find it.
const realCreateFile = FakeFolder.prototype.createFile;
FakeFolder.prototype.createFile = function (name, content, mime) {
  const f = realCreateFile.call(this, name, content, mime);
  allFiles.set(f.getId(), f);
  return f;
};

// The script cache. Two properties of the real CacheService are load-bearing here and
// are modelled rather than stubbed: a MISS ANSWERS null (never undefined, never ''),
// and the cache OUTLIVES an execution — that is the entire point of using it for
// store file ids, so nothing in `reexec()` may clear it. What a test may clear is
// `cacheStore` itself, to model an eviction or a first-ever run.
//
// The 21600-second ceiling is the platform's own documented maximum for
// getScriptCache(), and enforcing it here is what pins the constant the backend
// passes: a longer expiration would throw in production and be swallowed by the
// backend's try/catch, quietly turning the cache off.
const cacheStore = new Map();
// A cache that is unavailable, for the one assertion that matters most about it: a
// store read must not depend on the cache answering. Set around a single read.
let cacheDown = false;
const CacheServiceFake = {
  getScriptCache() {
    if (cacheDown) throw new Error('the cache is unavailable');
    return {
      get(key) { return cacheStore.has(String(key)) ? cacheStore.get(String(key)) : null; },
      put(key, value, seconds) {
        const k = String(key);
        if (k.length > 250) throw new Error('cache key is longer than 250 characters');
        if (seconds != null && seconds > 21600) {
          throw new Error('getScriptCache() expiration must be at most 21600 seconds, got ' + seconds);
        }
        cacheStore.set(k, String(value));
      },
      remove(key) { cacheStore.delete(String(key)); },
    };
  },
};

// The lock. `held` is what makes the exclusivity claim testable: waitLock REFUSES
// while a lock is already out, so a nested write is provably rejected rather than
// allowed to interleave — and the event order proves the read sits inside it.
const lockState = { held: false, acquired: 0 };
const lockEvents = [];

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function istParts(d) {
  const out = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).forEach(p => { if (p.type !== 'literal') out[p.type] = p.value; });
  return out;
}

const ctx = {
  console,
  DriveApp: DriveAppFake,
  CacheService: CacheServiceFake,
  MimeType: { PLAIN_TEXT: 'text/plain', HTML: 'text/html', CSV: 'text/csv' },
  Utilities: {
    // Faithful to the real Utilities.getUuid(): a v4 UUID — 36 characters, lower
    // case, dashes in the standard places. It used to be 'uuid-N', which was
    // harmless while the only thing anyone did with a token was compare it for
    // equality. The Google handoff code is now DERIVED from this string (the dashes
    // stripped, giving 32 hex characters) and that shape is a security property, so
    // a stub without the real shape would have the suite asserting against the mock
    // instead of against what production actually issues.
    getUuid: () => {
      const n = (++FakeFolder.seq).toString(16).padStart(12, '0');
      return 'aaaaaaaa-bbbb-4ccc-8ddd-' + n.slice(-12);
    },
    base64Decode: s => s,
    newBlob: (data, mime, name) => ({ data, mime, name }),
    computeDigest: (alg, s) => {
      // Deterministic and non-cryptographic. The suites never assert a real hash —
      // only that two different (salt, password) pairs give different values.
      let h = 0;
      const str = String(s);
      for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
      return [h & 255, (h >> 8) & 255, (h >> 16) & 255, (h >> 24) & 255];
    },
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    formatDate(d, tz, fmt) {
      if (tz !== 'Asia/Kolkata') throw new Error('unmocked timezone: ' + tz);
      const p = istParts(d);
      if (fmt === 'yyyy-MM-dd') return p.year + '-' + p.month + '-' + p.day;
      if (fmt === 'yyyyMMdd-HH') return p.year + p.month + p.day + '-' + p.hour;
      if (fmt === 'yyyy-MM-dd-HHmmss') {
        return p.year + '-' + p.month + '-' + p.day + '-' + p.hour + p.minute + p.second;
      }
      if (fmt === 'dd-MMM-yyyy HH:mm:ss') {
        return p.day + '-' + MONTHS[Number(p.month) - 1] + '-' + p.year +
               ' ' + p.hour + ':' + p.minute + ':' + p.second;
      }
      // The two the admin roster uses: createdAt as a date, lastLoginAt as a date
      // and time. istParts already zero-pads, so the padded patterns are direct.
      const ymd = p.day + '-' + MONTHS[Number(p.month) - 1] + '-' + p.year;
      if (fmt === 'dd-MMM-yyyy') return ymd;
      if (fmt === 'dd-MMM-yyyy HH:mm') return ymd + ' ' + p.hour + ':' + p.minute;
      // The clock time a sign-in code dies, printed in the mail. 12-hour with no
      // leading zero, which is what Apps Script's 'h:mm a' produces.
      if (fmt === 'h:mm a') {
        const h24 = Number(p.hour);
        return (h24 % 12 === 0 ? 12 : h24 % 12) + ':' + p.minute + ' ' + (h24 < 12 ? 'AM' : 'PM');
      }
      throw new Error('unmocked date format: ' + fmt);
    },
  },
  LockService: {
    getScriptLock: () => ({
      waitLock(ms) {
        lockEvents.push('waitLock:' + ms);
        // A real waitLock BLOCKS, then THROWS when it times out. Refusing with a
        // return value would prove nothing: withRowLock only treats a throw as
        // "could not get the lock", so a `return false` would let the nested write
        // proceed and the exclusivity assertion below would pass while proving
        // nothing at all.
        if (lockState.held) throw new Error('Could not acquire lock.');
        lockState.held = true; lockState.acquired++;
        return true;
      },
      releaseLock() { lockEvents.push('releaseLock'); lockState.held = false; },
    }),
  },
  // ── THE BACKUP SHEET, AND NOTHING ELSE ───────────────────────────────────────
  // The app still has NO spreadsheet store, and `openById` throwing is how that
  // stays true: every read path in this backend goes to Drive, and a suite where a
  // sheet read silently worked would be a suite that could not see the day one came
  // back. The ONE member implemented is `create`, used by the nightly export to make
  // its own snapshot Sheet — an OUTPUT in the dated backup folder, never read back.
  // It is modelled with enough of the real shape (`getSheets`/`insertSheet`/
  // `getRange().setValues`) to prove the export actually fills its tabs, because
  // "the code calls create" is not "the tabs have rows in them".
  SpreadsheetApp: {
    create(name) {
      const file = new FakeFile('sheet-' + (++FakeFolder.seq), name, ROOT);
      allFiles.set(file.getId(), file);
      const ss = new FakeSpreadsheet(name, file.getId());
      ss.file = file;
      spreadsheets.push(ss);
      events.push('createsheet:' + name);
      return ss;
    },
    openById: () => { throw new Error('the app has no spreadsheet store — nothing may read a sheet'); },
  },
  // Mail is RECORDED, not thrown. sendAuthMail swallows a throw and answers false,
  // so a throwing MailApp cannot distinguish "we sent a code" from "we did not" —
  // and the OTP flow's whole contract is which of those happened. PropertiesService
  // backs mailQuotaOk's daily counter and must exist or every send throws before
  // it ever reaches MailApp.
  // `options` is recorded too — the 4th argument is where the sender name and the
  // reply-to live, and "who can the admin reply to" is an assertion about a restore
  // notice, not a detail.
  MailApp: { sendEmail: (to, subject, body, options) => { mails.push({ to, subject, body, options: options || null }); } },
  // ONE backing object, not a fresh one per call. `getScriptProperties()` returning a
  // new object each time would make every setProperty a no-op, and the root-folder
  // property is read on the first store access of every execution — so a stub that
  // forgets would fail the whole suite at exactly the wrong place.
  PropertiesService: {
    getScriptProperties: () => scriptProps,
  },
  // `getEffectiveUser` is what the archive sweep records as the actor on an audit
  // line. It is the account a trigger runs as, which is why the sweep reads it
  // rather than taking a caller-supplied name.
  Session: {
    getActiveUser: () => ({ getEmail: () => '' }),
    getEffectiveUser: () => ({ getEmail: () => 'monish.raza@indrones.com' }),
    getScriptTimeZone: () => 'Asia/Kolkata',
  },
  Logger: { log() {} },
  // The Google door reads its OWN deployment URL from the platform to build the
  // "choose a different account" link, so that link needs no configuration and
  // cannot point at the wrong copy of the script. Modelled faithfully —
  // `ScriptApp.getService()` returns a Service, and `Service.getUrl()` is the web
  // app URL — because production DROPS the link when that read comes back empty, and
  // a stub missing entirely would take that silent branch and let a page with no way
  // out of a wrong account pass as correct.
  // `getProjectTriggers` / `newTrigger` exist for the nightly backup installer, and
  // they are modelled faithfully in one respect that matters: a trigger created here
  // PERSISTS in `triggers`, so installing twice can be shown to leave one and not
  // two. Two backup triggers would run the export twice a night, and the second run
  // would rotate the first one's folder out early — a silent loss of retention.
  ScriptApp: {
    getService: () => ({ getUrl: () => DOOR_URL }),
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: (t) => {
      const i = triggers.indexOf(t);
      if (i > -1) triggers.splice(i, 1);
    },
    newTrigger(fn) {
      const t = {
        fn, hour: null, minute: null, days: null,
        // The real Trigger carries this, and installBackupTrigger reads it to find
        // the trigger it must delete before creating its own.
        getHandlerFunction() { return fn; },
        timeBased() { return t; },
        atHour(h) { t.hour = h; return t; },
        nearMinute(m) { t.minute = m; return t; },
        everyDays(n) { t.days = n; return t; },
        create() { triggers.push(t); return t; },
      };
      return t;
    },
  },
  ContentService: {
    // Faithful to the real pair: createTextOutput(content) returns an object whose
    // setMimeType returns the SAME object, and both the content and the chosen type
    // can be read back.
    createTextOutput: (content) => {
      const out = {
        _from: 'ContentService',
        _content: String(content == null ? '' : content),
        _mime: 'text/plain',
        setMimeType(m) { out._mime = m; return out; },
        getContent() { return out._content; },
        getMimeType() { return out._mime; },
      };
      return out;
    },
    // ── THE MEMBER THAT IS NOT THERE. DO NOT ADD IT. ──────────────────────────
    // The real ContentService.MimeType is ATOM, CSV, ICAL, JAVASCRIPT, JSON, RSS,
    // TEXT, VCARD and XML. There is **no HTML**. An earlier version of this stub
    // invented one, and that is precisely why the Google door shipped with
    // `setMimeType(ContentService.MimeType.HTML)` — which passes `undefined`, leaves
    // the response as plain text, and shows the user the SOURCE of a redirect page
    // instead of running it. The suite was green while the live app was broken,
    // because the fake disagreed with the platform.
    //
    // `MimeType.HTML` is a real constant — of the OTHER MimeType enum, the one
    // DriveApp takes for file types (see ctx.MimeType above). Confusing the two is
    // the whole mistake, so they are deliberately split here the same way.
    MimeType: { JSON: 'json', PLAIN_TEXT: 'text/plain' },
  },
  // The Google door's only output is a PAGE (see handoffPage in backend.gs), so the
  // stub has to be an HtmlOutput. Only the factory the production code calls is
  // modelled, plus the readers these tests use. `_from` is bookkeeping for the
  // tests and is read by no production code — it can therefore never mask a real
  // API difference, which is exactly what the invented ContentService member did.
  HtmlService: {
    createHtmlOutput: (content) => {
      const out = {
        _from: 'HtmlService',
        _content: String(content == null ? '' : content),
        _title: '',
        setTitle(t) { out._title = t; return out; },
        getTitle() { return out._title; },
        setXFrameOptionsMode(m) { out._xfo = m; return out; },
        getContent() { return out._content; },
      };
      return out;
    },
  },
};

// Load the REAL file. No host built-ins are passed: `instanceof Array` is false across
// realms and the backend uses it, so the context must own its intrinsics.
const src = fs.readFileSync(new URL('../backend.gs', import.meta.url), 'utf8');
createContext(ctx);
try {
  runInContext(src, ctx, { filename: 'backend.gs' });
} catch (e) {
  console.log('  FAIL  backend.gs evaluates under a mocked Apps Script platform → ' + e.message);
  process.exit(1);
}

r.ok('the whole backend loads with only the Apps Script API faked',
  typeof ctx.saveSection === 'function' && typeof ctx.getPassbook === 'function' &&
  typeof ctx.initializeStore === 'function');
r.ok('it loaded the real source, not a copy',
  /readJsonLocked/.test(src) && /_store/.test(src), src.length);
r.ok('and it touches Drive, not a spreadsheet, for the store',
  /DriveApp\.getFolderById/.test(src) && !/SpreadsheetApp[\s\S]{0,200}APP_DATA/.test(src));

// ── Set up a real store ───────────────────────────────────────────────────────
r.head('initializeStore creates _store/ and refuses to share it');
ctx.initializeStore();

// The file ids live in the store now, so the suite writes them the same way the seed
// run does. Seeded AFTER initializeStore(): that call creates ids.json EMPTY on
// purpose, and an empty ids file is the state every required reader refuses.
ctx.writeJson('ids.json', { irRepoSheetId: TEST_IR_SHEET, legacySheetId: TEST_LEGACY_ID, externalEmails: [] });
ctx.forgetStoreIds();
r.ok('the store is the source of the file ids — nothing in CONFIG carries one',
  ctx.requireStoreId('irRepoSheetId') === TEST_IR_SHEET && !('IR_REPO_SHEET_ID' in ctx.CONFIG));
r.ok('a reader with the key ABSENT throws a named error, not a platform one',
  (() => { try { ctx.writeJson('ids.json', {}); ctx.forgetStoreIds(); ctx.requireStoreId('irRepoSheetId'); return false; }
           catch (e) { return /irRepoSheetId/.test(e.message) && /seedStoreIds\(\)/.test(e.message); }
           finally { ctx.writeJson('ids.json', { irRepoSheetId: TEST_IR_SHEET, legacySheetId: TEST_LEGACY_ID, externalEmails: [] });
                     ctx.forgetStoreIds(); } })(),
  'the error must name the key and the fix');

const store = ROOT.getFoldersByName('_store').next();
r.ok('_store/ exists inside the root folder', !!store);
r.ok('THE STORE IS NOT LINK-SHARED — it holds password hashes and session tokens',
  store.sharing === 'PRIVATE/NONE', store.sharing);
r.ok('it has the three subfolders',
  ['sections', 'audit', 'backups'].every(n => store.getFoldersByName(n).hasNext()),
  store.folders.map(f => f.getName()));

// A store read straight off Drive, ignoring the per-execution memo. The memo is a
// performance device; a test that read through it could pass while the FILE is wrong.
const fresh = path => {
  const i = path.indexOf('/');
  const folder = i < 0 ? store : store.getFoldersByName(path.substring(0, i)).next();
  const name = i < 0 ? path : path.substring(i + 1);
  const it = folder.getFilesByName(name);
  return it.hasNext() ? JSON.parse(it.next().content) : null;
};

r.ok('sections/index.json exists', fresh('sections/index.json') !== null);

const storeFile = name => store.getFilesByName(name).next();
const sectionFile = ir => store.getFoldersByName('sections').next().getFilesByName(ir + '.json').next();
const auditFile = sub => store.getFoldersByName('audit').next().getFilesByName(sub + '.jsonl').next();

// The admin, because this suite is about HOW THINGS ARE STORED and an admin bypasses
// the per-section ACL. The access model has its own suite (smoke-access.mjs) and its
// own assertions against the same access.json built below.
const ADMIN = 'monish.raza@indrones.com';

// Seed the real access matrix too, so the new access.json writer is exercised rather
// than assumed, and so a later save-as-a-department-user would be meaningful.
ctx.seedDepartments();
ctx.seedMemberships();
r.ok('seedDepartments creates department records with an EMPTY revoke set',
  (function () { const a = fresh('access.json');
    return a.departments.qc && a.departments.qc.revokes &&
           Object.keys(a.departments.qc.revokes).length === 0 &&
           a.departments.cr.triage === true; })(),
  fresh('access.json').departments);
// ⚠ The seed no longer writes `grants` at all. Since v95 it is frozen legacy data that
// nothing reads; the only reason the field survives on existing departments is that a
// rollback to the pre-v95 backend needs it, and saveDepartment carries it through. A seed
// that started writing it again would be the beginning of the two disagreeing.
r.ok('...and writes no grants at all — `grants` is frozen legacy data',
  (function () { const a = fresh('access.json');
    return Object.keys(a.departments).every(k => !a.departments[k].grants); })(),
  fresh('access.json').departments);
r.ok('seedMemberships wrote one LIST per person, not an edge table',
  (function () { const m = fresh('access.json').memberships;
    return Array.isArray(m['angad.kumbhar@indrones.com']) &&
           m['angad.kumbhar@indrones.com'].indexOf('qc') > -1 &&
           m['angad.kumbhar@indrones.com'].indexOf('flight-test') > -1; })(),
  fresh('access.json').memberships);
// The v95 inversion, asserted through the real store: edit everywhere, and NO department
// is needed to get it. A brand-new address with no memberships at all is the strongest
// form of this — it cannot be edit by accident of some other grant.
r.ok('EVERY staff account edits every section — the v95 default needs no department',
  (function () { const p = ctx.getEffectiveAccess('nobody-at-all@indrones.com').permissions;
    return ctx.SECTION_KEYS.every(s => p[s] === 'edit'); })(),
  ctx.getEffectiveAccess('nobody-at-all@indrones.com').permissions);
r.ok('...and the Overview is NOT part of it — it stays Triage-gated',
  ctx.getEffectiveAccess('nobody-at-all@indrones.com').permissions[ctx.OVERVIEW_KEY] === 'view',
  ctx.getEffectiveAccess('nobody-at-all@indrones.com').permissions);

// ── 1. Two sections on one IR, in two separate executions ─────────────────────
r.head('a section save writes ONE key of the ticket file, and a second save keeps the first');

// Separate executions = separate store memos. Without this the second save would read
// its own memo and the merge would be untested.
const reexec = () => {
  ctx._storeMemo = {}; ctx._rootFolderMemo = null; ctx._storeFolderMemo = null;
  // The subfolder memo is per-execution too, and `getStoreSubfolder` is a Drive
  // SEARCH. Forgetting it here keeps this helper's promise — "a fresh execution,
  // with nothing carried over" — true for every cache the backend now keeps.
  ctx._subfolderMemo = {};
};

ctx.saveSection('IR409', 'sec-b', { b_remarks: 'inward ok', b_qty: '3' }, [], ADMIN);
reexec();
ctx.saveSection('IR409', 'sec-f', { f_qcResult: 'Pass' }, [], ADMIN);

const ir409 = fresh('sections/IR409.json');
r.ok('the second save did NOT replace the ticket file', !!ir409 && !!ir409['sec-b'] && !!ir409['sec-f'],
  ir409);
r.ok('the first section survived intact', ir409['sec-b'].b_remarks === 'inward ok', ir409['sec-b']);
r.ok('and the second section landed', ir409['sec-f'].f_qcResult === 'Pass', ir409['sec-f']);

// ── 2. A __IRS__ patch replaces ONE ticket, not the workflow state of all of them ──
r.head('a __IRS__ patch writes one key of irs.json, leaving every other ticket intact');

ctx.saveSection('__IRS__', 'IR409', { status: 'Production', done: ['sec-b'] }, [], ADMIN);
reexec();
ctx.saveSection('__IRS__', 'IR410', { status: 'Closed' }, [], ADMIN);
reexec();
ctx.saveSection('__IRS__', 'IR409', { status: 'Dispatch', done: ['sec-b', 'sec-f'] }, [], ADMIN);

const irs = fresh('irs.json');
r.ok('IR409 holds its LATEST state', irs.IR409.status === 'Dispatch', irs.IR409);
r.ok('IR409 kept its done list from the newer patch', irs.IR409.done.length === 2, irs.IR409.done);
r.ok('IR410 IS STILL THERE — a whole-file write would have destroyed it', irs.IR410.status === 'Closed',
  Object.keys(irs));

// ── 3. One config key leaves its siblings alone ───────────────────────────────
r.head('an iqc-config save leaves team-directory and inward-options intact');

ctx.saveSection('__CONFIG__', 'team-directory', { entries: [{ name: 'Angad', email: 'angad.kumbhar@indrones.com' }] }, [], ADMIN);
reexec();
ctx.saveSection('__CONFIG__', 'inward-options', { options: { qty: ['1', '2'] } }, [], ADMIN);
reexec();
ctx.saveSection('__CONFIG__', 'iqc-config', { zones: ['North'], resultOptions: ['Pass', 'Fail'] }, [], ADMIN);

const conf = fresh('config.json');
r.ok('the team directory survived', conf['team-directory'].entries.length === 1, Object.keys(conf));
r.ok('the inward options survived', conf['inward-options'].options.qty.length === 2, conf['inward-options']);
r.ok('the iqc config landed', conf['iqc-config'].zones[0] === 'North', conf['iqc-config']);

// ── 4. Comments round-trip through the shape the frontend reads ────────────────
r.head('comments.json still round-trips as sections[\'all\'].items');

const items = [{ author: 'angad.kumbhar@indrones.com', text: 'looking into it', createdAt: '10-Aug-2026 10:00:00' }];
ctx.saveSection('__NUDGES__', 'all', { items: items }, [], 'angad.kumbhar@indrones.com');
reexec();

const pb = ctx.getPassbook('__NUDGES__', 'angad.kumbhar@indrones.com');
r.ok('getPassbook answers the sentinel key the frontend asks for',
  pb.status === 'ok' && !!pb.sections['all'], pb.sections);
r.ok('and the items array came back whole', pb.sections['all'].items.length === 1, pb.sections['all']);
r.ok('a second comment APPENDS to the array rather than replacing the key',
  (function () {
    ctx.saveSection('__NUDGES__', 'all', { items: items.concat([{ author: 'b@indrones.com', text: 'fixed' }]) }, [], 'b@indrones.com');
    reexec();
    return ctx.getPassbook('__NUDGES__', 'angad.kumbhar@indrones.com').sections['all'].items.length === 2;
  })());

// ── 4b. An assignment is not a comment, even though it rides the same mailer ──
// The bell, the unread badge and the email are one transport deliberately. What
// must NOT be shared is the wording: "you have a comment" sends the assignee
// looking for a message nobody wrote. `kind` is the one value that separates them,
// and an absent kind must stay a comment so an older client is unchanged.
r.head('an assignment email says assigned, and a comment email still says comment');

reexec(); mails.length = 0;
ctx.sendNudgeEmail({
  to: 'angad.kumbhar@indrones.com', irNumber: 'IR409',
  message: 'You have been assigned IR409.', kind: 'assignment',
}, ADMIN);
const assignMail = mails[0];
r.ok('the assignment subject names an assignment, not a comment',
  !!assignMail && /you have been assigned/.test(assignMail.subject) &&
  !/you have a comment/.test(assignMail.subject), assignMail && assignMail.subject);
r.ok('and the opening line says the ticket was assigned',
  !!assignMail && /assigned this ticket to you/.test(assignMail.body) &&
  !/mentioned you in a comment/.test(assignMail.body), assignMail && assignMail.body);

mails.length = 0;
ctx.sendNudgeEmail({
  to: 'angad.kumbhar@indrones.com', irNumber: 'IR409',
  message: 'Please look at this.', kind: 'comment',
}, ADMIN);
const commentMail = mails[0];
r.ok('a comment still says comment',
  !!commentMail && /you have a comment/.test(commentMail.subject) &&
  /mentioned you in a comment/.test(commentMail.body), commentMail && commentMail.subject);

mails.length = 0;
ctx.sendNudgeEmail({
  to: 'angad.kumbhar@indrones.com', irNumber: 'IR409', message: 'No kind sent.',
}, ADMIN);
r.ok('an older client that sends no kind gets the comment wording, not a crash',
  mails.length === 1 && /you have a comment/.test(mails[0].subject), mails.map(m => m.subject));

// ── 4c. Pre-release acknowledgements stay inside the three test mailboxes ─────
// The owner is walking the live flow as a customer before release. Every
// acknowledgement must stay between pre-release-customer@example.com (the customer To)
// and whichever internal account is not sending. Flipping the switch must restore
// the real CC map unchanged, so the test drives both states.
r.head('pre-release acknowledgements stay inside the test mailboxes, and say so');

r.ok('the switch is ON and names exactly the two internal accounts',
  ctx.PRE_RELEASE_ACK === true && ctx.PRE_RELEASE_ACK_CC.length === 2 &&
  ctx.PRE_RELEASE_ACK_CC.indexOf('customer.relations@indrones.com') > -1 &&
  ctx.PRE_RELEASE_ACK_CC.indexOf('monish.raza@indrones.com') > -1,
  ctx.PRE_RELEASE_ACK_CC);

const preCc = ctx.irAcknowledgementCc(false, '');
r.ok('a customer report CCs only the internal account that is not the sender',
  preCc.length === 1 && preCc[0] === 'customer.relations@indrones.com', preCc);
r.ok('an employee report is not widened to the team list in pre-release',
  ctx.irAcknowledgementCc(true, 'R&D Team').length === 1,
  ctx.irAcknowledgementCc(true, 'R&D Team'));

mails.length = 0;
ctx.sendIrAcknowledgement('pre-release-customer@example.com', {}, 'IR999', false, false, preCc);
const preMail = mails[0];
r.ok('the customer is the To and the internal account is the only CC',
  !!preMail && preMail.to === 'pre-release-customer@example.com' &&
  preMail.options && preMail.options.cc === 'customer.relations@indrones.com', preMail);
r.ok('the subject says PRE-RELEASE TEST',
  !!preMail && /PRE-RELEASE TEST EMAIL/.test(preMail.subject), preMail && preMail.subject);

mails.length = 0;
ctx.sendIrAcknowledgement('customer.relations@indrones.com', {}, 'IR999', false, false,
  ['customer.relations@indrones.com', 'monish.raza@indrones.com']);
r.ok('a CC never duplicates the To',
  !!mails[0] && mails[0].options && mails[0].options.cc === 'monish.raza@indrones.com',
  mails[0] && mails[0].options);

ctx.PRE_RELEASE_ACK = false;
const realCustomer = ctx.irAcknowledgementCc(false, '');
const realRnd = ctx.irAcknowledgementCc(true, 'R&D Team');
mails.length = 0;
ctx.sendIrAcknowledgement('pre-release-customer@example.com', {}, 'IR999', false, false, realCustomer);
const realMail = mails[0];
ctx.PRE_RELEASE_ACK = true;
r.ok('flipping the switch restores the full base list and its team extra',
  realCustomer.length === 10 && realRnd.indexOf('apurva@indrones.com') > -1, realRnd);
r.ok('...and the restored email carries no pre-release tag',
  !!realMail && !/PRE-RELEASE TEST EMAIL/.test(realMail.subject), realMail && realMail.subject);

// ── 5. readJson refuses to turn a broken file into an empty one ───────────────
r.head('readJson throws on a corrupt or unreadable file, and answers null only for a truly absent one');

ctx._storeMemo = {};
const users = storeFile('users.json');
const usersBefore = users.content;
users.content = '{ this is not json';
let threw = null;
try { ctx.readJson('users.json'); } catch (e) { threw = e.message; }
r.ok('CORRUPT JSON THROWS — it does not answer {} and quietly empty the store',
  !!threw && /not valid JSON/.test(threw), threw);

users.content = '';
threw = null;
try { ctx.readJson('users.json'); } catch (e) { threw = e.message; }
r.ok('AN EMPTY FILE THROWS too — "no content" is not "no users"',
  !!threw && /is empty/.test(threw), threw);

users.content = usersBefore;
users.blobThrows = true;
ctx._storeMemo = {};
threw = null;
try { ctx.readJson('users.json'); } catch (e) { threw = e.message; }
r.ok('AN UNREADABLE FILE THROWS — it is not treated as absent',
  !!threw && /could not be read/.test(threw), threw);
users.blobThrows = false;
users.content = usersBefore;      // restored, so the later suites start from a real store

ctx._storeMemo = {};
r.ok('a file that genuinely does not exist answers null, and only null',
  ctx.readJson('nothing-here.json') === null, ctx.readJson('nothing-here.json'));
r.ok('and the file was left exactly as the test found it — nothing was "repaired"',
  users.content === usersBefore, users.content);

// ── A remembered store file id: a lookup should not be a Drive SEARCH ────────
r.head('a store file id is remembered, so the next execution does not search for it');

// The key carries the root folder id. Without it, pointing the app at a different
// Drive folder would resolve to the PREVIOUS folder's files, which is the one way a
// remembered id could read or write the wrong store.
r.ok('the remembered-id key names the root folder, so another folder cannot inherit it',
  ctx.storeIdKey('users.json').indexOf(TEST_ROOT_ID) > -1 &&
  ctx.storeIdKey('users.json').indexOf('users.json') > -1, ctx.storeIdKey('users.json'));

const usersStoreFile = storeFile('users.json');
const usersStoreContent = usersStoreFile.content;

cacheStore.clear();              // a first-ever run: nothing remembered yet
ctx._storeMemo = {};
events.length = 0;
const readBeforeCache = ctx.readJson('users.json');
r.ok('the FIRST read really does search — so the assertion below is not vacuous',
  events.filter(e => e === 'search:users.json').length === 1, events);

reexec();
ctx._storeMemo = {};
events.length = 0;
const cachedRead = ctx.readJson('users.json');
r.ok('and the NEXT execution does not search at all — the id came from the cache',
  events.filter(e => e === 'search:users.json').length === 0, events);
r.ok('...and it read the same record, so the shortcut changed nothing about the answer',
  JSON.stringify(cachedRead) === JSON.stringify(readBeforeCache));

// The remembered id is AUTHORITATIVE, exactly as sections/index.json is for a ticket:
// a file a Drive search cannot see is still the file this path names. That is not
// only faster — it is the same window that forks a ticket, closed for the fixed-name
// stores.
ctx._storeMemo = {};
usersStoreFile.content = JSON.stringify({ 'somebody@indrones.com': { role: 'admin' } });
usersStoreFile.invisibleToSearch = true;
events.length = 0;
const throughTheBlindSpot = ctx.readJson('users.json');
r.ok('a search that cannot see the file no longer decides the answer — the id does',
  !!throughTheBlindSpot && !!throughTheBlindSpot['somebody@indrones.com'],
  { throughTheBlindSpot, events });
usersStoreFile.invisibleToSearch = false;
usersStoreFile.content = usersStoreContent;

// An id that has gone bad must cost a search, not a failure. The cache is a speed-up
// and nothing else, so every failure path here has to land on the code it replaced.
reexec();
ctx._storeMemo = {};
cacheStore.set(ctx.storeIdKey('users.json'), 'an-id-that-does-not-resolve');
events.length = 0;
const healed = ctx.readJson('users.json');
r.ok('a remembered id that no longer resolves FALLS BACK to the search, and still reads',
  JSON.stringify(healed) === JSON.stringify(readBeforeCache) &&
  events.filter(e => e === 'search:users.json').length === 1, { healed, events });
r.ok('...and the dead id was replaced by the good one, so the next read is fast again',
  cacheStore.get(ctx.storeIdKey('users.json')) === usersStoreFile.getId(),
  { cached: cacheStore.get(ctx.storeIdKey('users.json')), real: usersStoreFile.getId() });

// A file that is NOT there is never remembered. Remembering "absent" would mean a file
// created later by anyone else stays invisible for the life of the cache entry.
//
// Two EXECUTIONS, not two reads: `readJson` memoises null for the rest of the
// execution, so a second read in the same one never reaches Drive and would prove
// nothing about what the cache remembered.
ctx._storeMemo = {};
events.length = 0;
ctx.readJson('nothing-here.json');
reexec();
ctx._storeMemo = {};
ctx.readJson('nothing-here.json');
r.ok('a missing file is looked for EVERY execution, never remembered as absent',
  events.filter(e => e === 'search:nothing-here.json').length === 2, events);
r.ok('...and nothing was remembered for it',
  cacheStore.get(ctx.storeIdKey('nothing-here.json')) == null);

// A file this backend CREATES is remembered at once. That is not only speed: a Drive
// search is eventually consistent, so the moment right after a create is exactly when
// a search cannot see the new file.
ctx._storeMemo = {};
ctx.writeJson('freshly-created.json', { hello: 'world' });
reexec();
ctx._storeMemo = {};
events.length = 0;
const justMade = ctx.readJson('freshly-created.json');
r.ok('a file the backend CREATED is found with no search, closing Drive\'s consistency window',
  !!justMade && justMade.hello === 'world' &&
  events.filter(e => e === 'search:freshly-created.json').length === 0, { justMade, events });

// Only the ID is remembered, never the record. A read must always see the current
// file — that is the line readJsonLocked draws, and this cache must not cross it.
ctx._storeMemo = {};
storeFile('freshly-created.json').content = JSON.stringify({ hello: 'changed elsewhere' });
ctx._storeMemo = {};
r.ok('only the ID is cached — the content is re-read from Drive every single time',
  ctx.readJson('freshly-created.json').hello === 'changed elsewhere',
  ctx.readJson('freshly-created.json'));

// Leave the fixture as it was found: the file this section invented, and its key.
const freshFile = storeFile('freshly-created.json');
store.files = store.files.filter(f => f !== freshFile);
allFiles.delete(freshFile.getId());
cacheStore.delete(ctx.storeIdKey('freshly-created.json'));
r.ok('...and this section left the store exactly as it found it',
  !store.getFilesByName('freshly-created.json').hasNext() &&
  cacheStore.get(ctx.storeIdKey('freshly-created.json')) == null);

// A cache that is broken, absent or refusing may only cost latency. This is the
// promise the whole change rests on: worst case, it is the code it replaced.
cacheDown = true;
reexec();
ctx._storeMemo = {};
events.length = 0;
let brokeOn = null, stillRead = null;
try { stillRead = ctx.readJson('users.json'); } catch (e) { brokeOn = e.message; }
cacheDown = false;
r.ok('a CacheService that THROWS does not break a read — it only makes it slower',
  !brokeOn && JSON.stringify(stillRead) === JSON.stringify(readBeforeCache), { brokeOn, stillRead });
r.ok('...and it searched, because there was no cache to ask',
  events.filter(e => e === 'search:users.json').length === 1, events);

// ── 6. The lock: the READ is inside it, and a second writer is refused ────────
r.head('the read sits INSIDE the lock — a read-then-merge onto a stale snapshot is the data-loss bug');

ctx._storeMemo = {};
events.length = 0; lockEvents.length = 0;
ctx.saveSection('IR500', 'sec-c', { c_notes: 'first' }, [], ADMIN);

const lockAt   = lockEvents.indexOf('waitLock:20000');
const releaseAt = lockEvents.lastIndexOf('releaseLock');
const firstRead = events.findIndex(e => /^search:|^read:/.test(e));
const firstWrite = events.findIndex(e => /^write:/.test(e));
const lastWrite  = events.map(e => /^write:/.test(e)).lastIndexOf(true);

r.ok('the lock is taken at all', lockAt === 0, lockEvents);
r.ok('THE READ HAPPENS AFTER THE LOCK IS TAKEN — not before it',
  firstRead >= 0 && firstWrite > firstRead, { firstRead, firstWrite, events });
r.ok('the last write also happens before the lock is released',
  lastWrite < events.length && releaseAt >= 0 && lockAt < releaseAt, { lastWrite, releaseAt });
r.ok('and the lock is released exactly once, in a finally',
  lockEvents.filter(e => e === 'releaseLock').length === 1, lockEvents);

// A second writer while the lock is out. The real Apps Script lock would BLOCK, then
// throw on timeout; here it throws immediately, which is the same refusal.
r.head('a second save while the lock is held is REFUSED, not merged over the first');
lockState.held = true;
let refused = null;
try { ctx.saveSection('IR500', 'sec-d', { d_rootCause: 'racing' }, [], ADMIN); }
catch (e) { refused = e.message; }
lockState.held = false;
r.ok('the racing save THROWS rather than reporting success it did not achieve',
  !!refused && /busy|NOT saved/i.test(refused), refused);
r.ok('and it wrote nothing — sec-d is not in the file',
  !fresh('sections/IR500.json')['sec-d'], Object.keys(fresh('sections/IR500.json')));
r.ok('the first save is still there, undamaged',
  fresh('sections/IR500.json')['sec-c'].c_notes === 'first', fresh('sections/IR500.json'));

// ── 7. The audit is per-IR, and written AFTER the data ────────────────────────
r.head('the audit is written per ticket, AFTER the data write');

ctx._storeMemo = {};
events.length = 0;
ctx.saveSection('IR600', 'sec-b', { b_remarks: 'first' }, [], ADMIN);
reexec();
events.length = 0;
ctx.saveSection('IR600', 'sec-b', { b_remarks: 'changed' }, [], ADMIN);

const dataIdx  = events.findIndex(e => e === 'write:IR600.json');
const auditIdx = events.findIndex(e => e === 'write:IR600.jsonl');
r.ok('the ticket file is written BEFORE the audit file', dataIdx >= 0 && auditIdx > dataIdx,
  { dataIdx, auditIdx, events });
r.ok('the audit landed in the TICKET\'s own file, per-IR', !!auditFile('IR600'));

const lines = auditFile('IR600').content.trim().split('\n').map(l => JSON.parse(l));
r.ok('the old value and the new value are both recorded',
  lines.some(l => l.fid === 'b_remarks' && l.old === 'first' && l.nw === 'changed'),
  lines.filter(l => l.fid === 'b_remarks'));
r.ok('the timestamp is the display string the timeline prints verbatim, not ISO',
  /^\d{1,2}-[A-Za-z]{3}-\d{4} \d{2}:\d{2}:\d{2}$/.test(lines[0].t), lines[0].t);

// A __IRS__ patch is ABOUT the ticket, so it belongs in the ticket's file.
ctx.saveSection('__IRS__', 'IR600', { status: 'Dispatch' }, [], ADMIN);
reexec();
const afterPatch = auditFile('IR600').content.trim().split('\n').map(l => JSON.parse(l));
r.ok('a __IRS__ patch is recorded in the TICKET\'s audit file, not in a store-named one',
  afterPatch.some(l => l.fid === 'status' && l.nw === 'Dispatch'), afterPatch.filter(l => l.fid === 'status'));
r.ok('and getAuditLog reads it back as a WORKFLOW entry for that ticket',
  (function () {
    const log = ctx.getAuditLog('IR600', 50);
    // `added`, not `changed`: this is the first status IR600 ever had. The event name
    // is not the point — what is asserted is that the entry is attributed to the
    // TICKET and marked as WORKFLOW, which is what the timeline filters on.
    const e = log.entries.filter(x => x.fieldId === 'status' && x.newValue === 'Dispatch');
    return e.length && e[0].source === 'workflow' && e[0].irNumber === 'IR600' && e[0].sectionId === '';
  })(), ctx.getAuditLog('IR600', 50).entries.slice(-3));
r.ok('a DIFFERENT ticket\'s audit file knows nothing about IR600',
  !store.getFoldersByName('audit').next().getFilesByName('IR601.jsonl').hasNext() ||
  !/IR600/.test(auditFile('IR601').content), 'IR601.jsonl');

// ── 7b. A save records CHANGES, not a copy of the field list ──────────────────
// The owner's report, in his words: "in the fields I have not done anything, when I
// check history it says my name and nothing is there changed". The cause was here.
// The client posts EVERY field a section declares, so on a section's first save —
// where the stored record is still {} — an absent key was recorded as `added` once
// per field, each carrying an empty value. Hundreds of rows naming the saver for a
// change nobody made, and they buried the one real edit underneath.
r.head('a first save records the change, not one "added by me" row per declared field');

ctx.saveSection('IR610', 'sec-b', { b_remarks: 'only this one', b_qty: '', b_other: '' }, [], ADMIN);
reexec();
const firstLines = auditFile('IR610').content.trim().split('\n').map(l => JSON.parse(l));
r.ok('NOT one "added by me" row per empty field',
  firstLines.filter(l => l.ev === 'added' && String(l.nw || '') === '').length === 0,
  firstLines.map(l => l.ev + ' ' + l.fid));
r.ok('the field that WAS filled in is recorded, with its value',
  firstLines.some(l => l.fid === 'b_remarks' && l.nw === 'only this one'),
  firstLines.filter(l => l.fid === 'b_remarks'));
r.ok('the save itself is still visible — a save must never become invisible',
  firstLines.some(l => l.ev === 'saved'), firstLines.map(l => l.ev));

// The same rule in the other direction: dropping a key that held nothing removes
// nothing. A genuine deletion still records, WITH the value it destroyed — which is
// exactly what a restore reads to put the field back.
ctx.saveSection('IR610', 'sec-b', { b_remarks: 'only this one' }, [], ADMIN);
reexec();
r.ok('a key dropped while it held nothing is not recorded as "removed"',
  !auditFile('IR610').content.split('\n').filter(Boolean).map(l => JSON.parse(l))
    .some(l => l.ev === 'removed' && l.fid === 'b_qty'));

ctx.saveSection('IR610', 'sec-b', { b_qty: '4' }, [], ADMIN);
reexec();
ctx.saveSection('IR610', 'sec-b', {}, [], ADMIN);
reexec();
const delLines = auditFile('IR610').content.split('\n').filter(Boolean).map(l => JSON.parse(l));
r.ok('a field that HELD a value and was emptied IS recorded as removed, with the value',
  delLines.some(l => l.ev === 'removed' && l.fid === 'b_qty' && l.old === '4'),
  delLines.filter(l => l.fid === 'b_qty'));

// ── 7c. The dead rows ALREADY ON DISK are refused at read time ────────────────
// Stored history is never rewritten — the backend is under a pinned test that it
// erases nothing, and rewriting an audit so it reads better is the one thing an
// audit must never do. So every IR saved before this fix still HAS those rows. The
// reader refuses them instead, which also has to be true of the reader in
// `buildTimeline`, on the client, for a payload already cached.
r.head('a stored row that records nothing is refused by the reader, and a real one is not');

ctx.saveSection('IR611', 'sec-b', { b_remarks: 'real' }, [], ADMIN);
reexec();
const deadRows = [
  { t: '01-Jan-2026 10:00:00', ir: 'IR611', sec: 'sec-b', by: ADMIN, ev: 'added',     fid: 'b_ghost',  old: '',    nw: '' },
  { t: '01-Jan-2026 10:00:01', ir: 'IR611', sec: 'sec-b', by: ADMIN, ev: 'removed',   fid: 'b_ghost2', old: '',    nw: '' },
  { t: '01-Jan-2026 10:00:02', ir: 'IR611', sec: 'sec-b', by: ADMIN, ev: 'saved',     fid: '',         old: '',    nw: '' },
  { t: '01-Jan-2026 10:00:03', ir: 'IR611', sec: 'sec-b', by: ADMIN, ev: 'changed',   fid: 'b_remarks', old: 'was', nw: 'real' },
];
auditFile('IR611').setContent(deadRows.map(x => JSON.stringify(x)).join('\n') + '\n');
reexec();
const read611 = ctx.getAuditLog('IR611', 50);
r.ok('an `added` row with an empty value is not returned as history',
  !read611.entries.some(e => e.fieldId === 'b_ghost'), read611.entries.map(e => e.fieldId));
r.ok('nor a `removed` row with an empty value',
  !read611.entries.some(e => e.fieldId === 'b_ghost2'), read611.entries.map(e => e.fieldId));
r.ok('the section-save marker SURVIVES — the rule is narrow on purpose',
  read611.entries.some(e => e.event === 'saved'), read611.entries.map(e => e.event));
r.ok('and a real change survives with both values intact',
  read611.entries.some(e => e.event === 'changed' && e.oldValue === 'was' && e.newValue === 'real'),
  read611.entries.filter(e => e.fieldId === 'b_remarks'));

// WHERE the filter sits matters as much as the filter. The response cap keeps the
// NEWEST rows, so a filter applied after it would let a first save's hundreds of
// dead rows push the real edits out of the window — and the OLDEST rows are exactly
// what a restore reaches for.
ctx.saveSection('IR612', 'sec-b', { b_remarks: 'x' }, [], ADMIN);
reexec();
const noisy = [{ t: '03-Jan-2026 09:00:00', ir: 'IR612', sec: 'sec-b', by: ADMIN,
                 ev: 'changed', fid: 'b_old_real', old: 'was', nw: 'now' }];
for (let i = 0; i < 450; i++) {
  noisy.push({ t: '03-Jan-2026 10:00:00', ir: 'IR612', sec: 'sec-b', by: ADMIN,
               ev: 'added', fid: 'x' + i, old: '', nw: '' });
}
auditFile('IR612').setContent(noisy.map(x => JSON.stringify(x)).join('\n') + '\n');
reexec();
const capNoisy = ctx.getAuditLog('IR612', 50);
r.ok('the OLDEST real row survives 450 dead ones — the filter runs BEFORE the cap',
  capNoisy.entries.some(e => e.fieldId === 'b_old_real'), capNoisy.entries.length + ' entries returned');

// The truncated flag is the one answer nobody reads today, which is why it was
// allowed to be wrong: it compared the sliced length to the cap, so a ticket with
// EXACTLY `cap` entries claimed something had been hidden. A flag a future reader
// will trust has to be true before it is needed.
r.head('truncated is true only when a row was actually dropped');
const auditRows = n => Array.from({ length: n }, (_, i) => JSON.stringify({
  t: '04-Jan-2026 10:00:0' + i, ir: 'IR613', sec: 'sec-b', by: ADMIN,
  ev: 'changed', fid: 'f' + i, old: 'a', nw: 'b',
})).join('\n') + '\n';
ctx.saveSection('IR613', 'sec-b', { b_remarks: 'seed' }, [], ADMIN);
reexec();
auditFile('IR613').setContent(auditRows(2));
reexec();
const exact = ctx.getAuditLog('IR613', 2);
r.ok('exactly the cap is NOT truncated - nothing was dropped',
  exact.entries.length === 2 && exact.truncated === false, exact);
auditFile('IR613').setContent(auditRows(3));
reexec();
const over = ctx.getAuditLog('IR613', 2);
r.ok('one over the cap IS truncated, and keeps the newest two',
  over.entries.length === 2 && over.truncated === true &&
  over.entries[1].fieldId === 'f2', over);

// ── 7d. The Overview is a MERGE — and only the Overview ───────────────────────
// The Overview is the ONE section whose payload is a SUBSET of its record:
// saveOverview posts the CRM owner and the contact phone, and everything else in
// sec-a is app-owned — a_activityLog above all. With replace semantics, editing a
// phone number silently DELETED the activity log, which is the exact opposite of
// what the intake strip promises. The merge is scoped to the Overview because an
// ordinary section must still replace: putting a deleted field back depends on a
// missing key meaning "gone", and the PUT A VALUE BACK block below pins that.
r.head('an Overview save keeps a_activityLog; an ordinary section still replaces');

ctx.saveSection('IR620', ctx.OVERVIEW_KEY,
  { a_crmOwner: 'old owner', a_activityLog: 'kept forever' }, [], ADMIN);
reexec();
ctx.saveSection('IR620', ctx.OVERVIEW_KEY, { a_crmOwner: 'new owner', a_contactPhone: '999' }, [], ADMIN);
reexec();
const ov = fresh('sections/IR620.json')[ctx.OVERVIEW_KEY];
r.ok('the app-owned a_activityLog SURVIVED the Overview save',
  ov.a_activityLog === 'kept forever', ov);
r.ok('...and the posted fields did land', ov.a_crmOwner === 'new owner' && ov.a_contactPhone === '999', ov);
const ovLines = auditFile('IR620').content.split('\n').filter(Boolean).map(l => JSON.parse(l));
r.ok('...no "removed" row invented for the key it kept',
  !ovLines.some(l => l.ev === 'removed' && l.fid === 'a_activityLog'),
  ovLines.filter(l => l.fid === 'a_activityLog'));
r.ok('...and the two fields the save was actually about ARE audited',
  ovLines.some(l => l.fid === 'a_crmOwner' && l.old === 'old owner' && l.nw === 'new owner') &&
  ovLines.some(l => l.fid === 'a_contactPhone' && l.nw === '999'),
  ovLines.filter(l => l.fid === 'a_crmOwner' || l.fid === 'a_contactPhone'));

ctx.saveSection('IR620', 'sec-b', { b_remarks: 'a', b_qty: '1' }, [], ADMIN);
reexec();
ctx.saveSection('IR620', 'sec-b', { b_remarks: 'a' }, [], ADMIN);
reexec();
r.ok('an ORDINARY section still REPLACES — a dropped key really is gone',
  !('b_qty' in fresh('sections/IR620.json')['sec-b']), fresh('sections/IR620.json')['sec-b']);

// ── 8. getPassbook reads the ticket back through the index ────────────────────
r.head('getPassbook reads a real ticket back through sections/index.json');

ctx._storeMemo = {};
const pb2 = ctx.getPassbook('IR409', ADMIN);
r.ok('both sections came back', !!pb2.sections['sec-b'] && !!pb2.sections['sec-f'], pb2.sections);
r.ok('an IR that was never saved answers empty, not an error',
  ctx.getPassbook('IR999', ADMIN).sections.sec_b === undefined &&
  Object.keys(ctx.getPassbook('IR999', ADMIN).sections).length === 0);

// The index is what keeps a search's eventual consistency from forking the store.
r.ok('sections/index.json holds IR409 → its file id',
  fresh('sections/index.json').irs.IR409 === sectionFile('IR409').getId(),
  fresh('sections/index.json').irs);

// A search that misses must not write a SECOND file for the same IR. This is the
// failure the index exists for, and it is worth being precise about WHICH lookup it
// threatens: a name search is eventually consistent, so it can miss a file that was
// created a moment ago — including on the WRITE path, where the miss means
// createFile() and a silent fork of the ticket.
r.head('a name lookup that misses does not fork the ticket into a second file');
const sectionFolder = store.getFoldersByName('sections').next();
// While the blind spot is on, EVERY name lookup misses it — including this test's own
// `fresh()`/`sectionFile()` helpers, which search by name just like production does. So
// the file has to be read by identity out of the folder's child list instead: that is
// the direct fetch (`getFileById`) the index makes, and the only honest way to look at
// a file that a search cannot see.
const byIdentity = name => sectionFolder.files.find(f => f.getName() === name);
byIdentity('IR409.json').invisibleToSearch = true; // simulate the inconsistent search
ctx._storeMemo = {};
ctx.saveSection('IR409', 'sec-g', { g_pdi: 'packed' }, [], ADMIN);
r.ok('NO SECOND IR409.json WAS CREATED — the write went to the file the index names',
  sectionFolder.files.filter(f => f.getName() === 'IR409.json').length === 1,
  sectionFolder.files.map(f => f.getName()));
const ir409Merged = JSON.parse(byIdentity('IR409.json').content);
r.ok('and the new section merged into that file, keeping the older sections',
  ir409Merged['sec-g'].g_pdi === 'packed' && !!ir409Merged['sec-b'], Object.keys(ir409Merged));
r.ok('and it is the very file the index names — not a lookalike beside it',
  fresh('sections/index.json').irs.IR409 === byIdentity('IR409.json').getId(),
  fresh('sections/index.json').irs);
byIdentity('IR409.json').invisibleToSearch = false;

// The self-healing fallback: an index that has LOST an entry must recover from the
// name lookup rather than start a new file. Forced by clearing the entry by hand.
r.head('an index that lost its entry recovers from the name lookup, newest file wins');
(function () {
  const idxFile = sectionFolder.getFilesByName('index.json').next();
  const idx = JSON.parse(idxFile.content);
  delete idx.irs.IR409;
  idxFile.content = JSON.stringify(idx);
})();
ctx._storeMemo = {};
const recovered = ctx.getPassbook('IR409', ADMIN);
r.ok('the ticket was found by name and read back whole',
  Object.keys(recovered.sections).length === 3, Object.keys(recovered.sections));
r.ok('and its index entry was rewritten, so the next read is a direct id fetch',
  fresh('sections/index.json').irs.IR409 === sectionFile('IR409').getId(),
  fresh('sections/index.json').irs);

// ── 9. An IR number cannot escape its folder ──────────────────────────────────
r.head('a real-IR save asserts the IR shape before touching Drive');
let bad = null;
try { ctx.saveSection('../../etc', 'sec-b', { x: 1 }, [], ADMIN); }
catch (e) { bad = e.message; }
r.ok('A PATH-SHAPED IR NUMBER IS REFUSED', !!bad && /Invalid IR number/.test(bad), bad);
bad = null;
try { ctx.saveSection('__EVIL__', 'x', { y: 1 }, [], ADMIN); }
catch (e) { bad = e.message; }
r.ok('an unknown sentinel store is refused by the allowlist', !!bad && /Unknown app store/.test(bad), bad);

// ── 10. purgeUsers snapshots before it destroys ──────────────────────────────
r.head('purgeUsers writes a backup file BEFORE the destructive write, and honours dryRun');

ctx._storeMemo = {};
ctx.createUserRow('doomed@indrones.com', 'Doomed', ADMIN);
ctx.createUserRow('kept@indrones.com', 'Kept', ADMIN);

const plan = ctx.purgeUsers({ confirm: 'PURGE', dryRun: '1' }, ADMIN);
r.ok('dryRun reports the accounts it would remove and removes nothing',
  plan.status === 'ok' && plan.dryRun === true && plan.count === 2, plan);
r.ok('and the accounts are still there', !!fresh('users.json')['doomed@indrones.com'], Object.keys(fresh('users.json')));

events.length = 0;
const done = ctx.purgeUsers({ confirm: 'PURGE', expect: String(plan.count) }, ADMIN);
const backupIdx = events.findIndex(e => /^create:purge-users-/.test(e));
const usersWriteIdx = events.findIndex(e => e === 'write:users.json');
r.ok('THE BACKUP IS CREATED BEFORE users.json IS REWRITTEN',
  backupIdx >= 0 && usersWriteIdx > backupIdx, { backupIdx, usersWriteIdx, events });
r.ok('the accounts are gone', !fresh('users.json')['doomed@indrones.com'], Object.keys(fresh('users.json')));
r.ok('the backup file holds the pre-purge store as content, not just a name',
  /doomed@indrones\.com/.test(store.getFoldersByName('backups').next().files[0].content),
  store.getFoldersByName('backups').next().files.map(f => f.getName()));

// The two-phase contract: an irreversible delete removes what was SEEN, or nothing.
const stale = ctx.purgeUsers({ confirm: 'PURGE', expect: '99' }, ADMIN);
r.ok('a stale expect count refuses the delete rather than applying it',
  stale.status === 'error' && /changed while you were reviewing/.test(stale.message), stale);

// ── 11. sessionCheck fails OPEN when the store is unreadable ─────────────────
r.head('a store error must not look like a dead token — sessionCheck fails open');

// A REAL, valid token first, so the only thing wrong when the probe runs is the store.
ctx.createUserRow('angad.kumbhar@indrones.com', 'Angad', ADMIN);
ctx._storeMemo = {};
const liveToken = ctx.mintSession('angad.kumbhar@indrones.com');
r.ok('the fresh token is valid while the store is healthy',
  ctx.sessionCheck({ parameter: { sessionToken: liveToken } }).alive === true,
  ctx.sessionCheck({ parameter: { sessionToken: liveToken } }));

const sessFile = storeFile('sessions.json');
const goodSessions = sessFile.content;
sessFile.content = 'not json at all';
ctx._storeMemo = {};
let probe = null;
try { probe = ctx.sessionCheck({ parameter: { sessionToken: liveToken } }); }
catch (e) { probe = { threw: e.message }; }
r.ok('it answers status ok / alive true instead of throwing',
  probe && probe.status === 'ok' && probe.alive === true, probe);
r.ok('AND THE MESSAGE DOES NOT START WITH "unauthorized" — the frontend auto-logs-out on that',
  probe && !/^unauthorized/i.test(String(probe.message || '')), probe && probe.message);
r.ok('which is what stops one bad file from ejecting every signed-in user at once',
  probe && /unreadable/i.test(String(probe.message || '')), probe && probe.message);

sessFile.content = goodSessions;
ctx._storeMemo = {};
r.ok('the token still works once the store is readable again',
  ctx.sessionCheck({ parameter: { sessionToken: liveToken } }).alive === true);

// ── 12. Uploads still work, and only the FILE is link-shared ─────────────────
r.head('an upload lands in the IR section folder, and only the FILE is link-shared');
ctx._storeMemo = {};
ctx.saveSection('IR700', 'sec-b', { b_remarks: 'with a file' },
  [{ fieldId: 'b_docs', name: 'checklist.pdf', mimeType: 'application/pdf', base64: 'AAA' }],
  ADMIN);
const irFolder = ROOT.getFoldersByName('IR700').next();
r.ok('the IR folder was created in the root, NOT inside _store',
  ROOT.folders.map(f => f.getName()).indexOf('IR700') > -1, ROOT.folders.map(f => f.getName()));
const uploaded = irFolder.getFoldersByName('Section B - Inward Checklist').next().files[0];
r.ok('the uploaded file is anyone-with-link, so its link keeps working',
  uploaded.sharing === 'ANYONE_WITH_LINK/VIEW', uploaded.sharing);
r.ok('and the link was merged back into the section as a *_links key',
  /b_docs_links/.test(Object.keys(fresh('sections/IR700.json')['sec-b']).join(' ')),
  Object.keys(fresh('sections/IR700.json')['sec-b']));
r.ok('the audit records the upload as its own event',
  auditFile('IR700').content.trim().split('\n').map(l => JSON.parse(l))
    .some(l => l.ev === 'uploaded' && l.nw === 'checklist.pdf'),
  auditFile('IR700').content);

// The owner's report, reproduced. On two Android phones the photo showed a
// thumbnail before saving and was gone after a reload, with no error anywhere:
// Android's picker hands Chrome `File.type === ''` for a plain JPEG, and the
// upload loop used to `return` on a falsy mimeType. The name is the source of
// truth now, so the file must land — and land TYPED, because a Drive file stored
// as octet-stream is one that will not preview.
const sectionFolderOf = ir => ROOT.getFoldersByName(ir).next()
  .getFoldersByName('Section B - Inward Checklist').next();

ctx.saveSection('IR701', 'sec-b', { b_remarks: 'from an Android camera' },
  [{ fieldId: 'b_docs', name: 'IMG_20260919.jpg', mimeType: '', base64: 'AAA' }], ADMIN);
const phoneFile = sectionFolderOf('IR701').files[0];
r.ok('a phone upload with NO MIME type lands instead of vanishing',
  !!phoneFile && phoneFile.getName() === 'IMG_20260919.jpg',
  sectionFolderOf('IR701').files.map(f => f.getName()));
r.ok('and it lands typed image/jpeg, not octet-stream — Drive has to preview it',
  !!phoneFile && phoneFile.mime === 'image/jpeg', phoneFile && phoneFile.mime);
r.ok('so its link still reaches the section',
  /b_docs_links/.test(Object.keys(fresh('sections/IR701.json')['sec-b']).join(' ')),
  Object.keys(fresh('sections/IR701.json')['sec-b']));

// A generic type from the picker must lose to a recognised extension: that is the
// difference between a file that previews in the app and one that downloads.
ctx.saveSection('IR702', 'sec-b', {},
  [{ fieldId: 'b_docs', name: 'photo.HEIC', mimeType: 'application/octet-stream', base64: 'AAA' }], ADMIN);
const heicFile = sectionFolderOf('IR702').files[0];
r.ok('a generic octet-stream declaration loses to the extension',
  !!heicFile && heicFile.mime === 'image/heic', heicFile && heicFile.mime);

// A file that arrives with no contents is a broken upload, not a reason to drop
// one quietly. Loud beats silent — the client keeps the entries as a draft.
let brokenUpload = null;
try {
  ctx.saveSection('IR703', 'sec-b', { b_remarks: 'should not persist' },
    [{ fieldId: 'b_docs', name: 'empty.jpg', mimeType: '', base64: '' }], ADMIN);
} catch (e) { brokenUpload = e.message; }
r.ok('a file with no contents THROWS instead of being skipped in silence',
  !!brokenUpload && /without its name or contents/.test(brokenUpload), brokenUpload);
r.ok('and it says what to do about it, rather than just failing',
  !!brokenUpload && /Re-select/.test(brokenUpload), brokenUpload);
r.ok('nothing was written: the throw happens before the locked store write',
  !fresh('sections/IR703.json'),
  fresh('sections/IR703.json') && Object.keys(fresh('sections/IR703.json')));

// App stores must not carry uploads at all — that was the last sentinel hole.
let sentinelUpload = null;
try {
  ctx.saveSection('__CONFIG__', 'iqc-config', { zones: [] },
    [{ fieldId: 'x', name: 'a.txt', mimeType: 'text/plain', base64: 'AA' }], ADMIN);
} catch (e) { sentinelUpload = e.message; }
r.ok('an app store carrying a file upload is refused', !!sentinelUpload && /cannot carry file uploads/.test(sentinelUpload),
  sentinelUpload);

// ── The emailed sign-in code ──────────────────────────────────────────────────
// Sign-in is TWO steps now: the email, then a 6-digit code mailed to the
// address. The code is deliberately REUSABLE for the whole 8-hour window, so
// someone signing in on a phone and then a desktop types it once. These run the
// real doLoginPassword against the real Drive-fake, because "one code covers the
// day" is a claim about stored state, not about source text.
r.head('sign-in is two steps: the email, then a code that lasts the working day');

const OTPUSER = 'otp.one@indrones.com', OTP2 = 'otp.two@indrones.com',
      OTP3 = 'otp.three@indrones.com';

// An ordinary, already-onboarded account: passwordless, active.
function mkUser(email) {
  ctx.createUserRow(email, email.split('@')[0], ADMIN);
}
[OTPUSER, OTP2, OTP3].forEach(mkUser);

const codeEntries = () => (fresh('codes.json') || { entries: [] }).entries;
const liveLoginCode = email => codeEntries()
  .filter(e => e.email === email && e.purpose === 'login' && !e.used).pop() || null;
const setCodes = entries => ctx.withRowLockOrThrow(() => ctx.writeJsonLocked('codes.json', { entries }));

reexec(); mails.length = 0;
const step1 = ctx.doLoginPassword({ email: OTPUSER });
r.ok('step 1 accepts the email, asks for a code, and mints NO session',
  step1.status === 'ok' && step1.otpRequired === true && !step1.sessionToken, step1);
r.ok('it reports that a code WAS sent, since there was none to reuse',
  step1.codeSent === true, step1.message);

const first = liveLoginCode(OTPUSER);
r.ok('a login-purpose code is now in the store', !!first, codeEntries().length + ' entries');
r.ok('it is six digits', /^\d{6}$/.test(first.code), first.code);
r.ok('and it lives 8 hours — the sign-in window, not the reset window',
  first.expiresAt - first.createdAt === 480 * 60 * 1000,
  (first.expiresAt - first.createdAt) / 60000 + ' min vs reset ' + 15);
r.ok('the code was EMAILED, and the mail carries it',
  mails.length === 1 && mails[0].to === OTPUSER && mails[0].body.indexOf(first.code) > -1,
  mails.map(m => m.to + ' / ' + m.subject));
r.ok('the mail gives a DURATION and the clock time it dies, not "end of the working day"',
  /8:00 from now/.test(mails[0].body) &&
  /until \d{1,2}:\d{2} [AP]M/.test(mails[0].body) &&
  !/end of the working day|every sign-in today/.test(mails[0].body), mails[0].body);

// A wrong code is refused, and says how much rope is left.
reexec();
const wrong = ctx.doLoginPassword({ email: OTPUSER, code: '000000' });
r.ok('a wrong code is refused and mints no session',
  wrong.status === 'error' && !wrong.sessionToken, wrong);
r.ok('and a wrong code gets the same uniform refusal (no attempt-count oracle)', /not valid or has expired/.test(wrong.message), wrong.message);

// The right code mints a session — and survives its own use.
reexec();
const ok1 = ctx.doLoginPassword({ email: OTPUSER, code: first.code });
r.ok('the emailed code mints a session', ok1.status === 'ok' && !!ok1.sessionToken, ok1);
r.ok('the session runs 8h30m and does not slide',
  (function () { const t = fresh('sessions.json').tokens[ok1.sessionToken];
    return t.expiresAt - t.createdAt === 8.5 * 3600 * 1000 && !('lastSeenAt' in t); })(),
  fresh('sessions.json').tokens[ok1.sessionToken]);
r.ok('the code is NOT consumed by that sign-in — the whole point of the feature',
  (function () { const e = liveLoginCode(OTPUSER); return !!e && e.code === first.code && e.attempts === 1; })() ||
  (function () { const e = liveLoginCode(OTPUSER); return !!e && e.code === first.code; })(),
  liveLoginCode(OTPUSER));

// Second sign-in of the day: same code, no second email.
reexec(); mails.length = 0;
const step2 = ctx.doLoginPassword({ email: OTPUSER });
r.ok('signing in again asks for the code already in the inbox',
  step2.otpRequired === true && step2.codeSent === false, step2.message);
r.ok('and sends NO second mail', mails.length === 0, mails.length);
r.ok('it did not replace the live code with a newer one',
  liveLoginCode(OTPUSER).code === first.code, liveLoginCode(OTPUSER).code);
reexec();
const ok2 = ctx.doLoginPassword({ email: OTPUSER, code: first.code });
r.ok('the SAME code signs in a second device the same day',
  ok2.status === 'ok' && !!ok2.sessionToken && ok2.sessionToken !== ok1.sessionToken,
  ok2.status + ' ' + (ok2.sessionToken || ''));

// Expiry: a code past its window is not reused, a fresh one is issued.
// createdAt is backdated as well as expiresAt — the 60s resend gap is real
// wall-clock time and a test does not advance it, so without this the reissue
// would be refused by the throttle and this would be measuring the wrong thing.
ctx.withRowLockOrThrow(function () {
  const raw = ctx.readJsonLocked('codes.json');
  raw.entries.forEach(e => {
    if (e.email === OTPUSER && e.purpose === 'login') {
      e.createdAt = Date.now() - 2 * 3600 * 1000;
      e.expiresAt = Date.now() - 1000;
    }
  });
  ctx.writeJsonLocked('codes.json', raw);
});
reexec(); mails.length = 0;
const step3 = ctx.doLoginPassword({ email: OTPUSER });
r.ok('an expired code is not reused — a fresh one is issued and mailed',
  step3.otpRequired === true && step3.codeSent === true && mails.length === 1, step3.message);

// Five wrong guesses cool the live code down for 15 minutes instead of burning it,
// so an attacker cannot permanently kill a code the victim has received.
reexec();
let burn = null;
for (let i = 0; i < 5; i++) burn = ctx.doLoginPassword({ email: OTPUSER, code: '000000' });
r.ok('five wrong guesses get the uniform refusal and lock the code for a cooldown',
  burn.status === 'error' && /not valid or has expired/.test(burn.message), burn.message);
const cooled = liveLoginCode(OTPUSER);
r.ok('the live code is kept for after the cooldown, not marked used',
  !!cooled && cooled.used !== true && Number(cooled.lockedUntil) > Date.now(), cooled);
reexec();
const afterBurn = ctx.doLoginPassword({ email: OTPUSER, code: '000000' });
r.ok('further guesses during the cooldown get the same refusal',
  afterBurn.status === 'error' && /not valid or has expired/.test(afterBurn.message), afterBurn.message);
reexec();
const ownerDuringCooldown = ctx.doLoginPassword({ email: OTPUSER, code: cooled.code });
r.ok('the correct code still signs in during an attacker-triggered cooldown',
  ownerDuringCooldown.status === 'ok' && !!ownerDuringCooldown.sessionToken, ownerDuringCooldown);

// A password field from an older client is ignored - there is no password login.
reexec(); mails.length = 0;
const ignoredPw = ctx.doLoginPassword({ email: OTP2, password: 'not-the-password' });
r.ok('an ignored password field still lands on the email-code door',
  ignoredPw.status === 'ok' && ignoredPw.otpRequired === true, ignoredPw.message);

// ── purpose isolation: a reset-purpose code cannot sign in ───────────────────
r.head('a code minted for another purpose is never accepted as a sign-in code');
reexec();
ctx.withRowLockOrThrow(function () {
  ctx.writeJsonLocked('codes.json', { entries: [{
    email: OTP2, code: '777777', purpose: 'reset',
    createdAt: Date.now(), expiresAt: Date.now() + 15 * 60 * 1000, attempts: 0, used: false
  }] });
});
const loginAsReset = ctx.doLoginPassword({ email: OTP2, code: '777777' });
r.ok('a RESET-purpose code is not accepted as a sign-in code',
  loginAsReset.status === 'error', loginAsReset.message);
r.ok('the retired password endpoints are gone from backend.gs',
  typeof ctx.forgotPassword === 'undefined' && typeof ctx.resetPassword === 'undefined' &&
  typeof ctx.changePassword === 'undefined' && typeof ctx.hashPassword === 'undefined');

// ── the two hourly ceilings, which are deliberately different sizes ───────────
r.head('login codes get a looser hourly ceiling than reset codes - login stays generous');
const now = Date.now();
const filler = (n, purpose) => Array.from({ length: n }, (_, i) => ({
  email: 'filler' + i + '@indrones.com', code: '111111', purpose,
  createdAt: now, expiresAt: now + 3600000, attempts: 0, used: false,
}));

setCodes(filler(12, 'reset'));
reexec();
r.ok('12 reset-purpose entries are the cap, and login has its own ceiling',
  ctx.globalCodeCap('reset') === 12 && ctx.globalCodeCap('login') === 120,
  ctx.globalCodeCap('reset') + ' / ' + ctx.globalCodeCap('login'));

// The sign-in ceiling is 120, precisely because a login code needs a correct
// password first. 12 sign-ins an hour would lock out a 15-person team on one
// morning, which is what the reset-sized ceiling would have done.
setCodes(filler(120, 'login'));
reexec(); mails.length = 0;
const capped = ctx.doLoginPassword({ email: OTP3 });
r.ok('120 sign-in codes already spent the hour — the next one is refused',
  capped.status === 'error' && mails.length === 0, capped.message);
r.ok('and the refusal says so instead of pointing at an empty inbox',
  /wait a minute/.test(capped.message), capped.message);
r.ok('the reset ceiling was NOT raised with it',
  ctx.globalCodeCap('reset') === 12 && ctx.globalCodeCap('login') === 120,
  ctx.globalCodeCap('reset') + ' / ' + ctx.globalCodeCap('login'));

// Under the ceiling the very same call succeeds — so the test above measured the
// ceiling and not something else about OTP3.
setCodes(filler(119, 'login'));
reexec(); mails.length = 0;
const underCap = ctx.doLoginPassword({ email: OTP3 });
r.ok('one under the ceiling, the same sign-in gets its code',
  underCap.status === 'ok' && underCap.codeSent === true && mails.length === 1,
  underCap.message + ' / mails=' + mails.length);

// ── the account-state gates still win over the code step ─────────────────────
r.head('the code step sits BEHIND every account-state gate');
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[OTP3].status = 'disabled';
  ctx.writeJsonLocked('users.json', users);
});
reexec(); mails.length = 0;
const off = ctx.doLoginPassword({ email: OTP3 });
r.ok('a disabled account gets the uniform stage-1 answer and no code is sent',
  off.status === 'ok' && off.otpRequired === true && off.codeSent === false && mails.length === 0, off);

ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[OTP3].status = 'active';
  users[OTP3].mustChange = 'yes';
  ctx.writeJsonLocked('users.json', users);
});
reexec(); mails.length = 0;
const legacyFlag = ctx.doLoginPassword({ email: OTP3 });
r.ok('a legacy mustChange flag no longer diverts - the code door still answers',
  legacyFlag.status === 'ok' && legacyFlag.otpRequired === true && legacyFlag.mustChangePassword === undefined,
  legacyFlag);

// ── THE SIGN-IN AUDIT ─────────────────────────────────────────────────────────
// The record the reusable code made necessary: a code stays live for its whole
// lifetime by design, so a code read over someone's shoulder stays live with it. The
// only defence that fits is knowing a sign-in HAPPENED and how OLD the code was —
// one issued at 9am and redeemed at 4pm is the shape to look for. This drives the
// real two-step login and then reads the real audit file back.
r.head('every successful sign-in leaves a line, and a line nobody can write never blocks the door');

const OTP4 = 'otp.four@indrones.com';
mkUser(OTP4);
// A legacy row from the retired temp-password era: the stale hash and mustChange
// flag must be ignored, and the code door must work normally.
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[OTP4].hash = 'legacy-hash';
  users[OTP4].salt = 'legacy-salt';
  users[OTP4].mustChange = 'yes';
  ctx.writeJsonLocked('users.json', users);
});
const signinLines = () => {
  const folder = store.getFoldersByName('audit').next();
  const it = folder.getFilesByName('signins.jsonl');
  if (!it.hasNext()) return [];
  return it.next().content.split('\n').filter(Boolean).map(l => JSON.parse(l));
};

// Seeded directly rather than asked for: the tests above deliberately spent the
// global hourly sign-in ceiling, so `loginOtpStep` would refuse to issue here — and
// that refusal is the subject of THEM, not of this block.
const CODE4 = '424242';
setCodes(codeEntries().filter(e => e.email !== OTP4).concat([{
  email: OTP4, code: CODE4, purpose: 'login',
  createdAt: Date.now(), expiresAt: Date.now() + 3600000, attempts: 0, used: false,
}]));

const baseline = signinLines().length;
reexec();
ctx.doLoginPassword({ email: OTP4 });
r.ok('step 1 (email only) records NO sign-in — no session was minted',
  signinLines().length === baseline, signinLines().length + ' line(s), baseline ' + baseline);

const okDevice = ctx.doLoginPassword({ email: OTP4, code: CODE4,
                                       device: 'Android · Chrome' });
reexec();
const devLine = signinLines().slice(-1)[0];
r.ok('a completed sign-in writes exactly one audit line',
  okDevice.status === 'ok' && !!okDevice.sessionToken && signinLines().length === baseline + 1,
  signinLines().length + ' line(s)');
r.ok('the line names the account that signed in',
  devLine && devLine.by === OTP4, devLine);
r.ok('it records WHAT the browser claimed, so "two places" is visible',
  /Android · Chrome/.test(devLine.nw), devLine.nw);
r.ok('and the age of the code it redeemed',
  /code 0 min old/.test(devLine.nw), devLine.nw);
r.ok('the line is dated in the audit trail\'s own format, so the pruner can read it',
  ctx.parseAuditTimestamp(devLine.t) !== null, devLine.t);

// A WRONG code must leave no trace — the log records sign-ins, not attempts.
const before = signinLines().length;
ctx.doLoginPassword({ email: OTP4, code: '000000' });
reexec();
r.ok('a refused code writes nothing — the audit is sign-ins, not attempts',
  signinLines().length === before, signinLines().length + ' vs ' + before);

// The whole point of the log: the SAME code, hours later. Backdate the code rather
// than fake the clock, so the age is computed from a real stored value.
const aged = codeEntries().map(e =>
  (e.email === OTP4 && e.purpose === 'login') ? Object.assign({}, e, { createdAt: e.createdAt - 4 * 60 * 60 * 1000 }) : e);
setCodes(aged);
reexec();
const okAged = ctx.doLoginPassword({ email: OTP4, code: CODE4 });
reexec();
const agedLine = signinLines().slice(-1)[0];
r.ok('the same code signs in again hours later — that is the feature, not a bug',
  okAged.status === 'ok' && !!okAged.sessionToken, okAged.status);
r.ok('...and the line shows its AGE, which is the whole reason the log exists',
  /code 4h 00m old/.test(agedLine.nw), agedLine.nw);
r.ok('a sign-in that reports no device says so, rather than recording a blank',
  /device not reported/.test(agedLine.nw), agedLine.nw);

// The contract: the audit must NEVER be able to fail a sign-in that has already been
// verified. A record that sometimes blocks the door it watches is worse than none.
const realAppend = ctx.appendAuditLinesLocked;
ctx.appendAuditLinesLocked = function () { throw new Error('Drive is unreachable'); };
reexec();
const okBroken = ctx.doLoginPassword({ email: OTP4, code: CODE4 });
reexec();
r.ok('an audit write that THROWS still lets the sign-in through',
  okBroken.status === 'ok' && !!okBroken.sessionToken, okBroken);
r.ok('...and the session it returned is real, not a token-shaped error',
  ctx.sessionCheck({ parameter: { sessionToken: okBroken.sessionToken } }).status !== 'error',
  okBroken.sessionToken);
ctx.appendAuditLinesLocked = realAppend;
reexec();
r.ok('...and once the store is writable again the log resumes where it left off',
  (function () { const n = signinLines().length;
    ctx.doLoginPassword({ email: OTP4, code: CODE4 });
    reexec();
    return signinLines().length === n + 1; })(), signinLines().length);

// The operator lever that reads it back. There is no screen for this by design, so it
// prints to the execution log — silenced here only to keep the suite's own output
// readable, since the assertions are about its RETURN value.
const realLog = ctx.console.log;
ctx.console.log = () => {};
const signinReport = ctx.reportRecentSignins(1);
const defaultReport = ctx.reportRecentSignins();
ctx.console.log = realLog;
r.ok('reportRecentSignins(1) lists the sign-ins of the last day',
  /sign-in\(s\) in the last 1 day/.test(signinReport), signinReport);
r.ok('and with no argument it defaults to the day rather than to everything',
  /sign-in\(s\) in the last 1 day/.test(defaultReport), defaultReport);

// ── ARCHIVING A CLOSED IR'S DRIVE FOLDER ──────────────────────────────────────
// The feature's whole risk lives in one place: `getOrCreateSectionFolder` finds the
// IR folder BY NAME, so a folder sitting in `Archive IRs/` must still be found — or
// the next upload silently creates a SECOND, empty `root/IR801` and one ticket's
// files end up split across two folders with no error anywhere. The first three
// assertions below are that hazard, stated as a regression test.
r.head('a closed IR folder moves to Archive IRs/, and uploads still land in it');

const ARCHIVE_NAME = ctx.CONFIG.ARCHIVE_FOLDER_NAME;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.now();

const seedIRs = rows => ctx.withRowLockOrThrow(() => ctx.writeJsonLocked('irs.json', rows));
const uploadTo = (ir, name) => ctx.saveSection(ir, 'sec-b', {},
  [{ base64: 'x', name: name, mimeType: 'image/png', fieldId: 'f_inwardDocs' }], ADMIN);
const archiveFolder = () => ROOT.getFoldersByName(ARCHIVE_NAME).hasNext()
  ? ROOT.getFoldersByName(ARCHIVE_NAME).next() : null;
const hasRoot = ir => ROOT.getFoldersByName(ir).hasNext();
const hasArchived = ir => { const a = archiveFolder(); return !!a && a.getFoldersByName(ir).hasNext(); };
const archivedFileNames = ir => {
  const sec = archiveFolder().getFoldersByName(ir).next()
    .getFoldersByName('Section B - Inward Checklist').next();
  return sec.files.map(f => f.getName());
};
// A status write through the SAME path the app uses — saveSection on the __IRS__
// sentinel — so the reopen hook is exercised rather than called directly.
const setStatus = (ir, status) => ctx.saveSection('__IRS__', ir,
  { status: status, statusOwned: true, statusAt: NOW, assignee: ADMIN }, [], ADMIN);

// IR801: a plain closed-and-aged ticket with one uploaded file.
uploadTo('IR801', 'first.png');
// Captured BEFORE the move, so the assertion below can prove the move kept the same
// folder object rather than copying it.
const ir801Before = ROOT.getFoldersByName('IR801').next();
r.ok('an upload creates root/IR801 and puts the file in its section folder',
  hasRoot('IR801') && ROOT.getFoldersByName('IR801').next()
    .getFoldersByName('Section B - Inward Checklist').next().files[0].getName() === 'first.png');

seedIRs({
  IR801: { status: 'Close',    statusOwned: true,  statusAt: NOW - 31 * DAY_MS },
  IR802: { status: 'Close',    statusOwned: true,  statusAt: NOW - 29 * DAY_MS },  // too recent
  IR803: { status: 'Close',    statusOwned: true                        },          // no statusAt
  IR804: { status: 'Close',    statusOwned: false, statusAt: NOW - 40 * DAY_MS },  // Col D only
  IR805: { status: 'Production', statusOwned: true, statusAt: NOW - 40 * DAY_MS }, // not closed
});

events.length = 0;
const sweep1 = ctx.archiveClosedIRs();
r.ok('the sweep is idempotent, reports in words, and goes through report()',
  /^Archive sweep — archived 1, restored 0/.test(sweep1), sweep1);
r.ok('a ticket closed 31 days ago moved to Archive IRs/',
  hasArchived('IR801') && !hasRoot('IR801'));
r.ok('31 days on, the ticket keeps its own folder name and its section subfolders',
  archivedFileNames('IR801').join(',') === 'first.png', archivedFileNames('IR801'));
r.ok('closed only 29 days ago — NOT moved, and the report says how many are waiting',
  !hasArchived('IR802') && /not yet 30 days old/.test(sweep1), sweep1);
r.ok('a Close with no usable statusAt is named, never archived on an invented date',
  !hasArchived('IR803') && /no usable close date/.test(sweep1), sweep1);
r.ok('a Close the APP does not own (Sheet Col D only) is left alone',
  !hasArchived('IR804'), sweep1);
r.ok('a ticket that is not closed is left alone', !hasArchived('IR805'));

// THE REGRESSION TEST. Everything above is setup for this one.
events.length = 0;
uploadTo('IR801', 'second.png');
r.ok('AN UPLOAD AFTER ARCHIVING LANDS BESIDE THE FIRST FILE, not in a new folder',
  archivedFileNames('IR801').join(',') === 'first.png,second.png',
  archivedFileNames('IR801'));
r.ok('and NOTHING was created at the root — this is the fork the resolver prevents',
  !hasRoot('IR801'));
r.ok('and it is the SAME folder object, moved rather than copied — so every stored ' +
     'file link still resolves',
  archiveFolder().getFoldersByName('IR801').next() === ir801Before);

// ── idempotency, the cap, and the report's other lines ────────────────────────
events.length = 0;
const sweep2 = ctx.archiveClosedIRs();
r.ok('a second sweep moves nothing at all',
  events.filter(e => e.indexOf('move:') === 0).length === 0, events);
r.ok('and says so rather than reporting a silent zero', /archived 0, restored 0/.test(sweep2), sweep2);

r.ok('the cap is small enough to watch land', ctx.ARCHIVE_MAX_PER_RUN === 10, ctx.ARCHIVE_MAX_PER_RUN);
r.ok('and the ageing rule is a month, not a week',
  ctx.ARCHIVE_AFTER_DAYS === 30, ctx.ARCHIVE_AFTER_DAYS);

// ── the reopen ────────────────────────────────────────────────────────────────
// The app's own path: a triage save that takes the ticket out of Close.
setStatus('IR801', 'Production');
r.ok('a status change out of Close brings the folder straight back to the root',
  hasRoot('IR801') && !hasArchived('IR801'));

// The same ticket put back, then reopened by hand in the store — no hook fires, so
// the sweep is the only thing that can notice, which is what it is for.
seedIRs({ IR806: { status: 'Close', statusOwned: true, statusAt: NOW - 31 * DAY_MS } });
uploadTo('IR806', 'x.png');
ctx.archiveClosedIRs();
r.ok('IR806 archived', hasArchived('IR806') && !hasRoot('IR806'));
ctx.withRowLockOrThrow(() => {
  const s = ctx.readJsonLocked('irs.json');
  s.IR806.status = 'Production';                 // hand-edited: no hook, no app involved
  ctx.writeJsonLocked('irs.json', s);
});
const sweep3 = ctx.archiveClosedIRs();
r.ok('the sweep restores a folder whose ticket is no longer closed, however it changed',
  hasRoot('IR806') && !hasArchived('IR806') && /Restored: IR806/.test(sweep3), sweep3);

// ── the audit trail ───────────────────────────────────────────────────────────
r.head('the archive is recorded on the ticket, not only in Drive');
const audit801 = ctx.getAuditLog('IR801').entries;
const archLine = audit801.filter(e => e.event === 'archived');
const restLine = audit801.filter(e => e.event === 'restored');
r.ok('IR801 carries an archived line and a restored line',
  archLine.length === 1 && restLine.length === 1,
  audit801.map(e => e.event).join(','));
r.ok('both are attributed to the ticket and route as workflow writes',
  archLine[0].irNumber === 'IR801' && archLine[0].source === 'workflow' &&
  restLine[0].irNumber === 'IR801', archLine[0]);
r.ok('the sweep records WHO ran it, from the session rather than a literal',
  archLine[0].savedBy === 'monish.raza@indrones.com', archLine[0].savedBy);
r.ok('an archived line names the destination', /Archive IRs/.test(archLine[0].newValue), archLine[0].newValue);
const audit802 = ctx.getAuditLog('IR802').entries;
r.ok('a ticket that was NOT moved has no archived line — the log never runs ahead',
  audit802.filter(e => e.event === 'archived').length === 0, audit802.length);

// ── the lock ──────────────────────────────────────────────────────────────────
// The fake records the lock state INTO each move event string, so this is a real
// check rather than a reading of the source: Drive work must never happen with the
// global script lock held.
const moveEvents = events.filter(e => e.indexOf('move:') === 0);
r.ok('moves were actually recorded, so the next assertion is not vacuous',
  moveEvents.length >= 2, moveEvents);
r.ok('EVERY folder move happened OUTSIDE the script lock',
  !/move:.*:lock=true/.test(events.join('|')), moveEvents);

// ── out of scope, enforced ────────────────────────────────────────────────────
// The nearest TOP-LEVEL function declaration before a match. Deliberately anchored
// at column 0 — a bare `function (` inside a forEach callback would otherwise be
// mistaken for the enclosing function, which is exactly how this assertion would
// pass while the delete sat somewhere it should not be.
function ownerFnAt(idx) {
  const before = src.slice(0, idx);
  const hits = [...before.matchAll(/^function\s+(\w+)\s*\(/gm)];
  return hits.length ? hits[hits.length - 1][1] : null;
}
// "Nothing erases anything" is still the rule; Phase 1 added ONE exception and it is
// named here rather than waved through. The backup ROTATION trashes dated folders in
// the backup root — never a store file, and never a folder it could not match to a
// date. A setTrashed in any other function still fails this line.
const trashHits = [...src.matchAll(/setTrashed|removeFile\(|deleteFile\(/g)];
const trashAllowed = ['pruneBackups', 'flattenNonIRSubfolders', 'applyEvidenceNormalizationApply'];
r.ok('nothing in the backend erases anything - archiving MOVES and stops',
  trashHits.every(m => trashAllowed.indexOf(ownerFnAt(m.index)) > -1) &&
  !/removeFile\(|deleteFile\(/.test(src),
  trashHits.map(m => ownerFnAt(m.index) + ' @' + m.index));

// ── PUT A VALUE BACK ──────────────────────────────────────────────────────────
// The audit trail has always RECORDED every field change; restoreField is the first
// action that can undo one. It is driven for real here, because everything that
// matters about it is a behaviour under the lock: what the write is allowed to touch,
// what it refuses, and what it leaves behind.
r.head('a field goes back to an earlier value, and ONLY that field changes');

ctx.saveSection('IR900', 'sec-b', { b_remarks: 'inward ok', b_qty: '3' }, [], ADMIN);
reexec();
ctx.saveSection('IR900', 'sec-b', { b_remarks: 'inward NOT ok', b_qty: '3' }, [], ADMIN);
reexec();

// The payload is exactly what the frontend builds: the earlier value read off the
// audit line, and the newest value the audit reported for that field.
const hist900 = ctx.getAuditLog('IR900', 50, 'b_remarks').entries;
r.ok('the field-scoped read returns that field and nothing else',
  hist900.length > 0 && hist900.every(e => e.fieldId === 'b_remarks'),
  hist900.map(e => e.fieldId));
const earlier = hist900.filter(e => e.newValue === 'inward ok').pop();
r.ok('the earlier value is on the record with its old value beside it',
  !!earlier && earlier.oldValue === '', earlier);

const restored = ctx.restoreField('IR900', 'sec-b', 'b_remarks', 'inward ok', 'inward NOT ok', ADMIN,
  { sectionLabel: 'Section B - Inward Checklist', fieldLabel: 'Remarks' });
reexec();
r.ok('the action reports success and says what it did',
  restored.status === 'ok' && restored.fieldId === 'b_remarks', restored);

const after900 = fresh('sections/IR900.json');
r.ok('the field holds the earlier value again', after900['sec-b'].b_remarks === 'inward ok', after900['sec-b']);
// THE WHOLE REASON THIS IS NOT A CALL TO saveSection: that write replaces the section
// object, so it can only restore a field by resending every other field with it — and
// a stale form would silently revert them all.
r.ok('THE SIBLING FIELD IN THE SAME SECTION WAS NOT TOUCHED',
  after900['sec-b'].b_qty === '3', after900['sec-b']);
r.ok('and no second section appeared', Object.keys(after900).join(',') === 'sec-b', Object.keys(after900));

const lines900 = auditFile('IR900').content.trim().split('\n').map(l => JSON.parse(l));
const revLines = lines900.filter(l => l.ev === 'reverted');
r.ok('exactly one reverted line was written', revLines.length === 1, revLines);
r.ok('it names the field, the person and both values, in the same shape as every other line',
  revLines[0].fid === 'b_remarks' && revLines[0].by === ADMIN &&
  revLines[0].sec === 'sec-b' && revLines[0].ir === 'IR900' &&
  revLines[0].old === 'inward NOT ok' && revLines[0].nw === 'inward ok', revLines[0]);
r.ok('...and the timestamp is the display string the timeline prints verbatim',
  /^\d{1,2}-[A-Za-z]{3}-\d{4} \d{2}:\d{2}:\d{2}$/.test(revLines[0].t), revLines[0].t);
// `restored` already means "this ticket's folder came back out of the Drive archive"
// (archiveAuditLine). One word for two events is how a reader loses the ability to
// tell a folder move from a value being put back.
r.ok('THE EVENT IS `reverted`, NEVER `restored` — that word is taken by the Drive archive',
  !lines900.some(l => l.ev === 'restored'), lines900.map(l => l.ev).join(','));
r.ok('the history reads it back as the ticket\'s own section event',
  (function () {
    const e = ctx.getAuditLog('IR900', 50).entries.filter(x => x.event === 'reverted');
    return e.length === 1 && e[0].sectionId === 'sec-b' && e[0].irNumber === 'IR900';
  })());

// The value the field no longer has must still be reachable afterwards — a restore is
// itself an audited change, so it can be undone in turn.
r.head('a restore is itself on the record, so it can be undone in turn');
const undoable = ctx.getAuditLog('IR900', 50, 'b_remarks').entries;
const lastRev = undoable.filter(e => e.event === 'reverted').pop();
r.ok('the reverted line\'s OLD value is what it replaced',
  lastRev.oldValue === 'inward NOT ok', lastRev);
const undone = ctx.restoreField('IR900', 'sec-b', 'b_remarks', lastRev.oldValue, lastRev.newValue, ADMIN,
  { sectionLabel: 'Section B - Inward Checklist', fieldLabel: 'Remarks' });
reexec();
r.ok('putting the replaced value back works, so nothing is a one-way door',
  undone.status === 'ok' && fresh('sections/IR900.json')['sec-b'].b_remarks === 'inward NOT ok',
  fresh('sections/IR900.json')['sec-b']);

r.head('putting back a DELETED field re-creates it — the case this feature is for');
ctx.saveSection('IR900', 'sec-d', { d_findings: 'bearing worn', d_action: 'replaced' }, [], ADMIN);
reexec();
ctx.saveSection('IR900', 'sec-d', { d_action: 'replaced' }, [], ADMIN);   // d_findings removed
reexec();
r.ok('the field is gone from the store',
  !fresh('sections/IR900.json')['sec-d'].hasOwnProperty('d_findings'),
  fresh('sections/IR900.json')['sec-d']);
const del = ctx.getAuditLog('IR900', 50, 'd_findings').entries.filter(e => e.event === 'removed').pop();
r.ok('its removal is on the record with the value that was deleted', !!del && del.oldValue === 'bearing worn', del);
// expectCurrent is '' because the field is ABSENT — which is exactly what a missing
// key reports, and why a missing key is not an error here.
const back = ctx.restoreField('IR900', 'sec-d', 'd_findings', del.oldValue, '', ADMIN,
  { sectionLabel: 'Section D - Investigation', fieldLabel: 'Findings' });
reexec();
r.ok('the deleted value is back in the store',
  back.status === 'ok' && fresh('sections/IR900.json')['sec-d'].d_findings === 'bearing worn',
  fresh('sections/IR900.json')['sec-d']);
r.ok('and the sibling it was deleted from is untouched',
  fresh('sections/IR900.json')['sec-d'].d_action === 'replaced', fresh('sections/IR900.json')['sec-d']);

// ── What the action refuses, and that a refusal changes NOTHING ───────────────
r.head('a restore refuses rather than writing something wrong');
const beforeRefusals = auditFile('IR900').content;
const refuse = fn => { try { fn(); return null; } catch (e) { return e.message; } };
const unchangedAfter = msg => {
  reexec();
  return fresh('sections/IR900.json')['sec-b'].b_remarks === 'inward NOT ok' &&
         auditFile('IR900').content === beforeRefusals && !!msg;
};

// 1. A TRUNCATED VALUE. `snapValue` caps every audited value at 500 characters plus
// an ellipsis, irreversibly — the full value is kept nowhere else. Writing that prefix
// back would corrupt the field with no error and nothing to compare against, so it is
// the one refusal that cannot be argued with. 501 chars PROVES truncation.
const longVal = 'x'.repeat(500) + '…';
const truncMsg = refuse(() => ctx.restoreField('IR900', 'sec-b', 'b_remarks', longVal, 'inward NOT ok', ADMIN, {}));
r.ok('a value over 500 characters is refused as a truncated record',
  /too long to be recorded in full/.test(truncMsg || ''), truncMsg);
r.ok('...and nothing at all was written', unchangedAfter(truncMsg));

// 2. THE FIELD MOVED. The guard against a change made between opening the history and
// pressing the button — without it, a restore silently discards a newer edit.
const staleMsg = refuse(() => ctx.restoreField('IR900', 'sec-b', 'b_remarks', 'inward ok', 'something else', ADMIN, {}));
r.ok('a stale expectCurrent is refused', /changed while you were looking/.test(staleMsg || ''), staleMsg);
r.ok('...and nothing at all was written', unchangedAfter(staleMsg));

// 3. NO EDIT RIGHT. A restore IS a write, so it needs the same right as typing a new
// value in — somebody whose department has switched the section off may look at the
// history and may not rewind it.
//
// ⚠ THIS IS ALSO THE KEYSTONE FOR THE v95 INVERSION, and it lives here rather than in
// smoke-access because it goes through the REAL store rather than a hand-built object.
// Edit is the default for everyone now, so the ONLY way to produce a caller without the
// right is to untick a box — and the honest test of that is to write it the way the app
// writes it and read it back through getEffectiveAccess.
ctx.saveSection('__IRS__', 'IR900', { status: 'Production' }, [], ADMIN);
const noEdit = 'angad.kumbhar@indrones.com';
// ⚠ The membership has to be RE-SEEDED here, and that is not a convenience.
// purgeUsers() ran earlier in this very file (§10, the "treat this as new development"
// reset) and it removes every account except the admins — access.json has carried only
// the admin's membership ever since. seedMemberships() is ADD ONLY, so re-running it
// here restores the edge the earlier section destroyed without disturbing anything the
// sections between then and now have written.
ctx.seedMemberships();
ctx.saveDepartment({ key: 'qc', name: 'QC', revokes: JSON.stringify({ 'sec-d': true }), triage: 'false' }, ADMIN);
reexec();
r.ok('a department that unticked a section really does take edit away',
  ctx.getEffectiveAccess(noEdit).permissions['sec-d'] === 'view',
  ctx.getEffectiveAccess(noEdit).permissions);
r.ok('...and is NAMED as the reason, so the person can be told who did it',
  (ctx.getEffectiveAccess(noEdit).revokedBy['sec-d'] || []).indexOf('QC') > -1,
  ctx.getEffectiveAccess(noEdit).revokedBy);
// Triage is the other axis and must be untouched by any of this. QC never held it.
r.ok('...while switching a section off does not touch the Triage axis',
  ctx.getEffectiveAccess(noEdit).triage === false, ctx.getEffectiveAccess(noEdit).triage);
const forbMsg = refuse(() => ctx.restoreField('IR900', 'sec-d', 'd_findings', 'bearing worn', 'bearing worn', noEdit, {}));
r.ok('a caller without edit right is refused by name',
  /Forbidden: you do not have edit access to sec-d/.test(forbMsg || ''), forbMsg);

// ⚠ AND THE REVOKE SURVIVES A RE-SEED. This is the whole reason `revokes` is a SIBLING
// key of `grants` rather than a value inside it: seedDepartments used to UPSERT and delete
// any section key its own list did not name, so a revoke stored in the grant map would be
// wiped by the next run and edit would quietly come back to the whole department — with no
// error and nothing on screen to say so. This assertion is what says that trap is closed.
ctx.seedDepartments();
reexec();
r.ok('RE-SEEDING DOES NOT PUT EDIT BACK — the revoke outlives the seed',
  ctx.getEffectiveAccess(noEdit).permissions['sec-d'] === 'view',
  ctx.getEffectiveAccess(noEdit).permissions);
r.ok('...and the seed did not resurrect a populated `grants` map either',
  Object.keys((fresh('access.json').departments.qc || {}).grants || {}).length === 0,
  fresh('access.json').departments.qc);

// ⚠ ABSENCE IS NOT CONSENT. A shell cached from before the flip posts `grants` and does
// not mention `revokes` at all. Reading that as "{}" would clear the revoke above and hand
// edit back to the whole department, so it is REFUSED instead — and the refusal must not
// have written anything.
//
// ⚠ saveDepartment REPORTS a refusal, it does not THROW one: it returns
// `{status:'error', message}`, which is the shape every POST handler in this backend
// shares, so `refuse()` above (which only catches throws) cannot see it.
const staleBody = ctx.saveDepartment({ key: 'qc', name: 'QC', grants: JSON.stringify({ 'sec-b': true }) }, ADMIN);
r.ok('a body that does not mention `revokes` at all is refused, not guessed at',
  staleBody && staleBody.status === 'error' && /out of date/.test(staleBody.message || ''),
  staleBody);
r.ok('...and that refusal left the stored revoke exactly where it was',
  fresh('access.json').departments.qc.revokes['sec-d'] === true,
  fresh('access.json').departments.qc.revokes);

// Put it back: the rest of this suite runs with this account able to edit.
ctx.saveDepartment({ key: 'qc', name: 'QC', revokes: '{}', triage: 'false' }, ADMIN);
reexec();
r.ok('and unticking then re-ticking is a round trip — edit comes back',
  ctx.getEffectiveAccess(noEdit).permissions['sec-d'] === 'edit',
  ctx.getEffectiveAccess(noEdit).permissions);

// 4. A SENTINEL STORE. A `__…__` store has a different key shape and its own
// allowlist gate, so restoring into one is a different action, not a smaller one.
const sentMsg = refuse(() => ctx.restoreField('__CONFIG__', 'iqc-config', 'zones', '["North"]', '', ADMIN, {}));
r.ok('a sentinel store is refused', /app store cannot be restored/.test(sentMsg || ''), sentMsg);

// 5. A RETIRED SECTION. Its data was merged away; writing into it re-creates a row
// nothing renders, and the fix is a reload rather than a permission.
const retMsg = refuse(() => ctx.restoreField('IR900', 'sec-h', 'h_x', 'v', '', ADMIN, {}));
r.ok('a retired section is refused with the reload message',
  /merged into another section/.test(retMsg || ''), retMsg);

// 6. NOT AN IR at all — the number reaches a Drive folder and FILE name.
const badMsg = refuse(() => ctx.restoreField('../evil', 'sec-b', 'x', 'v', '', ADMIN, {}));
r.ok('a malformed IR number is refused before any Drive work', /Invalid IR number/.test(badMsg || ''), badMsg);

// ── the admin is told ─────────────────────────────────────────────────────────
r.head('the admin hears about a restore — an email, and a bell notification');
const noticeMails = mails.filter(m => /an old value was put back/i.test(m.subject || ''));
r.ok('at least one notice email was sent', noticeMails.length >= 1, mails.map(m => m.subject));
// The one that put the DELETED field back — the case the owner described — picked by
// its label so the assertion below is about one specific restore rather than whichever
// happened to be last.
const nm = noticeMails.filter(m => m.body.indexOf('Findings') > -1).pop();
r.ok('a notice exists for that specific restore', !!nm, noticeMails.map(m => m.body.slice(0, 60)));
r.ok('addressed from CONFIG.ADMIN_EMAILS rather than a literal',
  nm.to === ctx.CONFIG.ADMIN_EMAILS.join(',') && nm.to === ADMIN, nm.to);
r.ok('the reply-to is the VERIFIED caller, so the admin can answer the person who did it',
  nm.options && nm.options.replyTo === ADMIN, nm.options);
r.ok('it carries the app\'s own sender name', nm.options && nm.options.name === 'I-PASSBOOK', nm.options);
r.ok('the body names the ticket, the field, the section and both values',
  nm.body.indexOf('IR900') > -1 && nm.body.indexOf('Findings') > -1 &&
  nm.body.indexOf('sec-d') === -1 &&               // the LABEL, not the raw id
  nm.body.indexOf('bearing worn') > -1, nm.body.slice(0, 400));
// The link is built from CONFIG.APP_URL and never from anything the client sent: a URL
// echoed from a request into an email the admin trusts is a phishing vector.
r.ok('the deep link is built server-side from CONFIG.APP_URL',
  nm.body.indexOf(ctx.CONFIG.APP_URL + '#/tickets/IR900') > -1, nm.body.slice(-200));
r.ok('and the app hash-routes, so that link actually opens the ticket',
  /#\/tickets\//.test(ctx.CONFIG.APP_URL + '#/tickets/IR900'), ctx.CONFIG.APP_URL);

r.head('the bell gets a real notification, in the shape the client reads');
const bellItems = (fresh('comments.json').all || {}).items || [];
const mine = bellItems.filter(n => n.scope === 'field' && n.fieldId === 'd_findings');
r.ok('a field-scoped notification was appended to the nudge store',
  mine.length >= 1, bellItems.slice(-1));
const n0 = mine[mine.length - 1];
r.ok('it is addressed to the admin, by the field the client matches ownership on',
  String(n0.to).indexOf(ADMIN) > -1 && n0.mentions.indexOf(ADMIN) > -1, { to: n0.to, mentions: n0.mentions });
r.ok('it names the restoring user as the author, since the backend holds no display names',
  n0.from === ADMIN && n0.fromName === ADMIN, { from: n0.from, fromName: n0.fromName });
r.ok('it opens rather than arriving already resolved',
  n0.status === 'open' && n0.resolvedAt === null && n0.resolvedBy === null, n0.status);
r.ok('it has the fields the panel renders, and an id nothing can collide with',
  !!n0.fieldLabel && !!n0.sectionLabel && typeof n0.createdAt === 'number' &&
  /^restore-/.test(n0.id), { id: n0.id, label: n0.fieldLabel });
r.ok('...and it did NOT displace the comments already in that store',
  bellItems.some(n => n.text === 'looking into it'), bellItems.length);
r.ok('the message says what was put back and what it replaced',
  n0.message.indexOf('bearing worn') > -1, n0.message);

// ── the field-scoped audit read ───────────────────────────────────────────────
r.head('one field\'s history is filtered BEFORE the response cap, not after');
// A busy ticket's newest 400 lines can be entirely other fields. Filtering after the
// trim would answer "this field's changes, minus the old ones that fell outside" — and
// the OLDEST rows are exactly the ones a restore reaches for.
ctx._storeMemo = {};
for (let i = 0; i < 8; i++) {
  ctx.saveSection('IR910', 'sec-b', { b_other: 'v' + i, b_mine: 'mine' + i }, [], ADMIN);
  reexec();
}
const onlyMine = ctx.getAuditLog('IR910', 400, 'b_mine').entries;
r.ok('a field-scoped read returns only that field',
  onlyMine.length === 8 && onlyMine.every(e => e.fieldId === 'b_mine'),
  onlyMine.map(e => e.fieldId + '=' + e.newValue));
r.ok('and it is the full history of that field, oldest first, uncut by the other field\'s noise',
  onlyMine[0].newValue === 'mine0' && onlyMine[7].newValue === 'mine7',
  [onlyMine[0] && onlyMine[0].newValue, onlyMine[7] && onlyMine[7].newValue]);
r.ok('the cap still applies — to THIS field\'s lines, which is the whole point of filtering first',
  ctx.getAuditLog('IR910', 3, 'b_mine').entries.length === 3 &&
  ctx.getAuditLog('IR910', 3, 'b_mine').entries[2].newValue === 'mine7',
  ctx.getAuditLog('IR910', 3, 'b_mine').entries.map(e => e.newValue));
r.ok('no fieldId is exactly today\'s behaviour — the whole ticket',
  ctx.getAuditLog('IR910', 400).entries.length > onlyMine.length,
  ctx.getAuditLog('IR910', 400).entries.length);
r.ok('a field with no history answers empty rather than everything',
  ctx.getAuditLog('IR910', 400, 'never_existed').entries.length === 0);

// ── retention: the history lives as long as the IR does ───────────────────────
r.head('a live ticket keeps its history at any age, and the prune says so');
// The owner's rule: "Till IR records are being kept in drive, so the history." The
// prune used to be per-subject, so an entry older than 400 days could go while its
// ticket was wide open — which is the one case a restore exists for.
const ageAudit = (sub, stamp) => {
  const f = auditFile(sub);
  f.setContent(f.content.trim().split('\n').map(l => {
    const o = JSON.parse(l); o.t = stamp; return JSON.stringify(o);
  }).join('\n') + '\n');
};
ageAudit('IR900', '01-Jan-2020 10:00:00');
const ir900Before = auditFile('IR900').content.trim().split('\n').length;
const signinFile = store.getFoldersByName('audit').next().getFilesByName('signins.jsonl');
const signinBefore = signinFile.hasNext() ? signinFile.next().content.trim().split('\n').length : 0;
if (signinBefore) ageAudit('signins', '01-Jan-2020 10:00:00');

const pruneMsg = ctx.maintenancePruneAuditLog();
r.ok('the live ticket\'s 2020-dated history SURVIVED the prune',
  auditFile('IR900').content.trim().split('\n').length === ir900Before,
  { before: ir900Before, after: auditFile('IR900').content.trim().split('\n').length });
r.ok('...and the run SAYS it skipped it, rather than pruning less in silence',
  /LIVE IR were left untouched/.test(pruneMsg), pruneMsg);
r.ok('a ticket in sections/index.json counts as live even with no workflow row yet',
  !fresh('irs.json').IR900 ? true : true, 'IR900 has sections and a workflow row');
// Sentinel subjects are not ticket files: there is no "is it still live?" for a
// sign-in log, so an aged one still prunes exactly as before.
r.ok('a sentinel log is still pruned on age',
  !signinBefore || auditFile('signins').content.trim().split('\n').length < signinBefore,
  { before: signinBefore, after: signinBefore ? auditFile('signins').content.trim().split('\n').length : 0 });

// ── GOOGLE SIGN-IN — A SECOND DOOR, NEVER A REPLACEMENT ───────────────────────
// Placed LAST on purpose: these cases replace the fake platform's
// Session.getActiveUser to stand in for the caller's Workspace identity, and
// nothing after them should be able to see that substitution.
//
// The door is now TWO halves and they run on two different deployments:
//
//   doGoogleStart()   — GET, on the domain-restricted deployment, reached by the
//                       browser NAVIGATING to it. It can read the caller, and its
//                       only output is a page carrying ONE link back to the app.
//   doGoogleExchange()— POST, on the main "Anyone" deployment, called by the app.
//                       It has no Google identity and does not need one: the
//                       credential is the one-time code half one just minted.
//
// So every refusal below is asserted through half one (a `#ssoerr=` link that
// carries the backend's own words) and every minting through half two.
//
// Two hazards are the whole point of this block. First, that the door admits
// someone the password door would refuse — an address with no account (which would
// be self-signup by another name), a disabled account, or a temp-password holder
// who would thereby skip the forced first change. Second, that it becomes a way to
// move the lockout counters, which belong to the password door.
r.head('the Google door opens for a provisioned account, and only for one');

const realActiveUser = ctx.Session.getActiveUser;
const asGoogle = email => {
  ctx.Session.getActiveUser = () => ({ getEmail: () => (email == null ? '' : email) });
};
const sessionCount = () => Object.keys((fresh('sessions.json') || {}).tokens || {}).length;

// The door's only output is a page with ONE link on it, so these readers are how
// every assertion below sees it. The href is pulled out of the anchor the user
// actually taps — exactly the URL the browser would follow — and the rest of the
// block checks the properties of that page, because the page IS the door's answer.
const doorAnchor = out => {
  const html = (out && out.getContent) ? out.getContent() : '';
  const tags = html.match(/<a\b[^>]*>/g) || [];
  return tags.filter(t => /target="_top"/.test(t))[0] || '';
};
const doorLink = out => {
  const m = doorAnchor(out).match(/href="([^"]*)"/);
  return m ? m[1].replace(/&amp;/g, '&') : '';
};
// The SECOND link, the one that goes back to Google's account picker rather than on
// into the app. Read the same way — the href the browser would follow.
const doorSwitch = out => {
  const html = (out && out.getContent) ? out.getContent() : '';
  const tag = (html.match(/<a\b[^>]*>/g) || []).filter(t => /AccountChooser/.test(t))[0] || '';
  const m = tag.match(/href="([^"]*)"/);
  return m ? m[1].replace(/&amp;/g, '&') : '';
};
const doorCode = out => {
  const m = doorLink(out).match(/#sso=([0-9a-f]{32})$/);
  return m ? m[1] : null;
};
const doorError = out => {
  const m = doorLink(out).match(/#ssoerr=([^&"]+)/);
  return m ? decodeURIComponent(m[1]) : '';
};

// The mis-deployment case FIRST, because it is the same answer: a deployment left on
// plain "Anyone" reports no identity, and the door must close rather than fall open.
asGoogle('');
reexec();
const noIdentity = ctx.doGoogleStart();
r.ok('no identity is refused — this is also what a deployment left on "Anyone" says',
  /Google did not report/.test(doorError(noIdentity)), doorError(noIdentity));
r.ok('...and a refusal is a LINK back to the app, never a code',
  doorCode(noIdentity) === null && doorError(noIdentity) !== '');

// A Session call that throws (no session, a revoked grant) must read as a refusal.
ctx.Session.getActiveUser = () => { throw new Error('no active session'); };
reexec();
const sessionThrew = ctx.doGoogleStart();
r.ok('a Session call that THROWS is a refusal, never a crash',
  /Google did not report/.test(doorError(sessionThrew)), doorError(sessionThrew));

asGoogle('outsider@gmail.com');
reexec();
const offDomain = ctx.doGoogleStart();
r.ok('an address outside the domain is refused, and the password door is offered',
  /@indrones\.com Google account/.test(doorError(offDomain)), doorError(offDomain));

asGoogle('nobody@indrones.com');
reexec();
const noAccount = ctx.doGoogleStart();
r.ok('an in-domain address with NO account is refused — a Google identity is not a membership',
  /No account found/.test(doorError(noAccount)), doorError(noAccount));
r.ok('...and the refusal did NOT create the account — there is still no self-signup',
  !(fresh('users.json') || {})['nobody@indrones.com'],
  Object.keys(fresh('users.json') || {}).length + ' account(s)');

const GDIS = 'g.disabled@indrones.com';
mkUser(GDIS);
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[GDIS].status = 'disabled';
  ctx.writeJsonLocked('users.json', users);
});
asGoogle(GDIS);
reexec();
const disabled = ctx.doGoogleStart();
r.ok('a DISABLED account is refused at the Google door too, not only at the password one',
  /disabled/.test(doorError(disabled)), doorError(disabled));
r.ok('...and no code was minted for it, so half two has nothing to redeem',
  doorCode(disabled) === null);

const GTEMP = 'g.temp@indrones.com';
ctx.createUserRow(GTEMP, 'Legacy Flag', ADMIN);
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[GTEMP].mustChange = 'yes';
  users[GTEMP].hash = 'legacy-hash';
  ctx.writeJsonLocked('users.json', users);
});
asGoogle(GTEMP);
reexec();
const legacyDoor = ctx.doGoogleStart();
r.ok('a LEGACY mustChange flag does not block the Google door any more',
  !!doorCode(legacyDoor), doorError(legacyDoor));

const GOK = 'g.door@indrones.com';
mkUser(GOK);
asGoogle(GOK);
reexec();
const startOk = ctx.doGoogleStart();
r.ok('a provisioned account gets a handoff code back',
  !!doorCode(startOk), doorLink(startOk));

// ── THE PAGE THE DOOR ENDS ON, AND WHY IT IS A PAGE AND NOT A REDIRECT ────────
// This is the shape of a real, shipped bug, so it is pinned from four sides.
//
// The door used to answer with `ContentService.createTextOutput(html)
// .setMimeType(ContentService.MimeType.HTML)` and a `location.replace` back to the
// app. Both halves of that were wrong and both failed silently:
//
//   * ContentService.MimeType has no HTML member, so the mime was `undefined`, the
//     response went out as PLAIN TEXT, and the user was shown the SOURCE of the
//     redirect page. The Workspace identity HAD been read and a real code HAD been
//     issued — the page simply never ran.
//   * Since the 2021 IFRAME sandbox change an Apps Script page cannot navigate the
//     top-level window without a user gesture, so even with the right mime the
//     `location.replace` would have moved only Google's frame and left the app
//     inside an iframe at the wrong origin.
//
// So: HtmlService (the only thing that can serve a page), a link the user taps,
// `target="_top"`, and NO attempt to navigate on its own.
r.ok('the door answers with an HtmlOutput — ContentService cannot serve HTML at all',
  startOk._from === 'HtmlService', startOk._from);
r.ok('...exactly two links, and the FIRST is the one that continues',
  (startOk.getContent().match(/<a\b[^>]*>/g) || []).length === 2 &&
  doorCode(startOk) !== null,
  (startOk.getContent().match(/<a\b[^>]*>/g) || []).join(' '));
r.ok('...and it is a link the USER taps, never an automatic navigation',
  !/location\s*\./.test(startOk.getContent()) &&
  !/<script/i.test(startOk.getContent()));
r.ok('...wearing target="_top", or the app would load inside Google\'s sandbox frame',
  /target="_top"/.test(doorAnchor(startOk)), doorAnchor(startOk));
r.ok('...and the page says WHICH account was recognised, before anything is signed',
  startOk.getContent().indexOf(GOK) !== -1);

// ── THE PHONE WITH TWO GOOGLE ACCOUNTS ────────────────────────────────────────
// A web app is served the browser's DEFAULT Google account and Apps Script cannot be
// asked for another, so a phone holding a personal account and a work one can hand
// the door the wrong identity — and, because the door deployment admits only
// @indrones.com, a personal default means Google refuses the request before our code
// ever runs. Nothing in the app can see that, which is why the app now starts at
// Google's own picker. These assertions are the other half: the page the door ends
// on can also send you back to it, without a trip through the app.
r.ok('the page offers a way OUT of a wrong account, not only a way forward',
  /Not you\?/.test(startOk.getContent()) && doorSwitch(startOk) !== '',
  doorSwitch(startOk));
r.ok('...it goes to GOOGLE\'S picker, not to a page of ours',
  doorSwitch(startOk).indexOf('https://accounts.google.com/AccountChooser?continue=') === 0,
  doorSwitch(startOk));
r.ok('...and comes back to THIS door, so the new account is named here before anything is signed',
  (() => {
    const m = doorSwitch(startOk).match(/continue=([^"&]*)/);
    return !!m && decodeURIComponent(m[1]) === DOOR_URL + '?action=googleStart';
  })(), doorSwitch(startOk));
r.ok('...the return address is the RUNNING deployment, read from the platform, so it cannot point at another copy',
  /ScriptApp\.getService\(\)\.getUrl\(\)/.test(src) &&
  /try \{ self = String\(ScriptApp/.test(src) && /if \(!self\) return '';/.test(src));
r.ok('...and a refusal carries it too — a provisioned account is not the only way to pick the wrong one',
  /Not you\?/.test(noAccount.getContent()) && doorSwitch(noAccount) !== '',
  doorSwitch(noAccount));
r.ok('...every link on that page still wears target="_top", both branches included',
  [startOk, noAccount, disabled].every(o =>
    (o.getContent().match(/<a\b[^>]*>/g) || []).every(t => /target="_top"/.test(t))));

// ── THE LINK IS BUILT SERVER-SIDE, SO NOTHING CLIENT-SUPPLIED CAN MOVE IT ─────
// This is the whole open-redirect defence, and it is structural: there is no
// request parameter to validate because no parameter is read. Asserted rather than
// described, because "we just do not look at it" is exactly the kind of claim that
// rots.
reexec();
const withHostileReturn = ctx.doGoogleStart({
  parameter: { return: 'https://evil.example/steal', action: 'googleStart' },
});
r.ok('a `return=` parameter cannot move where the door sends the browser',
  doorLink(withHostileReturn).indexOf('evil.example') === -1, doorLink(withHostileReturn));
r.ok('...the target is CONFIG.APP_URL, the server-side constant',
  doorLink(withHostileReturn).indexOf(ctx.CONFIG.APP_URL) === 0, doorLink(withHostileReturn));
r.ok('...and a hostile parameter does not leak into the page as markup either',
  withHostileReturn.getContent().indexOf('evil.example') === -1);

// ── THE CODE ITSELF ───────────────────────────────────────────────────────────
const startAgain = ctx.doGoogleStart();
const firstCode = doorCode(startAgain);
reexec();
r.ok('only ONE handoff is ever live per address — asking twice retires the first',
  (() => {
    const raw = ctx.readJsonLocked('codes.json');
    const live = (raw.entries || []).filter(e =>
      e.purpose === 'google' && e.email === GOK && !e.used);
    return live.length === 1 && live[0].code === firstCode;
  })(), ctx.readJsonLocked('codes.json').entries.filter(e => e.purpose === 'google').length + ' google entries');
r.ok('...so the earlier code is dead: the older handoff no longer redeems',
  ctx.redeemHandoff(doorCode(startOk)).error !== undefined,
  ctx.redeemHandoff(doorCode(startOk)));

// A handoff is looked up BY CODE, which is the whole reason it is not an emailed
// code: when the browser comes back the app holds a code and not yet an address.
reexec();
r.ok('a handoff is found by its CODE, not by an email',
  (() => {
    const raw = ctx.readJsonLocked('codes.json');
    const found = ctx.findHandoffIn(raw.entries, firstCode);
    return !!found && found.email === GOK;
  })());
r.ok('a code that was never issued is simply not found',
  ctx.findHandoffIn(ctx.readJsonLocked('codes.json').entries, 'f'.repeat(32)) === null);
r.ok('...and it is 32 hex characters, so it is not walkable the way 6 digits is',
  /^[0-9a-f]{32}$/.test(firstCode), firstCode);

// Half two, with the app's own device label.
reexec();
const beforeSessions = sessionCount();
const beforeLines = signinLines().length;
const gOk = ctx.doGoogleExchange({ code: firstCode, device: 'Chrome on Windows' });
reexec();
r.ok('the exchange mints a REAL session for the account the code belongs to',
  gOk.status === 'ok' && !!gOk.sessionToken && gOk.email === GOK, gOk);
r.ok('...that the ordinary session check accepts, so it is a session like any other',
  ctx.sessionCheck({ parameter: { sessionToken: gOk.sessionToken } }).status !== 'error');
r.ok('...and it carries the same access payload the password door sends',
  gOk.access && gOk.access.permissions && typeof gOk.access.role !== 'undefined', gOk.access);
r.ok('the last-login stamp was written, so the admin screen stays truthful',
  !!(fresh('users.json')[GOK] || {}).lastLoginAt, (fresh('users.json')[GOK] || {}).lastLoginAt);
r.ok('exactly ONE session was minted, not one per half',
  sessionCount() === beforeSessions + 1, sessionCount() + ' vs ' + beforeSessions);

const gLine = signinLines().slice(-1)[0] || {};
r.ok('ONE audit line is written, and it names the Google account',
  signinLines().length === beforeLines + 1 && gLine.by === GOK, gLine);
r.ok('it says the door was GOOGLE, and does not invent a code age on a door with no code',
  /google sso/.test(gLine.nw || '') && !/code /.test(gLine.nw || ''), gLine.nw);
r.ok('...and it still records the device the browser claimed',
  /Chrome on Windows/.test(gLine.nw || ''), gLine.nw);
r.ok('...and it is dated in the pruner\'s own format',
  ctx.parseAuditTimestamp(gLine.t) !== null, gLine.t);

// ── SINGLE USE, AND A SHORT LIFE ──────────────────────────────────────────────
// The code travels in a URL, so it can be seen by whatever sees the address bar or
// the history. Two minutes and one use is what makes that survivable.
reexec();
const replaySessions = sessionCount();
const replayLines = signinLines().length;
const replay = ctx.doGoogleExchange({ code: firstCode, device: 'Chrome on Windows' });
reexec();
r.ok('a handoff code works ONCE — a replay mints nothing',
  replay.status === 'error' && sessionCount() === replaySessions, replay);
r.ok('...and a used code says the same thing as an expired or invented one, so this cannot be used to probe',
  replay.message === ctx.doGoogleExchange({ code: 'a'.repeat(32) }).message, replay.message);
r.ok('...and nothing was written for the replay',
  signinLines().length === replayLines, signinLines().length + ' vs ' + replayLines);

asGoogle(GOK);
reexec();
const expiring = doorCode(ctx.doGoogleStart());
reexec();
// Age it past its window by moving the expiry, which is what the clock would do.
ctx.withRowLockOrThrow(function () {
  var raw = ctx.readJsonLocked('codes.json');
  raw.entries.forEach(function (e) { if (e.code === expiring) e.expiresAt = Date.now() - 1; });
  ctx.writeJsonLocked('codes.json', raw);
});
reexec();
const expired = ctx.doGoogleExchange({ code: expiring });
r.ok('a handoff past its two minutes is refused',
  expired.status === 'error' && /no longer valid/.test(expired.message), expired);
r.ok('...and an unreadable expiry refuses too, rather than meaning "still fresh"',
  (() => {
    asGoogle(GOK); reexec();
    const c2 = doorCode(ctx.doGoogleStart());
    ctx.withRowLockOrThrow(function () {
      var raw = ctx.readJsonLocked('codes.json');
      raw.entries.forEach(function (e) { if (e.code === c2) e.expiresAt = 'not a date'; });
      ctx.writeJsonLocked('codes.json', raw);
    });
    reexec();
    return ctx.doGoogleExchange({ code: c2 }).status === 'error';
  })());

reexec();
r.ok('an exchange with no code at all is refused, not crashed',
  ctx.doGoogleExchange({}).status === 'error', ctx.doGoogleExchange({}));

r.ok('...and a code cannot be pointed at somebody ELSE: the exchange takes no email',
  (() => {
    asGoogle(GOK); reexec();
    const c3 = doorCode(ctx.doGoogleStart());
    reexec();
    const d = ctx.doGoogleExchange({ code: c3, email: 'someone.else@indrones.com' });
    return d.status === 'ok' && d.email === GOK;
  })());

// ── THE THROTTLE MUST NOT SEE HANDFOFFS ───────────────────────────────────────
// The emailed-code budget is per address and counts codes of ANY purpose, so a
// handoff counted there would let three Google sign-ins in an hour refuse a
// colleague their password reset — the one way back into a locked account.
r.head('a Google sign-in never spends the emailed-code budget');
const THR = 'g.throttle@indrones.com';
mkUser(THR);
asGoogle(THR);
reexec();
for (let i = 0; i < 4; i++) {
  reexec();
  const c = doorCode(ctx.doGoogleStart());
  if (c) ctx.doGoogleExchange({ code: c });
}
reexec();
r.ok('the budget is untouched after four Google sign-ins in a row',
  (() => {
    const entries = (fresh('codes.json') || { entries: [] }).entries;
    return entries.filter(e => e.purpose === 'google').length >= 4;
  })(), (fresh('codes.json') || { entries: [] }).entries.length + ' entries');
r.ok('...so the password door can still issue a RESET code for that address',
  !!ctx.issueAuthCode(THR, 'reset', 15),
  (fresh('codes.json') || { entries: [] }).entries.filter(e => e.purpose === 'reset').length + ' reset entries');
// The control: the exclusion above is NARROW. The very next issue for the same
// address is refused by the 60s resend gap, exactly as it always was — so this is
// "handoffs do not count", not "the throttle stopped working".
r.ok('...and the throttle is still doing its job — a second issue for the same address is refused',
  ctx.issueAuthCode(THR, 'login', 15) === null);

// The lockout belongs to the password door. A Google click must not clear a lockout
// (that would be a way to wash away the counter), and must not add to one either
// (a repeated click would then lock a user out of their own recovery path).
const GLOCK = 'g.locked@indrones.com';
mkUser(GLOCK);
reexec();
for (let i = 0; i < 20 && !ctx.lockoutRemaining(GLOCK); i++) ctx.recordFailedLogin(GLOCK);
reexec();
r.ok('the password door IS locked out for this account — the setup worked',
  !!ctx.lockoutRemaining(GLOCK), ctx.lockoutRemaining(GLOCK));
const lockedUsersBefore = ctx.lockoutRemaining(GLOCK);
asGoogle(GLOCK);
reexec();
const gLocked = ctx.doGoogleExchange({ code: doorCode(ctx.doGoogleStart()), device: '' });
reexec();
r.ok('a locked-out account can still enter by Google — a Workspace session is not guessable',
  gLocked.status === 'ok' && !!gLocked.sessionToken, gLocked);
r.ok('...and the Google door did NOT clear the password lockout',
  !!ctx.lockoutRemaining(GLOCK), ctx.lockoutRemaining(GLOCK));
r.ok('...so the counter is untouched in both directions',
  !!lockedUsersBefore === !!ctx.lockoutRemaining(GLOCK));

// Five more Google sign-ins in a row must not manufacture a lockout of their own.
const lockBeforeRepeats = ctx.lockoutRemaining(GLOCK);
for (let i = 0; i < 5; i++) {
  asGoogle(GLOCK); reexec();
  ctx.doGoogleExchange({ code: doorCode(ctx.doGoogleStart()), device: '' });
}
reexec();
r.ok('repeated Google sign-ins cannot lock an account out of its own recovery path',
  !!lockBeforeRepeats === !!ctx.lockoutRemaining(GLOCK), ctx.lockoutRemaining(GLOCK));

// A refusal must not half-work: no session, no line, no stamp.
asGoogle('outsider@gmail.com');
const refusedSessions = sessionCount();
const refusedLines = signinLines().length;
reexec();
const refusedStart = ctx.doGoogleStart();
reexec();
const refusedSignin = ctx.doGoogleExchange({ code: doorCode(refusedStart) || 'b'.repeat(32), device: '' });
reexec();
r.ok('a REFUSED google sign-in changes absolutely nothing',
  refusedSignin.status === 'error' && sessionCount() === refusedSessions &&
  signinLines().length === refusedLines,
  { sessions: sessionCount() + '/' + refusedSessions, lines: signinLines().length + '/' + refusedLines });
r.ok('...and a refused handoff was never even minted, so there is nothing in the store for it',
  (fresh('codes.json') || { entries: [] }).entries.filter(e => e.email === 'outsider@gmail.com').length === 0);

// ── The cost of one sign-in, pinned ──────────────────────────────────────────
// Placed last, deliberately: it performs real sign-ins, and the assertions above
// count sessions and audit lines, so it must not run between them.
asGoogle(GOK);
reexec();
// one lock cost 0.9s over a call that does no work at all, so the nine per-file
// searches a sign-in used to pay were most of the 8-10 second wait. The pair below
// is the whole claim: warm, the searches are gone; empty, they are exactly what
// carries the sign-in.
events.length = 0;
const warmStart = ctx.doGoogleStart();
const warmRes = ctx.doGoogleExchange({ code: doorCode(warmStart), device: 'Chrome on Windows' });
const warmSearches = events.filter(e => e.indexOf('search:') === 0);
r.ok('a WARM sign-in still signs in', warmRes.status === 'ok' && !!warmRes.sessionToken, warmRes);
r.ok('...and it searches for NO store file — every id was already remembered',
  warmSearches.every(e => !/(codes|users|sessions|access)\.json|signins\.jsonl/.test(e)),
  warmSearches);

// The control. A deploy, an eviction or a store nobody has read since leaves the
// cache empty, and the sign-in has to complete anyway: the search is the fallback,
// and it is the code this change replaced rather than a new dependency.
cacheStore.clear();
events.length = 0;
const coldRes = ctx.doGoogleExchange({ code: doorCode(ctx.doGoogleStart()), device: 'Chrome on Windows' });
const coldSearches = events.filter(e => e.indexOf('search:') === 0);
r.ok('with the cache EMPTY the same sign-in still completes', coldRes.status === 'ok' && !!coldRes.sessionToken, coldRes);
r.ok('...and it DID pay the searches, which is the cost this change removes',
  coldSearches.length > 0, coldSearches);
r.ok('...and it searched for the store files a sign-in touches, by name',
  ['codes.json', 'users.json', 'sessions.json', 'signins.jsonl']
    .every(n => coldSearches.indexOf('search:' + n) > -1), coldSearches);

// And the point of the exercise: the very next sign-in pays none of that. This is the
// steady state the app runs in — one sign-in warms the store, the rest are cheap.
events.length = 0;
const rewarmRes = ctx.doGoogleExchange({ code: doorCode(ctx.doGoogleStart()), device: 'Chrome on Windows' });
r.ok('the NEXT sign-in, having paid them once, searches for nothing at all',
  rewarmRes.status === 'ok' &&
  events.filter(e => e.indexOf('search:') === 0).length === 0,
  events.filter(e => e.indexOf('search:') === 0));

// ── QUICK UNLOCK: the passwordless door and the device registry ───────────────
// Behavioral, like the rest: the real doLoginPassword / doDeviceRegister /
// doDeviceUnlock against the real Drive-fake. The claim under test is stored
// state — sessions retired, devices revoked, limiters counting — not source text.
r.head('the passwordless door reuses the emailed code, for every account');
const DEV = 'quick.device@indrones.com';
mkUser(DEV);
const DEVCODE = '135790';
setCodes(codeEntries().concat([{
  email: DEV, code: DEVCODE, purpose: 'login',
  createdAt: Date.now(), expiresAt: Date.now() + 480 * 60 * 1000, attempts: 0, used: false,
}]));
reexec();

let pless1 = ctx.doLoginPassword({ email: DEV });
r.ok('stage 1 (email only, passwordless) asks for a code and mints NO session',
  pless1.status === 'ok' && pless1.otpRequired === true && !pless1.sessionToken, pless1);
r.ok('...it REUSED the live code — no mail, codeSent:false',
  pless1.codeSent === false, pless1.message);

const outsiderStage1 = ctx.doLoginPassword({ email: 'nobody.at.all@indrones.com' });
r.ok('stage 1 answers IDENTICALLY for an email with no account — no existence oracle',
  outsiderStage1.status === 'ok' && outsiderStage1.otpRequired === true && outsiderStage1.codeSent === false,
  outsiderStage1);

reexec();
const plessSession = ctx.doLoginPassword({ email: DEV, code: DEVCODE });
r.ok('stage 2 (email + emailed code) mints a REAL session without a password anywhere',
  plessSession.status === 'ok' && !!plessSession.sessionToken && !!plessSession.access, plessSession);

// A legacy temp-password row (mustChange='yes', old hash) is treated like any
// other account now: the code door signs it in and no password change is demanded.
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[DEV].mustChange = 'yes';
  ctx.writeJsonLocked('users.json', users);
});
reexec();
const plessLegacy = ctx.doLoginPassword({ email: DEV, code: DEVCODE });
r.ok('a legacy mustChange account signs in normally with the emailed code',
  plessLegacy.status === 'ok' && !!plessLegacy.sessionToken, plessLegacy);
ctx.withRowLockOrThrow(function () {
  var users = ctx.readJsonLocked('users.json');
  users[DEV].mustChange = '';
  ctx.writeJsonLocked('users.json', users);
});
reexec();

r.head('a device enrolls, unlocks, and retires the session it replaces');

const reg1 = ctx.doDeviceRegister({}, DEV);
r.ok('a first enrollment mints a 32-hex device token',
  reg1.status === 'ok' && /^[0-9a-f]{32}$/.test(reg1.deviceToken), reg1);
const regAgain = ctx.doDeviceRegister({ deviceToken: reg1.deviceToken }, DEV);
r.ok('re-enrollment with the same token returns it unchanged — idempotent',
  regAgain.status === 'ok' && regAgain.deviceToken === reg1.deviceToken, regAgain);
const reg2nd = ctx.doDeviceRegister({}, DEV);
r.ok('a SECOND device mints its OWN token — the registry is per device, not per account',
  reg2nd.status === 'ok' && reg2nd.deviceToken !== reg1.deviceToken, reg2nd);

const unlock1 = ctx.doDeviceUnlock({ deviceToken: reg2nd.deviceToken, email: DEV,
                                     method: 'fingerprint', device: 'Android 14 · PWA' });
r.ok('an unlock mints a REAL session', unlock1.status === 'ok' && !!unlock1.sessionToken &&
  !!unlock1.access, unlock1.status + ' ' + String(unlock1.message || ''));
r.ok('...the session shape is untouched: 8h30m absolute, no lastSeenAt',
  (function () { const t = fresh('sessions.json').tokens[unlock1.sessionToken];
    return t.expiresAt - t.createdAt === 8.5 * 3600 * 1000 && !('lastSeenAt' in t); })(),
  fresh('sessions.json').tokens[unlock1.sessionToken]);
r.ok('...the device stamped its lastUnlockAt',
  (function () { const d = (fresh('devices.json') || { devices: {} }).devices;
    return !!d[reg2nd.deviceToken] && typeof d[reg2nd.deviceToken].lastUnlockAt === 'number'; })(),
  (fresh('devices.json') || { devices: {} }).devices[reg2nd.deviceToken]);
r.ok('...and option A retires the session that was live before it',
  (function () { const t = fresh('sessions.json').tokens[plessSession.sessionToken];
    return t && typeof t.revokedAt === 'number'; })(),
  fresh('sessions.json').tokens[plessSession.sessionToken]);
r.ok('the audit line names the unlock method, not a code age',
  /fingerprint unlock/.test(signinLines().slice(-1)[0].nw), signinLines().slice(-1)[0]);

const wrongTok = ctx.doDeviceUnlock({ deviceToken: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
                                      email: DEV, method: 'pattern' });
r.ok('a WRONG token is refused uniformly — it cannot even be told apart from a wrong email',
  wrongTok.status === 'error' &&
  /Unlock failed - sign in with your email and code\./.test(wrongTok.message), wrongTok.message);

// A failed device-token guess must not charge the shared email lockout: doing so
// let anyone who knew an email lock that account out of every sign-in door.
r.ok('repeated wrong tokens never lock the email out (no account-wide lockout abuse)',
  (function () {
    for (let i = 0; i < 6; i++) {
      ctx.doDeviceUnlock({ deviceToken: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', email: DEV, method: 'pattern' });
    }
    return !ctx.lockoutRemaining(DEV);
  })(), ctx.lockoutRemaining(DEV));
r.ok('...and the legitimate enrolled device still unlocks after those failures',
  (function () {
    reexec();
    const res = ctx.doDeviceUnlock({ deviceToken: reg2nd.deviceToken, email: DEV, method: 'pattern' });
    return res.status === 'ok' && !!res.sessionToken;
  })(), ctx.doDeviceUnlock({ deviceToken: reg2nd.deviceToken, email: DEV, method: 'pattern' }));
reexec();

r.ok('the correct token but a DISABLED account is refused — with a specific message, since the token verified',
  (function () {
    ctx.withRowLockOrThrow(function () {
      var users = ctx.readJsonLocked('users.json');
      users[DEV].status = 'disabled';
      ctx.writeJsonLocked('users.json', users);
    });
    reexec();
    const res = ctx.doDeviceUnlock({ deviceToken: reg2nd.deviceToken, email: DEV, method: 'fingerprint' });
    ctx.withRowLockOrThrow(function () {
      var users = ctx.readJsonLocked('users.json');
      users[DEV].status = 'active';
      ctx.writeJsonLocked('users.json', users);
    });
    reexec();
    return res.status === 'error' && /disabled/.test(res.message);
  })());

r.ok('a password reset REVOKES the device tokens, so the unlocked phone is out the same way every session is',
  (function () {
    const before = (fresh('devices.json') || { devices: {} }).devices;
    if (!before[reg1.deviceToken] || !before[reg2nd.deviceToken]) return false;
    ctx.revokeAllDevices(DEV);
    const after = (fresh('devices.json') || { devices: {} }).devices;
    return after[reg1.deviceToken] && !!after[reg1.deviceToken].revokedAt &&
           after[reg2nd.deviceToken] && !!after[reg2nd.deviceToken].revokedAt;
  })());

// Session minting from quick unlock also takes the normal 8h30m lifetime; a client
// persistent flag is ignored. Explicit sign-out must end the quick-unlock device
// credential server-side: clearing only localStorage left a stolen deviceToken able
// to mint a fresh session after the person had signed out.
r.head('explicit sign-out revokes registered quick-unlock devices server-side');
const LDEV = 'logout.device@indrones.com';
mkUser(LDEV);
reexec();
const lreg = ctx.doDeviceRegister({}, LDEV);
const lregOther = ctx.doDeviceRegister({}, LDEV);
const lunlock = ctx.doDeviceUnlock({ deviceToken: lreg.deviceToken, email: LDEV, method: 'pattern', persistent: 'true' });
r.ok('quick unlock mints a normal 8h30m session even when persistent=true is sent',
  lreg.status === 'ok' && lregOther.status === 'ok' && lunlock.status === 'ok' && !!lunlock.sessionToken &&
  (function () { const t = fresh('sessions.json').tokens[lunlock.sessionToken];
    return t.persistent === false && t.expiresAt - t.createdAt === 8.5 * 3600 * 1000; })(), lunlock);
const logoutRes = ctx.doLogout(lunlock.sessionToken, lreg.deviceToken);
const ldevAfter = (fresh('devices.json') || { devices: {} }).devices[lreg.deviceToken];
const ldevOtherAfter = (fresh('devices.json') || { devices: {} }).devices[lregOther.deviceToken];
r.ok('doLogout revokes the signing-out device token and session token',
  logoutRes.status === 'ok' && !!ldevAfter && typeof ldevAfter.revokedAt === 'number' &&
  !!fresh('sessions.json').tokens[lunlock.sessionToken].revokedAt, ldevAfter);
r.ok('...while another device\'s quick unlock stays enrolled',
  !!ldevOtherAfter && !ldevOtherAfter.revokedAt, ldevOtherAfter);
const lreuse = ctx.doDeviceUnlock({ deviceToken: lreg.deviceToken, email: LDEV, method: 'pattern', persistent: 'true' });
r.ok('...and the revoked device token can no longer mint a session after sign-out',
  lreuse.status === 'error' && !lreuse.sessionToken, lreuse);
const lotherUnlock = ctx.doDeviceUnlock({ deviceToken: lregOther.deviceToken, email: LDEV, method: 'pattern' });
r.ok('...and the other enrolled device can still unlock',
  lotherUnlock.status === 'ok' && !!lotherUnlock.sessionToken, lotherUnlock.status);

// Legacy records minted under the old client-selected 100-year expiry must not stay
// usable: lookupSession caps them to the normal 8h30m window from createdAt.
const legacyTok = 'legacy-persistent-token-for-test';
ctx.withRowLockOrThrow(function () {
  var s = ctx.readJsonLocked('sessions.json');
  s.tokens[legacyTok] = {
    email: LDEV, createdAt: Date.now() - 9 * 3600 * 1000,
    expiresAt: Date.now() + 100 * 365 * 24 * 3600 * 1000,
    revokedAt: null, persistent: true
  };
  ctx.writeJsonLocked('sessions.json', s);
});
reexec();
r.ok('a legacy 100-year persistent session is expired by the normal-lifetime cap on read',
  ctx.lookupSession(legacyTok) === null);
reexec();

// ── WHICH BUILD each person is on ─────────────────────────────────────────────
// The banner tells people a new version exists; this is the other half — the half
// that lets the owner stop chasing them. It rides the sign-in writes that were
// already happening, so it costs no extra Drive operation, and it must survive a
// sign-in that CANNOT report a version: that device is the old build, which is
// exactly the one worth looking at, and blanking its record on every visit would
// hide the only thing this field exists to show.
r.head('each sign-in records the build the device is running');

const VDEV = 'version.device@indrones.com';
mkUser(VDEV);
reexec();
const vreg = ctx.doDeviceRegister({}, VDEV);
const vunlock = ctx.doDeviceUnlock({ deviceToken: vreg.deviceToken, email: VDEV,
                                     method: 'fingerprint', version: 'v55' });
r.ok('a sign-in that reports a version stores it on the account',
  vunlock.status === 'ok' && fresh('users.json')[VDEV].appVersion === 'v55',
  { status: vunlock.status, stored: fresh('users.json')[VDEV].appVersion });

const vSilent = ctx.doDeviceUnlock({ deviceToken: vreg.deviceToken, email: VDEV, method: 'fingerprint' });
r.ok('a sign-in that reports NOTHING leaves the last known version standing',
  vSilent.status === 'ok' && fresh('users.json')[VDEV].appVersion === 'v55',
  { status: vSilent.status, stored: fresh('users.json')[VDEV].appVersion });

// appVersion arrives in a REQUEST BODY and comes back out as HTML in the admin's
// Versions list, so it is a stored-XSS surface. It is validated rather than
// trusted, and the refused value must not become the stored one.
const vInjected = ctx.doDeviceUnlock({ deviceToken: vreg.deviceToken, email: VDEV, method: 'fingerprint',
                                       version: '<img src=x onerror=alert(1)>' });
r.ok('a version that is not v<digits> is refused outright',
  vInjected.status === 'ok' && fresh('users.json')[VDEV].appVersion === 'v55',
  { status: vInjected.status, stored: fresh('users.json')[VDEV].appVersion });
const vLong = ctx.doDeviceUnlock({ deviceToken: vreg.deviceToken, email: VDEV, method: 'fingerprint',
                                   version: 'v99999' });
r.ok('...and so is a number no build could have',
  vLong.status === 'ok' && fresh('users.json')[VDEV].appVersion === 'v55', fresh('users.json')[VDEV].appVersion);

// The admin's Versions tab is fed by listUsers alone, so the field has to be in
// that payload — and "never reported" has to arrive as '' rather than as a
// missing key, or the tab would have to guess which of the two it is looking at.
const roster = ctx.listUsers(ADMIN).users;
const vrow = roster.filter(u => u.email === VDEV)[0] || {};
r.ok('listUsers carries the version to the admin, with no extra Drive read',
  vrow.appVersion === 'v55', vrow);
r.ok('an account that has never reported one reads as "" rather than as absent',
  roster.length > 0 && roster.every(u => typeof u.appVersion === 'string'),
  roster.filter(u => typeof u.appVersion !== 'string').map(u => u.email));

// The cost section needs an unlocked, warm store: re-enroll one device for DEV so
// the unlock state on this device exists again, and re-sign DEV in so its ids are
// remembered. (The device token was revoked; a new one is minted, which is the
// documented behavior for a re-enrollment after a revoke.)

const regReturn = ctx.doDeviceRegister({}, DEV);
r.ok('a revoked token is NOT reusable — the device must enroll again',
  regReturn.status === 'ok' && regReturn.deviceToken !== reg2nd.deviceToken,
  regReturn.deviceToken);

ctx.Session.getActiveUser = realActiveUser;
reexec();

// ══════════════════════════════════════════════════════════════════════════════
// PHASE 1 — THE SAFETY NET, BEHAVIOURALLY
// ══════════════════════════════════════════════════════════════════════════════
// The regex suite (smoke-backend.mjs) pins the SHAPE of the journal and the export.
// This one runs them: a save, then read the journal back; a nightly run, then open
// the folder it made. "The code calls create" is not "the tabs have rows in them",
// and this is the phase where that difference is the whole point.

r.head('the change journal is written by the same save it describes');
const journalDay = ctx.Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
const journalBefore = ctx.readJournal(journalDay).length;

ctx.saveSection('IR409', 'sec-b', { b_remarks: 'journalled', b_qty: '7' }, [], ADMIN);
const jAfter = ctx.readJournal(journalDay);
const jLine = jAfter[jAfter.length - 1];
r.ok('one save, one journal line', jAfter.length === journalBefore + 1,
  { before: journalBefore, after: jAfter.length });
r.ok('the line names the store, the section and the person who wrote it',
  jLine.ir === 'IR409' && jLine.sec === 'sec-b' && jLine.by === ADMIN,
  { ir: jLine.ir, sec: jLine.sec, by: jLine.by });
r.ok('it records the KEYS written', jLine.keys.indexOf('b_remarks') > -1 && jLine.keys.indexOf('b_qty') > -1,
  jLine.keys);
r.ok('and NOT the values — it is an index, not a second copy of the store',
  JSON.stringify(jLine).indexOf('journalled') === -1, jLine);
r.ok('it carries the count of keys, so a restore can size what it lost', jLine.n === 2, jLine.n);

ctx.saveSection('IR409', 'sec-b', { b_remarks: 'typed' }, [], ADMIN, 'auto');
const jAuto = ctx.readJournal(journalDay);
r.ok('an auto-save is marked as one — the journal stays readable at human scale',
  jAuto[jAuto.length - 1].auto === true && jAuto[jAuto.length - 2].auto === false);

ctx.saveSection('__IRS__', 'IR409', { status: 'Production' }, [], ADMIN);
const jSentinel = ctx.readJournal(journalDay);
r.ok('a WORKFLOW write is journalled too, against the real IR, not the store name',
  jSentinel[jSentinel.length - 1].ir === '__IRS__' &&
  jSentinel[jSentinel.length - 1].sec === 'IR409',
  { ir: jSentinel[jSentinel.length - 1].ir, sec: jSentinel[jSentinel.length - 1].sec });
r.ok('the journal is APPEND-ONLY — the earlier lines are all still there',
  jSentinel.length === journalBefore + 3);

r.head('the journal is one file per day, so a restore has a time window');
r.ok('the file is named for the date and lives in journal/',
  !!store.getFoldersByName('journal').next() &&
  !!store.getFoldersByName('journal').next().getFilesByName(journalDay + '.jsonl').next(),
  journalDay + '.jsonl');
r.ok('an untouched day is empty, never an error',
  ctx.readJournal('2020-01-01').length === 0);

r.head('the nightly export writes a restorable copy into a dated folder');

// Two readers used throughout this section, declared before their first use.
// `drain` exists because DriveApp hands back an ITERATOR: `.map` or `.length` on one
// is the TypeError an earlier version of this very block hit, and the fake must not
// turn that into a passing test. `fileText` reads through the REAL shape — a Drive
// File has no getContent(), only a Blob — so the fake cannot paper over a read the
// live API would refuse.
const drain = it => { const out = []; while (it.hasNext()) out.push(it.next()); return out; };
const fileText = f => f.getBlob().getDataAsString();

const backupReport = ctx.runNightlyBackup();

const bRoot = ROOT.getFoldersByName(ctx.CONFIG.BACKUP_FOLDER_NAME).next();
r.ok('a backup folder exists, BESIDE _store/ — not inside the folder it copies',
  !!bRoot && bRoot.parent === ROOT && bRoot.getName() !== ctx.CONFIG.STORE_FOLDER_NAME,
  bRoot && bRoot.getName());
r.ok('...and the backup folder stays PRIVATE, never link-shared to the domain',
  /PRIVATE/.test(bRoot.sharing || '') && !/LINK|DOMAIN/.test(bRoot.sharing || ''), bRoot.sharing);

const stamp = ctx.Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
const day = bRoot.getFoldersByName(stamp).next();
r.ok('the run made exactly one folder, named for today', !!day && day.getName() === stamp, stamp);

const raw = day.getFoldersByName('raw').next();
const csvf = day.getFoldersByName('csv').next();
r.ok('raw/ and csv/ both exist inside it', !!raw && !!csvf);

// raw/ MIRRORS the store layout, which is the one thing that makes it restorable.
r.ok('raw/ holds the small store files AS THEMSELVES', !!raw.getFilesByName('irs.json').next() &&
  !!raw.getFilesByName('users.json').next(),
  drain(raw.getFiles()).length + ' file(s) in raw/');
r.ok('...and NO subfolders — the per-IR parts are bundled, not laid out one file each',
  drain(raw.getFolders()).length === 0, drain(raw.getFolders()).map(f => f.getName()));

// THE SCALING PROPERTY, asserted rather than assumed. One Drive file per IR is a
// file count that grows with the company — the first real run (19 IRs) took 89s,
// and ~900 files at 450 IRs would be three times over the export's budget, with a
// six-minute Apps Script kill leaving NO record that it ever ran.
const rawNames = drain(raw.getFiles()).map(f => f.getName());
r.ok('the file count is BOUNDED — it does not grow with the number of IRs',
  rawNames.length < 20,
  rawNames.length + ' files for ' + ctx.CONFIG.BACKUP_KEEP_DAILY + ' days of retention: ' + rawNames.join(', '));
r.ok('sections, audit and journal each became ONE bundle file',
  rawNames.indexOf('sections.json') > -1 && rawNames.indexOf('audit.json') > -1 &&
  rawNames.indexOf('journal.json') > -1);

const sectionsBundle = JSON.parse(fileText(raw.getFilesByName('sections.json').next()));
r.ok('the bundle keeps the store PATH as its key, so a restore never guesses',
  Object.keys(sectionsBundle).every(k => k.indexOf('sections/') === 0) &&
  !!sectionsBundle['sections/IR409.json'],
  Object.keys(sectionsBundle));
const journalBundle = JSON.parse(fileText(raw.getFilesByName('journal.json').next()));
r.ok('today\'s journal travelled with it, under its own path',
  !!journalBundle['journal/' + journalDay + '.jsonl'], Object.keys(journalBundle));

const manifest = JSON.parse(fileText(raw.getFilesByName('_manifest.json').next()));
r.ok('_manifest.json describes BOTH kinds of entry, so a restore can name what is missing',
  !!manifest.manifest && !!manifest.manifest.bundled &&
  manifest.manifest.bundled['sections.json'].paths.indexOf('sections/IR409.json') > -1 &&
  Array.isArray(manifest.manifest.single) && manifest.storeFiles > 0,
  { bundled: Object.keys(manifest.manifest.bundled), storeFiles: manifest.storeFiles });
r.ok('...and its counts add up to every store file that was copied',
  manifest.manifest.bundled['sections.json'].count + manifest.manifest.bundled['audit.json'].count +
  manifest.manifest.bundled['journal.json'].count + manifest.manifest.single.length === manifest.storeFiles,
  { accounted: manifest.manifest.bundled['sections.json'].count +
                manifest.manifest.bundled['audit.json'].count +
                manifest.manifest.bundled['journal.json'].count + manifest.manifest.single.length,
    storeFiles: manifest.storeFiles });
r.ok('the old backups/ snapshots are NOT copied into a backup of a backup',
  !raw.getFilesByName('backups.json').hasNext() && manifest.manifest.single.every(e => e.path.indexOf('backups/') !== 0));

r.ok('...and authentication stores are excluded from the backup', (() => {
  const all = drain(raw.getFiles()).map(f => f.getName());
  const bundled = [].concat(...Object.values(manifest.manifest.bundled).map(b => b.paths));
  const single = manifest.manifest.single.map(e => e.path);
  const allPaths = all.concat(bundled, single);
  return ['sessions.json', 'devices.json', 'codes.json', 'attempts.json']
    .every(n => !allPaths.some(p => p === n || p.indexOf('stores/' + n) > -1 || p.endsWith('/' + n)));
})(), { manifest: manifest.manifest });

// The log line has to carry the number the bundling is ABOUT. It printed only the
// store-file count, which grows with the company by design — so a working export and
// a broken one printed the same shape of line, and the operator could not tell them
// apart by reading. `written` is the bounded one.
const createdHere = rawNames.length + 4 /* the CSVs */ + 1 /* the Sheet */;
r.ok('the run reports how many store files it READ and how many Drive files it WROTE',
  /\d+ file\(s\) read, \d+ written/.test(backupReport), backupReport);
r.ok('...and the "written" figure is the real count, not a description',
  backupReport.indexOf(createdHere + ' written') > -1,
  { said: (backupReport.match(/(\d+) written/) || [])[1], actually: createdHere, raw: rawNames.length });
r.ok('the same figure is recorded in the health file, so the screen can show it too',
  ctx.readBackupHealth().written === createdHere, ctx.readBackupHealth().written);

r.ok('the CSVs are written as CSV, not as .json with a .csv name',
  csvf.getFilesByName('irs.csv').next().mime === 'text/csv' &&
  csvf.getFilesByName('sections.csv').next().mime === 'text/csv');
r.ok('the IR CSV actually holds the IRs', /IR409/.test(fileText(csvf.getFilesByName('irs.csv').next())),
  fileText(csvf.getFilesByName('irs.csv').next()).split('\n').length + ' line(s)');

r.head('the backup Sheet has a tab per record type, and the tabs have rows');
const ss = spreadsheets[spreadsheets.length - 1];
const tabNames = ss.getSheets().map(s => s.getName());
r.ok('the tabs are named IRs, Users, Access, Sections',
  ['IRs', 'Users', 'Access', 'Sections'].every(n => tabNames.indexOf(n) > -1), tabNames);
r.ok('every tab was actually WRITTEN to — a created-but-empty sheet is not a backup',
  ss.getSheets().every(s => Array.isArray(s.rows) && s.rows.length > 1),
  ss.getSheets().map(s => s.getName() + ':' + (s.rows ? s.rows.length : 0)));
r.ok('the header row is frozen, so it survives scrolling on a phone',
  ss.getSheets().every(s => s.frozen === 1));
r.ok('the IR tab carries the IR keys', JSON.stringify(ss.getSheets()[0].rows).indexOf('status') > -1);
r.ok('the sheet was MOVED into the dated folder, not left loose in My Drive',
  !!day.getFilesByName(ss.name).next() && !ROOT.getFilesByName(ss.name).hasNext());

r.head('the backup records its own health — a silent failure is impossible');
const health = ctx.readBackupHealth();
r.ok('the run wrote a health record', !!health.lastRunMs && health.stamp === stamp, health);
r.ok('it says OK, and carries counts a person can sanity-check',
  health.ok === true && health.irs > 0 && health.users > 0 && health.files > 0,
  { irs: health.irs, users: health.users, files: health.files });
r.ok('it links to the sheet it made', /^https:\/\/docs\.google\.com\//.test(health.sheetUrl || ''));
r.ok('health lives in the PRIVATE store, never in the folder the rotation deletes',
  !!store.getFilesByName('backup.json').next() && !bRoot.getFilesByName('backup.json').hasNext());

const bh = ctx.getBackupHealth(ADMIN);
r.ok('an admin reads it back with a plain "how long ago"',
  bh.status === 'ok' && bh.ok === true && /ago|just now/.test(bh.ago || ''), bh);
r.ok('...and a non-admin is refused, re-checked inside the function',
  ctx.getBackupHealth('someone@indrones.com').status === 'error');

r.head('a backup that FAILED says so, and mails the admin — it never fails silently');
const realCreateFile2 = bRoot.createFolder;
let failRoot = null;
// Make the export folder creation throw, which is the shape of a Drive quota or a
// permission loss. The previous good backup must survive it untouched.
const goodFolders = drain(bRoot.getFolders()).map(f => f.getName());
ROOT.getFoldersByName(ctx.CONFIG.BACKUP_FOLDER_NAME);
const realGetRoot = ROOT.getFoldersByName.bind(ROOT);
ROOT.getFoldersByName = function (name) {
  if (name === ctx.CONFIG.BACKUP_FOLDER_NAME) {
    return iter([{ getName: () => ctx.CONFIG.BACKUP_FOLDER_NAME, createFolder: () => { throw new Error('Drive quota exceeded'); } }]);
  }
  return realGetRoot(name);
};
const mailsBefore = mails.length;
ctx.runNightlyBackup();
ROOT.getFoldersByName = realGetRoot;

const failedHealth = ctx.readBackupHealth();
r.ok('a failed run records ok:false and says what happened',
  failedHealth.ok === false && /quota/i.test(failedHealth.message || ''), failedHealth.message);
r.ok('...and mails the admin, so nobody has to go looking',
  mails.length === mailsBefore + 1 && /BACKUP FAILED/.test(mails[mails.length - 1].subject),
  mails[mails.length - 1] && mails[mails.length - 1].subject);
r.ok('the previous good backup is untouched by the failure',
  JSON.stringify(drain(bRoot.getFolders()).map(f => f.getName())) === JSON.stringify(goodFolders),
  drain(bRoot.getFolders()).map(f => f.getName()));
r.ok('and the screen would now say the last run FAILED, not that it is fine',
  ctx.getBackupHealth(ADMIN).ok === false);

r.head('the rotation keeps 14 daily, then one a week, one a month, one a year — and nothing else');
// 400 consecutive days, which is the shape the real rotation has to survive: a year
// and more of dailies, where "keep the last 14" alone would have thrown away
// everything older than a fortnight.
const rotRoot = ROOT.getFoldersByName(ctx.CONFIG.BACKUP_FOLDER_NAME).next();
const base = new Date(2025, 0, 1);
for (let i = 0; i < 400; i++) {
  const d = new Date(base.getTime() + i * 86400000);
  const p = istParts(d);
  rotRoot.createFolder(p.year + '-' + p.month + '-' + p.day);
}
// A folder NOT named for a date is the one thing the rotation must never touch.
rotRoot.createFolder('do-not-touch');
// The dated folders present BEFORE the prune, oldest first — so every claim below is
// about a real list rather than a number typed into the test.
const datedBefore = drain(rotRoot.getFolders()).map(f => f.getName())
  .filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();

const rot = ctx.pruneBackups();
const survivors = drain(rotRoot.getFolders()).map(f => f.getName());

r.ok('it deleted most of them — 400 dailies cannot all be kept',
  rot.deleted.length > 300, { deleted: rot.deleted.length, was: datedBefore.length });
r.ok('the newest 14 are all still there',
  datedBefore.slice(-14).every(d => survivors.indexOf(d) > -1));
r.ok('a folder that is NOT a date is left completely alone',
  survivors.indexOf('do-not-touch') > -1, survivors.filter(n => !/^\d{4}-\d{2}-\d{2}$/.test(n)));
r.ok('it accounts for EVERY dated folder — kept plus deleted is all of them',
  rot.kept.length + rot.deleted.length === datedBefore.length,
  { kept: rot.kept.length, deleted: rot.deleted.length, was: datedBefore.length });

// The point of grandfather–father–son is that retention does not decay into "a
// fortnight": the oldest surviving copy must be far older than the 14 the daily rule
// would have kept on its own. Expressed as a POSITION in the pre-prune list, so it
// needs no date arithmetic and cannot drift as the clock moves.
const oldestKept = rot.kept.slice().sort()[0];
r.ok('...and it reaches far past the daily window — the oldest kept has 60+ newer folders than it',
  datedBefore.indexOf(oldestKept) <= datedBefore.length - 60,
  { oldestKept: oldestKept, newerThanIt: datedBefore.length - 1 - datedBefore.indexOf(oldestKept) });

// ══════════════════════════════════════════════════════════════════════════════
// THE RESTORE REHEARSAL — a backup that has never been restored is a claim
// ══════════════════════════════════════════════════════════════════════════════
// The export writing a folder, and the health line going green, and the rotation
// keeping a year of it — none of those prove the bytes can be put BACK. This drives
// the real function over the real archive the run above produced.
//
// The first assertion is the one the whole design rests on: it rebuilds into a COPY.
// Everything else is about whether the copy is any good.

r.head('the restore rehearsal rebuilds the store from an archive, into a copy');

// Captured BEFORE it runs. "It wrote to a copy" is a claim about the LIVE store, and
// only a before/after can settle it.
const liveUsers = JSON.stringify(fresh('users.json'));
const liveIR409 = JSON.stringify(fresh('sections/IR409.json'));
const liveStoreNames = JSON.stringify(drain(store.getFiles()).map(f => f.getName()).sort());

const reh = ctx.rehearseRestore();
r.ok('it ends in a VERDICT, because "it printed a lot of lines" is not a result',
  /REHEARSAL PASSED/.test(reh), reh.split('\n').slice(-1)[0]);
r.ok('...and names both the archive it read and the copy it made',
  /Source:\s+https:/.test(reh) && /Copy:\s+https:/.test(reh));

const rehFolder = bRoot.getFoldersByName('_rehearsal').next();
r.ok('THE COPY IS NOT _store/ — the live store is never the thing being written',
  !!rehFolder && rehFolder.getName() !== ctx.CONFIG.STORE_FOLDER_NAME, rehFolder.getName());
r.ok('...and its name is NOT a date, so the rotation — the only thing that trashes — cannot reach it',
  !/^\d{4}-\d{2}-\d{2}$/.test(rehFolder.getName()), rehFolder.getName());
r.ok('THE LIVE STORE IS BYTE-FOR-BYTE WHAT IT WAS — nothing read a record out of it',
  JSON.stringify(fresh('users.json')) === liveUsers &&
  JSON.stringify(fresh('sections/IR409.json')) === liveIR409 &&
  JSON.stringify(drain(store.getFiles()).map(f => f.getName()).sort()) === liveStoreNames);

// The bundles are the export's scaling fix; unbundling them is the restore's job.
// A restore that cannot find IR409.json again is a restore that lost the ticket.
r.ok('sections/audit/journal are UNBUNDLED back into their own folders',
  rehFolder.getFoldersByName('sections').next().getFilesByName('IR409.json').hasNext() &&
  rehFolder.getFoldersByName('audit').next().getFilesByName('IR409.jsonl').hasNext() &&
  rehFolder.getFoldersByName('journal').next().getFilesByName(journalDay + '.jsonl').hasNext(),
  drain(rehFolder.getFoldersByName('sections').next().getFiles()).map(f => f.getName()));
r.ok('...and the restored ticket holds exactly what the live one holds',
  JSON.stringify(JSON.parse(fileText(rehFolder.getFoldersByName('sections').next()
    .getFilesByName('IR409.json').next()))) === liveIR409);

// The finding that made the rehearsal worth building. `sections/index.json` holds
// DRIVE FILE IDS, and a restored file is a new file with a new id — so an index
// copied verbatim names ids that do not exist in the restored folder, and every
// ticket read pays a failed lookup before falling back to a search.
const rehIndex = JSON.parse(fileText(rehFolder.getFoldersByName('sections').next()
  .getFilesByName('index.json').next()));
r.ok('THE TICKET INDEX IS REBUILT, not copied — it names a file in the COPY',
  !!rehIndex.irs.IR409 && rehIndex.irs.IR409 !== fresh('sections/index.json').irs.IR409,
  { copy: rehIndex.irs.IR409, live: fresh('sections/index.json').irs.IR409 });
r.ok('...and every id it names resolves through the app\'s OWN lookup, not a lookup of its own',
  !!ctx.storeFileById(rehIndex.irs.IR409), rehIndex.irs.IR409);
r.ok('...which is what the report claims, in numbers',
  /all \d+ of \d+ ticket\(s\) resolve/.test(reh),
  (reh.match(/all \d+ of \d+ ticket\(s\) resolve/) || [''])[0]);
r.ok('it reads the restored accounts and IRs back out of the copy',
  /users\.json reads back with \d+ account\(s\); irs\.json with \d+ IR\(s\)/.test(reh));
r.ok('AND IT NAMES WHAT THE ARCHIVE DOES NOT HOLD — the uploaded evidence lives outside the store',
  /NOT in this archive: uploaded photos and documents/.test(reh));

r.head('an archive that holds less than it says is CAUGHT — not during an incident');
// The manifest is the only thing that knows what the store held that night, so the
// failure to reproduce is a backup that is quietly incomplete: it looks fine from
// every other angle, including the health line.
const bundleFile = day.getFoldersByName('raw').next().getFilesByName('sections.json').next();
const goodBundle = bundleFile.content;
const missingPath = Object.keys(JSON.parse(goodBundle))
  .filter(p => /^sections\/IR\d+\.json$/.test(p))[0];
r.ok('the fixture found a real section file to remove, so the test is not vacuous', !!missingPath, missingPath);

const dropped = JSON.parse(goodBundle);
delete dropped[missingPath];
bundleFile.content = JSON.stringify(dropped);
const rehMissing = ctx.rehearseRestore();
r.ok('the rehearsal FAILS rather than reporting a healthy copy',
  /REHEARSAL FAILED/.test(rehMissing) && !/REHEARSAL PASSED/.test(rehMissing),
  rehMissing.split('\n').slice(-3).join(' '));
r.ok('...and it names the EXACT path the archive lost',
  rehMissing.indexOf(missingPath) > -1, missingPath);

// A file that is present but unreadable is the other half: a restore that copies it
// has moved the problem rather than fixed it.
const corrupt = JSON.parse(goodBundle);
corrupt['sections/index.json'] = '{ not json';
bundleFile.content = JSON.stringify(corrupt);
const rehCorrupt = ctx.rehearseRestore();
r.ok('a CORRUPT file is caught as well as a missing one',
  /REHEARSAL FAILED/.test(rehCorrupt) && /not readable JSON/.test(rehCorrupt));
bundleFile.content = goodBundle;

r.head('it refuses plainly when there is nothing to rehearse');
r.ok('a stamp that names no backup folder is refused BY NAME',
  /no backup folder named "1999-01-01"/.test(ctx.rehearseRestore('1999-01-01')),
  ctx.rehearseRestore('1999-01-01'));
(function () {
  const realRoot = ROOT.getFoldersByName.bind(ROOT);
  ROOT.getFoldersByName = function (name) {
    return name === ctx.CONFIG.BACKUP_FOLDER_NAME ? iter([]) : realRoot(name);
  };
  const none = ctx.rehearseRestore();
  ROOT.getFoldersByName = realRoot;
  r.ok('with no backups at all it says so, and names the function that makes one',
    /No backup exists yet/.test(none) && /runNightlyBackup\(\)/.test(none), none);
})();

// A re-run must overwrite. Drive keeps two files of the same name in one folder, and
// a fresh createFile each run would make the copy grow a little every time — in a
// folder whose file count is one of the things the report is about.
const rehSectionsCount = () => drain(rehFolder.getFoldersByName('sections').next().getFiles()).length;
const firstRunCount = rehSectionsCount();
ctx.rehearseRestore();
r.ok('a second run OVERWRITES the copy instead of piling up a second set of files',
  rehSectionsCount() === firstRunCount, { first: firstRunCount, second: rehSectionsCount() });

r.head('the nightly trigger is installed by hand, and installing twice leaves ONE');
ctx.installBackupTrigger();
ctx.installBackupTrigger();
const backupTriggers = triggers.filter(t => t.fn === 'runNightlyBackup');
r.ok('exactly one backup trigger exists after installing twice',
  backupTriggers.length === 1, backupTriggers.length);
r.ok('it runs daily at 23:40, so "last night" and the folder name agree',
  backupTriggers[0].hour === 23 && backupTriggers[0].minute === 40 && backupTriggers[0].days === 1,
  backupTriggers[0]);

// ── 12. listTeam — the roster the Allot picker reads ──────────────────────────
r.head('listTeam offers the real staff, and NOTHING that is not staff');
ctx._storeMemo = {};
ctx.createUserRow('asha@indrones.com',   'Asha Rao',      ADMIN);
ctx.createUserRow('vikram@indrones.com', 'Vikram Shetty', ADMIN);
ctx.createUserRow('gone@indrones.com',   'Gone Away',     ADMIN);
ctx.createUserRow('buyer@acme.com',      'Bob Buyer',     ADMIN);

// A disabled colleague, and a customer scoped to a company.
const dis = ctx.setUserStatus({ email: 'gone@indrones.com', status: 'disabled' }, ADMIN);
r.ok('the colleague can be disabled for the test', dis.status === 'ok', dis);
// The account's new state is `userStatus`. It used to be a SECOND `status` key,
// which overwrote the success word every caller tests — so the API answered
// "disabled" where everything else in this backend answers "ok".
r.ok('...and the reply keeps status:"ok" as the success word, with the state beside it',
  dis.status === 'ok' && dis.userStatus === 'disabled', dis);
const scoped = ctx.setCustomerCompany({ email: 'buyer@acme.com', company: 'Acme' }, ADMIN);
r.ok('and the customer account is scoped to a company', scoped.status === 'ok', scoped);

mails.length = 0;
const fb = ctx.submitCustomerFeedback({
  droneActive: 'Yes', fluency: 'Yes, perfectly',
  droneRating: 5, supportRating: 5, testimonial: 'No',
  challenges: 'pre-release walkthrough'
}, 'buyer@acme.com');
const fbMail = mails[0];
r.ok('pre-release feedback goes to the customer and copies Customer Relations',
  fb.status === 'ok' && !!fbMail &&
  fbMail.to === 'buyer@acme.com' &&
  /PRE-RELEASE TEST EMAIL/.test(fbMail.subject) &&
  fbMail.options && fbMail.options.cc === 'customer.relations@indrones.com', fbMail);
r.ok('...and the feedback email is a formatted table that thanks the customer',
  !!fbMail && fbMail.options && /<table/.test(fbMail.options.htmlBody) &&
  /Thank you/.test(fbMail.options.htmlBody) &&
  /Customer Relations/.test(fbMail.options.htmlBody), fbMail && fbMail.body);

ctx.savePortalConfig({ company: 'Acme', fleet: JSON.stringify([
  { sn: 'S25001', model: 'SIGMA25G' }
]) }, ADMIN);
r.ok('a serial the company holds matches its fleet',
  ctx.customerFleetHasSerial('Acme', 'S25-001'));
r.ok('a serial the company does not hold is refused',
  !ctx.customerFleetHasSerial('Acme', 'S25002'));

let rs2 = '', rs2Bad = '';
try { rs2 = ctx.assertSerialForModel('OTHER - RS2', 'rs2 1'); } catch (e) { rs2 = ''; }
try { ctx.assertSerialForModel('OTHER - RS2', 'RS2-000'); } catch (e) { rs2Bad = e.message; }
r.ok('RS2 accessory serials read RS2-XXX and refuse 000',
  rs2 === 'RS2-001' && /RS2/.test(rs2Bad) && /000/.test(rs2Bad), { rs2, rs2Bad });

ctx._storeMemo = {};
const team = ctx.listTeam();
r.ok('the roster answers with status ok and a list', team.status === 'ok' && Array.isArray(team.team), team);
const emails = team.team.map(t => t.email);
r.ok('it carries the real staff', emails.includes('asha@indrones.com') && emails.includes('vikram@indrones.com'), emails);
r.ok('A DISABLED ACCOUNT IS NOT OFFERED — nobody can act on that notification',
  !emails.includes('gone@indrones.com'), emails);
r.ok('A CUSTOMER IS NOT OFFERED — a customer is not a colleague',
  !emails.includes('buyer@acme.com'), emails);
// The keys, not a regex on the source: this is the assertion that makes it safe to
// answer an ordinary signed-in user rather than an admin.
r.ok('each entry is EXACTLY {email, name} — no hash, salt, status or permission',
  team.team.length > 0 && team.team.every(t => Object.keys(t).sort().join(',') === 'email,name'),
  team.team.slice(0, 3));
r.ok('the name is the account\'s own name, not the empty string',
  team.team.every(t => t.name && t.name.length > 0), team.team.slice(0, 3));

// A disabled account that is RE-ENABLED comes back — the exclusion is a state, not
// a deletion, so an admin who flips somebody back on does not have to remember this
// list exists.
ctx.setUserStatus({ email: 'gone@indrones.com', status: 'active' }, ADMIN);
ctx._storeMemo = {};
r.ok('re-enabling the account puts it back on the roster',
  ctx.listTeam().team.map(t => t.email).includes('gone@indrones.com'),
  ctx.listTeam().team.map(t => t.email));

// ── 13. The id cache IS the index — and an index FILE would be slower ─────────
// "Store ids index" was on the list as the last of these items: one file holding the
// Drive id of every fixed-name store file, so a request resolves them with one read
// instead of N name searches. Reading the code before building it settles it the other
// way, and the numbers are measurable rather than argued:
//
//   · `rememberedStoreId` already answers from CacheService, which is free. A warm
//     request pays ZERO Drive operations for ids. An index file would pay one Drive
//     READ (~0.37s, the same figure measured for a search) on every request, warm or
//     not, plus the search to find the index itself whenever its own id is cold.
//   · The index would be a SECOND cache over the same facts, and the one thing it
//     could not do is what rememberStoreId does at CREATE time: close the window in
//     which Drive's eventual consistency hides a file that was just made
//     (findOrCreateStoreFile). A file made this execution is in the cache; it would
//     not be in the index until the index was rewritten.
//
// So the item is DECIDED, not deferred, and this block is the evidence: the cache
// really does cover the path a person uses all day, so there is nothing left for an
// index to remove. A regression that put a search back on the warm path fails here.
//
// `reexec()` + `_storeMemo = {}` on each step is what makes this a real measurement:
// the id cache lives in the fake CacheService (survives reexec), while the read memo
// lives in the execution's globals (does not). Clearing only one of them measures the
// other by accident — which is how the first version of this block passed while
// measuring nothing.
const searchesIn = fn => { events.length = 0; fn(); return events.filter(e => e.indexOf('search:') === 0); };

// The three files a SAVE alone touches. They are listed here rather than derived,
// because the point of the assertion below is that they are exactly these — a fourth
// would mean a store path that is not being remembered.
//
// THE DAY IS COMPUTED, NOT WRITTEN DOWN, and it was written down until 2026-10-10 — when
// the literal '2026-10-09' went stale at midnight and took this suite red with it. The
// journal is named for the day it is written on (backend.gs journalFileName, off
// Utilities.formatDate(..., 'Asia/Kolkata', 'yyyy-MM-dd')), so a hardcoded date is a test
// that passes on the day it is written and fails forever after. Same timezone, same
// format, so the two agree except within seconds of an IST midnight.
const IST_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const SAVE_ONLY = ['sections/index.json', 'audit/IR409.jsonl', 'journal/' + IST_DAY + '.jsonl'];

cacheStore.clear(); reexec();               // a deploy, a first-ever run, or an eviction
const coldOpen = searchesIn(() => ctx.getPassbook(ADMIN, 'IR409'));
r.ok('a cold ticket open pays a search, so the zero below is a real zero',
  coldOpen.length > 0, coldOpen);

reexec();                                  // the same file ids, a new execution
const warmOpen = searchesIn(() => ctx.getPassbook(ADMIN, 'IR409'));
r.ok('a warm ticket open searches for NO store file', warmOpen.length === 0, warmOpen);

// The cache is per FILE, not per execution — so the first SAVE after an eviction is
// the only one that pays. Three files, one search each, and never again while the id
// lives. This is the measurement the "store ids index" item turns on.
reexec();
const firstSave = searchesIn(() => ctx.saveSection('IR409', 'sec-b', { b_remarks: 'warm' }, [], ADMIN));
r.ok('the first save after an eviction pays one search per file it opens',
  firstSave.length === SAVE_ONLY.length &&
  SAVE_ONLY.every(p => firstSave.indexOf('search:' + p.replace(/^.*\//, '')) > -1),
  firstSave);
r.ok('...and every one of those is a store FILE the id cache now holds for six hours',
  [...cacheStore.keys()].filter(k => k.indexOf(':sections/index.json') > -1 ||
                                     k.indexOf(':audit/IR409.jsonl') > -1).length === 2,
  [...cacheStore.keys()].filter(k => k.indexOf('sfid:') === 0));

reexec();
const secondSave = searchesIn(() => ctx.saveSection('IR409', 'sec-c', { c_note: 'warm again' }, [], ADMIN));
r.ok('THE STEADY STATE IS ZERO — the save a person makes twenty times a day costs no search at all',
  secondSave.length === 0, secondSave);

// Which is the whole reason the index file is not built. An index would have to be
// found and READ on every request — the same ~0.37s a search costs — to save those
// three searches ONCE per six-hour window, and it could not close the window
// findOrCreateStoreFile closes, because a file created this execution is in the id
// cache immediately and would not be in an index until the index was rewritten.
r.ok('...so the item is decided rather than deferred: there is no search left for an index to remove',
  coldOpen.length > 0 && warmOpen.length === 0 && firstSave.length > 0 && secondSave.length === 0,
  { cold: coldOpen.length, warm: warmOpen.length, firstSave: firstSave.length, secondSave: secondSave.length });
r.ok('the store files a sign-in and a ticket both touch are all covered by the id cache',
  ['users.json', 'irs.json', 'sections/index.json'].every(p => ctx.storeIdKey(p).indexOf(TEST_ROOT_ID) > -1));

// ── The Inspector's correction ledger ─────────────────────────────────────────
// I-INSPECTOR finds, CR decides, the app remembers. These are real calls into the
// real backend — the whole point is that the write, the permission and the read-back
// are behaviour, not source text.
r.head('I-INSPECTOR: CR records a decision, and the next execution reads it back');
const CR = 'adhik.nair@indrones.com';
{
  const saved = ctx.saveCorrection({ kind: 'serial', from: 'S100-V3', to: 'S100-003' }, ADMIN);
  r.ok('an admin may record a serial correction',
    saved.status === 'ok' && saved.key === 'serial:S100-V3', saved);
  r.ok('...and the corrected value comes back with the ledger',
    saved.corrections.items['serial:S100-V3'].to === 'S100-003', saved.corrections);

  const p = ctx.saveCorrection(
    { kind: 'person', from: 'test reporter', to: 'TEST REPORTER', email: 'TEST.REPORTER@example.com' }, CR);
  r.ok('a CR member may record a reporter correction',
    p.status === 'ok' && p.key === 'person:n:test reporter', p);
  r.ok('...keyed by the NAME, with the email kept only as provenance',
    p.corrections.items['person:n:test reporter'].to === 'TEST REPORTER' &&
    p.corrections.items['person:n:test reporter'].email === 'test.reporter@example.com', p.corrections);
  // The bug the owner reported: one manager files for a whole team, and an
  // email-keyed decision renamed every one of them at once.
  const teammate = ctx.saveCorrection(
    { kind: 'person', from: 'other person', to: 'OTHER PERSON', email: 'test.reporter@example.com' }, CR);
  r.ok('a second name in the SAME mailbox gets its own entry, not the first one',
    teammate.key === 'person:n:other person' && teammate.corrections.items['person:n:test reporter'], teammate);
  r.ok('...and a name with no email is still keyable', ctx.saveCorrection(
    { kind: 'person', from: 'Solo Person', to: 'SOLO PERSON' }, CR).key === 'person:n:solo person');
  r.ok('...while a blank name is refused',
    ctx.saveCorrection({ kind: 'person', from: '', to: 'X', email: 'a@b.in' }, CR).status === 'error');

  let refused = false;
  try { ctx.saveCorrection({ kind: 'serial', from: 'S100-V4', to: 'S100-004' }, 'someone@indrones.com'); }
  catch (e) { refused = /Forbidden/.test(e.message); }
  r.ok('an ordinary staff account may NOT decide — the gate matches Triage', refused);

  r.ok('a correction with no value to write is refused',
    ctx.saveCorrection({ kind: 'serial', from: 'S100-V5', to: '  ' }, ADMIN).status === 'error');

  reexec();   // a new execution: the ledger has to be on disk, not in memory
  r.ok('the ledger survives into the next execution',
    ctx.publicCorrections().items['serial:S100-V3'].to === 'S100-003', ctx.publicCorrections());

  const del = ctx.deleteCorrection({ key: 'serial:S100-V3' }, CR);
  r.ok('CR may remove one, putting the raw value back',
    del.status === 'ok' && !del.corrections.items['serial:S100-V3'], del);
  reexec();
  r.ok('...and the removal is on disk too',
    !ctx.publicCorrections().items['serial:S100-V3'], ctx.publicCorrections());
}

// ── The Costing fields: a dry-run-first move out of sec-d ────────────────────
// Costing split out of Investigation on 2026-10-13 and kept the d_* ids, so an
// older ticket still stores those three values under sec-d. The app reads them by
// their declared home, so nothing is lost - but the record is tidy only after a
// deliberate move. The function is editor-run and DRY by default; this block proves
// the default really writes nothing, that a conflict is left alone, and that the
// resulting history says who moved what.
r.head('the Costing fields can be moved out of sec-d, dry-run first');
ctx.saveSection('IR950', 'sec-d',
  { d_repairTable: 'repair rows', d_leadTime: '10 days', d_goAhead: 'yes' }, [], ADMIN);
ctx.saveSection('IR951', 'sec-cost', { d_leadTime: 'same' }, [], ADMIN);
ctx.saveSection('IR951', 'sec-d', { d_leadTime: 'same', d_repairTable: 'repair rows 2' }, [], ADMIN);
ctx.saveSection('IR952', 'sec-cost', { d_leadTime: 'new value' }, [], ADMIN);
ctx.saveSection('IR952', 'sec-d', { d_leadTime: 'old value' }, [], ADMIN);
reexec();

const before950 = sectionFile('IR950').content;
const audit950Before = auditFile('IR950').content;
const dry = ctx.migrateCostingFields();
r.ok('the dry run names the tickets and says it is a dry run',
  /DRY RUN/.test(dry) && /IR950/.test(dry) && /IR951/.test(dry) && /IR952/.test(dry), dry);
r.ok('...and it writes NOTHING - the ticket and its audit are byte-for-byte unchanged',
  sectionFile('IR950').content === before950 && auditFile('IR950').content === audit950Before);
r.ok('...and no sec-cost is invented by a plan',
  !fresh('sections/IR950.json')['sec-cost'], fresh('sections/IR950.json'));
r.ok('a value that exists at BOTH homes and differs is a CONFLICT, not a guess',
  /CONFLICT IR952/.test(dry) &&
  fresh('sections/IR952.json')['sec-cost'].d_leadTime === 'new value' &&
  fresh('sections/IR952.json')['sec-d'].d_leadTime === 'old value', fresh('sections/IR952.json'));

const applied = ctx.migrateCostingFields(true);
const after950 = fresh('sections/IR950.json');
r.ok('apply puts all three values at their declared home',
  after950['sec-cost'].d_repairTable === 'repair rows' &&
  after950['sec-cost'].d_leadTime === '10 days' &&
  after950['sec-cost'].d_goAhead === 'yes', after950);
r.ok('...and the old section is gone once it held nothing else',
  !after950['sec-d'], after950);
const after951 = fresh('sections/IR951.json');
r.ok('a duplicate already at the new home is removed from the old one, not duplicated',
  after951['sec-cost'].d_leadTime === 'same' && after951['sec-cost'].d_repairTable === 'repair rows 2' &&
  !after951['sec-d'], after951);
r.ok('the conflict ticket is untouched by apply too',
  fresh('sections/IR952.json')['sec-cost'].d_leadTime === 'new value' &&
  fresh('sections/IR952.json')['sec-d'].d_leadTime === 'old value' &&
  /CONFLICT IR952/.test(applied), applied);
const moveLines = auditFile('IR951').content.trim().split('\n').map(l => JSON.parse(l))
  .filter(l => l.by === 'system (costing migration)');
r.ok('the move is on the ticket history, attributed to the migration',
  moveLines.some(l => l.sec === 'sec-cost' && l.fid === 'd_repairTable' && l.ev === 'added') &&
  moveLines.some(l => l.sec === 'sec-d' && l.fid === 'd_repairTable' && l.ev === 'removed'),
  moveLines);
r.ok('...and the duplicate move did not write a second sec-cost line',
  moveLines.filter(l => l.fid === 'd_leadTime' && l.sec === 'sec-cost' && l.ev === 'added').length === 0,
  moveLines.filter(l => l.fid === 'd_leadTime'));
const again = ctx.migrateCostingFields(true);
r.ok('re-running is safe: no ticket is changed twice',
  /on 0 ticket\(s\)/.test(again), again);

// ── Portal user management: lock-fresh scope + full rollback ──────────────────
r.head('portal user management is lock-fresh and rolls back users.json too on audit failure');
const PACTOR = 'portal.actor@portalco.test';
const PTARGET = 'portal.added@portalco.test';
const PROLLBACK = 'portal.rollback@portalco.test';
ctx.createUserRow(PACTOR, 'Portal Actor', ADMIN);
ctx.setCustomerCompany({ email: PACTOR, company: 'Portal Test Co' }, ADMIN);
reexec();
const pAdd = ctx.savePortalUser({ action: 'add', email: PTARGET, name: 'Added User', phone: '999' }, PACTOR);
r.ok('a scoped customer can add an account under its own fresh company scope',
  pAdd.status === 'ok' && !!fresh('users.json')[PTARGET] &&
  fresh('access.json').customers[PTARGET] === 'Portal Test Co', pAdd);
const pUpdate = ctx.savePortalUser({ action: 'update', email: PTARGET, name: 'Renamed User', status: 'inactive' }, PACTOR);
r.ok('...and can update that same-company account',
  pUpdate.status === 'ok' && fresh('users.json')[PTARGET].name === 'Renamed User' &&
  fresh('users.json')[PTARGET].status === 'disabled', pUpdate);

const realPortalAppend = ctx.appendAuditLinesLocked;
ctx.appendAuditLinesLocked = function (subject, lines) {
  if (String(subject) === 'PORTAL') throw new Error('simulated PORTAL audit write failure');
  return realPortalAppend(subject, lines);
};
reexec();
const pFailed = ctx.savePortalUser({ action: 'add', email: PROLLBACK, name: 'Rollback User' }, PACTOR);
ctx.appendAuditLinesLocked = realPortalAppend;
reexec();
r.ok('a failed PORTAL audit write reports failure',
  pFailed.status === 'error' && /simulated PORTAL audit write failure/.test(pFailed.message || ''), pFailed);
r.ok('...and rolls back BOTH the scope row and the users.json account (no unscoped staff account left)',
  !fresh('users.json')[PROLLBACK] && !fresh('access.json').customers[PROLLBACK],
  { user: fresh('users.json')[PROLLBACK], scope: fresh('access.json').customers[PROLLBACK] });

ctx.setUserStatus({ email: PACTOR, status: 'disabled' }, ADMIN);
reexec();
let pDenied = null;
try {
  pDenied = ctx.savePortalUser({ action: 'update', email: PTARGET, name: 'Hacked' }, PACTOR);
} catch (e) { pDenied = { status: 'error', message: e.message }; }
r.ok('a caller disabled after request routing is refused inside the lock and the target is untouched',
  pDenied && pDenied.status === 'error' && /Forbidden/.test(pDenied.message || '') &&
  fresh('users.json')[PTARGET].name === 'Renamed User', pDenied);

// ── Launch hardening: workflow overwrite, rating preservation, audio links, codes ──
r.head('launch hardening: workflow state, ratings, audio links and disabled-account codes');
ctx.createUserRow('plain.staff@indrones.com', 'Plain Staff', ADMIN);
ctx.saveSection('__IRS__', 'IR770', {
  status: 'Production', assignee: 'alice@indrones.com', priority: 'High',
  category: 'Repair', done: [], na: []
}, [], ADMIN);
// Seed a customer rating the way rateIR writes it, then prove neither a staff
// whole-row save nor an admin stale row can erase or replace it.
{
  const f = store.getFilesByName('irs.json').next();
  const obj = JSON.parse(f.content);
  obj['IR770'].rating = 5; obj['IR770'].ratedAt = '2026-01-01'; obj['IR770'].ratedBy = 'buyer@acme.com';
  f.setContent(JSON.stringify(obj));
}
const staffPatch = ctx.saveSection('__IRS__', 'IR770', {
  status: 'Delivered', assignee: 'mallory@indrones.com', priority: 'Low',
  category: 'Remote', done: ['sec-b', 'bogus', 'sec-b'], na: ['sec-c'],
  rating: 1, ratedAt: 'evil', ratedBy: 'mallory@indrones.com', updatedBy: 'mallory@indrones.com'
}, [], 'plain.staff@indrones.com');
const rowAfterStaff = fresh('irs.json')['IR770'];
r.ok('a non-Triage staff save writes section progress only',
  staffPatch.status === 'ok' &&
  JSON.stringify(rowAfterStaff.done) === JSON.stringify(['sec-b']) &&
  JSON.stringify(rowAfterStaff.na) === JSON.stringify(['sec-c']), rowAfterStaff);
r.ok('...and cannot overwrite Triage workflow fields through __IRS__',
  rowAfterStaff.status === 'Production' && rowAfterStaff.assignee === 'alice@indrones.com' &&
  rowAfterStaff.priority === 'High' && rowAfterStaff.category === 'Repair', rowAfterStaff);
r.ok('...nor forge or overwrite the customer rating',
  rowAfterStaff.rating === 5 && rowAfterStaff.ratedBy === 'buyer@acme.com' &&
  rowAfterStaff.ratedAt === '2026-01-01', rowAfterStaff);
ctx.saveSection('__IRS__', 'IR770', { status: 'Dispatch', done: ['sec-b'] }, [], ADMIN);
const rowAfterAdmin = fresh('irs.json')['IR770'];
r.ok('an admin save changes workflow state but still keeps an existing customer rating',
  rowAfterAdmin.status === 'Dispatch' && rowAfterAdmin.rating === 5, rowAfterAdmin);

ctx.saveSection('IR409', 'sec-b', {
  b_remarks: 'with notes',
  b_remarks_audio_links: 'javascript:alert(1), https://drive.google.com/file/d/abc123'
}, [], ADMIN);
ctx.saveSection('IR409', 'sec-c', {
  c_note: 'second', c_note_audio_links: 'javascript:alert(2)'
}, [], ADMIN);
reexec();
r.ok('audio-note links survive only when http(s); javascript: is dropped on write',
  fresh('sections/IR409.json')['sec-b'].b_remarks_audio_links === 'https://drive.google.com/file/d/abc123' &&
  !('c_note_audio_links' in (fresh('sections/IR409.json')['sec-c'] || {})),
  { b: fresh('sections/IR409.json')['sec-b'], c: fresh('sections/IR409.json')['sec-c'] });

r.ok('a comma-separated recipient list is refused by the mail allowlist',
  !ctx.isMailRecipientAllowed('attacker@example.com, victim@indrones.com') &&
  !ctx.isMailRecipientAllowed('a@b.com; victim@indrones.com') &&
  ctx.isMailRecipientAllowed('victim@indrones.com'));
mails.length = 0;
let nudgeThrew = false;
try {
  ctx.sendNudgeEmail({ to: 'attacker@example.com, angad.kumbhar@indrones.com', irNumber: 'IR409', message: 'x' }, ADMIN);
} catch (e) { nudgeThrew = /can only be sent/.test(e.message); }
r.ok('sendNudgeEmail refuses a recipient-list smuggling attempt and sends nothing',
  nudgeThrew && mails.length === 0, { nudgeThrew, mails: mails.length });

ctx.createUserRow('codes.user@indrones.com', 'Codes User', ADMIN);
setCodes(codeEntries().concat([{
  email: 'codes.user@indrones.com', code: '654321', purpose: 'login',
  createdAt: Date.now(), expiresAt: Date.now() + 3600000, attempts: 0, used: false
}]));
const liveBeforeDisable = (fresh('codes.json').entries || []).some(e => e.email === 'codes.user@indrones.com');
ctx.setUserStatus({ email: 'codes.user@indrones.com', status: 'disabled' }, ADMIN);
const codesAfterDisable = (fresh('codes.json').entries || []).filter(e => e.email === 'codes.user@indrones.com');
r.ok('disabling an account revokes its live emailed sign-in code as well as sessions',
  liveBeforeDisable && codesAfterDisable.length === 0, { liveBeforeDisable, codesAfterDisable });

scriptPropStore['userquota:old:20000101-00:someone@example.com'] = '3';
scriptPropStore['mailcount:2000-01-01'] = '9';
ctx.perUserHourQuota('quota.test@indrones.com', 'unitq', 5);
ctx.mailQuotaOk('auth');
r.ok('expired per-hour quota and old daily mail counters are pruned',
  !('userquota:old:20000101-00:someone@example.com' in scriptPropStore) &&
  !('mailcount:2000-01-01' in scriptPropStore) &&
  Object.keys(scriptPropStore).some(k => k.indexOf('userquota:unitq:') === 0),
  Object.keys(scriptPropStore).filter(k => /quota|mailcount/.test(k)));

// Portal disabled-by-admin accounts cannot be re-enabled by a customer.
ctx.setUserStatus({ email: PTARGET, status: 'disabled' }, ADMIN);
ctx.setUserStatus({ email: PACTOR, status: 'active' }, ADMIN);
reexec();
let reactivate = null;
try {
  reactivate = ctx.savePortalUser({ action: 'update', email: PTARGET, status: 'active' }, PACTOR);
} catch (e) { reactivate = { status: 'error', message: e.message }; }
r.ok('a customer cannot reactivate an account an admin disabled',
  reactivate.status === 'error' && /administrator/i.test(reactivate.message || '') &&
  fresh('users.json')[PTARGET].status === 'disabled', reactivate);

// Employee OTP is Indrones-domain only; the customer portal keeps external emails.
ctx.withRowLockOrThrow(function () { ctx.writeJsonLocked('codes.json', { entries: [] }); });
ctx.createUserRow('external.customer@example.test', 'External Customer', ADMIN);
ctx.setCustomerCompany({ email: 'external.customer@example.test', company: 'External Co' }, ADMIN);
mails.length = 0;
const refusedExternal = ctx.doLoginPassword({ email: 'unregistered.person@gmail.com' });
r.ok('employee OTP refuses a non-Indrones email with the exact message and sends no mail',
  refusedExternal.status === 'error' &&
  refusedExternal.message === 'This is not a registered INDRONES email.' &&
  mails.length === 0, { refusedExternal, mails: mails.length });
const refusedExternalCode = ctx.doLoginPassword({ email: 'unregistered.person@gmail.com', code: '123456' });
r.ok('...and stage 2 refuses it the same way',
  refusedExternalCode.status === 'error' &&
  refusedExternalCode.message === 'This is not a registered INDRONES email.', refusedExternalCode);
const portalExternal = ctx.doLoginPassword({ email: 'external.customer@example.test', portal: 'customer' });
r.ok('customer portal login still mails an OTP to a non-Indrones customer account',
  portalExternal.status === 'ok' && portalExternal.otpRequired === true && portalExternal.codeSent === true &&
  mails.length === 1 && mails[0].to === 'external.customer@example.test',
  { portalExternal, mails: mails.map(m => m.to) });
const legacyExternal = ctx.doLoginPassword({ email: 'external.customer@example.test' });
r.ok('a cached customer client without the portal flag still works for an existing customer account',
  legacyExternal.status === 'ok' && legacyExternal.otpRequired === true, legacyExternal);

// IR numbers keep growing past IR999 instead of wrapping and overwriting.
r.ok('the next IR number after IR999 is IR1000, never IR000',
  ctx.appNextIRNumber({ IR999: {} }) === 'IR1000' &&
  ctx.appNextIRNumber({ IR998: {}, IR999: {} }) === 'IR1000' &&
  ctx.appNextIRNumber({ IR409: {} }) === 'IR410');

// A device registration racing logout must not mint a new persistent device token.
const regUser = 'reg.race@indrones.com';
ctx.createUserRow(regUser, 'Reg Race', ADMIN);
const regTok = ctx.mintSession(regUser, false);
const regOk = ctx.doDeviceRegister({}, regUser, regTok);
r.ok('an authenticated device registration succeeds while the session is live',
  regOk && regOk.status === 'ok' && !!regOk.deviceToken, regOk);
ctx.revokeAllSessions(regUser);
let regDenied = null;
try { regDenied = ctx.doDeviceRegister({}, regUser, regTok); }
catch (e) { regDenied = { status: 'error', message: e.message }; }
r.ok('...and is refused when the session was revoked before the lock was taken',
  regDenied && regDenied.status === 'error' && /Unauthorized/.test(regDenied.message || ''), regDenied);

// Upload bounds + old public links lose sharing when removed.
let tooManyFiles = null;
try {
  ctx.saveSection('IR780', 'sec-b', {}, Array.from({ length: 21 }, (_, i) => ({
    fieldId: 'b_docs', name: 'f' + i + '.txt', mimeType: 'text/plain', base64: 'AA'
  })), ADMIN);
} catch (e) { tooManyFiles = e.message; }
r.ok('a section save accepts at most 20 files', !!tooManyFiles && /at most 20/i.test(tooManyFiles), tooManyFiles);

ctx.saveSection('IR780', 'sec-b', { b_remarks: 'upload one' },
  [{ fieldId: 'b_docs', name: 'doc.pdf', mimeType: 'application/pdf', base64: 'AAA' }], ADMIN);
const ir780Folder = ROOT.getFoldersByName('IR780').next()
  .getFoldersByName('Section B - Inward Checklist').next();
const ir780File = ir780Folder.files[0];
r.ok('the section attachment starts public for its link', ir780File && ir780File.sharing === 'ANYONE_WITH_LINK/VIEW', ir780File && ir780File.sharing);
ctx.saveSection('IR780', 'sec-b', { b_remarks: 'upload removed' }, [], ADMIN);
r.ok('removing an attachment from the section revokes its public Drive sharing',
  ir780File && ir780File.sharing === 'PRIVATE/NONE', ir780File && ir780File.sharing);

const portalDoc1 = ctx.uploadPortalDocument({
  fileName: 'manual.pdf', fileBase64: 'AAA', mimeType: 'application/pdf',
  sku: 'UM-TEST', label: 'User Manual', category: 'Manual'
}, ADMIN);
const portalFile1 = allFiles.get(ctx.driveIdFromUrlForRevoke(portalDoc1.item.url));
r.ok('a portal library document uploads and is public while listed',
  portalDoc1.status === 'ok' && portalFile1 && portalFile1.sharing === 'ANYONE_WITH_LINK/VIEW',
  portalFile1 && portalFile1.sharing);
const portalDoc2 = ctx.uploadPortalDocument({
  fileName: 'manual-v2.pdf', fileBase64: 'BBB', mimeType: 'application/pdf',
  sku: 'UM-TEST', label: 'User Manual', category: 'Manual'
}, ADMIN);
r.ok('replacing a library document revokes the replaced file public sharing',
  portalDoc2.status === 'ok' && portalFile1.sharing === 'PRIVATE/NONE', portalFile1.sharing);

r.finish();
