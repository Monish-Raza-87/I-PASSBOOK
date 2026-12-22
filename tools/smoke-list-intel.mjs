// Smoke test for the two list-intelligence stages: the completion count
// (Stage 3) and the ageing clock with its overdue flags (Stage 4).
//
//   node tools/smoke-list-intel.mjs
//
// Both of these fail SILENTLY and in the same direction, which is why they are
// pinned together: they turn an absence into a number. A ticket nobody has
// touched must not read "0/6 sections saved" as though six forms were waiting,
// and a ticket with no timestamp must not read "0d" as though it were raised
// this morning. The whole `__IRS__` design rests on the app never inventing a
// timestamp; an age is exactly where that rule gets broken by accident, because
// `Date.now() - 0` is a perfectly good number.
//
// So the test is mostly about the CASES THAT MUST RETURN NOTHING, and about the
// two dates that look interchangeable and are not: `ir.statusAt` is a real clock
// the app wrote, `ir.dateRaisedISO` is the client's raise date, and
// `ir.dateRaised` — the one actually displayed — is a display string the Sheet
// supplied and is deliberately not parseable here.

import { loadApp, makeReporter } from './harness.mjs';
import fs from 'node:fs';

const r = makeReporter();
const DAY = 86400000;

// "now", anchored to the REAL clock rather than a frozen date.
//
// It was `Date.UTC(2026, 8, 18, 12, 0, 0)` — a fixed 18 Sep 2026 — and that quietly
// rotted: the unit assertions below all PASS `NOW` explicitly, so they stayed
// deterministic, but every assertion made against a RENDERED card did not.
// `renderIRList` calls `irAge(ir)` with no clock, so it ages the fixture against
// Date.now() while the fixture was built from the frozen NOW. A `statusAt` of
// "9 days before 18 Sep" reads "In status 9d" on the 18th and "10d" on the 19th,
// and the suite went red at 17:30 IST on 2026-09-19 for no reason but the date.
//
// Tracking the real clock fixes the whole class at once: the fixture and the
// renderer then read the same clock, and `NOW - n * DAY` renders as exactly n for
// any n, on any day, forever. The explicit-clock arithmetic below is unchanged and
// is still fully deterministic, because it supplies `now` itself.
const NOW = Date.now();

const { T, byId } = loadApp(`
  sectionProgress, daysSince, irAge, irOverdue, irOverdueLimit,
  IR_OVERDUE_DAYS, IR_OVERDUE_DEFAULT_DAYS, DAY_MS,
  ageLabel, ageTitle, overdueTitle, progressChip, wantProgress,
  renderIRList, renderBannerMeta, mergeLegacyOnlyIRs, applyIRStateToAllIRs,
  SECTION_IDS, statusCategory, SEGMENT_LABELS, categoryLabel,
  get allIRs() { return allIRs; }, set allIRs(v) { allIRs = v; },
  get irState() { return irState; }, set irState(v) { irState = v; },
  get legacyMap() { return legacyMap; }, set legacyMap(v) { legacyMap = v; },
  get currentIR() { return currentIR; }, set currentIR(v) { currentIR = v; },
  get currentView() { return currentView; }, set currentView(v) { currentView = v; },
  irList,
`, { capture: true });

const isoDaysAgo = n => new Date(NOW - n * DAY).toISOString().slice(0, 10);
const ir = (over = {}) => ({ irNumber: 'IR500', status: 'Open', ...over });

// ── Stage 3: the completion count ─────────────────────────────────────────────
r.head('the completion count');

r.ok('the denominator is the seven live sections, pinned to SECTION_IDS',
  T.sectionProgress([]).total === 7 && T.sectionProgress([]).total === T.SECTION_IDS.length,
  { total: T.sectionProgress([]).total, live: T.SECTION_IDS.length });

r.ok('two saved sections count two',
  T.sectionProgress(['sec-b', 'sec-c']).done === 2, T.sectionProgress(['sec-b', 'sec-c']));

// The store still holds `sec-a`/`sec-h`/`sec-i` markers from the nine-section
// shell. Counting one would promise a section that has neither tab nor pane.
r.ok('a RETIRED section id is not counted',
  T.sectionProgress(['sec-b', 'sec-a', 'sec-h', 'sec-i']).done === 1,
  T.sectionProgress(['sec-b', 'sec-a', 'sec-h', 'sec-i']));

r.ok('an unknown id is not counted',
  T.sectionProgress(['sec-b', 'sec-zz']).done === 1);

r.ok('a missing or junk done[] counts zero, never NaN',
  T.sectionProgress(undefined).done === 0 && T.sectionProgress(null).done === 0 &&
  T.sectionProgress('sec-b').done === 0 && T.sectionProgress({}).done === 0,
  [T.sectionProgress(undefined).done, T.sectionProgress('sec-b').done]);

r.ok('a duplicated id counts once, and can never exceed the six live ids',
  T.sectionProgress(['sec-b', 'sec-b']).done === 1 &&
  T.sectionProgress(['sec-b', 'sec-c', 'sec-b', 'junk', 'junk']).done === 2,
  [T.sectionProgress(['sec-b', 'sec-b']).done, T.sectionProgress(['sec-b', 'sec-c', 'sec-b', 'junk', 'junk']).done]);
