// One-shot: inline the deck's screenshots as data URIs, so the HTML is one
// portable file (send it, copy it, present from it) with no shots/ folder.
//
//   node tools/inline-deck-shots.mjs

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const FILE = path.join(ROOT, 'docs', 'I-PASSBOOK Functionality Deck.html');
let html = fs.readFileSync(FILE, 'utf8');

const cache = {};
let count = 0;
html = html.replace(/src="shots\/([^"]+\.png)"/g, (match, name) => {
  if (!cache[name]) {
    const file = path.join(ROOT, 'docs', 'shots', name);
    if (!fs.existsSync(file)) {
      console.warn('missing shot: ' + name);
      cache[name] = match;
    } else {
      cache[name] = 'src="data:image/png;base64,' + fs.readFileSync(file).toString('base64') + '"';
      count++;
    }
  }
  return cache[name];
});

fs.writeFileSync(FILE, html);
console.log('inlined ' + count + ' screenshots; deck is now ' +
  (fs.statSync(FILE).size / 1024 / 1024).toFixed(2) + ' MB');
