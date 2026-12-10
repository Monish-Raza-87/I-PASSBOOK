// Encode the three product films for the landing background.
//
//   node tools/encode-films.mjs
//
// Reads the masters from Product Videos/ (not in git — 95–248 MB each) and
// writes the web loops + poster frames the landing page fetches:
//
//   docs/films/sigma100.mp4    12.3 MB   0:41
//   docs/films/sigma25g.mp4     9.8 MB   0:42
//   docs/films/sigma25pro.mp4  32.0 MB   1:48
//   docs/films/<name>-poster.jpg        (frame 0, 1440 wide, ~20–125 KB)
//
// Settings and why:
//   -an              the films are silent backgrounds; the masters carry an
//                    AAC track at ~317 kbps that nothing would ever play.
//   crf 25           x264's quality target, capped at 2.6 Mbps. The masters are
//                    ~19 Mbps, which is editing territory; at 2.4 Mbps 1080p
//                    the picture holds and a visit costs one film, not 250 MB.
//   preset slow      better quality per byte for a file built once.
//   gop 60           a closed 2 s GOP so the loop restart never glitches.
//   +faststart       moov atom first, so streaming playback can begin early.
//   poster from the encoded file at frame 0 — the landing shows this poster
//   until the first video frame is decoded, so the two are the same picture.
//
// AV1 was tried and dropped: at matched quality SVT-AV1 came out no smaller
// than x264 here (15.0 MB at CRF 34 vs 12.3 MB at CRF 25) for a second encode
// and a second <source>. One codec, H.264 High, everywhere.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'Product Videos');
const OUT = path.join(ROOT, 'docs', 'films');

const FILMS = [
  { src: 's100-the-enterprise-grade-powerhouse.mp4', out: 'sigma100' },
  { src: 's25g_payload_versatility.mp4', out: 'sigma25g' },
  { src: 's25pro-next-gen-aerial-intelligence.mp4', out: 'sigma25pro' }
];

function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => reject(new Error('ffmpeg not found on PATH — install it, then rerun: ' + e.message)));
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.split('\n').slice(-6).join('\n')))));
  });
}

const mb = (file) => (fs.statSync(file).size / 1048576).toFixed(1) + ' MB';

async function main() {
  if (!fs.existsSync(SRC)) {
    console.error('Product Videos/ is missing. Put the three masters there first.');
    process.exit(1);
  }
  fs.mkdirSync(OUT, { recursive: true });

  for (const film of FILMS) {
    const input = path.join(SRC, film.src);
    if (!fs.existsSync(input)) {
      console.warn('skip (not there): ' + film.src);
      continue;
    }
    const video = path.join(OUT, film.out + '.mp4');
    const poster = path.join(OUT, film.out + '-poster.jpg');

    process.stdout.write(film.out + ' … ');
    const t0 = Date.now();
    await ffmpeg([
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', input,
      '-map', '0:v:0', '-an',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '25',
      '-maxrate', '2600k', '-bufsize', '5200k',
      '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p',
      '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
      '-movflags', '+faststart', video
    ]);
    await ffmpeg([
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', video, '-frames:v', '1', '-vf', 'scale=1440:-2', '-q:v', '4', poster
    ]);
    console.log(mb(video) + ' + poster ' + Math.round(fs.statSync(poster).size / 1024) + ' KB  (' + Math.round((Date.now() - t0) / 1000) + 's)');
  }
  console.log('\nDone. These files are gitignored: they are build output.');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
