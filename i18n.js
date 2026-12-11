// ─────────────────────────────────────────────────────────────────────────────
// I-PASSBOOK — THE LANGUAGE LAYER (ENGLISH AND HINDI)
// ─────────────────────────────────────────────────────────────────────────────
//
// TWO languages ship, and the second one arrived the way the first paragraph of this
// file always said it would: as a DATA TABLE, with no change to any call site. `STRINGS`
// is English and is also the floor; `TABLES.hi` is Hindi. The owner asked for exactly
// this pair on 2026-10-08 — *"These throretical things has to be in hindi and english.
// even in my previous command I said about urdu. Keep only hindi and english"* — so
// Urdu is GONE from LANGS, not merely untranslated. A language that is offered and then
// does nothing is worse than a language that is not offered.
//
// A plain script, in the same style as dataflash.js, and for the same reason:
// app.js is an end-of-body plain script with no module system, so anything it
// reads has to exist on `window` before it runs. It is deliberately NOT a
// stylesheet — the six-file cascade documented in index.html is pinned by
// smoke-shell.mjs, and a language layer has no business in it.
//
// ── What "translated" means here, honestly ───────────────────────────────────
//
// The static chrome (nav, headings, buttons, placeholders), the workflow status
// words, and every string the board and the customer door add. NOT the ~10,000
// lines of section forms and validation copy in app.js — that sweep has not
// happened, and IT IS THE SENTENCE THAT MATTERS TO A HINDI READER: choosing हिन्दी
// today translates the frame and leaves the body English.
//
// That is a real half-translation and it should be described that way rather than
// dressed up. It is also the honest shape of the work: the layer's job was to make a
// second language a data file, and that is now true and proven by the second table
// existing. Filling the remaining sections is the sweep, not a rewrite — but it is a
// sweep, and until it is done the app in Hindi reads as an Indian office's app reads,
// English terms inside a Hindi frame, which is a shape every reader here recognises
// rather than one they will call broken.
//
// ── Why the English text ALSO stays in index.html ────────────────────────────
//
// Every `data-i18n` attribute is paired with the real English text inside the
// element. applyStatic() overwrites it at boot with the same words. So the markup
// is correct on its own — if this file fails to load, or fails to parse, or is
// blocked on a flaky phone network, the app reads exactly as it does today rather
// than showing a screen of dotted keys. A translation layer whose failure mode is
// a broken UI is worse than no translation layer.

