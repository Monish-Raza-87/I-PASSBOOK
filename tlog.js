// tlog.js — a small, in-house MAVLink telemetry (.tlog) reader.
//
// WHY THIS EXISTS
// The analyser's first reader is DataFlash (.bin): ArduPilot's self-describing
// binary log from the flight-controller SD card. A .tlog is a different animal —
// a stream of MAVLink packets recorded by the ground station. It has no FMT table,
// no raw vibration/ESC messages and no fixed frame layout, so pointing the
// DataFlash reader at it could only ever say "frames but no FMT".
//
// This reader is deliberately small and independent of the airframe: MAVLink
// message IDs and payload layouts are the same for a multirotor, a fixed wing or
// a VTOL, so the same bytes can be read for any vehicle. It decodes the handful
// of messages a post-flight review needs — attitude, battery, GPS, speed/climb,
// mode changes and status text — and says plainly what a tlog cannot tell you.
//
// It does NOT validate the MAVLink checksum. The frame's own length byte is enough
// to walk the stream, and a tlog from a ground station is not an adversarial file;
// an invalid CRC would only reject a frame we can already bound. Skipping it also
// avoids needing every dialect's CRC_EXTRA table, which is what keeps this reader
// frame-agnostic.
//
// Classic script, no exports: index.html loads it before app.js and the app reads
// window.TLog, the same contract dataflash.js uses.
globalThis.TLog = (function () {
  'use strict';

  const V1 = 0xFE;
  const V2 = 0xFD;
  const CHUNK = 1024 * 1024;

  const MSG = {
    0:   { name: 'HEARTBEAT',            len: 9 },
    1:   { name: 'SYS_STATUS',           len: 31 },
    24:  { name: 'GPS_RAW_INT',          len: 30 },
    30:  { name: 'ATTITUDE',             len: 28 },
    33:  { name: 'GLOBAL_POSITION_INT',  len: 28 },
    36:  { name: 'SERVO_OUTPUT_RAW',     len: 21 },
    65:  { name: 'RC_CHANNELS',          len: 42 },
    74:  { name: 'VFR_HUD',              len: 20 },
    77:  { name: 'COMMAND_ACK',          len: 10 },
    147: { name: 'BATTERY_STATUS',       len: 36 },
    253: { name: 'STATUSTEXT',           len: 51 },
  };

  // HEARTBEAT.type / autopilot. Names only; an unknown value is shown as a number
  // rather than guessed at, because a wrong vehicle name is worse than "type 42".
  const VEHICLE_TYPES = {
    0: 'Generic', 1: 'Fixed wing', 2: 'Quadrotor', 3: 'Coaxial helicopter',
    4: 'Helicopter', 10: 'Ground rover', 11: 'Surface vessel', 12: 'Submarine',
    13: 'Hexarotor', 14: 'Octorotor', 15: 'Tricopter', 19: 'VTOL quadrotor',
    20: 'VTOL tiltrotor', 21: 'VTOL reserved', 22: 'VTOL standard',
  };
  const AUTOPILOTS = {
    0: 'Generic', 3: 'ArduPilot', 4: 'OpenPilot', 12: 'PX4', 13: 'Armazila',
    14: 'Aerob', 15: 'ASLUAV', 16: 'SmartAP', 17: 'AirRails',
  };
  const ARDUPILOT_MODES = {
    0: 'STABILIZE', 1: 'ACRO', 2: 'ALT_HOLD', 3: 'AUTO', 4: 'GUIDED',
    5: 'LOITER', 6: 'RTL', 7: 'CIRCLE', 8: 'POSITION', 9: 'LAND',
    10: 'OF_LOITER', 11: 'DRIFT', 13: 'SPORT', 14: 'FLIP', 15: 'AUTOTUNE',
    16: 'POSHOLD', 17: 'BRAKE', 18: 'THROW', 19: 'AVOID_ADSB',
    20: 'GUIDED_NOGPS', 21: 'SMART_RTL', 22: 'FLOWHOLD', 23: 'FOLLOW',
    24: 'ZIGZAG', 25: 'SYSTEMID', 26: 'AUTOROTATE', 27: 'AUTO_RTL',
  };
  const SEVERITY = ['EMERGENCY', 'ALERT', 'CRITICAL', 'ERROR', 'WARNING', 'NOTICE', 'INFO', 'DEBUG'];

  const dv = (bytes, at, len) => new DataView(bytes.buffer, bytes.byteOffset + at, Math.min(len, bytes.byteLength - at));

  function readText(bytes, at, max) {
    let out = '';
    for (let i = 0; i < max && at + i < bytes.length; i++) {
      const c = bytes[at + i];
      if (!c) break;
      out += String.fromCharCode(c);
    }
    return out.trim();
  }

  // Bounded, deterministic chart series. Same compaction policy as the
  // DataFlash reader: at the cap the older half is thinned by two, so the full
  // time span survives without memory growing with the tlog.
  const SERIES_CAP = 1200;
  const TRACK_CAP = 1200;
  function SeriesTrack(cap) { this.cap = cap; this.arr = []; }
  SeriesTrack.prototype.push = function (t, v) {
    if (typeof t !== 'number' || !isFinite(t) || typeof v !== 'number' || !isFinite(v)) return;
    if (this.arr.length >= this.cap) {
      const next = [];
      for (let i = 0; i < this.arr.length; i += 2) next.push(this.arr[i]);
      this.arr = next;
    }
    this.arr.push([+t.toFixed(3), +v.toFixed(3)]);
  };
  function PositionTrack(cap) { this.cap = cap; this.arr = []; }
  PositionTrack.prototype.push = function (t, lat, lng, alt) {
    if (typeof t !== 'number' || !isFinite(t)) return;
    if (typeof lat !== 'number' || !isFinite(lat) || typeof lng !== 'number' || !isFinite(lng)) return;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return;
    if (this.arr.length >= this.cap) {
      const next = [];
      for (let i = 0; i < this.arr.length; i += 2) next.push(this.arr[i]);
      this.arr = next;
    }
    const a = (typeof alt === 'number' && isFinite(alt)) ? +alt.toFixed(2) : null;
    this.arr.push([+t.toFixed(3), +lat.toFixed(7), +lng.toFixed(7), a]);
  };
  function createSeriesBag() {
    const channels = new Map();
    const track = new PositionTrack(TRACK_CAP);
    return {
      add(id, label, unit, group, t, v) {
        let ch = channels.get(id);
        if (!ch) {
          ch = { id, label, unit: unit || '', group: group || '', series: new SeriesTrack(SERIES_CAP) };
          channels.set(id, ch);
        }
        ch.series.push(t, v);
      },
      position(t, lat, lng, alt) { track.push(t, lat, lng, alt); },
      finish() {
        const list = [];
        let t0 = null, t1 = null;
        const noteT = t => {
          if (t == null || !isFinite(t)) return;
          if (t0 == null || t < t0) t0 = t;
          if (t1 == null || t > t1) t1 = t;
        };
        [...channels.values()].sort((a, b) => a.id.localeCompare(b.id)).forEach(ch => {
          if (!ch.series.arr.length) return;
          ch.series.arr.forEach(p => noteT(p[0]));
          list.push({ id: ch.id, label: ch.label, unit: ch.unit, group: ch.group, samples: ch.series.arr });
        });
        track.arr.forEach(p => noteT(p[0]));
        return { t0, t1, channels: list, track: track.arr };
      },
    };
  }

  // Walk the stream and keep only what the report needs. Every count is bounded by
  // the file, so a long tlog cannot grow this beyond a few maps and samples.
  function createScanner() {
    const state = {
      frames: 0, knownFrames: 0, skipped: 0, truncated: false,
      counts: {}, unknown: 0,
      firmware: '', vehicle: '', autopilot: '', vehicleType: '',
      tMin: null, tMax: null, tSec: null,
      maxRoll: 0, maxRollAt: null, maxPitch: 0, maxPitchAt: null,
      maxClimb: null, maxSpeed: null, minCell: null, minCellAt: null,
      minSats: null, lastFix: null, fixCounts: {},
      modes: [], modeChanges: 0,
      status: [], failsafe: false,
      firstAttitudeAt: null,
      series: createSeriesBag(),
      events: [],
    };

    const addEvent = (kind, severity, t, label, detail) => {
      if (state.events.length >= 200) return;
      state.events.push({
        kind, severity,
        t: (typeof t === 'number' && isFinite(t)) ? +t.toFixed(3) : null,
        label: String(label || ''),
        detail: String(detail || ''),
      });
    };

    const noteTime = seconds => {
      if (seconds == null || !Number.isFinite(seconds)) return;
      state.tSec = seconds;
      if (state.tMin == null || seconds < state.tMin) state.tMin = seconds;
      if (state.tMax == null || seconds > state.tMax) state.tMax = seconds;
    };
    const count = name => { state.counts[name] = (state.counts[name] || 0) + 1; };
    const modeName = code => {
      if (String(state.autopilot) === 'ArduPilot' && ARDUPILOT_MODES[code]) return ARDUPILOT_MODES[code];
      return 'mode ' + code;
    };

  let carry = new Uint8Array(0);

  function push(chunk) {
    if (!chunk || !chunk.length) return;
    let bytes;
    if (carry.length) {
      bytes = new Uint8Array(carry.length + chunk.length);
      bytes.set(carry, 0);
      bytes.set(chunk, carry.length);
    } else {
      bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    }
    let i = 0;
    let carryFrom = -1;
    while (i < bytes.length - 1) {

      const magic = bytes[i];
      if (magic !== V1 && magic !== V2) { i++; state.skipped++; continue; }

      let len, msgid, payloadAt, end;
      if (magic === V1) {
        len = bytes[i + 1];
        end = i + 8 + len;
        if (end > bytes.length) { carryFrom = i; break; }
        msgid = bytes[i + 5];
        payloadAt = i + 6;
      } else {
        if (i + 2 >= bytes.length) { carryFrom = i; break; }
        len = bytes[i + 1];
        const incompat = bytes[i + 2];
        end = i + 12 + len + ((incompat & 0x01) ? 13 : 0);
        if (end > bytes.length) { carryFrom = i; break; }
        msgid = bytes[i + 7] | (bytes[i + 8] << 8) | (bytes[i + 9] << 16);
        payloadAt = i + 10;
      }

      const def = MSG[msgid];
      if (!def) { state.unknown++; state.frames++; i = end; continue; }
      state.frames++;
      state.knownFrames++;
      count(def.name);

      if (def.name === 'ATTITUDE' && len >= 16) {
        const v = dv(bytes, payloadAt, len);
        const t = v.getUint32(0, true) / 1000;
        const rollDeg = v.getFloat32(4, true) * 180 / Math.PI;
        const pitchDeg = v.getFloat32(8, true) * 180 / Math.PI;
        const yawDeg = v.getFloat32(12, true) * 180 / Math.PI;
        const roll = Math.abs(rollDeg);
        const pitch = Math.abs(pitchDeg);
        noteTime(t);
        if (state.firstAttitudeAt == null) state.firstAttitudeAt = t;
        if (roll > state.maxRoll) { state.maxRoll = roll; state.maxRollAt = t; }
        if (pitch > state.maxPitch) { state.maxPitch = pitch; state.maxPitchAt = t; }
        state.series.add('att.roll', 'Roll', 'deg', 'Attitude', t, rollDeg);
        state.series.add('att.pitch', 'Pitch', 'deg', 'Attitude', t, pitchDeg);
        state.series.add('att.yaw', 'Yaw', 'deg', 'Attitude', t, yawDeg);
      } else if (def.name === 'VFR_HUD' && len >= 20) {
        const v = dv(bytes, payloadAt, len);
        const speed = v.getFloat32(4, true);
        const alt = v.getFloat32(12, true);
        const climb = v.getFloat32(16, true);
        if (Number.isFinite(speed)) {
          state.maxSpeed = state.maxSpeed == null ? speed : Math.max(state.maxSpeed, speed);
          state.series.add('speed.ground', 'Ground speed', 'm/s', 'Speed', state.tSec, speed);
        }
        if (Number.isFinite(climb)) {
          const abs = Math.abs(climb);
          state.maxClimb = state.maxClimb == null ? abs : Math.max(state.maxClimb, abs);
          state.series.add('climb', 'Climb rate', 'm/s', 'Altitude', state.tSec, climb);
        }
        if (Number.isFinite(alt)) state.series.add('alt.baro', 'Altitude (baro)', 'm', 'Altitude', state.tSec, alt);
      } else if (def.name === 'BATTERY_STATUS' && len >= 36) {
        // MAVLink wire order is by field width, not XML declaration order:
        // current_consumed i32 [0], energy_consumed i32 [4], temperature i16 [8],
        // voltages u16[10] [10..29], current_battery i16 [30], id/func/type [32..34],
        // battery_remaining i8 [35].
        const v = dv(bytes, payloadAt, len);
        const cells = [];
        for (let k = 0; k < 10; k++) {
          const mv = v.getUint16(10 + k * 2, true);
          if (mv > 0 && mv < 65200) cells.push(mv / 1000);
        }
        const perCell = cells.filter(x => x > 0 && x <= 5);
        if (cells.length) {
          const pack = perCell.length ? perCell.reduce((a, b) => a + b, 0) : cells[0];
          state.series.add('bat.volt', 'Pack voltage', 'V', 'Battery', state.tSec, pack);
          if (perCell.length) {
            const minC = Math.min(...perCell), maxC = Math.max(...perCell);
            if (state.minCell == null || minC < state.minCell) {
              state.minCell = minC;
              state.minCellAt = state.tSec;
            }
            state.series.add('bat.cellMin', 'Lowest cell', 'V', 'Battery', state.tSec, minC);
            state.series.add('bat.cellMax', 'Highest cell', 'V', 'Battery', state.tSec, maxC);
            state.series.add('bat.cellSpread', 'Cell spread', 'V', 'Battery', state.tSec, maxC - minC);
          }
        }
        const currCA = v.getInt16(30, true);
        if (currCA >= 0) state.series.add('bat.curr', 'Current', 'A', 'Battery', state.tSec, currCA / 100);
      } else if (def.name === 'GPS_RAW_INT' && len >= 30) {
        const v = dv(bytes, payloadAt, len);
        const fix = v.getUint8(28);
        const sats = v.getUint8(29);
        state.lastFix = fix;
        state.fixCounts[fix] = (state.fixCounts[fix] || 0) + 1;
        if (sats > 0 && (state.minSats == null || sats < state.minSats)) state.minSats = sats;
        if (!state.tMin && v.getBigUint64) {
          const us = Number(v.getBigUint64(0, true));
          // Epoch GPS time is ~1e15 us; mixing it with boot-relative ATTITUDE
          // seconds would corrupt the duration, so only accept a boot clock.
          if (us > 0 && us < 1e12) noteTime(us / 1e6);
        }
        const lat = v.getInt32(8, true) / 1e7;
        const lon = v.getInt32(12, true) / 1e7;
        const alt = v.getInt32(16, true) / 1000;
        const eph = v.getUint16(20, true);
        const vel = v.getUint16(24, true);
        state.series.add('gps.sats', 'Satellites', 'sats', 'GPS', state.tSec, sats);
        state.series.add('gps.fix', 'GPS fix', 'fix', 'GPS', state.tSec, fix);
        if (eph !== 65535) state.series.add('gps.hdop', 'HDop', '', 'GPS', state.tSec, eph / 100);
        if (vel !== 65535) state.series.add('speed.gps', 'GPS speed', 'm/s', 'Speed', state.tSec, vel / 100);
        state.series.add('alt.gps', 'GPS altitude', 'm', 'Altitude', state.tSec, alt);
        state.series.position(state.tSec, lat, lon, alt);
      } else if (def.name === 'GLOBAL_POSITION_INT' && len >= 28) {
        const v = dv(bytes, payloadAt, len);
        const t = v.getUint32(0, true) / 1000;
        noteTime(t);
        const lat = v.getInt32(4, true) / 1e7;
        const lon = v.getInt32(8, true) / 1e7;
        const alt = v.getInt32(12, true) / 1000;
        const rel = v.getInt32(16, true) / 1000;
        state.series.add('alt.gps', 'GPS altitude', 'm', 'Altitude', t, alt);
        state.series.add('alt.rel', 'Relative altitude', 'm', 'Altitude', t, rel);
        state.series.position(t, lat, lon, alt);
      } else if (def.name === 'SERVO_OUTPUT_RAW' && len >= 21) {
        const v = dv(bytes, payloadAt, len);
        const t = v.getUint32(0, true) / 1e6;
        noteTime(t);
        for (let k = 1; k <= 8; k++) {
          const raw = v.getUint16(4 + (k - 1) * 2, true);
          if (raw > 0) state.series.add('motor.C' + k, 'C' + k, 'µs', 'Motors', t, raw);
        }
      } else if (def.name === 'HEARTBEAT' && len >= 9) {
        const v = dv(bytes, payloadAt, len);
        const custom = v.getUint32(0, true);
        const type = v.getUint8(4);
        const ap = v.getUint8(5);
        if (!state.vehicleType) state.vehicleType = VEHICLE_TYPES[type] || ('type ' + type);
        if (!state.autopilot) state.autopilot = AUTOPILOTS[ap] || ('autopilot ' + ap);
        if (state.modes[state.modes.length - 1] !== custom) {
          if (state.modes.length >= 200) state.modes.shift();
          state.modes.push(custom);
          state.modeChanges++;
          addEvent('mode', 'info', state.tSec, 'Mode: ' + modeName(custom),
            'Heartbeat mode number ' + custom);
        }
      } else if (def.name === 'STATUSTEXT' && len >= 51) {
        const sev = bytes[payloadAt];
        const text = readText(bytes, payloadAt + 1, 50);
        if (text) {
          if (state.status.length < 200) state.status.push({ severity: sev, text: text, at: state.tSec });
          if (/failsafe|fs_|crash|unhealthy|ekf.*(fail|variance)|brownout/i.test(text)) state.failsafe = true;
          const isFs = /failsafe|fs_|crash|unhealthy|ekf.*(fail|variance)|brownout/i.test(text);
          addEvent(isFs ? 'failsafe' : 'status',
            isFs || sev <= 3 ? 'fail' : (sev <= 4 ? 'review' : 'info'),
            state.tSec, text, 'STATUSTEXT severity ' + (SEVERITY[sev] || sev));
        }
      }
      i = end;    }
    if (carryFrom >= 0) carry = bytes.slice(carryFrom);
    else if (i < bytes.length) carry = bytes.slice(i);
    else carry = new Uint8Array(0);
  }

  function finish() {
    if (carry.length >= 2 && (carry[0] === V1 || carry[0] === V2)) {
      const len = carry[1];
      const end = carry[0] === V1
        ? 8 + len
        : 12 + len + ((carry[2] & 0x01) ? 13 : 0);
      if (end > carry.length) state.truncated = true;
    }
    carry = new Uint8Array(0);
    if (!state.firmware) {
      const fw = state.status.find(s => /ArduCopter|ArduPlane|ArduRover|ArduSub|PX4|Mission Planner/i.test(s.text));
      if (fw) state.firmware = fw.text;
    }
    return state;
  }
  return { push, finish };
}

  function makeReport(state, fileName, fileBytes) {
    const findings = [];
    const add = (severity, title, at, detail, message) => findings.push({ severity, title, atSeconds: at, detail: detail || '', message: message || null });

    if (!state.knownFrames) {
      return {
        ok: false,
        error: 'This does not look like a MAVLink telemetry .tlog — no standard telemetry messages were found. ' +
               'A DataFlash .bin from the flight controller is the file this reader can always analyse.',
      };
    }

    if (state.maxRoll > 60) add('fail', 'Roll exceeded 60°', state.maxRollAt, 'Peak roll ' + state.maxRoll.toFixed(1) + '°.', 'ATTITUDE');
    else if (state.maxRoll > 45) add('review', 'Roll exceeded 45°', state.maxRollAt, 'Peak roll ' + state.maxRoll.toFixed(1) + '°.', 'ATTITUDE');
    if (state.maxPitch > 60) add('fail', 'Pitch exceeded 60°', state.maxPitchAt, 'Peak pitch ' + state.maxPitch.toFixed(1) + '°.', 'ATTITUDE');
    else if (state.maxPitch > 45) add('review', 'Pitch exceeded 45°', state.maxPitchAt, 'Peak pitch ' + state.maxPitch.toFixed(1) + '°.', 'ATTITUDE');

    if (state.minCell != null) {
      if (state.minCell < 3.4) add('fail', 'Battery cell collapsed', state.minCellAt, 'Lowest cell ' + state.minCell.toFixed(2) + ' V.', 'BATTERY_STATUS');
      else if (state.minCell < 3.6) add('review', 'Battery cell low', state.minCellAt, 'Lowest cell ' + state.minCell.toFixed(2) + ' V.', 'BATTERY_STATUS');
    }
    if (state.lastFix != null && state.lastFix < 3) {
      add('review', 'No 3D GPS fix at the end', null, 'The last GPS message reported fix type ' + state.lastFix + '.', 'GPS_RAW_INT');
    } else if (state.minSats != null && state.minSats < 6) {
      add('review', 'Low satellite count', null, 'The lowest count seen was ' + state.minSats + '.', 'GPS_RAW_INT');
    }
    if (state.failsafe) add('review', 'Failsafe or unhealthy status reported', null, 'A STATUSTEXT message named a failsafe, crash or unhealthy condition.', 'STATUSTEXT');

    const badStatus = state.status.filter(s => s.severity <= 3).slice(0, 8);
    badStatus.forEach(s => add('review', 'Firmware ' + (SEVERITY[s.severity] || 'error').toLowerCase() + ' message', s.at, s.text, 'STATUSTEXT'));

    if (!findings.length) add('info', 'No threshold crossed', null, 'Attitude, battery and GPS stayed inside the telemetry limits this reader checks.', null);

    const verdict = findings.some(f => f.severity === 'fail') ? 'FAIL'
                  : findings.some(f => f.severity === 'review') ? 'REVIEW' : 'PASS';
    const duration = (state.tMin != null && state.tMax != null && state.tMax >= state.tMin)
      ? (state.tMax - state.tMin) : null;

    return {
      ok: true,
      kind: 'tlog',
      fileName: fileName || '',
      fileBytes: fileBytes || 0,
      verdict: verdict,
      meta: {
        firmware: state.firmware || (state.autopilot ? state.autopilot + ' telemetry' : 'MAVLink telemetry'),
        vehicle: state.vehicleType || 'not reported',
        durationSeconds: duration,
        frames: state.frames,
        skippedBytes: state.skipped,
        truncated: state.truncated,
        messages: Object.keys(state.counts).sort((a, b) => state.counts[b] - state.counts[a])
          .slice(0, 10).map(n => ({ name: n, count: state.counts[n] })),
      },
      findings,
      tlog: {
        maxRoll: state.maxRoll, maxPitch: state.maxPitch,
        maxClimb: state.maxClimb, maxSpeed: state.maxSpeed,
        minCell: state.minCell, minSats: state.minSats, lastFix: state.lastFix,
        modeChanges: state.modeChanges,
        modes: state.modes.map(m => (state.autopilot === 'ArduPilot' && ARDUPILOT_MODES[m]) ? ARDUPILOT_MODES[m] : ('mode ' + m)),
        modeSequence: state.modes,
        status: state.status.slice(0, 20),
        hasAttitude: state.counts.ATTITUDE > 0,
        hasBattery: state.counts.BATTERY_STATUS > 0,
        hasGps: state.counts.GPS_RAW_INT > 0,
      },
      events: state.events.sort((a, b) => (a.t == null ? -1 : a.t) - (b.t == null ? -1 : b.t)),
      series: state.series.finish(),
    };
  }

  // Stream the file in bounded slices so a large .tlog never has to exist whole
  // in the tab's memory. File-like objects without slice() still work through
  // the single arrayBuffer fallback.
  async function analyseFile(file, onProgress) {
    const scanner = createScanner();
    const total = Number(file && file.size) || 0;
    if (file && typeof file.slice === 'function' && total > 0) {
      for (let at = 0; at < total; at += CHUNK) {
        const end = Math.min(at + CHUNK, total);
        const buf = await file.slice(at, end).arrayBuffer();
        scanner.push(new Uint8Array(buf));
        if (onProgress) onProgress(Math.min(1, end / total));
        if (total > CHUNK) await new Promise(resolve => setTimeout(resolve, 0));
      }
    } else {
      const bytes = new Uint8Array(await file.arrayBuffer());
      scanner.push(bytes);
      if (onProgress) onProgress(1);
    }
    return makeReport(scanner.finish(), file.name, total || 0);
  }

  function analyseBuffer(buffer, fileName) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const scanner = createScanner();
    scanner.push(bytes);
    return makeReport(scanner.finish(), fileName || '', bytes.length);
  }

  // Streaming entry for the IR-folder range reader: feed chunks as they arrive
  // and get the finished report from finish(). meta = { fileName, fileBytes }.
  function createAnalysisStream(meta) {
    const scanner = createScanner();
    const info = meta || {};
    return {
      push(chunk) {
        scanner.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
      },
      finish(override) {
        const m = override || info;
        return makeReport(scanner.finish(), m.fileName || m.name || '', Number(m.fileBytes || m.size) || 0);
      },
    };
  }

  return { analyseFile, analyseBuffer, createAnalysisStream, VERSION: '1.2.0' };
})();
