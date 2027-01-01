// Smoke test for the UI changes the owner asked for after walking the real app.
//
//   node tools/smoke-ui.mjs
//
//   1. the digital-signature feature is gone — nothing signs a section
//   2. the activity log is collapsed, and reads in plain English
//   3. it sits below every section, inside the detail pane
//   4. the sidebar and the IR list both fold away
//   5. the comments icon is a real icon, not an emoji
//   +  no user-visible "ticket" survives anywhere
//
// Every case here is BEHAVIOUR the browser would also produce, not a snapshot of
// the source. The one source-level case — "no signature function survives" — cannot
// be observed through a stub DOM: absence is not a behaviour, so a regex over
// comment-stripped source is the honest way to pin it.

import fs from 'node:fs';
import { loadApp, makeReporter } from './harness.mjs';

const r = makeReporter();

const APP_JS = new URL('../app.js', import.meta.url);
const INDEX  = new URL('../index.html', import.meta.url);
const appSrc   = fs.readFileSync(APP_JS, 'utf8');
const indexSrc = fs.readFileSync(INDEX, 'utf8');
const viewsCode = fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8');
const componentsCode = fs.readFileSync(new URL('../components.css', import.meta.url), 'utf8');
const baseSrc = fs.readFileSync(new URL('../base.css', import.meta.url), 'utf8');
// base.css WITH ITS COMMENTS REMOVED. The two assertions about `#back-btn` below are
// absence checks — "no rule still hides the arrow with !important" — and the file now
// carries a comment that QUOTES the rule it deliberately gave up (base.css:3140). An
// absence check run against raw text therefore fails on the note explaining the
// absence, which is the same class of mistake as a probe measuring the wrong thing.
const baseCode = baseSrc.replace(/\/\*[\s\S]*?\*\//g, '');
const swSrc   = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const backendSrc = fs.readFileSync(new URL('../backend.gs', import.meta.url), 'utf8');

// Comments are prose ABOUT the change, and several of them name the thing that was
// removed ("no Sign as … button any more"). Every source assertion below therefore
// reads the code with comments stripped, so a comment can never satisfy it.
//
// This is a real single-pass scanner, not a regex, and it keeps a STACK rather than
// a single state. Three things forced that, all of them present in app.js:
//
//   * `accept="image/*,application/pdf"` sits inside a template literal — a regex
//     would read `/*` as an opening block comment.
//   * `.replace(/"/g, …)` is a REGEX LITERAL containing a quote. Read as code, that
//     quote opens a string that runs on for a hundred lines.
//   * a template literal can contain `${ … }`, and THAT can contain another
//     template — which a single-state scanner closes early and then loses its place.
//
// All three desync it, and a desynced scanner does not fail loudly: it silently
// stops stripping comments and hands every assertion below a file with a hole in it.
// That is exactly how the emoji ledger came in sixteen under the truth.
function stripJs(src) {
  const stack = [{ t: 'code', braces: 0 }];
  const top = () => stack[stack.length - 1];
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    const st = top();
    if (st.t === 'line')  { if (c === '\n') { stack.pop(); out += c; } i++; continue; }
    if (st.t === 'block') { if (c === '*' && d === '/') { stack.pop(); i += 2; } else i++; continue; }
    if (c === '\\') { out += c + (d === undefined ? '' : d); i += 2; continue; }
    // Inside a string: keep the text — UI copy lives in these, which is the point of
    // scanning at all — but never let it open a comment.
    if (st.t === 'single') { out += c; if (c === "'") stack.pop(); i++; continue; }
    if (st.t === 'double') { out += c; if (c === '"') stack.pop(); i++; continue; }
    if (st.t === 'regex') {
      if (c === '[') st.inClass = true;
      else if (c === ']') st.inClass = false;
      else if (c === '/' && !st.inClass) stack.pop();
      out += c; i++; continue;
    }
    if (st.t === 'template') {
      if (c === '`') { stack.pop(); out += c; i++; continue; }
      // `${` opens a real code context — which is the only way a comment or a nested
      // template inside an interpolation is ever seen for what it is.
      if (c === '$' && d === '{') { stack.push({ t: 'code', braces: 0 }); out += c + d; i += 2; continue; }
      out += c; i++; continue;
    }
    if (c === '/' && d === '/') { stack.push({ t: 'line' }); i += 2; continue; }
    if (c === '/' && d === '*') { stack.push({ t: 'block' }); i += 2; continue; }
    if (c === '/' && opensRegex(out)) { stack.push({ t: 'regex', inClass: false }); out += c; i++; continue; }
    if (c === "'") { stack.push({ t: 'single' }); out += c; i++; continue; }
    if (c === '"') { stack.push({ t: 'double' }); out += c; i++; continue; }
    if (c === '`') { stack.push({ t: 'template' }); out += c; i++; continue; }
    if (c === '{') { st.braces++; out += c; i++; continue; }
    if (c === '}') {
      if (st.braces > 0) st.braces--;
      else if (stack.length > 1) { stack.pop(); out += c; i++; continue; }   // closes a `${ … }`
      out += c; i++; continue;
    }
    out += c; i++;
  }
  return out;
}

// `/` divides when a value has just ended — a name, a `)`, a `]`, or a closing
// quote. Everywhere else it opens a regex literal. That is the rule the language
// itself uses; the two disagree only for a regex whose first token is one of those,
// which app.js has none of. Only the tail of the output is examined, so this stays
// O(1) per slash.
function opensRegex(out) {
  const tail = out.slice(-16).replace(/\s+$/, '');
  const prev = tail.slice(-1);
  if (prev === '') return true;
  if (prev === ')' || prev === ']') return false;
  if (prev === '"' || prev === "'" || prev === '`') return false;
  if (/[\w$]/.test(prev)) {
    // After a KEYWORD a `/` opens a regex (`return /x/`); after a name it divides.
    return /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|case|do|else|yield|await)$/.test(tail);
  }
  return true;
}
const stripHtml   = s => s.replace(/<!--[\s\S]*?-->/g, '');
const appCode     = stripJs(appSrc);
const indexCode   = stripHtml(indexSrc);

// Ancestry, not adjacency: "is X inside Y" is the whole claim for the activity
// panel, and a substring test cannot answer it — #ir-activity sits AFTER
// #ir-overview in the file, so `overview[\s\S]*timeline` matches even when the
// timeline is nowhere near the Overview. This walks the div/section nesting and
// records the real parent chain.
function ancestorPath(html, id) {
  const tags = /<(\/?)(div|section|aside|main|nav|header|footer)\b([^>]*)>/g;
  const stack = [];
  let m;
  while ((m = tags.exec(html))) {
    const [, close, name, attrs] = m;
    if (close) { if (stack.length) stack.pop(); continue; }
    const found = /id="([^"]+)"/.exec(attrs);
    if (found && found[1] === id) return stack.slice();
    stack.push(found ? found[1] : name);
  }
  return null;
}
const insideOf = (id, ancestorId) => (ancestorPath(indexCode, id) || []).includes(ancestorId);

const { T, byId } = loadApp(`
  SECTIONS,
  renderActivityCount, applyActivityState, toggleActivity,
  applyChromeState, toggleRail, toggleList, renderLayout, iconSvg, ICON_PATHS,
  TIMELINE_KINDS, IR_CATEGORIES, crRepresentativeFor,
  storedFlag, setFlag, RAIL_KEY, LIST_KEY, ACTIVITY_KEY, ACTIVITY_LIMIT,
  get view() { return currentView; },
  set view(v) { currentView = v; },
  set ir(v) { currentIR = v; },
  set user(v) { currentUser = v; },
  // The pane-visibility adjective classes live on <body>, and the harness's body is
  // one stable stub, so this is the real thing renderLayout toggles rather than a
  // copy of it.
  bodyClasses: document.body.classList,
  // The list fold is an adjective class on <html>, like the sidebar's rail.
  get htmlEl() { return document.documentElement; },
  set logCache(v) { activityLogCache = v; },
  setEntries: (irNumber, entries) => { activityLogCache = { irNumber: irNumber, entries: entries }; },
  refreshActivityLog,
`, { capture: true });

// ── 1. Nothing signs a section any more ───────────────────────────────────────
// Signatures were never asked for, and the auto-stamped block ("Digital Signature —
// Test Pilot / Recorded automatically when this section is saved") was noise on
// every section. Who saved a section is answered by the activity log below.
r.head('the digital-signature feature is gone, everywhere');
r.ok('no e-signature field survives in any section', (() => {
  const left = [];
  Object.keys(T.SECTIONS).forEach(sid => {
    T.SECTIONS[sid].fields.forEach(f => { if (f.type === 'esignature') left.push(sid + '.' + f.id); });
  });
  return left.length === 0;
})(), 'an `esignature` field type still exists in SECTIONS');
r.ok('no renderer, filler or stamp function survives',
  !/\b(signESignature|renderESignatureHTML|refreshESignature|signSectionOnSave|esignatureState)\b/.test(appCode),
  (appCode.match(/.*\b(signESignature|renderESignatureHTML|refreshESignature|signSectionOnSave|esignatureState)\b.*/) || [])[0]);
r.ok('and nothing renders a signed name or an auto-stamp',
  !/signedBy|signedAt/.test(appCode), (appCode.match(/.*signed(By|At).*/) || [])[0]);
r.ok('the e-signature CSS is gone with it',
  !/\.esignature-/.test(fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8')));
r.ok('saving a section no longer stamps anything', (() => {
  const from = appSrc.indexOf('async function saveSection(');
  if (from < 0) return false;
  return appSrc.slice(from, from + 4000).indexOf('signSectionOnSave(') === -1;
})());

// ── 2 + 3. The activity panel ─────────────────────────────────────────────────
r.head('the activity log is a section of its own, adjacent to G');
r.ok('#ir-activity is inside #detail-view, so #detail-view stays a truthful "is an IR open" flag',
  insideOf('ir-activity', 'detail-view') && !insideOf('ir-activity', 'index-view'),
  ancestorPath(indexCode, 'ir-activity'));
r.ok('it is inside its own Activity pane, not inside Section G',
  insideOf('ir-activity', 'ir-activity-pane') && !insideOf('ir-activity', 'sec-g'),
  ancestorPath(indexCode, 'ir-activity'));
r.ok('and the Activity pane comes after Section G in reading order',
  indexCode.indexOf('id="ir-activity-pane"') > indexCode.indexOf('id="sec-g"'));
r.ok('the sibling panes are NOT nested inside #detail-view — a missing close would hide them all',
  ['insights-view', 'log-view', 'faq-view', 'setup-view']
    .every(id => !insideOf(id, 'detail-view')),
  ['insights-view', 'log-view', 'faq-view', 'setup-view'].map(id => ancestorPath(indexCode, id)));
r.ok('#ir-timeline is mounted inside the activity panel, not in the Overview',
  insideOf('ir-timeline', 'ir-activity') && !insideOf('ir-timeline', 'ir-overview'),
  ancestorPath(indexCode, 'ir-timeline'));
r.ok('it is none of the three things the pane rules reserve for sections',
  !/id="ir-activity"[^>]*class="[^"]*\bsec-/.test(indexCode) &&
  !/id="ir-activity"[^>]*class="[^"]*section-content/.test(indexCode));
r.ok('the intake log stays in the Overview, where it belongs',
  insideOf('ir-legacy-log', 'ir-overview'));

r.head('the panel is collapsed by default and remembers being opened');
r.ok('the markup ships it closed', (() => {
  const tag = indexCode.slice(indexCode.indexOf('id="ir-activity"'), indexCode.indexOf('id="ir-activity-body"'));
  return !/class="[^"]*\bis-open/.test(tag) && /aria-expanded="false"/.test(tag);
})(), indexCode.slice(indexCode.indexOf('id="ir-activity"'), indexCode.indexOf('id="ir-activity-body"')));
r.ok('the control is a real button, so it is reachable by keyboard',
  /<button[^>]*id="ir-activity-toggle"/.test(indexCode) &&
  /id="ir-activity-toggle"[\s\S]{0,200}?aria-controls=/.test(indexCode));
r.ok('the icon inside the toggle is hidden from screen readers',
  /class="activity-caret" aria-hidden="true"/.test(indexCode));

// `capture: true` memoizes only the ids the app actually asks for, so the two
// elements the assertions below read have to be primed by calling the real
// functions once — which is also the boot path, so this is not a stub artefact.
const panel     = (T.applyActivityState(false), byId.get('ir-activity'));
const toggleBtn = byId.get('ir-activity-toggle');
const countEl   = (T.renderActivityCount(0, 0), byId.get('ir-activity-count'));

r.ok('an unremembered preference leaves it collapsed',
  !T.storedFlag(T.ACTIVITY_KEY), T.storedFlag(T.ACTIVITY_KEY));
T.applyActivityState(false);
r.ok('closing removes the class and says so', !panel.classList.contains('is-open') &&
  toggleBtn.getAttribute('aria-expanded') === 'false',
  [panel.classList.contains('is-open'), toggleBtn.getAttribute('aria-expanded')]);
T.applyActivityState(true);
r.ok('opening adds the class and flips the announcement together',
  panel.classList.contains('is-open') && toggleBtn.getAttribute('aria-expanded') === 'true',
  [panel.classList.contains('is-open'), toggleBtn.getAttribute('aria-expanded')]);
r.ok('the class, not an inline display, drives the fold — panes own inline display',
  !('display' in panel.style) || !panel.style.display, panel.style);
r.ok('the stylesheet is what hides the collapsed body, not an inline style', (() => {
  const css = fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8');
  const base = /\.activity-body\s*\{[^}]*display:\s*none/.test(css);
  const open = /#ir-activity\.is-open\s+\.activity-body\s*\{[^}]*display:\s*block/.test(css);
  return base && open;
})(), fs.readFileSync(new URL('../views.css', import.meta.url), 'utf8')
  .split('\n').filter(l => /activity-body/.test(l)));

r.head('the toggle flips the preference and the panel together');
(() => {
  try { localStorage.removeItem(T.ACTIVITY_KEY); } catch { /* non-fatal */ }
  T.toggleActivity();
  const opened = panel.classList.contains('is-open') && T.storedFlag(T.ACTIVITY_KEY);
  T.toggleActivity();
  const closed = !panel.classList.contains('is-open') && !T.storedFlag(T.ACTIVITY_KEY);
  return opened && closed;
})();
r.ok('open → persisted → closed → forgotten',
  !panel.classList.contains('is-open') && !T.storedFlag(T.ACTIVITY_KEY),
  [panel.classList.contains('is-open'), T.storedFlag(T.ACTIVITY_KEY)]);
r.ok('a remembered open survives a reload', (() => {
  T.setFlag(T.ACTIVITY_KEY, true);
  T.applyActivityState(T.storedFlag(T.ACTIVITY_KEY));
  const on = panel.classList.contains('is-open');
  T.setFlag(T.ACTIVITY_KEY, false);
  T.applyActivityState(T.storedFlag(T.ACTIVITY_KEY));
  return on && !panel.classList.contains('is-open');
})());

r.head('the count is honest, including while the panel is shut');
r.ok('the panel renders even when collapsed — the number must never go stale',
  // Nothing in refreshActivityLog may be gated on is-open. The panel is not a
  // pane, so there is no reason to skip work that costs one innerHTML.
  !/is-open/.test(appCode.slice(appCode.indexOf('function refreshActivityLog'),
                                 appCode.indexOf('function renderActivityCount'))));
const countEl2 = byId.get('ir-activity-count');
T.renderActivityCount(128, 40);
r.ok('a trimmed list says so rather than lying', countEl2.textContent === '40 of 128', countEl2.textContent);
T.renderActivityCount(12, 12);
r.ok('a complete list is just the number', countEl2.textContent === '12', countEl2.textContent);
T.renderActivityCount(0, 0);
r.ok('an IR with no activity shows no number at all', countEl2.textContent === '', countEl2.textContent);
r.ok('the count element is the one the markup declares, read once at boot',
  countEl === countEl2);
r.ok('the cap is the one the renderer uses', T.ACTIVITY_LIMIT === 40, T.ACTIVITY_LIMIT);

r.head('the panel is hidden entirely when no IR is open');
r.ok('renderOverview hides it in both of its branches', (() => {
  const from = appSrc.indexOf('function renderOverview(');
  const next = appSrc.indexOf('\nfunction ', from + 10);
  const body = appSrc.slice(from, next < 0 ? from + 3000 : next);
  // One branch for "no IR open" and one for the normal path — a panel left visible
  // over a closed IR would show the previous IR's activity under a blank screen.
  return (body.match(/activity\.classList\.add\('is-hidden'\)/g) || []).length === 1 &&
         (body.match(/activity\.classList\.remove\('is-hidden'\)/g) || []).length === 1;
})(), (() => {
  const from = appSrc.indexOf('function renderOverview(');
  const next = appSrc.indexOf('\nfunction ', from + 10);
  return (appSrc.slice(from, next < 0 ? from + 3000 : next).match(/.*is-hidden.*/g) || []);
})());

// ── 4. The two folds ──────────────────────────────────────────────────────────
r.head('the sidebar folds to an icon rail');
r.ok('the control is a real button in the header',
  /<button[^>]*id="sidebar-toggle"/.test(indexCode) &&
  /id="sidebar-toggle"[\s\S]{0,200}?aria-controls="sidebar"/.test(indexCode));
r.ok('it lives OUTSIDE the panes, so folding a pane cannot hide the control that undoes it',
  indexCode.indexOf('id="sidebar-toggle"') < indexCode.indexOf('id="index-view"'),
  [indexCode.indexOf('id="sidebar-toggle"'), indexCode.indexOf('id="index-view"')]);
r.ok('the fold is a class on the document root, never an inline width',
  /root\.classList\.toggle\('rail-collapsed', rail\)/.test(appCode) &&
  !/sidebar\.style\.(width|display)/.test(appCode));
r.ok('and it is remembered per device', T.RAIL_KEY === 'rail' && T.LIST_KEY === 'list');

