// Smoke test for the installable mobile app layer.
//
//   node tools/smoke-mobile.mjs
//
// The web app has always been a PWA, but it is also a staff tool, a customer portal and
// four standalone pages. This suite pins the mobile-app additions that are invisible
// until they are wrong: the manifest that gives the installed icon its identity, the
// install prompt on both pages that mount the app, the service-worker shell entry, and
// the customer portal's offline report draft.

import fs from 'node:fs';
import { makeReporter } from './harness.mjs';

const r = makeReporter();
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

const manifest = JSON.parse(read('../manifest.json'));
const indexHtml = read('../index.html');
const customerHtml = read('../customer.html');
const swJs = read('../sw.js');
const pwaJs = read('../pwa.js');
const portalJs = read('../portal.js');
const landingJs = read('../landing.js');
const landingCss = read('../landing.css');
const deploy = read('./deploy-ghpages.mjs');

r.head('the installed app has one identity and a scope');

r.ok('the manifest names the app, its start page and its scope',
  manifest.name === 'I-PASSBOOK Indrones' &&
  manifest.start_url === './index.html' &&
  manifest.scope === './' &&
  manifest.id === './' &&
  manifest.display === 'standalone');

r.ok('it declares the app shortcuts that open the customer portal',
  Array.isArray(manifest.shortcuts) &&
  manifest.shortcuts.some(s => /customer\.html\?route=support\/new/.test(s.url)) &&
  manifest.shortcuts.some(s => /customer\.html\?route=support\/history/.test(s.url)));

r.ok('the installed web app is declared, so a browser tab can tell it is installed',
  Array.isArray(manifest.related_applications) &&
  manifest.related_applications.some(a => a.platform === 'webapp' && /manifest\.json$/.test(a.url)));

r.ok('the icons stay the two the app already ships',
  manifest.icons.map(i => i.src).join(',') === 'assets/icon-192.png,assets/icon-512.png');

r.head('the launch screen is synchronised on a phone');
r.ok('the installed splash and status bar are the dark landing colour, not white',
  manifest.background_color === '#0b0d0c' && manifest.theme_color === '#0b0d0c');
r.ok('the launch film fills a phone with a wall of landscape product tiles',
  /applyPhoneWall/.test(landingJs) && /\.lf-tile\s*\{[\s\S]*?height:\s*56\.25vw/.test(landingCss) &&
  /id="landing-film-wall"/.test(indexHtml) &&
  /sigma25g-mobile\.mp4/.test(indexHtml) && /sigma25pro-mobile\.mp4/.test(indexHtml) &&
  /a phone shows a wall of four 16:9 landscape/.test(landingJs));
r.ok('the phone wall follows the connection: good 4G/5G all, poor 4G/3G first film, 2G/Save-Data posters',
  /effectiveType/.test(landingJs) && /slow-2g/.test(landingJs) && /downlink/.test(landingJs) &&
  /down < 1\.5/.test(landingJs) && /rtt > 300/.test(landingJs) && /saveData/.test(landingJs) &&
  /var allowed = mode === 'full' \? tiles\.length : mode === 'lite' \? 1 : 0/.test(landingJs));
r.ok('the poster stays centre/cover at every size, and the safe areas are respected',
  /background-size:\s*cover/.test(landingCss) && /background-position:\s*center/.test(landingCss) &&
  /env\(safe-area-inset-top/.test(landingCss) && /env\(safe-area-inset-bottom/.test(landingCss));

r.head('both pages that mount the app can install and resume it');

r.ok('index.html loads the install layer before app.js',
  indexHtml.indexOf('src="pwa.js"') > -1 &&
  indexHtml.indexOf('src="pwa.js"') < indexHtml.indexOf('src="app.js"'));

r.ok('customer.html is a standalone entry too: manifest, iOS tags and the install layer',
  /rel="manifest" href="manifest\.json"/.test(customerHtml) &&
  /apple-touch-icon/.test(customerHtml) &&
  /apple-mobile-web-app-capable/.test(customerHtml) &&
  /viewport-fit=cover/.test(customerHtml) &&
  /src="pwa\.js"/.test(customerHtml));

r.ok('the install prompt is standalone-aware, iOS-aware, dismissible and test-safe',
  /display-mode: standalone/.test(pwaJs) &&
  /beforeinstallprompt/.test(pwaJs) &&
  /appinstalled/.test(pwaJs) &&
  /Add to Home Screen/.test(pwaJs) &&
  /ipb_install_dismissed_until/.test(pwaJs) &&
  /navigator\.webdriver/.test(pwaJs) &&
  /HeadlessChrome/.test(pwaJs));

r.ok('both doors declare the Android install capability',
  /name="mobile-web-app-capable"/.test(indexHtml) &&
  /name="mobile-web-app-capable"/.test(customerHtml));

r.ok('iOS Chrome is told to use Safari, because Add to Home Screen there is a bookmark',
  /isIosNonSafari/.test(pwaJs) &&
  /Open this page in Safari/.test(pwaJs));

r.ok('a browser tab that is already installed is told to open the home-screen app',
  /getInstalledRelatedApps/.test(pwaJs) &&
  /Open the installed app/.test(pwaJs));

r.ok('the install layer is served, precached and cannot fall out of the deploy',
  /'pwa\.js'/.test(deploy) &&
  /'\.\/pwa\.js'/.test(swJs));

r.head('the portal survives a lost connection');

r.ok('the service worker falls back to the page the device actually opened',
  /cache\.match\(req, \{ ignoreSearch: true \}\)/.test(swJs) &&
  /caches\.match\('\.\/index\.html'\)/.test(swJs));

r.ok('the report form keeps a draft, restores it, and clears it on a successful submit',
  /ipbc_report_draft_v1/.test(portalJs) &&
  /readReportDraft/.test(portalJs) &&
  /writeReportDraft/.test(portalJs) &&
  /restoreReportDraft/.test(portalJs) &&
  /localStorage\.removeItem\(DRAFT_KEY\)/.test(portalJs) &&
  /Re-attach any evidence files/.test(portalJs));

r.ok('...and an app shortcut can name a customer route without a hash',
  /new URLSearchParams\(location\.search\)\.get\('route'\)/.test(portalJs));

r.ok('...and the mobile install layer never writes the customer session keys',
  !/ipbc_session|ipbc_user/.test(pwaJs));

r.finish();