(function () {
  'use strict';

  // ── The table ──────────────────────────────────────────────────────────────
  // Keys are dotted and read as paths: <area>.<thing>. They are referenced from
  // index.html's data-i18n attributes and from app.js's t() calls, and
  // smoke-i18n.mjs asserts the three agree — an orphan key and a key with no
  // string are both failing tests, because the first is dead weight and the second
  // is a screen that shows a raw key to a user.
  const STRINGS = {

    // ── The app itself ───────────────────────────────────────────────────────
    'app.name':            'I-PASSBOOK',
    // THE EXPANSION OF THE NAME, and it is ONE STATIC LINE — the owner's correction of
    // 2026-10-08, and the correction is about the page rather than about the words:
    //
    //   *"You wrote it full 'INDRONES FROM I · PRODUCT FROM P · …' I meant it to explain
    //   it to you, plus because of this, the whole page below it is increasing/decreasing
    //   its height. So, what should be correct is below I-PASSBOOK this will come —
    //   'INDRONES-AFTER SALES SERVICE BOOK' … and line increasing/decreasing should not
    //   happen."*
    //
    // He was right on both counts. The spelled-out version was a note to ME about how
    // the acronym works, and shipping it as the strapline was my error; and because
    // app.js TYPED it a term at a time, the line re-wrapped on every keystroke and the
    // whole landing page grew and shrank underneath the doors. The line is read, not
    // animated, from here on.
    //
    // ⚠ It is also no longer SPLIT ON ANYTHING. The `·` separators that buildBrandTyping()
    // used to cut on are gone, so a `·` typed into this value would now be read as a
    // literal dot rather than as a term boundary. Nothing reads this string but the
    // element itself.
    'app.fullName':        'INDRONES PRODUCT AFTER SALES SERVICE BOOK',

    // The accessible name of the replay control on the sign-in screen's brand panel. It
    // says what the button DOES rather than merely labelling it, because it is invisible
    // to anyone who is not looking for it — the tooltip is the only thing that tells a
    // pointer user what the faint glyph in the corner is for.
    'intro.replay':        'Replay the intro film',

    // ── Navigation ───────────────────────────────────────────────────────────
    'nav.serviceDesk':     'Service desk',
    'nav.administration':  'Administration',
    'nav.irs':             'IRs',
    'nav.insights':        'Insights',
    'nav.logAnalyser':     'Log analyser',
    'nav.userAccess':      'User access',
    // Named separately from the sign-in door's own label, even though the English
    // is the same string. A translator shortening a sidebar label would not want
    // to shorten the link on the sign-in card with it, and a shared key would make
    // that impossible — which is the whole reason this table exists.
    'nav.help':            'Help & FAQ',
    'nav.csForm':          'CS Form',
    'nav.setup':           'Setup',

    // ── The IR list, and the board and grid it draws the same rows as ────────
    'list.title':          'IRs',
    'list.search':         'Search by IR number or drone ID…',
    'list.viewList':       'List',
    'list.viewBoardBtn':   'Board',
    'list.viewGridBtn':    'Grid',
    'list.viewMode':       'List, board or grid',
    'list.filterPriority': 'All priorities',
    'list.priorityNone':   'No priority',
    'list.sortLabel':      'Sort',
    'list.sortNewest':     'Newest first',
    'list.sortOldest':     'Oldest first',
    'list.sortPriority':   'Highest priority',
    'list.emptyFiltered':  'No IRs match this filter.',
    'list.emptyNone':      'No IRs found. Create one via the customer form.',
    // The toolbar's fold, 2026-10-11. `filters` is the control's own word and
    // `filtersToggle` its tooltip; `clearFilter` is the tooltip on a summary chip,
    // where {name} is that chip's own label ("Clear: Crash", "Clear: Urgent").
    'list.filters':        'Filters',
    'list.filtersToggle':  'Show or hide the filters',
    'list.clearFilter':    'Clear: {name}',
    'board.label':         'IR board',
    'board.emptyNone':     'No IRs found.',
    'board.notStarted':    'Not started',
    'board.paused':        'Paused',
    'board.finished':      'Finished',
    'grid.label':          'IR grid',
    // The end of the grid, in the blank space under the last tile. It is not a way out
    // of anything — the grid draws every matched IR — it is the sentence that says so.
    'grid.foot':           'No more IRs — {n} shown',

    // ── The ticket dock ──────────────────────────────────────────────────────
    // The strip along the bottom holding every ticket he has opened, and the sheet
    // above it. Seven labels, and not one of them is a new vocabulary: 'openFull' is
    // the whole passbook, 'close' is the close, 'minimise' is what the second press
    // on the same button does.
    //
    // The window's two blocks carry a heading each and NOTHING inside them is keyed:
    // Allot CAPS is the form the full-screen dialog draws, from the same builder
    // (triageFieldsHTML), and its field labels — "Status", "Assigned to", "Priority",
    // "Category" — are the English words that dialog has used since it was written. A
    // translated "Stage" on this sheet beside an English one in the dialog would be two
    // names for one control. The Report block is the client's own submission, which is
    // in whatever language the customer typed it in.
    'dock.restore':        'Bring {ir} back',
    'dock.openPanel':      'Open in a panel',
    'dock.openFull':       'Open the whole passbook',
    'dock.close':          'Close this ticket',
    'dock.minimise':       'Minimise',
    'dock.allot':          'Allot CAPS',
    'dock.report':         'Report',
    'dock.save':           'Save',

    // ── Moving a card on, by hand ────────────────────────────────────────────
    'move.to':             'Move to {column} →',
    'move.hint':           'Sets the status to {stage} and starts its clock',
    'move.gated':          'Move to {column} unlocks when {sections} is closed.',

    // ── Sections, as they are titled and as their tabs name them ─────────────
    // The letters here are the DISPLAYED ones (A–G), which no longer match the ids —
    // see SECTION_LABELS in app.js. Costing became D when it was split out of
    // Investigation, so `section.c` is Investigation and `section.cost` is Costing.
    'section.clientReport': 'Client\'s Original Report',
    'section.overview':     'Overview',
    'section.b':            'Section A — Inward Checklist (Inventory)',
    'section.c':            'Section B — Visual Inspection (IQC)',
    'section.d':            'Section C — Investigation',
    'section.cost':         'Section D — Costing (Repair Estimate & Lead Time)',
    'section.e':            'Section E — Production (Rework)',
    'section.f':            'Section F — Quality Test Report',
    'section.g':            'Section G — PDI Report/Dispatch Record',
    'section.close':        'Mark Section {letter} completed',
    'section.closed':       'Section closed',
    'section.serverStale':  'The server has not been updated for this section yet. Nobody but an administrator can save here until an administrator pastes the current backend.',
    // v95 — edit is the default for every staff account, so a read-only section now has
    // exactly one ordinary cause: a department switched it off. The note NAMES the
    // department, because an admin bypasses the check and can never see this pane.
    'section.editOff':        'Editing is switched off for this section. {dept} is set so that its people cannot edit here. You can still read it, comment on it and download it.',
    'section.editOffTooltip': 'Editing is switched off for this section by {dept}.',

    // ── The workflow stages (IR_STATUS_VALUES) ────────────────────────────────
    'status.open':          'Open',
    'status.inward':        'Inward',
    'status.inspection':    'Inspection',
    'status.investigation': 'Investigation',
    'status.production':    'Production',
    'status.qualityTest':   'Quality Test',
    'status.pdiDispatch':   'PDI/Dispatch',
    'status.delivered':     'Delivered',
    'status.onHold':        'On Hold',
    'status.remoteSupport': 'Remote Support',
    // The one retired word that is not a stage. The escape hatch has no home among
    // the ten, old tickets still hold it, and it must keep reading as a word rather
    // than as a blank pill.
    'status.other':         'Other',

    // ── Priority ─────────────────────────────────────────────────────────────
    // Read through priority() below, never off the stored value: the store keeps
    // 'High', 'Medium', 'Low' — and those are DATA. Translating the store would be
    // a migration; translating the WORD is a lookup.
    'priority.urgent':     'Urgent',
    'priority.high':       'High',
    'priority.medium':     'Medium',
    'priority.low':        'Low',

    // ── Signing in ───────────────────────────────────────────────────────────
    // THE EMPLOYEE PANEL IS ONE LIST, and the list is the owner's, written out in his
    // own order (2026-10-08): *"at the top is 'Log in to I-PASSBOOK' then is a box for
    // entering email, below it is a button 'Continue', below it is a line which
    // separates next below option which is 'continue with indrones' official email'
    // then below it 'continue with fingerprint/passkey' then below it 'continue with
    // pattern'."* The email-and-Continue pair is the primary door and the other three
    // are alternatives to it, which is why the divider sits BETWEEN them and not above
    // the whole list.
    //
    // EVERY ALTERNATIVE IS PREFIXED "Continue with", including the two that are not
    // really "continuing" anything. That is the point of the phrasing: four doors that
    // read as four answers to one question, so the person picks a mechanism instead of
    // working out which of four differently-shaped controls is the real one.
    'auth.loginTitle':     'Log in to I-PASSBOOK',
    'auth.email':          'you@indrones.com',
    'auth.continue':       'Continue',
    // The same button in its other two states, and both are written by app.js rather
    // than by the markup — which is why neither was translated until 2026-10-08 and why
    // they are called out here. `auth.signIn` is the password door's label; the other two
    // are the pair of busy labels the button wears while it waits. They came through
    // `tFloor` in app.js, not `t`, so a device where i18n.js never loaded still reads
    // "Continue" instead of a dotted key.
    'auth.signIn':         'Sign in',
    'auth.sending':        'Sending…',
    'auth.signingIn':      'Signing in…',
    // The divider. It replaced "or get a code by email", which named the thing ABOVE
    // it rather than the fork between the two halves of the list.
    'auth.or':             'or',
    // THE GOOGLE DOOR. Still named for Indrones rather than for Google, and now for a
    // second reason as well: the owner's 2026-10-08 note that this must behave like the
    // same button on vercel.com — same tab, straight into Google's own account picker,
    // no pop-up and no wait. See app.js's GOOGLE SIGN-IN block.
    'auth.sso':            'Continue with Indrones’ official email',
    'auth.unlock':         'Continue with fingerprint / passkey',
    // The busy label for that button. It existed only as a hardcoded English literal in
    // app.js, written over a button that carries data-i18n="auth.unlock" — so under Hindi
    // the door flipped to English mid-tap, and it never came back (the restore wrote
    // 'Unlock with fingerprint', a string this button has never had in any language).
    'auth.unlocking':      'Unlocking…',
    'auth.usePattern':     'Continue with pattern',
    // Said when the button is tapped on a device that has not enrolled the method yet.
    // The first line is the owner's own sentence, verbatim. The steps after it are the
    // REAL path through this app and nothing else: the avatar in the top right corner is
    // the way into the menu, and "Turn on Quick unlock" is the row's actual label (see
    // syncQuickUnlockMenu, which owns that wording and changes it with the device's
    // state). Guidance that sends someone looking for a control that does not exist is
    // worse than the silence it replaced.
    'auth.methodInactive.say':      'This login method activates after you enable it from your login.',
    'auth.methodInactive.sayNoHardware': 'Quick unlock cannot start on this device.',
    'auth.methodInactive.whyNoHardware': 'It is switched on for your account, but this browser is not offering a fingerprint or face sensor here. Tap your avatar in the top right and choose “Turn off Quick unlock”, then turn it on again to register this device — or just use your email code, which always works.',
    'auth.methodInactive.step1':    'Sign in to I-PASSBOOK with your email and the code we send you.',
    'auth.methodInactive.step2':    'Tap your avatar in the top right corner of the app.',
    'auth.methodInactive.step3':    'Choose “Turn on Quick unlock” and follow the prompt on this device. Set up your fingerprint — and a pattern as well, if you want one.',
    'auth.methodInactive.step4':    'That is all. Come back to this screen and both methods are ready.',
    'auth.methodInactive.dismiss':  'Got it',
    // THE TEMPORARY-PASSWORD DOOR, and it is deliberately the faintest thing on the
    // card. It is NOT a general password login — the owner removed that (see the note
    // on the code view below). It exists for exactly one account state: a person the
    // admin has JUST created, who has an admin-issued password and no other way in,
    // because the backend refuses the emailed code to an account that has never had its
    // password changed (backend.gs's passwordlessLogin, second stage). Deleting this
    // line strands every new hire; the honest long-term fix is on the owner, not here.
    'auth.usePassword':    'First sign-in with a temporary password',
    'auth.password':       'Password',
    'auth.newPasswordLong':'New password (at least 8 characters)',
    'auth.repeatPassword': 'Repeat the new password',
    'auth.showPassword':   'Show password',
    // The way back out of the two sub-screens that are not the list: the password
    // field and the pattern canvas.
    'auth.back':           'Back',
    'auth.signOut':        'Sign out',

    // ── The Overview panel's own fields ──────────────────────────────────────
    // The three the Triage panel hand-renders. Their LABELS live here; their
    // storage keys live on OVERVIEW_FIELD_LABELS in app.js, which is a different
    // job — that one names a field in the edit history and must not be re-worded
    // when a screen's copy changes.
    'overview.crmOwner':        'Customer relations manager',
    'overview.crRepresentative':'CR representative',
    'overview.crDerived':       'from the IR date',
    'overview.contactPhone':    'Customer phone',
    'overview.siteLocation':    'Site location',
    'overview.readOnlyNote':    'Only Customer Relations and Management can edit these. Everyone can read them.',
    // Placeholders. The site one says BOTH things it accepts, because Google's Maps
    // URL API takes a place name and a coordinate pair through the same query — and
    // a CR who does not know that would leave the box empty thinking coordinates
    // were required.
    'overview.crmOwnerHint':    'Name of CRM person',
    'overview.phoneHint':       '+91 XXXXX XXXXX',
    'overview.siteHint':        'Area, city — or latitude, longitude',
    // The banner's section progress. "saved", never "complete": `done[]` records
    // that a section's Save was pressed, and it is monotonic, so "complete" would
    // claim a job is finished because an empty form was saved once.
    'overview.sectionsSaved':   '{n} of {m} sections saved',

    // ── Words the app uses everywhere ────────────────────────────────────────
    'common.savedJustNow': 'Saved just now',
    'common.savedSecsAgo': 'Saved {n}s ago',
    'common.savedMinsAgo': 'Saved {n} min ago',
    'common.savedHoursAgo':'Saved {n}h ago',
    'common.saving':       'Saving…',
    'common.notSaved':     'Not saved — press again',
    'common.notSavedFinal':'Not saved — contact the admin',
    'common.retrying':     'Not saved — retrying',
    'common.loadingSaved': 'Loading saved data…',
    'common.loadFailed':   'Couldn’t load saved data — your draft is safe',
    'common.draftRestored':'Draft restored — not yet saved',
    'common.unassigned':   'Unassigned',
    'common.overdue':      'Overdue',
    'common.openInMaps':   'Open in Maps →',

    // ── The two doors on the landing page ────────────────────────────────────
    // One address, two audiences. Each door is now a CONDENSED BAR — a role word and a
    // chevron — that opens into its own panel, and the two bars are stacked one above
    // the other. The owner, 2026-10-08: *"let us have both employee login and customer
    // login option arranged vertically aligned, one above another. each condensed, i.e.
    // collapsible, so whichever the person wants to access will click on/arrow and
    // expand it."*
    //
    // The role word is therefore no longer a chip on a card; it is the LABEL OF THE
    // CONTROL THAT OPENS THE CARD. That is why it carries no full stop and no
    // decoration, and why it is inside a <button> rather than a <p>.
    //
    // door.openSpace survives from the two-card layout because it is not prose: it is
    // the button a customer who is ALREADY signed in on this device taps instead of a
    // form.
    //
    // ⚠ THE ROLE WORD IS NOW A PHRASE, and that is the owner's correction of 2026-10-10,
    // verbatim: *"'EMPLOYEE' in employee button to updated to 'AS A EMPLOYEE', and
    // customer button updated to 'AS A CUSTOMER'. So it gives a wholesome sense of login
    // as a employee or login as a customer."* The two bars therefore read as the two
    // halves of the sentence the head above them begins — he named both lines of that
    // head in the same message, so the three are one lockup and must move together.
    // ⚠ `door.expand` is a DIFFERENT string and is deliberately NOT phrased this way: it
    // is a screen reader's verb phrase ("Show the Employee sign-in"), where "AS AN
    // EMPLOYEE" would read "Show the AS A EMPLOYEE sign-in".
    'door.employee':      'AS A EMPLOYEE',
    'door.customer':      'AS A CUSTOMER',
    'spotlight.employee': 'Employee space',
    'spotlight.customer': 'Customer space',
    'spotlight.back':     'Back to the film',
    'door.openSpace':     'Open the Customer Space',
    // The bar's accessible name. A bare "Employee" announces a control with no verb,
    // and the chevron that says "this opens" is decorative and aria-hidden — so the
    // verb has to be said here or it is not said at all.
    'door.expand':        'Show the {role} sign-in',
    // The one thing on the landing page that is not this app. It replaced the Sign Up
    // button every site in this shape carries, and the owner's reason is the honest one:
    // there IS no sign-up here, every account is provisioned by an admin. So the corner
    // holds the thing a person who cannot get in actually needs.
    //
    // ⚠ THIS IS THE BUTTON'S ACCESSIBLE NAME, AND IT MUST BEGIN WITH THE WORDS ON THE
    // BUTTON. The owner asked on 2026-10-10 for indrones.com's own "Get in touch", which
    // carries a visible label as well as an `aria-label`; an `aria-label` REPLACES the
    // text for a screen reader, so a name that did not contain "Get in touch" would leave
    // a voice-control user saying the words they can see and hitting nothing (WCAG 2.5.3,
    // Label in Name). indrones.com's own string does begin with them, and so does this one.
    'door.whatsapp':      'Get in touch on WhatsApp',
    'door.whatsappCta':   'Get in touch',

    // ── The customer's panel ─────────────────────────────────────────────────
    // THE OWNER'S OWN COPY, written out in his message of 2026-10-08 and kept verbatim,
    // including the capitalisation of the tagline and its possessive apostrophe:
    //
    //   *"We will start with a sweet gesture, 'Welcome! This is I-PASSBOOK' in next line
    //   below it, 'For Everything Related To Indrones' After-Sales' then in line below it,
    //   Log in to you I-PASSBOOK account. thats it, then space for email below box of
    //   email in not so highlighted way … 'Use your official email registered with us
    //   while onboarding as a customer'."*
    //
    // This is a THIRD reversal of this block's copy — the two-line pitch was cut on his
    // instruction in v74 and is now back, in his words rather than mine — and that is
    // worth recording so the next reader does not "tidy" it away again. It is prose
    // here on purpose: the employee's panel is a list of mechanisms and carries no
    // welcome, because a staff member signing in for the fourth time today does not want
    // one. A customer arriving for the first time does.
    'cust.welcome':       'Welcome! This is I-PASSBOOK',
    'cust.tagline':       'For everything related to Indrones’ after-sales',
    'cust.login':         'Log in to your I-PASSBOOK account.',
    'cust.email':         'you@company.com',
    // The helper line under the field, "in not so highlighted way" — it is a hint, so it
    // is muted and it is NOT a placeholder: a placeholder vanishes the moment someone
    // starts typing, and this is the sentence that tells them WHICH of their addresses to
    // type while they are typing it.
    'cust.emailHelper':   'Use your official email registered with us while onboarding as a customer',
    'cust.continue':      'Continue',
    'cust.or':            'or',
    // ⚠ This sentence carries a live mail address, and it is the only mail address on the
    // public landing page. `customer.relations@indrones.com` is asserted ABSENT from
    // app.js (smoke-access.mjs:59) because it was de-admined there and must not come back
    // as an authority — but index.html is a different file with a different job, and this
    // is the address a would-be customer is meant to write to. It must never be added to
    // app.js, ADMIN_EMAILS, or TEAM_DIRECTORY_DEFAULTS.
    'cust.unregistered':  'if you are not registered with us so far, contact customer.relations@indrones.com for onboarding. See you there!',
    // The one other place the desk's address is said, and the reason it lives HERE and
    // not in the message app.js raises: a literal in app.js is asserted against (see the
    // "appears nowhere in app.js" check in tools/smoke-access.mjs), so the sentence has to
    // arrive through the table. It also means this line is translated with everything
    // else rather than sitting in the code as English only.
    'cust.tempPasswordNoCode': 'No code was sent. Your account is still on the password Indrones issued — contact customer.relations@indrones.com to have it reset.',

    // ── THE CODE STEP — one screen, shared by both doors ─────────────────────
    // The owner, 2026-10-08, describing what he saw on vercel.com/login and what he
    // wants here: *"it lands in next screen totally blank and in center it says 'Check
    // your email' in big heading and below it is 'If you have a indrones after sales
    // account, we sent a code to <that email id>.' in normal text size. then equivalent
    // number of boxes below that line to fill the code. and a button below boxes saying
    // 'Use a different account'. clicking this button will land back to initial login
    // page."*
    //
    // ⚠ THIS SCREEN IS SHARED, and that is the load-bearing decision on it. An employee
    // arriving at it and a customer arriving at it are in the SAME state — an address
    // that has been mailed a 6-digit code — so a second screen for the second audience
    // would be two copies of one thing, free to drift. It is also why the copy names no
    // audience: "if you have an indrones after sales account" is true for both.
    //
    // The sub-line is written to survive an address that is NOT registered, which is
    // why it is conditional ("If you have…") rather than declarative ("We sent a code
    // to…"). The backend will not say whether an account exists — that is deliberate,
    // it is what stops this unauthenticated step being an oracle — so the sentence has
    // to be true in both cases, and "we sent a code to <address> if you have an account"
    // is the only wording that is.
    //
    // "we sent", not "we have sent": the owner asked for the perfect tense on the
    // sibling sentence and then wrote this one himself in the past simple, so it is
    // kept as he wrote it.
    'code.title':         'Check your email',
    'code.sub':           'If you have a indrones after sales account, we sent a code to',
    'code.different':     'Use a different account',
    // The per-box accessible names. Six boxes that are visually a row of squares read to
    // a screen reader as six unlabelled text fields without this; the slot is filled by
    // a data-i18n-var-letter on each box, exactly like the six section Close buttons.
    'code.digit':         'Digit {n} of the code',
    // ⚠ THREE STRINGS WERE DELETED HERE, not left behind: 'code.resent' ("Sending a new
    // code…"), 'code.resend' ("Send the code again") and 'code.verifying' ("Checking…").
    // They belonged to the resend-and-retry block that lived inside the employee and
    // customer cards. The owner's list for this screen, 2026-10-08, is the heading, the
    // sub-line, the boxes and "Use a different account" — there is no resend on it, and
    // a string with no caller is invisible until it is a stale translation nobody can
    // reach. If a resend is wanted later it comes back WITH its button.

    // ── The foot of the landing page ──────────────────────────────────────────
    // Two things every visitor passes on the way to a door, and neither belongs to
    // either door — so they sit below BOTH, said once, like the FAQ line under them.
    //
    // ⚠ THE TERMS LINE IS FOUR KEYS, NOT ONE SENTENCE, AND THAT IS THE WHOLE POINT.
    // terms.html and privacy.html now exist, so the two phrases inside this sentence are
    // real anchors — and a `data-i18n` attribute sets an element's textContent, which
    // would wipe any anchor nested inside it. So the sentence is split around the two
    // links: `…termsPre` ends on a trailing space, `…termsAnd` is the conjunction with a
    // space on each side, and `…termsTos` / `…termsPrivacy` are the link labels
    // themselves. Translating the four in order reassembles the sentence in any language
    // whose word order matches; a language that needs the links in another order needs
    // this markup changed, not a cleverer string.
    'landing.termsPre':      'By continuing, you acknowledge that you understand and agree to the ',
    'landing.termsTos':      'Terms & Conditions',
    'landing.termsAnd':      ' and ',
    'landing.termsPrivacy':  'Privacy Policy',
    // The head that stands over the two doors, asked for on 2026-10-10 in his own words:
    // *"Above buttons of emploee and customer 'WELCOME TO INDRONES' AFTER SALES PORTAL
    // I-PASSBOOK' should be written and in the next line 'LOGIN'".* It ships in capitals
    // because that is how he wrote it — the caps are copy, not a CSS `text-transform`, so
    // a translator can choose their own treatment and the Devanagari line (which has no
    // case at all) is not fighting a rule.
    //
    // The product name is QUOTED, also his ask, the same day: *"we should keep I-PASSBOOK
    // with some identifier maybe between double inverted commas."* Asked which, he chose
    // **straight** quotes over typographic ones. Straight quotes are what a keyboard
    // types and what a URL-safe identifier is written with; the curly pair would be the
    // typographically tidier choice for prose and the wrong one for a product name that
    // is also a folder name. The quotes are safe here by construction rather than by
    // luck: I18N.applyStatic() writes with textContent and never innerHTML, so a quote
    // cannot become markup and needs no escaping.
    'landing.welcome':       'WELCOME TO INDRONES\' AFTER SALES PORTAL "I-PASSBOOK"',
    // The second line, and the reason he asked for it: *"So it gives a wholesome sense of
    // login as a employee or login as a customer."* On its own "LOGIN" over two buttons
    // reads as a heading; the two door labels below complete the sentence.
    'landing.login':         'LOGIN',
    // The language selector's accessible name. Its OPTIONS are language endonyms and are
    // NOT translated — a person looking for Hindi is looking for the word हिन्दी, not for
    // the word "Hindi" in English.
    'landing.language':   'Language',

    // ── The customer door, and the FAQ behind it ─────────────────────────────
    // The app's second open door. These strings are read on the sign-in screen,
    // before anyone has an account — so they are the only words in this table a
    // member of the public ever sees, and they carry no internal name, no IR number
    // and nothing about how the desk works inside.
    //
    // door.signInHint is the load-bearing one. A customer is told they need no
    // account; Google's form then asks them to sign in, because it records the
    // sender's address. Saying so BEFORE they press anything is the difference
    // between a form and a trap, so do not shorten it away.
    'door.report':      'Report a problem',
    'door.faq':         'Help & FAQ',
    'door.close':       'Close',
    'door.lede':        'Tell the service desk what went wrong. You do not need an account here, and nothing on this screen asks who you are.',
    'door.signInHint':  'The form is made with Google Forms. If this device is not already signed in to a Google account, Google will ask you to sign in before it shows you the form — that is Google asking, not this app.',
    'door.openForm':    'Open the report form',
    'door.escape':      'It opens in a new tab, so this page is still here when you come back.',
    'door.note':        'This form is hosted by Google and your answers go straight to the service desk. Nothing is loaded from Google until you press the button — and if you never press it, nothing is.',

    // ── The Insights dashboard ───────────────────────────────────────────────
    // Only the strings the dashboard's NEW blocks add. The filter labels and the
    // two headings that were already there ("Status mix", "REPAIR — by
    // sub-category") are keyed here too, because they sit in the same template and
    // leaving two of nine headings in a bare literal is the drift this layer
    // exists to prevent. The rest of that older markup — the dropdowns' "All
    // years" / "All customers" options — is a separate sweep and is still English
    // inline.
    'insights.raised':         'Raised',
    'insights.openNow':        'Open now',
    'insights.lateNow':        'Late now',
    'insights.perMonth':       'Last 12 months',
    'insights.raisedPerMonth': 'Raised per month',
    'insights.undatedBucket':  'No date',
    'insights.statusMix':      'Status mix',
    'insights.repairBySub':    'REPAIR — by sub-category',
    'insights.noCategory':     'No category',
    'insights.people':         'People',
    'insights.unassigned':     'Unassigned',
    'insights.colOpen':        'Open',
    'insights.colLate':        'Late',
  };

  // ── हिन्दी ───────────────────────────────────────────────────────────────────
  //
  // The second table, and the whole of the work the paragraph at the head of this file
  // promised. It is keyed by the SAME keys as STRINGS and by no others: a key here that
  // English does not have is a word nothing can ever ask for, and smoke-i18n.mjs fails on
  // one, because a translation drifting out of step with the app it describes is the
  // exact failure this table is most likely to have.
  //
  // ── WHAT IS DELIBERATELY NOT IN DEVANAGARI ───────────────────────────────────
  //
  // Four kinds of thing stay exactly as they are, and none of them is laziness:
  //
  //   · BRANDS AND PRODUCTS — I-PASSBOOK, Indrones, Google, WhatsApp, Maps, PDI, IQC,
  //     CRM, REPAIR. Transliterating a name makes it harder to match against the thing
  //     it names, not easier: the row a person is hunting for says Google.
  //   · IDENTIFIERS AND CODES — the IR number, the drone ID, the two email addresses,
  //     the phone-number mask, the `{letter}` of a section tab. These are strings the
  //     backend compares and the store holds; they are data wearing a label's clothes.
  //     The section tab is the sharpest case — the Close button says "Section D" on
  //     the costing tab and the tab above it says D, so the letter must survive
  //     translation or the label points at something that is not on screen. The letter
  //     comes from `sectionLetter()`, never from the id: the ids are permission keys
  //     and did not move when the letters did (see SECTION_LABELS in app.js).
  //   · THE EXPANSION OF THE NAME — 'app.fullName' is the answer to "what does
  //     I-PASSBOOK stand for", and it only answers that in the alphabet the acronym is
  //     spelled in. Translated, it stops being an expansion and becomes a sentence.
  //   · ONE QUOTED CONTROL — step 3 of the unlock guidance quotes "Turn on Quick unlock"
  //     between curly quotes, because that is the literal English text of the button in
  //     app.js's own menu (see syncQuickUnlockMenu; that label is a literal, not a key).
  //     A person told to look for an English row must be shown the English row.
  //
  // Everything else is translated, including the owner's own landing-page prose — those
  // sentences are his, and a Hindi reader is owed them in Hindi rather than in a
  // language the selector just offered to leave.
  //
  // ── HOW TO READ THIS TABLE ───────────────────────────────────────────────────
  //
  // Same order as STRINGS, so the two can be read side by side down the page. Every
  // `{slot}` is preserved exactly; a dropped `{n}` would render a code with no digit.
  const HINDI = {

    // ── The app itself ───────────────────────────────────────────────────────
    'app.name':            'I-PASSBOOK',
    'app.fullName':        'INDRONES PRODUCT AFTER SALES SERVICE BOOK',
    'intro.replay':        'इंट्रो फ़िल्म दोबारा चलाएँ',

    // ── Navigation ───────────────────────────────────────────────────────────
    'nav.serviceDesk':     'सेवा डेस्क',
    'nav.administration':  'प्रशासन',
    'nav.irs':             'IR',
    'nav.insights':        'इनसाइट्स',
    'nav.logAnalyser':     'लॉग विश्लेषक',
    'nav.userAccess':      'उपयोगकर्ता पहुँच',
    'nav.help':            'सहायता और FAQ',
    'nav.csForm':          'सीएस फॉर्म',
    'nav.setup':           'सेटअप',

    // ── The IR list, and the board and grid it draws the same rows as ────────
    'list.title':          'IR',
    'list.search':         'IR नंबर या ड्रोन ID से खोजें…',
    'list.viewList':       'सूची',
    'list.viewBoardBtn':   'बोर्ड',
    'list.viewGridBtn':    'ग्रिड',
    'list.viewMode':       'सूची, बोर्ड या ग्रिड',
    'list.filterPriority': 'सभी प्राथमिकताएँ',
    'list.priorityNone':   'कोई प्राथमिकता नहीं',
    'list.sortLabel':      'क्रम',
    'list.sortNewest':     'नवीनतम पहले',
    'list.sortOldest':     'पुराना पहले',
    'list.sortPriority':   'उच्चतम प्राथमिकता',
    'list.emptyFiltered':  'इस फ़िल्टर से कोई IR मेल नहीं खाता।',
    'list.emptyNone':      'कोई IR नहीं मिला। ग्राहक फ़ॉर्म से एक बनाएँ।',
    'list.filters':        'फ़िल्टर',
    'list.filtersToggle':  'फ़िल्टर दिखाएँ या छिपाएँ',
    'list.clearFilter':    'हटाएँ: {name}',
    'board.label':         'IR बोर्ड',
    'board.emptyNone':     'कोई IR नहीं मिला।',
    'board.notStarted':    'शुरू नहीं हुआ',
    'board.paused':        'रुका हुआ',
    'board.finished':      'पूरा हुआ',
    'grid.label':          'IR ग्रिड',
    'grid.foot':           'और कोई IR नहीं — {n} दिखाए गए',

    // ── The ticket dock ──────────────────────────────────────────────────────
    'dock.restore':        '{ir} फिर खोलें',
    'dock.openPanel':      'पैनल में खोलें',
    'dock.openFull':       'पूरा पासबुक खोलें',
    'dock.close':          'यह टिकट बंद करें',
    'dock.minimise':       'छोटा करें',
    // "Allot CAPS" stays English: it is a proper noun in this app and the full-screen
    // dialog's own heading is the same two words. The field labels inside it are
    // English for the same reason — see the note on the English table above.
    'dock.allot':          'Allot CAPS',
    'dock.report':         'रिपोर्ट',
    'dock.save':           'सहेजें',

    // ── Moving a card on, by hand ────────────────────────────────────────────
    'move.to':             '{column} पर ले जाएँ →',
    'move.hint':           'स्थिति {stage} करता है और उसकी घड़ी शुरू करता है',
    'move.gated':          '{sections} बंद होने पर {column} पर ले जाना खुलेगा।',

    // ── Sections, as they are titled and as their tabs name them ─────────────
    // The single Latin letter after "सेक्शन" is the section's own tab label, not an
    // English word — see the note above the table.
    'section.clientReport': 'ग्राहक की मूल रिपोर्ट',
    'section.overview':     'अवलोकन',
    'section.b':            'सेक्शन A — इनवर्ड चेकलिस्ट (इन्वेंटरी)',
    'section.c':            'सेक्शन B — दृश्य निरीक्षण (IQC)',
    'section.d':            'सेक्शन C — जाँच',
    'section.cost':         'सेक्शन D — लागत (मरम्मत अनुमान और समय)',
    'section.e':            'सेक्शन E — उत्पादन (रिवर्क)',
    'section.f':            'सेक्शन F — गुणवत्ता परीक्षण रिपोर्ट',
    'section.g':            'सेक्शन G — PDI रिपोर्ट / डिस्पैच रिकॉर्ड',
    'section.close':        'सेक्शन {letter} को पूर्ण चिह्नित करें',
    'section.closed':       'सेक्शन बंद',
    'section.serverStale':  'अभी सर्वर पर यह सेक्शन अपडेट नहीं हुआ है। जब तक कोई एडमिनिस्ट्रेटर नया बैकएंड पेस्ट नहीं करता, एडमिनिस्ट्रेटर के अलावा कोई यहाँ सहेज नहीं सकता।',
    'section.editOff':        'इस सेक्शन में संपादन बंद है। {dept} के लिए यह सेट किया गया है, इसलिए उसके लोग यहाँ संपादन नहीं कर सकते। आप इसे पढ़ सकते हैं, टिप्पणी कर सकते हैं और डाउनलोड कर सकते हैं।',
    'section.editOffTooltip': 'इस सेक्शन में संपादन {dept} द्वारा बंद किया गया है।',

    // ── The workflow stages (IR_STATUS_VALUES) ────────────────────────────────
    // Read through status(), so these are the words on every badge, pill and board
    // column. The retired Sheet words in STATUS_KEYS point at these same keys, which
    // is why an old ticket reads as its stage here too and not as its stored word.
    'status.open':          'खुला',
    'status.inward':        'इनवर्ड',
    'status.inspection':    'निरीक्षण',
    'status.investigation': 'जाँच',
    'status.production':    'उत्पादन',
    'status.qualityTest':   'गुणवत्ता परीक्षण',
    'status.pdiDispatch':   'PDI/डिस्पैच',
    'status.delivered':     'डिलीवर',
    'status.onHold':        'होल्ड पर',
    'status.remoteSupport': 'रिमोट सहायता',
    'status.other':         'अन्य',

    // ── Priority ─────────────────────────────────────────────────────────────
    'priority.urgent':     'अत्यावश्यक',
    'priority.high':       'उच्च',
    'priority.medium':     'मध्यम',
    'priority.low':        'निम्न',

    // ── Signing in ───────────────────────────────────────────────────────────
    'auth.loginTitle':     'I-PASSBOOK में लॉग इन करें',
    'auth.email':          'you@indrones.com',
    'auth.continue':       'जारी रखें',
    'auth.signIn':         'साइन इन करें',
    'auth.sending':        'भेजा जा रहा है…',
    'auth.signingIn':      'साइन इन हो रहा है…',
    'auth.or':             'या',
    'auth.sso':            'Indrones के आधिकारिक ईमेल से जारी रखें',
    'auth.unlock':         'फ़िंगरप्रिंट / पासकी से जारी रखें',
    'auth.unlocking':      'अनलॉक हो रहा है…',
    'auth.usePattern':     'पैटर्न से जारी रखें',
    'auth.methodInactive.say':     'यह लॉगिन तरीका तब चालू होता है जब आप इसे अपने लॉगिन से सक्षम करते हैं।',
    'auth.methodInactive.step1':   'अपने ईमेल और हमारे भेजे कोड से I-PASSBOOK में साइन इन करें।',
    'auth.methodInactive.step2':   'ऐप के ऊपर दाएँ कोने में अपने अवतार पर टैप करें।',
    // "Turn on Quick unlock" stays in English inside the quotes, and it must: that is
    // the literal text of the menu row in app.js, which is not a key and is not
    // translated. Sending someone to look for a row labelled in Hindi that is labelled
    // in English is worse than the silence this note replaced.
    'auth.methodInactive.step3':   '“Turn on Quick unlock” चुनें और इस डिवाइस पर दिए निर्देश का पालन करें। अपना फ़िंगरप्रिंट सेट करें — और चाहें तो पैटर्न भी।',
    'auth.methodInactive.step4':   'बस इतना ही। इस स्क्रीन पर वापस आएँ और दोनों तरीके तैयार हैं।',
    // "Turn off Quick unlock" stays in English for the same reason step3 keeps "Turn on
    // Quick unlock" in English: it is the literal label of a row in app.js, and the note
    // must name what is actually on screen.
    'auth.methodInactive.sayNoHardware': 'इस डिवाइस पर क्विक अनलॉक शुरू नहीं हो सकता।',
    'auth.methodInactive.whyNoHardware': 'यह आपके खाते के लिए चालू है, लेकिन यह ब्राउज़र यहाँ फ़िंगरप्रिंट या फ़ेस सेंसर नहीं दे रहा है। ऊपर दाएँ कोने में अपने अवतार पर टैप करें और “Turn off Quick unlock” चुनें, फिर इस डिवाइस को रजिस्टर करने के लिए इसे दोबारा चालू करें — या सिर्फ़ अपने ईमेल कोड का इस्तेमाल करें, जो हमेशा काम करता है।',
    'auth.methodInactive.dismiss': 'समझ गया',
    'auth.usePassword':    'अस्थायी पासवर्ड से पहली साइन-इन',
    'auth.password':       'पासवर्ड',
    'auth.newPasswordLong':'नया पासवर्ड (कम से कम 8 अक्षर)',
    'auth.repeatPassword': 'नया पासवर्ड दोहराएँ',
    'auth.showPassword':   'पासवर्ड दिखाएँ',
    'auth.back':           'वापस',
    'auth.signOut':        'साइन आउट',

    // ── The Overview panel's own fields ──────────────────────────────────────
    'overview.crmOwner':        'ग्राहक संबंध प्रबंधक',
    'overview.crRepresentative':'सीआर प्रतिनिधि',
    'overview.crDerived':       'आईआर तिथि से',
    'overview.contactPhone':   'ग्राहक का फ़ोन',
    'overview.siteLocation':    'साइट का स्थान',
    'overview.readOnlyNote':    'इन्हें केवल कस्टमर रिलेशंस और प्रबंधन बदल सकते हैं। बाकी सब पढ़ सकते हैं।',
    'overview.crmOwnerHint':    'CRM व्यक्ति का नाम',
    'overview.phoneHint':       '+91 XXXXX XXXXX',
    'overview.siteHint':        'क्षेत्र, शहर — या अक्षांश, देशांतर',
    'overview.sectionsSaved':   '{m} में से {n} सेक्शन सहेजे गए',

    // ── Words the app uses everywhere ────────────────────────────────────────
    'common.savedJustNow': 'अभी सहेजा गया',
    'common.savedSecsAgo': '{n} सेकंड पहले सहेजा गया',
    'common.savedMinsAgo': '{n} मिनट पहले सहेजा गया',
    'common.savedHoursAgo':'{n} घंटे पहले सहेजा गया',
    'common.saving':       'सहेजा जा रहा है…',
    'common.notSaved':     'सहेजा नहीं गया — फिर दबाएँ',
    'common.notSavedFinal':'सहेजा नहीं गया — एडमिन से संपर्क करें',
    'common.retrying':     'सहेजा नहीं गया — फिर कोशिश हो रही है',
    'common.loadingSaved': 'सहेजा हुआ डेटा लाया जा रहा है…',
    'common.loadFailed':   'सहेजा हुआ डेटा नहीं आया — आपका ड्राफ्ट सुरक्षित है',
    'common.draftRestored':'ड्राफ्ट बहाल — अभी सहेजा नहीं गया',
    'common.unassigned':   'अनिर्धारित',
    'common.overdue':      'अतिदेय',
    'common.openInMaps':   'Maps में खोलें →',

    // ── The two doors on the landing page ────────────────────────────────────
    'door.employee':      'कर्मचारी के रूप में',
    'door.customer':      'ग्राहक के रूप में',
    'spotlight.employee': 'कर्मचारी स्पेस',
    'spotlight.customer': 'ग्राहक स्पेस',
    'spotlight.back':     'फ़िल्म पर वापस जाएँ',
    'door.openSpace':     'कस्टमर स्पेस खोलें',
    'door.expand':        '{role} साइन-इन दिखाएँ',
    'door.whatsapp':      'WhatsApp पर संपर्क करें',
    'door.whatsappCta':   'संपर्क करें',

    // ── The customer's panel ─────────────────────────────────────────────────
    'cust.welcome':       'स्वागत है! यह I-PASSBOOK है',
    'cust.tagline':       'इंड्रोन्स के बिक्री-पश्चात हर काम के लिए',
    'cust.login':         'अपने I-PASSBOOK खाते में लॉग इन करें।',
    'cust.email':         'you@company.com',
    'cust.emailHelper':   'वही आधिकारिक ईमेल इस्तेमाल करें जो ग्राहक के रूप में ऑनबोर्डिंग के समय हमारे पास पंजीकृत था',
    'cust.continue':      'जारी रखें',
    'cust.or':            'या',
    // ⚠ The mail address is NOT translated and must not be: it is the address a person
    // types, and it is asserted ABSENT from app.js (smoke-access.mjs) precisely because
    // it must only ever reach a reader through this table.
    'cust.unregistered':  'अगर आपने अभी तक हमारे साथ पंजीकरण नहीं कराया है, तो ऑनबोर्डिंग के लिए customer.relations@indrones.com पर संपर्क करें। वहीं मिलते हैं!',
    'cust.tempPasswordNoCode': 'कोई कोड नहीं भेजा गया। आपका खाता अब भी उस पासवर्ड पर है जो Indrones ने जारी किया था — उसे रीसेट कराने के लिए customer.relations@indrones.com पर संपर्क करें।',

    // ── THE CODE STEP — one screen, shared by both doors ─────────────────────
    'code.title':         'अपना ईमेल देखें',
    'code.sub':           'अगर आपका indrones after sales खाता है, तो हमने कोड भेजा है',
    'code.different':     'कोई दूसरा खाता इस्तेमाल करें',
    'code.digit':         'कोड का अंक {n}',

    // ── The foot of the landing page ──────────────────────────────────────────
    'landing.termsPre':      'जारी रखने पर आप स्वीकार करते हैं कि आपने ',
    'landing.termsAnd':      ' और ',
    // Present so the completeness check has nothing to report, and IDENTICAL to English
    // on purpose: these two are the NAMES of two documents at fixed addresses, and a
    // reader who follows the link needs the words printed on the page they land on.
    // Translating a label is how a person arrives at a page titled something else.
    'landing.termsTos':      'Terms & Conditions',
    'landing.termsPrivacy':  'Privacy Policy',
    // The two link labels stay in English on purpose: they are the NAMES of two documents
    // at fixed URLs, and a reader who wants them needs the words printed on the pages
    // themselves. Translating the label would send them to a page titled something else.
    'landing.language':   'भाषा',
    // The head over the two doors. NOT in capitals, and not because the English is not:
    // Devanagari has no upper case, so "WELCOME TO …" written in capitals would be a rule
    // the script cannot obey. The all-caps in the English line is copy, not a style, and a
    // script without case simply opts out of it — which is exactly why the caps are not a
    // CSS `text-transform` (see the note on landing.welcome).
    //
    // The quotes around the product name are carried across, because they are part of
    // naming it rather than part of the English sentence — and they are needed more here
    // than there, not less: the name is Latin script inside Devanagari, so the eye has to
    // be told where the borrowed proper noun begins.
    'landing.welcome':    'इंड्रोन्स के बिक्री-पश्चात पोर्टल "I-PASSBOOK" में आपका स्वागत है',
    'landing.login':      'लॉग इन',

    // ── The customer door, and the FAQ behind it ─────────────────────────────
    'door.report':      'समस्या बताएँ',
    'door.faq':         'सहायता और FAQ',
    'door.close':       'बंद करें',
    'door.lede':        'सेवा डेस्क को बताएँ कि क्या गड़बड़ हुई। यहाँ खाते की ज़रूरत नहीं, और इस स्क्रीन पर कहीं भी आपसे नाम नहीं पूछा जाता।',
    'door.signInHint':  'यह फ़ॉर्म Google Forms से बना है। अगर इस डिवाइस पर पहले से Google खाता साइन-इन नहीं है, तो Google फ़ॉर्म दिखाने से पहले साइन-इन माँगेगा — वह Google माँग रहा है, यह ऐप नहीं।',
    'door.openForm':    'रिपोर्ट फ़ॉर्म खोलें',
    'door.escape':      'यह नए टैब में खुलता है, इसलिए लौटने पर यह पेज यहीं रहेगा।',
    'door.note':        'यह फ़ॉर्म Google होस्ट करता है और आपके जवाब सीधे सेवा डेस्क तक जाते हैं। जब तक आप बटन नहीं दबाते, Google से कुछ भी लोड नहीं होता — और अगर आप कभी नहीं दबाते, तो कुछ भी नहीं।',

    // ── The Insights dashboard ───────────────────────────────────────────────
    'insights.raised':         'दर्ज',
    'insights.openNow':        'अभी खुले',
    'insights.lateNow':        'अभी विलंबित',
    'insights.perMonth':       'पिछले 12 महीने',
    'insights.raisedPerMonth': 'प्रति माह दर्ज',
    'insights.undatedBucket':  'तारीख नहीं',
    'insights.statusMix':      'स्थिति का मिश्रण',
    // REPAIR is a value the store holds, not a word this table owns — it is the
    // sub-category the chart is cut by, so it stays spelled the way the data spells it.
    'insights.repairBySub':    'REPAIR — उप-श्रेणी के अनुसार',
    'insights.noCategory':     'श्रेणी नहीं',
    'insights.people':         'लोग',
    'insights.unassigned':     'अनिर्धारित',
    'insights.colOpen':        'खुले',
    'insights.colLate':        'विलंबित',
  };

  // The workflow stages, keyed the way the app stores them. app.js already has ONE
  // list of what a stage may be (IR_STATUS_VALUES); this maps those same values to
  // their keys, so translating a status never means transliterating it — and
  // smoke-i18n.mjs checks the two lists against each other so a stage added there
  // and forgotten here is caught rather than silently shown in English.
  //
  // It carries TWO arms. The first is the ten. The second is the retired Sheet
  // vocabulary, each word pointed at the key of the stage it means today — so a
  // stored 'QC Investigation' reads as 'Investigation' and a stored 'Close' reads as
  // 'Delivered'. Two keys sharing one string is the point: this is the display half
  // of the single fold STATUS_LEGACY/canonicalStage() does in app.js, and keeping
  // the old words readable is exactly what "shorten what is offered, keep old
  // values readable" asked for. It is also why `t()`'s fallback below can stay a
  // plain echo: every word the store can hold is already in here.
  const STATUS_KEYS = {
    // The ten the app offers.
    'Open': 'status.open', 'Inward': 'status.inward',
    'Inspection': 'status.inspection', 'Investigation': 'status.investigation',
    'Production': 'status.production', 'Quality Test': 'status.qualityTest',
    'PDI/Dispatch': 'status.pdiDispatch', 'Delivered': 'status.delivered',
    'On Hold': 'status.onHold', 'Remote Support': 'status.remoteSupport',
    // The retired words.
    'Hold': 'status.onHold',
    'Visual Inspection': 'status.inspection',
    'QC Investigation': 'status.investigation',
    'QC': 'status.qualityTest', 'Flight Test': 'status.qualityTest',
    'PDI': 'status.pdiDispatch', 'Approval': 'status.pdiDispatch',
    'Close': 'status.delivered',
    'Other': 'status.other',
  };

  // The same, for priority. Lower-cased keys because the stored word is capitalised
  // in the seed data and lower-cased in some hand-edited rows, and both mean the
  // same priority.
  const PRIORITY_KEYS = {
    'urgent': 'priority.urgent', 'high': 'priority.high',
    'medium': 'priority.medium', 'low': 'priority.low',
  };

  // ── THE LANGUAGE DIMENSION — and what it honestly is ────────────────────────
  // The landing page carries a language selector (the owner's instruction of
  // 2026-10-08, "like in notion.app where english, hindi has to be there in
  // selectible dropdown"), and there are two entries in it: English and हिन्दी.
  //
  // ⚠ URDU WAS HERE AND IS NOT ANY MORE. He first asked for three ("english, urdu,
  // hindi"), then withdrew it in the same day's queue — *"even in my previous command I
  // said about urdu. Keep only hindi and english."* Deleting the entry rather than
  // leaving it untranslated is the point: an option that is offered and then does
  // nothing is a lie about the app, and the RTL layout pass Urdu would need was a
  // project on its own. A stored 'ur' in someone's localStorage is not stranded — it is
  // reconciled to English by `_langOf` below, silently, which is the right outcome for a
  // language that no longer exists here.
  //
  // ⚠ AND WHAT IS BEHIND हिन्दी IS A REAL TABLE, NOT THE ENGLISH ONE. `TABLES.hi` is
  // translated — every one of these strings, with the English table kept as the per-string
  // floor so a key a translator has not reached reads in English rather than blank. The
  // size of the job is worth stating plainly, because "Hindi is done" would be false: the
  // table covers the chrome, the statuses and the landing page, and the six section forms
  // and every toast in app.js are still English inside a Hindi frame. See the note at the
  // head of this file.
  const LANGS = [
    // The endonyms, NOT their English names. Someone looking for Hindi is looking for
    // the word हिन्दी on the list; "Hindi" is the word for it in the language they are
    // trying to leave. The same reason a country picker shows Deutschland.
    { code: 'en', label: 'English', dir: 'ltr' },
    { code: 'hi', label: 'हिन्दी',   dir: 'ltr' },
  ];
  // `TABLES.hi` is defined below, directly under the English table it mirrors. An entry
  // added to LANGS with no table is picked up with no other change anywhere — it simply
  // falls through to English for every string — and smoke-i18n.mjs holds both halves of
  // that: the list, and the table behind each entry that has one.
  const TABLES = { en: STRINGS, hi: HINDI };
  const LANG_KEY = 'ipb_lang';
  let _lang = 'en';

  // ── Resolving ──────────────────────────────────────────────────────────────

  const _warned = new Set();

  // The active language's string for a key, else the English one. The English table is
  // the floor rather than a sibling: a key that a translator has not reached yet reads
  // in English instead of disappearing, which is why a missing translation is a cosmetic
  // problem here and never a blank control.
  function lookup(key) {
    const tbl = TABLES[_lang];
    if (tbl && Object.prototype.hasOwnProperty.call(tbl, key)) return tbl[key];
    return Object.prototype.hasOwnProperty.call(STRINGS, key) ? STRINGS[key] : null;
  }

  // `t('list.title')` → 'IRs'. `t('grid.foot', { n: 454 })` → 'No more IRs — 454 shown'.
  //
  // A key with no string returns THE KEY, and warns once. That is deliberately
  // ugly: a raw 'list.title' on screen is unmistakably a bug, whereas a silent
  // empty string is a blank control nobody can account for. smoke-i18n.mjs makes
  // both impossible to ship — this is the belt to that test's braces, for the case
  // where a key is built at runtime and the test cannot see it.
  function t(key, vars) {
    const s = lookup(key);
    if (s === null) {
      if (!_warned.has(key)) { _warned.add(key); console.warn('[i18n] no string for ' + key); }
      return key;
    }
    return vars ? s.replace(/\{(\w+)\}/g, (m, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m) : s;
  }

  // The status word for a stored status. Falls back to the stored value itself,
  // which is right: an unrecognised status should read as what the store says, not
  // as an empty pill.
  function status(value) {
    const k = STATUS_KEYS[value];
    return k ? t(k) : String(value == null ? '' : value);
  }

  // The same shape for priority. Lower-cased for the lookup because the stored
  // word is capitalised in the seed data and lower-cased in some hand-edited rows,
  // and both mean the same priority.
  function priority(value) {
    const v = String(value == null ? '' : value).trim().toLowerCase();
    return v && Object.prototype.hasOwnProperty.call(PRIORITY_KEYS, v)
      ? t(PRIORITY_KEYS[v]) : String(value == null ? '' : value);
  }

  // ── Painting the static chrome ─────────────────────────────────────────────
  // Four attributes, one per kind of string a static element can carry:
  //   data-i18n             the element's text
  //   data-i18n-title       its title (the tooltip)
  //   data-i18n-aria        its aria-label (the word a screen reader speaks)
  //   data-i18n-placeholder its placeholder (form fields)
  //
  // Text is written with textContent, never innerHTML: these strings come from a
  // data table that a future translator writes, and an innerHTML here would turn a
  // stray angle bracket in a translation into markup.
  //
  // `data-i18n-var-<name>="value"` supplies a {name} placeholder, so a string with
  // a slot in it — 'Mark Section {letter} completed' — is written in the table
  // once rather than six times, one per section. Any other data-i18n-var-* is read
  // the same way, so a second slot needs no code.
  function varsOf(el) {
    let vars = null;
    for (const a of el.attributes) {
      const m = /^data-i18n-var-(.+)$/.exec(a.name);
      if (m) { (vars || (vars = {}))[m[1]] = a.value; }
    }
    return vars;
  }
  function applyStatic(root) {
    const scope = root || document;
    const paint = (sel, keyOf, set) => {
      scope.querySelectorAll(sel).forEach(el => {
        const key = keyOf(el);
        if (typeof lookup(key) !== 'string') return;   // the markup's own text stands
        set(el, t(key, varsOf(el)));
      });
    };
    paint('[data-i18n]',             el => el.dataset.i18n,             (el, s) => { el.textContent = s; });
    paint('[data-i18n-title]',       el => el.dataset.i18nTitle,        (el, s) => { el.title = s; });
    paint('[data-i18n-aria]',        el => el.dataset.i18nAria,         (el, s) => { el.setAttribute('aria-label', s); });
    paint('[data-i18n-placeholder]', el => el.dataset.i18nPlaceholder,  (el, s) => { el.setAttribute('placeholder', s); });
  }

  // ── Choosing a language ─────────────────────────────────────────────────────
  //
  // `dir` is set on the document ONLY for a language that actually has a table. Neither
  // language here is right-to-left, so nothing in this app turns the guard on today —
  // and it stays because the alternative is a rule that mirrors the whole page for a
  // language that has no words to put in it. English words laid out right-to-left is not
  // a half-translation, it is a broken screen, and Urdu is exactly where that would have
  // happened had the entry not been withdrawn. A language with no table still REMEMBERS
  // the choice and still sets `lang`, so the preference is already stored for the day a
  // table arrives.
  function ready(code) {
    return !!TABLES[code] && Object.keys(TABLES[code]).length > 0;
  }

  function lang() { return _lang; }

  // 'ur-PK' → 'ur', 'EN' → 'en' — a stored tag is normalised to the primary subtag,
  // because localStorage is a place a human can hand-edit and the rest of the app should
  // not have to care whether someone typed `ur-PK`.
  function _normalise(code) {
    return String(code || '').trim().toLowerCase().split(/[-_]/)[0];
  }

  // …and then reconciled with what this file actually knows. A normalised tag with no
  // LANGS entry reads as English rather than as a table that does not exist.
  function _langOf(code) {
    const want = _normalise(code);
    return LANGS.some(l => l.code === want) ? want : 'en';
  }

  function setLang(code) {
    const want = _normalise(code);
    // An unknown code is REFUSED rather than quietly turned into English: the only caller
    // is a <select> whose options are built from LANGS, so an unknown one means a bug, and
    // a silent fallback would hide a broken picker behind a working-looking page.
    if (!LANGS.some(l => l.code === want)) return false;
    _lang = want;
    try { localStorage.setItem(LANG_KEY, _lang); } catch (e) { /* private mode */ }
    paintLangAttrs();
    applyStatic();
    return true;
  }

  function paintLangAttrs() {
    if (typeof document === 'undefined' || !document.documentElement) return;
    const meta = LANGS.filter(l => l.code === _lang)[0] || LANGS[0];
    document.documentElement.lang = _lang;
    // Only a READY language gets to change the reading direction — see the note above.
    if (ready(_lang)) document.documentElement.dir = meta.dir;
  }

  // Read the stored choice before anything paints, so a returning reader never sees the
  // page in English and then watch it change. Called by app.js's load handler, and safe
  // to call with no storage and no DOM at all.
  function init() {
    let stored = '';
    try { stored = localStorage.getItem(LANG_KEY) || ''; } catch (e) { stored = ''; }
    _lang = _langOf(stored);
    paintLangAttrs();
  }

  window.I18N = {
    t: t, status: status, priority: priority, applyStatic: applyStatic,
    STRINGS: STRINGS, STATUS_KEYS: STATUS_KEYS, PRIORITY_KEYS: PRIORITY_KEYS,
    LANGS: LANGS, TABLES: TABLES, init: init, setLang: setLang, lang: lang,
  };
  // The short alias every call site uses. Exposed separately so app.js can read
  // `window.t` without going through the namespace on every call.
  window.t = t;
})();
