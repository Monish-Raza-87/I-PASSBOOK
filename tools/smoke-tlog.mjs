// Smoke test for the MAVLink telemetry (.tlog) reader.
//
//   node tools/smoke-tlog.mjs
//
// No real tlog is committed: it is customer data, and the reader's contract is
// the FRAME LAYOUT, not a particular flight. These cases build valid MAVLink v1
// and v2 frames (CRC bytes are placeholders because the reader deliberately does
// not validate the checksum — the length byte is enough to walk the stream),
// put the 8-byte tlog timestamp in front of them, and assert what the analysis
// reports. The rule under test is the one the owner asked for: a .tlog must read
// without knowing the airframe.

import fs from 'node:fs';
import vm from 'node:vm';
import { makeReporter } from './harness.mjs';

const r = makeReporter();
const src = fs.readFileSync(new URL('../tlog.js', import.meta.url), 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const T = sandbox.TLog;

r.head('the reader loads as a classic script and exposes its version');
r.ok('window.TLog is defined, with a version', !!T && /^\d+\.\d+\.\d+$/.test(T.VERSION || ''), T && T.VERSION);

const le = (bytes, at, setter) => { setter(new DataView(bytes.buffer, at, bytes.byteLength - at), 0); };

function attitude(rollDeg, pitchDeg, timeMs) {
  const p = new Uint8Array(28);
  const v = new DataView(p.buffer);
  v.setUint32(0, timeMs, true);
  v.setFloat32(4, rollDeg * Math.PI / 180, true);
  v.setFloat32(8, pitchDeg * Math.PI / 180, true);
  return p;
}
function heartbeat(mode) {
  const p = new Uint8Array(9);
  const v = new DataView(p.buffer);
  v.setUint32(0, mode, true);
  v.setUint8(4, 2);     // quadrotor
  v.setUint8(5, 3);     // ArduPilot
  v.setUint8(6, 0);
  v.setUint8(7, 4);
  v.setUint8(8, 3);
  return p;
}
function battery(cellMv) {
  // MAVLink wire order is by field width: current_consumed [0], energy [4],
  // temperature [8], voltages[10] [10..29], current_battery [30], id/func/type
  // [32..34], battery_remaining [35].
  const p = new Uint8Array(36);
  const v = new DataView(p.buffer);
  v.setUint8(32, 0); v.setUint8(33, 0); v.setUint8(34, 0);
  v.setInt16(8, 300, true);
  for (let i = 0; i < 10; i++) v.setUint16(10 + i * 2, i === 0 ? cellMv : 0xFFFF, true);
  v.setInt16(30, 1200, true);
  v.setInt8(35, 60);
  return p;
}
function gps(fix, sats) {
  const p = new Uint8Array(30);
  const v = new DataView(p.buffer);
  v.setUint8(28, fix); v.setUint8(29, sats);
  return p;
}
function status(severity, text) {
  const p = new Uint8Array(51);
  p[0] = severity;
  for (let i = 0; i < text.length && i < 50; i++) p[1 + i] = text.charCodeAt(i);
  return p;
}
function v1(msgid, payload) {
  return Uint8Array.from([0xFE, payload.length, 0, 1, 1, msgid, ...payload, 0, 0]);
}
function v2(msgid, payload, seq) {
  return Uint8Array.from([
    0xFD, payload.length, 0, 0, seq & 0xFF, 1, 1,
    msgid & 0xFF, (msgid >> 8) & 0xFF, (msgid >> 16) & 0xFF,
    ...payload, 0, 0,
  ]);
}
function tlogStamp(ms) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setUint32(4, ms >>> 0, true); // enough for the scan; not read
  return b;
}
function concat(parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let at = 0;
  parts.forEach(p => { out.set(p, at); at += p.length; });
  return out;
}

const frames = [];
frames.push(tlogStamp(1), v1(0, heartbeat(6)));
frames.push(tlogStamp(2), v1(30, attitude(50, 20, 1000)));
frames.push(tlogStamp(3), v2(147, battery(3550), 1));
frames.push(tlogStamp(4), v1(24, gps(3, 9)));
frames.push(tlogStamp(5), v1(253, status(4, 'EKF variance unhealthy')));
frames.push(tlogStamp(6), v1(30, attitude(-10, 55, 7000)));
const bytes = concat(frames);

r.head('a v1 + v2 stream, with the tlog timestamps in front of every frame');
const report = T.analyseBuffer(bytes, 'flight.tlog');
r.ok('the file is recognised as a tlog, not rejected for having no FMT', report.ok === true, report.error);
r.ok('every frame was walked, including the v2 message', report.meta.frames === 6, report.meta.frames);
r.ok('attitude is read regardless of the airframe', Math.abs(report.tlog.maxRoll - 50) < 0.5 &&
  Math.abs(report.tlog.maxPitch - 55) < 0.5, report.tlog);
