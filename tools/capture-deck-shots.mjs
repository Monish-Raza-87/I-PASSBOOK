// Capture the real app's screens for the functionality deck.
//
//   node tools/serve-local.mjs 3010        (in one terminal)
//   node tools/capture-deck-shots.mjs      (in another)
//
// It drives the dev app (?dev=1) over the DevTools Protocol, dismisses the
// Quick-unlock offer, opens the real routes/tabs/modals, and writes PNGs to
// docs/shots/. No node_modules; same approach as render-check.mjs.
//
// These are SCREENSHOTS OF THE DEMO DATA. They are documentation, not a fixture:
// the deck uses them as the "show this" visual, and the live app is still the
// source of truth when the presenter demos.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const CHROME = CHROME_CANDIDATES.find(p => { try { return p && fs.existsSync(p); } catch { return false; } });
if (!CHROME) { console.error('capture-deck-shots: no Chrome found'); process.exit(2); }

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.APP_URL || 'http://localhost:3010/';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PORT = 9700 + Math.floor(Math.random() * 300);
const PROFILE = path.join(process.env.TEMP || os.tmpdir(), 'deck-shots-' + PORT);

const getJson = p => new Promise((res, rej) => {
  http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
    let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--hide-scrollbars', '--force-device-scale-factor=1',
  '--window-size=1280,720',
  '--user-data-dir=' + PROFILE,
  'about:blank',
], { stdio: 'ignore' });

let ws, seq = 0;
const pending = new Map();
const send = (method, params) => new Promise(res => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const withTimeout = (p, ms, what) => Promise.race([
  p, new Promise(res => setTimeout(() => res({ __timeout: what }), ms)),
]);
const cdp = (method, params) => withTimeout(send(method, params), 20000, method + ' never came back');

async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r && r.__timeout) throw new Error(r.__timeout);
  return r && r.result && r.result.result ? r.result.result.value : undefined;
}

async function waitFor(expression, ms = 12000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { if (await evaluate(expression)) return true; } catch { /* retry */ }
    await sleep(300);
  }
  return false;
}

