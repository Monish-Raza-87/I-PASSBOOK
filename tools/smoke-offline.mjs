// Smoke test for the app's cached context and offline behaviour.
//
//   node tools/smoke-offline.mjs
//
// Three practical promises are pinned here:
//   1. The Service Desk keeps the recent 30 IRs on this device, so it paints
//      real cards at boot even before/without the network.
//   2. The Log Analyser keeps its own inventory of which By ID/IRxxx folders
//      hold log files - including file ids - so choosing an IR needs no folder
//      read; a newly reported IR is checked by itself, and Refresh rescans.
//   3. Offline is visible and safe: the banner names what is local-only and the
//      data-loss risks, drafts/state stay parked on the device, and syncing
//      drains them once the backend is reachable again.

import { loadApp, makeReporter } from './harness.mjs';

const r = makeReporter();
const tick = (ms = 20) => new Promise(res => setTimeout(res, ms));

// Minimal IndexedDB double for the attachment store: just the single object
// store API the app uses (open -> transaction -> get/put/delete).
function makeFakeIndexedDB() {
  const map = new Map();
  return {
    map,
    open() {
      const req = {};
      setTimeout(() => {
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          transaction() {
            const tx = {};
            const store = {
              put(v) { map.set(v.key, v); setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return {}; },
              delete(k) { map.delete(k); setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return {}; },
              get(k) {
                const r = {};
                setTimeout(() => { r.result = map.get(k); if (r.onsuccess) r.onsuccess(); }, 0);
                return r;
              },
            };
            tx.objectStore = () => store;
            return tx;
          },
        };
        req.result = db;
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
  };
}
class FakeFile {
  constructor(parts, name, opts) {
    this.name = name || 'file';
    this.type = (opts && opts.type) || '';
    const text = parts.map(p => typeof p === 'string' ? p : (p && p.content) || '').join('');
    this.content = text;
    this.size = typeof text === 'string' ? text.length : 0;
    this.lastModified = Date.now();
  }
}
class FakeFileReader {
  constructor() { this.result = ''; }
  readAsDataURL(blob) {
    this.result = 'data:' + (blob.type || 'application/octet-stream') + ';base64,' +
      Buffer.from(String((blob && blob.content) || '')).toString('base64');
    setTimeout(() => { if (this.onload) this.onload(); }, 0);
  }
}
const asUser = (T, email) => {
  T.persistUser({ name: email, email, initial: email[0].toUpperCase() });
  T.currentUser = { email, name: email };
};

// ---------------------------------------------------------------------------
r.head('the Service Desk context: recent 30 IRs are cached and painted first');
{
  const { T, byId } = loadApp(`
    writeIRListCache, readIRListCache, writeRecentIRCache, readRecentIRCache,
    paintCachedIRList, irListCacheKey, recentIRCacheKey, persistUser, RECENT_IR_LIMIT, setListView,
    get allIRs() { return allIRs; }, set allIRs(v) { allIRs = v; },
    set currentUser(v) { currentUser = v; },
    get storage() { return localStorage; },
  `, { capture: true });
  asUser(T, 'monish.raza@indrones.com');
  T.setListView('list');
  T.allIRs = Array.from({ length: 40 }, (_, i) => ({
    irNumber: 'IR' + (100 + i),
    droneId: 'SN-' + i,
    customerName: 'Customer ' + i,
    status: 'Open',
  }));
  T.writeIRListCache();
  r.ok('writing the list also keeps a compact recent-30 copy',
    T.RECENT_IR_LIMIT === 30 && T.readRecentIRCache().length === 30,
    T.readRecentIRCache() && T.readRecentIRCache().length);
  const recent = T.readRecentIRCache();
  r.ok('...newest IR numbers first, so the worklist starts with the latest',
    recent[0].irNumber === 'IR139' && recent[29].irNumber === 'IR110',
    [recent[0] && recent[0].irNumber, recent[29] && recent[29].irNumber]);

  // Lose the big cache, as quota/privacy/old builds could: the recent copy still paints.
  T.storage.removeItem(T.irListCacheKey());
  T.allIRs = [];
  const painted = T.paintCachedIRList();
  r.ok('with only the recent copy left, the list still paints real cards with no network',
    painted === true && T.allIRs.length === 30 && /IR139/.test(byId.get('ir-list').innerHTML),
    { painted, n: T.allIRs.length });
  r.ok('...and every painted card is one of the real cached records, not demo data',
    T.allIRs.every(x => /^IR1[0-3][0-9]$/.test(x.irNumber)));

  // With both copies present the FULL cache is still preferred on a capable device.
  T.allIRs = Array.from({ length: 40 }, (_, i) => ({ irNumber: 'IR' + (100 + i) }));
  T.writeIRListCache();
  T.allIRs = [];
  T.paintCachedIRList();
  r.ok('when the full cache is present it still wins over the 30-row copy',
    T.allIRs.length === 40);
}

// ---------------------------------------------------------------------------
r.head('the Log Analyser keeps its own log-folder inventory on this device');
{
  const calls = [];
  let reply = { status: 'ok', irs: [], scanned: [] };
  const fetchImpl = (url) => {
    calls.push(String(typeof url === 'string' ? url : url.url || ''));
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve(JSON.parse(JSON.stringify(reply))),
      text: () => Promise.resolve(''),
    });
  };
  const { T, byId } = loadApp(`
    logState, logWorkingIRSelectHTML, logFolderCacheKey, readLogFolderCache,
    writeLogFolderCache, applyLogFolderCache, logInventoryFilesFor,
    syncSelectedIRFilesFromInventory, loadIRLogFolders, checkNewIRLogFolders,
    syncLogFolderInventoryWithIRs, initLogFolderInventory, persistUser,
    set currentUser(v) { currentUser = v; },
    set allIRs(v) { allIRs = v; }, get allIRs() { return allIRs; },
    get currentView() { return currentView; }, set currentView(v) { currentView = v; },
    clearLocalAuth, get storage() { return localStorage; },
  `, { capture: true, fetch: fetchImpl });
  asUser(T, 'monish.raza@indrones.com');

  T.logState.irLogFolders = [{
    irNumber: 'IR470', count: 1,
    files: [{ id: 'file-1', name: 'flight.bin', size: 1234, mimeType: 'application/octet-stream', updatedAt: 11 }],
  }];
  T.logState.irFoldersScanned = ['IR470', 'IR471'];
  T.logState.irFoldersKnown = true;
  T.logState.irLogFoldersAt = Date.now();
  T.writeLogFolderCache();
  const key = T.logFolderCacheKey();
  r.ok('the inventory is persisted per account with the file metadata',
    !!key && key.indexOf('monish.raza@indrones.com') >= 0 &&
    T.readLogFolderCache().irs[0].files[0].id === 'file-1' &&
    T.readLogFolderCache().scanned.indexOf('IR471') >= 0,
    key);
  r.ok('...and the cache remembers that IR471 was checked and has no log',
    T.readLogFolderCache().scanned.includes('IR471') &&
    !T.readLogFolderCache().irs.some(x => x.irNumber === 'IR471'));

  // New app instance / reopened Log Analyser: only the cache is needed.
  calls.length = 0;
  T.logState.irLogFolders = [];
  T.logState.irFoldersScanned = [];
  T.logState.irFoldersKnown = false;
  T.allIRs = [{ irNumber: 'IR470', droneId: 'DR-9' }, { irNumber: 'IR471', droneId: 'DR-10' }];
  T.initLogFolderInventory();
  const html = T.logWorkingIRSelectHTML();
  r.ok('a stored inventory paints the picker with only the IRs that have logs, with NO network call',
    T.logState.irFoldersKnown === true && calls.length === 0 &&
    /IR470[^<]*DR-9/.test(html) && !/IR471/.test(html),
    { calls: calls.length, html });
  r.ok('...and choosing that IR already has the file ids, so no folder is checked on selection',
    T.logInventoryFilesFor('IR470')[0].id === 'file-1');
  T.logState.irNumber = 'IR470';
  T.logState.irFiles = [];
  T.syncSelectedIRFilesFromInventory();
  r.ok('the selected IR file picker is filled from the inventory immediately',
    T.logState.irFiles.length === 1 && T.logState.irFiles[0].name === 'flight.bin');

  // A newly reported IR is checked by itself, not by re-walking every folder.
  T.allIRs = [{ irNumber: 'IR470' }, { irNumber: 'IR471' }, { irNumber: 'IR472', droneId: 'NEW-2' }];
  reply = {
    status: 'ok',
    irs: [{ irNumber: 'IR472', count: 1, files: [{ id: 'file-2', name: 'new.tlog', size: 9 }] }],
    scanned: ['IR472'],
  };
  calls.length = 0;
  await T.loadIRLogFolders(false, ['IR472']);
  r.ok('a new IR is checked with a targeted irs= call, not a full rescan',
    calls.length === 1 && /action=listIRLogFolders/.test(calls[0]) &&
    /[?&]irs=IR472\b/.test(calls[0]) && !/[?&]refresh=1\b/.test(calls[0]),
    calls);
  r.ok('...and the new IR is merged into the known inventory and cache',
    T.logState.irFoldersKnown === true &&
    !!T.logState.irLogFolders.find(x => x.irNumber === 'IR472') &&
    T.logState.irFoldersScanned.includes('IR472') &&
    /IR472/.test(T.storage.getItem(key)) &&
    /IR472/.test(T.logWorkingIRSelectHTML()));

  // Refresh: a full fresh scan replaces the inventory and refreshes the selected files.
  reply = {
    status: 'ok',
    irs: [
      { irNumber: 'IR470', count: 2, files: [
        { id: 'file-1', name: 'flight.bin', size: 1234 },
        { id: 'file-1b', name: 'flight2.tlog', size: 22 },
      ] },
      { irNumber: 'IR473', count: 1, files: [{ id: 'file-3', name: 'third.bin', size: 44 }] },
    ],
    scanned: ['IR470', 'IR471', 'IR472', 'IR473'],
  };
  calls.length = 0;
  await T.loadIRLogFolders(true);
  r.ok('Refresh asks for a fresh full scan (refresh=1, no irs= filter)',
    calls.length === 1 && /[?&]refresh=1\b/.test(calls[0]) && !/[?&]irs=/.test(calls[0]),
    calls);
  r.ok('...replaces the inventory, adds newly logged files and refreshes the selected file list',
    T.logState.irLogFolders.length === 2 &&
    T.logState.irLogFolders.some(x => x.irNumber === 'IR473') &&
    !T.logState.irLogFolders.some(x => x.irNumber === 'IR472') &&
    T.logState.irFiles.length === 2 &&
    T.logState.irFiles.some(f => f.id === 'file-1b'));

  T.clearLocalAuth();
  r.ok('signing out removes the device log-folder inventory with the rest of the copy',
    T.readLogFolderCache() === null);
}

