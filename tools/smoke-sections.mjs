// Smoke test for the section contract after the restructure: seven sections, A–G
// (Costing was split out of Investigation on 2026-10-13 and took the letter D).
//
//   node tools/smoke-sections.mjs
//
// Three things were merged away in one change, and each of them breaks silently:
//
//   1. Section A became the Overview panel. It is NOT a section — but its DATA key
//      (`sec-a`) survives, so anything that equates "a section id" with "a key in
//      APP_DATA" now has a gap in it.
//   2. Old `sec-g` (Flight Test) merged into `sec-f`, and old `sec-h`/`sec-i` into
//      the new `sec-g`. The FIELD IDS were deliberately not renamed, so `sec-f`
//      contains `f_*` AND `g_*` keys, and `sec-g` contains `h_*` AND `i_*`.
//   3. That wart is only survivable because a field id is resolved through an index
//      built from SECTIONS. Resolving it by prefix — the way this used to work —
//      now sends `g_missionReport` to a section that no longer exists.
//
// So the load-bearing assertion in this file is the sweep: EVERY field id declared
// by EVERY section must resolve back to the section that declares it. A merge that
// forgets one field, or a rename that slips into one entry, is caught by that one
// loop rather than by a spot check that happens to name the wrong example.

import fs from 'node:fs';
import vm from 'node:vm';
import { loadApp, makeReporter } from './harness.mjs';

const r = makeReporter();
const appJs = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html  = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css   = fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8');

// The language table, evaluated the way the browser and the harness evaluate it,
// so an assertion about wording asks the same question the app asks.
const i18nJs = fs.readFileSync(new URL('../i18n.js', import.meta.url), 'utf8');
const i18nCtx = { console: { warn() {} } };
i18nCtx.window = i18nCtx;
vm.createContext(i18nCtx);
vm.runInContext(i18nJs, i18nCtx, { filename: 'i18n.js' });
const STRINGS = i18nCtx.I18N.STRINGS;
const HI = i18nCtx.I18N.TABLES.hi;

const T = loadApp(`
  SECTION_IDS, SECTION_LABELS, SECTION_SHORT, SECTIONS, FIELD_SECTION_INDEX,
  OVERVIEW_KEY, sectionIdFromFieldId, fieldLabelFor,
  saveDraft: id => saveDraft(id),
  get currentIR() { return currentIR; }, set currentIR(v) { currentIR = v; },
  TRIAGE_LABEL, TRIAGE_SHORT,
`);

// ── The list itself ───────────────────────────────────────────────────────────
r.head('seven sections, letters A–G, in order');
r.ok('SECTION_IDS is the seven survivors',
  T.SECTION_IDS.join(',') === 'sec-b,sec-c,sec-d,sec-cost,sec-e,sec-f,sec-g', T.SECTION_IDS);
r.ok('SECTIONS has exactly those keys',
  Object.keys(T.SECTIONS).join(',') === T.SECTION_IDS.join(','), Object.keys(T.SECTIONS));
r.ok('every section has a letter', T.SECTION_IDS.every(s => T.SECTION_LABELS[s]),
  T.SECTION_IDS.map(s => s + '=' + T.SECTION_LABELS[s]));
r.ok('the letters are A–G in the order the tabs read, with no H or I',
  T.SECTION_IDS.map(s => T.SECTION_LABELS[s]).join('') === 'ABCDEFG',
  T.SECTION_IDS.map(s => T.SECTION_LABELS[s]));
r.ok('every section has a short name', T.SECTION_IDS.every(s => T.SECTION_SHORT[s]),
  T.SECTION_IDS.filter(s => !T.SECTION_SHORT[s]));
r.ok('the short names are the ones the owner reads',
  T.SECTION_SHORT['sec-f'] === 'Quality Test Report' &&
  T.SECTION_SHORT['sec-g'] === 'PDI Report/Dispatch Record',
  [T.SECTION_SHORT['sec-f'], T.SECTION_SHORT['sec-g']]);

