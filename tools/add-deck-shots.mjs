// One-shot: put the captured app screenshots into the functionality deck.
//
//   node tools/add-deck-shots.mjs
//
// It replaces the third "Show this" card on the slides that have a real screen
// with a framed image from docs/shots. The deck is a static artifact; re-running
// this after editing the deck is safe because it finds the same third card.

import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve(import.meta.dirname, '..', 'docs', 'I-PASSBOOK Functionality Deck.html');
let html = fs.readFileSync(FILE, 'utf8');

// slide index (0-based) → [image, caption]
const SHOTS = {
  2:  ['signin', 'Two doors · one link'],
  3:  ['portal-home', 'Customer portal · landing'],
  4:  ['list', 'IRs · search and filters'],
  5:  ['ticket-report', 'IR detail · Report tab'],
  6:  ['ticket-report', 'IR detail · Overview above the tabs'],
  7:  ['section-a', 'Section A · Inward'],
  8:  ['section-b', 'Section B · Visual inspection'],
  9:  ['section-c', 'Section C · Investigation'],
  10: ['section-d', 'Section D · Costing'],
  11: ['section-e', 'Section E · Production'],
  12: ['section-f', 'Section F · Quality tests'],
  13: ['section-g', 'Section G · PDI / Dispatch'],
  14: ['section-a', 'Section A · autosave and completion'],
  15: ['section-c', 'Section C · evidence with captions'],
  16: ['allot', 'Allot CAPS · triage'],
  17: ['comments', 'Comments · tag and resolve'],
  18: ['history', 'History · who, when, old → new'],
  19: ['section-c', 'Section C · export at the foot'],
  20: ['insights', 'Insights · counts and filters'],
  21: ['log', 'Log analyser · pick a file'],
  22: ['ticket-report', 'IR detail · the evidence timeline'],
  23: ['portal-history', 'Portal · support history'],
  24: ['portal-home', 'Portal · tiles'],
  25: ['portal-home', 'Portal · company profile'],
  26: ['portal-mandates', 'Portal · mandates'],
  27: ['portal-home', 'Portal · support form'],
  28: ['photo', 'Profile photo · crop and zoom'],
  30: ['setup', 'Setup · Inspector and Postman'],
  31: ['signin', 'Two doors · two isolated sessions'],
  32: ['phone', 'The same app on a phone'],
};

// CSS: wider third column and the framed image
html = html.replace(
  '.fn-grid{display:grid;grid-template-columns:1.05fr 1.05fr .9fr;gap:12px}',
  '.fn-grid{display:grid;grid-template-columns:1fr 1fr 1.35fr;gap:12px}\n' +
  '  .fn-shot img{width:100%;height:auto;display:block;border:1px solid var(--line2);border-radius:8px;background:#fff}\n' +
  '  .fn-shot .cap{font-family:var(--mono);font-size:9px;letter-spacing:.07em;text-transform:uppercase;color:var(--dim);margin-top:6px;line-height:1.4}\n' +
  '  .fn-show .n{margin-bottom:8px}'
);

const blocks = html.match(/<section class="slide[\s\S]*?<\/section>/g) || [];
blocks.forEach((block, i) => {
  const shot = SHOTS[i];
  if (!shot) return;
  const gridStart = block.indexOf('<div class="fn-grid">');
  if (gridStart < 0) return;
  const tryStart = block.indexOf('<div class="try">', gridStart);
  if (tryStart < 0) return;
  const gridEnd = block.lastIndexOf('</div>', tryStart);
  const thirdStart = block.lastIndexOf('<div class="fn-card">', gridEnd);
  if (thirdStart < 0) return;
  const card = '<div class="fn-card fn-show"><span class="n">Show this</span>' +
    '<div class="fn-shot"><img src="shots/' + shot[0] + '.png" alt="">' +
    '<div class="cap">' + shot[1] + '</div></div></div>';
  const next = block.slice(0, thirdStart) + card + block.slice(gridEnd);
  html = html.replace(block, next);
});

fs.writeFileSync(FILE, html);
console.log('updated ' + path.relative(process.cwd(), FILE));
