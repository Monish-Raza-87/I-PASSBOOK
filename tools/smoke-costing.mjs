// Smoke test for Section B IQC checklist fallback and Section D Costing line items.
//
//   node tools/smoke-costing.mjs
//
// Covers:
//   1. The duplicate `applyIqcConfig` declaration that wiped the IQC checklist.
//   2. The baseline IQC rows and the empty/malformed config fallback.
//   3. Inventory catalog wiring (index, sw.js, deploy) and data sanity.
//   4. Costing row structure (Item ID + Item Name), suggestions, cost prefill/editing.
//   5. Export buttons side-by-side layout and markup.

import fs from 'node:fs';
import vm from 'node:vm';
import { loadApp, makeReporter } from './harness.mjs';

const r = makeReporter();
const appJs = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const viewsCss = fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8');
const componentsCss = fs.readFileSync(new URL('../components.css', import.meta.url), 'utf8');
const industrialCss = fs.readFileSync(new URL('../industrial.css', import.meta.url), 'utf8');
const swJs = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const deployJs = fs.readFileSync(new URL('./deploy-ghpages.mjs', import.meta.url), 'utf8');
const catalogSrc = fs.readFileSync(new URL('../inventory-catalog.js', import.meta.url), 'utf8');

// The catalog is a classic script; evaluate it in its own bare realm.
const cctx = {};
vm.createContext(cctx);
vm.runInContext(catalogSrc, cctx, { filename: 'inventory-catalog.js' });
const CATALOG = cctx.INVENTORY_CATALOG;

const { T } = loadApp(`
  buildField, buildCostRow, buildInwardRowHTML, SECTIONS, EXPORT_TABLES, sectionPdfModel,
  inventoryItems, searchInventoryItems, exactInventoryItem,
  normalizeInwardRows, inwardRowKey, applyInventoryItemToInwardRow,
  applyInventoryItemToCostRow, onCostRateInput,
  buildIqcRowsHTML, iqcZonesList, applyIqcConfig, loadIqcConfig, iqcDeriveResultFromArms,
  iqcDeriveCountedResult, iqcZoneCountedLabel,
  get iqcZones() { return iqcZones; }, get iqcResultOptions() { return iqcResultOptions; },
  setIqcLocal: v => localStorage.setItem('ipb_iqc_config', v),
`, { preload: catalogSrc, capture: true });

// ── 1. IQC checklist bug fix ────────────────────────────────────────────────
r.head('Section B IQC checklist renders and survives config load');
r.ok('applyIqcConfig is declared exactly once (no modal duplicate overwriting boot)',
  (appJs.match(/function applyIqcConfig\s*\(/g) || []).length === 1 &&
  /function applyIqcConfig\(saved\)/.test(appJs),
  (appJs.match(/function applyIqcConfig[^\n]*/g) || []));
r.ok('the admin modal Save has its own function and calls it',
  /function applyIqcConfigFromModal\(\)/.test(appJs) &&
  /onclick="applyIqcConfigFromModal\(\)">Save<\/button>/.test(appJs));
r.ok('the boot shared-config applier still calls applyIqcConfig(sections[\'iqc-config\'])',
  /applyIqcConfig\(sections\['iqc-config'\]\)/.test(appJs));
r.ok('a fresh table renders all five group headers and every check row',
  (() => {
    const h = T.buildIqcRowsHTML();
    return (h.match(/class="iqc-zone-header"/g) || []).length === 5 &&
      (h.match(/class="iqc-row(?:\s|")/g) || []).length === 25 &&
      h.includes('Airframe') && h.includes('All Four Arms') &&
      h.includes('iqc-result') && h.includes('PASS');
  })(), { zones: T.iqcZonesList().length });
r.ok('A.1 All Four Arms has per-arm PASS/FAIL/NA selects and a derived overall summary',
  (() => {
    const h = T.buildIqcRowsHTML();
    const a1 = h.match(/<div class="iqc-row iqc-row-arms" data-id="A1">[\s\S]*?<\/div>\s*<\/div>/);
    return !!a1 &&
      (a1[0].match(/class="form-input iqc-arm-result"/g) || []).length === 4 &&
      ['Arm 1', 'Arm 2', 'Arm 3', 'Arm 4'].every(x => a1[0].includes(x)) &&
      a1[0].includes('data-arm="1"') && a1[0].includes('data-arm="4"') &&
      a1[0].includes('iqc-arm-summary') &&
      a1[0].includes('onIqcArmResultChange(this)');
  })(), T.buildIqcRowsHTML().slice(0, 900));
