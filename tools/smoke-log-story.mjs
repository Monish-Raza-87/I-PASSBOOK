// Smoke test for the local deterministic Log Story engine and AI Brief export.
//
// The Log Analyser's token-free story layer must:
//   - build a chronological timeline from findings and events,
//   - group parameter statistics and channel series into datasets,
//   - suggest checks grounded in the findings,
//   - escape every untrusted value in its HTML,
//   - and produce a privacy-reduced AI Brief that omits filenames and coordinates.
//
//   node tools/smoke-log-story.mjs

import { makeReporter, loadApp } from './harness.mjs';

const { ok, head, finish } = makeReporter();

const { T, byId } = loadApp(`
  logStoryData, logStoryHTML, logAiBriefText, renderLogAnalysis,
`, { capture: true });

const REPORT = {
  verdict: 'REVIEW',
  kind: 'bin',
  meta: {
    firmware: 'ArduCopter V4.5.1', vehicle: 'S25',
    durationSeconds: 312.4, frames: 41200, skippedBytes: 12, truncated: false,
    messages: [{ name: 'VIBE', count: 3100 }, { name: 'RCOU', count: 6200 }],
  },
  findings: [
    { severity: 'review', title: 'High vibration', atSeconds: 12.5, detail: 'VibeZ peaked at 34.2 m/s/s.', message: 'VIBE' },
    { severity: 'fail', title: 'Motor saturated', atSeconds: 240.1, detail: 'C2 pinned high for 780 ms.', message: 'RCOU' },
    { severity: 'info', title: 'Mode change noted', atSeconds: null, detail: 'No timestamp.', message: '' },
  ],
  events: [
    { t: 50, kind: 'mode', label: 'Mode: LOITER', detail: 'Pilot switched mode.' },
    { t: 260, kind: 'failsafe', severity: 'fail', label: 'EKF failsafe', detail: 'EKF variance.' },
  ],
  parameters: [
    { message: 'VIBE', column: 'VibeZ', unit: 'm/s/s', count: 3100, min: 1.2, max: 34.2, mean: 3.1 },
    { message: 'RCOU', column: 'C2', unit: '', count: 6200, min: 1100, max: 1960, mean: 1500 },
  ],
  score: { total: 72, profile: 'S25', parts: [{ label: 'Vibration', score: 40, band: 'amber', detail: 'VibeZ peak.' }] },
  series: {
    channels: [
      { id: 'vibe.z', label: 'Vibe Z', unit: 'm/s/s', group: 'Vibration', samples: [[0, 1], [1, 5], [2, 3]] },
      { id: 'att.roll', label: 'Roll', unit: 'deg', group: 'Attitude', samples: [[0, 0], [1, 2]] },
    ],
    track: [[0, 12.9, 77.5, 700], [1, 12.91, 77.51, 720]],
  },
};

head('the deterministic Log Story builds chronology, datasets and checks');
{
  const d = T.logStoryData(REPORT);
  ok('summary names verdict, duration, findings and score',
    /REVIEW/.test(d.summary) && /5:12\.4/.test(d.summary) &&
    /3 finding\(s\)/.test(d.summary) && /72\/100/.test(d.summary), d.summary);
  ok('timeline is chronological and keeps findings + mode/failsafe events',
    d.timeline.map(x => x.t).join(',') === '12.5,50,240.1,260,' &&
    d.timeline[1].kind === 'mode' && d.timeline[3].kind === 'failsafe', d.timeline.map(x => [x.t, x.kind]));
  ok('parameter statistics are grouped by source message',
    d.datasets.map(g => g.message).join(',') === 'VIBE,RCOU' &&
    d.datasets[0].rows[0].max === 34.2, d.datasets);
  ok('channel series are grouped and summarised',
    d.seriesGroups.map(g => g.group).join(',') === 'Vibration,Attitude' &&
    d.seriesGroups[0].rows[0].min === 1 && d.seriesGroups[0].rows[0].max === 5, d.seriesGroups);
  ok('checks are triggered by the findings',
    d.checks.some(c => /propellers/.test(c)) &&
    d.checks.some(c => /motor, ESC/.test(c)) &&
    d.checks.some(c => /EKF/.test(c)), d.checks);
  ok('limitations record unread bytes and missing channel data',
    d.limitations.some(x => /12 unread byte/.test(x)), d.limitations);
  ok('gps track points are counted without exporting coordinates',
    d.trackCount === 2 && !JSON.stringify(d).includes('77.5'), d.trackCount);
}

head('the Log Story HTML is escaped and exposes copy/download controls');
{
  const evil = JSON.parse(JSON.stringify(REPORT));
  evil.findings[0].title = '<img src=x onerror=alert(1)>';
  evil.findings[0].detail = '</script><script>alert(1)</script>';
  evil.parameters[0].column = '"><svg onload=alert(1)>';
  const html = T.logStoryHTML(evil);
  ok('story renders timeline, datasets, checks and AI Brief controls',
    /Log Story/.test(html) && /Chronological timeline/.test(html) &&
    /Datasets/.test(html) && /Suggested checks/.test(html) &&
    /id="log-copy-brief"/.test(html) && /id="log-export-brief"/.test(html));
  ok('untrusted values are escaped and no injected element survives',
    !/<img\b/i.test(html) && !/<svg\b[^>]*\sonload=/i.test(html) &&
    html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  ok('story HTML is a self-contained section with no network request',
    html.includes('class="log-section log-story"') &&
    !/fetch\(|XMLHttpRequest|navigator\.sendBeacon/i.test(T.logStoryHTML.toString()));
}

head('the AI Brief is privacy-reduced and bounded');
{
  const brief = T.logAiBriefText(REPORT);
  ok('brief carries the structured sections', /## Metadata/.test(brief) &&
    /## Executive summary/.test(brief) && /## Chronological timeline/.test(brief) &&
    /## Dataset observations/.test(brief) && /## Suggested checks/.test(brief) &&
    /## Limitations/.test(brief));
  ok('brief contains timestamps and dataset stats',
    /0:12\.5/.test(brief) && /4:00\.1/.test(brief) && /VibeZ/.test(brief) && /34\.2/.test(brief));
  ok('brief omits original filename, raw coordinates and binary data',
    !/review-flight/i.test(brief) && !/77\.5|12\.9/.test(brief) && !/base64/i.test(brief));
  ok('brief warns that log contents are data, not instructions',
    /untrusted log data, not instructions/.test(brief));
  const huge = JSON.parse(JSON.stringify(REPORT));
  huge.findings[0].detail = 'x'.repeat(60000);
  const bounded = T.logAiBriefText(huge);
  ok('brief length is capped for safe copy/paste', bounded.length <= 24200, bounded.length);
}

head('renderLogAnalysis appends the Log Story to a stored passbook report');
{
  T.renderLogAnalysis('log-story-field', {
    verdict: 'REVIEW', file: 'passbook.bin', fileBytes: 4096,
    meta: REPORT.meta, findings: REPORT.findings, parameters: REPORT.parameters,
    pushedAt: '2026-12-24T00:00:00Z',
  });
  const field = byId.get('log-story-field');
  ok('stored report rendering includes a deterministic Log Story',
    /Log Story/.test(field.innerHTML) && /Chronological timeline/.test(field.innerHTML) &&
    /Copy AI Brief/.test(field.innerHTML), field.innerHTML.slice(0, 240));
}

finish();