r.ok('the lowest battery cell is reported', Math.abs(report.tlog.minCell - 3.55) < 0.01, report.tlog.minCell);
r.ok('GPS fix and satellites are reported', report.tlog.lastFix === 3 && report.tlog.minSats === 9, report.tlog);
r.ok('a failsafe/status line becomes a finding, not silence',
  report.findings.some(f => /failsafe|unhealthy/i.test(f.detail)) &&
  report.findings.some(f => f.message === 'STATUSTEXT'), report.findings);
r.ok('a 50° roll and a 55° pitch are REVIEW findings',
  report.findings.some(f => f.severity === 'review' && /Roll exceeded/.test(f.title)) &&
  report.findings.some(f => f.severity === 'review' && /Pitch exceeded/.test(f.title)) &&
  report.verdict === 'REVIEW', report.verdict);
r.ok('the duration comes from the attitude clock, not the timestamp prefix',
  report.meta.durationSeconds === 6, report.meta.durationSeconds);
r.ok('the report carries the fields the pane renders', report.meta.firmware && report.meta.vehicle &&
  Array.isArray(report.findings), report.meta);

r.head('a low cell and an extreme attitude are FAIL, not REVIEW');
const hard = concat([
  tlogStamp(1), v1(30, attitude(70, 10, 1000)),
  tlogStamp(2), v2(147, battery(3200), 1),
]);
const hardReport = T.analyseBuffer(hard, 'hard.tlog');
r.ok('a 70° roll is a FAIL', hardReport.verdict === 'FAIL' &&
  hardReport.findings.some(f => f.severity === 'fail' && /Roll exceeded 60/.test(f.title)), hardReport);
r.ok('a 3.2 V cell is a FAIL', hardReport.findings.some(f => f.severity === 'fail' && /cell collapsed/i.test(f.title)));

r.head('something that is not a tlog says so in words');
const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const junkReport = T.analyseBuffer(junk, 'junk.tlog');
r.ok('no MAVLink frames is an honest refusal', junkReport.ok === false &&
  /MAVLink telemetry .tlog/i.test(junkReport.error), junkReport.error);

r.head('streaming chunks gives the same report as one buffer');
r.ok('TLog exposes createAnalysisStream and reports its version',
  typeof T.createAnalysisStream === 'function' && T.VERSION === '1.2.0', T.VERSION);
[1, 2, 3, 7, 257, 1024].forEach(sz => {
  const st = T.createAnalysisStream({ fileName: 'chunked.tlog', fileBytes: bytes.length });
  for (let at = 0; at < bytes.length; at += sz) {
    st.push(bytes.slice(at, Math.min(at + sz, bytes.length)));
  }
  const chunked = st.finish();
  const whole = T.analyseBuffer(bytes, 'chunked.tlog');
  r.ok(`chunked at ${sz} byte${sz > 1 ? 's' : ''} matches the whole-buffer report`,
    JSON.stringify(chunked) === JSON.stringify(whole) &&
    chunked.meta.frames === 6 && chunked.verdict === 'REVIEW',
    { frames: chunked.meta && chunked.meta.frames, verdict: chunked.verdict });
});

r.head('analyseFile consumes a File-like object');
(async () => {
  const file = {
    name: 'flight.tlog',
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
  const byFile = await T.analyseFile(file);
  r.ok('...and returns the same report', byFile.ok === true && byFile.meta.frames === 6, byFile.meta);

  const sliced = {
    name: 'sliced.tlog',
    size: bytes.length,
    slice(start, end) {
      const sub = bytes.slice(start, end);
      return { arrayBuffer: async () => sub.buffer };
    },
  };
  const seenProgress = [];
  const bySlice = await T.analyseFile(sliced, p => seenProgress.push(p));
  r.ok('...and a File with slice() is read in chunks to the same report',
    bySlice.ok === true && bySlice.meta.frames === 6 &&
    JSON.stringify(bySlice) === JSON.stringify(T.analyseBuffer(bytes, 'sliced.tlog')) &&
    seenProgress.length && seenProgress[seenProgress.length - 1] === 1,
    { progress: seenProgress, meta: bySlice.meta });

  // A file that is not precached and not served reaches nobody. The same three
  // places dataflash.js is wired: the page, the offline shell, the deploy set.
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const deploy = fs.readFileSync(new URL('./deploy-ghpages.mjs', import.meta.url), 'utf8');
  r.ok('index.html loads tlog.js before app.js',
    html.indexOf('src="tlog.js"') > -1 && html.indexOf('src="tlog.js"') < html.indexOf('src="app.js"'));
  r.ok('sw.js precaches tlog.js in the shell', /'\.\/tlog\.js'/.test(sw));
  r.ok('the deploy tool serves tlog.js', /'tlog\.js'/.test(deploy));

  r.finish();
})();