// D. Costing carries the chronological Production -> Inventory -> BD handoff
// INSIDE the same section; no new section id was added.
r.head('Section D - Costing is arranged chronologically inside the one section');
{
  const cf = T.SECTIONS['sec-cost'].fields;
  const ids = cf.map(f => f.id);
  r.ok('...Production line items, Inventory costing PDF, BD quotation PDF, go-ahead, PI, then TI',
    ids.join(',') === 'd_step_production,d_repairTable,d_leadTime,d_step_inventory,d_inventoryCosting,d_step_bd,d_bdQuotation,d_goAhead,d_step_pi,d_piDocs,d_piStatus,d_piRevision,d_step_ti,d_tiDocs,d_tiStatus,d_tiRevision',
    ids);
  r.ok('...existing d_ fields keep their ids, so history and comments stay attached',
    ids.includes('d_repairTable') && ids.includes('d_leadTime') && ids.includes('d_goAhead'));
  r.ok('...Inventory costing, BD quotation, PI and TI are upload slots accepting PDFs/images',
    ['d_inventoryCosting', 'd_bdQuotation', 'd_piDocs', 'd_tiDocs']
      .every(id => cf.find(f => f.id === id).type === 'imageEvidence'));
  r.ok('...the step headings are dividers (display only, never stored values)',
    ['d_step_production', 'd_step_inventory', 'd_step_bd', 'd_step_pi', 'd_step_ti']
      .every(id => cf.find(f => f.id === id).type === 'divider'));
  r.ok('...PI and TI each carry approval status and revision-note controls after the upload',
    cf.find(f => f.id === 'd_piStatus').type === 'select' &&
    cf.find(f => f.id === 'd_piRevision').type === 'text' &&
    cf.find(f => f.id === 'd_tiStatus').type === 'select' &&
    cf.find(f => f.id === 'd_tiRevision').type === 'text' &&
    ['Pending', 'Approved', 'Revision required', 'Rejected'].every(x => cf.find(f => f.id === 'd_piStatus').options.includes(x)) &&
    ['Pending', 'Approved', 'Revision required', 'Issued', 'Cancelled'].every(x => cf.find(f => f.id === 'd_tiStatus').options.includes(x)));
  r.ok('...no new section was created for the commercial handoff',
    T.SECTION_IDS.length === 7);
}

// The titles must keep the `Section X — ` prefix: app.js strips it with
// title.replace(/^Section [A-Z] — /, '') for the comment modal's label, and a
// missing prefix silently returns the WHOLE title as the label.
r.head('every title keeps the prefix the label-stripper depends on');
T.SECTION_IDS.forEach(s => {
  const title = T.SECTIONS[s].title;
  r.ok(s + ' title matches /^Section [A-Z] — /', /^Section [A-Z] — /.test(title), title);
});
r.ok('and the letters in the titles match the ids',
  T.SECTION_IDS.every(s => T.SECTIONS[s].title.indexOf('Section ' + T.SECTION_LABELS[s] + ' — ') === 0),
  T.SECTION_IDS.map(s => s + ': ' + T.SECTIONS[s].title));

// A section with no fields renders an empty pane and saves nothing — and it would
// look, to anyone testing, exactly like a section whose data was never entered.
r.head('no section is empty');
T.SECTION_IDS.forEach(s => {
  r.ok(s + ' declares fields', (T.SECTIONS[s].fields || []).length > 0, (T.SECTIONS[s].fields || []).length);
});

// ── The three retired ids ─────────────────────────────────────────────────────
r.head('the retired ids are gone, and the merge map is the only place they live');
r.ok('sec-a is not a section', !T.SECTION_IDS.includes('sec-a'));
r.ok('sec-h is not a section', !T.SECTION_IDS.includes('sec-h'));
r.ok('sec-i is not a section', !T.SECTION_IDS.includes('sec-i'));
r.ok('SECTIONS has no entry for any of them',
  !T.SECTIONS['sec-a'] && !T.SECTIONS['sec-h'] && !T.SECTIONS['sec-i'], Object.keys(T.SECTIONS));
r.ok('but sec-a survives as the Overview\'s DATA key',
  T.OVERVIEW_KEY === 'sec-a', T.OVERVIEW_KEY);
