// Smoke test for the profile-photo feature.
//
//   node tools/smoke-photo.mjs
//
// The crop UI cannot be driven in Node, so this pins the CONTRACT that is easy to
// break while editing: the shared editor is loaded by both surfaces, it produces a
// square JPEG, and the two visibility rules (employee photo never to a customer,
// the support identity is a logo) stay enforced by the backend rather than only by
// the screen.

import fs from 'node:fs';
import { makeReporter } from './harness.mjs';

const r = makeReporter();
const read = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = read('app.js');
const portal = read('portal.js');
const photo = read('photo.js');
const index = read('index.html');
const customer = read('customer.html');
const sw = read('sw.js');
const backend = read('backend.gs');
const code = backend.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const fn = name => {
  const at = code.search(new RegExp('function\\s+' + name + '\\s*\\('));
  if (at < 0) return '';
  const rest = code.slice(at);
  const end = rest.indexOf('\n}');
  return end < 0 ? rest : rest.slice(0, end + 2);
};

r.head('the editor is shared, not duplicated');

r.ok('photo.js exposes ProfilePhoto.openEditor as a classic script',
  /window\.ProfilePhoto\s*=\s*\{\s*openEditor/.test(photo));

r.ok('both surfaces load photo.js before their own script',
  index.indexOf('<script src="photo.js"></script>') > -1 &&
  index.indexOf('<script src="photo.js"></script>') < index.indexOf('<script src="app.js"></script>') &&
  customer.indexOf('<script src="photo.js"></script>') > -1 &&
  customer.indexOf('<script src="photo.js"></script>') < customer.indexOf('<script src="portal.js"></script>'));

const appVersion = (app.match(/const APP_VERSION = '(v\d+)'/) || [])[1] || '';
r.ok('the service worker precaches photo.js and carries the current build number',
  /'\.\/photo\.js'/.test(sw) && !!appVersion &&
  sw.includes(`CACHE_NAME = 'ipassbook-${appVersion}'`), appVersion);

r.ok('the editor crops a square JPEG at a retina size',
  /toDataURL\('image\/jpeg'/.test(photo) &&
  /canvas\.width = OUT/.test(photo) && /var OUT = 384/.test(photo) &&
  /type="range"/.test(photo) && /pointermove/.test(photo));

r.ok('staff can upload, remove and see their own photo',
  /id="profile-photo-btn"/.test(app) &&
  /function openProfilePhotoEditor/.test(app) &&
  /action=getProfilePhoto/.test(app) &&
  /saveProfilePhoto/.test(app) &&
  /deleteProfilePhoto/.test(app) &&
  /function renderUserAvatar/.test(app) &&
  /photoLogo/.test(app));

r.ok('the portal has the same editor on its company menu',
  /data-detail="photo"/.test(portal) &&
  /function openPortalPhoto/.test(portal) &&
  /getProfilePhoto/.test(portal) &&
  /saveProfilePhoto/.test(portal) &&
  /deleteProfilePhoto/.test(portal) &&
  /who-avatar/.test(portal));

r.head('the visibility rules are the backend\'s, not the screen\'s');

r.ok('the support identity is a logo for every viewer',
  /PROFILE_LOGO_EMAIL/.test(code) &&
  /logo: true/.test(fn('getProfilePhoto')));

r.ok('the support identity cannot be replaced by a personal photo',
  /authEmail === PROFILE_LOGO_EMAIL/.test(fn('saveProfilePhoto')));

r.ok('a customer gets no employee photo',
  /role !== 'customer'/.test(fn('getProfilePhoto')) &&
  /hidden: true/.test(fn('getProfilePhoto')));

r.ok('a customer may see their own company, never another',
  /customerCompany\(targetEmail\)/.test(fn('getProfilePhoto')) &&
  /targetCompany === requester\.customerOf/.test(fn('getProfilePhoto')));

r.ok('the signature check masks Apps Script\'s signed bytes',
  /\(bytes\[0\] & 255\) === 0xFF/.test(fn('saveProfilePhoto')) &&
  /\(bytes\[0\] & 255\) === 0x89/.test(fn('saveProfilePhoto')));

r.ok('the photo is served from the private store, with no public sharing',
  /PROFILE_PHOTO_FOLDER = 'profile-photos'/.test(code) &&
  /getStoreSubfolder\(PROFILE_PHOTO_FOLDER/.test(code) &&
  !/setSharing|ANYONE_WITH_LINK/.test(fn('saveProfilePhoto')) &&
  !/setTrashed|deleteFile/.test(fn('saveProfilePhoto')) &&
  !/setTrashed|deleteFile/.test(fn('deleteProfilePhoto')));

r.finish();