r.ok('a store row full of junk cannot render more than 6',
  T.sectionProgress(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']).done === 0);
r.ok('every live id saved is exactly the total',
  T.sectionProgress(T.SECTION_IDS).done === T.SECTION_IDS.length);

const chip = T.progressChip({ done: 3, total: 7 });
r.ok('the chip writes the count and the p3 fill class',
  chip.includes('ir-progress p3') && chip.includes('>3/7<') && chip.includes('3 of 7 sections saved'),
  chip);
r.ok('a full passbook is marked complete and says so',
  T.progressChip({ done: 7, total: 7 }).includes('is-complete') &&
  T.progressChip({ done: 7, total: 7 }).includes('All 7 sections saved'));
// ⚠ A count with no matching fill class is a SILENTLY EMPTY bar, so the ladder has
// to reach the total. Seven counted sections since Costing joined on 2026-10-13.
r.ok('the fill ladder reaches the denominator — p7 exists, so 7/7 is not a grey track',
  T.progressChip({ done: 7, total: 7 }).includes('ir-progress p7'),
  T.progressChip({ done: 7, total: 7 }));
// The card is asserted elsewhere to carry no attribute the renderer did not
// write, so the fill must not arrive as an inline style.
r.ok('the fill is a class, never an inline style',
  !chip.includes('style=') && !T.progressChip({ done: 7, total: 7 }).includes('style='), chip);

r.ok('a legacy-only record with nothing saved gets NO chip',
  T.wantProgress({ isLegacyOnly: true }, { done: 0, total: 7 }) === false);
r.ok('...but a legacy-only record WITH saved sections does',
  T.wantProgress({ isLegacyOnly: true }, { done: 2, total: 7 }) === true);
r.ok('a normal record always gets one',
  T.wantProgress({}, { done: 0, total: 7 }) === true);

// ── Stage 4: the clock ────────────────────────────────────────────────────────
r.head('the clock, and what it measures');

r.ok('daysSince floors whole days', T.daysSince(NOW - (3 * DAY + 1000), NOW) === 3, T.daysSince(NOW - 3 * DAY - 1000, NOW));
r.ok('a few hours old is 0 days, not 1', T.daysSince(NOW - 3600000, NOW) === 0);
// A laptop whose clock runs fast must not produce "-1 days" on a screenshot.
r.ok('a timestamp in the future reads 0, never negative',
  T.daysSince(NOW + 5 * DAY, NOW) === 0, T.daysSince(NOW + 5 * DAY, NOW));
r.ok('a non-number has no answer at all', T.daysSince('yesterday', NOW) === null && T.daysSince(undefined, NOW) === null);

r.ok('an app-recorded status change is an "in status" clock',
  T.irAge(ir({ statusAt: NOW - 6 * DAY }), NOW).days === 6 &&
  T.irAge(ir({ statusAt: NOW - 6 * DAY }), NOW).basis === 'status',
  T.irAge(ir({ statusAt: NOW - 6 * DAY }), NOW));

r.ok('with no statusAt it falls back to the raise date, and SAYS SO',
  T.irAge(ir({ dateRaisedISO: isoDaysAgo(21) }), NOW).days === 21 &&
  T.irAge(ir({ dateRaisedISO: isoDaysAgo(21) }), NOW).basis === 'raised',
  T.irAge(ir({ dateRaisedISO: isoDaysAgo(21) }), NOW));

r.ok('the app clock wins over the raise date when both exist',
  T.irAge(ir({ statusAt: NOW - 2 * DAY, dateRaisedISO: isoDaysAgo(90) }), NOW).basis === 'status');

// `applyIRStateToAllIRs` writes `statusAt: s.statusAt || null`, so an explicit
// null is a real value on the merged record and must not be treated as a clock.
r.ok('an explicit null statusAt falls through to the raise date',
  T.irAge(ir({ statusAt: null, dateRaisedISO: isoDaysAgo(5) }), NOW).days === 5);

r.ok('no timestamp anywhere means NO clock — not zero days',
  T.irAge(ir({}), NOW) === null && T.irAge(ir({ dateRaisedISO: '' }), NOW) === null,
  [T.irAge(ir({}), NOW), T.irAge(ir({ dateRaisedISO: '' }), NOW)]);

// The trap this whole suite exists for: `dateRaised` is what the card displays
// ("28 Sep 2025") and it is NOT a date this app may compute from — the clean one
// is dateRaisedISO. Falling back to it would hand every legacy record a clock.
r.ok('the DISPLAY-only dateRaised is not a clock',
  T.irAge(ir({ dateRaised: isoDaysAgo(40) }), NOW) === null, T.irAge(ir({ dateRaised: isoDaysAgo(40) }), NOW));
r.ok('a JS Date string is not accepted as the ISO date either',
  T.irAge(ir({ dateRaisedISO: '2026-08-01T00:00:00Z' }), NOW) === null);

// Written with isoDaysAgo rather than two hard-coded dates: the assertion is that
// a raise date is read as UTC midnight, which is a claim about the DATE STRING,
// not about 18 September. Hard-coding the pair pinned it to the calendar the suite
// happened to be written on and would have expired the next day.
r.ok('the raise date is read as UTC midnight, so it does not drift by a day',
  T.irAge(ir({ dateRaisedISO: isoDaysAgo(0) }), NOW).days === 0 &&
  T.irAge(ir({ dateRaisedISO: isoDaysAgo(1) }), NOW).days === 1,
  [T.irAge(ir({ dateRaisedISO: isoDaysAgo(0) }), NOW).days, T.irAge(ir({ dateRaisedISO: isoDaysAgo(1) }), NOW).days]);

r.head('the wording says which clock it is');
const inStatus = T.irAge(ir({ statusAt: NOW - 6 * DAY }), NOW);
const raised   = T.irAge(ir({ dateRaisedISO: isoDaysAgo(21) }), NOW);
r.ok('an app clock reads "In status Nd"', T.ageLabel(inStatus) === 'In status 6d', T.ageLabel(inStatus));
r.ok('a raise-date clock reads "Raised Nd ago" — it is NOT called "in status"',
  T.ageLabel(raised) === 'Raised 21d ago', T.ageLabel(raised));
r.ok('no clock means no label', T.ageLabel(null) === '', T.ageLabel(null));
r.ok('the title names the date the number came from',
  T.ageTitle(ir({ statusAt: NOW - 6 * DAY }), inStatus).includes('Status last changed') &&
  T.ageTitle(ir({ dateRaisedISO: isoDaysAgo(21) }), raised).includes('Raised'),
  [T.ageTitle(ir({ statusAt: NOW - 6 * DAY }), inStatus), T.ageTitle(ir({ dateRaisedISO: isoDaysAgo(21) }), raised)]);
r.ok('...and the raise-date title admits the status may have moved since',
  /not of its status/.test(T.ageTitle(ir({ dateRaisedISO: isoDaysAgo(21) }), raised)));

// ── Stage 4: overdue ──────────────────────────────────────────────────────────
r.head('overdue, by priority');

r.ok('the limits are the owner\'s: Urgent 1, High 3, Medium 7, Low 14',
  T.irOverdueLimit('Urgent') === 1 && T.irOverdueLimit('High') === 3 &&
  T.irOverdueLimit('Medium') === 7 && T.irOverdueLimit('Low') === 14,
  { u: T.irOverdueLimit('Urgent'), h: T.irOverdueLimit('High'), m: T.irOverdueLimit('Medium'), l: T.irOverdueLimit('Low') });
r.ok('the default is the LOOSEST limit, so an unprioritised ticket is not flagged early',
  T.irOverdueLimit('') === T.IR_OVERDUE_DEFAULT_DAYS && T.IR_OVERDUE_DEFAULT_DAYS === Math.max(...Object.values(T.IR_OVERDUE_DAYS)),
  T.irOverdueLimit(''));
r.ok('case and stray whitespace do not escape the map',
  T.irOverdueLimit('high') === 3 && T.irOverdueLimit('  High ') === 3,
  [T.irOverdueLimit('high'), T.irOverdueLimit('  High ')]);
r.ok('an unknown priority takes the default, not a wrong limit',
  T.irOverdueLimit('Whenever') === T.IR_OVERDUE_DEFAULT_DAYS);

const aged = (n, over = {}) => ir({ statusAt: NOW - n * DAY, ...over });
r.ok('High is overdue on day 3 (the limit is reached, not passed)',
  T.irOverdue(aged(3, { priority: 'High' }), NOW) !== null, T.irOverdue(aged(3, { priority: 'High' }), NOW));
r.ok('High is NOT overdue on day 2',
  T.irOverdue(aged(2, { priority: 'High' }), NOW) === null);
r.ok('Urgent is overdue on day 1, and not on day 0',
  T.irOverdue(aged(1, { priority: 'Urgent' }), NOW) !== null &&
  T.irOverdue(aged(0, { priority: 'Urgent' }), NOW) === null);
r.ok('Low waits 14 days',
  T.irOverdue(aged(13, { priority: 'Low' }), NOW) === null &&
  T.irOverdue(aged(14, { priority: 'Low' }), NOW) !== null);
r.ok('the flag carries the numbers, so the tooltip can be specific',
  JSON.stringify(T.irOverdue(aged(9, { priority: 'Medium' }), NOW)) ===
    JSON.stringify({ days: 9, limit: 7, basis: 'status' }),
  T.irOverdue(aged(9, { priority: 'Medium' }), NOW));

// Only a ticket still in the pipeline runs a clock. A paused or finished one is
// old, not late — flagging it would put a red badge on the archive.
r.head('only an OPEN ticket can be overdue');
['Hold', 'Delivered', 'Close', 'Other'].forEach(s => {
  r.ok(`a ${s} ticket is not overdue at 400 days`,
    T.irOverdue(ir({ status: s, statusAt: NOW - 400 * DAY, priority: 'Urgent' }), NOW) === null);
});
r.ok('...and an in-pipeline status IS (Flight Test is open, not finished)',
  T.irOverdue(ir({ status: 'Flight Test', statusAt: NOW - 400 * DAY, priority: 'Urgent' }), NOW) !== null);
r.ok('an overdue flag needs a clock: a ticket with no timestamp is never overdue',
  T.irOverdue(ir({ priority: 'Urgent' }), NOW) === null);
r.ok('the raise-date clock can flag overdue too, and says so in the basis',
  T.irOverdue(ir({ dateRaisedISO: isoDaysAgo(30), priority: 'Medium' }), NOW).basis === 'raised',
  T.irOverdue(ir({ dateRaisedISO: isoDaysAgo(30), priority: 'Medium' }), NOW));
r.ok('no ticket at all is not an overdue ticket',
  T.irOverdue(null, NOW) === null && T.irOverdue(undefined, NOW) === null);

r.ok('the tooltip names the clock, the days and the limit',
  /9 days in this status/.test(T.overdueTitle(aged(9, { priority: 'Medium' }), { days: 9, limit: 7, basis: 'status' })) &&
  /7-day limit for Medium priority/.test(T.overdueTitle(aged(9, { priority: 'Medium' }), { days: 9, limit: 7, basis: 'status' })),
  T.overdueTitle(aged(9, { priority: 'Medium' }), { days: 9, limit: 7, basis: 'status' }));
r.ok('an unprioritised overdue ticket says so rather than naming a priority',
  /unprioritised IR/.test(T.overdueTitle(ir({}), { days: 15, limit: 14, basis: 'raised' })),
  T.overdueTitle(ir({}), { days: 15, limit: 14, basis: 'raised' }));

// ── The rendered card ─────────────────────────────────────────────────────────
r.head('the card and the header render it');

T.allIRs = [
  ir({ irNumber: 'IR501', done: ['sec-b', 'sec-c'], statusAt: NOW - 9 * DAY,
       priority: 'Medium', status: 'Production', droneId: 'S25P014', dateRaised: '01 September 2026',
       dateRaisedISO: isoDaysAgo(40), category: 'REPAIR' }),
  ir({ irNumber: 'IR502', done: [], status: 'Open', dateRaisedISO: isoDaysAgo(2) }),
];
T.applyIRStateToAllIRs();
T.renderIRList(T.allIRs);
const card = byId.get('ir-list').innerHTML;

r.ok('a started ticket shows its count and fill class',
  /ir-progress p2/.test(card) && />2\/7</.test(card), card.match(/ir-progress[^"]*"[^>]*>[\s\S]{0,60}/));
r.ok('an untouched ticket shows 0/7 — the count is honest, not hidden',
  /ir-progress p0/.test(card) && />0\/7</.test(card));
r.ok('the overdue ticket is flagged, the fresh one is not',
  (card.match(/badge-danger/g) || []).length === 1, card.match(/badge-danger/g));
r.ok('the flag\'s tooltip names the limit for that ticket\'s priority',
  /7-day limit for Medium priority/.test(card), (card.match(/title="Overdue[^"]*"/) || [''])[0]);
r.ok('the age is on the card, worded as the app clock',
  /In status 9d/.test(card) && /ir-age is-late/.test(card));
r.ok('the second ticket is aged from its raise date, and says "Raised"',
  // The NUMBER is deliberately not pinned here. This fixture's raise date is fixed
  // text (`isoDaysAgo(2)` off the suite's NOW, i.e. 16 Sep 2026) while renderIRList
  // ages it against the real clock — so the card said "2d" on the 18th, "3d" on the
  // 19th, and the assertion rotted a day after it was written. The arithmetic is
  // pinned exactly, and date-independently, by the irAge unit assertions above,
  // which pass an explicit NOW; what belongs HERE is the wording and the BASIS.
  /Raised \d+d ago/.test(card) &&
  /This is the age of the IR, not of its status/.test(card),
  (card.match(/Raised [^<]*/) || [''])[0]);
r.ok('no card carries an inline style (smoke-intake pins the attribute set)',
  !/style=/.test(card), (card.match(/style="[^"]*"/) || [''])[0]);
// The date is real Sheet text and the category is writable by any signed-in
// user, so both land in an attribute here — they must arrive escaped.
T.allIRs = [ir({ irNumber: 'IR503', dateRaisedISO: isoDaysAgo(1), priority: '" onmouseover="alert(1)',
                 statusAt: NOW - 2 * DAY })];
T.applyIRStateToAllIRs();
T.renderIRList(T.allIRs);
const hostile = byId.get('ir-list').innerHTML;
r.ok('a hostile priority cannot add an attribute through the tooltip path',
  !/onmouseover="alert/.test(hostile), (hostile.match(/onmouseover[^>]{0,30}/) || [''])[0]);

// The header words it in full, from the same helpers.
T.currentIR = ir({ irNumber: 'IR501', done: ['sec-b', 'sec-c', 'sec-d'], statusAt: NOW - 9 * DAY, priority: 'Medium', status: 'Production' });
T.renderBannerMeta();
const banner = byId.get('ir-banner-pills').innerHTML;
r.ok('the header shows the same age, flagged late',
  /In status 9d/.test(banner) && /meta-pill meta-late/.test(banner), banner);
// The banner carries a six-segment steps bar, not the list row's chip: the row
// has ~371px and a card is one line, while the banner is the ticket's own header
// and can afford to say "3 of 6 sections saved" in words. Same `done[]`, same
// count — the two must never disagree, which is what the second assertion pins.
const bannerSteps = (banner.match(/<span class="progress-step(?: is-done)?"><\/span>/g) || []);
r.ok('the header flags overdue and shows a seven-segment steps bar',
  /badge-danger/.test(banner) && bannerSteps.length === 7 &&
  (banner.match(/progress-step is-done/g) || []).length === 3, banner);
r.ok('...and it words it "saved", never "complete"',
  /3 of 7 sections saved/.test(banner) && !/complete/i.test(banner), banner);
r.ok('the header and the card agree on the count for the same ticket',
  (() => {
    T.renderIRList([T.currentIR]);
    const card = byId.get('ir-list').innerHTML;
    return /3 of 7 sections saved/.test(banner) && /ir-progress p3/.test(card) &&
      />3\/7</.test(card) && T.sectionProgress(T.currentIR.done).done === 3;
  })(), banner + ' | ' + byId.get('ir-list').innerHTML);

// ── The legacy-only merge ─────────────────────────────────────────────────────
// Legacy stubs are appended to allIRs AFTER setAllIRs() has merged app-owned
// state. Without the merge being re-applied, a legacy IR that HAS been triaged
// in the app renders as untouched — and with Stage 3 on the card, as "0/7" over
// a ticket with saved sections.
r.head('a legacy-only IR keeps the app-owned state it has');
T.allIRs = [];
T.irState = { IR310: { assigneeName: 'Ravi Singh', category: 'REPAIR', done: ['sec-b'], status: 'Production', statusOwned: true, statusAt: NOW - 4 * DAY, updatedBy: 'a@indrones.com' } };
T.legacyMap = { IR310: { irNumber: 'IR310', label: 'Old record | S25P001' } };
T.mergeLegacyOnlyIRs();
T.renderIRList(T.allIRs);
const legacyCard = byId.get('ir-list').innerHTML;
r.ok('the stub exists and is marked legacy', T.allIRs.length === 1 && T.allIRs[0].isLegacyOnly === true);
// The claim is that the app-owned CATEGORY survives the merge, not that the raw
// key is printed — the row shows the house label for it, from one helper.
r.ok('its app-owned CATEGORY survives into the list',
  legacyCard.includes('ir-cat">' + T.categoryLabel('REPAIR') + '<') &&
  !legacyCard.includes('ir-cat">REPAIR<'), legacyCard.slice(0, 300));
r.ok('its app-owned STATUS survives, not the stub\'s "Open"',
  /Production/.test(legacyCard) && !/>Open</.test(legacyCard), legacyCard.slice(0, 300));
r.ok('its saved section is counted — not 0/7',
  /ir-progress p1/.test(legacyCard) && />1\/7</.test(legacyCard),
  (legacyCard.match(/ir-progress[^"]*"[^>]*>/g) || [''])[0]);
// The stub itself carries no date. The app-owned statusAt on this one IS a real
// clock, so the age it shows must be the app's "in status", not a raise date the
// stub never had — and a stub with no triage at all must show no clock.
r.ok('a triaged legacy IR shows its app clock, worded as "In status"',
  /In status 4d/.test(legacyCard) && !/Raised/.test(legacyCard),
  (legacyCard.match(/(In status|Raised)[^<]*/g) || [''])[0]);

r.head('a legacy-only IR with no triage has no clock at all');
T.allIRs = [];
T.irState = {};
T.legacyMap = { IR312: { irNumber: 'IR312', label: 'Old record | S25P003' } };
T.mergeLegacyOnlyIRs();
T.renderIRList(T.allIRs);
const bare = byId.get('ir-list').innerHTML;
r.ok('no age chip without a timestamp — never "0d"', !/ir-age/.test(bare), bare.slice(0, 300));
r.ok('no overdue flag either', !/badge-danger/.test(bare));

r.head('a legacy-only IR with nothing saved gets no completion chip');
T.allIRs = [];
T.irState = {};
T.legacyMap = { IR311: { irNumber: 'IR311', label: 'Old record | S25P002' } };
T.mergeLegacyOnlyIRs();
T.renderIRList(T.allIRs);
r.ok('no chip over a historic record nobody has touched',
  !/ir-progress/.test(byId.get('ir-list').innerHTML), byId.get('ir-list').innerHTML.slice(0, 300));

// ── The list's local copy, and the failure path it makes honest ──────────────
// The list was blank until the whole repository had come down. Now this device's
// last copy paints first, and — more important than the speed — a total outage STOPS
// replacing a real list with five fabricated sample IRs. Someone with four hundred
// real IRs who is shown samples could act on one.
r.head("the IR list is painted from this device's last copy");
const SEED = [
  { irNumber: 'IR700', droneId: 'S25P900', dateRaised: '01-Aug-2026', status: 'Open',
    customerName: 'Real Customer', issueDesc: 'real one', intake: { spoc: 'real spoc' } },
];

// A fetch that never succeeds: the one list read fails, which is the outage this
// branch exists for.
const deadFetch = () => Promise.reject(new Error('offline'));
function loadList(fetchImpl) {
  return loadApp(`
    fetchIRs, paintCachedIRList, readIRListCache, writeIRListCache, irListCacheKey,
    persistUser, clearLocalAuth, loadStoredUser,
    IR_LIST_CACHE_KEY, getDemoIRs,
    get allIRs() { return allIRs; }, set allIRs(v) { allIRs = v; },
    get dataIsDemo() { return _dataIsDemo; },
    get syncText() { return document.getElementById('sync-status').innerHTML; },
    setListView,
  `, { capture: true, fetch: fetchImpl || deadFetch });
}

// `loadApp` gives each instance its OWN localStorage, so the copy is seeded THROUGH
// the app (writeIRListCache writes `allIRs`) — the only way to reach the sandbox
// realm's storage from out here.
//
// Every instance is signed in first, because the copy is now keyed by the account it
// belongs to: with no stored profile there is no identity and no cache at all, so a
// seed with nobody signed in would silently write nothing and every assertion below
// would fail for a reason that has nothing to do with the code under test.
const asUser = (T, email) => T.persistUser({ name: email, email, initial: email[0].toUpperCase() });

const A = loadList();
// The Service Desk opens on the GRID now, so a render draws tiles until the List is
// asked for by name. Everything in this suite is about the LIST's cached paint.
A.T.setListView('list');
const seed = (T, records) => { T.allIRs = records; T.writeIRListCache(); T.allIRs = []; };
asUser(A.T, 'monish.raza@indrones.com');
seed(A.T, SEED);
r.ok('the seeded copy is readable back, in the shape the list needs', (() => {
  const got = A.T.readIRListCache();
  return Array.isArray(got) && got.length === 1 && got[0].irNumber === 'IR700';
})(), A.T.readIRListCache());
r.ok('painting it puts a real card on screen with NO network at all', (() => {
  const painted = A.T.paintCachedIRList();
  return painted === true && A.T.allIRs.length === 1 && /IR700/.test(A.byId.get('ir-list').innerHTML);
})(), A.T.allIRs.length);
r.ok('and it does not paint over a list already on screen', (() => {
  // A manual refresh must not flash stale cards over the fresh ones it just got.
  A.T.allIRs = [{ irNumber: 'IR800', status: 'Open' }];
  return A.T.paintCachedIRList() === false && A.T.allIRs[0].irNumber === 'IR800';
})());
r.ok('a copy with no records is not a hit — an empty list is not a cached list', (() => {
  seed(A.T, []);
  return A.T.readIRListCache() === null;
})(), A.T.readIRListCache());

// ─── the copy belongs to ONE account ─────────────────────────────────────────
// The bug this pins: the key was device-global, so on a shared machine the next person
// to sign in was painted the previous person's list before the network answered. For a
// customer account — which the backend narrows to a single company — that list could be
// a staff member's entire repository, and it would be on screen for a whole round trip.
r.head('the copy is scoped to the account it belongs to, and dies with the sign-out');
r.ok('the key names the signed-in account', (() => {
  const k = A.T.irListCacheKey();
  return typeof k === 'string' && k.indexOf('monish.raza@indrones.com') >= 0 && k !== A.T.IR_LIST_CACHE_KEY;
})(), A.T.irListCacheKey());

const G = loadList();
asUser(G.T, 'monish.raza@indrones.com');
seed(G.T, SEED);
r.ok('a second account on the SAME device, seeded and signed in as itself, sees an empty cache',
  (() => {
    asUser(G.T, 'ops@agrikart.in');
    return G.T.readIRListCache() === null && G.T.paintCachedIRList() === false;
  })(), G.T.readIRListCache());
r.ok('...and the first account\'s copy is still there when they come back',
  (() => {
    asUser(G.T, 'monish.raza@indrones.com');
    const got = G.T.readIRListCache();
    return !!got && got.length === 1 && got[0].irNumber === 'IR700';
  })(), G.T.readIRListCache());
r.ok('an account with the same address in different case is the same account, not a second one',
  (() => {
    asUser(G.T, 'Monish.Raza@INDRONES.com');
    const got = G.T.readIRListCache();
    return !!got && got.length === 1;
  })());
r.ok('with nobody signed in there is no identity, so nothing is read and nothing is written',
  (() => {
    const H = loadList();
    H.T.allIRs = SEED;
    H.T.writeIRListCache();
    H.T.allIRs = [];
    return H.T.irListCacheKey() === null && H.T.readIRListCache() === null && H.T.paintCachedIRList() === false;
  })());
r.ok('signing out takes the copy with it — the repository does not stay on the machine',
  (() => {
    const J = loadList();
    asUser(J.T, 'ops@agrikart.in');
    seed(J.T, SEED);
    const before = !!J.T.readIRListCache();
    J.T.clearLocalAuth();
    return before && J.T.readIRListCache() === null && J.T.loadStoredUser() === null;
  })());
r.ok('...and the pre-scoping key from older builds is swept up at the same time',
  (() => {
    const K = loadList();
    asUser(K.T, 'ops@agrikart.in');
    K.T.allIRs = SEED;
    // Written by hand, the way a build before this change left it: unscoped, device-wide.
    K.T.writeIRListCache();
    try { localStorage.setItem(K.T.IR_LIST_CACHE_KEY, JSON.stringify({ at: Date.now(), records: SEED })); } catch (e) {}
    K.T.clearLocalAuth();
    return K.T.readIRListCache() === null;
  })());

r.head('an outage NEVER replaces a real list with sample IRs');
const B = loadList();
B.T.allIRs = SEED;
await B.T.fetchIRs();
r.ok('the real records are still the ones in memory',
  B.T.allIRs.length === 1 && B.T.allIRs[0].irNumber === 'IR700', B.T.allIRs.map(x => x.irNumber));
r.ok('the demo flag stays OFF — nothing fabricated reaches the Insights page',
  B.T.dataIsDemo === false, B.T.dataIsDemo);
r.ok('and the status line names what actually happened, not "demo data"',
  /Could not refresh/.test(B.T.syncText) && !/demo data/.test(B.T.syncText), B.T.syncText);

r.head('a COLD start with nothing real still gets the sample cards');
const C = loadList();
await C.T.fetchIRs();
r.ok('nothing cached and nothing loaded → sample cards, flagged as demo',
  C.T.dataIsDemo === true && C.T.allIRs.length > 0, C.T.allIRs.length);
r.ok('and the wording is the one the demo notice is pinned to',
  /Could not sync — showing demo data/.test(C.T.syncText), C.T.syncText);

r.head('a successful sync replaces the copy, which is the whole invalidation story');
// The list now arrives as the BACKEND's grid — the header row plus the data rows,
// as displayed. Same columns as the fixture above, but reached through the
// token-gated action rather than an anonymous CSV URL; see listIRs in backend.gs.
const FRESH_GRID = [
  ['Timestamp', 'IR Number', 'Mention the Drone Serial No (S250XX)', "Who's Reporting? (Name & Contact)"],
  ['2026-08-01', 'IR900', 'S25P901', 'Fresh Customer 9000000001'],
];
const liveFetch = (url, init) => (String(url).indexOf('action=listIRs') >= 0 ||
  (init && init.body && typeof init.body.entries === 'function' &&
   [...init.body.entries()].some(e => e[0] === 'action' && e[1] === 'listIRs')))
  ? Promise.resolve({
      ok: true,
      json: () => Promise.resolve({ status: 'ok', grid: FRESH_GRID }),
      text: () => Promise.resolve(''),
    })
  : Promise.reject(new Error('backend not needed'));
const D = loadList(liveFetch);
asUser(D.T, 'ravi@indrones.com');
seed(D.T, SEED);
r.ok('a fresh read puts the backend records up and drops the stale ones', await (async () => {
  await D.T.fetchIRs();
  const now = D.T.allIRs.map(x => x.irNumber);
  return now.length === 1 && now[0] === 'IR900';
})(), D.T.allIRs.map(x => x.irNumber));
r.ok('...and writes them to the copy, so the next cold start paints the NEW list',
  (() => { const got = D.T.readIRListCache(); return !!got && got.length === 1 && got[0].irNumber === 'IR900'; })(),
  D.T.readIRListCache());
r.ok('the fresh record was mapped by the one mapper, phone split off the name',
  D.T.allIRs[0].customerName === 'FRESH CUSTOMER' && D.T.allIRs[0].contactPhone === '9000000001',
  JSON.stringify({ n: D.T.allIRs[0].customerName, p: D.T.allIRs[0].contactPhone }));
r.ok('and no demo flag is set', D.T.dataIsDemo === false, D.T.syncText);

r.head('an EMPTY repository is a real answer, not an outage');
// The old read only accepted a non-empty list, so a repository with no rows fell
// through to the sample cards — five invented tickets shown to somebody whose
// repository is genuinely empty, with the word "demo" too small to notice.
const E = loadList((url, init) => (/action=listIRs/.test(String(url)) ||
  (init && init.body && typeof init.body.entries === 'function' &&
   [...init.body.entries()].some(e => e[0] === 'action' && e[1] === 'listIRs')))
  ? Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok', grid: [] }), text: () => Promise.resolve('') })
  : Promise.reject(new Error('backend not needed')));
await E.T.fetchIRs();
r.ok('zero IRs is rendered as zero IRs, and the demo flag stays off',
  E.T.allIRs.length === 0 && E.T.dataIsDemo === false,
  JSON.stringify({ n: E.T.allIRs.length, demo: E.T.dataIsDemo }));

r.head('the migration window: this frontend, the OLD backend, still shows a list');
// This frontend ships BEFORE the new backend is pasted into both deployments. If it
// only understood the grid, that whole window would be an empty list on every
// screen — which is why the old `records` shape is accepted too, and why that
// tolerance needs its own test rather than being assumed from the happy path.
const OLD_RECORDS = [{ irNumber: 'IR500', status: 'Open', customerName: 'Old Shape', issueDesc: 'legacy record' }];
const F = loadList((url, init) => (/action=listIRs/.test(String(url)) ||
  (init && init.body && typeof init.body.entries === 'function' &&
   [...init.body.entries()].some(e => e[0] === 'action' && e[1] === 'listIRs')))
  ? Promise.resolve({ ok: true, json: () => Promise.resolve({ status: 'ok', records: OLD_RECORDS }), text: () => Promise.resolve('') })
  : Promise.reject(new Error('backend not needed')));
await F.T.fetchIRs();
r.ok('an old backend\'s records still reach the list',
  F.T.allIRs.length === 1 && F.T.allIRs[0].irNumber === 'IR500',
  JSON.stringify(F.T.allIRs.map(x => x.irNumber)));
r.ok('and the demo flag stays off — a real record, however old its shape',
  F.T.dataIsDemo === false, F.T.syncText);

// ── Phase 0's standing guard: the public read path must never come back ───────
// The list used to be fetched from Google's gviz CSV endpoint with NO token, and
// that URL was written in app.js — so every row of the IR Repository was readable
// by anyone holding the address. The read goes through the token-gated backend now.
// This is the check the plan asked for, and it earns its place because this is the
// kind of regression that would otherwise be invisible: the app keeps working, and
// the data quietly becomes public again with no deploy and no sign on screen.
r.head('Phase 0: the app has no public read path, and never gets one back');
const appSrc = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
r.ok('no gviz CSV fetch survives', !/tqx=out/.test(appSrc),
  (appSrc.match(/[^\n]*tqx=out[^\n]*/g) || ['none — correct'])[0]);
// ⚠ THIS USED TO NAME THE IDS IT FORBADE, and so did `smoke-backend.mjs` — which put
// them straight back into the same PUBLIC repository the check was protecting. A guard
// must not carry the value it guards. These are shape checks now, and they are stronger
// for it: they also catch an id that arrives by a route nobody listed.
const idShaped = s => (s.match(/['"][A-Za-z0-9_-]{30,}['"]/g) || []).filter(x => /\d/.test(x));
r.ok('the app names no Google address for the IR sheet or the legacy workbook',
  !/docs\.google\.com\/spreadsheets\/d\//.test(appSrc) && idShaped(appSrc).length === 0,
  idShaped(appSrc).slice(0, 3).join(', ') ||
    (appSrc.match(/[^\n]*docs\.google\.com\/spreadsheets[^\n]*/g) || ['none — correct'])[0]);
r.ok('the IR list is read ONLY through the token-gated action',
  /action=listIRs/.test(appSrc) && !/IR_REPO_SHEET_ID/.test(appSrc));
r.ok('and the legacy records come through the token gate too',
  /action=getLegacyIR&irNumber=/.test(appSrc) && !/LEGACY_SHEET_ID/.test(appSrc));
r.ok('no sheet address hides in the demo fixtures either',
  !/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/.test(appSrc),
  (appSrc.match(/[^\n]*spreadsheets\/d\/[A-Za-z0-9_-]{20,}[^\n]*/g) || ['none — correct'])[0]);

// ── The same rule, on the OTHER half (v13) ────────────────────────────────────
// The check above is about app.js, and it passed for a year while backend.gs — in the
// SAME public repository — carried four Google file ids and a third party's real
// mailbox. A rule enforced on one file is a rule enforced nowhere, so the assertion is
// repeated here against the backend, where the leak actually was.
r.head('v13: the backend names no Google file, and no third party');
const backendSrc = fs.readFileSync(new URL('../backend.gs', import.meta.url), 'utf8');
// A Google file id is a long base64-ish run carrying at least one digit. The digit
// requirement is what makes this readable rather than noisy: this file has long
// alphanumeric constants that are not ids. It is a heuristic, and it is here to catch
// the route nobody listed.
const backendIds = idShaped(backendSrc);
r.ok('no id-shaped literal in backend.gs', backendIds.length === 0, backendIds.slice(0, 5).join(', '));
r.ok('and no real mailbox — the external address is read from the store',
  !/@(?!indrones\.com)[a-z0-9.-]+\.[a-z]{2,}/i.test(backendSrc.replace(/\/\/[^\n]*/g, '')) &&
  /storeIds\(\)\.externalEmails/.test(backendSrc),
  (backendSrc.match(/[^\n]*@(?!indrones\.com)[a-z0-9.-]+\.[a-z]{2,}[^\n]*/i) || ['none — correct'])[0]);
r.ok('the ids file is a plain store file — NOT reachable through the __CONFIG__ sentinel',
  !/__IDS__/.test(backendSrc) &&
  !/SENTINEL_SECTIONS[\s\S]{0,400}ids\.json/.test(backendSrc));

// ── The legacy archive is WIRED — a different claim from "it exists" ──────────
// loadLegacyIndex() was defined, tested and REACHABLE BY NOBODY from 2026-07-08
// to 2026-10-09. Every assertion about the feature passed for three months: the
// stub merge, the badge, the read-only modal, the mapper. None of it ran on a
// device, because nothing called the function that fills `legacyMap` — so the
// archive was absent while its tests were green, which is the exact shape of
// failure no assertion about a function's BODY can catch. A caller is the one
// part of a feature that cannot be unit-tested into existence, so it is pinned
// here against the source.
r.head('the legacy archive is actually LOADED, not merely defined');
const fnSlice = (name) => {
  const at = appSrc.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('smoke-list-intel: no such function — ' + name);
  const end = appSrc.indexOf('\nfunction ', at + 1);
  return appSrc.slice(at, end < 0 ? appSrc.length : end);
};
r.ok('startAppData() calls it — the boot path is what puts the archive on screen',
  /loadLegacyIndex\(\);/.test(fnSlice('startAppData')),
  (fnSlice('startAppData').match(/[^\n]*loadLegacyIndex[^\n]*/) || ['NOTHING CALLS IT'])[0]);
r.ok('...and fetchIRs() re-merges after every list read, so the two round trips cannot be ordered wrongly',
  /setAllIRs\(records\);/.test(fnSlice('fetchIRs')) &&
  /mergeLegacyOnlyIRs\(\);/.test(fnSlice('fetchIRs')),
  (fnSlice('fetchIRs').match(/[^\n]*mergeLegacyOnlyIRs[^\n]*/) || ['NOT RE-MERGED'])[0]);
r.ok('...and the merge returns EARLY when it added nothing, rather than re-sorting and repainting for free',
  /if \(!added\) return;/.test(fnSlice('mergeLegacyOnlyIRs')));

r.finish();