r.ok('and it is explicitly NOT in SECTION_IDS, so no loop treats it as one',
  !T.SECTION_IDS.includes(T.OVERVIEW_KEY));
// The ONE legitimate table that names the retired ids is HISTORICAL_SECTION_NAMES,
// whose whole job is to relabel pre-merge history without misattributing the work
// that was done under the old letter. Everything else — a label map, a form, a
// fallback path — must not mention them at all.
r.head('no frontend table still lists a retired id as a live section');
r.ok('HISTORICAL_SECTION_NAMES exists and is the deliberate exception',
  /const HISTORICAL_SECTION_NAMES = \{/.test(appJs) && /'sec-h':/.test(appJs) && /'sec-i':/.test(appJs),
  (appJs.match(/HISTORICAL_SECTION_NAMES = \{[\s\S]{0,220}?\};/) || [''])[0].slice(0, 200));
const histAt = appJs.indexOf('const HISTORICAL_SECTION_NAMES');
const histEnd = appJs.indexOf('\n};', histAt);
const histBlock = appJs.slice(histAt, histEnd + 3);
r.ok('the historical block is bounded, so this exception cannot swallow the file', histBlock.length < 600, histBlock.length);
const retiredTables = [
  { name: 'SECTION_IDS',    re: /const SECTION_IDS = \[([^\]]*)\]/ },
  { name: 'SECTION_LABELS', re: /const SECTION_LABELS = \{([^}]*)\}/ },
  { name: 'SECTION_SHORT',  re: /const SECTION_SHORT = \{([\s\S]*?)\n\};/ },
];
retiredTables.forEach(({ name, re }) => {
  const body = (appJs.match(re) || [])[1] || '';
  r.ok(name + ' names none of sec-a / sec-h / sec-i',
    !/sec-[ahi]\b/.test(body), (body.match(/sec-[ahi]\b/g) || []));
});
// Sweep the whole file: every quoted retired id must sit inside that one block or
// be the OVERVIEW_KEY assignment. Comments are stripped first — the code explains
// these very ids in prose, and a commentary mention is not a live mapping.
r.head('every quoted retired id is the Overview key or history');
const codeOnly = appJs.replace(/^\s*\/\/.*$/gm, '');
const strays = [...codeOnly.matchAll(/['"]sec-[ahi]['"]/g)].map(m => ({ id: m[0], line: codeOnly.slice(codeOnly.lastIndexOf('\n', m.index) + 1, codeOnly.indexOf('\n', m.index)).trim() }))
  .filter(x => !histBlock.includes(x.id) &&
               !/OVERVIEW_KEY = 'sec-a'/.test(x.line) &&
               !/return OVERVIEW_KEY/.test(x.line));
r.ok('nothing maps a retired id to a live section', strays.length === 0, strays.slice(0, 8));
r.ok('sec-a survives as the Overview\'s data key', /const OVERVIEW_KEY = 'sec-a'/.test(appJs));
// `sec-a` must never be a key a form builder could render, or the Overview would
// grow a second, divergent copy of the intake facts.
r.ok('SECTIONS has no sec-a entry, so nothing builds a form for it',
  !/\n\s*'sec-a':\s*\{/.test(appJs));

// ── THE sweep: every field id resolves to the section that declares it ────────
r.head('every declared field resolves back to its own section');
// This is the whole reason the ids were not renamed. `sec-f` holds `f_*` and `g_*`;
// `sec-g` holds `h_*` and `i_*`. A prefix-based resolution sends `g_basicReport` to
// `sec-g` and loses the value.
let declared = 0;
const misresolved = [];
T.SECTION_IDS.forEach(s => {
  (T.SECTIONS[s].fields || []).forEach(f => {
    declared++;
    const got = T.sectionIdFromFieldId(f.id);
    if (got !== s) misresolved.push({ field: f.id, declaredIn: s, resolvedTo: got });
  });
});
r.ok('the sweep is not vacuous — it covered a real number of fields', declared > 40, declared);
r.ok('EVERY field id resolves to its declaring section', misresolved.length === 0, misresolved);

r.head('the index is built from SECTIONS, so it cannot drift from it');
r.ok('FIELD_SECTION_INDEX has one entry per declared field',
  Object.keys(T.FIELD_SECTION_INDEX).length === declared,
  { index: Object.keys(T.FIELD_SECTION_INDEX).length, declared });
r.ok('no field id is declared by two sections',
  Object.keys(T.FIELD_SECTION_INDEX).length === new Set(Object.keys(T.FIELD_SECTION_INDEX)).size);
r.ok('the index agrees with SECTIONS on every key',
  Object.keys(T.FIELD_SECTION_INDEX).every(k => T.SECTION_IDS.includes(T.FIELD_SECTION_INDEX[k])));

// The four cases that fail the moment anybody "simplifies" this back to a prefix
// guess. Named individually as well as swept, because these are the examples the
// comment in app.js points at and a future reader will grep for them.
r.head('the merged-id cases, named');
r.ok('g_basicReport (Flight Test, once its own section) resolves to sec-f',
  T.sectionIdFromFieldId('g_basicReport') === 'sec-f', T.sectionIdFromFieldId('g_basicReport'));
r.ok('h_dispatchChecklist (old PDI) resolves to sec-g',
  T.sectionIdFromFieldId('h_dispatchChecklist') === 'sec-g', T.sectionIdFromFieldId('h_dispatchChecklist'));
r.ok('i_courier (old Dispatch) resolves to sec-g',
  T.sectionIdFromFieldId('i_courier') === 'sec-g', T.sectionIdFromFieldId('i_courier'));
r.ok('an a_* intake field resolves to the Overview key',
  T.sectionIdFromFieldId('a_crmOwner') === T.OVERVIEW_KEY, T.sectionIdFromFieldId('a_crmOwner'));
r.ok('sec-f really does hold both prefixes',
  Object.keys(T.FIELD_SECTION_INDEX).some(k => k.indexOf('f_') === 0 && T.FIELD_SECTION_INDEX[k] === 'sec-f') &&
  Object.keys(T.FIELD_SECTION_INDEX).some(k => k.indexOf('g_') === 0 && T.FIELD_SECTION_INDEX[k] === 'sec-f'),
  Object.keys(T.FIELD_SECTION_INDEX).filter(k => T.FIELD_SECTION_INDEX[k] === 'sec-f').slice(0, 40));
r.ok('sec-g really does hold both prefixes',
  Object.keys(T.FIELD_SECTION_INDEX).some(k => k.indexOf('h_') === 0 && T.FIELD_SECTION_INDEX[k] === 'sec-g') &&
  Object.keys(T.FIELD_SECTION_INDEX).some(k => k.indexOf('i_') === 0 && T.FIELD_SECTION_INDEX[k] === 'sec-g'),
  Object.keys(T.FIELD_SECTION_INDEX).filter(k => T.FIELD_SECTION_INDEX[k] === 'sec-g').slice(0, 40));

r.head('the prefix guess survives only as a fallback');
// An id no form declares — a retired field, or one added to the Sheet by hand —
// still has to resolve to something, or its saved value becomes unfindable.
r.ok('an undeclared b_* id still guesses sec-b',
  T.sectionIdFromFieldId('b_someRetiredField') === 'sec-b', T.sectionIdFromFieldId('b_someRetiredField'));
r.ok('an undeclared field for a deleted letter resolves to nothing usable',
  T.sectionIdFromFieldId('z_nonsense') === 'sec-z', T.sectionIdFromFieldId('z_nonsense'));
r.ok('an empty id is null, not a crash', T.sectionIdFromFieldId('') === null && T.sectionIdFromFieldId(null) === null);
r.ok('fieldLabel falls back to the raw id for an unknown field',
  T.fieldLabelFor('zzz_nope') === 'zzz_nope', T.fieldLabelFor('zzz_nope'));
r.ok('and returns the label for a known one',
  T.fieldLabelFor('g_basicReport') !== 'g_basicReport', T.fieldLabelFor('g_basicReport'));

// ── The Overview's structural isolation ───────────────────────────────────────
r.head('the Overview is not a section in the shell either');
const tabs = [...html.matchAll(/<div class="tab[^"]*"([^>]*)>/g)].map(m => (m[1].match(/data-section="([^"]+)"/) || [])[1]).filter(Boolean);
r.ok('no tab points at sec-a', !tabs.includes('sec-a'), tabs);
r.ok('no tab points at sec-h or sec-i', !tabs.includes('sec-h') && !tabs.includes('sec-i'), tabs);
const panes = [...html.matchAll(/<div id="(sec-[a-z]+)" class="section-content/g)].map(m => m[1]);
r.ok('no pane exists for the retired ids',
  !panes.includes('sec-a') && !panes.includes('sec-h') && !panes.includes('sec-i'), panes);
r.ok('every declared section has both a tab and a pane',
  T.SECTION_IDS.every(s => tabs.includes(s) && panes.includes(s)), { tabs, panes });
// The panel deliberately sits outside #sections-wrapper: that excludes it from the
// delegated input/change listeners that drive saveDraft. Intended, not an oversight.
r.ok('the Overview panel lives outside #sections-wrapper',
  html.indexOf('id="ir-overview"') < html.indexOf('id="sections-wrapper"'));
r.ok('the Overview has no form container in SECTIONS\' shape',
  !/id="sec-a-form"/.test(html) && !/id="sec-a"/.test(html));

// ── saveDraft refuses everything that is not a section ────────────────────────
r.head('saveDraft writes nothing for a non-section');
// The 📋 Report tab is read-only and the Overview is always visible; neither has a
// draft. The guard is what keeps the wrapper's delegated listener from writing
// empty junk for them on every keystroke.
r.ok('the guard is the SECTIONS lookup, not a list of ids to exclude',
  /if \(!SECTIONS\[sectionId\]\) return;/.test(appJs),
  (appJs.match(/[^\n]*SECTIONS\[sectionId\][^\n]*/) || [''])[0]);
T.currentIR = { irNumber: 'IR409' };
let threw = null;
try { T.saveDraft('sec-a'); } catch (e) { threw = String(e && e.message); }
r.ok('saveDraft(\'sec-a\') does not throw', threw === null, threw);
r.ok('saveDraft(\'sec-h\') does not throw', (() => { try { T.saveDraft('sec-h'); return true; } catch (e) { return false; } })());
r.ok('saveDraft(\'sec-intake\') does not throw', (() => { try { T.saveDraft('sec-intake'); return true; } catch (e) { return false; } })());
T.currentIR = null;

// ── Auto-save, and the one thing that closes a section ────────────────────────
// The Save button is gone. Two consequences are silent if they ever regress, and
// both of them are the whole point of the change:
//
//   1. `done[]` must be appended ONLY by closeSection. It used to be appended by
//      every save, which quietly redefined "done" as "somebody touched this" and
//      made the 4/6 chip on the list card meaningless. One extra call site
//      anywhere puts that back.
//   2. A failed save must never read as a success. The indicator is now the only
//      thing on screen that distinguishes "on the server" from "still in this
//      browser", so a false "Saved" is how work gets lost.
r.head('the Save button is gone, and `done[]` is written only by closing a section');

r.ok('the only caller of syncIRStateAfterSectionSave is closeSection',
  (appJs.match(/syncIRStateAfterSectionSave\(/g) || []).length === 2 &&
  /function syncIRStateAfterSectionSave\(/.test(appJs),
  (appJs.match(/[^\n]*syncIRStateAfterSectionSave\([^\n]*/g) || []));

r.ok('and that call sits inside closeSection, not inside an auto-save',
  (() => {
    const start = appJs.indexOf('async function closeSection(');
    const body  = appJs.slice(start, appJs.indexOf('function markSectionClosed(', start));
    return start > -1 && body.includes('syncIRStateAfterSectionSave(');
  })(), (appJs.match(/[^\n]*syncIRStateAfterSectionSave\([^\n]*/g) || []));

r.ok('autoSaveUnit never touches done or the app-owned state',
  (() => {
    const start = appJs.indexOf('async function autoSaveUnit(');
    const body  = appJs.slice(start, appJs.indexOf('function setAutosaveNote(', start));
    return start > -1 && !/done|syncIRStateAfterSectionSave|patchIRState/.test(body);
  })(), (appJs.match(/[^\n]*patchIRState\([^\n]*/g) || []));

// The two writes are told apart on the wire, and the backend suppresses its
// contentless "saved" marker for the automatic one — a marker row every couple of
// seconds of typing would bury the closes, which is what the trail exists to show.
r.ok('a close asks the backend to record it as an event',
  /postSectionSave\(sectionId, irNumber, \{[^}]*mode: 'close'/.test(appJs),
  (appJs.match(/[^\n]*mode: 'close'[^\n]*/) || [''])[0]);
r.ok('and an auto-save is marked auto by DEFAULT, so a forgotten caller is safe',
  /formData\.append\('mode', \(opts && opts\.mode\) \|\| 'auto'\)/.test(appJs),
  (appJs.match(/[^\n]*append\('mode'[^\n]*/) || [''])[0]);

// ── The indicator tells the truth ─────────────────────────────────────────────
r.ok('"Saved" is written in one branch only, the one that means it',
  (() => {
    const start = appJs.indexOf('function setAutosaveNote(');
    const body  = appJs.slice(start, appJs.indexOf('\n}', start));
    const i = body.indexOf("state === 'saved'");
    return i > -1 && body.slice(i).includes('Saved') && !body.slice(0, i).includes('Saved');
  })(), (appJs.match(/[^\n]*'Saved'[^\n]*/g) || []));

// A save that is still in flight is not a save that was dropped. The first version
// returned outright, which left everything typed during the request unsent until
// the next keystroke happened to come along.
r.ok('a save landing while another is in flight re-arms instead of giving up',
  /if \(_savesInFlight\.has\(unitId\)\) \{ scheduleAutoSave\(unitId\); return; \}/.test(appJs),
  (appJs.match(/[^\n]*_savesInFlight\.has\(unitId\)[^\n]*/) || [''])[0]);

// Closing is a deliberate act, so nothing retries it — which means a failed close
// must not borrow the word "retrying".
//
// The wording itself moved into the language table, so it is resolved from there
// rather than pattern-matched out of app.js. That is a STRONGER check than the
// literal one it replaces: it now proves the code asks the table for the failed
// wording AND that the table answers with words that do not say "retrying".
r.ok('a failed close has its own wording, not the save-retry wording',
  /setAutosaveNote\(sectionId, 'failed'\)/.test(appJs) &&
  /t\('common\.notSaved'\)/.test(appJs) &&
  /Not saved — press again/.test(i18nJs) &&
  !/retry|retrying/i.test(STRINGS['common.notSaved']) &&
  /retrying/i.test(STRINGS['common.retrying']) &&
  /\.autosave-note\[data-state="failed"\]/.test(css),
  (appJs.match(/[^\n]*'failed'[^\n]*/) || [''])[0]);

// Retrying is bounded in BOTH directions: the wait grows so a short outage does not
// become a fixed-rate hammer, and the loop stops so a long one does not toast forever.
// A new keystroke resets the budget, which is what keeps the cap from stranding edits.
r.ok('a failed save backs off, caps its wait, and stops after a fixed number of tries',
  /AUTOSAVE_RETRY_LIMIT\s*=\s*6/.test(appJs) &&
  /AUTOSAVE_RETRY_MAX_MS\s*=\s*60000/.test(appJs) &&
  /Math\.pow\(2, attempt - 1\)/.test(appJs) &&
  /attempt >= AUTOSAVE_RETRY_LIMIT/.test(appJs),
  (appJs.match(/[^\n]*AUTOSAVE_RETRY_[A-Z_]+[^\n]*/g) || []));
r.ok('the last failure says to contact the admin, rather than promising a retry',
  /setAutosaveNote\(unitId, 'save-failed'\)/.test(appJs) &&
  /common\.notSavedFinal/.test(appJs) &&
  STRINGS['common.notSavedFinal'] !== STRINGS['common.retrying']);
r.ok('a new keystroke resets the retry budget, so a capped loop is not a dead end',
  /_autosaveAttempts\[unitId\] = 0/.test(appJs));

// The gap between "the form exists" and "the record arrived" used to look exactly like
// an empty ticket. It now wears its own word on the indicator the section already has,
// and a restored draft is neither "saved" nor a failure.
r.head('the form says it is loading, and a draft is not called saved');
r.ok('openPassbook clears the previous record and marks the sections loading',
  /currentSectionData = \{\};[\s\S]{0,240}paintSectionsLoading\(\);/.test(appJs));
r.ok('the read answers with success or failure, and the indicator follows it',
  /paintSectionsLoaded\(loadedOk\)/.test(appJs) &&
  /setAutosaveNote\(secId, ok \? 'saved' : 'load-error'\)/.test(appJs) &&
  /return true;/.test(appJs.slice(appJs.indexOf('async function loadSectionData('),
                                  appJs.indexOf('async function loadSectionData(') + 5000)));
r.ok('a restored draft gets its own state, not "Saved just now"',
  /setAutosaveNote\(secId, 'draft'\)/.test(appJs) &&
  /data-state="draft"/.test(css));
r.ok('the three new states have words in both languages',
  ['common.loadingSaved', 'common.loadFailed', 'common.draftRestored']
    .every(k => STRINGS[k] && HI[k] && /[\u0900-\u097F]/.test(HI[k])),
  ['common.loadingSaved', 'common.loadFailed', 'common.draftRestored'].map(k => HI[k]));

// The guard is only worth anything if something SETS it. It was checked in both new
// paths before anything added to it, so two quick taps on Close both posted.
r.ok('both new paths set the in-flight guard, not merely test it',
  (appJs.match(/_savesInFlight\.add\(unitId\)/g) || []).length === 1 &&
  (appJs.match(/_savesInFlight\.add\(sectionId\)/g) || []).length === 2 &&
  (appJs.match(/_savesInFlight\.delete\(unitId\)/g) || []).length === 1,
  (appJs.match(/[^\n]*_savesInFlight\.(add|delete)\([^\n]*/g) || []));

// ── The markup agrees with the code ───────────────────────────────────────────
r.head('the section footer is a Close button, and the old Save buttons are gone');
r.ok('every section has exactly one close button and no save button',
  T.SECTION_IDS.every(id => html.includes(`id="close-${id}"`) && !html.includes(`id="save-${id}"`)) &&
  (html.match(/class="btn btn-close-section"/g) || []).length === T.SECTION_IDS.length,
  (html.match(/id="(save|close)-sec-[a-z-]"/g) || []));
r.ok('each close button has its own indicator slot for the code to write into',
  T.SECTION_IDS.every(id => html.includes(`id="autosave-${id}"`)) &&
  T.SECTION_IDS.every(id => html.includes(`autosave-note`)),
  (html.match(/id="autosave-sec-[a-z]"/g) || []));
// The closed state is painted wherever the IR's app-owned state is applied, so a
// section closed in an earlier session does not look open on a cold open.
r.ok('the closed state is painted on build AND when irState lands',
  (appJs.match(/paintClosedSections\(/g) || []).length === 3,
  (appJs.match(/[^\n]*paintClosedSections\([^\n]*/g) || []));

// ── Triage is not a section ───────────────────────────────────────────────────
r.head('Triage is a separate axis, not a seventh section');
r.ok('it has its own label constants', T.TRIAGE_LABEL === 'TR' && !!T.TRIAGE_SHORT,
  [T.TRIAGE_LABEL, T.TRIAGE_SHORT]);
r.ok('it is NOT in SECTION_LABELS', !Object.values(T.SECTION_LABELS).includes(T.TRIAGE_LABEL),
  Object.values(T.SECTION_LABELS));
r.ok('it is NOT in SECTION_SHORT, so no Object.keys() loop treats it as a section',
  !T.SECTION_SHORT['triage'] && !T.SECTION_SHORT[T.TRIAGE_LABEL],
  Object.keys(T.SECTION_SHORT));
r.ok('and it is not in SECTION_IDS',
  !T.SECTION_IDS.includes('triage') && !T.SECTION_IDS.includes('sec-triage'), T.SECTION_IDS);
// The admin UI collects grants by querying .acc-grant[data-key] and reading
// dataset.sec, so the Triage cell only has to carry data-sec="triage" to be saved
// with no change to the collector. Asserted because "it is collected automatically"
// is exactly the kind of claim that stops being true after one refactor.
r.ok('the admin UI renders a Triage grant cell with data-sec="triage"',
  /data-sec="triage"/.test(appJs), (appJs.match(/[^\n]*data-sec="triage"[^\n]*/) || [''])[0]);
r.ok('the collector still reads dataset.sec, so it picks Triage up unchanged',
  /dataset\.sec/.test(appJs) && /acc-grant/.test(appJs),
  (appJs.match(/[^\n]*dataset\.sec[^\n]*/) || [''])[0]);

// ── I-INSPECTOR chunk 2: NA, the rule engine, the live panel, save age ───────
r.head('the Inspector speaks at Close, and the NA control is a section action');
r.ok('a Not Applicable control is created beside every Close button',
  /btn-na-section/.test(appJs) && /toggleSectionNA/.test(appJs) &&
  /paintNASections/.test(appJs));
r.ok('NA is stored on the IR row, not on the device',
  /markSectionNA/.test(appJs) && /patchIRState\(irNumber, \{ na, done \}\)/.test(appJs) &&
  /Array\.isArray\(s\.na\)/.test(appJs));
r.ok('a section marked NA cannot be closed, and only CR can undo it',
  /isSectionNA\(irNumber, sectionId\)/.test(appJs) &&
  /canCorrect\(\)/.test(appJs) && /Only CR or an admin can undo Not Applicable/.test(appJs));
r.ok('the Close button consults the rule engine and refuses a Block',
  /inspectorSectionFindings\(sectionId, currentIR\)/.test(appJs) &&
  /f\.severity === 'block'/.test(appJs) && /showInspectorBlocks/.test(appJs));
r.ok('the rule engine carries the block rules that can be checked deterministically',
  ['R-05a','R-05b','R-05c','R-125','R-131','R-137'].every(id => appJs.includes(id)));
r.ok('the writing helper is Notes only, and the maturity note cites past IRs',
  /inspectorWritingFindings/.test(appJs) && /severity: 'note'/.test(appJs) &&
  /inspectorMaturityFindings/.test(appJs) && /Similar past records/.test(appJs));
r.ok('the Inspector is inline: a badge in the field label, no panel or floating button',
  /field-inspector-badge/.test(appJs) && /applyInspectorInline/.test(appJs) &&
  !/id="inspector-fab"/.test(html) && !/id="inspector-panel"/.test(html) &&
  !/id="inspector-restore"/.test(html));
r.ok('...and the IR header is compact, with no duplicate IR number in the workspace title',
  /#detail-view #ir-banner \{ padding: 0\.45rem/.test(fs.readFileSync(new URL('../industrial.css', import.meta.url), 'utf8')) &&
  /headerTitle\.textContent = tFloor\('nav\.irs', 'IRs'\)/.test(appJs));
r.ok('the save note ages from just-now to minutes to hours',
  /paintSavedAge/.test(appJs) && /common\.savedJustNow/.test(appJs) &&
  /common\.savedMinsAgo/.test(appJs) && /common\.savedHoursAgo/.test(appJs));
r.ok('a failed auto-save tells the user AND reports to the admin',
  /alertUnsavedChange/.test(appJs) && /reportInspectorAlert/.test(appJs) &&
  /contact the admin immediately/.test(appJs));
r.ok('the backend has one capped admin notice endpoint for that report',
  fs.readFileSync(new URL('../backend.gs', import.meta.url), 'utf8')
    .match(/function reportInspectorAlert[\s\S]{0,1600}sendAdminNotice/));

r.finish();