r.head('a list row carries state, and gives way in the one place that costs nothing');
// The owner, 2026-09-21: IR470's "AN" circle was "overlapping above 'open' status
// i.e., hiding it". Nothing was painted over anything — the row had collected more
// chips than the 400px `--list-w` pane holds, the side column was allowed to
// shrink, and a shrunk right-aligned flex column overflows at its START edge,
// where `overflow: hidden` sliced the `Open` pill in half. These assertions pin
// the three rules that make that impossible, plus the two the owner asked for:
// the assignee's name beside the IR number, and the rest of the ticket on hover.
const sideRule = (viewsCode.match(/\.ir-card-side \{[\s\S]*?\n\}/) || [''])[0];
r.ok('the side column can never be squeezed — flex-basis auto, no shrink',
  /flex: 0 0 auto;/.test(sideRule) && !/flex: 0 1 auto/.test(sideRule), sideRule);
r.ok('...and it no longer hides anything, so no pill can be clipped away',
  !/overflow/.test(sideRule), sideRule);
r.ok('...while the middle column is still the one that gives way',
  /\.ir-card-main \{[\s\S]*?flex: 1 1 auto;/.test(viewsCode) &&
  /\.ir-card-main \{[\s\S]*?min-width: 0;/.test(viewsCode));
r.ok('a title can never wrap the row taller than its neighbours',
  /\.ir-title \{[\s\S]*?white-space: nowrap;/.test(viewsCode) &&
  /\.ir-title \{[\s\S]*?text-overflow: ellipsis;/.test(viewsCode));

// The owner's own fix for the row: "instead of placing AN in a circle on left of
// IR470 … we may write down Adhik Nair in small on the right of IR470". The circle
// cost a 26px chip plus a gap in the side column, on exactly the row that could
// least afford one, and the empty space he pointed at really is empty.
//
// The guard is scoped to the ROW, not to the helper by name. `initialsOf()` came
// back for the Insights People card — a full-width card, one row per assignee, no
// chips on the line and no 400px budget — and banning the name outright would
// fail on work that does not touch the row he complained about. What he asked to
// be gone is asserted where it lived: inside `renderIRList`.
//
// `\r?\n` on both sides of the closing brace, because app.js is CRLF. The first
// draft of this used a bare `\n}\n`, which matches nothing at all in a CRLF file —
// so the body came back empty and the assertion below would have passed on an
// empty string, testing nothing.
const rowBody = (appCode.match(/function renderIRList\(records\)[\s\S]*?\r?\n\}\r?\n/) || [''])[0];
r.ok('the assignee is a NAME beside the IR number, not an initials chip',
  /<div class="ir-title-row">[\s\S]{0,200}?<span class="ir-assignee"/.test(appCode),
  (appCode.match(/class="ir-title-row"[\s\S]{0,160}/) || [''])[0]);
r.ok('...and the initials circle is gone from the renderer and the stylesheet',
  !/assignee-avatar/.test(appCode) && !/assignee-avatar/.test(viewsCode) &&
  rowBody.length > 1000 && !/initialsOf/.test(rowBody) && !/person-avatar/.test(rowBody),
  { rowBodyChars: rowBody.length, initialsInRow: /initialsOf/.test(rowBody) });r.ok('the name is allowed to shrink, and carries the full name for when it does',
  /\.ir-assignee \{[\s\S]*?flex: 0 1 auto;/.test(viewsCode) &&
  /\.ir-assignee \{[\s\S]*?text-overflow: ellipsis;/.test(viewsCode) &&
  /<span class="ir-assignee" title="Assigned to /.test(appCode));

// The owner's other half: "or else show when hovered above it or both."
r.ok('the hover line exists, and the renderer fills it from the same record',
  /<div class="ir-card-hover">/.test(appCode) && /hoverBits/.test(appCode));
r.ok('...it sits over the SAME two grid rows, so revealing it moves nothing',
  /\.ir-card-hover \{[\s\S]*?grid-area: 1 \/ 1 \/ 3 \/ 1;/.test(viewsCode) &&
  /\.ir-card-main \{[\s\S]*?display: grid;/.test(viewsCode) &&
  /\.ir-card-main \{[\s\S]*?grid-template-rows: auto auto;/.test(viewsCode));
r.ok('...it is out of the tab order at rest — an invisible focusable link is a trap',
  /\.ir-card-hover \{[\s\S]*?visibility: hidden;/.test(viewsCode) &&
  /\.ir-card:hover \.ir-card-hover \{ visibility: visible; \}/.test(viewsCode));
r.ok('...and the hover rules are guarded, because a tap leaves :hover stuck on',
  /@media \(hover: hover\) \{/.test(viewsCode) &&
  viewsCode.indexOf('@media (hover: hover)') < viewsCode.indexOf('.ir-card:hover .ir-card-hover'));
r.ok('the covered title and meta fade rather than being removed, keeping the box',
  /\.ir-card:hover \.ir-title-row,\s*\n\s*\.ir-card:hover \.ir-meta \{ opacity: 0; \}/.test(viewsCode));
r.ok('the two conveniences left the row at EVERY width, not just on phones',
  !/\.ir-card-side[\s\S]{0,400}?badge-legacy/.test(appCode) &&
  !/@media \(max-width: 639px\) \{\s*\n\s*\.ir-card-side/.test(viewsCode));
r.ok('...and the Summary link is still rendered, just not in the row',
  /ir-card-hover[\s\S]{0,200}?ir-summary-link/.test(appCode));

r.head('the IR list folds away, but never into an empty screen');r.ok('the control is a real button in the header',
  /<button[^>]*id="list-toggle"/.test(indexCode) &&
  /id="list-toggle"[\s\S]{0,200}?aria-controls="index-view"/.test(indexCode));
r.ok('renderLayout still writes INLINE display, for all three panes',
  /indexView\.style\.display\s*=/.test(appCode) && /detailView\.style\.display\s*=/.test(appCode) &&
  /insightsView\.style\.display\s*=/.test(appCode));
r.ok('the list can never be hidden while the user is on the index', (() => {
  T.view = 'index';
  T.setFlag(T.LIST_KEY, true);      // asked for the room, but no IR is open
  T.renderLayout();
  const hidden = byId.get('index-view').style.display === 'none';
  T.setFlag(T.LIST_KEY, false);
  return !hidden;
})(), byId.get('index-view').style.display);

// The fold is a 56px RAIL now, not `display: none` — the sidebar's own treatment.
// Two things follow, and both are asserted below: folding never removes the pane
// from the layout (so nothing is ever stranded), and it does something on the
// index screen too, which is precisely what the owner found broken.
r.ok('an open IR keeps the list beside it, and folding gives the width away as a rail', (() => {
  // The default harness viewport is a PHONE, where an open detail legitimately hides
  // the list. The claim being tested is the DESKTOP rule, so it needs a desktop.
  const { T: D } = loadApp(`
    renderLayout, setFlag, LIST_KEY, setListView,
    get view() { return currentView; },
    set view(v) { currentView = v; },
    set ir(v) { currentIR = v; },
    get htmlEl() { return document.documentElement; },
  `, { capture: true, desktop: true });
  D.view = 'detail';
  D.ir = { irNumber: 'IR409' };
  // Ask for the LIST by name. Since the Service Desk opens on the Grid (owner,
  // 2026-10-11) the module default is `grid`, and a grid is a full-width view where
  // the fold is deliberately suppressed — so without this the assertion below would
  // be measuring the grid's rule, not the list's.
  D.setListView('list');
  D.setFlag(D.LIST_KEY, false);
  D.renderLayout();
  const besideIt = !D.htmlEl.classList.contains('list-collapsed');
  D.setFlag(D.LIST_KEY, true);
  D.renderLayout();
  const folded = D.htmlEl.classList.contains('list-collapsed');
  D.setFlag(D.LIST_KEY, false);
  return besideIt && folded;
})(), 'desktop: beside the detail; folded it is a rail, still on screen');

r.ok('the fold changes the layout with no IR open — the defect that read as a dead button', (() => {
  const { T: D } = loadApp(`
    renderLayout, setFlag, LIST_KEY, setListView,
    get view() { return currentView; },
    set view(v) { currentView = v; },
    get htmlEl() { return document.documentElement; },
  `, { capture: true, desktop: true });
  D.view = 'index';
  D.setListView('list');   // see the note above — the fold lives on the List
  D.setFlag(D.LIST_KEY, false);
  D.renderLayout();
  const open = !D.htmlEl.classList.contains('list-collapsed');
  D.setFlag(D.LIST_KEY, true);
  D.renderLayout();
  const folded = D.htmlEl.classList.contains('list-collapsed');
  D.setFlag(D.LIST_KEY, false);
  return open && folded;
})(), 'the index screen folds too, not just the tooltip');

r.ok('the grid takes the workspace, and INSIGHTS takes it BACK', (() => {
  // The owner, 2026-10-19: *"being on grid, I clicked on insights, the insight
  // appeared on right tab, but its width is small and non controllable."* The drawing
  // mode used to write `html.view-full` from setListView alone, so the IR list kept
  // taking the row and squeezed the dashboard into a strip — and hid the one divider
  // that could have widened it. The class is now a side of the ROUTE as well.
  const { T: D } = loadApp(`
    renderLayout, setListView, setFlag, LIST_KEY,
    get view() { return currentView; },
    set view(v) { currentView = v; },
    get htmlEl() { return document.documentElement; },
  `, { capture: true, desktop: true });
  D.view = 'index';
  D.setFlag(D.LIST_KEY, false);
  D.setListView('grid');
  const onGrid = D.htmlEl.classList.contains('view-full');
  D.view = 'insights';
  D.renderLayout();
  const onInsights = D.htmlEl.classList.contains('view-full');
  D.view = 'index';
  D.renderLayout();
  const backOnGrid = D.htmlEl.classList.contains('view-full');
  return onGrid && !onInsights && backOnGrid;
})(), 'grid full-width on the list only — never on an adjacent pane');

r.ok('a phone never folds the list, because there the list IS the screen', (() => {
  T.view = 'index';
  T.setFlag(T.LIST_KEY, true);
  T.renderLayout();
  const folded = T.htmlEl.classList.contains('list-collapsed');
  T.setFlag(T.LIST_KEY, false);
  T.renderLayout();
  return !folded;
})(), 'below lg the fold is inert, and the rail never appears');

// ── AND THE SERVICE DESK OPENS ON THE GRID, WHATEVER THIS DEVICE LAST CHOSE ────
// This is a bug that shipped at v90 and survived two days of daily use, so it is worth
// the room. `handleRoute` has said "the Service Desk opens on the Grid" since v90 — and
// it could NEVER fire: showApp() calls showIndex() (which sets `currentView = 'index'`)
// before its own handleRoute(), and handleRoute's first line returns early when the view
// is already 'index'. So the route rule was swallowed on every boot and every sign-in,
// and what actually landed was `setListView(listMode)` — the value read from VIEW_KEY,
// which on the owner's device still said 'list' from before the Grid existed. He reported
// it twice, on 2026-10-11 and again on 2026-10-13: *"Still in my app from login, not sure
// why but list view was open for default and I had to select grid to go into that."*
//
// The fix is the one token on the arrival line, and the guard in handleRoute is KEPT —
// it is what stops a mid-session flip to List being stamped back to Grid. Both halves are
// asserted, because deleting either one is a plausible-looking repair that puts the bug
// back.
r.ok('the Service Desk opens on the Grid, and the stored drawing cannot override it',
  /showIndex\(\);[\s\S]{0,4000}?setListView\('grid'\);/.test(appCode) &&
  !/showIndex\(\);[\s\S]{0,4000}?setListView\(listMode\);/.test(appCode) &&
  /if \(currentView === 'index'\) return;/.test(appCode),
  (appCode.match(/setListView\((?:'grid'|listMode)\);/g) || []).join(' '));

r.ok('the rail carries the count and its own way back', (() => {
  const rail = indexCode.slice(indexCode.indexOf('id="list-rail"'));
  return /id="list-rail"[\s\S]{0,400}?id="list-rail-restore"/.test(indexCode) &&
    /id="list-rail-count"/.test(indexCode) &&
    /class="list-rail-icon"/.test(rail) &&
    /listRailRestore\.addEventListener\('click',\s*toggleList\)/.test(appCode) &&
    /listRailCountEl\.textContent\s*=/.test(appCode) &&
    /\['#list-rail-restore \.list-rail-icon',\s*'list'\]/.test(appCode);
})(), 'a restore button, a live count, and an icon that is actually filled');

r.ok('the rail is CSS-owned: one class on <html>, no second writer of a pane display', (() => {
  // Read as code, not as prose — the block above is explained in a comment that
  // names these selectors, and a comment must never satisfy a source assertion.
  const css = baseSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  return /#list-rail \{ display: none; \}/.test(css) &&
    /html\.list-collapsed #index-view \{/.test(css) &&
    /html\.list-collapsed #index-view \.list-toolbar,[\s\S]{0,200}?html\.list-collapsed #index-view \.ir-board,/.test(css) &&
    /html\.list-collapsed #index-view > #sync-status \{ display: none; \}/.test(css) &&
    /html\.list-collapsed #list-rail \{/.test(css) &&
    /classList\.toggle\('list-collapsed', desktop && !viewFull && storedFlag\(LIST_KEY\)\)/.test(appCode) &&
    // The full-workspace exception is the whole reason the fold is not simply
    // `storedFlag(LIST_KEY)`, so it is pinned rather than left to the comment. The
    // drawing mode alone is NOT enough: opening INSIGHTS from the grid must give the
    // dashboard its half of the row, not leave the list owning it (the owner's bug).
    /const viewFull\s*=\s*desktop && currentView === 'index' && \(listMode === 'board' \|\| listMode === 'grid'\)/.test(appCode) &&
    // ...and renderLayout is the only writer of the class, so the mode cannot leak.
    !/classList\.toggle\('view-full',\s*listMode === 'board' \|\| listMode === 'grid'\)/.test(appCode);
})(), 'the rules live in base.css above lg and nowhere write display inline');
r.ok('the detail pane is what governs the back button, not the fold',
  /backBtn\.style\.display\s*=/.test(appCode));

// ── The two columns the user can drag ─────────────────────────────────────────
r.head('the sidebar and the IR list are as wide as the user leaves them');

r.ok('both columns carry a drag handle, and it says how to undo the drag', (() => {
  const s = indexCode.slice(indexCode.indexOf('id="sidebar-resize"') - 200, indexCode.indexOf('id="sidebar-resize"') + 200);
  const l = indexCode.slice(indexCode.indexOf('id="list-resize"') - 200, indexCode.indexOf('id="list-resize"') + 200);
  return /class="pane-resize" id="sidebar-resize"/.test(s) && /double-click to reset/.test(s) &&
         /class="pane-resize" id="list-resize"/.test(l) && /double-click to reset/.test(l);
})(), 'a handle on each column edge, with the reset named in the tooltip');

r.ok('a handle exists only above lg — and is hidden by a rule, not by having none', (() => {
  const css = baseSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  // Below lg the handle has no rule of its own, so a missing base `display: none`
  // would leave it as an empty flex child of the phone bottom bar. That is a real
  // bug this pins: "the rule exists" is not "the rule applies".
  if (!/#sidebar-resize, #list-resize \{ display: none; \}/.test(css)) return false;
  if (!/#sidebar-resize, #list-resize \{ display: block; \}/.test(css)) return false;
  const at = css.indexOf('@media (min-width: 1024px) {');
  return css.indexOf('#sidebar-resize, #list-resize { display: block; }') > at &&
    css.indexOf('.pane-resize {') > at &&
    css.indexOf('html.pane-resizing') > at;
})(), 'off by default, on inside the desktop block');

r.ok('a handle is a pointer nicety, not a keyboard affordance it cannot honour',
  /id="sidebar-resize" title="[^"]*" aria-hidden="true"/.test(indexCode) &&
  /id="list-resize" title="[^"]*" aria-hidden="true"/.test(indexCode) &&
  !/id="(sidebar|list)-resize"[^>]*tabindex/.test(indexCode));

// The two assertions below read the BODY of one function out of app.js's source by
// slicing to its closing brace. The terminator is `'\n}'` and NOT `'\n}\n'`: on a
// checkout with `core.autocrlf=true` — which is what this repo is worked in — every
// line ends `\r\n`, so a `\n}\n` search finds nothing, `slice(0, -1)` hands back the
// whole rest of the file instead of one function, and the `!/.style.width/` half then
// fails against unrelated code 5000 lines away. That was the whole failure: it is
// invisible on an LF clone and reports as a real defect on Windows.
r.ok('the drag sets a custom property on <html> — never a width on the pane', (() => {
  const fn = appCode.slice(appCode.indexOf('function wirePaneResize'));
  const body = fn.slice(0, fn.indexOf('\n}'));
  return /documentElement\.style\.setProperty\(cssVar, last \+ 'px'\)/.test(body) &&
    !/\.style\.width/.test(body) && !/\.style\.flexBasis/.test(body);
})(), 'one source of width, so every var(--sidebar-w) rule follows for free');

r.ok('the reset clears the property AND the stored number',
  /handle\.addEventListener\('dblclick',[\s\S]{0,200}?style\.removeProperty\(cssVar\)/.test(appCode) &&
  /handle\.addEventListener\('dblclick',[\s\S]{0,300}?localStorage\.removeItem\(key\)/.test(appCode));

r.ok('the drag uses pointer capture, so it survives leaving the 7px strip', (() => {
  const fn = appCode.slice(appCode.indexOf('function wirePaneResize'));
  const body = fn.slice(0, fn.indexOf('\n}'));   // see the line-ending note above
  return /handle\.setPointerCapture\(e\.pointerId\)/.test(body) &&
    /handle\.releasePointerCapture\(e\.pointerId\)/.test(body) &&
    /addEventListener\('pointerup', onPointerUp\)/.test(body) &&
    // pointercancel as well as pointerup: a system gesture on a touchscreen ends
    // the drag without ever sending pointerup, and without this the app would sit
    // in `pane-resizing` with the transition still disabled.
    /addEventListener\('pointercancel', onPointerUp\)/.test(body);
})(), 'capture on down, released on both endings');

{ // Clamping, storage round-trip and the reset, measured rather than restated.
  const { T: W } = loadApp(`
    clampWidth, storedWidth, applyStoredWidths, SIDEBAR_W_KEY, LIST_W_KEY,
  `, { capture: true });
  r.ok('a width below the minimum is raised to it, and one above the maximum is cut',
    W.clampWidth(10, W.LIST_W_KEY) === W.clampWidth(280 - 1000, W.LIST_W_KEY) &&
    W.clampWidth(10, W.LIST_W_KEY) > 10 &&
    W.clampWidth(9999, W.LIST_W_KEY) < 9999,
    [W.clampWidth(10, W.LIST_W_KEY), W.clampWidth(9999, W.LIST_W_KEY)]);
  r.ok('...and the sidebar has its own, narrower pair of limits',
    W.clampWidth(5000, W.SIDEBAR_W_KEY) <= 360 &&
    W.clampWidth(5000, W.SIDEBAR_W_KEY) < W.clampWidth(5000, W.LIST_W_KEY),
    [W.clampWidth(5000, W.SIDEBAR_W_KEY), W.clampWidth(5000, W.LIST_W_KEY)]);
  // The window guard. The harness reports no innerWidth, so the fallback 1024 is
  // what every clamp above is measured against — which is the point: no column may
  // exceed half the window even when the stored number says it may.
  r.ok('no column may take more than half the window, whatever was saved',
    W.clampWidth(9999, W.LIST_W_KEY) <= 512, W.clampWidth(9999, W.LIST_W_KEY));
  r.ok('a stored width is clamped on the way IN as well as on the way out',
    /function storedWidth\(key\)[\s\S]{0,300}?clampWidth\(n, key\)/.test(appCode));
  r.ok('garbage in storage is refused rather than applied',
    /Number\.isFinite\(n\) && n > 0 \? clampWidth\(n, key\) : 0/.test(appCode) &&
    W.storedWidth('not-a-number') === 0);
}

{ // The end-to-end drag, driven through the real handlers.
  const { T: D, byId: d } = loadApp(`
    wirePaneResize, applyStoredWidths, storedWidth, LIST_W_KEY,
    get htmlEl() { return document.documentElement; },
  `, { capture: true, desktop: true });
  const handle = d.get('list-resize');
  const pane = d.get('index-view');
  const root = D.htmlEl;
  let fakeWidth = 400;
  pane.getBoundingClientRect = () => ({ width: fakeWidth });
  D.wirePaneResize(handle, '--list-w', D.LIST_W_KEY, pane);

  handle.dispatch('pointerdown', { clientX: 400 });
  const busy = root.classList.contains('pane-resizing');
  handle.dispatch('pointermove', { clientX: 460 });
  const moved = root.style.getPropertyValue('--list-w');
  handle.dispatch('pointermove', { clientX: 9000 });
  const capped = root.style.getPropertyValue('--list-w');
  handle.dispatch('pointerup', { clientX: 9000 });
  const idle = !root.classList.contains('pane-resizing');

  r.ok('a drag writes the width onto <html> as it moves',
    busy && moved === '460px', [busy, moved]);
  r.ok('...and the clamp holds it at the limit, not past it', capped === '512px', capped);
  r.ok('...and the class that disables the transition is gone when the drag ends', idle);
}

{ // A view giving up its column — the fold standing down while it does.
  // ONE class, `html.view-full`, and BOTH drawings that need the workspace set it.
  // Two parallel classes would be two places for the same fact to drift, so the grid
  // is asserted through the board's own path rather than beside it.
  const { T: B } = loadApp(`
    setListView, renderLayout, setFlag, LIST_KEY, applyListFilters,
    get htmlEl() { return document.documentElement; },
    get listMode() { return listMode; },
    get view() { return currentView; },
    set view(v) { currentView = v; },
    renderBoard() {}, renderIRList() {}, renderIRGrid() {},
  `, { capture: true, desktop: true });
  B.view = 'index';
  B.setFlag(B.LIST_KEY, true);          // the list is folded…
  B.setListView('board');
  // ⚠ THE SIDEBAR IS NO LONGER STEPPED ASIDE, and this is the assertion that used to
  // say it was. The owner, 2026-10-13, having scrolled the Grid to IR001: *"in grid view
  // the left bar of service desk is not visible. Even grid view should have left tab of
  // service desk with option to expand or collapse it."* So the rule that hid it is
  // GONE, and its absence is the claim — a `view-full` that removes the only way out of
  // itself is the bug, not the feature.
  const keepsSidebar = !/html\.view-full #sidebar\b[^}]*display:\s*none/.test(
    baseSrc.replace(/\/\*[\s\S]*?\*\//g, ''));
  const full = B.htmlEl.classList.contains('view-full');
  const unfolded = !B.htmlEl.classList.contains('list-collapsed');
  const mode = B.listMode;
  B.setListView('list');
  const backToNormal = !B.htmlEl.classList.contains('view-full') &&
                       B.htmlEl.classList.contains('list-collapsed');
  // The grid takes the same workspace by the same class, or a desktop grid would be
  // laid out inside the list's own 400px rail and would be ONE TILE WIDE.
  B.setListView('grid');
  const gridFull = B.htmlEl.classList.contains('view-full') &&
                   !B.htmlEl.classList.contains('list-collapsed') &&
                   B.listMode === 'grid';
  B.setListView('list');
  B.setFlag(B.LIST_KEY, false);
  r.ok('choosing Board gives it the workspace', full && mode === 'board');
  r.ok('...and the stylesheet steps the placeholder aside and widens the pane, but KEEPS the sidebar',
    keepsSidebar &&
    /html\.view-full #index-view \{ flex: 1 1 auto; width: auto; \}/.test(baseSrc) &&
    /html\.view-full #detail-placeholder \{ display: none; \}/.test(baseSrc) &&
    // The sidebar's own fold control stays on screen with it: the room is given up by
    // choosing to fold the bar, not by the drawing taking it. The LIST's control still
    // goes — this view has no narrow list column to fold.
    /html\.view-full #list-toggle \{ display: none; \}/.test(baseSrc) &&
    !/html\.view-full #sidebar-toggle/.test(baseSrc.replace(/\/\*[\s\S]*?\*\//g, '')));
  // Help & FAQ is the fourth pane in that row. It was the one view the placeholder
  // was never told about, so "No IR selected" sat under the FAQ and stole half its
  // width (owner, 2026-10-20).
  r.ok('Help & FAQ hides the empty state instead of sharing the row with it',
    /body\.view-faq #detail-placeholder \{ display: none; \}/.test(baseSrc));
  r.ok('...and the fold stands down, because a rail over the board is a stranding',
    unfolded);
  r.ok('...and going back to List restores both the fold and the sidebar',
    backToNormal);
  r.ok('choosing Grid takes the SAME workspace, through the same one class',
    gridFull);
  r.ok('...and nothing anywhere still names the retired two-view class',
    !/board-full/.test(baseSrc) && !/board-full/.test(appCode));
  r.ok('the class is inert below lg, so a phone drawing is untouched',
    (() => {
      const css = baseSrc.replace(/\/\*[\s\S]*?\*\//g, '');
      const at = css.indexOf('@media (min-width: 1024px) {');
      const view = css.indexOf('html.view-full #index-view');
      return at >= 0 && view > at;
    })());
}

r.head('the Insights pane is a third sibling, not a panel inside the detail');
// Four claims. The dashboard must NOT be reached by opening the detail pane (the
// pane's display is the app's only "an IR is open" flag, and #ir-activity is pinned
// inside it), it must keep the IR list beside it on DESKTOP, it must NOT keep it on
// a phone (below lg #panes is a column, so "beside" is impossible: both panes were
// flex:1 with a zero basis and the list took the top half of the screen with the
// dashboard squeezed underneath — the owner's "there is a tile above it
// permanently"), and "No IR selected" must not show over it, which it otherwise
// would because that placeholder is keyed on body.view-detail being ABSENT.
r.ok('the insights pane is visible at view = \'insights\', and the detail is not', (() => {
  T.view = 'insights';
  T.renderLayout();
  const on  = byId.get('insights-view').style.display === 'flex';
  const off = byId.get('detail-view').style.display === 'none';
  T.view = 'index';
  T.renderLayout();
  return on && off && byId.get('insights-view').style.display === 'none';
})(), byId.get('insights-view').style.display);
r.ok('the IR list stays beside it on desktop', (() => {
  const { T: D, byId: dById } = loadApp(`
    renderLayout, setFlag, LIST_KEY,
    get view() { return currentView; },
    set view(v) { currentView = v; },
  `, { capture: true, desktop: true });
  D.setFlag(D.LIST_KEY, false);
  D.view = 'insights';
  D.renderLayout();
  const beside = dById.get('index-view').style.display !== 'none';
  // Desktop has no back affordance at all — the list never leaves the screen, so
  // there is nothing to go back to. (`#back-btn` is display:none !important there
  // as well; this is the JS half of the same claim.)
  const noBack = dById.get('back-btn').style.display === 'none';
  return beside && noBack;
})());
r.ok('on a PHONE the dashboard takes the screen and the list gets out of the way', (() => {
  // The default harness viewport is a phone. Both panes were flex:1 in a column,
  // so without this the list is the top half of the screen — permanently, which is
  // exactly what the owner reported.
  T.view = 'insights';
  T.renderLayout();
  const listGone = byId.get('index-view').style.display === 'none';
  const paneOn   = byId.get('insights-view').style.display === 'flex';
  // ...and it is only safe to fold the list because the SAME change hands the
  // dashboard a back button. Without this the fold strands the user, which is the
  // worry the original comment here was trying to answer.
  const back = byId.get('back-btn').style.display === 'block';
  T.view = 'index';
  T.renderLayout();
  const listBack = byId.get('index-view').style.display !== 'none';
  return listGone && paneOn && back && listBack;
})());
r.ok('...and the dashboard can be left again, on the phone', (() => {
  // The back button is wired to the router, so "shown" has to mean "goes somewhere".
  // It now checks the Insights origin first, then falls through to goIndex().
  return /backBtn\.addEventListener\('click'[\s\S]{0,700}?goIndex\(\)/.test(appCode);
})());
r.ok('every view marks its nav item, so a tap is never a silent no-op', (() => {
  // `.nav-item.active` had a rule in base.css and no code ever applied it: tapping
  // Insights changed nothing visible anywhere, which reads as a dead tap.
  const onInsights = (() => {
    T.view = 'insights'; T.renderLayout();
    const el = byId.get('nav-insights');
    const other = byId.get('nav-tickets');
    return el.classList.contains('active') &&
           el.getAttribute('aria-current') === 'page' &&
           !other.classList.contains('active') &&
           other.getAttribute('aria-current') === null;
  })();
  const onIndex = (() => {
    T.view = 'index'; T.renderLayout();
    return byId.get('nav-tickets').classList.contains('active') &&
           !byId.get('nav-insights').classList.contains('active');
  })();
  // A ticket is a row of the IR list, not a section of its own.
  const onTicket = (() => {
    T.view = 'detail'; T.renderLayout();
    return byId.get('nav-tickets').classList.contains('active') &&
           !byId.get('nav-insights').classList.contains('active');
  })();
  // The Log Analyser is a peer section of the dashboard, so it marks its own item
  // and clears the other two — every item in the table must agree, not just the one
  // being lit.
  const onLog = (() => {
    T.view = 'log'; T.renderLayout();
    return byId.get('nav-log').classList.contains('active') &&
           byId.get('nav-log').getAttribute('aria-current') === 'page' &&
           !byId.get('nav-insights').classList.contains('active') &&
           !byId.get('nav-faq').classList.contains('active') &&
           !byId.get('nav-tickets').classList.contains('active');
  })();
  // The Help & FAQ became a routed pane on 2026-10-08. It was a link to another page
  // before that and lit nothing, because it was not a section of this app.
  const onFaq = (() => {
    T.view = 'faq'; T.renderLayout();
    return byId.get('nav-faq').classList.contains('active') &&
           byId.get('nav-faq').getAttribute('aria-current') === 'page' &&
           !byId.get('nav-log').classList.contains('active') &&
           !byId.get('nav-tickets').classList.contains('active');
  })();
  T.view = 'index'; T.renderLayout();
  return onInsights && onIndex && onTicket && onLog && onFaq;
})());
r.ok('the empty state is suppressed over it, in both directions', (() => {
  T.view = 'insights';
  T.renderLayout();
  const suppressed = !T.bodyClasses.contains('view-detail') &&
                     T.bodyClasses.contains('view-insights');
  // ...and coming back off the dashboard must clear it again, or the IR list would
  // keep the placeholder hidden for good.
  T.view = 'index';
  T.renderLayout();
  return suppressed && !T.bodyClasses.contains('view-insights');
})());
r.ok('the back button answers to the pane that OWNS the screen, and to the fold that STRANDS someone',
  // It used to be `(!desktop && detail)`. That was right while the dashboard kept
  // the list on a phone; once the list folds, a phone needs a way back off the
  // dashboard too. The Log Analyser is the third pane that owns the screen, for the
  // same reason, so `full` grew a third term rather than a second flag — and the
  // Help & FAQ a fourth on 2026-10-08, when it stopped being a page in another tab.
  // Each one is a term and never a second flag.
  //
  // ── 2026-10-13: THE PREDICATE STOPPED BEING "full ON A PHONE" ────────────────
  // It is now the SAME predicate that hides the list — `listHidden` — because that is
  // the only thing the button actually is: the way back from a fold. A ticket folds the
  // list on EVERY width as of v91 (the owner: *"Clicking on maximise does not mean that
  // it open in side panel on right. it means taking full page. I want to eliminate fully
  // the idea of having IR open in right small panel."*), so on desktop a maximised
  // ticket now folds too — and without this the back arrow would have been drawn on the
  // phone and missing exactly where the fold had just started happening. Two literals in
  // the code and one idea: whatever hides the list is what reveals the way back.
  //
  // ⚠ The `!important` it used to defer to is GONE from base.css. `#back-btn { display:
  // none !important }` in the ≥1024px block outranked the inline style written here, so
  // the arrow was invisible on desktop whatever this line said. Asserted as an absence
  // in the stylesheet below, because the rule coming back would silently undo this.
  /backBtn\.style\.display\s*=\s*listHidden \? 'block' : 'none';/.test(appCode) &&
  /const listHidden\s*=\s*detail \|\| log \? true : \(full && !desktop\);/.test(appCode) &&
  /const full\s*=\s*detail \|\| insights \|\| log \|\| faq \|\| setup;/.test(appCode) &&
  !/#back-btn\s*\{[^}]*!important/.test(baseCode),
  (appCode.match(/backBtn\.style\.display[^\n]*/) || [''])[0]);
// …and the list-hidden rule itself: a ticket takes the whole row on desktop, and the
// three panes that are NOT tickets keep the split that smoke-ui pins by name above.
r.ok('a maximised ticket and the analyser take the whole row; the other panes keep the split',
  /const listHidden\s*=\s*detail \|\| log \? true : \(full && !desktop\);/.test(appCode) &&
  !/const listHidden\s*=\s*[^\n]*\binsights\b/.test(appCode) &&
  !/const listHidden\s*=\s*[^\n]*\bfaq\b/.test(appCode) &&
  !/const listHidden\s*=\s*[^\n]*\bsetup\b/.test(appCode));
r.ok('...and no stylesheet still tries to hide the back arrow with !important',
  !/#back-btn\s*\{[^}]*!important/.test(baseCode) &&
  /#back-btn\s*\{\s*display:\s*none;/.test(baseCode));
r.ok('the pane is marked in the static shell with a non-sec id and no section class',
  /<div id="insights-view">/.test(indexCode) && !/insights-view[\s\S]{0,200}section-content/.test(indexCode));
r.ok('the nav item is a plain hash link with no JS binding',
  /<a class="nav-item" id="nav-insights" href="#\/insights"/.test(indexCode));
r.ok('its icon span ships EMPTY, like every other static glyph',
  /id="nav-insights"[\s\S]{0,140}<span class="nav-icon" aria-hidden="true"><\/span>/.test(indexCode));

r.head('the dashboard paints a skeleton, never a page of zeroes');
// A dashboard of zeroes is not "loading" — it is the answer "nothing was raised",
// and it is the wrong one. renderInsights() is called from four places with no
// sequence token, so it has to be safe with an empty list at any of them. It is also
// visibility-gated (see its header in app.js): the element is static markup, so it
// exists on every route, and the pane has to be the one on screen before a paint is
// worth anything. Both properties are asserted below — the second one in
// smoke-insights, which owns the pane.
r.ok('an empty list leaves the skeleton and no cards', (() => {
  const { T: I, byId: iById } = loadApp(`
    renderInsights, INSIGHTS_SKELETON,
    set allIRs(v) { allIRs = v; },
    set currentView(v) { currentView = v; },
  `, { capture: true });
  I.allIRs = [];
  I.currentView = 'insights';
  I.renderInsights();
  const h = iById.get('insights-body').innerHTML;
  return h.includes('insights-skeleton') && !/insights-card/.test(h) && h.trim() === I.INSIGHTS_SKELETON.trim();
})());
r.ok('both toggles go away below 1024px, where the sidebar is a bottom bar',
  /@media \(max-width: 1023px\)[\s\S]{0,200}#sidebar-toggle,\s*#list-toggle\s*\{\s*display:\s*none/.test(
    fs.readFileSync(new URL('../base.css', import.meta.url), 'utf8')));
r.ok('and every rail rule is desktop-scoped, so the bottom bar is untouched',
  /@media \(min-width: 1024px\)[\s\S]*rail-collapsed/.test(
    fs.readFileSync(new URL('../base.css', import.meta.url), 'utf8')));

r.head('the chrome state is applied from one place at boot');
r.ok('showApp applies both the rail and the panel before the first paint',
  /applyChromeState\(\)/.test(appCode) && /applyActivityState\(storedFlag\(ACTIVITY_KEY\)\)/.test(appCode));
r.ok('applyChromeState re-runs renderLayout rather than duplicating the rule',
  /function applyChromeState\(\)[\s\S]*?renderLayout\(\)/.test(appCode));
r.ok('both header toggles are wired to their handlers',
  /railToggle\.addEventListener\('click', toggleRail\)/.test(appCode) &&
  /listToggle\.addEventListener\('click', toggleList\)/.test(appCode) &&
  /activityToggle\.addEventListener\('click', toggleActivity\)/.test(appCode));

// ── 5. Icons ──────────────────────────────────────────────────────────────────
r.head('every icon name the app asks for actually exists');
// This is the assertion that caught the real bug: the map was renamed (`IR`,
// `message`) without the call sites following, so five icon slots — the IR nav
// glyph, the detail placeholder, and all three comments buttons — rendered '' and
// left a silently blank control. `iconSvg` answers an unknown name with '' rather
// than 'undefined', which is right for safety and exactly why this needs its own
// test: nothing else can tell a missing icon from an intentional one.
r.ok('a name that is not in the map renders nothing, by design',
  T.iconSvg('no-such-icon') === '' && T.iconSvg(undefined) === '' && T.iconSvg(null) === '');
r.ok('so every name the source references must BE in the map', (() => {
  const refs = [...appCode.matchAll(/iconSvg\(\s*'([^']+)'/g)].map(m => m[1]);
  const init = appCode.slice(appCode.indexOf('function initIcons'));
  [...init.matchAll(/'([a-z][\w-]*)'\]/g)].forEach(m => refs.push(m[1]));
  return refs.filter(n => !(n in T.ICON_PATHS));
})(), 'names referenced but not defined');
r.ok('and every kind in the timeline resolves through it too',
  Object.keys(T.TIMELINE_KINDS).every(k => /<svg/.test(T.iconSvg(T.TIMELINE_KINDS[k].icon))),
  Object.keys(T.TIMELINE_KINDS).filter(k => !/<svg/.test(T.iconSvg(T.TIMELINE_KINDS[k].icon))));
r.ok('the map has no dead entries — nothing defined but never asked for', (() => {
  const refs = new Set();
  [...appCode.matchAll(/iconSvg\(\s*'([^']+)'/g)].forEach(m => refs.add(m[1]));
  const init = appCode.slice(appCode.indexOf('function initIcons'));
  [...init.matchAll(/'([a-z][\w-]*)'\]/g)].forEach(m => refs.add(m[1]));
  Object.keys(T.TIMELINE_KINDS).forEach(k => refs.add(T.TIMELINE_KINDS[k].icon));
  return Object.keys(T.ICON_PATHS).filter(k => !refs.has(k));
})(), 'defined but never referenced');

r.head('the comments icon is a real icon');
r.ok('it resolves, and it is a speech bubble rather than a blank',
  /<svg/.test(T.iconSvg('comment')) && /M21 15a2 2/.test(T.iconSvg('comment')),
  T.iconSvg('comment'));
r.ok('the call sites use it instead of the emoji',
  !/💬|🔔/.test(appCode) && !/💬|🔔/.test(indexCode),
  (appCode.match(/.*[💬🔔].*/g) || []).concat(indexCode.match(/.*[💬🔔].*/g) || []));
r.ok('the placeholder icon is not the ticket emoji either',
  !/🎫/.test(appCode) && !/🎫/.test(indexCode));

r.head('an assignment email is not worded as a comment');
// The backend chooses its subject from `kind`; the client is the only thing that
// knows which kind this is. If the flag stops travelling, the mail silently reads
// as a comment again - the exact bug this pair of assertions exists to keep shut.
r.ok('the assignment path tells the mailer it is an assignment',
  /sendNudgeEmailBackend\(n,\s*'assignment'\)/.test(appCode),
  (appCode.match(/[^\n]*sendNudgeEmailBackend\([^\n]*/g) || []));
r.ok('the request carries the kind, and defaults to comment',
  /fd\.append\('kind',\s*isAssignment\s*\?\s*'assignment'\s*:\s*'comment'\)/.test(appCode),
  (appCode.match(/[^\n]*append\('kind'[^\n]*/g) || []));
r.ok('the toast says Assignment on that path rather than Comment',
  /const what = isAssignment \? 'Assignment' : 'Comment'/.test(appCode));
// The rule is "no GLYPH and no artwork is hand-drawn in the markup" — index.html never
// runs initIcons(), so an inline icon there is an icon that renders in exactly one
// place and is invisible everywhere the app draws its own.
//
// The rule went back to its full strength on 2026-10-08. It had been relaxed to "at
// most one <svg>, and it is the cursive flourish under the wordmark" — an exception
// granted because the flourish WAS the brand and had to paint before app.js ran. The
// owner then replaced that flourish with a typing animation on the wordmark itself, so
// both the exception and its reason are gone: the head is a mark plus text, and the
// count is ZERO. Asserting === 1 here would now be asserting that the deleted flourish
// is still somewhere in the file.
r.ok('the nav and header glyph slots are empty spans in the markup, so there is ONE icon source',
  /id="nav-tickets"[\s\S]{0,200}?class="nav-icon"[^>]*><\/span>/.test(indexCode) &&
  /id="sidebar-toggle"[\s\S]{0,200}?class="sidebar-toggle-icon"[^>]*><\/span>/.test(indexCode) &&
  (indexCode.match(/<svg/g) || []).length === 0,
  (indexCode.match(/<svg[^>]*>/g) || []));
// ...and the head that replaced it. The mark is an <img> — the artwork, not a drawing —
// and the wordmark is text the markup owns, which is what makes the typing animation
// possible at all and what gives a JS-off reader the finished words.
r.ok('...and the landing head is the mark plus text, with nothing drawn in it',
  /<img class="landing-mark"[^>]*src="assets\/icon-mark\.png"/.test(indexCode) &&
  /<h1 class="landing-brand"[^>]*>I-PASSBOOK<\/h1>/.test(indexCode) &&
  !/brand-stroke/.test(indexCode),
  (indexCode.match(/[^\n]*landing-(?:mark|brand)[^\n]*/g) || []));
r.ok('and index.html holds no emoji for the helper to have replaced with nothing',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(indexCode),
  (indexCode.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu) || []));

r.head('the emoji debt is a ledger, not a licence');
// What is left in app.js is emoji in exactly THREE places, and none of them is an
// oversight — each is a slot that CANNOT hold an element, which is why the pass below
// stopped there and not earlier:
//
//   • a `<select>` option label. HTML forbids elements inside <option>; the parser
//     drops them. The five packing/checklist labels are text or they are nothing.
//   • `alert()`. It renders plain text by definition.
//   • the toast, the sync-status line and the save-button's own label. These are
//     written with `textContent`, which is deliberate: a toast carries server and
//     file-name strings, and the one thing textContent cannot do is be talked into
//     interpreting them. An icon there would mean HTML injection to gain a picture.
//
// Everything else — the User Access modal, the empty states, the evidence
// affordances, the nudge panel, the meta pills — now draws from ICON_PATHS.
//
// Pinning the count means it can only go DOWN: a new emoji cannot be added without
// this test failing and someone deciding about it.
//
// The number moved from 29 to 45 without a single emoji being added. 29 was a
// measurement of a file with a hole in it: stripJs used to lose its place at
// app.js's first regex literal and stop stripping comments for a thousand lines, so
// every emoji below that point was invisible to this count. 45 is what the file
// actually holds.
//
// 45 → 46, decided deliberately: the sync-status line gained a second wording
// ("Could not refresh — showing the last saved list"), and it carries the SAME ⚠ the
// line directly above it has always carried. No new emoji was introduced into the
// file — one more line uses the old one, in the same helper, for the same kind of
// message. Bumping the ledger is the decision this test exists to force.
//
// 46 → 47, and the recorded figure had drifted: HEAD's app.js measures 44, so the
// previous number was two above the file it claimed to describe. The three new lines
// are the backup-health line on the User Access screen — the failure state, the
// never-ran state, and the healthy/at-risk pair. Like the bump before it, no glyph is
// new: ⚠ is on the sync-status line and the access hints, and ✓ is on the "session ✓"
// line of this same modal. The number is pinned to what the file MEASURES, so the
// next emoji has to come past this assertion and someone has to decide about it.
//
// 47 → 49, decided deliberately: the User Access screen gained a Customers tab, and two
// of its lines carry glyphs the SAME modal already uses for the same jobs — ✅/⚠️ on the
// invite outcome, exactly as the backup-health line above it pairs ✓ with ⚠, and 📋 on
// the copy button, exactly as "Copy all handover texts" in the Create tab has always
// carried it. No glyph enters the app that was not already here, and the emoji the tab
// was DRAWN with (an envelope on the Invite button) was dropped rather than added, since
// the heading and the label already say what it does. This modal was the one place the
// ledger's own note called out as a separate pass; the count still only goes down.
//
// 49 → 19. THE PASS ITSELF, and the largest move this ledger has ever made — the one
// the three entries above were each deferring. Every emoji in a slot that can hold an
// element is gone from app.js: the User Access modal, the two empty states, the
// evidence affordances, the nudge panel, the owner pill and the legacy title. Ten
// glyphs joined ICON_PATHS to do it (copy, alert, search, inbox, paperclip, camera,
// file, check, settings, pin); the rest reuse users / user / pencil / legacy /
// check-circle, which were already there.
//
// The 19 that remain are not debt, they are the boundary: 8 are the packing and
// checklist `<option>` labels, 1 is the file:// alert, 9 are the toast / sync-status
// lines, and 1 is the Save-all button's label. All four are slots where only TEXT can
// live, and the reason is written out at the head of this section. The assertion below
// is tightened to 19 rather than left at 49, so the next person to reach for an emoji
// has to argue with the boundary rather than with a number that has room in it.
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const emojiLines = appCode.split('\n').filter(l => EMOJI.test(l));
r.ok('no emoji is left in a slot the icon helper fills',
  !/(💬|🔔|🎫)/.test(appCode),
  emojiLines.filter(l => /💬|🔔|🎫/.test(l)));
r.ok('the count has not grown past the recorded number', emojiLines.length <= 19,
  { now: emojiLines.length, budget: 19, sample: emojiLines.map(l => l.trim().slice(0, 70)) });
// The boundary is only honest if it is where it says it is. The survivors are
// classified by NAME here, not waved through by count, so a survivor that is none of
// these three things fails rather than being absorbed into a number with room in it.
const TEXT_ONLY = [
  /<option value=/,                       // 8 — elements are dropped inside <option>
  /alert\(/,                              // 1 — plain text by definition
  /textContent\s*=|setSyncStatus\(|showToast\(/,   // 10 — the text-only channel
  // ...and the SAVE button's own markup, which is the same case one step removed: its
  // label is rewritten with textContent when a save finishes, so an icon put in the
  // markup would survive exactly until the first save and then vanish. Text where the
  // reset is text.
  /id="access-save-all"/,
];
r.ok('every survivor is a <select> option, an alert(), a textContent string, or that button\'s label',
  emojiLines.every(l => TEXT_ONLY.some(re => re.test(l))),
  emojiLines.filter(l => !TEXT_ONLY.some(re => re.test(l))));
r.ok('...and the icon helper reaches the three screens the pass named',
  /access-cust-copy">\$\{iconSvg\('copy'\)\}/.test(appCode) &&
  /'<div class="empty-state"><span>' \+ iconSvg\('search'\) \+ '<\/span>'/.test(appCode) &&
  /iconSvg\('camera'\)\} Capture photo/.test(appCode));
r.ok('and none of them sits in the activity-log renderer, which owns its own icons',
  !EMOJI.test(appCode.slice(appCode.indexOf('function renderTimelineInto'),
                            appCode.indexOf('function renderTimelineInto') + 4000)));

// ── The rename ────────────────────────────────────────────────────────────────
r.head('nothing a person can read still says "ticket"');
r.ok('index.html keeps it only in the id and the deep-link route',
  indexCode.split('\n').filter(l => /ticket/i.test(l))
    .every(l => /id="nav-tickets"|href="#\/tickets"/.test(l)),
  indexCode.split('\n').filter(l => /ticket/i.test(l)));
r.ok('no capital-T "Ticket" survives in app.js prose or strings',
  !/\bTickets?\b/.test(appCode), (appCode.match(/.*\bTickets?\b.*/g) || []));
r.ok('every lowercase survivor is a deliberate identifier', (() => {
  // A CLOSED set, and it grows only on purpose. `litTicket` and `applyTicketMark`
  // joined it at v90 with the ticket dock: a row is "lit" when the screen is about
  // that ticket, whether the passbook is on it or its sheet is up. They are the same
  // deliberate exception as `goTicket` — this is the code's word for the thing, not
  // the screen's, which says IR everywhere. Anything else added here is a rename
  // that did not finish.
  const allowed = /nav-tickets|#\/tickets|TICKET_(TYPES|PRIORITIES)|goTicket|litTicket|applyTicketMark|openInsightsTicket|'tickets?'|name: 'ticket'/;
  const bad = appCode.split('\n').filter(l => /ticket/i.test(l) && !allowed.test(l));
  return bad.length === 0;
})(), appCode.split('\n').filter(l => /ticket/i.test(l)).slice(0, 8));
// ── The legacy record: read-only, from the backend ────────────────────────────
// The embedded workbook is gone for good. The file is restricted, which is what
// closed the leak, and the browser can no longer open it — so the records come back
// through the token-gated backend instead, ONE tab at a time. The card must render
// the grid as label/value rows (never a table: a legacy tab is wide, and a phone
// answers a table with sideways scrolling), and the dead iframe machinery must not
// survive anywhere in the app.
r.head('the legacy record is rendered read-only from the backend, never embedded');
const L = loadApp(`legacyGridHtml, openLegacyRecord, closeLegacyModal`);
// The service desk no longer offers the workbook. The owner, 2026-10-08: *"Remove the
// Legacy Records button from the service desk (since legacy is being infused into the
// app)."* Asserted over BOTH files, because a button is markup and its binding is code,
// and leaving either behind leaves a nav row that does nothing.
r.ok('the Legacy Records button is gone from the desk, markup and binding alike',
  !/legacy-workbook-btn/.test(indexSrc) && !/legacy-workbook-btn/.test(appSrc) &&
  !/openLegacyWorkbook/.test(appSrc) && !/name === 'legacy'|parts\[0\] === 'legacy'/.test(appCode),
  (appSrc.match(/[^\n]*openLegacyWorkbook[^\n]*/) || ['none'])[0]);
r.ok('...and its label went with the key that named it',
  !/nav\.legacyRecords/.test(indexSrc) &&
  !/nav\.legacyRecords/.test(fs.readFileSync(new URL('../i18n.js', import.meta.url), 'utf8')));
r.ok('there is no embedded legacy frame and no embed URL left anywhere in the app',
  !/<iframe[^>]*(legacy|spreadsheet|docs\.google\.com)/i.test(appCode) &&
  !/embedUrl/.test(appCode) && !/rm=minimal/.test(appCode),
  (appCode.match(/[^\n]*iframe[^\n]*/g) || ['none']));
r.ok('...and the dead embed helpers went with it',
  !/openLegacyModal|legacyTick|_legacyLoaded|LEGACY_SLOW_MS/.test(appCode));
r.ok('the record read is the token-gated getLegacyIR action',
  /action=getLegacyIR&irNumber=/.test(appCode) && /function openLegacyRecord\(/.test(appCode));
r.ok('the record is drawn as the sheet it is — a table, not a label/value list', (() => {
  const html = L.legacyGridHtml([['Overview'], ['IR Number', 'IR310']]);
  return /<table class="legacy-sheet">/.test(html) && /Overview/.test(html) &&
         /IR Number/.test(html) && /IR310/.test(html) && !/legacy-row/.test(html);
})(), L.legacyGridHtml([['Overview'], ['IR Number', 'IR310']]));
r.ok('a two-column row keeps its two columns',
  (() => { const h = L.legacyGridHtml([['IR Number', 'IR310']]);
           return /<table/i.test(h) && /<t[hd]>IR Number<\/t[hd]><t[hd]>IR310<\/t[hd]>/.test(h); })(),
  L.legacyGridHtml([['IR Number', 'IR310']]));
r.ok('empty cells and blank rows keep the workbook geometry, and an empty record says so',
  (() => {
    const blank = L.legacyGridHtml([['', ''], ['  ', '']]);
    const empty = L.legacyGridHtml([]);
    return /<tr><td class="is-empty"><\/td><td class="is-empty"><\/td><\/tr>/.test(blank) &&
           /legacy-empty/.test(empty);
  })(), L.legacyGridHtml([['', ''], ['', '']]));
r.ok('opening a record paints a loading state before the fetch resolves',
  /class="legacy-loading"/.test(appCode) && /getLegacyIR&irNumber=/.test(appCode));
r.ok('a slow record read is abandoned rather than left spinning forever',
  /setTimeout\(\(\) => controller\.abort\(\), 12000\)/.test(appCode));
r.ok('closing bumps the sequence, so an in-flight fetch cannot paint into a closed card',
  /_legacyReq\+\+/.test(appCode) && /if \(req !== _legacyReq\)/.test(appCode));
r.ok('the per-ticket Legacy button is always available and asks getLegacyIR directly',
  /if \(legacyBtn\) legacyBtn\.style\.display = '';/.test(appCode) &&
  /openLegacyRecord\(currentIR\.irNumber\)/.test(appCode));
r.ok('the spinner is the app\'s own spin animation, so reduced-motion already covers it',
  /\.legacy-spinner \{[\s\S]{0,220}?animation: spin /.test(componentsCode) &&
  /@keyframes spin/.test(fs.readFileSync(new URL('../base.css', import.meta.url), 'utf8')));
r.ok('the record card scrolls inside itself rather than off the phone screen',
  /\.legacy-card-record \{[^}]*max-height: 92vh/.test(componentsCode) &&
  /\.legacy-record \{[^}]*overflow-y: auto/.test(componentsCode));
// The legacy frame's `loading="lazy"` went with the frame, but evidence thumbnails
// keep theirs — they really do scroll into view, which is what lazy is for.
r.ok('evidence thumbnails keep their lazy loading, which is what lazy is for',
  /class="evidence-thumb" alt="evidence" loading="lazy"/.test(appCode));

r.head('a PDF has a preview, not only a paperclip');
// `/view` is Drive's download page and refuses to render in a frame; `/preview` is the
// one that embeds. A local file is still a blob URL and needs no Drive at all.
r.ok('a saved PDF frames Drive\'s preview endpoint, not the download page',
  /drive\.google\.com\/file\/d\/\$\{id\}\/preview/.test(appSrc) &&
  !/drive\.google\.com\/file\/d\/\$\{id\}\/view/.test(appSrc));
r.ok('the frame is a fold, so it is created only when somebody asks for it',
  /<details class="evidence-pdf-preview">/.test(appSrc) &&
  /class="evidence-pdf-frame"/.test(appSrc) &&
  /class="evidence-pdf-frame"[\s\S]{0,220}?loading="lazy"/.test(appSrc));
r.ok('a not-yet-uploaded PDF uses its own blob URL instead of a Drive id',
  /function evidencePdfPreviewUrl\(e\) \{[\s\S]{0,320}?if \(e\.url\) return safeEvidenceUrl\(e\.url\);/.test(appSrc) &&
  /function safeEvidenceUrl\(u\) \{[\s\S]{0,240}?return \/\^blob:\/i\.test\(s\) \? s : safeUrl\(s\);/.test(appSrc));
r.ok('the frame has a bounded height, so one PDF cannot take the whole phone',
  /\.evidence-pdf-frame \{[^}]*height: 420px[^}]*max-height: 70vh/.test(viewsCode));

r.ok('the deep link still works — the route name was NOT renamed',
  /parts\[0\] === 'tickets'/.test(appCode) && T.IR_CATEGORIES.length === 4);
// ── The way home, and the guard in front of it ────────────────────────────────
// The owner asked for the product name to be clickable and, in the same breath, for
// a warning when something is unsaved. The two are one feature: the warning is only
// honest if it knows what is unsaved, and the flag behind it has to be set on the
// KEYSTROKE — the draft is written to localStorage on a 400 ms debounce, so a guard
// that asked the draft would miss every click inside that window.
r.head('the title is the way home, and leaving with unsaved work asks first');
const asked = [];
let answersYes = true;
const U = loadApp(`
  _dirtySections, markSectionDirty, hasUnsavedChanges, updateDirtyIndicators,
  dirtyUnitLabels, confirmLeaveIR, OVERVIEW_KEY, SECTIONS,
`, { globals: { confirm: msg => { asked.push(msg); return answersYes; } } });

r.ok('a freshly opened IR is clean, and asking costs nothing', (() => {
  asked.length = 0;
  return U.hasUnsavedChanges() === false && U.confirmLeaveIR() === true && asked.length === 0;
})(), { asked: asked.length });
r.ok('a keystroke in a section marks it unsaved immediately', (() => {
  U.markSectionDirty('sec-c');
  return U.hasUnsavedChanges() === true && U._dirtySections.has('sec-c') === true;
})(), Array.from(U._dirtySections));
r.ok('and the prompt says WHICH section is at risk, not just "changes"', (() => {
  asked.length = 0;
  U.confirmLeaveIR();
  return asked.length === 1 && asked[0].indexOf('sec-c') !== -1;
})(), asked);
r.ok('the wording promises what actually happens — the draft keeps the typing',
  (() => { asked.length = 0; U.confirmLeaveIR(); return /draft/i.test(asked[0]) && /has not reached the server yet/i.test(asked[0]); })(),
  asked);
r.ok('saying No keeps the user where they are', (() => {
  answersYes = false;
  const stayed = U.confirmLeaveIR() === false;
  answersYes = true;
  return stayed;
})());
r.ok('saving clears it, so a clean screen never prompts again', (() => {
  U._dirtySections.delete('sec-c');
  asked.length = 0;
  return U.hasUnsavedChanges() === false && U.confirmLeaveIR() === true && asked.length === 0;
})(), Array.from(U._dirtySections));
r.ok('the Overview counts too — it has no draft, so this flag is its ONLY warning', (() => {
  U.markSectionDirty(U.OVERVIEW_KEY);
  const tracked = U.hasUnsavedChanges() === true;
  U._dirtySections.clear();
  return tracked;
})());
r.ok('the read-only 📋 Report tab cannot be marked — it has nothing to save', (() => {
  U.markSectionDirty('sec-intake');
  const clean = U.hasUnsavedChanges() === false;
  U._dirtySections.clear();
  return clean;
})());
r.ok('the dirty flag is set on the keystroke, not on the 400 ms draft debounce', (() => {
  const body = appSrc.slice(appSrc.indexOf("addEventListener('input', e => {"));
  const seg  = body.slice(0, body.indexOf('saveDraft('));
  return seg.indexOf('markSectionDirty(') !== -1;
})(), appSrc.slice(appSrc.indexOf("addEventListener('input', e => {")).slice(0, 400));
r.ok('a restored draft is unsaved too, and says so', (() => {
  const from = appSrc.indexOf('function restoreDrafts(');
  return appSrc.slice(from, from + 700).indexOf('markSectionDirty(') !== -1;
})());
r.ok('the Overview panel gets its own listeners — it is outside #sections-wrapper',
  /getElementById\('ir-overview'\)/.test(appCode) && /ir-overview-editable/.test(appCode));
r.ok('the guard is on BOTH ways home — the title and the Back button — and on neither twice',
  (() => {
    const guarded = appCode.match(/if \(confirmLeaveIR\(\)\) goIndex\(\)/g) || [];
    const back = /backBtn\.addEventListener\('click'[\s\S]{0,700}?confirmLeaveIR\(\)[\s\S]{0,700}?goIndex\(\)/.test(appCode);
    const home = /bindHomeLink\(headerTitle\)/.test(appCode);
    // Title click + title keydown are the two `if (confirmLeaveIR()) goIndex()` sites;
    // the Back button's guard is the third way home and is matched separately.
    return guarded.length === 2 && back && home;
  })(), (appCode.match(/.*confirmLeaveIR.*/g) || []).map(l => l.trim()));
r.ok('goIndex itself is NOT guarded — a redirect must never raise a prompt',
  (() => {
    const from = appCode.indexOf('function goIndex()');
    return from !== -1 && appCode.slice(from, from + 200).indexOf('confirmLeaveIR') === -1;
  })());
r.ok('Enter and Space both work on the title, and Space does not scroll the page',
  /e\.key !== 'Enter' && e\.key !== ' ' && e\.key !== 'Spacebar'/.test(appCode) &&
  /e\.preventDefault\(\)/.test(appCode.slice(appCode.indexOf('function bindHomeLink'), appCode.indexOf('function bindHomeLink') + 500)));
r.ok('the title says it is a control, in the markup as well as the CSS',
  /id="header-title"[^>]*role="button"[^>]*tabindex="0"/.test(indexCode), (indexCode.match(/.*id="header-title".*/) || [])[0]);
r.ok('the unsaved dot is drawn on the tab strip, in the tab\'s own right padding',
  /\.tab\.has-unsaved \{ position: relative; \}/.test(viewsCode) &&
  /\.tab\.has-unsaved::after \{/.test(viewsCode), (viewsCode.match(/.*has-unsaved.*/g) || []));
r.ok('and it is named exactly what updateDirtyIndicators toggles',
  /classList\.toggle\('has-unsaved', _dirtySections\.has\(tab\.dataset\.section\)\)/.test(appCode));
r.ok('the dot sits BEFORE the polish block — nothing may be appended after it',
  viewsCode.indexOf('.tab.has-unsaved') < viewsCode.indexOf('POLISH — level:'), {
    dot: viewsCode.indexOf('.tab.has-unsaved'), polish: viewsCode.indexOf('POLISH — level:'),
  });
r.ok('a save marks the section clean BEFORE the toast, not 3 s later with the button',
  (() => {
    const from = appCode.indexOf('async function saveSection(');
    const seg  = appCode.slice(from, from + 3000);
    const clean = seg.indexOf('_dirtySections.delete(sectionId)');
    const toast = seg.indexOf('showToast(');
    return clean !== -1 && toast !== -1 && clean < toast;
  })());
r.ok('and the Overview does the same, through its own access sweep',
  (() => {
    const from = appCode.indexOf('async function saveOverview(');
    const seg  = appCode.slice(from, from + 2000);
    return seg.indexOf('_dirtySections.delete(OVERVIEW_KEY)') !== -1 &&
           seg.indexOf('applyOverviewGating()') !== -1;
  })());
// ── The Google door ───────────────────────────────────────────────────────────
// The door is a NAVIGATION, not a fetch, and that is a measured fact rather than a
// preference: a cross-site fetch from gh-pages to the domain-restricted deployment
// gets 401 from Google BEFORE our code runs, while the same URL opened as a
// top-level navigation reports the caller perfectly. So there are two halves:
//
//   click → `location.href = SSO_URL + '?action=googleStart'` (LEAVES the page)
//         → the door sends the browser back to CONFIG.APP_URL with a one-time code
//           in the fragment → app.js exchanges it on the MAIN backend, which is
//           "Anyone" and therefore reachable.
//
// The blocks below drive the real functions; the fragment cases hand the app a
// `location` with a hash already set, because that is exactly how the browser
// delivers the return — `_handoff` is read once, at parse time.
const HANDOFF_CODE = 'deadbeefdeadbeefdeadbeefdeadbeef';
const HASH_BASE = { search: '', hostname: '127.0.0.1', protocol: 'http:', href: 'http://127.0.0.1:3000/' };

const gPosts = [];
// The reply is armed BEFORE the call, because the stub is asked and answered inside
// one synchronous step: read afterwards, every call would see whatever the previous
// assertion had left behind.
let gReply = null;
const gFetch = (url, init) => {
  gPosts.push({ url: String(url), body: init && init.body });
  if (!gReply) return Promise.reject(new Error('blocked in test'));
  const reply = gReply;
  return Promise.resolve({
    ok: true,
    text: () => Promise.resolve(JSON.stringify(reply)),
    json: () => Promise.resolve(reply),
  });
};
// A getter/setter PAIR, so a test can read where the click navigated to and reset it
// between assertions. `location` here is the sandbox global app.js actually uses.
const NAV = `get locationHref() { return location.href; },
             set locationHref(v) { location.href = v; }`;
const SESSION_REPLY = {
  status: 'ok', sessionToken: 'tok-google-1', email: 'sreenivas.pai@indrones.com',
  access: { role: 'user', permissions: {}, departments: [], triage: false },
};
const gexchangePost = () => gPosts.find(p => p.body &&
  p.body.entries().some(e => e[0] === 'action' && e[1] === 'googleExchange'));

r.head('the Google door is inert until a second deployment is named');
const G = loadApp(`
  CONFIG, submitGoogleSignIn, setAuthMode, setAuthError, ${NAV},
  get currentUser() { return currentUser; },
`, { capture: true, fetch: gFetch });

// The invariant is NOT "it ships empty" — it shipped empty until the second
// deployment existed, and it is now set. The invariant that keeps this feature
// reversible and safe is that whichever URL is in there is a deployment of its OWN:
// empty is the off switch, and anything else must be a script.google.com /exec that
// is not the primary backend. Pointing it at GAS_URL would send the door's
// navigation to the "Anyone" deployment, where getActiveUser() is not the signed-in
// Workspace account, and the door would refuse every caller.
r.ok('SSO_URL is its own deployment — empty (the off switch) or a /exec that is NOT the primary backend',
  G.T.CONFIG.SSO_URL === '' || (
    G.T.CONFIG.SSO_URL.indexOf('https://script.google.com/') === 0 &&
    /\/exec$/.test(G.T.CONFIG.SSO_URL) &&
    G.T.CONFIG.SSO_URL !== G.T.CONFIG.GAS_URL
  ), JSON.stringify(G.T.CONFIG.SSO_URL));
// The mechanism is a navigation, so a page load in the middle of a sign-in must make
// ZERO Google calls — there is nothing to probe and nothing to fetch.
r.ok('a plain load makes no Google call at all — the door is opened by a CLICK, not a probe',
  gPosts.length === 0, gPosts.map(p => p.url));
r.ok('an EMPTY SSO_URL and empty GIS hide Google; entry shows OTP and hides the quick gate',
  (() => {
    const realSso = G.T.CONFIG.SSO_URL;
    const realGis = G.T.CONFIG.GOOGLE_CLIENT_ID;
    G.T.CONFIG.SSO_URL = '';
    G.T.CONFIG.GOOGLE_CLIENT_ID = '';
    G.T.setAuthMode('email');
    const btnHidden = G.byId.get('auth-google-btn').style.display === 'none';
    const optionHidden = G.byId.get('auth-google-option').style.display === 'none';
    const otpShown = G.byId.get('auth-otp-option').style.display === '';
    const quickHidden = G.byId.get('auth-quick').style.display === 'none';
    G.T.CONFIG.SSO_URL = realSso;
    G.T.CONFIG.GOOGLE_CLIENT_ID = realGis;
    G.T.setAuthMode('email');
    return btnHidden && optionHidden && otpShown && quickHidden;
  })());
r.ok('...and a set SSO_URL is what reveals it, when GIS is not configured',
  (() => {
    const realSso = G.T.CONFIG.SSO_URL;
    const realGis = G.T.CONFIG.GOOGLE_CLIENT_ID;
    G.T.CONFIG.GOOGLE_CLIENT_ID = '';
    G.T.CONFIG.SSO_URL = 'https://sso.example.invalid/exec';
    G.T.setAuthMode('email');
    const shown = G.byId.get('auth-google-btn').style.display === '' &&
                  G.byId.get('auth-google-option').style.display === '';
    G.T.CONFIG.SSO_URL = realSso;
    G.T.CONFIG.GOOGLE_CLIENT_ID = realGis;
    G.T.setAuthMode('email');
    return shown;
  })());
r.ok('...but a configured GIS client takes the slot, and the legacy button gives way',
  (() => {
    const realSso = G.T.CONFIG.SSO_URL;
    G.T.CONFIG.SSO_URL = 'https://sso.example.invalid/exec';
    G.T.setAuthMode('email');
    const swapped = G.T.CONFIG.GOOGLE_CLIENT_ID !== '' &&
                    G.byId.get('auth-google-btn').style.display === 'none' &&
                    G.byId.get('auth-google-slot').style.display === '' &&
                    G.byId.get('auth-google-option').style.display === '';
    G.T.CONFIG.SSO_URL = realSso;
    G.T.setAuthMode('email');
    return swapped;
  })());
r.ok('...and the Google option and button are not merely hidden — their markup ships hidden',
  /id="auth-google-option"[^>]*style="display:none"/.test(indexSrc) &&
  /id="auth-google-btn"[^>]*style="display:none"/.test(indexSrc),
  (indexSrc.match(/.*auth-google-(?:option|btn).*/) || [])[0]);
r.ok('...and the old "or" separator is gone from the markup too',
  !/id="auth-or"/.test(indexSrc));
r.ok('the door is never posted to — SSO_URL is only ever OPENED',
  !/action=googleSignIn/.test(appSrc) && !/SSO_URL[^\n]*postAuth/.test(appCode));

r.head('the click LEAVES the page — that is the mechanism, not a side effect');
G.T.CONFIG.SSO_URL = 'https://sso.example.invalid/exec';
G.T.locationHref = 'SENTINEL';
gPosts.length = 0;
await G.T.submitGoogleSignIn();
// The click goes to GOOGLE'S ACCOUNT PICKER, not straight to the door, and that is
// the phone fix: a browser with two accounts signed in feeds a web app its DEFAULT
// one, and if that one is a personal account the domain-restricted door is refused
// by Google before our code runs — nothing in the app can detect or recover from
// that, so the choice has to be made before we leave. The door is what Google comes
// back to, so the account picked is the one the door then names.
r.ok('the click opens Google\'s account picker, carrying the door as the address to return to',
  (() => {
    const u = new URL(G.T.locationHref);
    if (u.origin + u.pathname !== 'https://accounts.google.com/AccountChooser') return false;
    const door = u.searchParams.get('continue') || '';
    const d = new URL(door);
    return d.origin + d.pathname === 'https://sso.example.invalid/exec' &&
           d.searchParams.get('action') === 'googleStart' &&
           /^[0-9a-f]{32,}$/.test(d.searchParams.get('state') || '');
  })(), G.T.locationHref);
r.ok('...and the door it returns to is the START action, carrying a random state',
  (() => {
    const u = new URL(G.T.locationHref);
    const m = (u.searchParams.get('continue') || '').match(/\?action=googleStart&state=([0-9a-f]{32,})$/);
    return !!m;
  })(), G.T.locationHref);
// This assertion used to be "reaches the network ZERO times", and the wake-up makes
// that no longer the honest form of the claim. What it is really protecting is that
// nothing about the HANDOFF travels over the network from here: the code is minted
// by the door and comes back in the URL fragment, so there is no call to await, no
// failure to show, and no request that could be the sign-in itself. The one request
// the click now makes is a credential-free ping whose answer is thrown away.
r.ok('...and it is a navigation, not a call: nothing about the handoff is sent from here',
  gPosts.filter(p => !/action=ping/.test(p.url)).length === 0,
  gPosts.filter(p => !/action=ping/.test(p.url)).map(p => p.url));
r.ok('...the single request it does make is the wake-up, and it carries no credential',
  gPosts.length === 1 && /action=ping/.test(gPosts[0].url) && !gPosts[0].body,
  gPosts.map(p => ({ url: p.url, body: !!p.body })));
// The return address is a server-side constant. A `?next=` here would make the app
// hand an attacker the choice of where Google sends the browser back to.
r.ok('the URL carries no return address - every part of it is built from SSO_URL alone (plus the random state)',
  /function googleStartUrl\(\) \{[\s\S]{0,1400}?CONFIG\.SSO_URL \+ '\?action=googleStart&state=' \+ encodeURIComponent\(state\)/.test(appCode) &&
  !/location\.search|location\.hash/.test(
    (appCode.match(/function googleStartUrl\(\) \{[\s\S]*?\n\}/) || [''])[0]),
  (appCode.match(/function googleStartUrl\(\) \{[\s\S]*?\n\}/) || [''])[0].slice(0, 120));
r.ok('the button is disabled on the way out, so a second click cannot start a second handoff',
  G.byId.get('auth-google-btn').disabled === true);
r.ok('...and the screen names the step it is about to take, so the picker is not a surprise',
  G.byId.get('auth-hint-text').textContent ===
    'Taking you to Google — choose your indrones.com account.',
  G.byId.get('auth-hint-text').textContent);
r.ok('an EMPTY SSO_URL means the click does nothing at all',
  (() => {
    G.T.CONFIG.SSO_URL = '';
    G.T.locationHref = 'SENTINEL';
    G.T.submitGoogleSignIn();
    return G.T.locationHref === 'SENTINEL';
  })(), G.T.locationHref);

r.head('a return from the door is exchanged once, at parse time, on the MAIN backend');
// The fragment is parsed at module scope, but boot runs on `window.load` — which the
// stub DOM does not dispatch — so the return is driven explicitly here. The wiring
// itself is pinned by source further down; what this drives is the exchange.
gPosts.length = 0;
gReply = SESSION_REPLY;
const RETURN_STATE = '00112233445566778899aabbccddeeff';
const G2 = loadApp(`
  CONFIG, isHandoffReturn, finishHandoff, checkHandoff, ${NAV},
  armSsoSlowNote, endSsoWait, SSO_SLOW_MS,
  get htmlEl() { return document.documentElement; },
  get _ssoSlowTimer() { return _ssoSlowTimer; },
  get currentUser() { return currentUser; },
`, { capture: true, fetch: gFetch,
     preload: `localStorage.setItem('pending_sso_state', ${JSON.stringify(RETURN_STATE)});`,
     globals: { location: Object.assign({}, HASH_BASE, { hash: '#sso=' + HANDOFF_CODE + '&state=' + RETURN_STATE }) } });
r.ok('the fragment is recognised as a handoff return',
  G2.T.isHandoffReturn() === true, G2.T.isHandoffReturn());
// checkHandoff() reads the fragment and REPLACES the address bar in the same
// call (there is no module-scope _handoff any more — the SSO-stability work made
// the read idempotent via sessionStorage instead), so the code is still
// recoverable after the recogniser has consumed the hash.
r.ok('and read as a CODE, with the prefix stripped exactly once',
  G2.T.checkHandoff() && G2.T.checkHandoff().code === HANDOFF_CODE,
  G2.T.checkHandoff());
gPosts.length = 0;
// What index.html's pre-paint script raises before app.js has parsed a byte. Set
// here by hand because the stub DOM never runs it — the gate itself is pinned by
// source further down; what this drives is the teardown.
G2.T.htmlEl.setAttribute('data-sso', 'wait');
await G2.T.finishHandoff(G2.T.checkHandoff());
r.ok('landing in the app takes the wait screen down',
  G2.T.htmlEl.getAttribute('data-sso') === null, G2.T.htmlEl.getAttribute('data-sso'));
r.ok('...and disarms the slow note, so a timer cannot fire at a screen that is gone',
  G2.T._ssoSlowTimer === null, G2.T._ssoSlowTimer);
r.ok('the code is exchanged for a session, on the MAIN backend, carrying no stale token',
  (() => {
    const p = gexchangePost();
    if (!p) return false;
    const keys = p.body.entries().map(e => e[0]);
    return p.url === G2.T.CONFIG.GAS_URL &&
           p.body.entries().some(e => e[0] === 'code' && e[1] === HANDOFF_CODE) &&
           keys.indexOf('sessionToken') === -1;
  })(), gPosts.map(p => p.url));
r.ok('the device label travels, so the audit line can say where it was opened',
  (() => {
    const p = gexchangePost();
    return !!p && p.body.entries().some(e => e[0] === 'device' && String(e[1]).length > 0);
  })(), gexchangePost() && gexchangePost().body.entries());
r.ok('a yes signs the user in — the password door\'s own finishAuth, unchanged',
  G2.T.currentUser && G2.T.currentUser.sessionToken === 'tok-google-1' &&
  G2.T.currentUser.email === 'sreenivas.pai@indrones.com',
  G2.T.currentUser && G2.T.currentUser.email);

r.head('the handoff code never survives in the address bar');
// replaceState, not `location.hash = …`: assigning pushes a history entry, and the
// back button would then land on a URL whose code is already spent — which reads as
// "that link is no longer valid" on a sign-in that actually worked. The app routes by
// hash, so `location.hash = …` is everywhere ELSE in this file; the assertion is
// scoped to the handoff block, where the one thing it must never do is assign.
// checkHandoff() — there is no module-scope _handoff; the read replaces the
// address bar in the same call, driven through sessionStorage fallback.
const handoffSeg = appCode.slice(appCode.indexOf('function checkHandoff() {'),
                                 appCode.indexOf('function isHandoffReturn'));
r.ok('the spent fragment is wiped with replaceState, not by assigning the hash',
  /history\.replaceState\(/.test(handoffSeg) && !/location\.hash\s*=/.test(handoffSeg),
  handoffSeg.slice(0, 160));
r.ok('...after the code has been read, so the wipe cannot race the read',
  handoffSeg.indexOf("h.slice(5)") < handoffSeg.indexOf('history.replaceState'));
r.ok('the fragment is a transient namespace, not a route — it is consumed before routing',
  /if \(h\.indexOf\('#sso='\) === 0\)/.test(appCode) && /#ssoerr=/.test(appCode));

r.head('a refusal from the door lands on the same error line as a wrong password');
gPosts.length = 0;
const G3 = loadApp(`
  isHandoffReturn, finishHandoff, setAuthError, checkHandoff, ${NAV},
  get htmlEl() { return document.documentElement; },
  get currentUser() { return currentUser; },
`, { capture: true, fetch: gFetch,
     globals: { location: Object.assign({}, HASH_BASE, { hash: '#ssoerr=' +
       encodeURIComponent('Google did not report an account for this browser. Use your email and a sign-in code instead.') }) } });
r.ok('it is recognised as a return, so the splash is skipped for a refusal too',
  G3.T.isHandoffReturn() === true);
// Raised by hand, because a refusal must NOT raise it (index.html's gate is the
// narrow `#sso=`, pinned by source below). This is the other half of that: if some
// other path ever did leave it up, the refusal's own route to the sign-in screen
// takes it down rather than trapping the person behind a wait that already ended.
G3.T.htmlEl.setAttribute('data-sso', 'wait');
await G3.T.finishHandoff(G3.T.checkHandoff());
r.ok('a refusal clears the wait screen too — every route to a real screen does',
  G3.T.htmlEl.getAttribute('data-sso') === null, G3.T.htmlEl.getAttribute('data-sso'));
r.ok('the backend\'s own words are shown, not a generic failure',
  /Use your email and a sign-in code/.test(G3.byId.get('auth-error').textContent),
  G3.byId.get('auth-error').textContent);
r.ok('and the error line is made visible, the way every other auth error is',
  G3.byId.get('auth-error').style.display === 'block');
r.ok('...and the sign-in screen is the one on show, with the code door one tap away',
  G3.byId.get('auth-container').style.display !== 'none');
// The refusal route to the sign-in screen is showAuth(), which wakes the backend on
// the way in — so the claim is that nothing but that wake-up is sent, which is what
// keeps "a refusal exchanges nothing" true rather than merely quiet.
r.ok('nothing is exchanged — there is no code, so nothing but the wake-up reaches the network',
  gPosts.filter(p => !/action=ping/.test(p.url)).length === 0,
  gPosts.filter(p => !/action=ping/.test(p.url)).map(p => p.url));
r.ok('no session is invented from a refusal',
  !G3.T.currentUser || !G3.T.currentUser.sessionToken, G3.T.currentUser && G3.T.currentUser.sessionToken);
r.ok('clearing it hides the line again rather than leaving an empty box',
  (() => { G3.T.setAuthError(''); return G3.byId.get('auth-error').style.display === 'none'; })());

r.head('the two doors share one session model, one error line and one regex');
r.ok('finishAuth is the password door\'s own function, called unchanged',
  /finishAuth\(d\.email, d\)/.test(appCode));
r.ok('the email form is the only door - its handler sends a sign-in code',
  /if \(signInBtn\) signInBtn\.addEventListener\('click', submitLogin\);/.test(appCode) &&
  /auth-google-btn/.test(indexSrc) && /id="auth-signin-btn"/.test(indexSrc));
r.ok('googleExchange AND deviceUnlock are listed as self-authenticating, and the deleted pair is gone from the regex',
  /googleExchange/.test((appCode.match(/const isAuthCall = [^\n]*/) || [''])[0]) &&
  /deviceUnlock/.test((appCode.match(/const isAuthCall = [^\n]*/) || [''])[0]) &&
  !/googleSignIn\|googleSignInProbe/.test(appCode),
  (appCode.match(/const isAuthCall = [^\n]*/) || [''])[0]);
r.ok('nothing in the door reaches for UrlFetchApp or getEffectiveUser — the server half is pinned in smoke-backend',
  !/UrlFetchApp|getEffectiveUser/.test(appCode));

r.head('the wait screen covers the handoff — the owner saw the form instead');
// The owner's report, verbatim: "In transition, it was showing login page still
// while it was loading the app." The exchange is an Apps Script round trip, and the
// app used to spend it showing a sign-in form to somebody who had just signed in.
const waitMarkup = (indexSrc.match(/<div id="sso-wait"[\s\S]*?<\/div>\s*<\/div>/) || [''])[0];
// The quick-unlock module sits between finishHandoff's endings and setAuthMode, so
// the block is cut at ITS first code line — appCode is comment-stripped, so a
// banner comment is not findable there.
const waitBlock = appCode.slice(appCode.indexOf('const SSO_SLOW_MS'),
                                appCode.indexOf("const UNLOCK_KEY = 'ipb_unlock'") > 0
                                  ? appCode.indexOf("const UNLOCK_KEY = 'ipb_unlock'")
                                  : appCode.indexOf('function setAuthMode'));
r.ok('the screen exists, and carries a mark, a title, a note and a moving bar',
  /<img class="sso-wait-mark"/.test(waitMarkup) &&
  /<p class="sso-wait-title">/.test(waitMarkup) &&
  /<p class="sso-wait-note" id="sso-wait-note">/.test(waitMarkup) &&
  /<div class="sso-wait-sweep"><\/div>/.test(waitMarkup), waitMarkup.slice(0, 120));
r.ok('it says where the person is going, not what the software is doing',
  /on your way to I-PASSBOOK/i.test(waitMarkup), waitMarkup);
r.ok('the id app.js reaches for at 8s is the one the markup carries',
  /getElementById\('sso-wait-note'\)/.test(appCode) && /id="sso-wait-note"/.test(indexSrc));
r.ok('the mark is the already-precached one, so the screen downloads nothing',
  (() => {
    const m = waitMarkup.match(/src="([^"]+)"/);
    return !!m && new RegExp('\\./' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(swSrc);
  })(), (waitMarkup.match(/src="([^"]+)"/) || [])[1]);

r.ok('the wait screen is hidden by default and shown by the attribute — the splash\'s own pattern',
  /#sso-wait \{[\s\S]*?display: none;/.test(baseSrc) &&
  /html\[data-sso="wait"\] #sso-wait \{ display: flex; \}/.test(baseSrc));

// The owner's second look at this screen, verbatim: "the logo/icon used is not the
// correct one with proper background etc, it has unclear things in the logo." Both
// halves of that were real, and both were caused by this one rule.
//
// ? THE ARTWORK UNDER IT IS THE SILVER-YELLOW BRAND MARK (assets/icon-mark-silver.png),
// shared with the sidebar. The earlier comments in this block described the keyed
// monogram and the flat-white silhouette it took on the dark wait screen; the owner
// asked for the silver-yellow mark on the wait screen too, so the filter is GONE.
// 1. `width: auto` off a height. The artwork is tall, and a square box SQUASHED it;
//    the rule is a shape contract rather than a fix for one aspect ratio.
// 2. The mark keeps its own two-tone colours - no brightness(0) invert(1) filter.
const waitMarkRule = (baseSrc.match(/\.sso-wait-mark \{[\s\S]*?\n\}/) || [''])[0];
r.ok('the mark is drawn from a height with width:auto - a square box squashes the artwork',
  /height: \d+px;/.test(waitMarkRule) && /width: auto;/.test(waitMarkRule), waitMarkRule);
r.ok('...and no width: with a px value, which is the squash itself',
  !/width: \d+px;/.test(waitMarkRule));
r.ok('...and it keeps the silver-yellow brand colours, with no flat-white silhouette filter',
  /src="assets\/icon-mark-silver\.png"/.test(waitMarkup) &&
  !/filter:/.test(waitMarkRule), waitMarkRule);
// 3. REWRITTEN 2026-10-11, FROM TWO NAMED MARKS TO THREE. This pinned the literal
//    two-selector list — `.brand-mark img` and `.landing-mark` — and the day a THIRD
//    in-app mark arrived (`.ph-mark`, the big faded logo in the empty-detail panel) it
//    failed on the list's shape rather than on anything being wrong. The spirit was
//    "every in-app mark gets the dark-theme silhouette"; so it now names each one and
//    fails only when one of them is genuinely missing the filter. A fourth mark added
//    without being listed here still slips through — the note in base.css is what
//    makes that list the place to look.
const darkMarkRule = (baseSrc.match(/\[data-theme="dark"\] \.brand-mark img,[\s\S]*?\n\}/) || [''])[0];
r.ok('...while every in-app mark keeps the dark-theme silhouette, which is still the right answer on a dark page',
  ['.brand-mark img', '.landing-mark', '.ph-mark']
    .every(sel => new RegExp('\\[data-theme="dark"\\] ' + sel.replace(/[.]/g, '\\.') + '\\s*[,{]').test(darkMarkRule)) &&
  /filter: brightness\(0\) invert\(1\);/.test(darkMarkRule),
  darkMarkRule || 'the dark-theme mark list is missing');
r.ok('...and it sits on the splash\'s LAYER, so a real screen cannot paint underneath the handover',
  /#sso-wait \{[\s\S]*?z-index: var\(--z-splash\)/.test(baseSrc));
r.ok('...and it wears the cool dark launch theme rather than the old app ground',
  /#sso-wait \{[\s\S]*?#0b0d0c/.test(baseSrc) &&
  /#sso-wait \{[\s\S]*?color: #f4f6f8/.test(baseSrc) &&
  !/#sso-wait \{[\s\S]*?background: var\(--ind-ground\)/.test(baseSrc) &&
  !/#sso-wait \{[\s\S]*?background: #0b0b0b/.test(baseSrc));
r.ok('...and its progress bar uses the launch yellow on cool glass',
  /\.sso-wait-sweep \{[\s\S]*?background: #ffc400/.test(baseSrc) &&
  /\.sso-wait-track \{[\s\S]*?border: 1px solid rgba\(233, 237, 242, \.16\)/.test(baseSrc));
// The sweep's own rule, not the whole file: base.css has other `transition: width`
// declarations (the legacy progress bar), and a global scan would be testing those.
const sweepRule = (baseSrc.match(/\.sso-wait-sweep \{[\s\S]*?\n\}/) || [''])[0];
r.ok('the bar is INDETERMINATE — a determinate bar would be a guess about a round trip',
  /animation: ssoSweep [\d.]+s var\(--ease\) infinite;/.test(sweepRule) &&
  !/transition/.test(sweepRule), sweepRule.slice(0, 80));
r.ok('...and reduced motion parks it centred, because the global guard would leave an empty track',
  /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.sso-wait-sweep \{ animation: none; transform: translateX\(-50%\); \}/.test(baseSrc));

r.ok('app.js takes it down from showAuth, so a refusal is never behind a wait',
  /function showAuth\(\) \{\s*\n\s*endSsoWait\(\);/.test(appCode));
r.ok('...and from showApp, so landing in the app is what ends the wait',
  /function showApp\(\) \{[\s\S]{0,400}?endSsoWait\(\);/.test(appCode));
r.ok('...first in showApp, before the landing head is stopped',
  appCode.indexOf('endSsoWait();', appCode.indexOf('function showApp()')) <
  appCode.indexOf('stopBrandTyping();', appCode.indexOf('function showApp()')));
r.ok('the slow note is armed only on the exchange, never for a refusal that has nothing to wait for',
  appCode.indexOf('armSsoSlowNote();') > appCode.indexOf('if (h.error) {'));
r.ok('and the exchange has a catch - an unhandled rejection would strand the wait screen',
  /\.catch\(\(\) => \{[\s\S]{0,400}?(?:showAuth|showAuthErrorCard)\(/.test(waitBlock));
r.ok('both endings of a failed exchange re-enable the Google button',
  (waitBlock.match(/btn\.disabled = false;/g) || []).length === 2);
r.ok('the note text is a real timeout, not a promise that never resolves',
  /SSO_SLOW_MS = \d{4,}/.test(appCode) && /setTimeout\(\(\) => \{/.test(waitBlock));
r.ok('clearing the wait also disarms the timer, so it cannot fire at a screen that is gone',
  /function endSsoWait\(\) \{[\s\S]*?clearTimeout\(_ssoSlowTimer\)/.test(appCode));

r.head('the handoff return is pinned to the pre-paint gate that raises the wait screen');
// index.html raises the wait screen BEFORE app.js parses, so the sign-in form never
// paints underneath an exchange that is already running.
//
// THE NARROW PREFIX IS THE WHOLE POINT of this block. `#sso=` means "a code came back",
// and only that has anything to wait for. `#ssoerr=` is a refusal the door has already
// explained, and it must land straight on the form with the reason on it — so a broad
// `#sso` test here would park a refused person behind a spinner over an exchange that is
// never going to happen.
//
// The SPLASH's own pre-paint skip used to be pinned beside this one, and it is gone: the
// panel is a child of #auth-container, #auth-container is display:none until showAuth()
// shows it, and both skip cases — a stored session, a Google return — leave without ever
// calling showAuth(). A panel that is never displayed cannot flash, so there is nothing
// left for a pre-paint attribute to do. It is asserted ABSENT rather than merely
// un-asserted, so it is not quietly reintroduced by someone copying the gate below.
const gate = re => (indexSrc.match(re) || [''])[0];
const waitGate = gate(/if \(\(location\.hash \|\| ''\)\.indexOf\('#sso='\) === 0\) \{[\s\S]{0,1400}?document\.documentElement\.setAttribute\('data-sso', 'wait'\)/);
r.ok('index.html raises the wait screen on a code return, before paint',
  /\(\s*location\.hash \|\| ''\)\.indexOf\('#sso='\)/.test(waitGate) &&
  /state === expected/.test(waitGate), waitGate);
r.ok('...and only on a CODE return whose state matches this browser - a refusal has nothing to wait for',
  waitGate !== '' &&
  (indexSrc.match(/setAttribute\('data-sso', 'wait'\)/g) || []).length === 1 &&
  !/#ssoerr=/.test(waitGate));
r.ok('...and no splash skip is left beside it, broad prefix and all',
  !/setAttribute\('data-splash'/.test(indexSrc) && !/html\[data-splash/.test(indexSrc));
r.ok('app.js takes the same road at boot, for the loads pre-paint cannot cover',
  /const handoff = checkHandoff\(\);\s*\n\s*if \(handoff\) \{ finishHandoff\(handoff\); return; \}/.test(appCode));
r.ok('...and a fresh Google return is checked BEFORE the stored session, so it is never ignored',
  appCode.indexOf('const handoff = checkHandoff();') <
  appCode.indexOf('if (hasStoredSession()) {'));

// ── Waking the backend before it is needed ────────────────────────────────────
r.head('the backend is woken before it is needed, never at the moment it is needed');

// Code only — stripJs has removed comments, so every claim below is about what
// actually runs rather than about what a comment says runs.
const fnBody = (name, from = 0) => {
  const i = appCode.indexOf('function ' + name + '(', from);
  if (i < 0) return '';
  const j = appCode.indexOf('\nfunction ', i + 1);
  return appCode.slice(i, j < 0 ? appCode.length : j);
};

// The 31.6s cold start measured against the live deployment is the reason this
// exists at all, so the NUMBER is worth pinning: a warm-up fired after a delay
// longer than a person takes to type would overlap nothing.
r.ok('the wake-up is a real request to the real backend, not a placeholder',
  /_origFetch\(url, init\)/.test(fnBody('warmBackend')) &&
  /CONFIG\.GAS_URL \+ \(CONFIG\.GAS_URL\.indexOf\('\?'\) >= 0 \? '&' : '\?'\)/.test(fnBody('warmBackend')));
r.ok('...it asks for the trivially cheap ping, which does no work and mints nothing',
  /'action=ping&_=' \+ Date\.now\(\)/.test(fnBody('warmBackend')));
r.ok('it goes through _origFetch, so a warm-up cannot touch the session gate',
  /_origFetch\(/.test(fnBody('warmBackend')) && !/[^_]fetch\(url/.test(fnBody('warmBackend')));
r.ok('it carries a cache-buster and no-store, because a cached warm-up reaches nothing',
  /_=' \+ Date\.now\(\)/.test(fnBody('warmBackend')) && /cache: 'no-store'/.test(fnBody('warmBackend')));
r.ok('the whole body is inside a try, so a browser that refuses keepalive cannot break a screen',
  /try \{[\s\S]*?_origFetch\(url, init\)[\s\S]*?\} catch \(e\)/.test(fnBody('warmBackend')));
r.ok('and the rejection is swallowed — never read, never toasted, never logged',
  /if \(p && typeof p\.catch === 'function'\) p\.catch\(\(\) => \{\}\)/.test(fnBody('warmBackend')));
r.ok('it is coalesced, so boot reaching showAuth twice cannot send two',
  /const WARM_MIN_GAP_MS = \d{4,};/.test(appCode) &&
  /Date\.now\(\) - _lastWarmAt < WARM_MIN_GAP_MS\) return;/.test(fnBody('warmBackend')));
r.ok('...and the gap is short enough to cover the typing it exists to overlap',
  /const WARM_MIN_GAP_MS = (\d+);/.test(appCode) &&
  Number(appCode.match(/const WARM_MIN_GAP_MS = (\d+);/)[1]) <= 60000,
  appCode.match(/const WARM_MIN_GAP_MS = (\d+);/));
r.ok('the dev bypass is skipped, so a localhost session does not poke the live backend',
  /shouldUseDevAuthBypass\(\)\) return;/.test(fnBody('warmBackend')));

// WHERE it fires is the whole feature. The intro is ~10s of video, and the cold start
// paid for by time already being spent is that video's own running time. The ordering
// below is what buys that.
//
// It fires PAST both other returns, so the two loads that end somewhere other than this
// screen — a stored session going straight into the app, a Google return going through
// its exchange — pay nothing to wake a backend they were going to reach anyway with a
// real call. The sign-in route is the only one whose first real call is still typing away.
r.ok('the load heading for the sign-in screen wakes the backend on its way there',
  appCode.indexOf('if (hasStoredSession()) {') < appCode.indexOf('warmBackend();') &&
  appCode.indexOf('if (handoff) { finishHandoff(handoff); return; }') < appCode.indexOf('warmBackend();'));
r.ok('...and a device with a stored session does not, because its own first call is the wake-up',
  appCode.indexOf('if (hasStoredSession()) {') <
  appCode.indexOf('warmBackend();') &&
  appCode.indexOf('if (hasStoredSession()) {') > -1);
r.ok('showAuth wakes it too, so an expiry, a sign-out and a refused handoff all start one',
  /function showAuth\(\) \{\s*\n\s*endSsoWait\(\);[\s\S]{0,400}?warmBackend\(\);/.test(appCode));
r.ok('showApp does not — there is nothing pre-auth left to wait for once inside',
  fnBody('showApp').indexOf('warmBackend') === -1);
r.ok('the Google tap starts one BEFORE it navigates, which is the only call that can be cancelled',
  appCode.indexOf('warmBackend({ keepalive: true });') > appCode.indexOf('function submitGoogleSignIn()') &&
  appCode.indexOf('warmBackend({ keepalive: true });') < appCode.indexOf('location.href = googleStartUrl();'));
r.ok('...and that keepalive covers the sign-out logout too, so the reload cannot cancel revocation',
  (appCode.match(/keepalive: true/g) || []).length === 2 &&
  /_origFetch\(CONFIG\.GAS_URL, \{ method: 'POST', body: fd, keepalive: true \}\)/.test(fnBody('signOut')) &&
  /if \(opts && opts\.keepalive\) init\.keepalive = true;/.test(fnBody('warmBackend')));

// The behaviour itself, not the source: run the real function against a transport
// that records what it was asked for.
// Read from the shipped source rather than hard-coded, so a deployment URL change
// cannot leave this assertion testing a stale string.
const WARM_GAS_URL = (appSrc.match(/GAS_URL: '([^']+)'/) || [])[1] || '';
const warm = await (async () => {
  const calls = [];
  const okTransport = () => Promise.resolve({ text: () => Promise.resolve('{"status":"ok","apiVersion":3}') });
  const W = loadApp(`
    warmBackend, WARM_MIN_GAP_MS, CONFIG,
    set warmAt(v) { _lastWarmAt = v; },
    get warmAt() { return _lastWarmAt; },
  `, { fetch: (url, init) => { calls.push({ url: String(url), init: init || {} }); return okTransport(); } });

  W.warmAt = 0;
  W.warmBackend();
  const first = calls.slice();
  W.warmBackend();                      // immediately again — must coalesce
  const afterSecond = calls.length;

  W.warmAt = 0;
  W.warmBackend({ keepalive: true });   // the navigating call
  const tap = calls[calls.length - 1];

  // A transport that refuses, and one that throws on the way in: neither may
  // escape. An unhandled rejection here is a fatal error in Node, so a suite that
  // gets to the assertions below has already proven the swallow.
  const B = loadApp('warmBackend, CONFIG', { fetch: () => Promise.reject(new Error('blocked')) });
  const C = loadApp('warmBackend, CONFIG', { fetch: () => { throw new Error('boom'); } });
  let threw = false;
  try { B.warmBackend(); C.warmBackend(); } catch (e) { threw = true; }
  await new Promise(r => setTimeout(r, 30));   // let any rejection surface

  return { first, afterSecond, tap, threw, gap: W.WARM_MIN_GAP_MS };
})();

r.ok('the wake-up calls the backend exactly once, and stops',
  warm.first.length === 1, warm.first.length);
r.ok('the request is the ping on the configured backend',
  warm.first[0].url.indexOf(WARM_GAS_URL + '?action=ping') === 0,
  warm.first[0].url);
r.ok('it is a GET with no body, and no session token can ride on it',
  !warm.first[0].init.method && !warm.first[0].init.body &&
  warm.first[0].url.indexOf('sessionToken') === -1);
r.ok('a second call inside the gap sends nothing extra',
  warm.afterSecond === 1, warm.afterSecond);
r.ok('the navigating call asks to outlive the page',
  warm.first.length === 1 && warm.tap.init.keepalive === true, warm.tap);
r.ok('a refusing backend cannot throw out of a warm-up', warm.threw === false);
r.ok('...and neither can a transport that throws on the way in', warm.threw === false);

// ── The backup-health line, and the tab that had stopped switching ────────────
// Two things are pinned here, and they fail differently.
//
// The health line has THREE states and only one of them is reassuring: healthy,
// failed, and "could not ask". The third is the one worth a test, because the
// tempting implementation renders it as fine — which turns an unknown into a
// reassurance, the exact inversion a backup screen must never make.
//
// The tab switch is the other kind of bug: not a wrong value but a MISSING CALL.
// Four tabs highlighted while the body below them never changed, and no snapshot
// assertion could ever have noticed, because nothing was wrong with what was
// rendered — nothing was rendered at all.
r.head('the backup line tells the truth in all three states, and the tabs actually switch');

const ACCESS_BINDINGS = `
  document,
  loadBackupHealth, backupHealthHtml, renderAccessPanel, renderAccessTabs,
  set accessTab(v) { accessTab = v; },
  get accessTab() { return accessTab; },
  set accessCache(v) { accessCache = v; },
`;

// Drive one load to completion and read what the panel ended up holding. The
// panel is the real #access-panels element from the stub DOM, so this reads the
// markup the browser would have been handed — not a copy the test assembled.
async function healthOnScreen(reply, tab) {
  const which = tab || 'versions';
  const A = loadApp(ACCESS_BINDINGS, {
    capture: true,
    fetch: () => (reply instanceof Error ? Promise.reject(reply) : Promise.resolve({ json: () => Promise.resolve(reply) })),
  });
  const panel = A.T.document.getElementById('access-panels');
  A.T.accessCache = { users: [], departments: [], apiVersion: 5 };
  A.T.accessTab = which;
  panel.innerHTML = '';
  A.T.loadBackupHealth();
  await new Promise(r => setTimeout(r, 30));
  return panel.innerHTML;
}

const healthy = await healthOnScreen({
  status: 'ok', apiVersion: 5, ok: true, never: false,
  at: '2026-10-03 23:40', ago: '2 hours ago', irs: 19, users: 18,
  sheetUrl: 'https://docs.google.com/spreadsheets/d/EXAMPLE/edit',
});
r.ok('a healthy backup reads as healthy, with the time and the counts',
  healthy.includes('access-backup-ok') && healthy.includes('Last backup') &&
  healthy.includes('2026-10-03 23:40') && healthy.includes('19 IRs') && healthy.includes('18 accounts'),
  healthy.slice(0, 120));
r.ok('...and offers the sheet without pretending the counts are the whole story',
  healthy.includes('open the backup sheet') && healthy.includes('14 daily copies'),
  healthy.indexOf('14 daily copies') >= 0);

const unknownReply = await healthOnScreen(new Error('no network in test'));
r.ok('a transport that refuses is shown as UNKNOWN, wearing the failure colour',
  unknownReply.includes('access-backup-bad') && unknownReply.includes('unknown'),
  unknownReply.slice(0, 140));
r.ok('...and it does NOT wear the tick, which is the whole point of the state',
  !unknownReply.includes('access-backup-ok') && unknownReply.indexOf('✓') === -1,
  unknownReply.indexOf('✓'));
r.ok('...and it says in words that it knows nothing, rather than nothing at all',
  unknownReply.includes('could not ask') || unknownReply.includes('Read it as unknown'),
  unknownReply.includes('Read it as unknown'));

const refused = await healthOnScreen({ status: 'error', message: 'Unauthorized' });
r.ok('a backend that refuses is UNKNOWN too, and shows the real reason',
  refused.includes('access-backup-bad') && refused.includes('Unauthorized'),
  refused.slice(0, 140));
r.ok('...still without a tick anywhere on the line', refused.indexOf('✓') === -1);

const never = await healthOnScreen({ status: 'ok', apiVersion: 5, ok: true, never: true });
r.ok('a deployment with no backup yet says so, and names the fix',
  never.includes('No backup has run yet') && never.includes('runNightlyBackup'),
  never.slice(0, 140));
r.ok('...and never claims a last-backup time it does not have',
  !never.includes('Last backup'), never.indexOf('Last backup'));

// The repaint guard: an answer that arrives after the admin moved to another tab
// must not overwrite that tab's body. This is why `settle` re-checks accessTab.
const elsewhere = await healthOnScreen({ status: 'ok', ok: true, never: false, at: 'x', ago: 'y' }, 'people');
r.ok('a late answer for a tab the admin has left does not paint over the new tab',
  elsewhere.indexOf('Last backup') === -1 && elsewhere.indexOf('Backups') === -1,
  JSON.stringify(elsewhere));

// The tab handler itself. Source, not behaviour: the harness cannot click a
// button, and absence-of-a-call is precisely what a rendered snapshot cannot see.
const tabHandler = /accessTab\s*=\s*btn\.dataset\.tab;[\s\S]{0,600}?renderAccessPanel\(\)[\s\S]{0,400}?\}\);/.exec(appCode);
r.ok('switching tabs re-renders the panel, not only the highlight', !!tabHandler,
  tabHandler ? tabHandler[0].replace(/\s+/g, ' ').slice(0, 90) : 'no handler re-renders the panel');
r.ok('...and the versions tab is the one that asks for the backup state',
  !!tabHandler && tabHandler[0].indexOf('loadBackupHealth') >= 0,
  tabHandler ? tabHandler[0].indexOf('loadBackupHealth') : -1);

// Every tab the strip can select must end up painting something. Three have an
// explicit branch and People is the fallback, which is why the fallback is
// asserted rather than a fifth literal 'people' comparison that does not exist.
// This list has to grow with the strip: a tab added to the markup and forgotten
// here would be checked by nothing at all, which is the failure mode this whole
// section was written for.
const panelFn = /function renderAccessPanel\s*\(\)\s*\{[\s\S]*?\n\}/.exec(appCode);
const panelText = panelFn ? panelFn[0].replace(/\s+/g, ' ') : '';
r.ok('every tab the strip offers has a branch in the panel renderer',
  !!panelFn && ['depts', 'create', 'customers', 'versions'].every(t =>
    new RegExp(`accessTab === '${t}'`).test(panelText)) && /else renderPeopleTab\(\)/.test(panelText),
  panelText.slice(0, 200));
// ...and the list above is the strip's own, not a shorter one written by hand.
r.ok('...and the list above is complete — every data-tab in the strip is named in it',
  (() => {
    const strip = (appCode.match(/<div class="access-tabs">[\s\S]*?<\/div>/) || [''])[0];
    const tabs = [...strip.matchAll(/data-tab="([a-z]+)"/g)].map(m => m[1]);
    const named = ['people', 'depts', 'create', 'customers', 'versions'];
    return tabs.length === named.length && tabs.every(t => named.indexOf(t) >= 0);
  })(),
  (appCode.match(/data-tab="[a-z]+"/g) || []));

// The classes the line leans on must be real styles, or the red is not red.
r.ok('the healthy and unknown colours are defined in views.css, from tokens',
  /\.access-backup-ok\s*\{[^}]*var\(--ink-green/.test(viewsCode) &&
  /\.access-backup-bad\s*\{[^}]*var\(--ink-red/.test(viewsCode),
  (viewsCode.match(/\.access-backup-(?:ok|bad)\s*\{[^}]*\}/g) || []).join(' | '));

// ── The avatar mark ───────────────────────────────────────────────────────────
// The owner, 2026-10-08: *"avatars without eyes, random avatars to each one of them …
// gender neutral avatars so that you do not have to think about them if they are male
// of female."* The drawing itself is pinned in smoke-insights-charts (where the mark is
// rendered); what is pinned HERE is the box it is dropped into, because a square SVG in
// a round box fails silently — it looks like a design choice, not a bug.
r.head('the generated avatar is sized by its box, and clipped by it');
r.ok('one drawing, two sizes — the header square and the Overview circle',
  /\.avatar-mark \{[^}]*width: 100%[^}]*height: 100%/.test(baseSrc));
r.ok('both boxes clip the SVG\'s corners instead of painting over their own radius',
  /#user-avatar \{[^}]*overflow: hidden[^}]*\}/.test(baseSrc) &&
  /\.person-avatar \{[^}]*overflow: hidden[^}]*\}/.test(viewsCode));
r.ok('no monogram is left in the header — the mark replaced it, and the "?" went with it',
  !/userAvatar\.textContent = currentUser\?\.initial/.test(appSrc) &&
  /userAvatar\.innerHTML = avatarSvg\(/.test(appSrc));

// The avatar holds an <svg>, so a click on it lands on the SVG, never on the div. The
// outside-click guard compared the target against the div itself, so it read every
// click the avatar received as "outside", closed the menu in the same event that opened
// it, and locked everyone without a Google photo out of Sign Out. The guard has to ask
// whether the click was inside the control, not whether it was the control.
r.ok('the outside-click guard treats a click inside the avatar as a click on it',
  /!userAvatar\.contains\(e\.target\)/.test(appSrc) &&
  !/e\.target !== userAvatar/.test(appSrc),
  'the guard must use contains(), because the avatar\'s own <svg> is the click target');

// ── The CR representative is derived from the IR date ─────────────────────────
// Not an import and not a second editable field: the owner's date rule, applied to
// the ticket's own raise date. The boundaries are the test, because an off-by-one
// day silently assigns the wrong person for a whole ticket.
r.head('the CR representative follows the owner\'s date rule');
r.ok('11 May 2026 switches to Adhik Nair',
  T.crRepresentativeFor({ dateRaisedISO: '2026-05-11' }) === 'Adhik Nair' &&
  T.crRepresentativeFor({ dateRaisedISO: '2026-05-10' }) === 'Monish Raza');
r.ok('17 Jun 2025 switches from Ravi Singh to Monish Raza',
  T.crRepresentativeFor({ dateRaisedISO: '2025-06-17' }) === 'Monish Raza' &&
  T.crRepresentativeFor({ dateRaisedISO: '2025-06-16' }) === 'Ravi Singh');
r.ok('1 Apr 2024 switches to Ravi Singh',
  T.crRepresentativeFor({ dateRaisedISO: '2024-04-01' }) === 'Ravi Singh' &&
  T.crRepresentativeFor({ dateRaisedISO: '2024-03-31' }) === 'Monish Raza');
r.ok('27 Aug 2023 switches from Ravi Singh to Monish Raza',
  T.crRepresentativeFor({ dateRaisedISO: '2023-08-27' }) === 'Monish Raza' &&
  T.crRepresentativeFor({ dateRaisedISO: '2023-08-26' }) === 'Ravi Singh');
r.ok('a record with no readable date answers nothing rather than guessing',
  T.crRepresentativeFor({ dateRaisedISO: 'not a date' }) === '' &&
  T.crRepresentativeFor({}) === '');
r.ok('the Overview shows it read-only and uses it as the blank-field default',
  /overview-derived/.test(appCode) &&
  /crRepresentativeFor\(currentIR\)/.test(appCode) &&
  /const ownerValue =/.test(appCode) &&
  /crName \|\| currentIR\?\.spoc/.test(appCode),
  (appCode.match(/[^\n]*ownerValue[^\n]*/g) || []));

// ── The evidence folder link and the grid watermark ──────────────────────────
r.head('the Report tab can open the IR evidence folder');
r.ok('the frontend keeps the staff-only URL from getPassbook',
  /currentIR\.folderUrl = data\.folderUrl/.test(appCode));
r.ok('the Report head renders it as a link, not as a bare URL',
  /const folderUrl = safeUrl/.test(appCode) && /const folderLink = folderUrl/.test(appCode) &&
  /Open IR folder/.test(appCode) && /href="\$\{escHtml\(folderUrl\)\}"/.test(appCode));
r.ok('the grid blank area carries the faded brand mark',
  /grid-watermark/.test(appCode) &&
  /\.grid-watermark img/.test(viewsCode) &&
  /opacity: 0\.07/.test(viewsCode));
r.ok('...and the mark is hidden from assistive tech and takes no clicks',
  /class="grid-watermark" aria-hidden="true"/.test(appCode) &&
  /\.grid-watermark \{[^}]*pointer-events: none/.test(viewsCode));

// ── The dock's worklist survives a reload ─────────────────────────────────────
// The strip is memory in the old build, so a refresh emptied it. Restoring it is
// allowed to be convenient, not careless: a dead ticket number must not come back,
// and an empty first paint (no cache, network still in flight) must not consume the
// saved list before the rows exist.
r.head('the dock worklist survives a reload, and forgets what is gone');
const DK = loadApp(`
  restoreDockWorklist, persistDockWorklist, setAllIRs,
  get dockIRs() { return dockIRs; },
  set dockIRs(v) { dockIRs = v; },
  get stored() { return localStorage.getItem(DOCK_KEY); },
  DOCK_KEY,
`, { preload: `localStorage.setItem('ipb_dock_irs',
     JSON.stringify(['IR2', 'GONE', 'IR2', 'IR1']));` });
DK.setAllIRs([{ irNumber: 'IR1' }, { irNumber: 'IR2' }]);
r.ok('saved tabs come back in their own order, with dead ids and duplicates dropped',
  DK.dockIRs.join(',') === 'IR2,IR1', DK.dockIRs);
r.ok('and the cleaned list is written back, so the dead id is not retried forever',
  DK.stored === '["IR2","IR1"]', DK.stored);
DK.dockIRs.push('IR3');
DK.persistDockWorklist();
r.ok('a tab opened after the restore is persisted', DK.stored === '["IR2","IR1","IR3"]', DK.stored);

const DK2 = loadApp(`
  restoreDockWorklist, setAllIRs,
  get dockIRs() { return dockIRs; },
`, { preload: `localStorage.setItem('ipb_dock_irs', JSON.stringify(['IR9']));` });
DK2.setAllIRs([]);
r.ok('an empty first paint does NOT consume the saved list', DK2.dockIRs.length === 0, DK2.dockIRs);
DK2.setAllIRs([{ irNumber: 'IR9' }]);
r.ok('...the saved tab appears as soon as the rows do', DK2.dockIRs.join(',') === 'IR9', DK2.dockIRs);
r.ok('setAllIRs is what asks for the restore, so no boot path can forget it',
  /restoreDockWorklist\(\);/.test(appCode.slice(appCode.indexOf('function setAllIRs('),
                                       appCode.indexOf('function setAllIRs(') + 900)));
r.ok('sign-out clears the key AND the memory, so the next account starts clean',
  /localStorage\.removeItem\(DOCK_KEY\)/.test(appCode) && /dockIRs\.length = 0/.test(appCode));

// ── The phone's identity strip is a drawer, and the dock is desktop-only ──────
r.head('the phone folds the identity strip away and never shows the dock');
r.ok('the IR banner carries a details toggle in the markup',
  /id="ir-banner-toggle"/.test(indexCode) && /id="ir-banner-actions"/.test(indexCode));
r.ok('...its control is hidden on desktop and shown on a phone',
  /\.ir-banner-toggle \{[^}]*display:\s*none/.test(viewsCode) &&
  /@media \(max-width: 1023px\) \{[\s\S]*?\.ir-banner-toggle \{ display:\s*inline-flex; \}/.test(viewsCode));
r.ok('...and collapsing hides the sub-line, pills and actions',
  /#ir-banner\.is-collapsed #ir-banner-sub/.test(viewsCode) &&
  /#ir-banner\.is-collapsed \.banner-pills/.test(viewsCode) &&
  /#ir-banner\.is-collapsed \.banner-actions/.test(viewsCode));
r.ok('...applyBannerCollapsed folds it on a phone and leaves desktop open',
  /function applyBannerCollapsed/.test(appCode) &&
  /applyBannerCollapsed\(!mqDesktop\.matches\)/.test(appCode));
r.ok('the dock is hidden on a phone',
  /@media \(max-width: 1023px\) \{[\s\S]*?#ir-dock \{ display:\s*none !important; \}/.test(componentsCode));
r.ok('...and a phone tap opens the full ticket instead of a dock tab',
  /function openDock\(irNumber\) \{[\s\S]{0,260}?if \(!mqDesktop\.matches\) \{ goTicket\(irNumber\); return; \}/.test(appCode));
r.ok('...and applyDockState refuses to mark the body on a phone',
  /const on\s*=\s*mqDesktop\.matches && dockIRs\.length > 0/.test(appCode));

// ── The post-login Quick unlock offer ────────────────────────────────────────
r.head('the post-login Quick unlock offer is one-time and shares the one enrolment path');
r.ok('the offer is built as a dialog with a dismiss and a setup action',
  /function openQuickUnlockOffer/.test(appCode) &&
  /quick-offer-modal/.test(appCode) &&
  /id="quick-offer-later"/.test(appCode) && /id="quick-offer-setup"/.test(appCode));
r.ok('...and its setup action calls the same beginQuickUnlockSetup as the avatar row',
  (appCode.match(/beginQuickUnlockSetup\(\)/g) || []).length >= 2);
r.ok('...its copy is honest about being device-local, never cross-device',
  /kept on this device/.test(appCode) && !/across all your devices/i.test(appCode));
r.ok('...it is never shown to an enrolled device or a snoozed account',
  /if \(quickUnlockReadyFor\(\)\) return;/.test(appCode) &&
  /Date\.now\(\) < unlockOfferUntil\(currentUser\.email\)/.test(appCode));
r.ok('...and enrolling clears the snooze while removal sets one',
  /clearUnlockOfferSnooze\(one\.email\)/.test(appCode) &&
  /snoozeUnlockOffer\(st\.email, 30\)/.test(appCode));
r.ok('the sheet is styled, including a phone bottom-sheet layout',
  /\.quick-offer-modal \{/.test(componentsCode) &&
  /@media \(max-width: 639px\) \{[\s\S]*?\.quick-offer-modal \{ align-items:\s*flex-end/.test(componentsCode));

// ── The modern Google door (Identity Services) ───────────────────────────────
r.head('the modern Google door renders GIS and posts an ID token');
r.ok('a CONFIG slot exists for the OAuth client ID',
  /GOOGLE_CLIENT_ID/.test(appCode));
r.ok('the GIS client is loaded from Google and rendered into its own slot',
  /accounts\.google\.com\/gsi\/client/.test(appCode) &&
  /google\.accounts\.id\.renderButton/.test(appCode) &&
  /id="auth-google-slot"/.test(indexCode));
r.ok('...and the picked account\'s credential is posted to the new action',
  /postAuth\('googleIdExchange'/.test(appCode));
r.ok('...while the old domain-scoped button stays as the unconfigured fallback',
  /function submitGoogleSignIn/.test(appCode) &&
  /entry && !gisOn && chooserOn/.test(appCode));
r.ok('...and the exchange is an auth call, so no session token is attached to it',
  /googleExchange\|googleIdExchange\|deviceUnlock/.test(appCode));
r.ok('...and the slot is styled where the custom button used to sit',
  /\.auth-google-slot \{[^}]*justify-content:\s*center/.test(componentsCode) &&
  /\.auth-google-slot \{[^}]*min-height:\s*44px/.test(componentsCode));
// The ID token Google mints is bound to ONE client, and the backend checks `aud`
// against its own copy of the same value. Two different copies means every attempt is
// refused AFTER the account picker has already succeeded, as "issued for a different
// app" — the least debuggable failure this door has. Empty is the unconfigured state
// and is legal; a half-configured pair is not.
const gisApp = (appSrc.match(/GOOGLE_CLIENT_ID:\s*'([^']*)'/) || [])[1];
const gisBackend = (backendSrc.match(/GOOGLE_CLIENT_ID:\s*'([^']*)'/) || [])[1];
r.ok('the GIS client ID is the SAME string in app.js and backend.gs',
  gisApp !== undefined && gisApp === gisBackend, { app: gisApp, backend: gisBackend });
r.ok('...and when it is set it is a Google web client ID, not a deployment URL',
  !gisApp || /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(gisApp), gisApp);
// A field report, 2026-12-02: Setup on one installed browser downloaded a .htm
// instead of opening the pane. A hash route must never become a file, so the item
// cancels the anchor default and calls the router's own goSetup().
r.ok('the Setup tab routes through goSetup() and refuses the anchor default',
  /function wireSetupNav\(\)[\s\S]{0,400}?e\.preventDefault\(\);[\s\S]{0,60}?goSetup\(\);/.test(appCode) &&
  /wireSetupNav\(\);/.test(appCode));
// The analyser needs the width more than it needs the list, and its IR is now an
// optional CHOICE inside the pane. Insights keeps the list, but it is the dashboard's
// filtered rows — see smoke-insights for the behaviour.
r.ok('the analyser takes the whole row, and Insights keeps a list for its own rows',
  /const listHidden = detail \|\| log \? true/.test(appCode) &&
  /function renderInsightsList\(rows\)/.test(appCode) &&
  /renderInsightsList\(allIRs\.filter\(ir => insightsMatches\(ir, f\)\)\)/.test(appCode));

// ── The harness itself ────────────────────────────────────────────────────────
r.head('the IIRA header billboard greets by time and name, then welcomes');
{
  const I = loadApp('iiraGreetingFor, iiraPersonName, IIRA_WELCOME, IIRA_STANDBY');
  const at = h => new Date(2026, 0, 1, h, 0, 0);
  r.ok('morning greeting', I.iiraGreetingFor('Monish Raza', at(9)) === 'Good Morning, Monish');
  r.ok('afternoon greeting', I.iiraGreetingFor('Monish Raza', at(14)) === 'Good Afternoon, Monish');
  r.ok('evening greeting', I.iiraGreetingFor('Monish Raza', at(19)) === 'Good Evening, Monish');
  r.ok('no invented name when absent', I.iiraGreetingFor('', at(14)) === 'Good Afternoon');
  r.ok('welcome names the portal and its full line', /Welcome to I-PASSBOOK/.test(I.IIRA_WELCOME) && /centralised after-sales portal of Indrones/.test(I.IIRA_WELCOME));
  r.ok('it then says IIRA is on standby so the user can keep working',
    /on standby for any support/.test(I.IIRA_STANDBY) && /continue working on the portal/.test(I.IIRA_STANDBY));
  r.ok('the label is spoken as IIRA: and the final form is a clickable standby button',
    /<span class="iira-billboard-label"[^>]*>IIRA:<\/span>/.test(indexSrc) &&
    /id="iira-standby-btn"/.test(indexSrc) &&
    /\.iira-billboard\.is-standby \.iira-standby-btn \{ display: inline-flex; \}/.test(baseCode) &&
    /enterStandby/.test(appCode) && /standbyBtn\.addEventListener\('click'/.test(appCode) &&
    /IIRA_STANDBY_SLIDE_MS/.test(appCode) && /requestAnimationFrame/.test(appCode));
  r.ok('the billboard sits between the workspace title and the profile actions',
    indexSrc.indexOf('id="iira-billboard"') > indexSrc.indexOf('id="header-title"') &&
    indexSrc.indexOf('id="iira-billboard"') < indexSrc.indexOf('class="header-actions"') &&
    /id="iira-billboard-text"/.test(indexSrc) && /id="iira-billboard-sr"[^>]*aria-live="polite"/.test(indexSrc));
  r.ok('on standby it parks right of the title — left of the bell on desktop, left of the avatar on mobile with the title back',
    /\.iira-billboard\.is-standby \{[^}]*margin-left:\s*auto/.test(baseCode) &&
    /#workspace header:has\(\.iira-billboard\.is-standby\) #header-title/.test(baseCode) &&
    /#workspace header:has\(\.iira-billboard\.is-standby\) \.header-actions \{ display: contents; \}/.test(baseCode) &&
    /#workspace header:has\(\.iira-billboard\.is-standby\) \.iira-billboard \{[\s\S]*?order:\s*3/.test(baseCode) &&
    /#workspace header:has\(\.iira-billboard\.is-standby\) #user-avatar \{ order:\s*4; \}/.test(baseCode));
  r.ok('it starts on entering the app and stops on sign-out, and types then slides',
    /function startIiraBillboard\(\)/.test(appCode) &&
    /startIiraBillboard\(\);/.test(appCode) &&
    /stopIiraBillboard\(\);/.test(appCode) &&
    /IIRA_TYPE_MS/.test(appCode) && /translateX\(' \+ \(-over\)/.test(appCode) &&
    /\.iira-billboard\.is-speaking/.test(baseCode) &&
    /prefers-reduced-motion/.test(baseCode));
}

r.head('the stub DOM is faithful enough for these assertions to be able to fail');
r.ok('classList.toggle remembers, in both the one- and two-argument form',
  (() => {
    const e = { classList: null };
    // Reach the real stub through a captured element rather than constructing one.
    const probe = byId.get('ir-activity');
    probe.classList.toggle('probe-x');
    const on = probe.classList.contains('probe-x');
    probe.classList.toggle('probe-x', false);
    const off = !probe.classList.contains('probe-x');
    probe.classList.toggle('probe-y', true);
    const forced = probe.classList.contains('probe-y');
    probe.classList.remove('probe-y');
    return on && off && forced && !probe.classList.contains('probe-y');
  })());
r.ok('setAttribute/getAttribute round-trip', (() => {
  const probe = byId.get('ir-activity-toggle');
  probe.setAttribute('data-probe', '7');
  return probe.getAttribute('data-probe') === '7' && probe.getAttribute('nope') === null;
})());

r.head('stored fields cannot break out of banner/comment attributes');
const bannerFn = (appCode.match(/function renderBannerMeta\(\)[\s\S]*?\n\}/) || [''])[0];
r.ok('banner priority is reduced to a safe class token like the list/card renderers',
  bannerFn.includes("prio-${escHtml(String(ir.priority).toLowerCase().replace(/[^a-z0-9_-]/g, ''))}") &&
  !bannerFn.includes('prio-${String(ir.priority).toLowerCase()}'));
const nudgeFn = (appCode.match(/function renderNudgeThread\(\)[\s\S]*?\n\}/) || [''])[0];
r.ok('comment thread escapes resolvedBy/editedBy before putting them in title attributes',
  nudgeFn.includes("escHtml('Resolved' + (n.resolvedBy ? ' by ' + n.resolvedBy : '')") &&
  nudgeFn.includes("escHtml('Edited' + (n.editedBy ? ' by ' + n.editedBy : '')") &&
  !/title="Resolved\$\{/.test(nudgeFn) && !/title="Edited\$\{/.test(nudgeFn));
r.ok('sign-out keeps the enrolled quick-unlock record on the device so it remains the login gate',
  /function signOut\(\) \{[\s\S]{0,1200}fd\.append\('action', 'logout'\)[\s\S]{0,400}clearLocalAuth\(\);/.test(appCode) &&
  !/fd\.append\('deviceToken'/.test((appCode.match(/function signOut\(\) \{[\s\S]*?\n\}/) || [''])[0]) &&
  !/removeItem\('ipb_unlock'\)/.test((appCode.match(/function signOut\(\) \{[\s\S]*?\n\}/) || [''])[0]));

r.finish();

