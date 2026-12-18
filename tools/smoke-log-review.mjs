// Smoke test for the Phase 1/2 flight-log review layer.
//
//   node tools/smoke-log-review.mjs
//
// Covers:
//   - DataFlash and MAVLink readers now retain bounded time-series channels,
//     an event timeline, and GPS track points without changing verdict/score.
//   - MAVLink BATTERY_STATUS is decoded in true wire order (width-sorted, not XML
//     order), so cell imbalance is read from the right bytes.
//   - The Log Analyser renders chart presets, zoom/pan/brush controls, a track
//     map, an event timeline, and companion handoff actions.
//   - Stored passbook reports stay trimmed: series/events never bloat them.

import fs from 'node:fs';
import vm from 'node:vm';
import { makeReporter, loadApp } from './harness.mjs';

const r = makeReporter();
const DF_SRC = fs.readFileSync(new URL('../dataflash.js', import.meta.url), 'utf8');
const TLOG_SRC = fs.readFileSync(new URL('../tlog.js', import.meta.url), 'utf8');

// ── DataFlash fixture helpers ────────────────────────────────────────────────
const SYNC = [0xA3, 0x95], FMT_TYPE = 128, FMT_TOTAL = 89;
const text = (s, n) => { const b = new Uint8Array(n); for (let i = 0; i < n && i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
function fmtFrame(type, name, format, columns, declared) {
  const b = new Uint8Array(FMT_TOTAL);
  b[0] = SYNC[0]; b[1] = SYNC[1]; b[2] = FMT_TYPE;
  b[3] = type; b[4] = declared;
  b.set(text(name, 4), 5); b.set(text(format, 16), 9); b.set(text(columns, 64), 25);
  return b;
}
function dataFrame(type, total, write) {
  const b = new Uint8Array(total);
  b[0] = SYNC[0]; b[1] = SYNC[1]; b[2] = type;
  write(new DataView(b.buffer), 3);
  return b;
}
const join = parts => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

const T = { ATT: 30, VIBE: 31, RCOU: 32, BAT: 33, BARO: 34, GPS: 35, MODE: 36, MAG: 37, XKF3: 38, ERR: 39 };
const DEFS = {
  ATT:  fmtFrame(T.ATT,  'ATT',  'Ifff',      'TimeUS,Roll,Pitch,Yaw', 3 + 16),
  VIBE: fmtFrame(T.VIBE, 'VIBE', 'Iffffff',   'TimeUS,VibeX,VibeY,VibeZ,Clip0,Clip1,Clip2', 3 + 4 + 6 * 4),
  RCOU: fmtFrame(T.RCOU, 'RCOU', 'I4H',       'TimeUS,C1,C2,C3,C4', 3 + 4 + 4 * 2),
  BAT:  fmtFrame(T.BAT,  'BAT',  'Iff',       'TimeUS,Volt,Curr', 3 + 12),
  BARO: fmtFrame(T.BARO, 'BARO', 'If',        'TimeUS,Alt', 3 + 8),
  GPS:  fmtFrame(T.GPS,  'GPS',  'QBBfLLff',  'TimeUS,Status,NSats,HDop,Lat,Lng,Alt,Spd', 3 + 8 + 1 + 1 + 4 + 4 + 4 + 4 + 4),
  MODE: fmtFrame(T.MODE, 'MODE', 'QBBB',      'TimeUS,Mode,ModeNum,Rsn', 3 + 8 + 1 + 1 + 1),
  MAG:  fmtFrame(T.MAG,  'MAG',  'Ifff',      'TimeUS,MagX,MagY,MagZ', 3 + 16),
  XKF3: fmtFrame(T.XKF3, 'XKF3', 'IBBff',     'TimeUS,C,ID,IPE,IPN', 3 + 4 + 1 + 1 + 4 + 4),
  ERR:  fmtFrame(T.ERR,  'ERR',  'IBB',       'TimeUS,Subsys,ECode', 3 + 6),
};
const att = (us, roll, pitch, yaw) => dataFrame(T.ATT, 3 + 16, (dv, o) => {
  dv.setUint32(o, us, true); dv.setFloat32(o + 4, roll, true); dv.setFloat32(o + 8, pitch, true); dv.setFloat32(o + 12, yaw, true);
});
const vibe = (us, x, y, z, c0, c1, c2) => dataFrame(T.VIBE, 3 + 28, (dv, o) => {
  dv.setUint32(o, us, true);
  [x, y, z, c0 || 0, c1 || 0, c2 || 0].forEach((v, i) => dv.setFloat32(o + 4 + i * 4, v, true));
});
const rcou = (us, ch) => dataFrame(T.RCOU, 3 + 12, (dv, o) => {
  dv.setUint32(o, us, true); ch.forEach((v, i) => dv.setUint16(o + 4 + i * 2, v, true));
});
const bat = (us, volt, curr) => dataFrame(T.BAT, 3 + 12, (dv, o) => {
  dv.setUint32(o, us, true); dv.setFloat32(o + 4, volt, true); dv.setFloat32(o + 8, curr, true);
});
const baro = (us, alt) => dataFrame(T.BARO, 3 + 8, (dv, o) => { dv.setUint32(o, us, true); dv.setFloat32(o + 4, alt, true); });
const gps = (us, status, sats, hdop, lat, lng, alt, spd) => dataFrame(T.GPS, 3 + 30, (dv, o) => {
  dv.setBigUint64(o, BigInt(us), true);
  dv.setUint8(o + 8, status); dv.setUint8(o + 9, sats);
  dv.setFloat32(o + 10, hdop, true);
  dv.setInt32(o + 14, Math.round(lat * 1e7), true);
  dv.setInt32(o + 18, Math.round(lng * 1e7), true);
  dv.setFloat32(o + 22, alt, true);
  dv.setFloat32(o + 26, spd, true);
});
const mode = (us, num, rsn) => dataFrame(T.MODE, 3 + 11, (dv, o) => {
  dv.setBigUint64(o, BigInt(us), true); dv.setUint8(o + 8, num); dv.setUint8(o + 9, num); dv.setUint8(o + 10, rsn || 0);
});
const mag = (us, x, y, z) => dataFrame(T.MAG, 3 + 16, (dv, o) => {
  dv.setUint32(o, us, true); [x, y, z].forEach((v, i) => dv.setFloat32(o + 4 + i * 4, v, true));
});
const xkf3 = (us, ipe, ipn) => dataFrame(T.XKF3, 3 + 14, (dv, o) => {
  dv.setUint32(o, us, true); dv.setUint8(o + 4, 0); dv.setUint8(o + 5, 0);
  dv.setFloat32(o + 6, ipe, true); dv.setFloat32(o + 10, ipn, true);
});
const err = (us, sub, code) => dataFrame(T.ERR, 3 + 6, (dv, o) => {
  dv.setUint32(o, us, true); dv.setUint8(o + 4, sub); dv.setUint8(o + 5, code);
});

function dataFlashFixture() {
  const parts = [DEFS.ATT, DEFS.VIBE, DEFS.RCOU, DEFS.BAT, DEFS.BARO, DEFS.GPS, DEFS.MODE, DEFS.MAG, DEFS.XKF3, DEFS.ERR];
  parts.push(mode(0, 5, 1));
  for (let i = 0; i < 20; i++) {
    const us = i * 100000;
    parts.push(att(us, i === 10 ? 12 : 1, -2, 90));
    parts.push(vibe(us, 3, 4, i === 10 ? 35 : 5, i === 10 ? 2 : 0, 0, 0));
    parts.push(rcou(us, [1500, 1500, 1500, 1500]));
    parts.push(bat(us, 24.8 - i * 0.01, 10 + i));
    parts.push(baro(us, 12 + i * 0.5));
    parts.push(gps(us, 3, 10, 0.8, 12.9 + i * 0.00001, 77.5 + i * 0.00001, 720 + i, 5));
    parts.push(mag(us, 100, -50, 20));
    parts.push(xkf3(us, 0.2 + i * 0.01, 0.1));
  }
  parts.push(mode(1000000, 6, 2));
  parts.push(err(1500000, 5, 2));
  return join(parts);
}

// Load the DataFlash reader exactly like a page script.
const priorDF = globalThis.DataFlash;
let loadErr = null;
try { vm.runInThisContext(DF_SRC, { filename: 'dataflash.js' }); } catch (e) { loadErr = e; }
const DF = globalThis.DataFlash;

const dfBytes = dataFlashFixture();
const dfReport = DF.analyseBuffer(dfBytes);

r.head('DataFlash review series, events and track are populated');
r.ok('the reader loads', !loadErr && !!DF, loadErr && loadErr.message);
r.ok('the report still carries the old fields', dfReport.ok && dfReport.verdict && dfReport.meta && Array.isArray(dfReport.parameters));
r.ok('time-series channels are present and stable', !!dfReport.series && dfReport.series.channels.length >= 10, dfReport.series && dfReport.series.channels.map(c => c.id));
const chan = id => (dfReport.series.channels.find(c => c.id === id) || { samples: [] });
r.ok('attitude, vibration, motor, battery, altitude and GPS channels are all kept',
  ['att.roll', 'vibe.z', 'motor.C1', 'bat.volt', 'bat.curr', 'alt.baro', 'gps.sats', 'gps.hdop', 'mag.heading', 'ekf.XKF3.IPE']
    .every(id => chan(id).samples.length > 0),
  dfReport.series.channels.map(c => c.id));
r.ok('the vibration spike is in the chart samples, not only the verdict', chan('vibe.z').samples.some(p => p[1] === 35));
r.ok('the GPS track keeps the lat/lon points', Array.isArray(dfReport.series.track) && dfReport.series.track.length === 20 &&
  Math.abs(dfReport.series.track[0][1] - 12.9) < 1e-5 && Math.abs(dfReport.series.track[0][2] - 77.5) < 1e-5,
  dfReport.series.track.slice(0, 2));
r.ok('mode changes and firmware errors become timeline events',
  dfReport.events.some(e => e.kind === 'mode' && /LOITER/.test(e.label)) &&
  dfReport.events.some(e => e.kind === 'mode' && /RTL/.test(e.label)) &&
  dfReport.events.some(e => e.kind === 'error' && /Firmware error/.test(e.label)),
  dfReport.events);
r.ok('chunked and whole-buffer reads produce identical reports including series and events',
  JSON.stringify(DF.analyseBuffer(dfBytes, 17)) === JSON.stringify(DF.analyseBuffer(dfBytes)));
r.ok('the range-read stream honours airframe rules supplied at creation, matching the buffer path',
  (() => {
    const rules = DF.resolveRules({ profiles: { S25: { vibeZReview: 10, vibeZFail: 20 } } }, 'S25');
    const s = DF.createAnalysisStream(rules);
    for (let at = 0; at < dfBytes.length; at += 29) s.push(dfBytes.slice(at, Math.min(at + 29, dfBytes.length)));
    const a = s.finish();
    const b = DF.analyseBuffer(dfBytes, 0, rules);
    return a.verdict === b.verdict && a.score.total === b.score.total && JSON.stringify(a) === JSON.stringify(b);
  })());

r.head('large logs are decimated, not accumulated without bound');
const many = [DEFS.ATT];
for (let i = 0; i < 3000; i++) many.push(att(i * 100000, i % 90, 0, 0));
const big = DF.analyseBuffer(join(many));
const bigAtt = big.series.channels.find(c => c.id === 'att.roll');
r.ok('a channel never exceeds its 1200-point cap', bigAtt && bigAtt.samples.length <= 1200, bigAtt && bigAtt.samples.length);
r.ok('...and keeps both ends of the flight', bigAtt && bigAtt.samples[0][0] === 0 && bigAtt.samples[bigAtt.samples.length - 1][0] > 250,
  bigAtt && [bigAtt.samples[0], bigAtt.samples[bigAtt.samples.length - 1]]);

// ── MAVLink fixture helpers ──────────────────────────────────────────────────
const tlogSandbox = {};
vm.createContext(tlogSandbox);
vm.runInContext(TLOG_SRC, tlogSandbox);
const TL = tlogSandbox.TLog;
const v1 = (msgid, payload) => Uint8Array.from([0xFE, payload.length, 0, 1, 1, msgid, ...payload, 0, 0]);
const v2 = (msgid, payload, seq) => Uint8Array.from([
  0xFD, payload.length, 0, 0, seq & 0xFF, 1, 1,
  msgid & 0xFF, (msgid >> 8) & 0xFF, (msgid >> 16) & 0xFF,
  ...payload, 0, 0,
]);
const stamp = ms => { const b = new Uint8Array(8); new DataView(b.buffer).setUint32(4, ms >>> 0, true); return b; };
const tAtt = (rollDeg, pitchDeg, yawDeg, ms) => {
  const p = new Uint8Array(28), v = new DataView(p.buffer);
  v.setUint32(0, ms, true);
  v.setFloat32(4, rollDeg * Math.PI / 180, true);
  v.setFloat32(8, pitchDeg * Math.PI / 180, true);
  v.setFloat32(12, yawDeg * Math.PI / 180, true);
  return p;
};
const tHeartbeat = mode => {
  const p = new Uint8Array(9), v = new DataView(p.buffer);
  v.setUint32(0, mode, true); v.setUint8(4, 2); v.setUint8(5, 3); v.setUint8(6, 0); v.setUint8(7, 4); v.setUint8(8, 3);
  return p;
};
const tBattery = (cellsMv, currentCA) => {
  // Wire order: current_consumed i32 [0], energy i32 [4], temp i16 [8],
  // voltages u16[10] [10..29], current_battery i16 [30], id/func/type [32..34], remaining [35].
  const p = new Uint8Array(36), v = new DataView(p.buffer);
  v.setInt32(0, 100, true); v.setInt32(4, 50, true); v.setInt16(8, 300, true);
  for (let i = 0; i < 10; i++) v.setUint16(10 + i * 2, i < cellsMv.length ? cellsMv[i] : 0xFFFF, true);
  v.setInt16(30, currentCA, true);
  v.setUint8(32, 0); v.setUint8(33, 0); v.setUint8(34, 0); v.setInt8(35, 60);
  return p;
};
const tGps = (fix, sats, lat, lon, altM, ephCm, velCms) => {
  const p = new Uint8Array(30), v = new DataView(p.buffer);
  v.setBigUint64(0, 0n, true);
  v.setInt32(8, Math.round(lat * 1e7), true);
  v.setInt32(12, Math.round(lon * 1e7), true);
  v.setInt32(16, Math.round(altM * 1000), true);
  v.setUint16(20, ephCm, true); v.setUint16(24, velCms, true);
  v.setUint8(28, fix); v.setUint8(29, sats);
  return p;
};
const tVfr = (speed, alt, climb) => {
  const p = new Uint8Array(20), v = new DataView(p.buffer);
  v.setFloat32(0, speed, true); v.setFloat32(4, speed, true); v.setInt16(8, 90, true);
  v.setUint16(10, 50, true); v.setFloat32(12, alt, true); v.setFloat32(16, climb, true);
  return p;
};
const tServo = (us, vals) => {
  const p = new Uint8Array(21), v = new DataView(p.buffer);
  v.setUint32(0, us, true);
  for (let i = 0; i < 8; i++) v.setUint16(4 + i * 2, i < vals.length ? vals[i] : 0, true);
  v.setUint8(20, 0);
  return p;
};
const tStatus = (sev, str) => {
  const p = new Uint8Array(51); p[0] = sev;
  for (let i = 0; i < str.length && i < 50; i++) p[1 + i] = str.charCodeAt(i);
  return p;
};
const frames = [];
frames.push(stamp(1), v1(0, tHeartbeat(5)));
frames.push(stamp(2), v1(30, tAtt(5, -2, 90, 1000)));
frames.push(stamp(3), v1(24, tGps(3, 11, 12.9, 77.5, 720, 90, 1200)));
frames.push(stamp(4), v2(147, tBattery([3700, 3550, 3600], 1200), 1));
frames.push(stamp(5), v1(74, tVfr(12.5, 25, 2.5)));
frames.push(stamp(6), v1(0, tHeartbeat(6)));
frames.push(stamp(7), v1(36, tServo(2000000, [1500, 1520, 1480, 1510])));
frames.push(stamp(8), v1(253, tStatus(4, 'EKF variance unhealthy')));
frames.push(stamp(9), v1(30, tAtt(20, 5, 120, 7000)));
const tlBytes = join(frames);
const tlReport = TL.analyseBuffer(tlBytes, 'telemetry.tlog');

r.head('MAVLink telemetry gets the same review layer');
r.ok('the tlog still parses', tlReport.ok === true, tlReport.error);
const tc = id => (tlReport.series.channels.find(c => c.id === id) || { samples: [] });
r.ok('attitude, speed, climb, altitude, GPS and servo channels are present',
  ['att.roll', 'att.pitch', 'att.yaw', 'speed.ground', 'climb', 'alt.baro', 'gps.sats', 'gps.fix', 'gps.hdop',
   'speed.gps', 'alt.gps', 'motor.C1', 'bat.volt', 'bat.cellMin', 'bat.cellMax', 'bat.cellSpread', 'bat.curr']
    .every(id => tc(id).samples.length > 0),
  tlReport.series.channels.map(c => c.id));
r.ok('the battery wire layout is decoded correctly: lowest 3.55, highest 3.70, spread 0.15, current 12 A',
  tc('bat.cellMin').samples[0][1] === 3.55 && tc('bat.cellMax').samples[0][1] === 3.7 &&
  tc('bat.cellSpread').samples[0][1] === 0.15 && tc('bat.curr').samples[0][1] === 12,
  [tc('bat.cellMin').samples[0], tc('bat.cellMax').samples[0], tc('bat.cellSpread').samples[0], tc('bat.curr').samples[0]]);
r.ok('GPS track coordinates are read from GPS_RAW_INT', tlReport.series.track.length > 0 &&
  Math.abs(tlReport.series.track[0][1] - 12.9) < 1e-5 && Math.abs(tlReport.series.track[0][2] - 77.5) < 1e-5,
  tlReport.series.track);
r.ok('mode changes and the failsafe status line become events',
  tlReport.events.some(e => e.kind === 'mode' && /LOITER/.test(e.label)) &&
  tlReport.events.some(e => e.kind === 'mode' && /RTL/.test(e.label)) &&
  tlReport.events.some(e => e.kind === 'failsafe' && /EKF variance/.test(e.label)),
  tlReport.events);

// ── The app renders the review layer ─────────────────────────────────────────
const { T: L, byId } = loadApp(`
  renderLog, logState, logReviewHTML, logChartPresets, logSeriesDomain, logEffectiveRange,
  logZoomChart, logFocusChartTime, logBrushStart, logBrushMove, logBrushEnd,
  logActivePanes, logSelectedChannelIds, logHoverChart,
  logExportJsonText, logTrackGpxText, logReportForStore, logMapHTML, logTimelineHTML,
  logHandoffHTML,
  get logView() { return logView; },
  set allIRs(v) { allIRs = v; },
  set reportJSON(s) { logState.report = JSON.parse(s); },
  set fileObject(v) { logState.fileObject = v; },
  set currentUser(v) { currentUser = v; },
`, {
  capture: true,
  globals: { DataFlash: { VERSION: '1.1.0' } },
});

L.currentUser = { email: 'engineer@indrones.com', access: { role: 'user', permissions: { 'sec-d': 'edit' } } };
L.allIRs = [{ irNumber: 'IR470', droneId: 'DR-9' }];
L.logState.target = 'IR470';
L.logState.fileName = 'review-flight.bin';
L.logState.fileSize = 4096;
L.logState.fileObject = { name: 'review-flight.bin' };
L.logState.chartPreset = '';
L.logState.viewRange = null;
L.reportJSON = JSON.stringify(dfReport);
L.renderLog();
const body = () => byId.get('log-body').innerHTML;

r.head('the analyser paints charts, presets, track map, timeline and handoff');
const html = body();
r.ok('the Flight review block is present with graph presets', /Flight review/.test(html) && /data-preset="altitude"/.test(html) &&
  /data-preset="battery"/.test(html) && /data-preset="vibration"/.test(html) && /data-preset="motors"/.test(html) &&
  /data-preset="ekf"/.test(html) && /data-preset="compass"/.test(html) && /data-preset="failsafe"/.test(html),
  html.slice(0, 500));
r.ok('the chart draws SVG paths and an interactive brush surface',
  /class="log-chart-svg"/.test(html) && /class="log-chart-line lc0"/.test(html) &&
  /data-log-chart="1"/.test(html) && /class="log-chart-brush"/.test(html));
r.ok('zoom/pan/reset controls are rendered', /data-log-zoom="in"/.test(html) && /data-log-zoom="out"/.test(html) &&
  /data-log-zoom="left"/.test(html) && /data-log-zoom="right"/.test(html) && /data-log-zoom="reset"/.test(html));
r.ok('the GPS track map is drawn from the log, not a tile request', /class="log-map-svg"/.test(html) &&
  /class="log-map-track"/.test(html) && /class="log-map-start"/.test(html) && /class="log-map-end"/.test(html) &&
  /No map tiles or network requests/.test(html));
r.ok('the event timeline marks mode changes and errors', /class="log-timeline"/.test(html) &&
  /Mode: LOITER/.test(html) && /Mode: RTL/.test(html) && /Firmware error/.test(html) &&
  /data-log-time=/.test(html));
r.ok('the default view is a multi-panel overview with an overview scrubber, channel browser and column toggle',
  /data-preset="overview"[^>]*aria-pressed="true"/.test(html) &&
  /class="log-overview-svg"/.test(html) && /class="log-overview-window"/.test(html) &&
  /class="log-v-side"/.test(html) && /data-log-channel=/.test(html) &&
  /data-log-cols="2"/.test(html) && (html.match(/class="log-chart-pane/g) || []).length >= 6,
  (html.match(/class="log-chart-pane/g) || []).length);

r.ok('selecting a preset changes the chart to that family',
  (() => {
    L.logState.chartPreset = 'compass';
    L.renderLog();
    return /data-preset="compass"[^>]*aria-pressed="true"/.test(body()) &&
      /Compass heading \(approx\.\)/.test(body()) && /Yaw/.test(body());
  })(), body().slice(0, 500));
r.ok('battery preset exposes voltage and current panes',
  (() => {
    L.logState.chartPreset = 'battery';
    L.renderLog();
    return /data-preset="battery"[^>]*aria-pressed="true"/.test(body()) && /Pack voltage/.test(body()) && /Current/.test(body());
  })(), body().slice(0, 500));
r.ok('the layout toggle switches the desktop grid between two columns and one',
  (() => {
    L.logState.layout = 1;
    L.renderLog();
    const one = /class="log-chart-grid" data-layout="1"/.test(body());
    L.logState.layout = 2;
    L.renderLog();
    return one && /class="log-chart-grid" data-layout="2"/.test(body());
  })());
r.ok('unticking a channel builds a custom view without losing the rest',
  (() => {
    L.logState.chartPreset = 'overview';
    L.logState.selectedChannels = null;
    L.renderLog();
    const before = L.logSelectedChannelIds(L.logState.report);
    const drop = before[0];
    L.logView.dispatch('change', { target: { dataset: { logChannel: drop }, checked: false } });
    const h = body();
    const ok = Array.isArray(L.logState.selectedChannels) &&
      L.logState.selectedChannels.indexOf(drop) < 0 &&
      L.logState.selectedChannels.length === before.length - 1 &&
      /data-log-channel-reset/.test(h) && /class="log-chart-pane/.test(h) &&
      /class="log-chart-svg"/.test(h);
    L.logState.selectedChannels = null;
    L.logState.chartPreset = 'overview';
    L.renderLog();
    return ok;
  })(), body().slice(0, 400));

r.head('zoom, pan, brush, hover and event focus change the visible range');
L.logState.chartPreset = 'altitude';
L.logState.viewRange = null;
L.renderLog();
const dom = L.logSeriesDomain(L.logState.report);
const full = dom.t1 - dom.t0;
L.logZoomChart('in');
const zoomed = L.logState.viewRange;
r.ok('zoom in narrows the range around the same centre', Array.isArray(zoomed) &&
  Math.abs((zoomed[1] - zoomed[0]) - full * 0.6) < 0.01 &&
  Math.abs((zoomed[0] + zoomed[1]) / 2 - (dom.t0 + dom.t1) / 2) < 0.01, zoomed);
L.logZoomChart('right');
r.ok('pan right moves the window without changing its width', Array.isArray(L.logState.viewRange) &&
  Math.abs((L.logState.viewRange[1] - L.logState.viewRange[0]) - (zoomed[1] - zoomed[0])) < 0.01 &&
  L.logState.viewRange[0] > zoomed[0], L.logState.viewRange);
L.logZoomChart('reset');
r.ok('reset returns to the whole flight', L.logState.viewRange === null);
L.logFocusChartTime(1.0);
r.ok('clicking an event time zooms around it', Array.isArray(L.logState.viewRange) &&
  L.logState.viewRange[0] <= 1.0 && L.logState.viewRange[1] >= 1.0, L.logState.viewRange);
L.logZoomChart('reset');

const brushAttrs = {};
const brushSvg = {
  getBoundingClientRect: () => ({ left: 0, width: 640 }),
  querySelector: () => ({ setAttribute: (k, v) => { brushAttrs[k] = v; } }),
};
L.logBrushStart({ target: { closest: sel => sel === '.log-chart-svg' ? brushSvg : null }, clientX: 160, preventDefault() {} });
L.logBrushMove({ clientX: 320 });
L.logBrushEnd({ clientX: 320 });
r.ok('brush-drag sets a sub-range and updates the brush rectangle', Array.isArray(L.logState.viewRange) &&
  Math.abs(L.logState.viewRange[0] - (dom.t0 + full * 0.25)) < 0.05 &&
  Math.abs(L.logState.viewRange[1] - (dom.t0 + full * 0.5)) < 0.05 &&
  brushAttrs.width === '160', { range: L.logState.viewRange, brushAttrs });
L.logZoomChart('reset');
const overviewAttrs = {};
const overviewSvg = {
  getBoundingClientRect: () => ({ left: 0, width: 1000 }),
  querySelector: () => ({ setAttribute: (k, v) => { overviewAttrs[k] = v; } }),
};
L.logState.chartPreset = 'overview';
L.logState.viewRange = null;
L.renderLog();
L.logBrushStart({ target: { closest: sel => sel === '.log-overview-svg' ? overviewSvg : null }, clientX: 250 });
L.logBrushMove({ clientX: 500 });
L.logBrushEnd({ clientX: 500 });
r.ok('brushing the overview zooms to that share of the whole flight', Array.isArray(L.logState.viewRange) &&
  Math.abs(L.logState.viewRange[0] - (dom.t0 + full * 0.25)) < 0.05 &&
  Math.abs(L.logState.viewRange[1] - (dom.t0 + full * 0.5)) < 0.05 &&
  overviewAttrs.width === '250', { range: L.logState.viewRange, overviewAttrs });
L.logZoomChart('reset');
r.ok('hovering a chart updates the crosshair and the live channel values',
  (() => {
    L.logState.chartPreset = 'overview';
    L.logState.viewRange = null;
    L.renderLog();
    const cross = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
    const readout = { textContent: 'Hover for values' };
    const paneEl = { dataset: { paneIndex: '0' }, querySelector: sel => sel === '[data-log-readout]' ? readout : null };
    const svg = {
      getBoundingClientRect: () => ({ left: 0, width: 640 }),
      querySelector: sel => sel === '.log-chart-cross' ? cross : null,
      closest: sel => sel === '.log-chart-pane' ? paneEl : null,
    };
    L.logHoverChart({ target: { closest: sel => sel === '.log-chart-svg' ? svg : null }, clientX: 320 });
    return cross.attrs.visibility === 'visible' && /^0:/.test(readout.textContent) &&
      /Altitude \(baro\)/.test(readout.textContent);
  })());

r.head('companion handoff, exports and storage size');
r.ok('handoff offers local export plus links to Mission Planner, UAV Log Viewer and QGroundControl',
  /id="log-download"/.test(body()) && /id="log-export-json"/.test(body()) && /id="log-export-gpx"/.test(body()) &&
  /Mission Planner guide/.test(body()) && /Open UAV Log Viewer/.test(body()) &&
  /QGroundControl \/ PX4/.test(body()) && /plot\.ardupilot\.org/.test(body()) &&
  /Cesium ion token/.test(body()), body().slice(-1600));
r.ok('the export JSON carries the summary plus events and series',
  (() => {
    const txt = L.logExportJsonText(L.logState.report, L.logState.fileName, L.logState.fileSize);
    const doc = JSON.parse(txt);
    return doc.exporter === 'I-PASSBOOK Log Analyser' && doc.report.verdict === dfReport.verdict &&
      doc.series.channels.length > 0 && doc.events.length > 0 &&
      !('series' in doc.report) && !('events' in doc.report);
  })());
r.ok('the GPX export is valid track XML and escapes a filename',
  (() => {
    const gpx = L.logTrackGpxText(L.logState.report, 'flight & <test>.bin');
    return /^<\?xml version="1\.0"/.test(gpx) && /<gpx version="1.1"/.test(gpx) &&
      /flight &amp; &lt;test&gt;\.bin/.test(gpx) && /<trkpt lat="12\.9/.test(gpx) && /<ele>720/.test(gpx);
  })());
r.ok('stored passbook report drops series and events so it stays small',
  (() => {
    const stored = L.logReportForStore(L.logState.report, L.logState.fileName, L.logState.fileSize);
    return !!stored.verdict && !('series' in stored) && !('events' in stored) &&
      JSON.stringify(stored).length < 20000;
  })());
r.ok('an old report with no series/events still renders without the review block',
  (() => {
    const old = JSON.parse(JSON.stringify(L.logState.report));
    delete old.series; delete old.events;
    return L.logReviewHTML(old) === '';
  })());

if (priorDF === undefined) delete globalThis.DataFlash; else globalThis.DataFlash = priorDF;
r.finish();