r.ok('overall arm result is FAIL if any arm fails, PASS only when all four are complete',
  (() => {
    const ok = T.iqcDeriveResultFromArms({ 1: 'PASS', 2: 'PASS', 3: 'PASS', 4: 'PASS' }, 4) === 'PASS';
    const fail = T.iqcDeriveResultFromArms({ 1: 'PASS', 2: 'FAIL', 3: 'PASS', 4: 'PASS' }, 4) === 'FAIL';
    const partial = T.iqcDeriveResultFromArms({ 1: 'PASS', 2: 'PASS', 3: '', 4: 'PASS' }, 4) === '';
    const na = T.iqcDeriveResultFromArms({ 1: 'NA', 2: 'NA', 3: 'NA', 4: 'NA' }, 4) === 'NA';
    return ok && fail && partial && na;
  })());
r.ok('D.2 is split into Drone Antennas, RC Antennas, Antenna Mount and Helical/PPK Antenna',
  (() => {
    const zs = T.iqcZonesList();
    const d2 = zs.find(z => z.id === 'D2');
    const rc = zs.find(z => z.id === 'D2b');
    const mount = zs.find(z => z.id === 'D2c');
    const ppk = zs.find(z => z.id === 'D2d');
    return d2 && d2.name === 'Drone Antennas' && d2.code === 'D.2.' &&
      rc && rc.name === 'RC Antennas' && rc.code === 'D.3.' &&
      mount && mount.name === 'Antenna Mount' && mount.code === 'D.4.' &&
      ppk && ppk.name === 'Helical/PPK Antenna' && ppk.code === 'D.5.' &&
      zs.find(z => z.id === 'D3').code === 'D.6.' &&
      zs.find(z => z.id === 'D4').code === 'D.7.' &&
      zs.find(z => z.id === 'D5a').code === 'D.8.' &&
      zs.find(z => z.id === 'D5b').code === 'D.9.' &&
      zs.find(z => z.id === 'D5b').name === 'Payload';
  })(), T.iqcZonesList().filter(z => /^D/.test(z.id || '')).map(z => [z.id, z.code, z.name]));
r.ok('D.5 ODS asks how many ODS are on the drone and hosts dynamic per-ODS items',
  (() => {
    const z = T.iqcZonesList().find(x => x.id === 'D5a');
    const h = T.buildIqcRowsHTML();
    const row = h.match(/<div class="iqc-row iqc-row-counted" data-id="D5a"[\s\S]*?<\/div>\s*<\/div>/);
    return z && T.iqcZoneCountedLabel(z) === 'ODS' && !!row &&
      JSON.stringify(z.itemOptions) === JSON.stringify(['FRONT', 'BACK', 'LEFT', 'RIGHT', 'BOTTOM']) &&
      /data-count-options="FRONT\|BACK\|LEFT\|RIGHT\|BOTTOM"/.test(row[0]) &&
      /iqc-count-select/.test(row[0]) &&
      /How many ODS are on this drone\?/.test(row[0]) &&
      /onIqcCountChange\(this\)/.test(row[0]) &&
      /<option value="0">0<\/option>/.test(row[0]) &&
      /<option value="8">8<\/option>/.test(row[0]) &&
      /iqc-count-items/.test(row[0]) &&
      /iqc-count-summary/.test(row[0]) &&
      /Then choose the position and result for each ODS\./.test(row[0]);
  })(), T.buildIqcRowsHTML().match(/<div class="iqc-row iqc-row-counted"[\s\S]{0,900}/));