async function goto(url) {
  // A hash change is a same-document navigation: modals from the previous shot
  // stay open. Force a fresh document, then wait for the app to settle.
  await cdp('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  await cdp('Page.navigate', { url });
  await sleep(2200);
  await evaluate("(function(){var q=document.getElementById('quick-offer-later'); if(q) q.click();})()");
  await sleep(450);
}

// Fill real fields so the screenshot shows the element with information in it,
// not a blank form. The values are demo data; nothing is saved (the dev app has
// no backend), and the live app remains the source of truth.
async function openModal(buttonId, modalId) {
  for (let k = 0; k < 3; k++) {
    await evaluate("(function(){var q=document.getElementById('quick-offer-later'); if(q) q.click();})()");
    await sleep(250);
    await evaluate(`(function(){var b=document.getElementById('${buttonId}'); if(b) b.click();})()`);
    await sleep(700);
    if (await evaluate(`!!document.getElementById('${modalId}')`)) return true;
    await sleep(600);
  }
  return false;
}

async function fill(pairs) {
  const expr = `(function(){
    var vals = ${JSON.stringify(pairs)};
    function fire(el){
      try { el.dispatchEvent(new Event('input', {bubbles:true})); } catch(e){}
      try { el.dispatchEvent(new Event('change', {bubbles:true})); } catch(e){}
    }
    Object.keys(vals).forEach(function(id){
      var el = document.getElementById(id);
      if (!el) return;
      var v = vals[id];
      if (el.tagName === 'SELECT') {
        var opt = Array.prototype.slice.call(el.options).filter(function(o){
          return o.textContent.trim().toLowerCase().indexOf(String(v).toLowerCase()) === 0;
        })[0];
        if (opt) el.value = opt.value;
      } else if (el.type === 'checkbox') {
        el.checked = !!v;
      } else {
        el.value = v;
      }
      fire(el);
    });
  })()`;
  await evaluate(expr);
  await sleep(250);
}

async function shot(name) {
  // The Quick-unlock offer is a first-run prompt, not part of the screen under
  // discussion. Dismiss it again (it can arrive after the first dismiss) and hide
  // the dev-only sync strip so the screenshot shows the element, not the harness.
  // Let the autosave debounce fire (and be refused by the dev backend) before
  // hiding its toast, so the capture is not taken mid-message.
  await sleep(1200);
  await evaluate("(function(){var q=document.getElementById('quick-offer-later'); if(q) q.click();})()");
  await sleep(250);
  await evaluate("(function(){var t=document.getElementById('toast'); if(t) t.style.display='none';" +
                 "var s=document.getElementById('sync-status'); if(s) s.style.display='none';" +
                 "var d=document.getElementById('draft-banner'); if(d) d.style.display='none';" +
                 "var n=document.querySelector('.insights-demo'); if(n) n.style.display='none';})()");
  const cap = await cdp('Page.captureScreenshot', { format: 'png' });
  const data = cap && cap.result && cap.result.data;
  if (!data) { console.log('  skip ' + name + ' (no image)' + (cap && cap.__timeout ? ': ' + cap.__timeout : '')); return; }
  const file = path.join(OUT, name + '.png');
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  console.log('  wrote ' + path.relative(ROOT, file));
}

async function main() {
  let tab;
  for (let i = 0; i < 80 && !tab; i++) {
    try { tab = (await getJson('/json')).find(t => t.type === 'page'); } catch { /* wait */ }
    if (!tab) await sleep(250);
  }
  if (!tab) throw new Error('Chrome never opened a debugging target');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  // The first-run Quick-unlock offer and the dev-only sync strip are harness
  // state, not the screen under discussion. Suppress both before any app script.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
    try { localStorage.setItem('ipb_unlock_offer_until:dev@indrones.com', String(Date.now() + 30*864e5)); } catch (e) {}
    try {
      var st = document.createElement('style');
      st.textContent = '#sync-status{display:none!important}';
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  ` });

  // Landing / sign-in
  await goto(BASE.replace(/\/?$/, '/'));
  await shot('signin');

  // IR list
  await goto(BASE + '?dev=1#/tickets');
  await waitFor("document.querySelectorAll('.ir-card').length > 0");
  await shot('list');

  // The ticket — Report, then every section
  await goto(BASE + '?dev=1#/tickets/IR409');

  // Overview expanded
  await evaluate("(function(){var b=document.getElementById('overview-toggle'); if(b) b.click();})()");
  await sleep(500);
  await shot('overview');
  await evaluate("(function(){var b=document.getElementById('overview-toggle'); if(b) b.click();})()");
  await sleep(300);

  await evaluate("(document.querySelector('.tab[data-section=\"sec-intake\"]')||{}).click && document.querySelector('.tab[data-section=\"sec-intake\"]').click()");
  await sleep(350);
  await shot('ticket-report');

  const tabs = [
    ['section-a', 'sec-b', { b_inwardDate: '2025-10-01', b_inwardBy: 'Ravi Singh', b_stNo: 'ST-2025-1042',
      b_remarks: 'Unit received with a cracked right-front arm; box and foam intact. Battery and RC present.' }],
    ['section-b', 'sec-c', { c_iqcDate: '2025-10-02', c_iqcBy: 'Adhik Nair',
      c_remarks: 'Right-front arm cracked at the motor mount; no electronic damage found.' }],
    ['section-c', 'sec-d', { d_analysisBy: 'Monish Raza', d_analysisDate: '2025-10-03',
      d_investigation: 'Impact damage to the right-front arm and motor mount after an uncommanded descent.',
      d_rootCause: 'Hard landing / prop strike on the right-front arm.',
      d_correctiveAction: 'Replace the right-front arm and motor mount; re-run bench and flight tests.',
      d_preventiveAction: 'Add an arm and mount inspection to the pre-flight checklist.',
      d_warrantyQualified: 'No' }],
    ['section-d', 'sec-cost', { d_leadTime: '7–10 working days', d_goAhead: 'Yes' }],
    ['section-e', 'sec-e', { e_prodRemarks: 'Right-front arm replaced; motor mount re-torqued; test hover passed.' }],
    ['section-f', 'sec-f', { f_qcRemarks: 'Bench QC passed. Flight test passed; logs and post-processing checked.',
      g_dataCheckRemarks: 'Flight log and post-processing data verified.' }],
    ['section-g', 'sec-g', { h_pdiDate: '2025-10-10', h_pdiBy: 'Ganesh Suryavanshi',
      h_pdiRemarks: 'PDI passed; unit cleaned and packed.', h_pdiResult: 'Pass',
      i_dispatchDate: '2025-10-11', i_dispatchBy: 'Tushar Kadam',
      i_courier: 'Blue Dart', i_awbNo: 'BD-78451290', i_stNo: 'ST-2025-1088' }],
  ];
  for (const [name, id, vals] of tabs) {
    await evaluate(`(function(){var t=document.querySelector('.tab[data-section="${id}"]'); if(t) t.click();})()`);
    await sleep(400);
    await fill(vals);
    await shot(name);
  }

  // The section's export row (bottom of Section C)
  await evaluate("(function(){var t=document.querySelector('.tab[data-section=\"sec-d\"]'); if(t) t.click();})()");
  await sleep(350);
  await fill({ d_analysisBy: 'Monish Raza', d_analysisDate: '2025-10-03',
    d_investigation: 'Impact damage to the right-front arm and motor mount after an uncommanded descent.',
    d_rootCause: 'Hard landing / prop strike on the right-front arm.',
    d_correctiveAction: 'Replace the right-front arm and motor mount; re-run bench and flight tests.',
    d_preventiveAction: 'Add an arm and mount inspection to the pre-flight checklist.',
    d_warrantyQualified: 'No' });
  await evaluate("(function(){var r=document.querySelector('.sec-export-row'); if(r) r.scrollIntoView({block:'center'});})()");
  await sleep(500);
  await shot('export');

  // Modals — reload the ticket between each so no overlay leaks into the next.
  await goto(BASE + '?dev=1#/tickets/IR409');
  await openModal('ir-triage-btn', 'triage-modal');
  await fill({ 'triage-status': 'In investigation', 'triage-priority': 'High', 'triage-category': 'CRASH' });
  await shot('allot');

  await goto(BASE + '?dev=1#/tickets/IR409');
  await openModal('ir-nudge-btn', 'nudge-modal');
  await shot('comments');

  await goto(BASE + '?dev=1#/tickets/IR409');
  await openModal('ir-history-btn', 'history-modal');
  await shot('history');

  // Routes
  await goto(BASE + '?dev=1#/insights');
  await sleep(800);
  await shot('insights');

  await goto(BASE + '?dev=1#/log');
  await sleep(800);
  await shot('log');

  await goto(BASE + '?dev=1#/setup');
  await sleep(800);
  await shot('setup');

  // Admin modal
  await goto(BASE + '?dev=1#/tickets');
  await evaluate("(document.getElementById('nav-access')||{}).click && document.getElementById('nav-access').click()");
  await sleep(800);
  await shot('access');

  // Profile photo editor
  await goto(BASE + '?dev=1#/tickets');
  await evaluate("(document.getElementById('user-avatar')||{}).click && document.getElementById('user-avatar').click()");
  await sleep(300);
  await evaluate("(document.getElementById('profile-photo-btn')||{}).click && document.getElementById('profile-photo-btn').click()");
  await sleep(600);
  await shot('photo');

  // A phone-width screen, for the PWA/mobile slide
  await cdp('Emulation.setDeviceMetricsOverride', { width: 414, height: 896, deviceScaleFactor: 1, mobile: true });
  await goto(BASE + '?dev=1#/tickets');
  await waitFor("document.querySelectorAll('.ir-card').length > 0");
  await shot('phone');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
}

main().then(() => {
  console.log('done');
}).catch(err => {
  console.error('capture-deck-shots: ' + (err && err.message || err));
  process.exitCode = 1;
}).finally(async () => {
  try { ws && ws.close(); } catch { /* ignore */ }
  chrome.kill();
  try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* ignore */ }
});
