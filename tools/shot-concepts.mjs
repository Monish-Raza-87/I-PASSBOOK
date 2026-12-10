// One-off: screenshot the landing concepts at a real phone width (the
// `--window-size` clamp makes a 390px window lay out at ~500px, which is why
// the first mobile shots looked cut).
//
//   node tools/shot-concepts.mjs

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];
const CHROME = CHROME_CANDIDATES.find(p => { try { return p && fs.existsSync(p); } catch { return false; } });
if (!CHROME) { console.error('no Chrome'); process.exit(2); }

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = process.env.TEMP || os.tmpdir();
const PORT = 9600 + Math.floor(Math.random() * 200);
const PROFILE = path.join(OUT, 'concept-shots-' + PORT);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const getJson = p => new Promise((res, rej) => {
  http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
    let d = ''; r.on('data', c => d += c); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--hide-scrollbars', '--force-device-scale-factor=1',
  '--user-data-dir=' + PROFILE,
  'about:blank',
], { stdio: 'ignore' });

let ws, seq = 0;
const pending = new Map();
const send = (method, params) => new Promise(res => {
  const id = ++seq; pending.set(id, res);
  ws.send(JSON.stringify({ id, method, params }));
});
const cdp = (method, params) => Promise.race([
  send(method, params), new Promise(res => setTimeout(() => res({ __timeout: method }), 15000)),
]);

async function main() {
  let tab;
  for (let i = 0; i < 60 && !tab; i++) {
    try { tab = (await getJson('/json')).find(t => t.type === 'page'); } catch { /* wait */ }
    if (!tab) await sleep(250);
  }
  if (!tab) throw new Error('Chrome never opened a target');
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', e => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await cdp('Page.enable');
  await cdp('Runtime.enable');

  const pages = [
    ['a', 'landing-concept-a.html'],
    ['b', 'landing-concept-b.html'],
    ['c', 'landing-concept-c.html'],
    ['clean', 'landing-background-options.html'],
  ];
  for (const [name, file] of pages) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const url = pathToFileURL(path.join(ROOT, 'docs', file)).href + '?open=employee';
    await cdp('Page.navigate', { url });
    await sleep(1200);
    const cap = await cdp('Page.captureScreenshot', { format: 'png' });
    const data = cap && cap.result && cap.result.data;
    if (data) {
      const out = path.join(OUT, `concept-${name}-390.png`);
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      console.log(out);
    }
  }

  // Desktop height check: the clean options page must not scroll.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  const clean = pathToFileURL(path.join(ROOT, 'docs', 'landing-background-options.html')).href + '?open=employee&bg=grid';
  await cdp('Page.navigate', { url: clean });
  await sleep(1200);
  const m = await cdp('Runtime.evaluate', {
    expression: 'JSON.stringify({scroll: document.documentElement.scrollHeight, inner: innerHeight})',
    returnByValue: true
  });
  console.log('clean desktop metrics: ' + (m && m.result && m.result.result && m.result.result.value));
}

main().catch(e => { console.error(e.message || e); process.exitCode = 1; }).finally(() => {
  try { ws && ws.close(); } catch { /* ignore */ }
  chrome.kill();
  try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* ignore */ }
});
