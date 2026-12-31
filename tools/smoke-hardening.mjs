// Smoke test for the launch-hardening fixes:
//   - Section C IQC table columns cannot overlap on phone or narrow panes
//   - audio-note links are http(s)-only at render and write boundaries
//   - session teardown removes body-mounted overlays and the roster cache
//   - reporter spelling comparison is bounded
//   - chat attachment blobs cannot become same-origin executables
//   - the vendored-SVG sanitizer is quote-aware
//
//   node tools/smoke-hardening.mjs

import fs from 'node:fs';
import { loadApp, makeReporter } from './harness.mjs';

const r = makeReporter();
const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const indexHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const views = fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8');
const backend = fs.readFileSync(new URL('../backend.gs', import.meta.url), 'utf8');
const chat = fs.readFileSync(new URL('../chat.js', import.meta.url), 'utf8');
const chatServer = fs.readFileSync(new URL('./chat-server.mjs', import.meta.url), 'utf8');
const uiBuild = fs.readFileSync(new URL('./build-ui-options.mjs', import.meta.url), 'utf8');

r.head('Section C (Visual Inspection / IQC) columns stay inside their tracks');
r.ok('desktop tracks can shrink below their inputs content width',
  /\.iqc-table-header,\s*\.iqc-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1\.3fr\)\s*minmax\(0,\s*2\.2fr\)\s*104px\s*minmax\(0,\s*1\.5fr\)/.test(views) &&
  /\.iqc-table-header\s*>\s*\*,\s*\.iqc-row\s*>\s*\*\s*\{\s*min-width:\s*0;/.test(views));
