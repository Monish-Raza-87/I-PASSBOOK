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
  const CHUNK = 4 * 1024 * 1024;

  const MSG = {
    0:   { name: 'HEARTBEAT',            len: 9 },
    1:   { name: 'SYS_STATUS',           len: 31 },
    24:  { name: 'GPS_RAW_INT',          len: 30 },
    30:  { name: 'ATTITUDE',             len: 28 },
    33:  { name: 'GLOBAL_POSITION_INT',  len: 28 },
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

  // Walk the stream and keep only what the report needs. Every count is bounded by
  // the file, so a long tlog cannot grow this beyond a few maps and samples.
  function scan(bytes) {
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

    let i = 0;
    while (i < bytes.length - 1) {
      const magic = bytes[i];
      if (magic !== V1 && magic !== V2) { i++; state.skipped++; continue; }

      let len, msgid, payloadAt, end;
      if (magic === V1) {
        len = bytes[i + 1];
        msgid = bytes[i + 5];
        payloadAt = i + 6;
        end = i + 8 + len;
      } else {
        len = bytes[i + 1];
        const incompat = bytes[i + 2];
        msgid = bytes[i + 7] | (bytes[i + 8] << 8) | (bytes[i + 9] << 16);
        payloadAt = i + 10;
        end = i + 12 + len + ((incompat & 0x01) ? 13 : 0);
      }
      if (!Number.isFinite(len) || len < 0 || end > bytes.length) {
        // A real frame cut off at EOF is worth saying; a random 0xFD in the stream
        // is not. Only the former leaves no room for the rest of its own frame.
        if (i + len + 12 > bytes.length) state.truncated = true;
        i++;
        continue;
      }

      const def = MSG[msgid];
      if (!def) { state.unknown++; state.frames++; i = end; continue; }
      state.frames++;
      state.knownFrames++;
      count(def.name);

      if (def.name === 'ATTITUDE' && len >= 16) {
        const v = dv(bytes, payloadAt, len);
        const t = v.getUint32(0, true) / 1000;
        const roll = Math.abs(v.getFloat32(4, true) * 180 / Math.PI);
        const pitch = Math.abs(v.getFloat32(8, true) * 180 / Math.PI);
        noteTime(t);
        if (state.firstAttitudeAt == null) state.firstAttitudeAt = t;
        if (roll > state.maxRoll) { state.maxRoll = roll; state.maxRollAt = t; }
        if (pitch > state.maxPitch) { state.maxPitch = pitch; state.maxPitchAt = t; }
      } else if (def.name === 'VFR_HUD' && len >= 20) {
        const v = dv(bytes, payloadAt, len);
        const speed = v.getFloat32(4, true);
        const climb = v.getFloat32(16, true);
        if (Number.isFinite(speed)) state.maxSpeed = state.maxSpeed == null ? speed : Math.max(state.maxSpeed, speed);
        if (Number.isFinite(climb)) {
          const abs = Math.abs(climb);
          state.maxClimb = state.maxClimb == null ? abs : Math.max(state.maxClimb, abs);
        }
      } else if (def.name === 'BATTERY_STATUS' && len >= 26) {
        const v = dv(bytes, payloadAt, len);
        let cell = null;
        for (let k = 0; k < 10; k++) {
          const mv = v.getUint16(5 + k * 2, true);
          if (mv > 0 && (cell == null || mv < cell)) cell = mv;
        }
        if (cell != null) {
          const volts = cell / 1000;
          if (state.minCell == null || volts < state.minCell) {
            state.minCell = volts;
            state.minCellAt = state.tSec;
          }
        }
      } else if (def.name === 'GPS_RAW_INT' && len >= 30) {
        const v = dv(bytes, payloadAt, len);
        const fix = v.getUint8(28);
        const sats = v.getUint8(29);
        state.lastFix = fix;
        state.fixCounts[fix] = (state.fixCounts[fix] || 0) + 1;
        if (sats > 0 && (state.minSats == null || sats < state.minSats)) state.minSats = sats;
        if (!state.tMin && v.getBigUint64) {
          const us = Number(v.getBigUint64(0, true));
          if (us > 0) noteTime(us / 1e6);
        }
      } else if (def.name === 'HEARTBEAT' && len >= 9) {
        const v = dv(bytes, payloadAt, len);
        const custom = v.getUint32(0, true);
        const type = v.getUint8(4);
        const ap = v.getUint8(5);
        if (!state.vehicleType) state.vehicleType = VEHICLE_TYPES[type] || ('type ' + type);
        if (!state.autopilot) state.autopilot = AUTOPILOTS[ap] || ('autopilot ' + ap);
        if (state.modes[state.modes.length - 1] !== custom) {
          state.modes.push(custom);
          state.modeChanges = Math.max(0, state.modes.length - 1);
        }
      } else if (def.name === 'STATUSTEXT' && len >= 51) {
        const sev = bytes[payloadAt];
        const text = readText(bytes, payloadAt + 1, 50);
        if (text) {
          state.status.push({ severity: sev, text: text, at: state.tSec });
          if (/failsafe|fs_|crash|unhealthy|ekf.*(fail|variance)|brownout/i.test(text)) state.failsafe = true;
        }
      }
      i = end;
    }

    if (!state.firmware) {
      const fw = state.status.find(s => /ArduCopter|ArduPlane|ArduRover|ArduSub|PX4|Mission Planner/i.test(s.text));
      if (fw) state.firmware = fw.text;
    }
    return state;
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
    };
  }

  // Whole-file read: a tlog is a stream and the reader keeps only aggregates, so
  // there is no second pass to make streaming worth its complexity. The caller
  // (the IR-folder path) already caps a log at 30 MB.
  async function analyseFile(file, onProgress) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (onProgress) onProgress(1);
    const report = makeReport(scan(bytes), file.name, file.size);
    return report;
  }

  function analyseBuffer(buffer, fileName) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return makeReport(scan(bytes), fileName || '', bytes.length);
  }

  return { analyseFile, analyseBuffer, VERSION: '1.0.0' };
})();