// ---------------------------------------------------------------------------
r.head('offline is clearly announced and drafts/state sync when the connection returns');
{
  const calls = [];
  const fetchImpl = (url, init) => {
    const u = String(typeof url === 'string' ? url : url.url || '');
    const fd = init && init.body;
    const entry = { url: u };
    if (fd && typeof fd.get === 'function') {
      entry.action = fd.get('action');
      entry.irNumber = fd.get('irNumber');
      entry.sectionId = fd.get('sectionId');
      entry.fields = fd.get('fields');
      entry.mode = fd.get('mode');
      entry.files = fd.get('files');
    }
    calls.push(entry);
    return Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve({ status: 'ok' }),
      text: () => Promise.resolve('{"status":"ok"}'),
    });
  };
  const idb = makeFakeIndexedDB();
  const attachKey = 'att|monish.raza@indrones.com|IR470|sec-c';
  const { T, byId } = loadApp(`
    renderOfflineBanner, noteBackendUnreachable, noteBackendReachable,
    pendingOfflineDrafts, flushOfflineWork, queueStateWrite, readStateOutbox,
    writeCachedIRState, readCachedIRState, restoreCachedIRState,
    get irState() { return irState; }, set irState(v) { irState = v; },
    persistUser, clearLocalAuth,
    set currentUser(v) { currentUser = v; },
    set currentIR(v) { currentIR = v; },
    get evidenceState() { return evidenceState; },
    persistSectionAttachments, restoreOfflineAttachments, filePayloadFromAttachmentItems,
    get navigatorOnline() { return navigator.onLine; },
    set navigatorOnline(v) { navigator.onLine = v; },
    get storage() { return localStorage; },
  `, { capture: true, fetch: fetchImpl,
        globals: { indexedDB: idb, File: FakeFile, FileReader: FakeFileReader } });
  asUser(T, 'monish.raza@indrones.com');

  // Draft left by an earlier offline edit of another ticket.
  const draftKey = 'ipb_draft_IR470_sec-c';
  T.storage.setItem(draftKey, JSON.stringify({
    savedAt: Date.now(), by: 'monish.raza@indrones.com',
    values: { c_remarks: 'checked connector',
              c_iqcPhotos: [{ caption: 'damage', link: '', type: 'image', name: 'photo.jpg' }] },
  }));
  T.navigatorOnline = false;
  T.renderOfflineBanner();
  const banner = byId.get('offline-banner').innerHTML;
  r.ok('the offline banner says you are offline and that edits are local-only drafts',
    /You are offline\./.test(banner) && /local drafts/.test(banner) && /sync automatically/.test(banner));
  r.ok('...and warns how offline work can be lost and how to preserve it',
    /do not clear browser data/i.test(banner) && /keep this tab/i.test(banner) &&
    /private window/i.test(banner) && /stored in this browser and upload on reconnect/i.test(banner) &&
    /erases them/i.test(banner));
  r.ok('...and counts what is waiting on this device',
    /1 waiting/.test(banner) && T.pendingOfflineDrafts().length === 1, banner);

  // App-owned triage state goes through the same outbox.
  T.queueStateWrite('IR470', { status: 'On Hold', updatedBy: 'monish.raza@indrones.com' });
  T.renderOfflineBanner();
  r.ok('queued state is counted beside the draft and kept in the outbox',
    /2 waiting/.test(byId.get('offline-banner').innerHTML) &&
    T.readStateOutbox().IR470.status === 'On Hold');

  // Offline attachment bytes live in IndexedDB and come back after a reload.
  T.currentIR = { irNumber: 'IR470', folderUrl: 'https://drive.google.com/drive/folders/f' };
  T.evidenceState.c_iqcPhotos = [{
    caption: 'damage', link: '', type: 'image', name: 'photo.jpg', url: '',
    file: new FakeFile(['DEMO-BYTES'], 'photo.jpg', { type: 'image/jpeg' }),
  }];
  await T.persistSectionAttachments('sec-c', 'IR470');
  await tick(10);
  r.ok('picked photo bytes are persisted in IndexedDB with their metadata',
    idb.map.has(attachKey) &&
    idb.map.get(attachKey).items.length === 1 &&
    idb.map.get(attachKey).items[0].name === 'photo.jpg' &&
    idb.map.get(attachKey).items[0].caption === 'damage' &&
    idb.map.get(attachKey).items[0].kind === 'evidence',
    idb.map.get(attachKey));
  delete T.evidenceState.c_iqcPhotos;
  const restoredN = await T.restoreOfflineAttachments('IR470');
  r.ok('after a reload the attachment is restored into the live evidence state with its caption',
    restoredN === 1 && T.evidenceState.c_iqcPhotos.length === 1 &&
    T.evidenceState.c_iqcPhotos[0].name === 'photo.jpg' &&
    T.evidenceState.c_iqcPhotos[0].caption === 'damage' &&
    T.evidenceState.c_iqcPhotos[0].file && T.evidenceState.c_iqcPhotos[0].file.name === 'photo.jpg',
    { restoredN, arr: T.evidenceState.c_iqcPhotos });
  T.currentIR = null;

  // Back online: drain both queues, including the stored attachment bytes.
  T.navigatorOnline = true;
  calls.length = 0;
  await T.flushOfflineWork();
  const savedDraft = calls.find(c => c.sectionId === 'sec-c');
  const savedState = calls.find(c => c.irNumber === '__IRS__');
  r.ok('once online, the queued draft is POSTed to the backend with its values',
    !!savedDraft && savedDraft.action === 'saveSection' && savedDraft.irNumber === 'IR470' &&
    /checked connector/.test(savedDraft.fields || '') && savedDraft.mode === 'auto' &&
    (() => {
      try {
        const files = JSON.parse(savedDraft.files || '[]');
        return files.length === 1 && files[0].fieldId === 'c_iqcPhotos' &&
          files[0].name === 'photo.jpg' && files[0].mimeType === 'image/jpeg' &&
          files[0].base64 === Buffer.from('DEMO-BYTES').toString('base64');
      } catch (e) { return false; }
    })(),
    savedDraft);
  r.ok('...and the queued app-owned state is POSTed too',
    !!savedState && savedState.action === 'saveSection' && savedState.irNumber === '__IRS__' &&
    savedState.sectionId === 'IR470' && /On Hold/.test(savedState.fields || ''),
    savedState);
  r.ok('...both are removed from this device, the attachment snapshot is pruned, and the banner clears',
    !T.pendingOfflineDrafts().length && !Object.keys(T.readStateOutbox()).length &&
    !T.storage.getItem(draftKey) && !idb.map.has(attachKey) &&
    byId.get('offline-banner').style.display === 'none');

  // Backend unreachable while the browser thinks it has a network.
  T.noteBackendUnreachable();
  const down = byId.get('offline-banner').innerHTML;
  r.ok('an unreachable server is announced too, distinct from browser offline',
    /Cannot reach the I-PASSBOOK server\./.test(down) && /Try again/.test(down), down);
  T.noteBackendReachable();
  r.ok('...and clears when the server answers again',
    byId.get('offline-banner').style.display === 'none');

  // Cached workflow state survives a reload/reopen offline.
  T.irState = { IR470: { status: 'On Hold', updatedBy: 'monish.raza@indrones.com' } };
  T.writeCachedIRState();
  T.irState = {};
  r.ok('app-owned state is cached locally and can be restored without a read',
    T.restoreCachedIRState() === true && T.irState.IR470.status === 'On Hold' &&
    T.readCachedIRState().IR470.status === 'On Hold');
  // A cached ticket can still be read offline; drafts sit on top of it.
  const { T: P } = loadApp(`
    loadSectionData, writePassbookCache, readPassbookCache, persistUser,
    get currentSectionData() { return currentSectionData; },
    set currentIR(v) { currentIR = v; },
    set currentUser(v) { currentUser = v; },
    get navigatorOnline() { return navigator.onLine; },
    set navigatorOnline(v) { navigator.onLine = v; },
  `, { capture: true });
  P.persistUser({ name: 'Monish', email: 'monish.raza@indrones.com' });
  P.currentUser = { email: 'monish.raza@indrones.com' };
  P.currentIR = { irNumber: 'IR470' };
  P.writePassbookCache('IR470', {
    sections: { 'sec-c': { c_remarks: 'cached offline remark' } },
    folderUrl: 'https://drive.google.com/drive/folders/folder-470',
  });
  P.navigatorOnline = false;
  const offlineLoaded = await P.loadSectionData('IR470');
  r.ok('a ticket opened while offline reads its cached saved sections and folder link',
    offlineLoaded === true &&
    P.currentSectionData['sec-c'] && P.currentSectionData['sec-c'].c_remarks === 'cached offline remark' &&
    P.readPassbookCache('IR470').folderUrl.endsWith('folder-470'),
    { offlineLoaded, section: P.currentSectionData['sec-c'] });
}

r.finish();