r.ok('IQC cell text wraps and inputs cannot force a column wider than its track',
  /\.iqc-checks-cell\s*\{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere/.test(views) &&
  /\.iqc-row \.form-input\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;/.test(views));
r.ok('phones hide the four-column header and stack each IQC row as a card',
  /@media \(max-width: 639px\)\s*\{[\s\S]*?\.iqc-table-header\s*\{\s*display:\s*none;\s*\}[\s\S]*?\.iqc-row\s*\{[\s\S]*?grid-template-areas:\s*"zone result"\s*"checks checks"\s*"remark remark"/.test(views));
r.ok('the stacked card assigns each IQC field to its own area',
  /\.iqc-row > \.iqc-zone\s*\{\s*grid-area:\s*zone;\s*\}/.test(views) &&
  /\.iqc-row > \.iqc-checks-cell\s*\{\s*grid-area:\s*checks;\s*\}/.test(views) &&
  /\.iqc-row > \.iqc-result\s*\{\s*grid-area:\s*result;/.test(views) &&
  /\.iqc-row > \.iqc-remark\s*\{\s*grid-area:\s*remark;/.test(views));

r.head('voice-note links are restricted to http(s) URLs');
r.ok('renderer opens only a safeUrl and hides the link otherwise',
  /const safeLink = safeUrl\(note\.link\);\s*if \(safeLink\) \{ open\.href = safeLink; open\.hidden = false; \}\s*else \{ open\.setAttribute\('href', '#'\); open\.hidden = true; \}/.test(app));
r.ok('audio source URL helper and stored-link loaders pass through safeUrl',
  /function _audioDirectUrl\(link\) \{\s*const safe = safeUrl\(link\);/.test(app) &&
  /const rawLink = String\(value \|\| ''\)\.split\(','\)\[0\]\.trim\(\);/.test(app) &&
  /const link = safeUrl\(rawLink\);/.test(app) &&
  /const link = safeUrl\(String\(secFields\[f\.id \+ '_audio_links'\] \|\| ''\)\.split\(','\)\[0\]\.trim\(\)\);/.test(app));
r.ok('backend drops non-http(s) *_audio_links on save',
  /function sanitizeAudioLinksIn\(fields\)[\s\S]*?filter\(function \(x\) \{ return \/\^https\?:\\\/\\\/\/i\.test\(x\); \}\);[\s\S]*?delete fields\[k\];/.test(backend) &&
  /sanitizeAudioLinksIn\(fields\);/.test(backend));
r.ok('a javascript: voice-note URL becomes empty, while a Drive URL still resolves',
  (() => {
    const T = loadApp('_audioDirectUrl');
    return T._audioDirectUrl('javascript:alert(1)') === '' &&
      /^https:\/\/drive\.google\.com\/uc\?export=download&id=abc123$/.test(
        T._audioDirectUrl('https://drive.google.com/file/d/abc123/view'));
  })());

r.head('session teardown drops overlays and the device-wide roster cache');
r.ok('resetInMemorySessionState closes overlays and clears ACCESS_CACHE_KEY',
  /function resetInMemorySessionState\(\) \{[\s\S]{0,500}closeSessionOverlays\(\);[\s\S]{0,500}localStorage\.removeItem\(ACCESS_CACHE_KEY\);/.test(app));
r.ok('closeSessionOverlays removes the body-mounted modals, dock and menus',
  /function closeSessionOverlays\(\) \{/.test(app) &&
  ['access-modal', 'portal-admin-modal', 'user-menu', 'nudge-panel', 'quick-unlock-offer', 'ir-dock']
    .every(id => new RegExp("'" + id + "'").test(app.match(/function closeSessionOverlays\(\)[\s\S]*?\n\}/)[0])));
r.ok('backend filters non-Triage __IRS__ saves and preserves ratings + audio links',
  /function mergeIRWorkflowSave\(fields, existing, freshAccess\)/.test(backend) &&
  /freshAccess\.role !== 'admin' && !freshAccess\.triage/.test(backend) &&
  /if \(irNumber === '__IRS__'\) fields = mergeIRWorkflowSave\(fields, existing, freshAccess\);/.test(backend));

r.head('reporter spelling comparison is bounded');
r.ok('long public-form names skip the edit-distance comparison',
  /if \(ka\.length > 120 \|\| kb\.length > 120\) return false;/.test(app) &&
  /editDistance\(ka, kb, 2\) <= 2/.test(app));
r.ok('editDistance exits early past its limit and still computes short distances',
  (() => {
    const T = loadApp('editDistance, looksLikeSpellingVariant');
    return T.editDistance('kitten', 'sitting', 2) === 3 &&
      T.editDistance('abc', 'abd', 2) === 1 &&
      T.looksLikeSpellingVariant('a'.repeat(5000), 'b'.repeat(5000)) === false;
  })());

r.head('chat attachments cannot become same-origin executable blobs');
r.ok('client forces non-raster attachments to application/octet-stream',
  /ATT_IMAGE_MIME\.test\(att\.mime \|\| ''\) && ATT_IMAGE_MIME\.test\(blob\.type \|\| att\.mime \|\| ''\)/.test(chat) &&
  /'application\/octet-stream'/.test(chat));
r.ok('chat server serves only raster images inline, everything else as a nosniff attachment',
  /const isRaster = \/\^image\\\/\(png\|jpe\?g\|webp\|gif\)\$\/\.test\(rawMime\);/.test(chatServer) &&
  /'X-Content-Type-Options': 'nosniff'/.test(chatServer) &&
  /\(isRaster \? 'inline' : 'attachment'\)/.test(chatServer) &&
  /Content-Security-Policy/.test(chatServer));

r.head('vendored-SVG sanitizer is quote-aware');
r.ok('sanitizer walks tags and attributes instead of matching whitespace boundaries',
  /function parseSvgAttributes\(/.test(uiBuild) &&
  /const SVG_TAG_NAMES = \{/.test(uiBuild) &&
  /const SVG_ATTR_NAMES = \{/.test(uiBuild) &&
  /const SVG_VOID_TAGS = new Set/.test(uiBuild) &&
  /parseSvgAttributes\(src, j\)/.test(uiBuild));
r.ok('the build self-test covers a handler directly after a quoted attribute',
  /'<svg viewBox="0 0 1 1"><img src="#x"foo="y"onerror=alert\(1\)><\/svg>'/.test(uiBuild) &&
  /hasInlineHandler\('<img src="#x"foo="y"onerror=alert\(1\)>'\)/.test(uiBuild));

r.head('remaining account and auth hardening');
r.ok('Google ID exchange is not retried after the backend consumes the one-time token',
  /googleIdExchange: true/.test(app) && /CREDENTIAL_SPENDING_ACTIONS/.test(app));
r.ok('a failed Google sign-in opens the sign-in card and shows the real reason',
  /function showAuthErrorCard\(message\)/.test(app) &&
  /function handleGoogleCredential\(response\)[\s\S]{0,2200}showAuthErrorCard\(/.test(app) &&
  /function finishHandoff\(h\)[\s\S]{0,500}showAuthErrorCard\(h\.error\)/.test(app) &&
  /document\.body\.classList\.add\('login-open'\)/.test(app.match(/function showAuthErrorCard[\s\S]*?\n\}/)[0]) &&
  /Use Google account chooser instead/.test(indexHtml) &&
  /id="auth-google-chooser"/.test(indexHtml) &&
  /set\('auth-google-chooser', entry && gisOn && chooserOn\)/.test(app) &&
  /Trying the Google account chooser instead/.test(app) &&
  /submitGoogleSignIn\(\);[\s\S]{0,60}\}, 500\)/.test(app)) &&
  // GIS is the primary Google door on every device; the account chooser is always
  // a visible fallback, and GIS failure promotes it instead of leaving an empty slot.
  /const gisOn = googleIdConfigured\(\);/.test(app) &&
  /function showGoogleChooserFallback\(message\)/.test(app) &&
  /showGoogleChooserFallback\('Google button could not load/.test(app) &&
  /Continue with Google account chooser/.test(app) &&
  /opened = window\.open\(googleStartUrl\(\), '_blank'\)/.test(app) &&
  /if \(opened\)/.test(app) &&
  /location\.href = googleStartUrl\(\);/.test(app);
r.ok('Google ID tokens are consumed once so a captured token cannot be replayed',
  /function consumeGoogleIdToken\(idToken, expSec\)/.test(backend) &&
  /if \(!consumeGoogleIdToken\(params\.idToken, v\.exp\)\)/.test(backend) &&
  /return \{ email: usersKey\(info\.email\), exp: Number\(info\.exp\) \|\| 0 \};/.test(backend));
r.ok('a cooldown does not block the correct sign-in code',
  /var duringCooldown = !!\(lockedUntil && lockedUntil\.getTime\(\) > now\);/.test(backend) &&
  /if \(!duringCooldown\) \{/.test(backend));
r.ok('resend is checked only after the disabled-account gate',
  /if \(!u \|\| userField\(u, 'status'\)\.toLowerCase\(\) === 'disabled'\) \{\s*return \{ status: 'ok', otpRequired: true, codeSent: false, message: PWLESS_GENERIC_STAGE1 \};\s*\}\s*\/\/ A RESEND/.test(backend));

r.finish();