r.ok('each selected ODS has a position select (FRONT/BACK/LEFT/RIGHT/BOTTOM) beside its result',
  /class="form-input iqc-count-item-position"/.test(appJs) &&
  /positions\.map\(p =>/.test(appJs) &&
  /const positions = iqcCountItemOptionsForRow\(row\);/.test(appJs) &&
  /position: pos \? pos\.value \|\| '' : ''/.test(appJs) &&
  /const valPosition = rec && typeof rec === 'object' \? \(rec\.position \|\| ''\) : '';/.test(appJs) &&
  /itemOptions/.test(appJs));
r.ok('per-ODS overall result reflects every selected ODS item, with 0 ODS treated as NA',
  (() => {
    const passTwo = T.iqcDeriveCountedResult(2, { 1: { result: 'PASS' }, 2: { result: 'PASS' } }) === 'PASS';
    const failOne = T.iqcDeriveCountedResult(2, { 1: { result: 'PASS' }, 2: { result: 'FAIL' } }) === 'FAIL';
    const partial = T.iqcDeriveCountedResult(2, { 1: { result: 'PASS' }, 2: { result: '' } }) === '';
    const none = T.iqcDeriveCountedResult(0, {}) === 'NA';
    const allNa = T.iqcDeriveCountedResult(2, { 1: { result: 'NA' }, 2: { result: 'NA' } }) === 'NA';
    return passTwo && failOne && partial && none && allNa;
  })());
r.ok('ODS count/items are collected, restored, re-rendered and validated per item',
  /cell\.count = countInfo\.count;/.test(appJs) &&
  /renderIqcCountItems\(row, \{ items: cell\.countItems \|\| \{\} \}\);/.test(appJs) &&
  /cell\.count = countInfo\.count;[\s\S]{0,160}cell\.items = countInfo\.count > 0 \? countInfo\.items : \{\};/.test(appJs) &&
  /renderIqcCountItems\(row, \{ items: \(cell\.items && typeof cell\.items === 'object'\) \? cell\.items : \{\} \}\);/.test(appJs) &&
  /for \(let i = 1; i <= n; i\+\+\) \{[\s\S]{0,140}each selected ODS|for \(let i = 1; i <= n; i\+\+\) \{/.test(appJs));
r.ok('the checklist area tells the inspector to attach photos with the camera option below',
  /iqc-photo-hint/.test(T.buildField({ id: 'c_iqcTable', label: 'Visual inspection checklist', type: 'iqcTable' }, 'IR1', 'sec-c')) &&
  /Capture photo/.test(T.buildField({ id: 'c_iqcTable', label: 'Visual inspection checklist', type: 'iqcTable' }, 'IR1', 'sec-c')) &&
  /Inspection photos section below/.test(T.buildField({ id: 'c_iqcTable', label: 'Visual inspection checklist', type: 'iqcTable' }, 'IR1', 'sec-c')));
r.ok('an empty saved config never wipes the checklist (falls back to shipped defaults)',
  (() => {
    T.applyIqcConfig({ zones: [] });
    return T.iqcZones.length === 30 && T.buildIqcRowsHTML().includes('Airframe') &&
      T.buildIqcRowsHTML().includes('All Four Arms');
  })(), { zones: T.iqcZones.length });
r.ok('an invalid local cache with zones:[] is ignored too',
  (() => {
    T.setIqcLocal(JSON.stringify({ zones: [] }));
    T.loadIqcConfig();
    return T.iqcZones.length === 30 && T.buildIqcRowsHTML().includes('Propulsion');
  })(), { zones: T.iqcZones.length });
r.ok('a valid custom config still applies normally',
  (() => {
    T.applyIqcConfig({ zones: [{ id: 'X1', code: 'X.1.', name: 'Custom check', checks: 'Inspect' }], resultOptions: ['OK', 'NOK'] });
    const h = T.buildIqcRowsHTML();
    return T.iqcZones.length === 1 && h.includes('Custom check') && h.includes('>OK<') && h.includes('>NOK<');
  })(), { zones: T.iqcZones });
r.ok('blank rows in a config are dropped and an all-blank config restores defaults',
  (() => {
    T.applyIqcConfig({ zones: [{ id: '', code: '', name: '', checks: '' }] });
    return T.iqcZones.length === 30;
  })(), { zones: T.iqcZones.length });
r.ok('IQC save/load and validation carry the per-arm map and require every arm',
  /cell\.arms\s*=\s*armInfo\.arms/.test(appJs) &&
  /armEls\.forEach\(el => \{\s*if \(el\.dataset\.arm\) el\.value = arms\[el\.dataset\.arm\] \|\| '';/.test(appJs) &&
  /for \(let i = 1; i <= armCount; i\+\+\) \{\s*if \(!String\(arms\[String\(i\)\] \|\| ''\)\.trim\(\)\) return true;/.test(appJs) &&
  /Every IQC zone needs PASS, FAIL or NA \(each arm of A\.1 and each selected ODS item needs its position and result\)/.test(appJs));
r.ok('an older saved IQC config migrates D.2 Antennas and gains the new rows once',
  (() => {
    T.applyIqcConfig({ zones: [
      { id: 'A', code: 'A', name: 'Airframe', header: true },
      { id: 'A1', code: 'A.1.', name: 'All Four Arms', checks: 'Cracks' },
      { id: 'D', code: 'D', name: 'Avionics And Sensors', header: true },
      { id: 'D1', code: 'D.1.', name: 'GPS', checks: 'Damage, Scratch' },
      { id: 'D2', code: 'D.2.', name: 'Antennas', checks: 'Missing, Damage, Scratch' },
      { id: 'D3', code: 'D.3.', name: 'Dampeners', checks: 'Damage, Scratch' },
      { id: 'D4', code: 'D.4.', name: 'Radio Controller', checks: 'Damage, Scratch' },
      { id: 'D5a', code: 'D.5.', name: 'ODS', checks: 'Damage, Scratch' },
      { id: 'D5b', code: 'D.5.', name: 'Sensor/Payload', checks: 'Damage, Scratch' },
      { id: 'D5I', code: 'D.5.I', name: '', editable: true },
      { id: 'E', code: 'E', name: 'Accessories', header: true },
      { id: 'E4', code: 'E.4', name: '', editable: true },
      { id: 'E5', code: 'E.5.', name: '', editable: true },
    ] });
    const zs = T.iqcZones;
    const ids = zs.map(z => z.id);
    return ids.filter(x => x === 'D2b').length === 1 && ids.filter(x => x === 'D2c').length === 1 &&
      ids.filter(x => x === 'D2d').length === 1 && ids.filter(x => x === 'E5').length === 0 &&
      zs.find(z => z.id === 'D2').name === 'Drone Antennas' &&
      zs.find(z => z.id === 'D2b').name === 'RC Antennas' &&
      zs.find(z => z.id === 'D2c').name === 'Antenna Mount' &&
      zs.find(z => z.id === 'D2d').name === 'Helical/PPK Antenna' &&
      zs.find(z => z.id === 'D3').code === 'D.6.' &&
      zs.find(z => z.id === 'D5b').code === 'D.9.' &&
      zs.find(z => z.id === 'D5b').name === 'Payload' &&
      zs.find(z => z.id === 'D5a').counted === 'ODS' &&
      zs.find(z => z.id === 'E4').photoRequired === true &&
      zs.find(z => z.id === 'A1').arms === 4;
  })(), { zones: T.iqcZones });
r.ok('E keeps one blank row (E.4) with a mandatory camera/photo control and an Add item button',
  (() => {
    const zs = T.iqcZonesList();
    const eEditable = zs.filter(z => /^E\d+$/.test(z.id) && z.editable);
    const h = T.buildIqcRowsHTML();
    const row = h.match(/<div class="iqc-row iqc-row-custom" data-id="E4"[\s\S]*?<\/div>\s*<\/div>/);
    return eEditable.length === 1 && eEditable[0].id === 'E4' &&
      eEditable[0].photoRequired === true && !!row &&
      /iqc-row-photo-panel/.test(row[0]) &&
      /captureEvidenceImage\('c_iqcTable_photo_E4'\)/.test(row[0]) &&
      /capture="environment"/.test(row[0]) &&
      /Photo is mandatory/.test(row[0]) &&
      /Checks to perform \(optional\)/.test(row[0]) &&
      /iqc-add-row-btn/.test(h) && /onclick="addIqcCustomRow\(this\)"/.test(h) &&
      /\+ Add another item/.test(h);
  })(), { editableE: T.iqcZonesList().filter(z => /^E\d+$/.test(z.id) && z.editable) });
r.ok('E custom rows validate photo + name + result, while checks and remarks stay optional',
  /A photo is mandatory for each custom accessory item - use the Capture photo button on:/.test(appJs) &&
  /Custom accessory rows need an item name and PASS, FAIL or NA result \(checks and remarks are optional\):/.test(appJs) &&
  !/checks.*mandatory/i.test(appJs.match(/Custom accessory rows need[\s\S]{0,200}/)[0] || '') &&
  /function addIqcCustomRow\(btn\)/.test(appJs) &&
  /function removeIqcCustomRow\(btn\)/.test(appJs) &&
  /function ensureIqcCustomRow\(wrapper, zoneId\)/.test(appJs));
r.ok('custom accessory photos ride the IQC cell, upload, offline storage and link refresh',
  /const photoKey = iqcRowPhotoKey\(zoneId\);/.test(appJs) &&
  /fileFields\.push\(\{ id: photoKey, files: pendingPhotos \}\)/.test(appJs) &&
  /\/\^c_iqcTable_photo_\/\.test\(fid\)/.test(appJs) &&
  /const iqcPhotoFields = sectionId === 'sec-c'/.test(appJs) &&
  /cell\.photos/.test(appJs) &&
  /savedEvidenceEntries\(sectionId, photoKey, cell\.photos, isDraft\)/.test(appJs));

// ── 2. Inventory catalog wiring and data ────────────────────────────────────
r.head('Inventory catalog is wired, precached and sane');
r.ok('index.html loads inventory-catalog.js before app.js',
  /<script src="inventory-catalog\.js"><\/script>/.test(html) &&
  html.indexOf('<script src="inventory-catalog.js">') < html.indexOf('<script src="app.js">'));
r.ok('sw.js precaches it, deploy serves it, and the raw xlsx is not shipped',
  /'\.\/inventory-catalog\.js'/.test(swJs) &&
  /^\s*'inventory-catalog\.js',\s*$/m.test(deployJs) &&
  !/Product Price and Inventory/i.test(deployJs) &&
  !/Product Price and Inventory/i.test(swJs));
r.ok('the catalog is a classic script with 2,446 unique items',
  Array.isArray(CATALOG) && CATALOG.length === 2446 &&
  new Set(CATALOG.map(x => x[0])).size === CATALOG.length,
  Array.isArray(CATALOG) ? CATALOG.length : typeof CATALOG);
r.ok('every item has an ID, a name, a finite non-negative cost and a UOM',
  CATALOG.every(x => Array.isArray(x) && x.length >= 4 &&
    String(x[0] || '').trim() && String(x[1] || '').trim() &&
    Number.isFinite(Number(x[2])) && Number(x[2]) >= 0 &&
    typeof x[3] === 'string'));
r.ok('footer marker is not an item and price coverage matches the updated sheet',
  !CATALOG.some(x => /^report ends$/i.test(x[0])) &&
  !CATALOG.some(x => /^last updated/i.test(x[0])) &&
  CATALOG.filter(x => Number(x[2]) > 0).length === 2213 &&
  CATALOG.filter(x => Number(x[2]) === 0).length === 233);
r.ok('sample IDs/names/costs come from the updated sheet as expected',
  (() => {
    const by = id => CATALOG.find(x => x[0] === id);
    return by('VT-001')[1] === 'Vector 001' && by('VT-001')[2] === 500000 &&
      by('TOOL0051')[1] === 'Soldering Station Soldron 938' && by('TOOL0051')[2] === 6500 &&
      by('RM-WR-1635')[2] === 67 && by('vents')[2] === 0 &&
      by('ME-TL-2390')[2] === 365 &&
      by('EL-BT-2514')[1] === 'Panasonic NCR 18650 GA NCR 18650 GA Battery' &&
      by('EL-BT-2514')[2] === 472.5 &&
      by('EX-SN-2256')[1] === 'Geomate Surveying System VA9' &&
      by('EX-SN-2256')[2] === 1050000 &&
      by('EX-CM-2528')[2] === 370 && !by('EL-SN-2256');
  })());
r.ok('app inventoryItems() resolves the same catalog through the classic global',
  T.inventoryItems().length === 2446 && T.inventoryItems()[0].idKey.length > 0);

// ── 3. Autocomplete search (either Item ID or Item Name) ────────────────────
r.head('Inventory suggestions answer both Item ID and Item Name typing');
r.ok('typing an Item ID prefix returns matching SKU rows first',
  (() => {
    const res = T.searchInventoryItems('VT-00', 5);
    return res.length === 5 && res.every(x => x.id.indexOf('VT-00') === 0);
  })());
r.ok('typing an Item Name returns the matching SKU',
  (() => {
    const res = T.searchInventoryItems('vector 001', 5);
    return res.length >= 1 && res[0].id === 'VT-001' && res[0].name === 'Vector 001';
  })());
r.ok('typing part of a name finds the product too',
  T.searchInventoryItems('Soldering Station', 5).some(x => x.id === 'TOOL0051'));
r.ok('case-insensitive SKU search works',
  T.searchInventoryItems('tool005', 5).some(x => x.id === 'TOOL0051'));
r.ok('search is capped, blank returns nothing, no match means custom item allowed',
  T.searchInventoryItems('a', 4).length <= 4 &&
  T.searchInventoryItems('   ', 12).length === 0 &&
  T.searchInventoryItems('zzz-not-in-catalog', 12).length === 0);
r.ok('exact match resolves by ID or name and returns null for a custom item',
  (T.exactInventoryItem('vt-001') || {}).id === 'VT-001' &&
  T.exactInventoryItem('vent') === null &&
  (T.exactInventoryItem('vents') || {}).id === 'vents' &&
  (T.exactInventoryItem('vector 001') || {}).id === 'VT-001' &&
  T.exactInventoryItem('custom-part-xyz') === null);

// ── 4. Costing row structure, prefill and editing ────────────────────────────
r.head('Costing row carries Item ID and Item Name, with cost prefill/editing');
r.ok('buildCostRow has both Item ID and Item Name inputs (no legacy only-description box)',
  (() => {
    const h = T.buildCostRow(2);
    return h.includes('cost-item-id') && h.includes('cost-item-name') &&
      !h.includes('cost-particular') &&
      /placeholder="Type Item ID \/ SKU"/.test(h) &&
      /placeholder="Type item name"/.test(h) &&
      (h.match(/onCostItemInput\(this\)/g) || []).length === 2 &&
      (h.match(/onCostItemKeydown\(event, this\)/g) || []).length === 2;
  })(), T.buildCostRow(2));
r.ok('Unit cost is an editable number input; Total cost is the calculated read-only twin',
  (() => {
    const h = T.buildCostRow(2);
    return /class="form-input cost-rate"[^>]*oninput="onCostRateInput\(this\)"/.test(h) &&
      !/class="form-input cost-rate"[^>]*readonly/.test(h) &&
      /class="form-input cost-cost" readonly/.test(h) &&
      /class="form-input cost-qty"[^>]*oninput="recalcCostRow\(this\)"/.test(h);
  })());
r.ok('costTable field header lists Item ID, Item Name, Qty, Unit cost, Total cost, Remark in order',
  (() => {
    const h = T.buildField({ id: 'd_repairTable', type: 'costTable' }, 'IR1', 'sec-cost');
    const names = ['Item ID', 'Item Name', 'Qty', 'Unit cost', 'Total cost', 'Remark'];
    const at = names.map(n => h.indexOf('>' + n + '<'));
    return at.every(i => i > 0) && at.every((v, i) => i === 0 || v > at[i - 1]) &&
      (h.match(/class="cost-table-row"/g) || []).length === 3 &&
      /cost-table-hint/.test(h) && /Inventory suggestions/.test(h) && /custom item/.test(h);
  })());
r.ok('suggestion popover is body-fixed and styled so the table wrapper cannot clip it',
  /\.cost-suggest-list\s*\{[^}]*position:\s*fixed/.test(componentsCss) &&
  /\.cost-suggest-list\[data-open="1"\]\s*\{\s*display:\s*block/.test(componentsCss) &&
  /\.cost-suggest-item/.test(componentsCss));
r.ok('picking an inventory item fills ID/Name and prefills cost + computed total',
  (() => {
    const row = fakeCostRow();
    row.fields['.cost-qty'].value = '2';
    T.applyInventoryItemToCostRow(row, T.exactInventoryItem('VT-001'));
    return row.fields['.cost-item-id'].value === 'VT-001' &&
      row.fields['.cost-item-name'].value === 'Vector 001' &&
      row.fields['.cost-rate'].value === '500000' &&
      row.fields['.cost-cost'].value === '1000000.00' &&
      row.fields['.cost-rate'].dataset.autofilled === '1';
  })());
r.ok('the prefilled unit cost remains manually editable and recalculates',
  (() => {
    const row = fakeCostRow();
    row.fields['.cost-qty'].value = '2';
    T.applyInventoryItemToCostRow(row, T.exactInventoryItem('VT-001'));
    row.fields['.cost-rate'].value = '250000';
    T.onCostRateInput(row.fields['.cost-rate']);
    return row.fields['.cost-cost'].value === '500000.00' &&
      row.fields['.cost-rate'].dataset.autofilled === '';
  })());
r.ok('a no-price match leaves a manual cost alone, and does not invent a cost',
  (() => {
    const row = fakeCostRow();
    row.fields['.cost-qty'].value = '1';
    row.fields['.cost-rate'].value = '1234';
    T.onCostRateInput(row.fields['.cost-rate']);
    T.applyInventoryItemToCostRow(row, T.exactInventoryItem('vents'));
    return row.fields['.cost-item-id'].value === 'vents' &&
      row.fields['.cost-rate'].value === '1234' &&
      row.fields['.cost-cost'].value === '1234.00';
  })());
r.ok('an auto-filled cost is cleared if a price-less item replaces it',
  (() => {
    const row = fakeCostRow();
    row.fields['.cost-qty'].value = '1';
    T.applyInventoryItemToCostRow(row, T.exactInventoryItem('VT-001'));
    T.applyInventoryItemToCostRow(row, T.exactInventoryItem('vents'));
    return row.fields['.cost-rate'].value === '' && row.fields['.cost-cost'].value === '0.00';
  })());
r.ok('saved row data now stores itemId/itemName while exports keep old particular fallback',
  (() => {
    const table = T.EXPORT_TABLES.costTable;
    const newer = table.rows([{ itemId: 'VT-001', itemName: 'Vector 001', qty: '1', rate: '10', cost: '10', remark: 'r' }])[0];
    const legacy = table.rows([{ particular: 'Old description', qty: '1', rate: '10', cost: '10', remark: 'r' }])[0];
    return table.columns.join('|') === 'Item ID|Item Name|Qty|Unit cost|Total cost|Remark' &&
      newer.join('|') === 'VT-001|Vector 001|1|10|10|r' &&
      legacy.join('|') === '|Old description|1|10|10|r';
  })());

// ── 5. Section footer: status + four action buttons ─────────────────────────
r.head('Section A inward particulars use the Inventory item master, with Item ID and Qty/Remark columns');
r.ok('inward table header lists Particulars, Item ID, Qty, Remark in order and drops the old Model column',
  (() => {
    const h = T.buildField({ id: 'b_inwardTable', type: 'inwardTable' }, 'IR1', 'sec-b');
    const names = ['Particulars', 'Item ID', 'Qty', 'Remark'];
    const at = names.map(n => h.indexOf('>' + n + '<'));
    return at.every(i => i > 0) && at.every((v, i) => i === 0 || v > at[i - 1]) &&
      !/Model \/ Value/.test(h) && !/inward-model/.test(h) &&
      !/Manage Dropdown Options/.test(h) &&
      (h.match(/class="inward-row"/g) || []).length === 1 &&
      /\+ Add Row/.test(h) && /onclick="addInwardRow\(this\)"/.test(h) &&
      /Inventory suggestions/.test(h);
  })(), T.buildField({ id: 'b_inwardTable', type: 'inwardTable' }, 'IR1', 'sec-b').slice(0, 1200));
r.ok('an inward row has searchable Particulars and Item ID inputs, Qty, Remark and remove',
  (() => {
    const h = T.buildInwardRowHTML(3);
    return h.includes('inward-item-name') && h.includes('inward-item-id') &&
      /class="form-input inward-item-name"/.test(h) &&
      /class="form-input inward-item-id"/.test(h) &&
      /class="form-input inward-qty"/.test(h) &&
      /class="form-input inward-remark"/.test(h) &&
      /oninput="onInwardItemInput\(this\)"/.test(h) &&
      /onclick="removeInwardRow\(this\)"/.test(h) &&
      /value="3"/.test(h);
  })(), T.buildInwardRowHTML(3).slice(0, 1100));
r.ok('picking an Inventory item fills both Item Name and Item ID and clears the legacy model',
  (() => {
    const row = fakeInwardRow();
    row.dataset.legacyModel = 'Old Model';
    T.applyInventoryItemToInwardRow(row, T.exactInventoryItem('VT-001'));
    return row.fields['.inward-item-name'].value === 'Vector 001' &&
      row.fields['.inward-item-id'].value === 'VT-001' &&
      row.dataset.legacyModel === '' &&
      row.removedLegacy === true;
  })());
r.ok('normalizeInwardRows reads the new array and migrates the legacy keyed object without loss',
  (() => {
    const modern = T.normalizeInwardRows([
      { itemId: 'VT-001', itemName: 'Vector 001', qty: '2', remark: 'ok' },
      { itemId: '', itemName: '', qty: '', remark: '' },
    ]);
    const legacy = T.normalizeInwardRows({
      'Air Vehicle': { model: 'Sigma 25 Geo (S25G)', qty: '1', remark: 'arrived' },
    });
    return modern.length === 1 && modern[0].itemId === 'VT-001' &&
      modern[0].itemName === 'Vector 001' && modern[0].qty === '2' &&
      legacy.length === 1 && legacy[0].itemName === 'Air Vehicle' &&
      legacy[0].model === 'Sigma 25 Geo (S25G)' && legacy[0].qty === '1' &&
      legacy[0].remark === 'arrived' &&
      T.normalizeInwardRows(null).length === 0 &&
      T.normalizeInwardRows('nonsense').length === 0;
  })());
r.ok('a legacy inward row still renders its old Particular and Model answer',
  (() => {
    const h = T.buildInwardRowHTML(1, T.normalizeInwardRows({
      'Air Vehicle': { model: 'Sigma 25 Geo (S25G)', qty: '1', remark: 'arrived' },
    })[0]);
    return h.includes('value="Air Vehicle"') &&
      h.includes('value="1"') && h.includes('value="arrived"') &&
      h.includes('data-legacy-model="Sigma 25 Geo (S25G)"') &&
      h.includes('Model: Sigma 25 Geo (S25G)');
  })());
r.ok('inward rows are saved as an array and section validation checks entered rows only',
  /fieldValues\[field\.id\] = rows;/.test(appJs) &&
  /normalizeInwardRows\(fieldValues\.b_inwardTable \|\| \{\}\)/.test(appJs) &&
  /Inward rows still need an item selected/.test(appJs) &&
  /Inward rows need a quantity \(or DID NOT COME\)/.test(appJs) &&
  /body\.innerHTML = rows\.length/.test(appJs));

r.head('Status + four actions are centred, wrap cleanly, and alternate yellow/black');
r.ok('every section footer wraps its close row and export row together',
  (() => {
    const footers = html.match(/<div class="sec-footer">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/g) || [];
    return (html.match(/class="sec-footer"/g) || []).length === 7 &&
      (html.match(/class="sec-close-row"/g) || []).length === 7 &&
      (html.match(/class="sec-export-row"/g) || []).length === 7 &&
      footers.length === 7;
  })(), (html.match(/class="sec-footer"/g) || []).length);
r.ok('the footer exposes all four buttons with explicit role classes',
  (html.match(/class="btn btn-close-section"/g) || []).length === 7 &&
  (html.match(/class="btn btn-secondary sec-download-btn"/g) || []).length === 7 &&
  (html.match(/class="btn btn-secondary sec-share-btn"/g) || []).length === 7 &&
  (appJs.match(/naBtn\.className = 'btn btn-na-section'/g) || []).length === 1);
r.ok('views.css lays the footer out as one centred flex group with the status on its own centred line',
  /\.sec-footer\s*\{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;[^}]*justify-content:\s*center;/.test(viewsCss) &&
  /\.sec-footer \.autosave-note\s*\{[^}]*flex:\s*0 0 100%;[^}]*order:\s*0;[^}]*text-align:\s*center;/.test(viewsCss) &&
  /\.sec-footer \.sec-close-row,\s*\.sec-footer \.sec-export-row\s*\{\s*display:\s*contents;/.test(viewsCss));
r.ok('the four buttons share one width:auto ruleset and desktop order is NA, complete, download, share',
  /\.sec-footer \.btn\s*\{[^}]*flex:\s*0 0 auto;[^}]*width:\s*auto;/.test(viewsCss) &&
  /\.sec-footer \.btn-na-section\s*\{\s*order:\s*1;/.test(viewsCss) &&
  /\.sec-footer \.btn-close-section\s*\{\s*order:\s*2;/.test(viewsCss) &&
  /\.sec-footer \.sec-download-btn\s*\{\s*order:\s*3;/.test(viewsCss) &&
  /\.sec-footer \.sec-share-btn\s*\{\s*order:\s*4;/.test(viewsCss));
r.ok('desktop colours are yellow-black-yellow-black across the four roles',
  /#detail-view \.sec-footer \.btn-na-section,\s*#detail-view \.sec-footer \.sec-download-btn\s*\{[^}]*background:\s*var\(--accent-bar\)/.test(industrialCss) &&
  /#detail-view \.sec-footer \.btn-close-section,\s*#detail-view \.sec-footer \.sec-share-btn\s*\{[^}]*background:\s*var\(--surface-gray-10\)/.test(industrialCss));
r.ok('phone layout is a centred 2 x 2 grid under the status with rows NA+complete / download+share',
  /@media \(max-width: 639px\) \{[\s\S]*?#detail-view \.sec-footer \{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\)/.test(industrialCss) &&
  /#detail-view \.sec-footer \.autosave-note \{[^}]*grid-column:\s*1 \/ -1;[^}]*text-align:\s*center;/.test(industrialCss) &&
  /#detail-view \.sec-footer \.btn-na-section \{ grid-column:\s*1; grid-row:\s*2; \}/.test(industrialCss) &&
  /#detail-view \.sec-footer \.btn-close-section \{ grid-column:\s*2; grid-row:\s*2; \}/.test(industrialCss) &&
  /#detail-view \.sec-footer \.sec-download-btn \{ grid-column:\s*1; grid-row:\s*3; \}/.test(industrialCss) &&
  /#detail-view \.sec-footer \.sec-share-btn \{ grid-column:\s*2; grid-row:\s*3; \}/.test(industrialCss));
r.ok('on phones Download is neutral/black and Download-and-share is yellow (checkerboard with NA/complete)',
  /@media \(max-width: 639px\) \{[\s\S]*?#detail-view \.sec-footer \.sec-download-btn,[\s\S]*?background:\s*var\(--surface-gray-10\)[\s\S]*?#detail-view \.sec-footer \.sec-share-btn,[\s\S]*?background:\s*var\(--accent-bar\)/.test(industrialCss));
r.ok('long phone labels can wrap inside their button instead of overflowing',
  /@media \(max-width: 639px\) \{[\s\S]*?\.sec-footer \.btn \{ white-space: normal; \}/.test(viewsCss));

r.finish();

// A minimal inward-row stand-in for applyInventoryItemToInwardRow.
function fakeInwardRow() {
  const row = {
    dataset: {},
    fields: {},
    removedLegacy: false,
    querySelector(sel) { return this.fields[sel] || null; },
    closest() { return null; },
  };
  for (const cls of ['.inward-item-name', '.inward-item-id']) {
    row.fields[cls] = { value: '' };
  }
  row.fields['.inward-legacy-model'] = { remove() { row.removedLegacy = true; } };
  return row;
}

// A minimal cost-row stand-in for applyInventoryItemToCostRow / recalcCostRow.
function fakeCostRow() {
  const wrap = { id: 'd_repairTable', querySelectorAll: () => [], querySelector: () => null };
  const row = {
    fields: {},
    querySelector(sel) { return this.fields[sel] || null; },
    closest(sel) {
      if (sel === '.cost-table-row') return row;
      if (sel === '.section-content') return null;
      if (sel === '.cost-table-wrapper') return wrap;
      return null;
    },
  };
  for (const cls of ['.cost-item-id', '.cost-item-name', '.cost-qty', '.cost-rate', '.cost-cost', '.cost-remark']) {
    row.fields[cls] = { value: '', dataset: {}, closest: s => row.closest(s) };
  }
  return row;
}
