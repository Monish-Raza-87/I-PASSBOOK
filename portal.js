// The customer portal — its markup, its styles' partner, and its one entry point.
//
// Extracted from customer.html so that the SAME portal can be mounted in two places:
// the standalone page (kept, because every invitation already emailed points at it)
// and index.html's customer mode, where a customer signs in at the app's own address
// and stays there.
//
// It is an IIFE on purpose. app.js is a classic script in the same global scope, and
// the two files both define helpers with the same short names. Wrapping this one is
// what lets them share a document without either one silently overwriting the other.
(function () {
  'use strict';

  // Injected, not written twice. The markup lives here and nowhere else, so the
  // standalone page and the app's customer mode can never drift.
  var PORTAL_HTML = String.raw`
<header class="bar">
  <div class="wrap bar-in">
    <a class="brand" href="./">
      <img src="assets/icon-mark-silver.png" alt="">
      <b>Indrones</b><span>I-PASSBOOK</span>
    </a>
    <nav class="portal-nav" id="portal-nav" aria-label="Customer space sections" hidden>
      <div class="portal-nav-drop" id="support-nav">
        <button type="button" data-nav-group="support" aria-haspopup="true" aria-expanded="false">Support</button>
        <div class="portal-drop" id="support-menu">
          <button type="button" data-route="support/new">Report new issue</button>
          <button type="button" data-route="chat">Chat with support</button>
          <button type="button" data-route="support/history">Support history</button>
        </div>
      </div>
      <div class="portal-nav-drop" id="library-nav">
        <button type="button" data-nav-group="library" aria-haspopup="true" aria-expanded="false">Library</button>
        <div class="portal-drop" id="library-menu">
          <button type="button" data-route="library" data-model="SIGMA25G">SIGMA25G</button>
          <button type="button" data-route="library" data-model="SIGMA 100">SIGMA 100</button>
          <button type="button" data-route="library" data-model="SIGMA 25 PRO">SIGMA 25 PRO</button>
        <button type="button" data-route="library" data-model="TRAINING VIDEOS">Training videos</button>
        <button type="button" data-route="library" data-model="OTHER SOP">Other SOP</button>
      </div>
      </div>
      <button type="button" data-route="compliance">Compliance</button>
      <div class="portal-nav-drop" id="mandates-nav">
        <button type="button" data-nav-group="mandates" aria-haspopup="true" aria-expanded="false">Mandates</button>
        <div class="portal-drop" id="mandates-menu">
          <button type="button" data-route="mandates/sb">Service bulletins</button>
          <button type="button" data-route="mandates/ack">Acknowledgement</button>
        </div>
      </div>
      <button type="button" data-route="offer">What we offer</button>
    </nav>
    <span class="bar-spacer"></span>
    <div class="company-menu-wrap">
      <button type="button" class="who" id="header-who" hidden aria-haspopup="menu" aria-expanded="false"></button>
      <div class="company-menu" id="company-menu" hidden role="menu">
        <button type="button" data-detail="company" role="menuitem">Company details</button>
        <button type="button" data-detail="photo" role="menuitem">Profile photo</button>
        <button type="button" data-detail="users" role="menuitem">Approved users</button>
        <button type="button" data-detail="fleet" role="menuitem">Fleet</button>
        <button type="button" class="js-signout menu-signout" id="signout" role="menuitem" hidden>Sign out</button>
      </div>
    </div>
    <a class="btn js-signin" id="header-signin" href="#signin">Sign in</a>
  </div>
</header>

<main>

  <div class="home-hero-band" id="top">
  <section class="hero wrap home-hero">
    <div class="home-hero-copy">
      <p class="home-context" id="home-context"></p>
      <h1 class="home-title"><span class="home-title-line">THIS IS</span> <span class="home-title-line home-title-accent">I-PASSBOOK</span></h1>
      <p class="home-statement home-statement-dynamic">EVERYTHING RELATED TO YOUR AFTERSALES JOURNEY WITH INDRONES, ALL IN ONE PLACE</p>
      <ul class="home-capabilities" aria-label="What you can do in I-PASSBOOK">
        <li>Raise a support request</li>
        <li>Track support history</li>
        <li>Access operation documents for your drone</li>
        <li>Dedicated training videos</li>
        <li>Your fleet information and much more</li>
      </ul>
      <p class="home-coda">This is <b>I-PASSBOOK</b>; Support <mark>Simplified</mark>. Support <mark>Centralised</mark>. Support <mark>Intelligentized</mark>.</p>
      <div class="btn-row" hidden>
        <a class="btn btn-primary" id="raise" href="#" target="_blank" rel="noopener">Report a problem</a>
        <a class="btn" id="hero-cta" href="#access">Sign in to your reports</a>
      </div>
    </div>
    <a class="home-scroll" href="#products" aria-label="Scroll to explore">
      <span>Scroll to explore</span>
      <svg width="13" height="26" viewBox="0 0 13 26" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 1v22M1.5 17.5 6.5 23l5-5.5"/></svg>
    </a>
  </section>
  </div>

  <!-- ── THE PORTAL ───────────────────────────────────────────────────────────
       The signed-in landing, and the shape the owner described on 2026-10-22: big
       interactive tiles for the major activities, each opening one panel below.

       Hidden until a session is proved, and every panel in it is painted fresh on
       every load. It is the only part of this page that holds anything private: one
       customer's own tickets, profile and aircraft, narrowed server-side to their
       company. Nothing here is ever read back out of storage — see the note on
       PORTAL in the script. -->
  <section id="portal" class="wrap" hidden>
    <h1 id="portal-title">Your space</h1>
    <p class="lede" id="portal-sub"></p>

    <div class="tiles" id="portal-tiles">
      <button type="button" class="tile" data-panel="report">
        <span class="tile-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M12 6v12M6 12h12"/><circle cx="12" cy="12" r="9"/></svg></span>
        <span class="tile-name">Customer support form</span>
        <span class="tile-desc">Report a fault or tell us how the service felt. Both reach the service desk directly, and every report gets an IR number.</span>
        <span class="tile-meta" id="tile-meta-report"></span>
      </button>

      <button type="button" class="tile" data-panel="library">
        <span class="tile-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 5.5h6a2 2 0 0 1 2 2V19a2 2 0 0 0-2-2H4z"/><path d="M20 5.5h-6a2 2 0 0 0-2 2V19a2 2 0 0 1 2-2h6z"/></svg></span>
        <span class="tile-name">Product library</span>
        <span class="tile-desc">Flight and user manuals, checklists, logbooks, training videos and the other documents your operations need.</span>
        <span class="tile-meta" id="tile-meta-library"></span>
      </button>

      <button type="button" class="tile" data-panel="history">
        <span class="tile-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></span>
        <span class="tile-name">Support history</span>
        <span class="tile-desc">Every request your company has raised with us, under one sign-in, for the life of your fleet.</span>
        <span class="tile-meta" id="tile-meta-history"></span>
      </button>

      <button type="button" class="tile" data-panel="details">
        <span class="tile-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/></svg></span>
        <span class="tile-name">Company profile</span>
        <span class="tile-desc">The addresses we ship to, the people we call, and the aircraft we hold a UIN certificate for.</span>
        <span class="tile-meta" id="tile-meta-details"></span>
      </button>

      <button type="button" class="tile" data-panel="contact">
        <span class="tile-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 5.5h16v11H9l-5 4z"/></svg></span>
        <span class="tile-name">Business enquiry</span>
        <span class="tile-desc">A new platform, a service contract, or something you have in mind that no one has built yet — talk it through with us.</span>
        <span class="tile-meta" id="tile-meta-contact"></span>
      </button>
    </div>

    <!-- ── REPORT ───────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-report" hidden>
      <div class="panel-head"><h2>Support &amp; feedback</h2></div>
      <p class="sub">Two doors, one desk. Raise an issue when something needs fixing, or tell us how
      the service felt. Both reach Customer Relations directly.</p>
      <div class="form-doors">
        <div class="form-door">
          <span class="form-door-kicker">Something needs fixing</span>
          <h3>Customer support form</h3>
          <p>If you want to report an issue, require support, or need any assistance with our
          product(s), reach out to us through this Customer Support Form. Click the
          <b>RAISE AN IR</b> button below, and make sure you attach sufficient evidence so we can
          understand it better.</p>
          <a class="btn btn-primary" id="raise-p" href="#" target="_blank" rel="noopener">Raise an IR</a>
        </div>
        <div class="form-door">
          <span class="form-door-kicker">How did we do</span>
          <h3>Feedback form</h3>
          <p>Tell us what worked, what dragged and what you would change. It goes straight to
          Customer Relations, and from there to the correct team at Indrones who can do justice to
          your feedback. Click the <b>GIVE FEEDBACK</b> button below &mdash; thank you.</p>
          <a class="btn" id="feedback-p" href="#" target="_blank" rel="noopener" aria-disabled="true">Give feedback</a>
        </div>
      </div>
    </section>

    <!-- ── SUPPORT ────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-support" hidden>
      <div class="panel-head"><h2>Support</h2></div>
      <p class="sub">Raise a new issue, chat with the after-sales team, or follow the tickets your company has already reported.</p>
      <div class="route-cards">
        <button type="button" class="route-card" data-route="chat"><b>Chat with support</b><span>Talk to Indrones after-sales in real time. Label an IR to file the chat and its files into that IR.</span></button>
        <button type="button" class="route-card" data-route="support/new"><b>Report new issue</b><span>Open the customer support form and get an IR number.</span></button>
        <button type="button" class="route-card" data-route="support/history"><b>Support history</b><span>Every IR your company has raised with us.</span></button>
      </div>
    </section>

    <!-- ── COMPLIANCE ─────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-compliance" hidden>
      <div class="panel-head"><h2>Compliance</h2></div>
      <p class="sub">Your aircraft registration and regulatory documents.</p>
      <div class="route-cards">
        <article class="route-card"><b>UIN certificates</b><span>Registration and certificate documents for the aircraft in your fleet.</span></article>
        <article class="route-card"><b>eGCA signup SOP</b><span>Step-by-step help for signing up on the eGCA portal.</span></article>
        <article class="route-card"><b>Certificate of Conformity</b><span>Issued per UAS for type-certified models.</span></article>
      </div>
    <div id="compliance-docs"></div>
    </section>

    <!-- ── USER ACCESS ────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-users" hidden>
      <div class="panel-head"><h2>User access</h2></div>
      <p class="sub">Approved users for your company. The official contact email is the permanent admin identity and cannot be removed here.</p>
      <div id="portal-users-body"><p class="detail-empty">User access management will appear here after the customer-management backend is connected.</p></div>
    </section>

    <!-- ── MANDATES ───────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-mandates" hidden>
      <div class="panel-head"><h2>Mandates</h2></div>
      <p class="sub">Service bulletins and delivery acknowledgements for your fleet.</p>
      <div class="route-cards">
        <article class="route-card" id="mandate-sb"><b>Service bulletins</b><span>Published bulletins for each UAS model. Email alerts are controlled by the service desk.</span></article>
        <article class="route-card" id="mandate-ack"><b>Acknowledgement</b><span>Signed delivery acknowledgement documents for your aircraft.</span></article>
      </div>
    <div id="mandates-docs"></div>
    </section>

    <!-- ── WHAT WE OFFER ──────────────────────────────────────────────────── -->
    <section class="panel" id="panel-offer" hidden>
      <div class="panel-head"><h2>What we offer</h2></div>
      <p class="sub">The platforms and software behind Indrones' on-demand geospatial intelligence.</p>
      <div class="offer-hero">
        <a class="offer-feature" href="https://indrones.com/#platforms" target="_blank" rel="noopener noreferrer">
          <span class="offer-kicker">Hardware platforms</span>
          <h3>Eigenspace</h3>
          <p>Multi-rotor, fixed-wing and hybrid VTOL aircraft, engineered for the field.</p>
          <ul class="offer-tags"><li>SIGMA25G</li><li>SIGMA 25 PRO</li><li>SIGMA 100</li></ul>
          <span class="offer-link">Explore on indrones.com &#8599;</span>
        </a>
        <a class="offer-feature" href="https://indrones.com/#software" target="_blank" rel="noopener noreferrer">
          <span class="offer-kicker">Software platforms</span>
          <h3>EIGEN OS</h3>
          <p>Incharge, Inflight.live, Inspect and Apogee &mdash; the stack behind the flight and the data.</p>
          <ul class="offer-tags"><li>INCHARGE</li><li>INFLIGHT</li><li>INSPECT</li><li>APOGEE</li></ul>
          <span class="offer-link">Explore on indrones.com &#8599;</span>
        </a>
      </div>
      <div class="offer-groups">
        <div class="offer-group">
          <h3>Drones</h3>
          <ul><li>SIGMA25G</li><li>SIGMA 25 PRO</li><li>SIGMA 100</li></ul>
        </div>
        <div class="offer-group">
          <h3>Softwares</h3>
          <ul><li>INCHARGE</li><li>INFLIGHT</li><li>INSPECT</li><li>APOGEE</li></ul>
        </div>
        <div class="offer-group">
          <h3>Accessories</h3>
          <ul><li>BATTERY</li><li>PROPELLERS</li><li>CAMERAS</li><li>CHARGERS</li></ul>
        </div>
        <div class="offer-group">
          <h3>Services</h3>
          <ul><li>Service, maintenance and training</li><li>Spares and replacements</li></ul>
          <button type="button" class="offer-action" data-route="support/new">Reach the service desk</button>
        </div>
      </div>
    </section>
    <!-- ── LIBRARY ──────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-library" hidden>
      <div class="panel-head"><h2>Product library</h2><span class="lib-n" id="lib-count"></span></div>
      <p class="sub">Manuals and documents by platform, then the full training curriculum &mdash; from
      unboxing to geotagging. Every item is a link the service desk keeps current.</p>
      <div id="lib-body"></div>
    </section>

    <!-- ── FLEET ──────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-fleet" hidden>
      <div class="panel-head"><h2>Fleet</h2><span class="lib-n" id="fleet-panel-count"></span></div>
      <p class="sub">The aircraft registered against your company. The UIN is the registration number the aircraft flies under; the certificate is its DGCA document.</p>
      <div class="fleet-grid" id="fleet-panel-list"></div>
      <p class="detail-empty" id="fleet-panel-empty" hidden>No aircraft is registered against your company yet. The service desk adds it from the serial numbers on your tickets.</p>
    </section>

    <!-- ── ANNOUNCEMENTS ─────────────────────────────────────────────────── -->
    <section class="panel" id="panel-announcements" hidden>
      <div class="panel-head"><h2>Announcements</h2></div>
      <p class="sub">Service bulletins are grouped by UAS model. Open a model to read what has been published for your fleet.</p>
      <div class="ann-models" id="ann-models"></div>
    </section>
    <!-- ── DETAILS ──────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-details" hidden>
      <div class="panel-head"><h2>Company profile</h2></div>
      <p class="sub" id="company-name"></p>
      <div class="detail-block" id="detail-company-info">
        <h3>Company details</h3>
        <div class="report-grid two">
          <div class="field"><label for="co-name">Company name</label><input id="co-name" class="form-input"></div>
          <div class="field"><label for="co-gst">GST number</label><input id="co-gst" class="form-input"></div>
          <div class="field"><label for="co-egca">eGCA ID</label><input id="co-egca" class="form-input"></div>
          <div class="field"><label for="co-phone">Official contact number</label><input id="co-phone" class="form-input" type="tel"></div>
          <div class="field"><label for="co-email">Official email ID</label><input id="co-email" class="form-input" type="email"></div>
        </div>
        <div class="field"><label for="co-reg-address">Registered address</label><textarea id="co-reg-address"></textarea></div>
        <div class="detail-block" id="detail-add-addresses">
          <h3>Additional addresses</h3>
          <div id="add-addr-rows"></div>
          <p class="detail-empty" id="add-addr-empty" hidden>No additional address. Add one only if we should ship there.</p>
          <button type="button" class="btn" id="add-addr-add">Add additional address</button>
        </div>
        <div class="detail-block" id="detail-users">
          <h3>Approved users</h3>
          <div id="cont-rows"></div>
          <p class="detail-empty" id="cont-empty" hidden>No contact on file yet. Add the person we should call.</p>
          <button type="button" class="btn" id="cont-add">Add a person</button>
        </div>
        <p class="detail-note">Keep these right and we will never have to ask you twice &mdash; not at a dispatch, and not in the middle of a breakdown. Only your own company can see this page.</p>
        <div class="panel-actions">
          <button type="button" class="btn btn-primary" id="profile-save">Save details</button>
          <span class="msg" id="profile-msg" aria-live="polite"></span>
        </div>
      </div>
    </section>


    <!-- ── CONTACT ──────────────────────────────────────────────────────────── -->
    <section class="panel" id="panel-contact" hidden>
      <div class="panel-head"><h2>Business enquiry</h2></div>
      <p class="sub">A payload that does not exist yet, a fleet that needs to fly further, a service
      contract, or simply a question you have been carrying for a while — tell us, and we will give
      you a straight answer from the people who build and fly these machines.</p>
      <div class="panel-actions">
        <a class="btn btn-primary" id="contact-call" href="tel:+919594160160">Call the desk</a>
        <a class="btn" id="contact-wa" href="https://wa.me/918655366232" target="_blank" rel="noopener">WhatsApp us</a>
        <a class="btn" href="https://indrones.com/" target="_blank" rel="noopener">indrones.com</a>
        <a class="btn" href="https://indrones.com/videos/" target="_blank" rel="noopener">Watch our drones</a>
      </div>
      <div class="cr-card" id="cr-card" hidden></div>
      <p class="card-note" style="margin-top:14px">Your Customer Relations contact is for anything
      about a live ticket. For a new requirement, the desk line above is the faster door.</p>
    </section>

    <!-- ── IR HISTORY ──────────────────────────────────────────────────────────
         This is '#reports', unchanged, now the panel behind the IR History tile. The id
         and the markup inside it are exactly what they were: the ticket list, the empty
         state and the single-ticket view are all the same code paths as before. -->
    <section id="reports" class="panel" hidden>
    <div class="reports-head">
      <h2>Support history</h2>
      <span class="bar-spacer"></span>
      <button type="button" class="btn" id="reports-refresh" title="Load the latest reports">Refresh</button>
    </div>
    <p class="sub" id="reports-sub"></p>

    <div id="reports-list">
      <ul class="tickets" id="ticket-list"></ul>

      <div class="aside" id="reports-empty" hidden>
        <h3>No requests are showing for your account</h3>
        <p>Every request raised under <b id="empty-company"></b> should be listed here. If
        you have raised one and it is missing, tell the service desk — the company name
        typed into the form has to match the one we hold on your account, and we will put
        that right straight away.</p>
        <a class="btn btn-primary" id="raise-3" href="#" target="_blank" rel="noopener">Report a problem</a>
      </div>
    </div>

    <div id="report-one" hidden>
      <button type="button" class="btn" id="back-to-list">&#8592; All reports</button>
      <div id="one-body"></div>
    </div>
    </section>
  </section>

  <section id="access" class="wrap">
    <div class="split">
      <div>
        <h2>How access works</h2>
        <p class="sub">This space is for customers who have bought from us. There is no public
        sign-up — an account is created for you when your aircraft is handed over, so that the
        record you see is only ever your own.</p>
        <ol class="steps">
          <li><b>We onboard you</b><span>When your order is delivered, we set you up in the portal and send an invitation to your official email address.</span></li>
          <li><b>You sign in with a code</b><span>On your own space, enter your email address and press Continue. We email you a 6-digit code; enter it and you are in. There is no password to remember.</span></li>
          <li><b>You use it from then on</b><span>Every request, every report, every dispatch note for your fleet — under one sign-in, for the life of the aircraft.</span></li>
        </ol>
      </div>
      <div class="aside">
        <!-- Two states, and only one is ever shown. A customer who is already signed in must
             not be offered "Sign in" again — it is the one thing on this page that reads as a
             contradiction, and it is below the fold on a phone, where the header has already
             dropped the account name for room. -->
        <div class="aside-block" id="access-visitor">
          <h3>Already have an account?</h3>
          <p>Sign in with your email address. We will send you a code that stays good for 8
          hours, so you do not have to remember a password every morning.</p>
          <a class="btn btn-primary js-signin" href="#signin">Sign in</a>
          <p>Not onboarded yet? Raise a request below and the service desk will set you up.</p>
        </div>
        <div class="aside-block" id="access-member" hidden>
          <h3>You are signed in</h3>
          <p>Showing the reports for <b id="access-member-who"></b>. If this is not you, sign out
          before you leave the device.</p>
          <button type="button" class="btn js-signout">Sign out</button>
        </div>
      </div>
    </div>
  </section>

  <section id="products" class="wrap">
    <div class="section-head">
      <div>
        <h2>Our products</h2>
        <p class="sub">The platforms we offer, and what each one carries.</p>
      </div>
      <div class="carousel-controls">
        <button type="button" class="carousel-btn" data-carousel-prev aria-label="Previous product">&#8592;</button>
        <button type="button" class="carousel-btn" data-carousel-next aria-label="Next product">&#8594;</button>
      </div>
    </div>
    <div class="carousel product-carousel" data-carousel aria-roledescription="carousel" aria-label="Our products">
      <div class="carousel-track" data-carousel-track>


      <article class="card">
        <span class="chip">DGCA Type Certified</span>
        <div>
          <h3>SIGMA25G</h3>
          <p class="tag">Survey-grade platform. Carry more, reach further, operate anywhere.</p>
        </div>
        <dl class="specs">
          <div class="spec"><dt>Max flight time</dt><dd>29 min 37 s</dd></div>
          <div class="spec"><dt>Mapping accuracy</dt><dd>±5 cm</dd></div>
          <div class="spec"><dt>Control range</dt><dd>2 km</dd></div>
          <div class="spec"><dt>Protection</dt><dd>IP53</dd></div>
          <div class="spec"><dt>Payload modes</dt><dd>6 configurations</dd></div>
          <div class="spec"><dt>Payload swap</dt><dd>Under 2 min</dd></div>
        </dl>
        <ul class="payloads">
          <li>Multispectral 5-band NDVI</li>
          <li>RGB survey 20 / 24 MP</li>
          <li>Training weight</li>
        </ul>
      </article>

      <article class="card">
        <span class="chip pending">Certification underway</span>
        <div>
          <h3>SIGMA 25 PRO</h3>
          <p class="tag">Advanced multi-payload survey and surveillance platform. Two mission sets, one airframe.</p>
        </div>
        <dl class="specs">
          <div class="spec"><dt>Max flight time</dt><dd>50 min</dd></div>
          <div class="spec"><dt>Mapping accuracy</dt><dd>±3 cm</dd></div>
          <div class="spec"><dt>Control range</dt><dd>4 km</dd></div>
          <div class="spec"><dt>Protection</dt><dd>IP53</dd></div>
          <div class="spec"><dt>Payload modes</dt><dd>4 configurations</dd></div>
          <div class="spec"><dt>Operation</dt><dd>Day and night</dd></div>
        </dl>
        <ul class="payloads">
          <li>RGB zoom up to 10×</li>
          <li>Multispectral 5-band</li>
          <li>Radiometric thermal</li>
          <li>RGB survey</li>
          <li>Training weight</li>
        </ul>
      </article>

      <article class="card">
        <span class="chip">DGCA Type Certified</span>
        <div>
          <h3>SIGMA100</h3>
          <p class="tag">Enterprise-grade platform tailored for missions. One of the few DGCA Type-Certified LiDAR drones in India.</p>
        </div>
        <dl class="specs">
          <div class="spec"><dt>Max flight time</dt><dd>75 min</dd></div>
          <div class="spec"><dt>Max take-off weight</dt><dd>8 kg</dd></div>
          <div class="spec"><dt>Protection</dt><dd>IP53</dd></div>
          <div class="spec"><dt>Payload modes</dt><dd>8 configurations</dd></div>
          <div class="spec"><dt>Payload swap</dt><dd>Under 2 min</dd></div>
          <div class="spec"><dt>Operation</dt><dd>Day and night</dd></div>
        </dl>
        <ul class="payloads">
          <li>LiDAR point cloud</li>
          <li>Radiometric thermal</li>
          <li>RGB surveillance 30× zoom</li>
          <li>Oblique penta 3D</li>
          <li>Multispectral 5-band</li>
          <li>RGB survey</li>
          <li>Speaker</li>
          <li>Training weight</li>
        </ul>
      </article>

      </div>
    </div>
  </section>

  <section id="support" class="wrap">
    <div class="section-head">
      <div>
        <h2>What happens when you raise a request</h2>
        <p class="sub">Every request gets an IR number the moment it reaches us, and it is worked
        through the same ten stages every time. You can watch it move.</p>
      </div>
      <div class="carousel-controls" data-carousel-controls>
        <button type="button" class="carousel-btn" data-carousel-prev aria-label="Previous stages">&#8592;</button>
        <button type="button" class="carousel-btn" data-carousel-next aria-label="Next stages">&#8594;</button>
      </div>
    </div>
    <div class="carousel" data-carousel aria-roledescription="carousel" aria-label="The ten service stages">
      <div class="carousel-track" data-carousel-track>
        <article class="stage-card">
          <span class="stage-num">01</span>
          <h3>Open</h3>
          <p>Your report has reached the service desk and is waiting to be taken up.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">02</span>
          <h3>Inward</h3>
          <p>The aircraft or component is on its way to us, and we log it in when it arrives.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">03</span>
          <h3>Inspection</h3>
          <p>We look over the unit and record its condition as received.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">04</span>
          <h3>Investigation</h3>
          <p>Our engineers find the cause and write up what they found.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">05</span>
          <h3>Production</h3>
          <p>The repair or replacement is carried out.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">06</span>
          <h3>Quality Test</h3>
          <p>The work is tested before it leaves us.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">07</span>
          <h3>PDI / Dispatch</h3>
          <p>Final checks, packing, and the dispatch note to you.</p>
        </article>
        <article class="stage-card">
          <span class="stage-num">08</span>
          <h3>Delivered</h3>
          <p>It is back with you. The request is closed.</p>
        </article>
        <article class="stage-card stage-exception">
          <span class="stage-num">09</span>
          <h3>On Hold</h3>
          <p>Work is paused &mdash; usually waiting on a part or on your approval.</p>
          <span class="stage-tag">Not a step in the sequence</span>
        </article>
        <article class="stage-card stage-exception">
          <span class="stage-num">10</span>
          <h3>Remote Support</h3>
          <p>We are helping you without the unit coming in.</p>
          <span class="stage-tag">Not a step in the sequence</span>
        </article>
      </div>
    </div>
    <p class="card-note">The first eight are the sequence every request follows. <b>On Hold</b> and
    <b>Remote Support</b> are the two that sit outside it.</p>
  </section>

  <section id="reach" class="wrap">
    <div class="section-head">
      <div>
        <h2>Reach the service desk</h2>
        <p class="sub">Use the form that matches what you need. Both go straight to the desk, and
        both give you a record you can point back to.</p>
      </div>
      <div class="carousel-controls" data-carousel-controls>
        <button type="button" class="carousel-btn" data-carousel-prev aria-label="Previous contact options">&#8592;</button>
        <button type="button" class="carousel-btn" data-carousel-next aria-label="Next contact options">&#8594;</button>
      </div>
    </div>
    <div class="carousel" data-carousel aria-roledescription="carousel" aria-label="Ways to reach the service desk">
      <div class="carousel-track" data-carousel-track>
        <article class="reach-card">
          <span class="reach-kicker">Raise it</span>
          <h3>Report a problem</h3>
          <p>Tell us what went wrong and attach what you have. It becomes an IR you can track.</p>
          <a class="btn btn-primary" id="raise-2" href="#" target="_blank" rel="noopener">Report a problem</a>
        </article>
        <article class="reach-card">
          <span class="reach-kicker">Tell us</span>
          <h3>Give feedback</h3>
          <p>How did the service feel, good or bad? It goes to the same desk that handles your case.</p>
          <a class="btn" id="feedback" href="#" target="_blank" rel="noopener" aria-disabled="true">Give feedback</a>
        </article>
        <article class="reach-card">
          <span class="reach-kicker">Call</span>
          <h3>Phone</h3>
          <p>For something urgent, call the service desk directly.</p>
          <a class="reach-contact" href="tel:+918655366232">+91 86553 66232</a>
        </article>
        <article class="reach-card">
          <span class="reach-kicker">Write</span>
          <h3>Email</h3>
          <p>Send the details and we will open a request against your company.</p>
          <a class="reach-contact" href="mailto:customer.relations@indrones.com">customer.relations@indrones.com</a>
        </article>
      </div>
    </div>
    <p class="card-note">The form is made with Google Forms. If this device is not already signed in
    to a Google account, Google will ask you to sign in first &mdash; that is Google asking,
    not Indrones.</p>
  </section>

</main>

<footer class="foot wrap">
  <div class="row">
    <span>Indrones I-PASSBOOK</span>
    <a href="#library" data-open-panel="library">Products</a>
    <a href="#contact" data-open-panel="contact">Support</a>
    <a href="./faq.html">Help &amp; FAQ</a>
    <a href="https://indrones.com/" target="_blank" rel="noopener">indrones.com</a>
  </div>
  <div class="foot-warranty" id="warranty-links" hidden></div>
</footer>

<!-- ── THE SIGN-IN SHEET ───────────────────────────────────────────────────────
     ONE door, two steps: an email address, then the 6-digit code we mail to it.

     There used to be a second door here — a first-time / forgotten-password path
     that asked the visitor to choose a password. It is gone, and its removal is
     the fix rather than a simplification: a customer account has no password at
     all, so the app no longer issues one, and a screen offering to set one sent a
     newly invited customer down a road the backend had already closed.

     What is here is the app OWN actions — the same login call the customer door on
     index.html uses — so this page adds no auth machinery and stores nothing but
     the session it is given. -->
<div class="sheet" id="signin" hidden>
  <div class="sheet-card" role="dialog" aria-modal="true" aria-labelledby="signin-title">
    <button type="button" class="sheet-x" id="signin-close" aria-label="Close">&#10005;</button>

    <h2 id="signin-title">LOG IN TO I-PASSBOOK</h2>
    <p class="msg" id="signin-msg" aria-live="polite"></p>

    <div class="field">
      <label for="signin-email">Your email address</label>
      <input id="signin-email" type="email" inputmode="email" autocomplete="email"
             autocapitalize="off" spellcheck="false" placeholder="you@company.com">
    </div>

    <div class="field" id="code-field" hidden>
      <label for="signin-code">The 6-digit code we emailed you</label>
      <input id="signin-code" type="text" inputmode="numeric" autocomplete="one-time-code"
             maxlength="6" placeholder="000000">
    </div>

    <!-- Only while a code is outstanding. The button is the WHOLE resend feature: the
         backend re-mails the SAME code, so this adds a second chance, not a second code.
         It sits under the code field and starts disabled for 60 seconds, because that is
         the server's own gap; a button that fires into it would only produce a refusal. -->
    <div class="resend-row" id="resend-line" hidden>
      <button type="button" class="btn btn-resend" id="signin-resend" disabled>Resend code</button>
      <span class="resend-note" id="resend-note" aria-live="polite"></span>
    </div>

    <button type="button" class="btn btn-primary" id="signin-go">Continue</button>

    <p class="sheet-note" id="signin-note"></p>
    <p class="sheet-note">Looking for the service desk app? It is on the <a href="./index.html">same page as this one</a>, behind the Employee door.</p>
  </div>
</div>

<!-- Floating support chat: the IIRA entry point. The pill is the label on desktop;
     on a phone it collapses to the disc, with the same accessible name. -->
<button type="button" class="chat-fab" id="chat-fab" aria-label="Open IIRA, the I-PASSBOOK support assistant" aria-expanded="false">
  <span class="chat-fab-icon" aria-hidden="true">
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3.5 5h17v11.5H9.8L3.5 20.5z"/>
      <path d="M14.9 8.2l-1.6 4.1-4.1 1.6 1.6-4.1z" fill="currentColor" stroke="none"/>
    </svg>
  </span>
  <span class="chat-fab-label">Ask IIRA</span>
  <span class="chat-fab-dot" aria-hidden="true"></span>
</button>
<div class="chat-scrim" id="chat-scrim" hidden></div>
<section class="chat-panel" id="chat-panel" hidden aria-label="IIRA, the I-PASSBOOK support assistant">
  <div class="chat-head">
    <div class="chat-avatar" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3l1.7 5.1L19 10l-5.3 1.9L12 17l-1.7-5.1L5 10l5.3-1.9L12 3z"/>
        <path d="M18.5 15.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1z" fill="currentColor" stroke="none"/>
      </svg>
    </div>
    <div class="chat-id">
      <b>IIRA</b>
      <small><span class="chat-online" title="Online" aria-label="Online"></span>
        <span class="chat-full">Indrones Instant Response Assistant</span><span class="chat-short">Instant Response Assistant</span></small>
    </div>
    <button type="button" class="chat-tool chat-lang" id="chat-lang" aria-label="Switch chat language" title="Switch chat language">EN</button>
    <button type="button" class="chat-tool chat-speak" id="chat-speak" aria-pressed="false" aria-label="Speak questions" title="Speak questions">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M4 10v4h3l4 3V7L7 10H4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18 6a9 9 0 0 1 0 12"/>
      </svg>
    </button>
    <button type="button" class="chat-tool chat-expand" id="chat-expand" aria-pressed="false" aria-label="Expand chat" title="Expand chat">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 4H4v5"/><path d="M15 20h5v-5"/><path d="M4 4l6 6"/><path d="M20 20l-6-6"/>
      </svg>
    </button>
    <button type="button" class="chat-x" id="chat-x" aria-label="Close chat">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
    </button>
  </div>
  <div class="chat-progress" id="chat-progress" hidden>
    <span id="chat-progress-text"></span>
    <i aria-hidden="true"><b id="chat-progress-bar"></b></i>
  </div>
  <div class="chat-log" id="chat-log" aria-live="polite"></div>
  <div class="chat-choices" id="chat-choices"></div>
  <div class="chat-compose" id="chat-compose" hidden>
    <div class="chat-input-row">
      <button type="button" class="chat-mic" id="chat-mic" aria-label="Speak your answer" aria-pressed="false" title="Speak your answer">
        <svg class="chat-mic-icon" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/><path d="M8.5 21h7"/>
        </svg>
        <span class="chat-mic-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      </button>
      <textarea id="chat-input" rows="1" placeholder="Type your answer, or tap the mic" aria-label="Your answer"></textarea>
      <button type="button" class="chat-send" id="chat-send" aria-label="Send answer" title="Send">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>
      </button>
    </div>
    <p class="chat-compose-hint" id="chat-compose-hint">Type or tap the mic &middot; English / हिंदी</p>
  </div>
  <p class="chat-note" id="chat-note" aria-live="polite" hidden></p>
  <input type="file" id="chat-files" multiple accept="image/png,image/jpeg,image/webp,application/pdf,.bin,.log,.txt" hidden />
  <input type="file" id="chat-camera" accept="image/png,image/jpeg,image/webp" capture="environment" multiple hidden />
</section>
`;
  // ── The two form URLs, in ONE place each ───────────────────────────────────
  // Both are the SHARE link (`/d/e/…/viewform`), not the editor link, which opens
  // for nobody but its owner. They are set as hrefs here rather than written into
  // the markup so there is never a second copy to drift.
  //
  // The support form is the desk's existing intake — the same form the app's own
  // sign-in screen already links to, so a request raised here lands exactly where
  // every other one does. Nothing about it changes.
  const SUPPORT_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScKxygN_FWBo_pD-uc9g6y5fPx4Mc0BB7pyA8Vy2BPTXAkJlw/viewform';

  // ── IN-APP IR REPORTING ────────────────────────────────────────────────────
  // The model chooses the prefix; the customer types only the numeric body.
  const REPORT_MODELS = [
    { value: 'SIGMA25G',    label: 'SIGMA25G',    prefix: 'S25' },
    { value: 'SIGMA 25 PRO',label: 'SIGMA 25 PRO',prefix: 'S25P' },
    { value: 'SIGMA 100',   label: 'SIGMA 100',   prefix: 'S100-' },
    { value: 'SIGMA 75',    label: 'SIGMA 75',    prefix: 'S75' },
    // Less frequent platforms. Their serial formats are not the Sigma S-prefix
    // scheme, so the form asks for the full serial as printed on the aircraft
    // instead of inventing a prefix.
    { value: 'OTHER - RS2',    label: 'RS2 (accessory)',    prefix: '' },
    { value: 'OTHER - AGISOFT',label: 'AGISOFT (software)',prefix: '' },
    { value: 'OTHER - ACCESSORY', label: 'Other accessory / product', prefix: '' },
    { value: 'STRIVER',        label: 'STRIVER',        prefix: '' },
    { value: 'TALON',          label: 'TALON',          prefix: '' },
    { value: 'HECTOR',         label: 'HECTOR',         prefix: '' },
    { value: 'VECTOR',         label: 'VECTOR',         prefix: '' },
    { value: 'FUJIN',          label: 'FUJIN',          prefix: '' }
  ];

  function reportPrefixFor(model) {
    const hit = REPORT_MODELS.find(x => x.value === model);
    return hit ? hit.prefix : '';
  }
  function reportFreeSerial(model) {
    const hit = REPORT_MODELS.find(x => x.value === model);
    return !!hit && !hit.prefix;
  }
  // AGISOFT is software: no serial to ask for. RS2 is an accessory: it has its own
  // serial, but it is not an airframe and is not in the customer's fleet.
  function reportNoSerial(model) {
    return /AGISOFT/i.test(String(model || '')) || reportIsAccessory(model);
  }
  function reportIsRs2(model) {
    return /RS2/i.test(String(model || ''));
  }
  function reportIsAccessory(model) {
    return /OTHER\s*-\s*ACCESSORY|^ACCESSORY$/i.test(String(model || ''));
  }

  function readFileBase64(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const s = String(r.result || '');
        resolve(s.indexOf(',') >= 0 ? s.slice(s.indexOf(',') + 1) : '');
      };
      r.onerror = () => reject(new Error('Could not read ' + file.name + '.'));
      r.readAsDataURL(file);
    });
  }

  function openReportForm() {
    if (!token()) { showSignin('Sign in to raise an IR, then try again.'); return; }
    const old = document.getElementById('report-sheet');
    if (old) old.remove();
    const today = new Date().toISOString().slice(0, 10);
    // ?sample=1 is the owner's safe test door: the backend validates and emails the
    // report to the reporter, but creates no IR, folder, summary or registry entry.
    const SAMPLE = /[?&]sample=1(?:&|$)/.test(location.search);
    const modal = document.createElement('div');
    modal.className = 'sheet report-sheet';
    modal.id = 'report-sheet';
    modal.innerHTML = `
      <div class="sheet-card">
        <button type="button" class="sheet-x" id="report-x" aria-label="Close">&times;</button>
        <h2>Customer support form</h2>
        <p class="sheet-note">Your report gets an IR number as soon as it is received.</p>
        <p class="report-hint draft-note" id="rep-draft-note" hidden>
          Draft restored on this device. Re-attach any evidence files you had chosen.
          <button type="button" class="draft-clear" id="rep-draft-clear">Clear draft</button>
        </p>
        <form id="report-form" class="report-grid" novalidate>
          <div class="field" id="rep-company-wrap" hidden>
            <label for="rep-company">Which customer is this report for?</label>
            <input id="rep-company" list="rep-company-list" autocomplete="off"
                   placeholder="Start typing the company name">
            <datalist id="rep-company-list"></datalist>
            <p class="report-hint">The company the IR is raised under. Staff reports carry this; a customer's company comes from their sign-in.</p>
          </div>
          <div class="field" id="rep-fleet-wrap" hidden>
            <label for="rep-fleet">Your aircraft</label>
            <select id="rep-fleet">
              <option value="">Select your registered aircraft</option>
            </select>
            <p class="report-hint">Serial numbers registered to your company. Pick the aircraft you are reporting on.</p>
          </div>
          <div id="rep-manual-serial" class="report-grid">
            <div class="field">
              <label for="rep-model">Product or UAS model</label>
              <select id="rep-model" required>
                <option value="">Select the model</option>
                ${REPORT_MODELS.map(m => `<option value="${esc(m.value)}">${esc(m.label)}</option>`).join('')}
              </select>
            </div>
                      <div class="field" id="rep-serial-field">
              <label for="rep-suffix" id="rep-serial-label">UAS serial number</label>
              <div class="serial-wrap" id="rep-serial-prefixed">
                <span class="serial-fixed" id="rep-prefix">S-</span>
                <input id="rep-suffix" inputmode="numeric" pattern="[0-9]{1,3}" maxlength="3"
                       placeholder="001" autocomplete="off">
              </div>
              <input id="rep-serial-full" type="text" placeholder="Full UAS serial number"
                     autocomplete="off" hidden>
              <p class="report-hint" id="rep-serial-hint">The model fixes the prefix. Enter a number from 1 to 999; 000 is not valid.</p>
            </div>
            <div class="field" id="rep-accessory-wrap" hidden>
              <label for="rep-accessory">Accessory / product name</label>
              <input id="rep-accessory" type="text" placeholder="Battery, charger, bag, propeller…" autocomplete="off">
              <p class="report-hint">Name the item you are reporting. No serial number is needed.</p>
            </div>
          </div>

          <div class="report-grid two">
            <div class="field"><label for="rep-date">Date of incident</label><input id="rep-date" type="date" value="${today}"></div>
            <div class="field"><label for="rep-time">Time of incident</label><input id="rep-time" type="time"></div>
          </div>
          <div class="field"><label for="rep-type">Support required</label>
            <select id="rep-type">
              <option>A Crash Related Support</option>
              <option>Problems or Issues Without Crash</option>
              <option>Any Other Assistance</option>
              <option>Service/Maintenance (Under-Warranty)</option>
              <option>Service/Maintenance (Out Of Warranty)</option>
            </select>
          </div>
          <div class="field" id="rep-team-wrap" hidden>
            <label for="rep-team">Which team do you belong to?</label>
            <select id="rep-team">
              <option value="">Select your team</option>
              <option>QC/Testing Team</option>
              <option>R&amp;D Team</option>
              <option>Operations Team</option>
            </select>
          </div>
          <div class="field"><label for="rep-desc">Describe the problem</label>
            <textarea id="rep-desc" required placeholder="What happened, and what should we look at?"></textarea>
          </div>
          <div class="field"><label for="rep-loc">Incident location and weather</label>
            <textarea id="rep-loc" placeholder="Where did it happen? What were the conditions?"></textarea>
          </div>
          <div class="report-grid two">
            <div class="field"><label for="rep-phone">Contact phone</label><input id="rep-phone" type="tel" autocomplete="tel"></div>
            <div class="field"><label for="rep-spoc">Contact name</label><input id="rep-spoc" autocomplete="name"></div>
          </div>
          <div class="field">
            <label for="rep-courier">Courier tracking ID or courier contact (optional)</label>
            <input id="rep-courier" placeholder="Only if we should track your courier">
          </div>
                    <div class="field">
            <label for="rep-files">Evidence files</label>
            <input id="rep-files" type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf,.bin,.log,.txt">
            <div class="evidence-camera">
              <label class="btn" for="rep-camera">Take a photo</label>
              <input id="rep-camera" type="file" accept="image/png,image/jpeg,image/webp" capture="environment" multiple hidden>
            </div>
            <p class="report-hint">Attach photos, PDFs or logs &mdash; you can add more than one (up to 50 MB each). Remove any file before submitting if you picked the wrong one.</p>
            <div id="rep-evidence-list" class="evidence-list" aria-live="polite"></div>
          </div>

          <p class="report-hint" id="rep-sample-note" hidden>Sample mode &mdash; this emails the
          report to you and creates no IR.</p>
          <p class="msg" id="rep-msg" aria-live="polite"></p>
          <button type="submit" class="btn btn-primary" id="rep-submit">Submit report</button>
        </form>
      </div>`;
    document.body.appendChild(modal);
    if (SAMPLE) document.getElementById('rep-sample-note').hidden = false;
    const employee = /@indrones\.com$/i.test((ME && ME.email) || '');
    if (employee) document.getElementById('rep-team-wrap').hidden = false;
    // A staff account has no company of its own, so the form asks which customer the
    // report belongs to. The names come from the IR grid this session can already
    // read; the field stays a free text input (with the list as help), because a
    // brand-new customer has no ticket yet and must not be unfilable.
    const staff = !(ME && ME.customerOf);
    if (staff) {
      const wrap = document.getElementById('rep-company-wrap');
      const list = document.getElementById('rep-company-list');
      wrap.hidden = false;
      STAFF_COMPANIES.forEach(name => {
        const o = document.createElement('option');
        o.value = name;
        list.appendChild(o);
      });
    }
    const close = () => modal.remove();
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.getElementById('report-x').addEventListener('click', close);
    const modelEl = document.getElementById('rep-model');
    const prefixEl = document.getElementById('rep-prefix');
    const prefixedEl = document.getElementById('rep-serial-prefixed');
    const fullEl = document.getElementById('rep-serial-full');
    const serialHintEl = document.getElementById('rep-serial-hint');
    const serialFieldEl = document.getElementById('rep-serial-field');
    const serialLabelEl = document.getElementById('rep-serial-label');
    const accessoryWrap = document.getElementById('rep-accessory-wrap');
    const msgEl = document.getElementById('rep-msg');
    const MAX_EVIDENCE_BYTES = 50 * 1024 * 1024;
    const evidenceListEl = document.getElementById('rep-evidence-list');
    const staged = [];
    const humanSize = n => n >= 1024 * 1024
      ? (n / (1024 * 1024)).toFixed(1) + ' MB'
      : Math.max(1, Math.round(n / 1024)) + ' KB';
    const paintEvidence = () => {
      evidenceListEl.innerHTML = '';
      staged.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'evidence-item';
        const name = document.createElement('span');
        name.className = 'evidence-item-name';
        name.textContent = item.file.name;
        const size = document.createElement('span');
        size.className = 'evidence-item-size';
        size.textContent = humanSize(item.file.size);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'evidence-remove';
        remove.setAttribute('aria-label', 'Remove ' + item.file.name);
        remove.title = 'Remove ' + item.file.name;
        remove.textContent = '×';
        remove.addEventListener('click', () => { staged.splice(idx, 1); paintEvidence(); });
        row.appendChild(name); row.appendChild(size); row.appendChild(remove);
        evidenceListEl.appendChild(row);
      });
    };
    const stage = (input, fieldId) => {
      for (const file of Array.from(input.files || [])) {
        if (file.size > MAX_EVIDENCE_BYTES) {
          msgEl.className = 'msg err';
          msgEl.textContent = file.name + ' is larger than 50 MB.';
          continue;
        }
        staged.push({ file: file, fieldId: fieldId });
      }
      input.value = '';
      paintEvidence();
    };
    document.getElementById('rep-files').addEventListener('change', e => stage(e.target, 'evidenceFormN'));
    document.getElementById('rep-camera').addEventListener('change', e => stage(e.target, 'evidenceFormN'));

    // The company's own aircraft, when the profile carries them. The dropdown is the
    // primary path; the manual model + serial fields stay as the fallback for a fleet
    // the desk has not seeded yet, or a profile read that failed.
    const fleetWrap = document.getElementById('rep-fleet-wrap');
    const fleetEl = document.getElementById('rep-fleet');
    const manualWrap = document.getElementById('rep-manual-serial');
    const fleet = (ME && ME.customerOf && Array.isArray(PROFILE.fleet))
      ? PROFILE.fleet.filter(f => f && f.sn) : [];
    let fleetChoice = null;
    const showManualSerial = show => { manualWrap.hidden = !show; };
    if (fleet.length) {
      fleetWrap.hidden = false;
      fleet.forEach((f, i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = f.sn + (f.model ? ' · ' + f.model : '') + (f.uin ? ' · UIN ' + f.uin : '');
        fleetEl.appendChild(o);
      });
      const manualOpt = document.createElement('option');
      manualOpt.value = '__manual';
      manualOpt.textContent = 'Not listed / another product — choose the model';
      fleetEl.appendChild(manualOpt);
      showManualSerial(false);
      fleetEl.addEventListener('change', () => {
        msgEl.textContent = '';
        if (fleetEl.value === '__manual') {
          fleetChoice = null;
          showManualSerial(true);
        } else if (fleetEl.value !== '') {
          fleetChoice = fleet[Number(fleetEl.value)] || null;
          showManualSerial(false);
        } else {
          fleetChoice = null;
          showManualSerial(false);
        }
      });
    } else {
      fleetWrap.hidden = true;
      showManualSerial(true);
    }

    const updateSerialMode = () => {
      const model = String(modelEl.value || '');
      const accessory = reportIsAccessory(model);
      const noSerial = reportNoSerial(model);
      const rs2 = reportIsRs2(model);
      accessoryWrap.hidden = !accessory;
      serialFieldEl.hidden = noSerial;
      if (accessory) {
        serialHintEl.textContent = 'Name the accessory or product; no serial is needed.';
        return;
      }
      if (noSerial) {
        serialHintEl.textContent = 'AGISOFT is software, so no UAS serial is needed.';
        return;
      }
      if (rs2) {
        prefixedEl.hidden = true;
        fullEl.hidden = false;
        fullEl.placeholder = 'RS2-XXX';
        serialLabelEl.textContent = 'RS2 serial number';
        serialHintEl.textContent = 'Enter the RS2 serial as RS2-XXX (001-999).';
        return;
      }
      serialLabelEl.textContent = 'UAS serial number';
      fullEl.placeholder = 'Full UAS serial number';
      const free = !!model && reportFreeSerial(model);
      prefixedEl.hidden = free;
      fullEl.hidden = !free;
      serialHintEl.textContent = free
        ? 'Enter the full serial number as printed on the aircraft.'
        : 'The model fixes the prefix. Enter the three-digit number only.';
      if (!free) {
        const p = reportPrefixFor(model);
        prefixEl.textContent = p || 'S-';
        prefixEl.dataset.prefix = p;
      }
    };
    modelEl.addEventListener('change', updateSerialMode);
    const form = document.getElementById('report-form');

    // ── Offline draft ──────────────────────────────────────────────────────────
    // The words survive a lost connection or a closed tab. Evidence FILES do not:
    // a File object is not serialisable, and silently keeping 50 MB in localStorage
    // would be worse than asking the customer to attach it again. The note says so.
    const DRAFT_KEY = 'ipbc_report_draft_v1';
    // Scope drafts to the signed-in account so the next customer/staff user on
    // the same device never restores somebody else's unsent report.
    const reportScope = () => {
      const prof = storedMe();
      const em = (ME && ME.email) || (prof && prof.email) || '';
      return String(em).toLowerCase().trim();
    };
    const reportDraftKey = () => DRAFT_KEY + '::' + (reportScope() || 'anon');
    const draftNote = document.getElementById('rep-draft-note');
    const draftClear = document.getElementById('rep-draft-clear');
    const draftField = id => document.getElementById(id);
    const draftValue = id => { const el = draftField(id); return el ? String(el.value || '') : ''; };
    const setDraftValue = (id, v) => {
      const el = draftField(id);
      if (el && v != null) el.value = String(v);
    };
    const readReportDraft = () => {
      try { return JSON.parse(localStorage.getItem(reportDraftKey()) || 'null'); }
      catch (e) { return null; }
    };
    const writeReportDraft = () => {
      if (SAMPLE) return;
      const data = {
        savedAt: Date.now(),
        fleet: fleetEl.value,
        model: draftValue('rep-model'),
        suffix: draftValue('rep-suffix'),
        full: draftValue('rep-serial-full'),
        date: draftValue('rep-date'),
        time: draftValue('rep-time'),
        type: draftValue('rep-type'),
        team: draftValue('rep-team'),
        desc: draftValue('rep-desc'),
        loc: draftValue('rep-loc'),
        phone: draftValue('rep-phone'),
        spoc: draftValue('rep-spoc'),
        courier: draftValue('rep-courier'),
        accessory: draftValue('rep-accessory'),
        company: draftValue('rep-company')
      };
      const meaningful = ['model', 'suffix', 'full', 'fleet', 'team', 'desc', 'loc',
        'phone', 'spoc', 'courier', 'accessory', 'company'].some(k => String(data[k] || '').trim());
      try {
        if (meaningful) localStorage.setItem(reportDraftKey(), JSON.stringify(data));
        else localStorage.removeItem(reportDraftKey());
      } catch (e) { /* storage blocked: the form still works, it just cannot resume */ }
    };
    let draftTimer = null;
    const queueReportDraft = () => {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(writeReportDraft, 350);
    };
    const restoreReportDraft = () => {
      if (SAMPLE) return;
      const d = readReportDraft();
      if (!d) return;
      if (fleet.length) {
        if (d.fleet === '__manual') {
          fleetEl.value = '__manual';
          fleetChoice = null;
          showManualSerial(true);
        } else if (d.fleet !== '' && fleet[Number(d.fleet)]) {
          fleetEl.value = d.fleet;
          fleetChoice = fleet[Number(d.fleet)] || null;
          showManualSerial(false);
        } else {
          fleetEl.value = '';
          fleetChoice = null;
          showManualSerial(true);
        }
      }
      setDraftValue('rep-model', d.model);
      setDraftValue('rep-suffix', d.suffix);
      setDraftValue('rep-serial-full', d.full);
      setDraftValue('rep-date', d.date);
      setDraftValue('rep-time', d.time);
      setDraftValue('rep-type', d.type);
      setDraftValue('rep-team', d.team);
      setDraftValue('rep-desc', d.desc);
      setDraftValue('rep-loc', d.loc);
      setDraftValue('rep-phone', d.phone);
      setDraftValue('rep-spoc', d.spoc);
      setDraftValue('rep-courier', d.courier);
      setDraftValue('rep-accessory', d.accessory);
      setDraftValue('rep-company', d.company);
      updateSerialMode();
      if (draftNote) draftNote.hidden = false;
    };
    form.addEventListener('input', queueReportDraft);
    form.addEventListener('change', queueReportDraft);
    if (draftClear) {
      draftClear.addEventListener('click', () => {
        try { localStorage.removeItem(reportDraftKey()); } catch (e) { /* ignore */ }
        if (draftNote) draftNote.hidden = true;
      });
    }
    restoreReportDraft();

    form.addEventListener('submit', async e => {
      e.preventDefault();
      msgEl.className = 'msg err';
      msgEl.textContent = '';
      const useFleet = !!fleetChoice;
      const model = useFleet
        ? String(fleetChoice.model || '').trim()
        : String(modelEl.value || '').trim();
      const freeSerial = useFleet ? false : reportFreeSerial(model);
      const noSerial = useFleet ? false : reportNoSerial(model);
      const team = employee ? document.getElementById('rep-team').value : '';
      const suffix = String(document.getElementById('rep-suffix').value || '').replace(/[^0-9]/g, '');
      const fullSerial = String(document.getElementById('rep-serial-full').value || '').trim();
      const rs2Serial = (!useFleet && reportIsRs2(model))
        ? fullSerial.toUpperCase().replace(/^RS2[-_ .]?/, 'RS2-')
        : '';
      const isAccessory = !useFleet && reportIsAccessory(model);
      const accessoryName = String(document.getElementById('rep-accessory').value || '').trim();
      const desc = String(document.getElementById('rep-desc').value || '').trim();
      const companyName = staff
        ? String(document.getElementById('rep-company').value || '').trim() : '';
      if (fleet.length && !useFleet && fleetEl.value !== '__manual') {
        msgEl.textContent = 'Select your aircraft.';
        return;
      }
      if (!model) {
        msgEl.textContent = useFleet
          ? 'That aircraft has no model on record. Ask Customer Relations to fix the fleet list.'
          : 'Select the product or UAS model.';
        return;
      }
      if (employee && !team) { msgEl.textContent = 'Choose the team you belong to.'; return; }
      if (staff && !companyName) { msgEl.textContent = 'Name the customer company this report is for.'; return; }
      if (!useFleet && !noSerial &&
          (freeSerial ? !fullSerial : (!/^[0-9]{1,3}$/.test(suffix) || Number(suffix) < 1))) {
        msgEl.textContent = reportIsRs2(model)
          ? 'Enter the RS2 serial number.'
          : (freeSerial ? 'Enter the UAS serial number.' : 'Enter a serial number from 1 to 999; 000 is not valid.');
        return;
      }
      if (!useFleet && reportIsRs2(model) && !/^RS2-(?!000)\d{3}$/.test(rs2Serial)) {
        msgEl.textContent = 'Enter the RS2 serial as RS2-XXX (001-999).';
        return;
      }
      if (isAccessory && !accessoryName) {
        msgEl.textContent = 'Name the accessory or product you are reporting.';
        return;
      }
      if (!desc) { msgEl.textContent = 'Describe the problem before submitting.'; return; }
      const btn = document.getElementById('rep-submit');
      btn.disabled = true;
      btn.textContent = 'Submitting…';
      try {
        const files = [];
        for (const item of staged) {
          if (item.file.size > MAX_EVIDENCE_BYTES) {
            throw new Error(item.file.name + ' is larger than 50 MB.');
          }
          files.push({
            name: item.file.name,
            mimeType: item.file.type || '',
            base64: await readFileBase64(item.file),
            fieldId: item.fieldId
          });
        }

        const payload = {
          droneModel: model,
          incidentDate: document.getElementById('rep-date').value || '',
          incidentTime: document.getElementById('rep-time').value || '',
          reporterTeam: team,
          issueType: document.getElementById('rep-type').value || '',
          issueDesc: desc,
          incidentLocationWeather: document.getElementById('rep-loc').value || '',
          contactPhone: document.getElementById('rep-phone').value || '',
          spoc: document.getElementById('rep-spoc').value || '',
          courierTracking: document.getElementById('rep-courier').value || '',
          files: JSON.stringify(files)
        };
        if (useFleet) {
          payload.droneSerial = String(fleetChoice.sn || '').trim();
          payload.serialFromFleet = '1';
        } else if (noSerial) {
          // AGISOFT is software: the report carries no UAS serial at all.
        } else if (freeSerial) {
          payload.droneSerial = reportIsRs2(model) ? rs2Serial : fullSerial;
        } else payload.serialSuffix = suffix;
        if (isAccessory) payload.accessoryName = accessoryName;
        if (staff) {
          payload.companyName = companyName;
          payload.customerName = String(document.getElementById('rep-spoc').value || '').trim();
        }
        if (SAMPLE) payload.sample = '1';
        const res = await apiPost('createIR', payload);
        if (!res || res.status !== 'ok') {
          if (isUnauthorized(res)) { close(); forget(); location.replace(appLoginUrl()); return; }
          throw new Error(msgOf(res));
        }
        try { localStorage.removeItem(reportDraftKey()); } catch (e) { /* already gone / blocked */ }
        if (draftNote) draftNote.hidden = true;
        const okTitle = SAMPLE
          ? 'Sample report received.'
          : 'Your Incident Report (No. ' + esc(res.irNumber) + ') has been registered.';
        const okBody = SAMPLE
          ? 'No IR was created. The sample was emailed to you.'
          : 'The acknowledgement email with the IR number has been sent to you.';
        form.innerHTML = `<div class="report-ok"><b>${okTitle}</b><br>${okBody}</div>
          <button type="button" class="btn" id="rep-done">Close</button>`;
        document.getElementById('rep-done').addEventListener('click', () => { close(); if (typeof loadTickets === 'function' && !staff) loadTickets(); });
      } catch (err) {
        msgEl.className = 'msg err';
        msgEl.textContent = (err && err.message) || 'Could not submit the report.';
        btn.disabled = false;
        btn.textContent = 'Submit report';
      }
    });
  }

  function openFeedbackForm() {
    if (!token()) { showSignin('Sign in to send feedback, then try again.'); return; }
    const old = document.getElementById('feedback-sheet');
    if (old) old.remove();
    const starsHtml = [1, 2, 3, 4, 5].map(n =>
      '<button type="button" class="rate-star" data-stars="' + n +
      '" aria-pressed="false" aria-label="' + n + ' out of 5">&#9733;</button>').join('');
    const modal = document.createElement('div');
    modal.className = 'sheet report-sheet feedback-sheet';
    modal.id = 'feedback-sheet';
    modal.innerHTML = `
      <div class="sheet-card">
        <button type="button" class="sheet-x" id="feedback-x" aria-label="Close">&times;</button>
        <h2>Customer feedback</h2>
        <p class="sheet-note">A few questions about your drone and the support you received. It goes straight to Customer Relations.</p>
        <form id="feedback-form" class="report-grid feedback-form" novalidate>
          <div class="field">
            <label for="fb-active">Is your drone currently active and operational?</label>
            <select id="fb-active">
              <option value="">Select</option><option>Yes</option><option>No</option>
            </select>
          </div>
          <div class="field">
            <label for="fb-fluency">Are you able to operate and use your UAS fluently?</label>
            <select id="fb-fluency">
              <option value="">Select</option>
              <option>Yes, perfectly</option>
              <option>Yes, with some difficulties</option>
              <option>No</option>
            </select>
          </div>
          <div class="field">
            <label for="fb-challenges">Share with us (if) any operational challenges you encountered or (if) any suggestions you may have for improvement.</label>
            <textarea id="fb-challenges" placeholder="Optional. What should we know?"></textarea>
          </div>
          <div class="rate" id="fb-drone-rate">
            <p>How would you rate the overall performance of your drone? (5 stars)</p>
            <div class="rate-row">${starsHtml}</div>
          </div>
          <div class="field" id="fb-drone-reason-wrap" hidden>
            <label for="fb-drone-reason">What made you rate your drone's performance this way?</label>
            <textarea id="fb-drone-reason" placeholder="Tell us what happened or what we could improve."></textarea>
          </div>
          <div class="rate" id="fb-support-rate">
            <p>How would you rate our support and services? (5 stars)</p>
            <div class="rate-row">${starsHtml}</div>
          </div>
          <div class="field" id="fb-support-reason-wrap" hidden>
            <label for="fb-support-reason">What made you rate our support and services this way?</label>
            <textarea id="fb-support-reason" placeholder="Tell us what went wrong or what we could do better."></textarea>
          </div>
          <div class="field" id="fb-testimonial-wrap" hidden>
            <label for="fb-testimonial">Would you be willing to provide a testimonial about your experience with our drone?</label>
            <select id="fb-testimonial"><option value="">Select</option><option>Yes</option><option>No</option></select>
          </div>
          <p class="msg" id="feedback-msg" aria-live="polite"></p>
          <button type="submit" class="btn btn-primary" id="feedback-submit">Send feedback</button>
        </form>
      </div>`;
    document.body.appendChild(modal);
    const close = () => modal.remove();
    modal.addEventListener('click', e => { if (e.target === modal) close(); });
    document.getElementById('feedback-x').addEventListener('click', close);
    let droneStars = 0, supportStars = 0;
    const paint = (boxId, value) => {
      modal.querySelectorAll('#' + boxId + ' .rate-star').forEach(x =>
        x.setAttribute('aria-pressed', Number(x.dataset.stars) <= value ? 'true' : 'false'));
    };
    const droneReasonWrap = document.getElementById('fb-drone-reason-wrap');
    const supportReasonWrap = document.getElementById('fb-support-reason-wrap');
    const testiWrap = document.getElementById('fb-testimonial-wrap');
    const update = () => {
      const droneLow = droneStars > 0 && droneStars <= 3;
      const supportLow = supportStars > 0 && supportStars <= 3;
      // If both scales are low, one reason sits below the last scale; otherwise each
      // low scale gets its own reason directly below it.
      droneReasonWrap.hidden = !(droneLow && !supportLow);
      supportReasonWrap.hidden = !supportLow;
      const average = (droneStars + supportStars) / 2;
      testiWrap.hidden = !(droneStars > 0 && supportStars > 0 && average > 3);
    };
    modal.querySelectorAll('#fb-drone-rate .rate-star').forEach(b => b.addEventListener('click', () => {
      droneStars = Number(b.dataset.stars);
      paint('fb-drone-rate', droneStars);
      update();
    }));
    modal.querySelectorAll('#fb-support-rate .rate-star').forEach(b => b.addEventListener('click', () => {
      supportStars = Number(b.dataset.stars);
      paint('fb-support-rate', supportStars);
      update();
    }));
    const form = document.getElementById('feedback-form');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const msg = document.getElementById('feedback-msg');
      msg.className = 'msg err';
      msg.textContent = '';
      const active = document.getElementById('fb-active').value;
      const fluency = document.getElementById('fb-fluency').value;
      const challenges = String(document.getElementById('fb-challenges').value || '').trim();
      const droneReason = String(document.getElementById('fb-drone-reason').value || '').trim();
      const supportReason = String(document.getElementById('fb-support-reason').value || '').trim();
      const testimonial = document.getElementById('fb-testimonial').value;
      const droneLow = droneStars > 0 && droneStars <= 3;
      const supportLow = supportStars > 0 && supportStars <= 3;
      const average = (droneStars + supportStars) / 2;
      if (!active) { msg.textContent = 'Tell us whether your drone is active and operational.'; return; }
      if (!fluency) { msg.textContent = 'Choose how fluently you can operate the UAS.'; return; }
      if (!droneStars) { msg.textContent = 'Rate the overall performance of your drone.'; return; }
      if (!supportStars) { msg.textContent = 'Rate our support and services.'; return; }
      if (droneLow && !supportLow && !droneReason) {
        msg.textContent = "Tell us why you rated your drone's performance 3 or less."; return;
      }
      if (supportLow && !supportReason) {
        msg.textContent = 'Tell us why you rated our support and services 3 or less.'; return;
      }
      if (average > 3 && !testimonial) {
        msg.textContent = 'Tell us whether you would give a testimonial.'; return;
      }
      const btn = document.getElementById('feedback-submit');
      btn.disabled = true;
      btn.textContent = 'Sending.';
      try {
        const res = await apiPost('submitFeedback', {
          droneActive: active,
          fluency: fluency,
          challenges: challenges,
          droneRating: String(droneStars),
          supportRating: String(supportStars),
          droneReason: (droneLow && !supportLow) ? droneReason : '',
          supportReason: supportLow ? supportReason : '',
          testimonial: average > 3 ? testimonial : ''
        });
        if (!res || res.status !== 'ok') {
          if (isUnauthorized(res)) { close(); forget(); location.replace(appLoginUrl()); return; }
          throw new Error(msgOf(res));
        }
        form.innerHTML = '<div class="report-ok"><b>Thank you.</b><br>Your feedback has reached ' +
          'Customer Relations.</div><button type="button" class="btn" id="feedback-done">Close</button>';
        document.getElementById('feedback-done').addEventListener('click', close);
      } catch (err) {
        msg.className = 'msg err';
        msg.textContent = (err && err.message) || 'Could not send the feedback.';
        btn.disabled = false;
        btn.textContent = 'Send feedback';
      }
    });
  }


  const wireReport = (id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.href = '#';
    el.removeAttribute('aria-disabled');
    el.addEventListener('click', (e) => { e.preventDefault(); openReportForm(); });
  };
  // ══════════════════════════════════════════════════════════════════════════════
  //  THE SIGNED-IN HALF
  // ══════════════════════════════════════════════════════════════════════════════
  // Everything above is the same for every visitor. Below, one customer's own tickets
  // are painted — and the two properties that keep that safe are worth stating before
  // the code, because both are easy to undo by accident.
  //
  // 1. THIS PAGE KEEPS ITS OWN STORAGE KEYS. Not `ipb_session` / `ipb_user`. A shared
  //    machine is the case that matters: a staff member signs in here, a customer signs
  //    in on the same browser, and a shared key would have the second inherit the first's
  //    session, or the first's list. The `ipbc_` prefix is the whole mechanism, and
  //    smoke-portal fails if this file ever names one of the app's own keys.
  //
  // 2. THE TICKET LIST IS NEVER READ FROM STORAGE. It is fetched on every load, and the
  //    only things this page stores are the session token and the account facts the header
  //    needs. What is stored on a device outlives the sign-out that was meant to remove it;
  //    a cached list of somebody's tickets sitting in a browser on a shared machine is
  //    exactly the leak the scope exists to prevent.
  const PORTAL = {
    // The same deployment the staff app talks to. Written here because this page loads no
    // shared script — the two form URLs above are duplicated for the same reason — and
    // smoke-portal pins this copy to the one in app.js, so a moved backend is a failing
    // test rather than a portal that signs nobody in.
    GAS_URL: 'https://script.google.com/macros/s/AKfycbzwiZyj_eO2P-5lddbUhs-ZJBSSwt6qLa8RKCOPkyysR4d35_ahtPXfijfyejQXatfT/exec',
    // The app's own keys are `ipb_session` and `ipb_user`. These are deliberately not them.
    SESSION_KEY: 'ipbc_session',
    USER_KEY:    'ipbc_user',
  };

  const REACH = 'Could not reach the service desk. Check your connection and try again.';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const msgOf = r => (r && r.message) ? r.message : 'Something went wrong. Please try again.';

  // ── The session, and only the session ────────────────────────────────────────
  function token() {
    try { return localStorage.getItem(PORTAL.SESSION_KEY) || ''; } catch (e) { return ''; }
  }
  function saveSession(t, me) {
    try {
      localStorage.setItem(PORTAL.SESSION_KEY, t);
      localStorage.setItem(PORTAL.USER_KEY, JSON.stringify(me || {}));
    } catch (e) { /* private mode — the session still works for this visit */ }
  }
  function forget() {
    try {
      localStorage.removeItem(PORTAL.SESSION_KEY);
      localStorage.removeItem(PORTAL.USER_KEY);
    } catch (e) { /* nothing to clear */ }
  }
  // The profile written by saveSession. It is a LAYOUT hint, never an authorisation:
  // boot() still asks getMyCustomer and replaces (or clears) this a moment later.
  function storedMe() {
    try { return JSON.parse(localStorage.getItem(PORTAL.USER_KEY) || 'null'); }
    catch (e) { return null; }
  }

  // ── Talking to the backend ───────────────────────────────────────────────────
  // Two thin wrappers, and no interceptor: this page has no other backend traffic, so the
  // token is attached in the two places that make a request rather than in a global patch
  // nobody can see. A reply that is not JSON — Apps Script's content hop occasionally
  // returns an HTML error page — fails the parse and is reported as unreachable, which is
  // what it is.
  function apiGet(action, params) {
    // Read actions POST their fields too: the session token never belongs in a
    // query string that Apps Script writes to its execution log.
    const fd = new FormData();
    fd.append('action', action);
    Object.keys(params || {}).forEach(k => fd.append(k, params[k]));
    if (token()) fd.append('sessionToken', token());
    return fetch(PORTAL.GAS_URL, { method: 'POST', body: fd, cache: 'no-store' })
      .then(r => r.json())
      .catch(() => ({ status: 'error', message: REACH }));
  }
  function apiPost(action, fields) {
    const fd = new FormData();
    fd.append('action', action);
    Object.keys(fields || {}).forEach(k => fd.append(k, fields[k]));
    if (token()) fd.append('sessionToken', token());
    // NOT retried. Every POST from this page either spends a credential (a login or reset
    // code is burned by its first look) or revokes one — see the note on
    // CREDENTIAL_SPENDING_ACTIONS in app.js for the day a retry on one of these broke the
    // Google door. The app learned that lesson; this page starts with it.
    return fetch(PORTAL.GAS_URL, { method: 'POST', body: fd })
      .then(r => r.json())
      .catch(() => ({ status: 'error', message: REACH }));
  }
  const isUnauthorized = r => /^unauthorized/i.test(String((r && r.message) || ''));

  // What the sign-in audit line records. Same shape and the same coarse OS/browser split
  // as the app's deviceLabel(), with one addition: the words "customer portal", so the
  // desk reading the audit can tell a sign-in from this page apart from one in the staff
  // app without guessing. The portal sends NO version — that field records the APP BUILD a
  // device runs, and the backend keeps the last known value when it is absent. Inventing
  // one here would put a fiction in the admin's Versions list.
  function deviceLabel() {
    const ua = navigator.userAgent || '';
    const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
             : /Windows/i.test(ua) ? 'Windows' : /Mac OS X/i.test(ua) ? 'Mac'
             : /Linux/i.test(ua) ? 'Linux' : 'unknown OS';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera'
             : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome'
             : /Safari\//.test(ua) ? 'Safari' : 'unknown browser';
    return os + ' · ' + br + ' · customer portal';
  }

  // ── The ten stages, and the retired words for some of them ───────────────────
  // The app owns every ticket's stage. These ten are its vocabulary, and the fold below is
  // the same one app.js applies, kept here for the same reason it exists there: the store
  // still holds words the app has stopped using, and a customer must not be shown a stage
  // that the desk no longer has. A second copy is a risk, so it is a short list and
  // smoke-portal pins it to app.js's own table.
  const STATUS_LEGACY = {
    'hold':              'On Hold',
    'visual inspection': 'Inspection',
    'qc investigation':  'Investigation',
    'qc':                'Quality Test',
    'flight test':       'Quality Test',
    'pdi':               'PDI/Dispatch',
    'approval':          'PDI/Dispatch',
    'close':             'Delivered',
  };
  const stageLabel = s => {
    const v = String(s == null ? '' : s).trim();
    return STATUS_LEGACY[v.toLowerCase()] || v;
  };
  // Done, paused, or in hand — the only three things a customer needs from a badge.
  const stageClass = s => {
    const v = stageLabel(s);
    if (v === 'Delivered') return 'done';
    if (v === 'On Hold')   return 'hold';
    return '';
  };

  // ── The sheet's grid → the handful of columns this page shows ─────────────────
  // Deliberately NOT the app's fifty-column intake model. A customer needs their own words
  // and the state of the job; every column added here is a column that has to be argued for
  // again, and the app's own mapper is the one that model lives in.
  //
  // Needles are matched case-insensitively because the Form's question text is typed by
  // hand, and the header is whatever it currently says. The IR number and its shape rule are
  // the same as app.js's, so a row the desk typed that is not a ticket is skipped rather than
  // drawn as one.
  const IR_NUMBER_RE = /^IR\s*-?\s*\d+$/i;
  function colIndex(headers, needle) {
    const n = needle.toLowerCase();
    return headers.findIndex(h => String(h).toLowerCase().includes(n));
  }
  function rowsFromGrid(grid) {
    if (!grid || !grid.length) return [];
    const h = (grid[0] || []).map(x => String(x).trim());
    const i = n => colIndex(h, n);
    const cell = (row, idx) => (idx >= 0 && row[idx] != null ? String(row[idx]).trim() : '');
    const c = {
      ir:    i('ir number'),
      date:  i('timestamp'),
      drone: i('drone serial no'),
      model: i('drone model'),
      issue: i('what support'),
      desc:  i('please describe'),
      where: i('incident location and weather'),
      evN:   i('evidence: attach files'),
      evQ:   i('evidence: attach screenshot'),
    };
    const out = [];
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r];
      if (!row) continue;
      const ir = cell(row, c.ir);
      if (!ir || !IR_NUMBER_RE.test(ir)) continue;
      out.push({
        ir: ir,
        // The same normalisation the backend's own irKey() uses to match a ticket to its
        // store row: the IR Number cell is free text, so "IR 107" and "IR107" are one
        // ticket and the store always spells it the second way.
        key: ir.toUpperCase().replace(/\s+/g, ''),
        date: cell(row, c.date),   drone: cell(row, c.drone),
        model: cell(row, c.model),
        issue: cell(row, c.issue), desc: cell(row, c.desc),
        where: cell(row, c.where),
        evN: cell(row, c.evN),     evQ: cell(row, c.evQ),
      });
    }
    return out.reverse();   // latest first, the order the app's own list uses
  }

  // The distinct company names in the IR grid. The header match is the backend's
  // companyColumnIndex() in this file's own words: the Form's question has been
  // reworded before, and a reader that only knows one spelling returns nothing.
  function companiesFromGrid(grid) {
    if (!grid || !grid.length) return [];
    const h = (grid[0] || []).map(x => String(x).trim().toLowerCase());
    const needles = ['where do you work', 'company name', 'company', 'organisation', 'organization'];
    let col = -1;
    for (const n of needles) {
      col = h.findIndex(x => x.indexOf(n) > -1);
      if (col > -1) break;
    }
    if (col < 0) return [];
    const seen = {};
    const out = [];
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r] || [];
      const v = String(row[col] == null ? '' : row[col]).trim();
      if (!v || seen[v.toLowerCase()]) continue;
      seen[v.toLowerCase()] = true;
      out.push(v);
    }
    out.sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1);
    return out;
  }

  const OVERVIEW_KEY = 'sec-a';      // the app's id for one ticket's Overview record
  const DESK_FIELDS = [
    { id: 'a_crmOwner',     label: 'Your point of contact' },
    { id: 'a_contactPhone', label: 'Phone we hold for you' },
    { id: 'a_siteLocation', label: 'Site location' },
  ];

  // ── State ────────────────────────────────────────────────────────────────────
  let ME = null;        // { email, customerOf, name } — from the backend, never from storage
  let MY_PHOTO = '';    // this person's uploaded photo, as the backend returned it
  let TICKETS = [];     // this customer's rows, as the sheet displays them
  // Staff have no company scope, so the CS Form has to ask WHICH customer a report is
  // for. These are the companies already present in the IR grid — the same rows the
  // staff session can read — so the form offers names instead of asking for one from
  // memory. Empty for a customer; their company is the session's.
  let STAFF_COMPANIES = [];
  let STAGE = {};       // irNumber → { status, assignee, updatedAt } from the app's store
  let STAGE_OK = false; // false when that read failed — see paintList()

  // ── The portal (v110) ────────────────────────────────────────────────────────
  // ONE read answers the whole landing: the company's profile, the shared library
  // and the CR contact. `PORTAL_DATA` is null until that read succeeds, and when it
  // is null the Save button is DISABLED — a form built from a failed read would post
  // empty lists over a profile that is really there, and the customer would lose
  // their addresses by pressing Save on a blank page.
  let PORTAL_DATA = null;
  let PROFILE = { addresses: [], contacts: [], fleet: [] };
  let DETAIL_ADDRS = [];   // additional addresses being edited, in display order
  const CR_FALLBACK_WA = '918655366232';   // the desk's public WhatsApp, already on this page

  // ── Boot ──────────────────────────────────────────────────────────────────────
  function setAuthPending() {
    // A session exists. Paint the signed-in LAYOUT immediately, before the server
    // answers, so the header and hero never jump a frame later. The company name is
    // filled from the stored profile when there is one; getMyCustomer replaces it.
    // This runs synchronously inside boot(), before the browser can paint the
    // freshly injected markup.
    const cached = storedMe();
    $('header-signin').hidden = true;
    $('portal-nav').hidden = false;
    $('signout').hidden = false;
    $('hero-cta').hidden = true;
    if (cached) renderWho(cached);
    else { $('header-who').hidden = true; $('header-who').innerHTML = ''; }
    document.body.classList.add('portal-signed-in');
    closeCompanyMenu();
  }

  async function boot() {
    if (!token()) return;                 // signed out: nothing to paint, nothing to ask for
    setAuthPending();

    const me = await apiGet('getMyCustomer');
    if (!me || me.status !== 'ok') {
      // An expired session is the one failure that must clear itself, or every later
      // request carries a dead token and the customer sees the same error forever.
      // Anything else is a real failure and is shown in words.
      if (isUnauthorized(me)) { forget(); location.replace(appLoginUrl()); return; }
      setSignedOut();
      showSignin(msgOf(me));
      return;
    }
    if (!me.customerOf) {
      // A staff account has no company scope. On the CS Form route that is not a wrong
      // door: the app's own sidebar entry points here precisely so staff can raise a
      // report, and the form asks which customer it is for (createIR has taken a
      // company from a staff session since v144). Any other portal route keeps the
      // old answer — this is still the customer's space.
      if (portalRouteFromHash() === 'support/new') {
        ME = me;
        setSignedIn(me);
        await loadStaffCompanies();
        showPortalPage('support/new');
        return;
      }
      showStaff(me);
      return;
    }

    ME = me;
    setSignedIn(me);
    // The landing opens on their tickets, and the profile and the library are fetched
    // BESIDE that read rather than after it: two cold Apps Script executions in
    // parallel is one wait, two in sequence is two.
    await Promise.all([loadTickets(), loadPortal()]);
    showPortalPage(portalRouteFromHash());
  }

  // ── The portal's one read ─────────────────────────────────────────────────────
  async function loadPortal() {
    const res = await apiGet('getCustomerPortal');
    if (!res || res.status !== 'ok') {
      if (isUnauthorized(res)) { forget(); location.replace(appLoginUrl()); return; }
      PORTAL_DATA = null;
      paintPortal();
      return;
    }
    PORTAL_DATA = res;
    PROFILE = res.profile || { addresses: [], contacts: [], fleet: [] };
    paintPortal();
  }

  // Everything the five tiles say, and the four panels they open. One function, called
  // on every load and after every save, so a number in a tile can never disagree with
  // the panel behind it.
  function paintPortal() {
    const profile = PORTAL_DATA && PORTAL_DATA.profile;
    const lib     = (PORTAL_DATA && PORTAL_DATA.library) || [];
    const cr      = (PORTAL_DATA && PORTAL_DATA.cr) || {};

    $('portal-title').textContent = ME && ME.customerOf ? ME.customerOf : 'Your space';
    $('portal-sub').textContent = ME ? 'Signed in as ' + ME.email + '.' : '';
    const hc = $('home-context');
    if (hc) hc.textContent = ME && ME.customerOf ? ME.customerOf + ' \u00b7 Customer space' : '';

    $('tile-meta-history').textContent = TICKETS.length
      ? TICKETS.length + ' IR' + (TICKETS.length === 1 ? '' : 's') + ' on file' : '';
    $('tile-meta-library').textContent = lib.length
      ? lib.length + ' item' + (lib.length === 1 ? '' : 's') : '';
    $('tile-meta-report').textContent = 'Support form · feedback';
    $('tile-meta-details').textContent = profile
      ? (profile.addresses.length + profile.contacts.length + profile.fleet.length)
        + ' record' + ((profile.addresses.length + profile.contacts.length + profile.fleet.length) === 1 ? '' : 's')
      : '';
    $('tile-meta-contact').textContent = cr.name ? 'Your contact: ' + cr.name : 'Call · WhatsApp · website';

    renderLibrary();
    renderCompliance();
    renderMandates();
    renderWarranty();
    renderAnnouncements();
    if (profile) { PROFILE = profile; renderDetails(); renderFleet(); }
    renderContact();
  }

  // ── Which tile is open ────────────────────────────────────────────────────────
  // There is no "closed" state: the landing always shows one panel, so the page never
  // sits under five tiles with nothing chosen. `openPanel` is the ONLY place that
  // decides visibility, so `#reports` cannot be shown by loadTickets() while another
  // panel is up.
  const PANEL_IDS = {
    support: 'panel-support',
    report:  'panel-report',
    history: 'reports',
    library: 'panel-library',
    fleet: 'panel-fleet',
    compliance: 'panel-compliance',
    users: 'panel-users',
    mandates: 'panel-mandates',
    offer: 'panel-offer',
    announcements: 'panel-announcements',
    details: 'panel-details',
    contact: 'panel-contact'
  };
  function closeCompanyMenu() {
    const m = document.getElementById('company-menu');
    const b = document.getElementById('header-who');
    if (m) m.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
  }
  function toggleCompanyMenu() {
    const m = document.getElementById('company-menu');
    const b = document.getElementById('header-who');
    if (!m || !b || b.hidden) return;
    const open = m.hidden;
    m.hidden = !open;
    b.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  const PAGE_PANEL = {
    support: 'panel-support',
    'support/new': 'panel-report',
    'support/history': 'reports',
    library: 'panel-library',
    compliance: 'panel-compliance',
    profile: 'panel-details',
    'profile/company': 'panel-details',
    'profile/users': 'panel-users',
    'profile/fleet': 'panel-fleet',
    mandates: 'panel-mandates',
    'mandates/sb': 'panel-mandates',
    'mandates/ack': 'panel-mandates',
    offer: 'panel-offer',
    // The footer's "Support" link points at the contact panel, which is why this
    // route exists even though no header item names it.
    contact: 'panel-contact'
  };
  function portalRouteFromHash() {
    const h = String(location.hash || '').replace(/^#\/?/, '').replace(/\/+$/, '');
    if (h) return h;
    // An app shortcut (manifest) can name a panel without a hash, e.g.
    // customer.html?route=support/history. A hash wins because in-app navigation
    // writes one; the query is only the cold-entry hint.
    try { return new URLSearchParams(location.search).get('route') || 'home'; }
    catch (e) { return 'home'; }
  }
  function showPortalPage(route) {
    const isHome = !route || route === 'home';
    document.body.classList.toggle('portal-panel-open', !isHome);
    const portal = $('portal');
    const hero = document.querySelector('.hero');
    if (hero) hero.hidden = false;
    if (isHome) {
      if (portal) portal.hidden = true;
      if ($('portal-nav')) $('portal-nav').hidden = false;
      return;
    }
    const panel = PAGE_PANEL[route] || 'panel-support';
    if (portal) portal.hidden = false;
    const tiles = $('portal-tiles');
    if (tiles) tiles.hidden = true;
    openPanel(panel.replace(/^panel-/, '').replace(/^reports$/, 'history'));
    // A route that names the support form should land on the FORM, not on a panel
    // that asks for another tap. This is also where the staff app's "CS Form" link
    // arrives. `openReportForm()` shows the sign-in sheet itself when there is no
    // portal session, so this is safe on a cold entry too.
    if (route === 'support/new' && typeof openReportForm === 'function') openReportForm();
    if (route === 'profile/users') loadPortalUsers();
    const el = document.getElementById(panel);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const group = route.split('/')[0];
    document.querySelectorAll('#portal-nav .portal-nav-drop').forEach(g => {
      g.classList.toggle('is-active', g.id === group + '-nav');
    });
  }
  function closeFormMenu() {
    document.querySelectorAll('#portal-nav .portal-nav-drop').forEach(g => {
      g.classList.remove('is-open');
      const b = g.querySelector('[data-nav-group]');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function setActiveNav(name) {
    // The current page's top-level group is marked by showPortalPage().
  }
  function scrollToPanel(name) {
    const el = document.getElementById(PANEL_IDS[name]);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function scrollToDetail(key) {
    // Fleet has its own panel, so the company menu opens it directly; company and
    // users are sections inside the details panel.
    if (key === 'fleet') {
      openPanel('fleet');
      const fleet = document.getElementById('panel-fleet');
      if (fleet) fleet.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const ids = { company: 'detail-company-info', users: 'detail-users' };
    openPanel('details');
    const el = document.getElementById(ids[key] || 'detail-company-info');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function openPanel(name) {
    document.body.classList.add('portal-panel-open');
    if (!PANEL_IDS[name]) name = 'history';
    // THE CONTAINER COMES WITH THE PANEL. `portal-panel-open` hides the marketing
    // band, so a panel shown without `#portal` is a page whose every section is
    // hidden — header and footer only. The home route deliberately leaves #portal
    // hidden, and the footer's Products/Support links and the company menu can
    // reach this function from there, so this has to be the place that brings it
    // back. The tiles are the home face of the same container; a panel replaces
    // them.
    const portal = $('portal');
    if (portal) portal.hidden = false;
    const tilesWrap = $('portal-tiles');
    if (tilesWrap) tilesWrap.hidden = true;
    Object.keys(PANEL_IDS).forEach(k => {
      const el = document.getElementById(PANEL_IDS[k]);
      if (el) el.hidden = (k !== name);
    });
    setActiveNav(name);
    closeCompanyMenu();
    closeFormMenu();
    const tiles = document.querySelectorAll('#portal-tiles .tile');
    for (let i = 0; i < tiles.length; i++) {
      tiles[i].setAttribute('aria-pressed', tiles[i].dataset.panel === name ? 'true' : 'false');
    }
  }
  // The company list for a staff CS Form. One read, and only its names are kept — the
  // grid itself is never painted on this page, because a staff session sees every
  // company's rows and the portal is not the place to show them.
  async function loadStaffCompanies() {
    const res = await apiGet('listIRs');
    if (!res || res.status !== 'ok') return;
    STAFF_COMPANIES = companiesFromGrid(res.grid);
  }

  async function loadTickets() {
    // No openPanel() here: boot() decides the route a moment later, and showing
    // the history panel before that decision made the signed-in home flash the
    // list and then hide the whole portal. The panels keep their markup state
    // (hidden); showPortalPage() opens the one the route names.
    $('reports-list').hidden = false;
    $('report-one').hidden = true;
    $('reports-sub').textContent = 'Signed in as ' + ME.email + '.';

    const res = await apiGet('listIRs');
    if (!res || res.status !== 'ok') {
      if (isUnauthorized(res)) { forget(); location.replace(appLoginUrl()); return; }
      $('ticket-list').innerHTML = '<li><p class="error-box">' + esc(msgOf(res)) + '</p></li>';
      return;
    }
    TICKETS = rowsFromGrid(res.grid);

    // The stages come from the app's OWN store, not from the sheet's status column. That
    // column is the customer's own report of the state when they wrote it; the app has
    // owned every stage since v68, and one ticket nobody has allotted reads Open. This is
    // one read for the whole list, and the backend hands a customer only their own rows —
    // three fields each.
    const st = await apiGet('getPassbook', { irNumber: '__IRS__' });
    STAGE_OK = !!(st && st.status === 'ok' && st.sections);
    STAGE = (STAGE_OK && st.sections.__IRS__) ? st.sections.__IRS__ : {};

    paintList();
  }

  // '' is not a stage. A ticket the app holds no row for reads Open — that is the app's own
  // rule, derived rather than stored, and the portal shows the same word for the same state.
  const stageOf = key => {
    const row = STAGE[key];
    return (row && row.status) ? stageLabel(row.status) : 'Open';
  };
  const assigneeOf = key => {
    const row = STAGE[key];
    return (row && row.assignee) ? String(row.assignee) : '';
  };

  function paintList() {
    const list = $('ticket-list');
    const empty = $('reports-empty');
    list.innerHTML = '';
    $('empty-company').textContent = ME.customerOf;

    if (!TICKETS.length) { empty.hidden = false; return; }
    empty.hidden = true;

    // When that one store read failed, the LIST is still true — it is the customer's own
    // report, straight from the sheet — but the STAGES are unknown, and painting them all
    // as "Open" would be a confident lie about every ticket at once. So they are left off
    // and the fact is stated.
    const note = STAGE_OK ? null :
      'We could not read the current stage of your requests just now. What is below is the record of what you reported.';

    TICKETS.forEach(t => {
      const st = stageOf(t.key);
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ticket';
      b.innerHTML =
        '<span class="ticket-top">' +
          '<span class="ticket-ir">' + esc(t.ir) + '</span>' +
          (STAGE_OK ? '<span class="pill ' + stageClass(st) + '">' + esc(st) + '</span>' : '') +
        '</span>' +
        '<span class="ticket-when">' + esc(t.date) + (t.drone ? ' · ' + esc(t.drone) : '') + '</span>' +
        (t.issue ? '<span class="ticket-issue">' + esc(t.issue) + '</span>' : '') +
        (t.desc  ? '<span class="ticket-desc">'  + esc(t.desc)  + '</span>' : '');
      b.addEventListener('click', () => openTicket(t));
      li.appendChild(b);
      list.appendChild(li);
    });

    if (note) list.insertAdjacentHTML('afterbegin', '<li><p class="error-box">' + esc(note) + '</p></li>');
  }

  // ══ THE FOUR PANELS ═══════════════════════════════════════════════════════════
  // ── The library ──────────────────────────────────────────────────────────────
  // Grouped by platform, because a pilot looking for the SIGMA100 checklist does not
  // want it in one alphabetical list with the battery logbook. `General` is where
  // anything filed without a SKU goes — never hidden, because that is where the desk's
  // first document will land.
  const libNorm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // The platforms in the order the owner named them. Anything the desk files under a
  // spelling this list does not carry still renders — it sorts after these, before the
  // General bucket. A SKU list that DROPS an unknown spelling would delete documents
  // from the page.
  const PORTAL_ORDER = ['SIGMA25G', 'SIGMA 25 PRO', 'SIGMA 100'];
  const PORTAL_ORDER_N = PORTAL_ORDER.map(libNorm);
  const ytId = url => {
    const m = String(url || '').match(/(?:youtu\.be\/|[?&]v=|embed\/)([\w-]{11})/);
    return m ? m[1] : '';
  };

  const LIB_CATEGORIES = [
    'Quick User Guide',
    'Flight User Manual',
    'User Level Maintenance Manual',
    'Flight Checklist',
    'Logbooks',
    'Training Videos'
  ];

  // The after-sales training curriculum. The desk can also file videos in the shared
  // library store; those win by YouTube id, so a video is never listed twice. Keeping
  // the course here means a new customer sees the full path — unboxing to geotagging —
  // even before the store has been populated.
  const TRAINING_CURRICULUM = [
    { group: 'Video content', kind: 'video', label: 'Unboxing & assembly', url: 'https://youtu.be/0yWctjpmxik' },
    { group: 'Video content', kind: 'video', label: 'Charging', url: 'https://youtu.be/Bsei9NOUY4M' },
    { group: 'Video content', kind: 'video', label: 'Setting up base & rover', url: 'https://youtu.be/swKAQ1A6LbQ' },
    { group: 'Video content', kind: 'video', label: 'Camera settings and SD card issues', url: 'https://youtu.be/nBwetvI3PQU' },
    { group: 'Video content', kind: 'video', label: 'Camera settings and SD card issues (part 2)', url: 'https://youtu.be/_zI_uXdC9ZA' },
    { group: 'Calibration', kind: 'video', label: 'Radio calibration', url: 'https://youtu.be/1Sldd9Rp6Pw' },
    { group: 'Calibration', kind: 'video', label: 'Accelerometer calibration', url: 'https://youtu.be/WpCxuCQUack' },
    { group: 'Calibration', kind: 'video', label: 'Compass calibration', url: 'https://youtu.be/UWBNk01IaaY' },
    { group: 'Flight planning', kind: 'video', label: 'Basic flight planning', url: 'https://youtu.be/qsFg9vD_qgw' },
    { group: 'Flight planning', kind: 'video', label: 'Terrain following and planning multiple flights', url: 'https://youtu.be/_kkeOEIuB2c' },
    { group: 'Post-flight process', kind: 'video', label: 'Downloading the log and tlog from the drone', url: 'https://youtu.be/cgr4BDXyRvo' },
    { group: 'Post-flight process', kind: 'video', label: 'Indrones Geotagging Utility', url: 'https://youtu.be/BAS1tmFAMa8' },
    { group: 'Post-flight process', kind: 'video', label: 'Mission Planner geotagging', url: 'https://youtu.be/DEc5r4akOQA' },
    { group: 'Post-flight process', kind: 'video', label: 'RedtoolBox geotagging', url: 'https://youtu.be/iD8uhQOVtJ8' },
    { group: 'Post-flight process', kind: 'video', label: 'Emlid Studio geotagging', url: 'https://youtu.be/3mjgRJLjNwQ' }
  ];

  // SOPs that belong to no platform and no course section. The desk can also file
  // documents under the Other SOP category; those are merged in by URL.
  const OTHER_SOPS = [
    { sku: 'OTHER SOP', category: 'Other SOP', kind: 'doc', label: 'Camera setup docs',
      url: 'https://drive.google.com/file/d/1NvQ5LFSAL3T7Cvr0AnBpjwQkIY5I5Lar/view?usp=sharing' }
  ];

  function libCategory(it) {
    if (it && it.category) return String(it.category);
    const s = String((it && it.label) || '');
    if (it && it.kind === 'video') return 'Training Videos';
    if (/quick|start here|getting started/i.test(s)) return 'Quick User Guide';
    if (/maintenance|maintain|service manual/i.test(s)) return 'User Level Maintenance Manual';
    if (/checklist/i.test(s)) return 'Flight Checklist';
    if (/manual|user guide|flight guide/i.test(s)) return 'Flight User Manual';
    return 'Flight User Manual';
  }
  function libSkuKey(sku) {
    const n = libNorm(sku);
    if (n.indexOf('SIGMA25PRO') === 0) return 'SIGMA 25 PRO';
    if (n.indexOf('SIGMA25G') === 0) return 'SIGMA25G';
    if (n.indexOf('SIGMA100') === 0) return 'SIGMA 100';
    return String(sku || 'General').trim() || 'General';
  }
  function libFileExt(it) {
    const u = String(it.url || '').split('?')[0];
    const m = u.match(/\.([a-z0-9]{2,5})$/i);
    if (m) return m[1].toUpperCase();
    if (/docs\.google\.com\/document/.test(u)) return 'DOC';
    if (/docs\.google\.com\/spreadsheets/.test(u)) return 'SHEET';
    if (/docs\.google\.com\/presentation/.test(u)) return 'SLIDES';
    if (/drive\.google\.com/.test(u)) return 'DRIVE';
    return 'FILE';
  }
  const LIB_MUTE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9.5l4 5M20.5 9.5l-4 5"/></svg>';
  const LIB_SOUND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  function libItemHtml(it) {
    const id = it.kind === 'video' ? ytId(it.url) : '';
    const externalDoc = it.kind !== 'video' && /\/folders\//.test(String(it.url || ''));
    const host = (function () { try { return new URL(it.url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } })();
    const driveMatch = String(it.url || '').match(/\/d\/([^/]+)/) || String(it.url || '').match(/[?&]id=([^&]+)/);
    const driveId = driveMatch ? driveMatch[1] : '';
    // A video keeps its YouTube still, plus the two controls that turn the card
    // into a preview: a play overlay and a speaker that starts crossed (the hover
    // preview is always muted). A Drive file gets Drive's first-page thumbnail, so
    // a PDF shows the page instead of a generic icon; anything else gets the same
    // sized tile with its file type, so every card's image area is one 16:9 box.
    const fallback = '<span class="doc-thumb-fallback" aria-hidden="true">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2.5h8l4 4v15H6z"/><path d="M14 2.5v4h4"/></svg>' +
      '<em>' + esc(libFileExt(it)) + '</em></span>';
    const preview = id
      ? '<span class="video-thumb">' +
          '<img src="https://img.youtube.com/vi/' + esc(id) + '/hqdefault.jpg" alt="" loading="lazy">' +
          '<span class="video-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>' +
          '<span class="video-mute" role="button" tabindex="0" aria-label="Unmute preview">' + LIB_MUTE_ICON + '</span>' +
        '</span>'
      : (driveId
          ? '<span class="doc-thumb-wrap">' + fallback +
              '<img class="doc-thumb" src="https://drive.google.com/thumbnail?id=' + esc(encodeURIComponent(driveId)) + '&amp;sz=w600" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' +
            '</span>'
          : '<span class="doc-thumb-wrap">' + fallback + '</span>');
    return '<li><a class="lib-item' + (id ? ' video' : ' doc') + '" href="' +
      esc(id ? 'https://www.youtube.com/watch?v=' + id : it.url) +
      '" data-doc-url="' + esc(it.url) + '" data-doc-title="' + esc(it.label) + '"' +
      (id ? ' data-video-id="' + esc(id) + '" data-video-title="' + esc(it.label) + '"' : '') +
      (!id && externalDoc ? ' target="_blank" rel="noopener noreferrer" data-doc-external="1"' : '') + '>' +
      preview +
      '<b>' + esc(it.label) + '</b>' +
      '<span>' + (it.kind === 'video' ? 'Training video' : 'Document') + (host ? ' · ' + esc(host) : '') +
      '</span></a></li>';
  }


  function openDocViewer(url, title) {
    const m = String(url || '').match(/\/d\/([^/]+)/) || String(url || '').match(/[?&]id=([^&]+)/);
    const driveId = m ? m[1] : '';
    const isPdf = /\.pdf(?:$|[?#])/i.test(String(url || ''));
    const src = driveId
      ? 'https://drive.google.com/file/' + encodeURIComponent(driveId) + '/preview'
      : (isPdf ? 'https://docs.google.com/viewer?url=' + encodeURIComponent(url) + '&embedded=true' : url);
    const download = driveId
      ? 'https://drive.google.com/uc?export=download&id=' + encodeURIComponent(driveId)
      : url;
    const old = document.getElementById('doc-viewer');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.className = 'sheet doc-viewer';
    modal.id = 'doc-viewer';
    modal.innerHTML = '<div class="doc-card">' +
      '<div class="doc-head"><div class="doc-title"><span class="doc-kicker">Document</span><b>' + esc(title || 'Document') + '</b></div>' +
      '<a class="btn btn-sm" href="' + esc(url) + '" target="_blank" rel="noopener">Open in new tab</a>' +
      '<a class="btn btn-sm" href="' + esc(download) + '" target="_blank" rel="noopener">Download</a>' +
      '<button type="button" class="btn btn-sm" id="doc-full">Fullscreen</button>' +
      '<button type="button" class="sheet-x" id="doc-close" aria-label="Close">&times;</button></div>' +
      '<iframe src="' + esc(src) + '" title="' + esc(title || 'Document') + '"></iframe>' +
      '<div class="doc-foot">Rendered by Google\'s free viewer in the page. Use Download to keep a copy.</div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.getElementById('doc-close').addEventListener('click', () => modal.remove());
    const full = document.getElementById('doc-full');
    if (full) full.addEventListener('click', () => {
      const card = modal.querySelector('.doc-card');
      if (card && card.requestFullscreen) card.requestFullscreen();
    });
  }

  function openVideoPlayer(id, title) {
    const old = document.getElementById('video-player');
    if (old) old.remove();
    const watch = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
    const modal = document.createElement('div');
    modal.className = 'sheet video-sheet';
    modal.id = 'video-player';
    modal.innerHTML = '<div class="video-card">' +
      '<div class="video-head"><b>' + esc(title || 'Training video') + '</b>' +
      '<a class="yt-open" href="' + watch + '" target="_blank" rel="noopener noreferrer" aria-label="Open on YouTube">' +
      '<svg class="yt-mark" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="5" width="22" height="14" rx="4" fill="#ff0000"/><path d="M10 9l6 3-6 3z" fill="#fff"/></svg>' +
      '<span>Open on YouTube</span></a>' +
      '<button type="button" class="sheet-x" id="video-close" aria-label="Close">&times;</button></div>' +
      '<div class="video-frame"><iframe src="https://www.youtube.com/embed/' + encodeURIComponent(id) +
      '?autoplay=1&rel=0&modestbranding=1&playsinline=1" title="' + esc(title || 'Training video') +
      '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>' +
      '<div class="video-foot">Playing here. Use <b>Open on YouTube</b> for the full page or a new tab.</div></div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    document.getElementById('video-close').addEventListener('click', () => modal.remove());
  }

  function wireVideoCards() {
    const hoverable = !!(window.matchMedia && window.matchMedia('(hover: hover)').matches);
    const stop = (card) => {
      if (!card) return;
      if (card._previewTimer) { clearTimeout(card._previewTimer); card._previewTimer = null; }
      const frame = card.querySelector('.video-preview-frame');
      if (frame) frame.remove();
      card.classList.remove('is-previewing');
      delete card.dataset.previewing;
      card._previewMuted = true;
      const btn = card.querySelector('.video-mute');
      if (btn) {
        btn.innerHTML = LIB_MUTE_ICON;
        btn.setAttribute('aria-label', 'Unmute preview');
      }
    };
    const start = (card) => {
      if (!hoverable || !card || card.dataset.previewing === '1') return;
      const id = card.dataset.videoId;
      const thumb = card.querySelector('.video-thumb');
      if (!id || !thumb) return;
      document.querySelectorAll('.lib-item.video.is-previewing').forEach(other => {
        if (other !== card) stop(other);
      });
      card.dataset.previewing = '1';
      card._previewMuted = true;
      const frame = document.createElement('iframe');
      frame.className = 'video-preview-frame';
      frame.src = 'https://www.youtube.com/embed/' + encodeURIComponent(id) +
        '?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&origin=' +
        encodeURIComponent(location.origin);
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('aria-hidden', 'true');
      thumb.appendChild(frame);
      card.classList.add('is-previewing');
    };
    const toggleMute = (btn) => {
      const card = btn.closest('.lib-item.video');
      const frame = card && card.querySelector('.video-preview-frame');
      if (!card || !frame) return;
      const send = (func, args) => {
        try {
          frame.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: func, args: args || [] }), '*');
        } catch (e) { /* the player is not listening yet */ }
      };
      const muted = card._previewMuted !== false;
      if (muted) {
        send('unMute'); send('setVolume', [100]);
        setTimeout(() => { send('unMute'); send('setVolume', [100]); }, 300);
      } else {
        send('mute');
      }
      card._previewMuted = !muted;
      btn.innerHTML = card._previewMuted ? LIB_MUTE_ICON : LIB_SOUND_ICON;
      btn.setAttribute('aria-label', card._previewMuted ? 'Unmute preview' : 'Mute preview');
    };
    document.addEventListener('mouseover', e => {
      const card = e.target.closest ? e.target.closest('.lib-item.video') : null;
      if (!card || !hoverable || card.contains(e.relatedTarget)) return;
      stop(card);
      card._previewTimer = setTimeout(() => start(card), 220);
    });
    document.addEventListener('mouseout', e => {
      const card = e.target.closest ? e.target.closest('.lib-item.video') : null;
      if (!card || card.contains(e.relatedTarget)) return;
      stop(card);
    });
    document.addEventListener('click', e => {
      const mute = e.target.closest ? e.target.closest('.video-mute') : null;
      if (mute) { e.preventDefault(); e.stopPropagation(); toggleMute(mute); return; }
      const card = e.target.closest ? e.target.closest('.lib-item.video') : null;
      if (!card) return;
      const id = card.dataset.videoId;
      if (!id) return;
      e.preventDefault();
      openVideoPlayer(id, card.dataset.videoTitle || '');
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const mute = e.target.closest ? e.target.closest('.video-mute') : null;
      if (!mute) return;
      e.preventDefault();
      toggleMute(mute);
    });
  }

  function isTrainingItem(it) {
    if (!it) return false;
    if (String(it.sku || '').trim().toUpperCase() === 'TRAINING VIDEOS') return true;
    if (it.kind === 'video') return true;
    return libCategory(it) === 'Training Videos';
  }
  function asTrainingItem(it, group) {
    return {
      sku: 'TRAINING VIDEOS',
      category: 'Training Videos',
      group: group || it.group || 'More training',
      kind: it.kind === 'video' ? 'video' : 'doc',
      label: it.label,
      url: it.url
    };
  }
    function isOtherSopItem(it) {
    if (!it) return false;
    if (String(it.sku || '').trim().toUpperCase() === 'OTHER SOP') return true;
    return String(it.category || '').trim().toLowerCase() === 'other sop';
  }
  function asOtherSopItem(it) {
    return {
      sku: 'OTHER SOP',
      category: 'Other SOP',
      kind: it.kind === 'video' ? 'video' : 'doc',
      label: it.label,
      url: it.url
    };
  }
  function renderLibrary() {
    const body  = $('lib-body');
    const stored = (PORTAL_DATA && PORTAL_DATA.library) || [];

    // Three shelves: platform documents, the training curriculum, and the Other SOP
    // catch-all. A video or an Other SOP doc is never repeated inside a model section.
    const other = [];
    const seenOther = {};
    const addOther = (it) => {
      const key = String(it.url || '');
      if (!key || seenOther[key]) return;
      seenOther[key] = true;
      other.push(it);
    };
    stored.filter(isOtherSopItem).forEach(it => addOther(asOtherSopItem(it)));
    OTHER_SOPS.forEach(it => addOther(asOtherSopItem(it)));

    const docs = stored.filter(it => !isTrainingItem(it) && !isOtherSopItem(it));
    const training = [];
    const seen = {};
    const addTraining = (it) => {
      const key = it.kind === 'video' ? (ytId(it.url) || String(it.url || '')) : String(it.url || '');
      if (!key || seen[key]) return;
      seen[key] = true;
      training.push(it);
    };
    stored.filter(it => isTrainingItem(it) && !isOtherSopItem(it)).forEach(it => addTraining(asTrainingItem(it)));
    TRAINING_CURRICULUM.forEach(it => addTraining(asTrainingItem(it, it.group)));

    const total = docs.length + training.length + other.length;
    $('lib-count').textContent = total
      ? total + ' item' + (total === 1 ? '' : 's') : '';
    if (!total) {
      body.innerHTML = '<p class="detail-empty">Nothing has been filed here yet. The service desk adds the manuals, checklists and training videos for each platform.</p>';
      return;
    }

    const models = PORTAL_ORDER.slice();
    docs.forEach(it => {
      const k = libSkuKey(it.sku);
      if (k !== 'General' && models.indexOf(k) < 0) models.push(k);
    });
    if (docs.some(it => libSkuKey(it.sku) === 'General')) models.push('General');

    const modelHtml = models.map(model => {
      const mine = docs.filter(it => libSkuKey(it.sku) === model);
      const cats = LIB_CATEGORIES.filter(cat => cat !== 'Training Videos').map(cat => {
        const rows = mine.filter(it => libCategory(it) === cat);
        return '<div class="lib-group"><h3>' + esc(cat) +
          '<span class="lib-n">' + rows.length + '</span></h3>' +
          (rows.length
            ? '<ul class="lib-list">' + rows.map(libItemHtml).join('') + '</ul>'
            : '<p class="detail-empty">To be uploaded.</p>') +
          '</div>';
      }).join('');
      return '<details class="lib-model" data-model="' + esc(model) + '" open>' +
        '<summary class="lib-model-name">' + esc(model) + '</summary>' + cats + '</details>';
    }).join('');

    const groups = [];
    training.forEach(it => {
      const name = it.group || 'Training videos';
      let bucket = groups.find(g => g.name === name);
      if (!bucket) { bucket = { name: name, items: [] }; groups.push(bucket); }
      bucket.items.push(it);
    });
    const trainingHtml = training.length
      ? '<details class="lib-model lib-training" id="lib-training" data-model="TRAINING VIDEOS" open>' +
          '<summary class="lib-model-name">Training Videos</summary>' +
          groups.map(g =>
            '<div class="lib-group"><h3>' + esc(g.name) +
              '<span class="lib-n">' + g.items.length + '</span></h3>' +
              '<ul class="lib-list">' + g.items.map(libItemHtml).join('') + '</ul></div>'
          ).join('') +
        '</details>'
      : '';

    const otherHtml = other.length
      ? '<details class="lib-model lib-other-sop" id="lib-other-sop" data-model="OTHER SOP" open>' +
          '<summary class="lib-model-name">Other SOP</summary>' +
          '<div class="lib-group"><h3>Standard operating procedures' +
            '<span class="lib-n">' + other.length + '</span></h3>' +
            '<ul class="lib-list">' + other.map(libItemHtml).join('') + '</ul></div>' +
        '</details>'
      : '';

    body.innerHTML = modelHtml + trainingHtml + otherHtml;
  }
  // ── Your details: addresses and contacts ─────────────────────────────────────
  // The rows are edited in place and posted as one list on Save. Nothing saves itself:
  // a half-typed address is worse than the old one, and an autosave on every keystroke
  // against a store that costs a third of a second per operation is a store that
  // flickers for every letter typed.
  const ADDR_KEYS = ['label', 'text'];
  const CONT_KEYS = ['name', 'role', 'phone', 'email'];
  const ADDR_PH   = ['Label — head office, warehouse…', 'Full address with PIN code'];
  const CONT_PH   = ['Name', 'Role — operations, pilot…', 'Phone', 'Email'];

  function detailRow(kind, keys, ph, row, i) {
    return '<div class="detail-row">' + keys.map((k, j) =>
      '<input type="text" data-k="' + k + '" value="' + esc(row[k] || '') +
      '" placeholder="' + esc(ph[j] || '') + '" aria-label="' + esc(ph[j] || k) +
      '" autocomplete="off">').join('') +
      '<button type="button" class="detail-del" data-del="' + kind + '" data-i="' + i +
      '" aria-label="Remove this row">Remove</button></div>';
  }

  function paintAddAddresses() {
    const host = $('add-addr-rows');
    if (!host) return;
    host.innerHTML = DETAIL_ADDRS.map((text, i) =>
      '<div class="add-addr-row" data-i="' + i + '">' +
        '<label>Additional address ' + (i + 1) + '</label>' +
        '<textarea data-k="text" placeholder="Full address with PIN code">' + esc(text || '') + '</textarea>' +
        '<button type="button" class="detail-del" data-del-addr="' + i + '" aria-label="Remove this address">Remove</button>' +
      '</div>').join('');
    const empty = $('add-addr-empty');
    if (empty) empty.hidden = DETAIL_ADDRS.length > 0;
  }

  function paintContacts() {
    const c = PROFILE.contacts || [];
    const rows = $('cont-rows');
    if (rows) rows.innerHTML = c.map((r, i) => detailRow('cont', CONT_KEYS, CONT_PH, r, i)).join('');
    const empty = $('cont-empty');
    if (empty) empty.hidden = c.length > 0;
  }

  function renderDetails(reloadAddrs) {
    const cn = document.getElementById('company-name');
    if (cn) cn.textContent = (ME && ME.customerOf) ? 'Company: ' + ME.customerOf : '';
    const d = PROFILE.details || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ''; };
    set('co-name', d.companyName || (ME && ME.customerOf));
    set('co-gst', d.gst); set('co-egca', d.egcaId);
    set('co-phone', d.contactPhone); set('co-email', d.contactEmail);
    set('co-reg-address', d.registeredAddress);
    if (reloadAddrs !== false) {
      DETAIL_ADDRS = (d.additionalAddresses instanceof Array ? d.additionalAddresses.slice() : []);
      if (!DETAIL_ADDRS.length && d.additionalAddress) DETAIL_ADDRS = [d.additionalAddress];
    }
    paintAddAddresses();
    paintContacts();

    // A failed read leaves the form EMPTY, so pressing Save would send empty lists and
    // delete the profile. The button is the thing that has to know.
    const ok = !!(PORTAL_DATA && PORTAL_DATA.profile);
    $('profile-save').disabled = !ok;
    if (!ok) $('profile-msg').textContent = 'Your details could not be loaded, so saving is turned off — reload the page, and tell the desk if it keeps happening.';
  }

  // What is typed, not what was loaded. A row with every box blank is not sent: the
  // backend drops empty rows anyway, and sending them would be a request that says
  // "delete this" with nothing typed in its place.
  function collectRows(sel, keys) {
    const out = [];
    document.querySelectorAll(sel + ' .detail-row').forEach(row => {
      const one = {}, has = keys.some(k => {
        const el = row.querySelector('[data-k="' + k + '"]');
        one[k] = el ? el.value.trim() : '';
        return !!one[k];
      });
      if (has) out.push(one);
    });
    return out;
  }

  // ── Your aircraft, and the UIN certificate ───────────────────────────────────
  const FLEET_IMAGES = {
    SIGMA25G: 'https://media-inspect.indrones.com/ind/assets/enterprise/images/drone-thumbnails/s25g-iso-top-bg.webp',
    SIGMA25PRO: 'https://media-inspect.indrones.com/ind/assets/enterprise/images/drone-thumbnails/s25pro-iso-top-bg.webp',
    SIGMA100: 'https://media-inspect.indrones.com/ind/assets/enterprise/images/drone-thumbnails/s100-iso-top-bg.webp'
  };
  function renderFleet() {
    const panel = $('fleet-panel-list');
    const f = PROFILE.fleet || [];
    const certified = ((PORTAL_DATA && PORTAL_DATA.certified) || []).map(libNorm);
    if ($('fleet-panel-empty')) $('fleet-panel-empty').hidden = f.length > 0;
    if ($('fleet-panel-count')) $('fleet-panel-count').textContent = f.length ? f.length + ' aircraft' : '';
    if (!panel) return;
    panel.innerHTML = f.map(x => {
      const isCert = certified.indexOf(libNorm(x.model)) >= 0;
      const img = FLEET_IMAGES[libNorm(x.model)] || '';
      return '<article class="fleet-card fleet-visual">' +
        (img
          ? '<img class="fleet-photo" src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">'
          : '<span class="fleet-photo fleet-photo-empty" aria-hidden="true"></span>') +
        '<b class="fleet-model">' + esc(x.model || 'UAS') + '</b>' +
        '<span>SN ' + esc(x.sn || '-') + '</span>' +
        (x.uin ? '<span>UIN ' + esc(x.uin) + '</span>' : (isCert ? '<span>UIN not on file</span>' : '')) +
        (x.cert ? '<a href="' + esc(x.cert) + '" target="_blank" rel="noopener noreferrer">UIN certificate &#8599;</a>'
                : (isCert ? '<span>Certificate not on file</span>' : '')) +
        '</article>';
    }).join('');
  }

  async function loadPortalUsers() {
    const host = $('portal-users-body');
    if (!host) return;
    host.innerHTML = '<p class="detail-empty">Reading approved users…</p>';
    const res = await apiGet('portalUsers');
    if (!res || res.status !== 'ok') {
      if (isUnauthorized(res)) { forget(); location.replace(appLoginUrl()); return; }
      host.innerHTML = '<p class="error-box">' + esc(msgOf(res)) + '</p>';
      return;
    }
    const rows = res.users || [];
    host.innerHTML =
      '<div class="user-list">' + rows.map(u =>
        '<div class="user-row" data-email="' + esc(u.email) + '">' +
          '<div class="user-main"><b>' + esc(u.name || u.email) + '</b><span>' + esc(u.email) + '</span></div>' +
          (u.official ? '<span class="user-official">Official contact</span>' : '') +
          '<input class="form-input user-name" value="' + esc(u.name || '') + '" placeholder="Name" ' + (u.official ? 'disabled' : '') + '>' +
          '<input class="form-input user-phone" value="' + esc(u.phone || '') + '" placeholder="Contact number">' +
          '<select class="form-input user-status" ' + (u.official ? 'disabled' : '') + '>' +
            '<option value="active"' + (u.status === 'active' ? ' selected' : '') + '>Active</option>' +
            '<option value="inactive"' + (u.status === 'inactive' ? ' selected' : '') + '>Inactive</option>' +
          '</select>' +
          '<button type="button" class="btn btn-sm user-save">Save</button>' +
        '</div>').join('') + '</div>' +
      '<div class="user-add">' +
        '<h3>Add an approved user</h3>' +
        '<div class="report-grid two">' +
          '<input id="user-new-name" class="form-input" placeholder="Name">' +
          '<input id="user-new-phone" class="form-input" placeholder="Contact number">' +
          '<input id="user-new-email" class="form-input" type="email" placeholder="Email ID">' +
        '</div>' +
        '<button type="button" class="btn btn-primary" id="user-add-btn">+ Add user</button>' +
        '<p class="msg" id="user-msg" aria-live="polite"></p>' +
      '</div>';
    host.querySelectorAll('.user-row .user-save').forEach(btn => {
      btn.addEventListener('click', () => {
        const row = btn.closest('.user-row');
        savePortalUser({
          action: 'update', email: row.dataset.email,
          name: row.querySelector('.user-name').value,
          phone: row.querySelector('.user-phone').value,
          status: row.querySelector('.user-status').value
        });
      });
    });
    const add = $('user-add-btn');
    if (add) add.addEventListener('click', () => {
      savePortalUser({
        action: 'add',
        email: $('user-new-email').value,
        name: $('user-new-name').value,
        phone: $('user-new-phone').value
      });
    });
  }

  async function savePortalUser(fields) {
    const msg = $('user-msg');
    const res = await apiPost('savePortalUser', fields);
    if (!res || res.status !== 'ok') {
      if (msg) { msg.className = 'msg err'; msg.textContent = msgOf(res); }
      return;
    }
    await loadPortalUsers();
    const m2 = $('user-msg');
    if (m2) { m2.className = 'msg ok'; m2.textContent = 'Saved — CR has been notified.'; }
  }
  function renderWarranty() {
    const host = $('warranty-links');
    if (!host) return;
    const docs = ((PORTAL_DATA && PORTAL_DATA.library) || []).filter(it => it.category === 'Warranty');
    host.hidden = !docs.length;
    host.innerHTML = docs.length
      ? '<span>Warranty clauses</span>' + docs.map(it =>
          '<a href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.label) + '</a>').join('')
      : '';
  }
  function renderCompliance() {
    const host = $('compliance-docs');
    if (!host) return;
    const docs = ((PORTAL_DATA && PORTAL_DATA.library) || []).filter(it =>
      ['eGCA Signup SOP', 'Certificate of Conformity'].indexOf(it.category) >= 0);
    const certs = (PROFILE.fleet || []).filter(f => f.cert);
    const bits = [];
    if (certs.length) {
      bits.push('<div class="lib-group"><h3>UIN certificates</h3><ul class="lib-list">' +
        certs.map(f => '<li><a class="lib-item" href="' + esc(f.cert) + '" target="_blank" rel="noopener noreferrer">' +
          '<b>' + esc(f.sn || 'UIN certificate') + '</b><span>' + esc(f.model || '') + ' · UIN certificate</span></a></li>').join('') +
        '</ul></div>');
    }
    if (docs.length) {
      bits.push('<div class="lib-group"><h3>Compliance documents</h3><ul class="lib-list">' +
        docs.map(libItemHtml).join('') + '</ul></div>');
    }
    host.innerHTML = bits.join('') || '<p class="detail-empty">Compliance documents and UIN certificates will appear here when uploaded.</p>';
  }

  function renderMandates() {
    const host = $('mandates-docs');
    if (!host) return;
    const docs = ((PORTAL_DATA && PORTAL_DATA.library) || []).filter(it => it.category === 'Service Bulletin');
    const acks = (PORTAL_DATA && PORTAL_DATA.profile && PORTAL_DATA.profile.acknowledgements) || [];
    const sb = docs.length
      ? '<div class="lib-group"><h3>Service bulletins</h3><ul class="lib-list">' + docs.map(libItemHtml).join('') + '</ul></div>'
      : '<div class="lib-group"><h3>Service bulletins</h3><p class="detail-empty">No service bulletins published yet.</p></div>';
    const ack = '<div class="lib-group"><h3>Acknowledgements</h3>' + (acks.length
      ? '<ul class="lib-list">' + acks.map(a =>
          '<li><div class="ack-row"><b>' + esc(a.title || 'Acknowledgement') + '</b>' +
          '<span>' + esc(a.serial || '') + '</span>' +
          (a.signedAt
            ? '<span class="ack-signed">Signed by ' + esc(a.signerName || a.signedBy) + ' on ' + esc(a.signedAt) + '</span>' +
              (a.signedUrl ? '<a class="btn btn-sm" href="' + esc(a.signedUrl) + '" target="_blank" rel="noopener">Open signed PDF</a>' : '')
            : '<button type="button" class="btn btn-sm ack-sign" data-ack-id="' + esc(a.id) + '">Sign acknowledgement</button>') +
          '</div></li>').join('') + '</ul>'
      : '<p class="detail-empty">No acknowledgement has been issued for your fleet yet.</p>') + '</div>';
    host.innerHTML = sb + ack;
    host.querySelectorAll('.ack-sign').forEach(btn => {
      btn.addEventListener('click', async () => {
        const name = prompt('Type your full name to sign this acknowledgement:');
        if (!name) return;
        const r = await apiPost('signAcknowledgement', { id: btn.dataset.ackId, signerName: name });
        if (!r || r.status !== 'ok') { alert(msgOf(r)); return; }
        await loadPortal();
      });
    });
  }
  // ── Announcements: service bulletins by UAS model ───────────────────────────
  const ANN_MODELS = ['SIGMA25G', 'SIGMA 100', 'SIGMA 25 PRO'];
  function renderAnnouncements() {
    const host = $('ann-models');
    if (!host) return;
    const all = (PORTAL_DATA && PORTAL_DATA.bulletins) || [];
    host.innerHTML = ANN_MODELS.map(model => {
      const rows = all.filter(b => libSkuKey(b.model || b.sku) === model);
      const list = rows.length
        ? '<ul hidden>' + rows.map(b =>
            '<li>' + (b.date ? esc(b.date) + ' — ' : '') +
            (b.url ? '<a href="' + esc(b.url) + '" target="_blank" rel="noopener noreferrer">' +
                     esc(b.title || 'Service bulletin') + '</a>'
                   : esc(b.title || 'Service bulletin')) + '</li>').join('') + '</ul>'
        : '<ul hidden><li>No service bulletins published for this model yet.</li></ul>';
      return '<article class="ann-model">' +
        '<button type="button" data-ann-model="' + esc(model) + '">' +
        '<span>' + esc(model) + '</span><span>' + rows.length + '</span></button>' + list + '</article>';
    }).join('');
    host.querySelectorAll('[data-ann-model]').forEach(btn => {
      btn.addEventListener('click', () => {
        const ul = btn.parentElement.querySelector('ul');
        if (ul) ul.hidden = !ul.hidden;
      });
    });
  }
  // ── The CR contact ───────────────────────────────────────────────────────────
  // The person, from the store — never a name written into this page, because this
  // file is published. If nothing is configured yet the card is simply absent and the
  // desk's own buttons above it still work.
  function renderContact() {
    const cr   = (PORTAL_DATA && PORTAL_DATA.cr) || {};
    const card = $('cr-card');
    if (!cr.name && !cr.email && !cr.whatsapp) { card.hidden = true; return; }
    card.hidden = false;
    card.innerHTML =
      '<span class="cr-avatar"><img src="assets/icon-mark.png" alt=""></span>' +
      '<span class="cr-role">Your Customer Relations contact</span>' +
      '<span class="cr-name">' + esc(cr.name || 'Customer Relations') + '</span>' +
      '<div class="cr-acts">' +
        (cr.whatsapp ? '<a class="btn" href="https://wa.me/' + esc(cr.whatsapp) + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
        (cr.email ? '<a class="btn" href="mailto:' + esc(cr.email) + '">Email</a>' : '') +
      '</div>' +
      '<p class="card-note">Reach them when a ticket is stuck or something needs a decision at our end. For a new requirement, the desk line above is the faster door.</p>';

    if (cr.whatsapp) {
      const wa = $('contact-wa');
      if (wa) wa.href = 'https://wa.me/' + cr.whatsapp;
    }
  }

  // ── IIRA's answer tree ───────────────────────────────────────────────────────
  // The quick answers are a fixed tree. The guided intake is a local state machine:
  // one question at a time, English or Hindi, skip optional questions, and finally
  // the SAME createIR call the form makes. No model, no API key, no token cost.
  const BOT = {
    start: {
      say: { en: 'How can I assist you?', hi: 'मैं आपकी कैसे सहायता कर सकती हूँ?' },
      choices: [
        [{ en: 'Raise a support request', hi: 'सहायता अनुरोध दर्ज करें' }, 'raise'],
        [{ en: 'Check ticket status', hi: 'टिकट की स्थिति देखें' }, 'status'],
        [{ en: 'Product library', hi: 'प्रोडक्ट लाइब्रेरी' }, 'manual'],
        [{ en: 'Contact the support desk', hi: 'सहायता डेस्क से संपर्क करें' }, 'person']
      ]
    },
    raise: {
      say: {
        en: 'I can help you complete the customer support form here, one question at a time, in English or Hindi. You may also open the form directly.',
        hi: 'मैं यहीं, एक-एक प्रश्न के साथ ग्राहक सहायता फ़ॉर्म भरने में मदद कर सकती हूँ — अंग्रेज़ी या हिंदी में। आप सीधे फ़ॉर्म भी खोल सकते हैं।'
      },
      choices: [
        [{ en: 'Start guided form', hi: 'मार्गदर्शित फ़ॉर्म शुरू करें' }, 'intake'],
        [{ en: 'Open the form', hi: 'फ़ॉर्म खोलें' }, 'form'],
        [{ en: 'Go back', hi: 'वापस' }, 'start']
      ]
    },
    status: {
      say: {
        en: 'Your support tickets are listed below. Open a ticket to view its current stage and the notes recorded by the support desk.',
        hi: 'आपके सहायता टिकट नीचे सूचीबद्ध हैं। किसी टिकट को खोलकर उसकी वर्तमान स्थिति और सहायता डेस्क के नोट्स देखें।'
      },
      choices: [
        [{ en: 'Open IR History', hi: 'IR इतिहास खोलें' }, 'history'],
        [{ en: 'Go back', hi: 'वापस' }, 'start']
      ]
    },
    manual: {
      say: {
        en: 'Product manuals, checklists and training videos are available in the Product library, organised by platform. If a document is missing, the support desk can provide it.',
        hi: 'प्रोडक्ट मैनुअल, चेकलिस्ट और ट्रेनिंग वीडियो प्रोडक्ट लाइब्रेरी में प्लेटफ़ॉर्म के अनुसार उपलब्ध हैं। कोई दस्तावेज़ न मिले तो सहायता डेस्क उसे उपलब्ध करा सकता है।'
      },
      choices: [
        [{ en: 'Open the product library', hi: 'प्रोडक्ट लाइब्रेरी खोलें' }, 'library'],
        [{ en: 'Go back', hi: 'वापस' }, 'start']
      ]
    },
    person: {
      say: {
        en: 'For an active ticket, your Customer Relations contact is available in the Business enquiry tile via WhatsApp or email. For a new requirement, please contact the support desk.',
        hi: 'सक्रिय टिकट के लिए आपका Customer Relations संपर्क Business enquiry टाइल में WhatsApp या ईमेल से उपलब्ध है। नई आवश्यकता के लिए कृपया सहायता डेस्क से संपर्क करें।'
      },
      choices: [
        [{ en: 'Open your contact', hi: 'अपना संपर्क खोलें' }, 'contact'],
        [{ en: 'Go back', hi: 'वापस' }, 'start']
      ]
    }
  };

  const INTAKE_KEY = 'ipbc_iira_intake_v1';
  const intakeDraftKey = () => INTAKE_KEY + '::' + (((ME && ME.email) || (storedMe() && storedMe().email) || '').toLowerCase().trim() || 'anon');
  const INTAKE_LANG_KEY = 'ipbc_iira_lang';
  const INTAKE_SPEAK_KEY = 'ipbc_iira_speak';
  const INTAKE_VOICE_ACK = 'ipbc_iira_voice_ack';
  // The name is written IIRA but spoken "AA-YE-RA". SpeechSynthesis has no SSML or
  // phonetic input, so a respelling is the only honest way to stop it spelling the
  // letters out. The screen still says IIRA; only the voice says Aayera.
  const IIRA_SPOKEN = 'Aayera';
  const INTAKE_TYPES = [
    { value: 'A Crash Related Support', en: 'A Crash Related Support', hi: 'दुर्घटना से संबंधित सहायता', aliases: ['crash', 'accident', 'fell', 'dropped', 'gir', 'gira', 'दुर्घटना', 'क्रैश'] },
    { value: 'Problems or Issues Without Crash', en: 'Problems or Issues Without Crash', hi: 'बिना दुर्घटना की समस्या या शिकायत', aliases: ['problem', 'issue', 'error', 'not crash', 'battery', 'motor', 'gps', 'समस्या', 'खराबी'] },
    { value: 'Any Other Assistance', en: 'Any Other Assistance', hi: 'कोई अन्य सहायता', aliases: ['other', 'anything else', 'अन्य', 'कुछ और'] },
    { value: 'Service/Maintenance (Under-Warranty)', en: 'Service / Maintenance (Under-Warranty)', hi: 'सर्विस / मेंटेनेंस (वारंटी के अंतर्गत)', aliases: ['service', 'maintenance', 'warranty', 'सर्विस', 'वारंटी'] },
    { value: 'Service/Maintenance (Out Of Warranty)', en: 'Service / Maintenance (Out of Warranty)', hi: 'सर्विस / मेंटेनेंस (वारंटी के बाहर)', aliases: ['out of warranty', 'paid service', 'वारंटी के बाहर'] }
  ];
  const INTAKE_TEAMS = [
    { value: 'QC/Testing Team', en: 'QC / Testing Team', hi: 'QC / टेस्टिंग टीम' },
    { value: 'R&D Team', en: 'R&D Team', hi: 'R&D टीम' },
    { value: 'Operations Team', en: 'Operations Team', hi: 'ऑपरेशंस टीम' }
  ];

  const IIRA = {
    lang: 'en',
    speak: false,
    active: false,
    stepId: 'language',
    draft: null,
    files: [],
    editing: false,
    lastPrompt: '',
    currentStep: null,
    voice: null,
    voiceMode: '',
    voiceHeard: false
  };
  try {
    if (localStorage.getItem(INTAKE_LANG_KEY) === 'hi') IIRA.lang = 'hi';
    IIRA.speak = localStorage.getItem(INTAKE_SPEAK_KEY) === '1';
  } catch (e) { /* storage blocked */ }

  // ── Voice selection ────────────────────────────────────────────────────────
  // SpeechSynthesis exposes no gender metadata, so this is a name/locale heuristic
  // that prefers known female, natural/enhanced voices. It is deliberately generous:
  // an unfamiliar female voice is still better than the platform default, and a male
  // voice is only used when nothing else exists.
  const IIRA_FEMALE = /(female|woman|swara|neerja|veena|lekha|kalpana|heera|samantha|karen|moira|tessa|fiona|serena|kate|sonia|libby|allison|susan|zoe|ava|aria|jenny|michelle|natasha|emma|olivia|sophia|priya|ananya|ishita|google uk english female|google us english)/i;
  const IIRA_MALE = /(male|\bman\b|rishi|ravi|prabhat|hemant|david|mark|george|alex|daniel|fred|aaron|arthur|\btom\b|\bguy\b|google uk english male)/i;
  let _iiraVoices = [];
  let _iiraVoice = null;
  let _iiraVoicesWired = false;

  function iiraChooseVoice(lang) {
    const all = (window.speechSynthesis && window.speechSynthesis.getVoices()) || _iiraVoices || [];
    if (!all.length) return null;
    const want = String(lang || 'en-IN').toLowerCase();
    const base = want.slice(0, 2);
    const exact = all.filter(v => String(v.lang || '').toLowerCase() === want);
    const family = all.filter(v => String(v.lang || '').toLowerCase().indexOf(base) === 0);
    const pool = exact.length ? exact : (family.length ? family : all);
    const scored = pool.map(v => {
      let score = 0;
      if (String(v.lang || '').toLowerCase() === want) score += 60;
      else if (String(v.lang || '').toLowerCase().indexOf(base) === 0) score += 35;
      if (IIRA_FEMALE.test(v.name)) score += 50;
      if (IIRA_MALE.test(v.name)) score -= 80;
      if (/(natural|neural|enhanced|premium|online|siri)/i.test(v.name)) score += 30;
      if (v.localService) score += 8;
      if (/google/i.test(v.name)) score += 6;
      return { v, score };
    }).sort((a, b) => b.score - a.score);
    return scored[0] ? scored[0].v : null;
  }

  function iiraPickVoice() {
    const want = IIRA.lang === 'hi' ? 'hi-IN' : 'en-IN';
    _iiraVoice = iiraChooseVoice(want) || iiraChooseVoice(IIRA.lang === 'hi' ? 'hi' : 'en') || null;
    iiraUpdateSpeakButton();
  }

  function iiraLoadVoices() {
    if (!('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (voices && voices.length) { _iiraVoices = voices; iiraPickVoice(); return; }
    if (_iiraVoicesWired) return;
    _iiraVoicesWired = true;
    // Safari/iOS populate the list asynchronously; voiceschanged is the only signal.
    window.speechSynthesis.addEventListener('voiceschanged', () => {
      _iiraVoices = window.speechSynthesis.getVoices();
      iiraPickVoice();
    });
  }

  const iiraT = (en, hi) => IIRA.lang === 'hi' ? hi : en;
  const iiraPick = obj => (obj && (obj[IIRA.lang] || obj.en)) || '';
  const iiraToday = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const iiraAddDays = n => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const iiraStaff = () => !(ME && ME.customerOf);
  const iiraEmployee = () => /@indrones\.com$/i.test((ME && ME.email) || '');
  const iiraFleet = () => (ME && ME.customerOf && Array.isArray(PROFILE.fleet))
    ? PROFILE.fleet.filter(f => f && f.sn) : [];

  function iiraDefaults() {
    const c = (PROFILE.contacts || [])[0] || {};
    return {
      fleetIndex: null,
      model: '',
      serialSuffix: '',
      serialFull: '',
      accessory: '',
      date: iiraToday(),
      time: '',
      desc: '',
      type: '',
      loc: '',
      phone: String(c.phone || '').replace(/[^\d+]/g, ''),
      spoc: String(c.name || (ME && ME.name) || '').trim(),
      courier: '',
      team: '',
      company: ''
    };
  }

  function iiraSteps() {
    const a = IIRA.draft || iiraDefaults();
    const fleet = iiraFleet();
    const steps = [];
    steps.push({ id: 'language', kind: 'choice' });
    if (fleet.length) steps.push({ id: 'fleet', field: 'fleetIndex', kind: 'choice', required: true });
    const manual = !fleet.length || a.fleetIndex === -1;
    if (manual) {
      steps.push({ id: 'model', field: 'model', kind: 'choice', required: true });
      if (a.model) {
        if (reportIsAccessory(a.model)) steps.push({ id: 'accessory', field: 'accessory', kind: 'text', required: true });
        else if (!reportNoSerial(a.model)) steps.push({ id: 'serial', kind: 'text', required: true });
      }
    }
    steps.push({ id: 'date', field: 'date', kind: 'date', optional: true });
    steps.push({ id: 'time', field: 'time', kind: 'time', optional: true });
    steps.push({ id: 'desc', field: 'desc', kind: 'text', multiline: true, required: true });
    steps.push({ id: 'type', field: 'type', kind: 'choice', required: true });
    if (iiraEmployee()) steps.push({ id: 'team', field: 'team', kind: 'choice', required: true });
    if (iiraStaff()) steps.push({ id: 'company', field: 'company', kind: 'text', required: true });
    steps.push({ id: 'loc', field: 'loc', kind: 'text', multiline: true, optional: true });
    steps.push({ id: 'phone', field: 'phone', kind: 'tel', optional: true });
    steps.push({ id: 'spoc', field: 'spoc', kind: 'text', optional: true });
    steps.push({ id: 'courier', field: 'courier', kind: 'text', optional: true });
    steps.push({ id: 'evidence', kind: 'evidence', optional: true });
    steps.push({ id: 'review', kind: 'review' });
    return steps;
  }

  function iiraStepLabel(step) {
    const map = {
      language: iiraT('Language', 'भाषा'),
      fleet: iiraT('Aircraft', 'विमान'),
      model: iiraT('Product', 'उत्पाद'),
      serial: iiraT('Serial number', 'सीरियल नंबर'),
      accessory: iiraT('Accessory', 'एक्सेसरी'),
      date: iiraT('Incident date', 'घटना की तारीख'),
      time: iiraT('Incident time', 'घटना का समय'),
      desc: iiraT('Problem', 'समस्या'),
      type: iiraT('Support needed', 'आवश्यक सहायता'),
      team: iiraT('Team', 'टीम'),
      company: iiraT('Customer', 'ग्राहक'),
      loc: iiraT('Location & weather', 'स्थान और मौसम'),
      phone: iiraT('Contact phone', 'संपर्क नंबर'),
      spoc: iiraT('Contact name', 'संपर्क नाम'),
      courier: iiraT('Courier', 'कूरियर'),
      evidence: iiraT('Evidence', 'सबूत'),
      review: iiraT('Review', 'जाँच')
    };
    return map[step.id] || step.id;
  }

  function iiraSerialPrefix(model) {
    return reportPrefixFor(model) || 'S-';
  }

  function iiraPrompt(step) {
    const a = IIRA.draft || {};
    switch (step.id) {
      case 'language':
        return iiraT('Select your preferred language.', 'अपनी पसंदीदा भाषा चुनें।');
      case 'fleet':
        return iiraT('Select the registered aircraft for this request.', 'इस अनुरोध के लिए पंजीकृत विमान चुनें।');
      case 'model':
        return iiraT('Select the product or UAS model.', 'उत्पाद या UAS मॉडल चुनें।');
      case 'serial':
        if (reportIsRs2(a.model)) return iiraT('Enter the RS2 serial number (format: RS2-001).', 'RS2 सीरियल नंबर दर्ज करें (फ़ॉर्मैट: RS2-001)।');
        if (reportFreeSerial(a.model)) return iiraT('Enter the full serial number as printed on the aircraft.', 'विमान पर लिखा पूरा सीरियल नंबर दर्ज करें।');
        return iiraT('Enter the last three digits of the UAS serial number. The model determines the prefix (' + iiraSerialPrefix(a.model) + ').', 'UAS सीरियल नंबर के अंतिम तीन अंक दर्ज करें। प्रीफ़िक्स मॉडल से तय होता है (' + iiraSerialPrefix(a.model) + ')।');
      case 'accessory':
        return iiraT('Enter the accessory or product name.', 'एक्सेसरी या उत्पाद का नाम दर्ज करें।');
      case 'date':
        return iiraT('Enter the incident date (YYYY-MM-DD). You may also say “yesterday” or “3 days ago”.', 'घटना की तारीख दर्ज करें (YYYY-MM-DD)। आप “कल” या “3 दिन पहले” भी कह सकते हैं।');
      case 'time':
        return iiraT('Enter the incident time (for example 16:30).', 'घटना का समय दर्ज करें (जैसे 16:30)।');
      case 'desc':
        return iiraT('Describe the problem or incident.', 'समस्या या घटना का विवरण दें।');
      case 'type': {
        const suggestion = iiraSuggestType(a.desc);
        return suggestion
          ? iiraT('Select the support required. Based on the description, “' + iiraTypeLabel(suggestion) + '” may apply.', 'आवश्यक सहायता चुनें। विवरण के आधार पर “' + iiraTypeLabel(suggestion) + '” लागू हो सकता है।')
          : iiraT('Select the support required.', 'आवश्यक सहायता चुनें।');
      }
      case 'team':
        return iiraT('Select your team.', 'अपनी टीम चुनें।');
      case 'company':
        return iiraT('Enter the customer company name.', 'ग्राहक कंपनी का नाम दर्ज करें।');
      case 'loc':
        return iiraT('Enter the incident location and weather conditions.', 'घटना का स्थान और मौसम की स्थिति दर्ज करें।');
      case 'phone':
        return iiraT('Enter the contact phone number.', 'संपर्क फ़ोन नंबर दर्ज करें।');
      case 'spoc':
        return iiraT('Enter the contact person’s name (SPOC).', 'संपर्क व्यक्ति का नाम (SPOC) दर्ज करें।');
      case 'courier':
        return iiraT('Enter the courier tracking ID or courier contact.', 'कूरियर ट्रैकिंग आईडी या कूरियर संपर्क दर्ज करें।');
      case 'evidence':
        return iiraT('Attach evidence files: photos, PDFs or logs.', 'सबूत फ़ाइलें संलग्न करें: फ़ोटो, PDF या लॉग।');
      case 'review':
        return iiraT('Review the report before submission. Use Edit to change any field.', 'भेजने से पहले रिपोर्ट की समीक्षा करें। कोई भी फ़ील्ड बदलने के लिए Edit का उपयोग करें।');
      default:
        return '';
    }
  }

  function iiraTypeLabel(value) {
    const hit = INTAKE_TYPES.find(t => t.value === value);
    return hit ? iiraPick(hit) : String(value || '');
  }

  function iiraSuggestType(desc) {
    const s = iiraNormalize(desc);
    if (!s) return '';
    if (/(crash|accident|fell|drop|gir|दुर्घटना|क्रैश)/.test(s)) return 'A Crash Related Support';
    if (/(service|maintenance|warranty|सर्विस|वारंटी)/.test(s)) return 'Service/Maintenance (Under-Warranty)';
    if (/(problem|issue|error|battery|charger|motor|propeller|gps|समस्या|खराबी|बैटरी)/.test(s)) return 'Problems or Issues Without Crash';
    return '';
  }

  function iiraChoices(step) {
    const a = IIRA.draft || {};
    if (step.id === 'language') {
      return [
        { value: 'en', label: 'English' },
        { value: 'hi', label: 'हिंदी' }
      ];
    }
    if (step.id === 'fleet') {
      const fleet = iiraFleet();
      const items = fleet.map((f, i) => ({
        value: String(i),
        label: f.sn + (f.model ? ' · ' + f.model : '') + (f.uin ? ' · UIN ' + f.uin : ''),
        aliases: [f.sn, f.model, f.uin].filter(Boolean)
      }));
      items.push({ value: '-1', label: iiraT('Not listed — enter the model', 'सूची में नहीं — मॉडल दर्ज करें') });
      return items;
    }
    if (step.id === 'model') {
      const aliases = {
        'SIGMA25G': ['25g', 'sigma25', 's25', 'सिग्मा 25'],
        'SIGMA 25 PRO': ['25 pro', 's25p', 'sigma25pro', 'सिग्मा 25 प्रो'],
        'SIGMA 100': ['100', 's100', 'sigma hundred', 'one hundred', 'सिग्मा 100'],
        'SIGMA 75': ['75', 's75', 'सिग्मा 75'],
        'OTHER - RS2': ['rs2', 'आरएस2'],
        'OTHER - AGISOFT': ['agisoft', 'एजीसॉफ्ट'],
        'OTHER - ACCESSORY': ['accessory', 'एक्सेसरी'],
        'STRIVER': ['स्ट्राइवर'],
        'TALON': ['टैलोन'],
        'HECTOR': ['हेक्टर'],
        'VECTOR': ['वेक्टर'],
        'FUJIN': ['फुजिन']
      };
      return REPORT_MODELS.map(m => ({ value: m.value, label: m.label, aliases: [m.value, m.prefix].concat(aliases[m.value] || []) }));
    }
    if (step.id === 'type') {
      const suggestion = iiraSuggestType(a.desc);
      const items = INTAKE_TYPES.map(t => ({
        value: t.value,
        label: iiraPick(t) + (t.value === suggestion ? iiraT('  (Suggested)', '  (सुझाव)') : ''),
        aliases: t.aliases
      }));
      if (suggestion) {
        const i = items.findIndex(x => x.value === suggestion);
        if (i > 0) items.unshift(items.splice(i, 1)[0]);
      }
      return items;
    }
    if (step.id === 'team') {
      return INTAKE_TEAMS.map(t => ({ value: t.value, label: iiraPick(t), aliases: [t.value] }));
    }
    return [];
  }

  function iiraValue(step) {
    const a = IIRA.draft || {};
    if (step.id === 'fleet') return a.fleetIndex === null ? '' : String(a.fleetIndex);
    if (step.id === 'model') return String(a.model || '');
    if (step.id === 'serial') {
      if (reportIsAccessory(a.model)) return String(a.accessory || '');
      if (reportIsRs2(a.model) || reportFreeSerial(a.model)) return String(a.serialFull || '');
      return String(a.serialSuffix || '');
    }
    if (step.id === 'accessory') return String(a.accessory || '');
    if (step.id === 'evidence') return IIRA.files.length ? 'files' : '';
    if (step.field) return String(a[step.field] || '');
    return '';
  }

  function iiraValueText(step) {
    const a = IIRA.draft || {};
    if (step.id === 'fleet') {
      const f = iiraFleet()[a.fleetIndex];
      return f ? (f.sn + (f.model ? ' · ' + f.model : '')) : iiraT('Not provided', 'नहीं दिया गया');
    }
    if (step.id === 'serial') {
      if (reportIsAccessory(a.model)) return a.accessory || '';
      if (reportIsRs2(a.model) || reportFreeSerial(a.model)) return a.serialFull || '';
      return a.serialSuffix ? iiraSerialPrefix(a.model) + a.serialSuffix : '';
    }
    if (step.id === 'type') return iiraTypeLabel(a.type);
    if (step.id === 'evidence') return IIRA.files.length
      ? IIRA.files.length + iiraT(' file(s)', ' फ़ाइल')
      : iiraT('Not provided', 'नहीं दिया गया');
    if (step.id === 'date' && a.date) return a.date;
    if (step.id === 'time' && a.time) return a.time;
    const v = step.field ? a[step.field] : '';
    return String(v || '').trim() || iiraT('Not provided', 'नहीं दिया गया');
  }

  function iiraNormalize(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[०-९]/g, d => String('०१२३४५६७८९'.indexOf(d)))
      .replace(/[.,!?;:'"“”‘’()[\]{}\-_/\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function iiraParseDate(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const s = iiraNormalize(raw);
    if (/(^| )(today|aaj|आज)( |$)/.test(s)) return iiraToday();
    if (/(^| )(yesterday|kal|कल)( |$)/.test(s)) return iiraAddDays(-1);
    if (/(^| )(day before yesterday|parso|परसों)( |$)/.test(s)) return iiraAddDays(-2);
    const ago = s.match(/(\d{1,3})\s*(day|days|din|दिन)\s*(ago|before|pehle|पहले)/);
    if (ago) return iiraAddDays(-Number(ago[1]));
    let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return iiraValidDate(+m[1], +m[2], +m[3]);
    m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      return iiraValidDate(y, +m[2], +m[1]);
    }
    const parsed = Date.parse(raw);
    if (!isNaN(parsed)) {
      const d = new Date(parsed);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    return null;
  }

  function iiraValidDate(y, m, d) {
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  function iiraParseTime(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const s = iiraNormalize(raw);
    const m = s.match(/(\d{1,2})(?:\s*:\s*(\d{1,2}))?\s*(am|pm|baje|बजे)?/);
    if (!m) return null;
    let h = Number(m[1]);
    const min = Math.min(59, Number(m[2] || 0));
    const mer = m[3] || '';
    if (/(pm|shaam|sham|शाम)/.test(s) && h < 12) h += 12;
    if (/(am|subah|सुबह)/.test(s) && h === 12) h = 0;
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    if (h < 0 || h > 23) return null;
    return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
  }

  const IIRA_NUMBERS = {
    one: 1, first: 1, ek: 1, 'एक': 1,
    two: 2, second: 2, do: 2, 'दो': 2,
    three: 3, third: 3, teen: 3, 'तीन': 3,
    four: 4, fourth: 4, char: 4, 'चार': 4,
    five: 5, fifth: 5, paanch: 5, 'पांच': 5,
    six: 6, sixth: 6, chhah: 6, 'छह': 6,
    seven: 7, seventh: 7, saat: 7, 'सात': 7,
    eight: 8, eighth: 8, aath: 8, 'आठ': 8,
    nine: 9, ninth: 9, nau: 9, 'नौ': 9,
    ten: 10, tenth: 10, das: 10, 'दस': 10
  };

  function iiraMatchChoice(transcript, items) {
    const text = iiraNormalize(transcript);
    if (!text) return null;
    const asNumber = /^\d+$/.test(text) ? Number(text) : IIRA_NUMBERS[text];
    if (asNumber && asNumber >= 1 && asNumber <= items.length) return items[asNumber - 1];
    let best = null;
    items.forEach(item => {
      const candidates = [item.label, item.value].concat(item.aliases || []);
      candidates.forEach(c => {
        const n = iiraNormalize(c);
        if (!n) return;
        if (text === n || text.indexOf(n) >= 0 || (n.indexOf(text) >= 0 && text.length >= 4)) {
          if (!best || n.length > best.n) best = { item, n };
        }
      });
    });
    return best ? best.item : null;
  }

  // Spoken navigation, locally. These are the words a person actually says, so
  // "skip", "back" and "repeat" work without a model.
  function iiraVoiceCommand(transcript) {
    const s = iiraNormalize(transcript);
    if (!s) return '';
    if (/(^| )(skip|next|chhod|chhodo|chhod do|छोड़ो|छोड़ें|छोड़ दो|aage|आगे)( |$)/.test(s)) return 'skip';
    if (/(^| )(back|previous|peeche|pichhe|पीछे)( |$)/.test(s)) return 'back';
    if (/(^| )(repeat|again|phir se|dobara|फिर से|दोबारा|दोहराओ)( |$)/.test(s)) return 'repeat';
    return '';
  }

  function iiraFirstMissing() {
    const steps = iiraSteps();
    for (const step of steps) {
      if (step.kind === 'review' || step.id === 'language') continue;
      if (step.required && !iiraValue(step)) return step.id;
    }
    return '';
  }

  function iiraValidate(step, raw) {
    const value = String(raw == null ? '' : raw).trim();
    const a = IIRA.draft || {};
    if (step.id === 'date') {
      if (!value) return { ok: true, value: '' };
      const d = iiraParseDate(value);
      if (!d) return { ok: false, error: iiraT('I could not read that date. Use YYYY-MM-DD, or say today / yesterday / 3 days ago.', 'तारीख समझ नहीं आई। YYYY-MM-DD लिखें, या आज / कल / 3 दिन पहले कहें।') };
      return { ok: true, value: d };
    }
    if (step.id === 'time') {
      if (!value) return { ok: true, value: '' };
      const t = iiraParseTime(value);
      if (!t) return { ok: false, error: iiraT('I could not read that time. Try 4:30 pm or 16:30.', 'समय समझ नहीं आया। 4:30 pm या 16:30 लिखें।') };
      return { ok: true, value: t };
    }
    if (step.id === 'phone') {
      if (!value) return { ok: true, value: '' };
      const digits = value.replace(/[^\d]/g, '');
      if (digits.length < 7 || digits.length > 15) return { ok: false, error: iiraT('Enter a phone number with 7 to 15 digits.', '7 से 15 अंकों का फ़ोन नंबर दर्ज करें।') };
      return { ok: true, value: digits };
    }
    if (step.id === 'serial') {
      if (!value) return { ok: false, error: iiraT('Enter the serial number, or go back and choose a different product.', 'सीरियल नंबर दर्ज करें, या पीछे जाकर दूसरा उत्पाद चुनें।') };
      if (reportIsRs2(a.model)) {
        const rs2 = value.toUpperCase().replace(/^RS2[-_ .]?/, 'RS2-');
        if (!/^RS2-(?!000)\d{3}$/.test(rs2)) return { ok: false, error: iiraT('Enter the RS2 serial like RS2-001.', 'RS2 सीरियल RS2-001 की तरह दर्ज करें।') };
        return { ok: true, value: rs2 };
      }
      if (reportFreeSerial(a.model)) return { ok: true, value: value };
      const digits = value.replace(/[^\d]/g, '');
      if (!/^[0-9]{1,3}$/.test(digits) || Number(digits) < 1) {
        return { ok: false, error: iiraT('Enter a number from 1 to 999. 000 is not valid.', '1 से 999 तक का नंबर दर्ज करें। 000 मान्य नहीं है।') };
      }
      return { ok: true, value: digits };
    }
    if (step.id === 'accessory') {
      if (!value) return { ok: false, error: iiraT('Name the accessory or product.', 'एक्सेसरी या उत्पाद का नाम बताइए।') };
      return { ok: true, value: value };
    }
    if (step.required && !value) {
      return { ok: false, error: iiraT('This question is required. Please provide an answer.', 'यह ज़रूरी है। कृपया इसका उत्तर दें।') };
    }
    return { ok: true, value: value };
  }

  function iiraStore(step, value) {
    const a = IIRA.draft;
    if (step.id === 'fleet') {
      a.fleetIndex = Number(value);
      if (a.fleetIndex >= 0) {
        const f = iiraFleet()[a.fleetIndex];
        a.model = f ? String(f.model || '').trim() : '';
      } else {
        a.model = '';
      }
      a.serialSuffix = '';
      a.serialFull = '';
      a.accessory = '';
      return;
    }
    if (step.id === 'model') {
      a.model = value;
      a.serialSuffix = '';
      a.serialFull = '';
      a.accessory = '';
      return;
    }
    if (step.id === 'serial') {
      if (reportIsRs2(a.model) || reportFreeSerial(a.model)) a.serialFull = value;
      else a.serialSuffix = value;
      return;
    }
    if (step.id === 'accessory') { a.accessory = value; return; }
    if (step.field) a[step.field] = value;
  }

  function iiraSave() {
    try {
      const a = IIRA.draft || {};
      const meaningful = a.model || a.desc || a.type || a.fleetIndex !== null ||
        a.serialSuffix || a.serialFull || a.accessory;
      if (!meaningful) { localStorage.removeItem(intakeDraftKey()); return; }
      localStorage.setItem(intakeDraftKey(), JSON.stringify({
        savedAt: Date.now(),
        lang: IIRA.lang,
        stepId: IIRA.stepId,
        editing: IIRA.editing,
        draft: IIRA.draft
      }));
    } catch (e) { /* storage blocked */ }
  }

  function iiraRead() {
    try {
      const d = JSON.parse(localStorage.getItem(intakeDraftKey()) || 'null');
      if (!d || !d.draft) return null;
      return d;
    } catch (e) { return null; }
  }

  function iiraDraftExists() {
    const d = iiraRead();
    if (!d) return false;
    const a = d.draft || {};
    return !!(a.model || a.desc || a.type || a.fleetIndex !== null || a.serialSuffix || a.serialFull || a.accessory);
  }

  function iiraClearDraft() {
    try { localStorage.removeItem(intakeDraftKey()); } catch (e) { /* ignore */ }
  }

  function iiraProgress(step, steps) {
    const el = $('chat-progress');
    if (!el) return;
    if (!step || step.id === 'review') {
      el.hidden = !IIRA.active;
      if (IIRA.active) {
        $('chat-progress-text').textContent = iiraT('Review', 'जाँच');
        $('chat-progress-bar').style.width = '100%';
      }
      return;
    }
    const i = steps.findIndex(s => s.id === step.id);
    const total = steps.filter(s => s.id !== 'review').length;
    const n = Math.min(total, i + 1);
    el.hidden = false;
    $('chat-progress-text').textContent = iiraT('Step ' + n + ' of ' + total + ' · ' + iiraStepLabel(step),
      'चरण ' + n + ' / ' + total + ' · ' + iiraStepLabel(step));
    $('chat-progress-bar').style.width = Math.round((n / total) * 100) + '%';
  }

  function iiraSetStep(id) {
    IIRA.stepId = id;
    IIRA.lastPrompt = '';
    iiraRender();
  }

  function iiraAdvance(fromId) {
    const steps = iiraSteps();
    const i = steps.findIndex(s => s.id === fromId);
    let next = i >= 0 ? steps[i + 1] : null;
    if (!next) {
      const missing = iiraFirstMissing();
      next = (missing && steps.find(s => s.id === missing)) || steps[steps.length - 1];
    }
    iiraSetStep(next.id);
  }

  function iiraBack() {
    if (IIRA.editing) {
      IIRA.editing = false;
      iiraSetStep('review');
      return;
    }
    const steps = iiraSteps();
    const i = steps.findIndex(s => s.id === IIRA.stepId);
    if (i > 0) iiraSetStep(steps[i - 1].id);
  }

  function iiraSkip(step) {
    if (!step.optional) return;
    if (step.id === 'evidence') IIRA.files = [];
    else iiraStore(step, '');
    chatSay(iiraT('Skipped', 'छोड़ दिया'), 'user');
    if (IIRA.editing) {
      IIRA.editing = false;
      IIRA.stepId = 'review';
      iiraSave();
      iiraRender();
    } else {
      iiraAdvance(step.id);
      iiraSave();
    }
  }

  function iiraAnswer(step, item) {
    if (!step || !item) return;
    if (step.id === 'language') {
      IIRA.lang = item.value === 'hi' ? 'hi' : 'en';
      try { localStorage.setItem(INTAKE_LANG_KEY, IIRA.lang); } catch (e) { /* ignore */ }
      iiraUpdateLangButton();
      chatSay(item.label, 'user');
      iiraAdvance('language');
      iiraSave();
      return;
    }
    const check = iiraValidate(step, item.value);
    if (!check.ok) { iiraNote(check.error); return; }
    iiraStore(step, check.value);
    chatSay(item.label || check.value, 'user');
    if (IIRA.editing) {
      // Editing a parent answer can make a NEW required question appear: changing the
      // model changes the serial question. Go there rather than returning to a review
      // that would only fail on submit.
      const steps2 = iiraSteps();
      const idx = steps2.findIndex(s => s.id === step.id);
      const next = idx >= 0 ? steps2[idx + 1] : null;
      if (next && next.id !== 'review' && next.required && !iiraValue(next)) {
        IIRA.stepId = next.id;
        iiraSave();
        iiraRender();
        return;
      }
      IIRA.editing = false;
      IIRA.stepId = 'review';
      iiraSave();
      iiraRender();
      return;
    }
    iiraAdvance(step.id);
    iiraSave();
  }

  function iiraEdit(id) {
    IIRA.editing = true;
    iiraSetStep(id);
  }

  function iiraFill(step) {
    const a = IIRA.draft || {};
    if (!step || !step.field) return '';
    if (step.id === 'serial') {
      if (reportIsRs2(a.model) || reportFreeSerial(a.model)) return a.serialFull || '';
      return a.serialSuffix || '';
    }
    return a[step.field] == null ? '' : String(a[step.field]);
  }

  function iiraNote(text) {
    const el = $('chat-note');
    if (!el) return;
    el.textContent = text || '';
    el.hidden = !text;
  }

  function iiraAutosize() {
    const input = $('chat-input');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(120, Math.max(38, input.scrollHeight)) + 'px';
  }

  function iiraUpdateSend() {
    const send = $('chat-send');
    const input = $('chat-input');
    if (!send || !input) return;
    const step = IIRA.currentStep;
    const usable = IIRA.active && step && step.kind !== 'choice' && input.value.trim().length > 0;
    send.disabled = !usable;
  }

  function iiraShowComposer(step) {
    const box = $('chat-compose');
    if (!box) return;
    box.hidden = false;
    const choiceMode = step.kind === 'choice';
    box.classList.toggle('choice-mode', choiceMode);
    const input = $('chat-input');
    const send = $('chat-send');
    const hint = $('chat-compose-hint');
    input.value = choiceMode ? '' : iiraFill(step);
    input.placeholder = step.kind === 'date'
      ? iiraT('YYYY-MM-DD', 'YYYY-MM-DD')
      : step.kind === 'time'
        ? iiraT('e.g. 16:30', 'जैसे 16:30')
        : step.kind === 'tel'
          ? iiraT('Phone number', 'फ़ोन नंबर')
          : iiraT('Type your answer, or tap the mic', 'अपना उत्तर लिखें, या माइक दबाएँ');
    if (hint) {
      hint.textContent = choiceMode
        ? iiraT('Select an option above, or use the microphone.', 'ऊपर से एक विकल्प चुनें, या माइक का उपयोग करें।')
        : step.kind === 'date'
          ? iiraT('Format: YYYY-MM-DD. Voice also accepts “yesterday” or “3 days ago”.', 'फ़ॉर्मैट: YYYY-MM-DD। वॉइस में “कल” या “3 दिन पहले” भी कह सकते हैं।')
          : step.kind === 'time'
            ? iiraT('Example: 16:30 or 4:30 pm.', 'उदाहरण: 16:30 या 4:30 pm।')
            : step.kind === 'tel'
              ? iiraT('Enter digits only.', 'केवल अंक दर्ज करें।')
              : iiraT('Type or use the microphone · English / हिंदी', 'लिखें या माइक का उपयोग करें · English / हिंदी');
    }
    send.hidden = choiceMode;
    iiraAutosize();
    iiraUpdateSend();
    if (!choiceMode) setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }, 30);
  }

  function iiraHideComposer() {
    const box = $('chat-compose');
    if (box) box.hidden = true;
    const send = $('chat-send');
    if (send) send.disabled = true;
  }

  function iiraAux(step, steps) {
    const box = $('chat-choices');
    const i = steps.findIndex(s => s.id === step.id);
    if (i > 0) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chat-aux'; b.textContent = iiraT('Go back', 'वापस');
      b.addEventListener('click', iiraBack);
      box.appendChild(b);
    }
    if (step.optional) {
      const s = document.createElement('button');
      s.type = 'button'; s.className = 'chat-aux'; s.textContent = iiraT('Skip', 'छोड़ें');
      s.addEventListener('click', () => iiraSkip(step));
      box.appendChild(s);
    }
  }

  function iiraScrollLog() {
    const log = $('chat-log');
    if (!log) return;
    setTimeout(() => { try { log.scrollTop = log.scrollHeight; } catch (e) { /* ignore */ } }, 30);
  }

  function iiraRender() {
    if (!IIRA.active) return;
    const steps = iiraSteps();
    let step = steps.find(s => s.id === IIRA.stepId);
    if (!step) {
      const missing = iiraFirstMissing();
      step = (missing && steps.find(s => s.id === missing)) || steps[steps.length - 1];
      IIRA.stepId = step.id;
    }
    IIRA.currentStep = step;
    iiraProgress(step, steps);
    iiraNote('');
    iiraHideComposer();
    const logEl = $('chat-log');
    if (logEl && step.kind !== 'review') logEl.querySelectorAll('.chat-review').forEach(el => el.remove());
    const choicesBox = $('chat-choices');
    if (choicesBox) {
      choicesBox.innerHTML = '';
      choicesBox.classList.remove('chat-review-bar', 'form-choices');
    }

    if (step.kind === 'review') {
      const reviewKey = 'review:' + IIRA.lang;
      if (IIRA.lastPrompt !== reviewKey) {
        iiraSpeak(iiraPrompt(step));
        IIRA.lastPrompt = reviewKey;
      }
      iiraReview();
      return;
    }

    const promptKey = IIRA.lang + ':' + step.id + ':' + (step.id === 'serial' ? IIRA.draft.model : '');
    if (promptKey !== IIRA.lastPrompt) {
      const text = iiraPrompt(step);
      chatSay(text);
      iiraSpeak(text);
      IIRA.lastPrompt = promptKey;
    }

    if (step.kind === 'choice') {
      const current = step.id === 'language' ? IIRA.lang : iiraValue(step);
      const items = iiraChoices(step).map(item => Object.assign({}, item, {
        current: String(item.value) === String(current)
      }));
      chatChoices(items, item => iiraAnswer(step, item), true);
      iiraAux(step, steps);
      iiraShowComposer(step);
      iiraScrollLog();
      return;
    }
    if (step.kind === 'evidence') {
      iiraEvidence(step, steps);
      iiraScrollLog();
      return;
    }
    chatChoices([], null);
    iiraAux(step, steps);
    iiraShowComposer(step);
    iiraScrollLog();
  }

  function iiraReview() {
    const log = $('chat-log');
    if (!log) return;
    log.querySelectorAll('.chat-review').forEach(el => el.remove());
    const steps = iiraSteps().filter(s => s.id !== 'language' && s.id !== 'review');
    const rows = steps.map(step => {
      const value = iiraValueText(step);
      return '<div class="chat-review-row">' +
        '<span class="chat-review-k">' + esc(iiraStepLabel(step)) + '</span>' +
        '<p class="chat-review-v">' + esc(value).replace(/\n/g, '<br>') + '</p>' +
        '<button type="button" class="chat-review-edit" data-edit="' + esc(step.id) + '">' + iiraT('Edit', 'बदलें') + '</button>' +
        '</div>';
    }).join('');
    const card = document.createElement('div');
    card.className = 'chat-review';
    card.innerHTML =
      '<b>' + iiraT('Review the report', 'रिपोर्ट की समीक्षा करें') + '</b>' +
      '<p class="chat-review-sub">' + iiraT('Use Edit to change any field.', 'कोई भी फ़ील्ड बदलने के लिए Edit का उपयोग करें।') + '</p>' +
      '<div class="chat-review-rows">' + rows + '</div>';
    log.appendChild(card);
    log.scrollTop = Math.max(0, card.offsetTop - log.offsetTop - 6);
    card.querySelectorAll('[data-edit]').forEach(b => {
      b.addEventListener('click', () => iiraEdit(b.getAttribute('data-edit')));
    });
    const box = $('chat-choices');
    if (!box) return;
    box.innerHTML = '';
    box.classList.add('chat-review-bar');
    const submit = document.createElement('button');
    submit.type = 'button'; submit.className = 'btn btn-primary'; submit.id = 'chat-submit';
    submit.textContent = iiraT('Submit report', 'रिपोर्ट भेजें');
    submit.addEventListener('click', iiraSubmit);
    const back = document.createElement('button');
    back.type = 'button'; back.className = 'chat-aux'; back.id = 'chat-review-back';
    back.textContent = iiraT('Go back', 'वापस');
    back.addEventListener('click', iiraBack);
    const reset = document.createElement('button');
    reset.type = 'button'; reset.className = 'chat-aux'; reset.id = 'chat-review-reset';
    reset.textContent = iiraT('Start over', 'फिर से शुरू');
    reset.addEventListener('click', () => {
      iiraClearDraft();
      IIRA.draft = iiraDefaults();
      IIRA.files = [];
      IIRA.editing = false;
      iiraSetStep('language');
    });
    box.appendChild(submit); box.appendChild(back); box.appendChild(reset);
  }

  function iiraEvidence(step, steps) {
    const box = $('chat-choices');
    if (!box) return;
    box.innerHTML = '';
    const add = (label, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chat-aux'; b.textContent = label;
      b.addEventListener('click', fn);
      box.appendChild(b);
    };
    add(iiraT('Attach files', 'फ़ाइलें जोड़ें'), () => $('chat-files').click());
    add(iiraT('Take a photo', 'फ़ोटो लें'), () => $('chat-camera').click());
    add(iiraT('Continue', 'आगे'), () => {
      chatSay(iiraT('Continue', 'आगे'), 'user');
      iiraAdvance(step.id);
    });
    add(iiraT('Skip', 'छोड़ें'), () => iiraSkip(step));
    if (steps.findIndex(s => s.id === step.id) > 0) add(iiraT('Back', 'पीछे'), iiraBack);
    if (IIRA.files.length) {
      const list = document.createElement('div');
      list.className = 'chat-attachments';
      IIRA.files.forEach((item, i) => {
        const row = document.createElement('div');
        row.className = 'chat-attachment';
        const name = document.createElement('span');
        name.textContent = item.file.name + ' · ' + Math.max(1, Math.round(item.file.size / 1024)) + ' KB';
        const rm = document.createElement('button');
        rm.type = 'button'; rm.className = 'chat-attachment-x'; rm.textContent = '×';
        rm.setAttribute('aria-label', 'Remove ' + item.file.name);
        rm.addEventListener('click', () => { IIRA.files.splice(i, 1); iiraRender(); });
        row.appendChild(name); row.appendChild(rm);
        list.appendChild(row);
      });
      box.appendChild(list);
    }
  }

  function iiraAddFiles(fileList) {
    const arr = Array.from(fileList || []);
    for (const file of arr) {
      if (file.size > 50 * 1024 * 1024) {
        iiraNote(iiraT(file.name + ' is larger than 50 MB.', file.name + ' 50 MB से बड़ी है।'));
        continue;
      }
      IIRA.files.push({ file });
    }
    iiraRender();
  }

  function iiraMatchItems(step) {
    return iiraChoices(step);
  }

  function iiraToggleVoice() {
    if (IIRA.voiceState || IIRA.voice) { iiraStopVoice(false); return; }
    const step = IIRA.currentStep;
    if (!step) return;
    const mode = step.kind === 'choice' ? 'choice' : 'text';
    iiraStartVoice(mode, step);
  }

  function iiraResetMic() {
    const mic = $('chat-mic');
    if (mic) {
      mic.classList.remove('is-listening', 'is-preparing');
      mic.setAttribute('aria-pressed', 'false');
      mic.title = 'Speak your answer';
    }
  }

  function iiraStartVoice(mode, step) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      iiraNote(iiraT('Voice input is not available in this browser. Please type your answer.', 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। कृपया अपना उत्तर लिखें।'));
      return;
    }
    iiraStopVoice(true);
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    try {
      if (!localStorage.getItem(INTAKE_VOICE_ACK)) {
        localStorage.setItem(INTAKE_VOICE_ACK, '1');
        iiraNote(iiraT('Voice uses your browser’s speech service; audio may be processed by the browser vendor. Nothing is stored by I-PASSBOOK.', 'वॉइस आपके ब्राउज़र की स्पीच सेवा का उपयोग करता है; ऑडियो ब्राउज़र विक्रेता द्वारा संसाधित हो सकता है। I-PASSBOOK कुछ संग्रहीत नहीं करता।'));
      }
    } catch (e) { /* storage blocked */ }
    const rec = new SR();
    rec.lang = IIRA.lang === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    const input = $('chat-input');
    const state = {
      rec: rec,
      mode: mode,
      step: step,
      base: (mode === 'text' && input) ? input.value : '',
      final: '',
      interim: '',
      heard: false,
      done: false,
      ignore: false
    };
    IIRA.voice = rec;
    IIRA.voiceState = state;
    IIRA.voiceHeard = false;
    const mic = $('chat-mic');
    if (mic) {
      mic.classList.add('is-listening');
      mic.setAttribute('aria-pressed', 'true');
      mic.title = 'Stop listening';
    }
    iiraNote(iiraT('Listening — speak now. Tap the mic to stop.', 'सुन रही हूँ — अब बोलिए। रोकने के लिए माइक दबाएँ।'));
    rec.onresult = e => {
      state.heard = true;
      IIRA.voiceHeard = true;
      state.interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0].transcript;
        if (e.results[i].isFinal) state.final += (state.final ? ' ' : '') + text.trim();
        else state.interim += text;
      }
      const heard = (state.final + ' ' + state.interim).replace(/\s+/g, ' ').trim();
      if (mode === 'text' && input) {
        const sep = (state.base && !/\s$/.test(state.base)) ? ' ' : '';
        input.value = state.base + sep + heard;
        iiraAutosize();
        iiraUpdateSend();
      } else if (heard) {
        iiraNote(iiraT('Hearing “' + heard + '”…', 'सुन रही हूँ: “' + heard + '”…'));
      }
      const last = e.results[e.results.length - 1];
      if (last && last.isFinal && !state.done) iiraFinishVoice(state);
    };
    rec.onerror = e => {
      const code = (e && e.error) || '';
      state.ignore = true;
      IIRA.voice = null;
      IIRA.voiceState = null;
      iiraResetMic();
      const msg = code === 'not-allowed' || code === 'service-not-allowed'
        ? iiraT('Microphone permission was refused. Allow it in the browser, or type instead.', 'माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र में अनुमति दें, या लिखें।')
        : code === 'no-speech'
          ? iiraT('I did not hear anything. Tap the mic and try again, or type.', 'कुछ सुनाई नहीं दिया। माइक दबाकर फिर कोशिश करें, या लिखें।')
          : iiraT('Voice input stopped. Please try again or type.', 'वॉइस इनपुट रुक गया। फिर कोशिश करें या लिखें।');
      iiraNote(msg);
    };
    rec.onend = () => {
      if (IIRA.voiceState !== state) return;
      IIRA.voice = null;
      IIRA.voiceState = null;
      iiraResetMic();
      if (state.ignore) return;
      if (!state.done && (state.final || state.interim)) iiraFinishVoice(state);
      else if (mode === 'text' && !state.heard) iiraNote(iiraT('Tap the mic and speak, or type your answer.', 'माइक दबाकर बोलें, या अपना उत्तर लिखें।'));
    };
    try { rec.start(); } catch (e) { iiraStopVoice(true); iiraNote(iiraT('Could not start the microphone. Please type your answer.', 'माइक्रोफ़ोन शुरू नहीं हो सका। कृपया अपना उत्तर लिखें।')); }
  }

  function iiraFinishVoice(state) {
    if (!state || state.done) return;
    state.done = true;
    const transcript = (state.final + ' ' + state.interim).replace(/\s+/g, ' ').trim();
    if (!transcript) return;
    const words = iiraNormalize(transcript).split(' ').filter(Boolean).length;
    const command = words <= 3 ? iiraVoiceCommand(transcript) : '';
    const input = $('chat-input');
    if (command === 'repeat') {
      if (state.mode === 'text' && input) { input.value = state.base; iiraAutosize(); iiraUpdateSend(); }
      iiraSpeak(iiraPrompt(state.step), true);
      iiraNote('');
      return;
    }
    if (command === 'back') { iiraStopVoice(true); iiraBack(); return; }
    if (command === 'skip') {
      if (state.mode === 'text' && input) { input.value = state.base; iiraAutosize(); iiraUpdateSend(); }
      if (state.step.optional) { iiraStopVoice(true); iiraSkip(state.step); }
      else iiraNote(iiraT('This question is required. Please provide an answer.', 'यह सवाल ज़रूरी है। कृपया इसका उत्तर दें।'));
      return;
    }
    if (state.mode === 'text') {
      if (input) {
        const sep = (state.base && !/\s$/.test(state.base)) ? ' ' : '';
        input.value = state.base + sep + transcript;
        iiraAutosize();
        iiraUpdateSend();
        iiraNote('');
        iiraStopVoice(true);
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }
      return;
    }
    const hit = iiraMatchChoice(transcript, iiraChoices(state.step));
    if (hit) {
      iiraStopVoice(true);
      iiraAnswer(state.step, hit);
    } else {
      iiraNote(iiraT('I heard “' + transcript + '”. Please select an option above.', 'मैंने सुना “' + transcript + '”। कृपया ऊपर से एक विकल्प चुनें।'));
    }
  }

  function iiraStopVoice(hard) {
    const state = IIRA.voiceState;
    IIRA.voice = null;
    if (state) {
      state.ignore = !!hard;
      if (hard) {
        IIRA.voiceState = null;
        try { state.rec.abort(); } catch (e) { try { state.rec.stop(); } catch (e2) { /* ignore */ } }
      } else {
        try { state.rec.stop(); } catch (e) { /* ignore */ }
      }
    }
    if (hard) {
      iiraResetMic();
      iiraNote('');
    }
  }

  function iiraSpeak(text, force) {
    if ((!IIRA.speak && !force) || !('speechSynthesis' in window) || !text) return;
    try {
      const want = IIRA.lang === 'hi' ? 'hi-IN' : 'en-IN';
      if (!_iiraVoice || String(_iiraVoice.lang || '').slice(0, 2).toLowerCase() !== want.slice(0, 2).toLowerCase()) iiraPickVoice();
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(
        String(text).replace(/\bIIRA\b/gi, IIRA_SPOKEN)
      );
      u.lang = want;
      if (_iiraVoice) u.voice = _iiraVoice;
      // A slightly slower, warmer delivery than the platform default. The voice
      // choice above is what removes the "announcement system" feel; these two
      // values are the room around it.
      u.rate = 0.96;
      u.pitch = 1.03;
      u.volume = 1;
      window.speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }

  function iiraUpdateLangButton() {
    const b = $('chat-lang');
    if (!b) return;
    const hi = IIRA.lang === 'hi';
    b.innerHTML = '<span class="chat-lang-full">' + (hi ? 'हिंदी' : 'English') + '</span>' +
      '<span class="chat-lang-short">' + (hi ? 'हिं' : 'EN') + '</span>';
    b.setAttribute('aria-label', iiraT('Switch chat language to Hindi', 'चैट की भाषा अंग्रेज़ी करें'));
  }

  function iiraToggleLang() {
    IIRA.lang = IIRA.lang === 'hi' ? 'en' : 'hi';
    try { localStorage.setItem(INTAKE_LANG_KEY, IIRA.lang); } catch (e) { /* ignore */ }
    iiraUpdateLangButton();
    iiraPickVoice();
    if (IIRA.active) {
      IIRA.lastPrompt = '';
      iiraRender();
      return;
    }
    chatShow('start');
  }

  function iiraUpdateSpeakButton() {
    const b = $('chat-speak');
    if (!b) return;
    b.classList.toggle('is-on', IIRA.speak);
    b.setAttribute('aria-pressed', IIRA.speak ? 'true' : 'false');
    b.setAttribute('aria-label', IIRA.speak ? 'Stop speaking questions' : 'Speak questions');
    b.title = IIRA.speak
      ? 'Stop speaking' + (_iiraVoice ? ' · ' + _iiraVoice.name : '')
      : 'Speak questions' + (_iiraVoice ? ' · ' + _iiraVoice.name : '');
    if (!('speechSynthesis' in window)) b.hidden = true;
  }

  function iiraToggleSpeak() {
    IIRA.speak = !IIRA.speak;
    try { localStorage.setItem(INTAKE_SPEAK_KEY, IIRA.speak ? '1' : '0'); } catch (e) { /* ignore */ }
    iiraPickVoice();
    iiraUpdateSpeakButton();
    if (IIRA.speak) {
      const step = IIRA.currentStep;
      iiraSpeak(step ? iiraPrompt(step) : iiraT('Voice guidance enabled. Questions will be read aloud.', 'वॉइस मार्गदर्शन चालू है। प्रश्न बोलकर पढ़े जाएँगे।'));
    } else if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function iiraSendComposer() {
    const step = IIRA.currentStep;
    if (!IIRA.active || !step || step.kind === 'choice') return;
    const input = $('chat-input');
    const value = input ? input.value.trim() : '';
    if (!value && !step.optional) {
      iiraNote(iiraT('Please type or speak an answer.', 'कृपया उत्तर लिखें या बोलें।'));
      return;
    }
    if (input) input.value = '';
    iiraAutosize();
    iiraUpdateSend();
    iiraAnswer(step, { value: value, label: value || iiraT('Skipped', 'छोड़ दिया') });
  }

  async function iiraBuildPayload() {
    const missing = iiraFirstMissing();
    if (missing) {
      const step = iiraSteps().find(s => s.id === missing);
      iiraSetStep(missing);
      iiraNote(iiraT('Please answer “' + iiraStepLabel(step) + '” before submitting.', 'भेजने से पहले “' + iiraStepLabel(step) + '” का उत्तर दें।'));
      return null;
    }
    const a = IIRA.draft;
    const fleet = iiraFleet();
    const model = a.fleetIndex >= 0 ? String((fleet[a.fleetIndex] || {}).model || '') : a.model;
    const useFleet = a.fleetIndex >= 0;
    const noSerial = useFleet ? false : reportNoSerial(model);
    const freeSerial = useFleet ? false : reportFreeSerial(model);
    const isAccessory = useFleet ? false : reportIsAccessory(model);
    const files = [];
    for (const item of IIRA.files) {
      if (item.file.size > 50 * 1024 * 1024) throw new Error(item.file.name + ' is larger than 50 MB.');
      files.push({
        name: item.file.name,
        mimeType: item.file.type || '',
        base64: await readFileBase64(item.file),
        fieldId: 'evidenceFormN'
      });
    }
    const payload = {
      droneModel: model,
      incidentDate: a.date || '',
      incidentTime: a.time || '',
      reporterTeam: iiraEmployee() ? (a.team || '') : '',
      issueType: a.type || '',
      issueDesc: a.desc || '',
      incidentLocationWeather: a.loc || '',
      contactPhone: a.phone || '',
      spoc: a.spoc || '',
      courierTracking: a.courier || '',
      files: JSON.stringify(files)
    };
    if (useFleet) {
      payload.droneSerial = String((fleet[a.fleetIndex] || {}).sn || '').trim();
      payload.serialFromFleet = '1';
    } else if (noSerial) {
      // AGISOFT is software: no serial.
    } else if (freeSerial) {
      payload.droneSerial = a.serialFull;
    } else {
      payload.serialSuffix = a.serialSuffix;
    }
    if (isAccessory) payload.accessoryName = a.accessory;
    if (iiraStaff()) {
      payload.companyName = a.company;
      payload.customerName = a.spoc;
    }
    if (/[?&]sample=1(?:&|$)/.test(location.search)) payload.sample = '1';
    return payload;
  }

  async function iiraSubmit() {
    const btn = $('chat-submit');
    if (btn) { btn.disabled = true; btn.textContent = iiraT('Submitting…', 'भेज रहे हैं…'); }
    iiraNote('');
    try {
      const payload = await iiraBuildPayload();
      if (!payload) {
        if (btn) { btn.disabled = false; btn.textContent = iiraT('Submit report', 'रिपोर्ट भेजें'); }
        return;
      }
      const res = await apiPost('createIR', payload);
      if (!res || res.status !== 'ok') {
        if (isUnauthorized(res)) { forget(); location.replace(appLoginUrl()); return; }
        throw new Error(msgOf(res));
      }
      iiraClearDraft();
      IIRA.active = false;
      IIRA.files = [];
      IIRA.lastPrompt = '';
      const prog = $('chat-progress');
      if (prog) prog.hidden = true;
      iiraHideComposer();
      const choices = $('chat-choices');
      if (choices) { choices.innerHTML = ''; choices.classList.remove('chat-review-bar'); }
      const sample = /[?&]sample=1(?:&|$)/.test(location.search);
      chatSay(sample
        ? iiraT('Sample report received. No IR was created; the sample was emailed to you.', 'नमूना रिपोर्ट मिल गई। कोई IR नहीं बना; नमूना आपको ईमेल किया गया।')
        : iiraT('Your Incident Report (No. ' + res.irNumber + ') has been registered. An acknowledgement email has been sent.', 'आपकी इंसिडेंट रिपोर्ट (नं. ' + res.irNumber + ') दर्ज हो गई है। पावती ईमेल भेज दिया गया है।'));
      chatChoices([
        { value: 'close', label: iiraT('Close', 'बंद करें') },
        { value: 'again', label: iiraT('Raise another', 'एक और दर्ज करें') }
      ], item => {
        if (item.value === 'close') closeChat();
        else { IIRA.draft = iiraDefaults(); IIRA.stepId = 'language'; IIRA.active = true; iiraRender(); }
      });
      if (!iiraStaff() && typeof loadTickets === 'function') loadTickets();
    } catch (err) {
      iiraNote((err && err.message) || iiraT('Could not submit the report.', 'रिपोर्ट भेज नहीं सके।'));
      if (btn) { btn.disabled = false; btn.textContent = iiraT('Submit report', 'रिपोर्ट भेजें'); }
    }
  }

  function iiraStart(resume) {
    if (!token()) {
      showSignin(iiraT('Sign in to fill the report with me, then try again.', 'मेरे साथ रिपोर्ट भरने के लिए साइन इन करें, फिर कोशिश करें।'));
      return;
    }
    const saved = resume ? iiraRead() : null;
    if (saved) {
      IIRA.draft = Object.assign(iiraDefaults(), saved.draft || {});
      IIRA.stepId = saved.stepId || 'language';
      IIRA.lang = saved.lang === 'hi' ? 'hi' : (saved.lang === 'en' ? 'en' : IIRA.lang);
      IIRA.editing = !!saved.editing;
    } else {
      iiraClearDraft();
      IIRA.draft = iiraDefaults();
      IIRA.stepId = 'language';
      IIRA.editing = false;
    }
    IIRA.active = true;
    IIRA.files = [];
    IIRA.lastPrompt = '';
    // A guided form is a focused task, not a continuation of the menu thread: start
    // the window clean so the first question is visible without scrolling past chat.
    const logEl = $('chat-log');
    if (logEl) logEl.innerHTML = '';
    iiraSetExpanded(true);
    iiraUpdateLangButton();
    iiraUpdateSpeakButton();
    chatSay(saved
      ? iiraT('Welcome back. You can continue from the previous step. Evidence files are not saved on this device; reattach them if required.', 'वापस स्वागत है। आप पिछले चरण से जारी रख सकते हैं। सबूत की फ़ाइलें इस डिवाइस पर सहेजी नहीं जाती हैं; आवश्यकता हो तो फिर से संलग्न करें।')
      : (iiraGreeting() + ' ' + iiraT('I’ll collect this support request step by step. Questions that are not mandatory have a Skip option. You can type your answers or use the microphone.', 'मैं यह सहायता अनुरोध चरण-दर-चरण भरूँगी। जो प्रश्न अनिवार्य नहीं हैं, उनके लिए छोड़ें विकल्प है। आप उत्तर लिख सकते हैं या माइक का उपयोग कर सकते हैं।')));
    iiraRender();
  }

  function chatSay(text, who) {
    const log = $('chat-log');
    if (!log) return;
    const p = document.createElement('p');
    p.className = who === 'user' ? 'chat-user' : 'chat-say';
    p.textContent = text;
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
  }

  function chatChoices(items, onPick, asForm) {
    const box = $('chat-choices');
    if (!box) return;
    box.innerHTML = '';
    box.classList.toggle('form-choices', !!asForm);
    (items || []).forEach(item => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (item.current ? ' is-current' : '');
      b.textContent = item.label;
      if (item.title) b.title = item.title;
      b.addEventListener('click', () => { if (onPick) onPick(item); });
      box.appendChild(b);
    });
  }

  // The name is IIRA — Indrones Instant Response Assistant. The greeting is the device's
  // own clock, because "Good morning" at 9pm is the one thing a helper must not say.
  function iiraGreeting() {
    const h = new Date().getHours();
    const part = (h >= 5 && h < 12) ? iiraT('Good morning', 'सुप्रभात')
               : (h >= 12 && h < 17) ? iiraT('Good afternoon', 'नमस्कार')
               : iiraT('Good evening', 'शुभ संध्या');
    return part + '! ' + iiraT('I’m IIRA, the Indrones Instant Response Assistant.', 'मैं IIRA हूँ — इंड्रोन्स इंस्टेंट रिस्पॉन्स असिस्टेंट।');
  }

  function chatShow(key) {
    const step = BOT[key] || BOT.start;
    const say = iiraPick(step.say);
    chatSay(say);
    const spoken = (key === 'start' && !IIRA.greeted) ? (iiraGreeting() + ' ' + say) : say;
    if (key === 'start') IIRA.greeted = true;
    if (IIRA.speak) iiraSpeak(spoken);
    const items = step.choices.map(([label, go]) => ({ value: go, label: iiraPick(label) }));
    if (key === 'start' && iiraDraftExists()) {
      items.unshift({ value: 'resume', label: iiraT('Resume your report', 'अपनी रिपोर्ट जारी रखें') });
    }
    chatChoices(items, item => {
      const go = item.value;
      if (go === 'form') { closeChat(); openReportForm(); return; }
      if (go === 'intake') { iiraStart(false); return; }
      if (go === 'resume') { iiraStart(true); return; }
      if (go === 'history' || go === 'library' || go === 'contact') {
        closeChat(); openPanel(go); scrollToPanel(go); return;
      }
      chatShow(go);
    });
  }

  function iiraSetExpanded(on) {
    const panel = $('chat-panel');
    const scrim = $('chat-scrim');
    const btn = $('chat-expand');
    if (!panel) return;
    panel.classList.toggle('is-expanded', !!on);
    if (scrim) scrim.hidden = !on;
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? 'Collapse chat' : 'Expand chat');
      btn.title = on ? 'Collapse chat' : 'Expand chat';
    }
  }

  function openChat() {
    $('chat-panel').hidden = false;
    $('chat-fab').setAttribute('aria-expanded', 'true');
    $('chat-log').innerHTML = '';
    $('chat-choices').innerHTML = '';
    $('chat-choices').classList.remove('chat-review-bar');
    $('chat-progress').hidden = true;
    IIRA.greeted = false;
    iiraSetExpanded(false);
    iiraHideComposer();
    iiraNote('');
    iiraUpdateLangButton();
    iiraLoadVoices();
    iiraUpdateSpeakButton();
    chatSay(iiraGreeting());
    chatShow('start');
  }

  function closeChat() {
    $('chat-panel').hidden = true;
    $('chat-fab').setAttribute('aria-expanded', 'false');
    iiraSetExpanded(false);
    iiraStopVoice(true);
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
    if (IIRA.active) iiraSave();
    IIRA.active = false;
  }
  // ── One ticket ────────────────────────────────────────────────────────────────
  async function openTicket(t) {
    $('reports-list').hidden = true;
    $('report-one').hidden = false;
    $('one-body').innerHTML = '<p class="sub">Loading ' + esc(t.ir) + '…</p>';

    const rec = await apiGet('getPassbook', { irNumber: t.ir });
    let desk = {};
    if (rec && rec.status === 'ok' && rec.sections && rec.sections[OVERVIEW_KEY]) {
      desk = rec.sections[OVERVIEW_KEY] || {};
    }
    // A ticket outside this account's company THROWS on the backend rather than answering
    // empty, so a refusal arrives as an error, and an unreachable store arrives as one too.
    // Either way it is shown in words — and the customer's OWN report, already fetched from
    // the sheet, still renders underneath it. This must never look like an empty ticket.
    const problem = (rec && rec.status !== 'ok') ? msgOf(rec) : '';

    const st = STAGE_OK ? stageOf(t.key) : '';
    const who = STAGE_OK ? assigneeOf(t.key) : '';

    const row = (k, v, long) => v
      ? '<div class="record-row"><span class="k">' + esc(k) + '</span>' +
        '<p class="v' + (long ? ' long' : '') + '">' + v + '</p></div>'
      : '';
    const txt = v => esc(v).replace(/\n/g, '<br>');

    // Evidence cells hold one or more uploaded file links, sometimes with stray text. Only
    // the customer's OWN uploads are here, and the app shows them the same way to the desk —
    // so they are links, with the one caveat that matters said out loud: Drive decides who
    // may open them, and this page cannot find out whether it did.
    const evidence = v => {
      const parts = String(v || '').split(/[\s,]+/).map(x => x.trim()).filter(Boolean);
      if (!parts.length) return '';
      return parts.map((p, i) => /^https?:\/\//i.test(p)
        ? '<a href="' + esc(p) + '" target="_blank" rel="noopener noreferrer" title="' + esc(p) + '">Evidence file ' + (i + 1) + ' ↗</a>'
        : txt(p)).join('<br>');
    };

    const deskRows = DESK_FIELDS.map(f => row(f.label, txt(desk[f.id] || ''))).join('');

    $('one-body').innerHTML =
      '<div class="record">' +

        (problem
          ? '<p class="error-box">' + esc(problem) + '</p>'
          : '') +

        '<div class="record-block">' +
          '<div class="record-head">' +
            '<span class="ticket-ir">' + esc(t.ir) + '</span>' +
            (st ? '<span class="pill ' + stageClass(st) + '">' + esc(st) + '</span>' : '') +
          '</div>' +
          row('Being worked on by', esc(who)) +
          row('Product / UAS model', esc(t.model)) +
          row('Drone serial no.', esc(t.drone)) +
          row('Raised on', esc(t.date)) +
        '</div>' +

        '<div class="record-block">' +
          '<h3>What you reported</h3>' +
          row('Support required', esc(t.issue)) +
          row('Description', txt(t.desc), true) +
          row('Location and weather', txt(t.where), true) +
          row('Evidence — incident files', evidence(t.evN)) +
          row('Evidence — UAV forecast', evidence(t.evQ)) +
        '</div>' +

        (deskRows
          ? '<div class="record-block"><h3>Recorded by the service desk</h3>' + deskRows + '</div>'
          : '') +

        // ── The one-tap rating, ONLY on a closed ticket ─────────────────────────
        // A rating of work still in hand is an opinion about the delay, not about the
        // repair — so the stars exist only once the desk has marked it Delivered. The
        // stored answer is painted from `STAGE`, so a customer who reloads sees what
        // they said rather than being asked again.
        (st === 'Delivered'
          ? (function () {
              const rec = STAGE[t.key] || {};
              const had = Number(rec.rating || 0);
              return '<div class="rate" data-ir="' + esc(t.key) + '">' +
                '<p>' + (had ? 'You rated this ' + had + ' out of 5.' : 'How did we do on this one?') + '</p>' +
                '<div class="rate-row">' + [1, 2, 3, 4, 5].map(n =>
                  '<button type="button" class="rate-star" data-stars="' + n +
                  '" aria-pressed="' + (had >= n) + '" aria-label="' + n + ' out of 5">&#9733;</button>').join('') +
                '</div>' +
                '<p class="rate-msg" id="rate-msg"></p>' +
                '</div>';
            })()
          : '') +

        '<p class="card-note">Evidence files open in Google Drive, which decides for itself who ' +
        'may read them — if it asks you to sign in, that is Google asking and not Indrones. ' +
        'Anything else on your ticket is written by the desk, so if something looks wrong here, ' +
        'tell the service desk rather than assume it is lost.</p>' +
      '</div>';

    $('report-one').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ── Header state ──────────────────────────────────────────────────────────────
  // Three places on this page say who you are: the header, the hero's second button and
  // the aside in "How access works". They are swapped together, in one function each, so
  // a state can never be updated in two of them and forgotten in the third — the failure
  // that had a signed-in customer still being offered "Sign in to your reports".
  function setSignedOut() {
    document.body.classList.remove('portal-signed-in');
    closeCompanyMenu();
    $('portal-nav').hidden = true;
    $('header-signin').hidden = false;
    $('hero-cta').hidden = false;
    ME = null; MY_PHOTO = ''; TICKETS = []; STAGE = {}; STAGE_OK = false;
    PORTAL_DATA = null;
    PROFILE = { addresses: [], contacts: [], fleet: [] };
    $('portal').hidden = true;
    $('reports').hidden = true;
    $('report-one').hidden = true;
    $('reports-list').hidden = false;
    $('ticket-list').innerHTML = '';
    $('header-signin').hidden = false;
    $('signout').hidden = true;
    $('header-who').hidden = true;
    $('header-who').textContent = '';
    $('hero-cta').textContent = 'Sign in to your reports';
    $('hero-cta').setAttribute('href', '#access');
    $('access-visitor').hidden = false;
    $('access-member').hidden = true;
    $('access-member-who').textContent = '';
    $('access').hidden = false;
  }
  function setSignedIn(me) {
    document.body.classList.add('portal-signed-in');
    $('portal-nav').hidden = false;
    $('hero-cta').hidden = false;
    $('header-signin').hidden = true;
    $('signout').hidden = false;
    renderWho(me);
    // Signed in, the hero's second button stops being a way to sign in — there are already
    // reports a screen below, and a button offering to sign you in when you are is the one
    // thing on this page that contradicts itself.
    $('hero-cta').textContent = 'Your space';
    $('hero-cta').setAttribute('href', '#portal');
    $('access-visitor').hidden = true;
    $('access-member').hidden = false;
    $('access-member-who').textContent = me.customerOf || me.email || '';
    // The portal is the signed-in page. "How access works" is about getting one, so it
    // has no business under a customer who already has one.
    $('portal').hidden = !!me.customerOf;
    $('access').hidden = true;
    loadPortalPhoto(me);
  }

  // ── The customer's own profile photo ─────────────────────────────────────────
  // The header shows initials until the photo read answers, then swaps to the photo.
  // The editor is the same shared one the staff app uses; the save/remove calls are
  // the portal's own apiPost, so they carry the customer session.
  function initialsOfLabel(label) {
    const s = String(label || '').trim();
    if (!s) return '?';
    const parts = s.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function renderWho(me) {
    const el = $('header-who');
    if (!el) return;
    if (!me) { el.hidden = true; el.innerHTML = ''; return; }
    const label = me.customerOf || me.email || '';
    const avatar = MY_PHOTO
      ? '<span class="who-avatar"><img alt="" src="' + MY_PHOTO + '"></span>'
      : '<span class="who-avatar is-initials">' + esc(initialsOfLabel(label)) + '</span>';
    el.innerHTML = avatar + '<span class="who-text">' + esc(label) + '</span>';
    el.hidden = false;
  }

  function loadPortalPhoto(me) {
    if (!me || !me.email) return;
    apiGet('getProfilePhoto', { forEmail: me.email }).then(res => {
      if (!res || res.status !== 'ok') return;
      MY_PHOTO = res.hasPhoto ? res.photo : '';
      renderWho(me);
    }).catch(() => { /* initials stay */ });
  }

  function openPortalPhoto() {
    if (!window.ProfilePhoto) {
      alert('The photo editor did not load. Reload the page and try again.');
      return;
    }
    ProfilePhoto.openEditor({
      photo: MY_PHOTO,
      save: (data) => apiPost('saveProfilePhoto', { photo: data }),
      remove: () => apiPost('deleteProfilePhoto', {}),
      onSaved: (photo) => { MY_PHOTO = photo; renderWho(ME); },
      onRemoved: () => { MY_PHOTO = ''; renderWho(ME); }
    });
  }

  // A staff account that signs in here is not an error, it is a wrong door — and the useful
  // answer is the other door, not an empty list that looks like a bug.
  function showStaff(me) {
    setSignedIn(me);
    // A staff account has no company, so there is nothing to tile — the tiles are hidden
    // and the one panel that says where to go is shown in their place.
    $('portal-tiles').hidden = true;
    openPanel('history');
    $('reports-list').hidden = true;
    $('report-one').hidden = true;
    $('reports-sub').innerHTML = 'This is a service-desk account, so there are no customer ' +
      'reports to show here. <a href="./index.html">Open the service desk app &#8594;</a>';
  }

  // ── Sign out ──────────────────────────────────────────────────────────────────
  // The app's own root is the ONE login page. Signing out leaves the portal entirely
  // instead of painting a second signed-out landing with its own sign-in sheet.
  function appLoginUrl() {
    const p = String(location.pathname || '/');
    const dir = p.replace(/[^/]*$/, '') || '/';
    return dir + 'index.html';
  }
  function signOut() {
    const t = token();
    // Explicit sign-out clears this account's saved report / guided-intake drafts
    // (both scoped and the legacy unscoped keys) so nothing is left on a shared device.
    try {
      const em = ((ME && ME.email) || (storedMe() && storedMe().email) || '').toLowerCase().trim() || 'anon';
      localStorage.removeItem('ipbc_report_draft_v1::' + em);
      localStorage.removeItem('ipbc_iira_intake_v1::' + em);
      localStorage.removeItem('ipbc_report_draft_v1');
      localStorage.removeItem('ipbc_iira_intake_v1');
    } catch (e) { /* storage blocked */ }
    forget();
    // Revoke with keepalive: the redirect below must not cancel the one request that
    // makes the token dead outside this browser.
    if (t) {
      try {
        const fd = new FormData();
        fd.append('action', 'logout');
        fd.append('sessionToken', t);
        fetch(PORTAL.GAS_URL, { method: 'POST', body: fd, keepalive: true }).catch(() => {});
      } catch (e) { /* the local token is already gone */ }
    }
    location.replace(appLoginUrl());
  }

  // ── The sign-in sheet ──────────────────────────────────────────────────────────
  // ONE door, two steps: an email address, then the code we mail to it. There is no
  // password door and no "first time here" here any more, by the owner's instruction of
  // 2026-10-22 — a customer has no password at all, so a set-password path was a second
  // way in that nobody needed and that told a first-time visitor to do something the
  // backend no longer expects.
  //
  // `resent` counts the times this screen has asked for the code again. Three asks,
  // then the person talks to Customer Relations. The backend holds the real cap; this
  // one exists so the LINK stops before a fourth press is spent on nothing.
  const RESEND_MAX    = 3;
  const RESEND_GAP_MS = 60 * 1000;      // the backend's own gap — never fire into it

  let flow = { step: 1, busy: false, resent: 0, resentAt: 0 };

  function showSignin(message) {
    flow = { step: 1, busy: false, resent: 0, resentAt: 0 };
    $('signin').hidden = false;
    $('signin-code').value = '';
    paintFlow();
    setMsg(message || '', 'err');
    setTimeout(() => { if (!$('signin-email').value) $('signin-email').focus(); }, 30);
  }
  function hideSignin() { $('signin').hidden = true; }

  function setMsg(text, kind) {
    const el = $('signin-msg');
    el.textContent = text || '';
    el.className = 'msg' + (kind ? ' ' + kind : '');
  }

  const goLabel = () => flow.step === 1 ? 'Continue' : 'Sign in';

  function paintFlow() {
    const second = flow.step === 2;

    $('signin-title').textContent = second ? 'Enter your code' : 'LOG IN TO I-PASSBOOK';
    $('code-field').hidden = !second;
    $('signin-email').readOnly = second;
    $('signin-go').textContent = goLabel();
    $('signin-go').disabled = false;

    // The words are the app's own customer door, word for word — the two screens are
    // the same door reached from two places, and a person who sees both should not have
    // to wonder whether they are the same account.
    $('signin-note').textContent = second
      ? 'Enter the 6-digit code we emailed you. It stays valid for 8 hours, so one email a day is enough.'
      : 'Use your official email registered with us while onboarding as a customer. We email you a 6-digit code — there is no password to remember.';

    paintResend();
  }

  // ── "Send the code again" ─────────────────────────────────────────────────────
  // Shown only while a code is outstanding, because at step 1 the button in the middle
  // of the sheet already sends one.
  //
  // Three things can be true of the button, and each says so plainly:
  //   • it is waiting out the backend's 60-second gap, with the seconds counting down;
  //   • it is live;
  //   • it is gone, and the person now needs a human — with the address to write to
  //     filled in from the portal's own configuration, never typed into this file.
  function crLine() {
    const cr = (PORTAL_DATA && PORTAL_DATA.cr) || {};
    const bits = [];
    if (cr.email)    bits.push(cr.email);
    if (cr.whatsapp) bits.push('WhatsApp ' + cr.whatsapp);
    // NOBODY'S NAME. The owner on 2026-10-22: "do not mention CR name but just
    // Indrones Customer Relations and its email, whatsapp number." A named person
    // leaves when they leave, and the page would then point at someone who has gone.
    return 'This code has been sent three times. Write to Indrones Customer Relations' +
           (bits.length ? ' — ' + bits.join(' · ') : '') + ' and they will get you in.';
  }

  // The one address the page may print when someone needs a human. Read from the
  // portal configuration, never typed here: this repository is public.
  function crEmail() {
    const cr = (PORTAL_DATA && PORTAL_DATA.cr) || {};
    return cr.email || 'Indrones Customer Relations';
  }

  function paintResend() {
    // Step 1 sends from the main button, so the resend row has nothing to add there.
    const show = flow.step === 2;
    $('resend-line').hidden = !show;
    if (!show) return;

    const btn = $('signin-resend');
    const note = $('resend-note');

    if (flow.resent >= RESEND_MAX) {
      btn.hidden = true;
      note.textContent = crLine();
      note.className = 'resend-note resend-stop';
      return;
    }

    btn.hidden = false;
    note.className = 'resend-note';
    const waitMs = flow.resentAt ? (flow.resentAt + RESEND_GAP_MS) - Date.now() : 0;
    if (waitMs > 0) {
      btn.disabled = true;
      btn.textContent = 'Resend in ' + Math.ceil(waitMs / 1000) + 's';
      note.textContent = '';
    } else {
      btn.disabled = false;
      btn.textContent = 'Resend code';
      note.textContent = flow.resent ? 'Sent again · ' + flow.resent + ' of ' + RESEND_MAX : '';
    }
  }

  // A one-shot ticker, not an interval: it only has to wake the button up once, and an
  // interval left running behind a closed sheet is a timer nobody owns.
  function tickResend() {
    if (flow.step !== 2 || flow.resent >= RESEND_MAX) return;
    const waitMs = flow.resentAt ? (flow.resentAt + RESEND_GAP_MS) - Date.now() : 0;
    if (waitMs > 0) { paintResend(); setTimeout(tickResend, Math.min(waitMs + 50, 1000)); }
    else paintResend();
  }

  async function resendCode() {
    if (flow.busy || flow.step !== 2 || flow.resent >= RESEND_MAX) return;
    if ($('signin-resend').disabled) return;
    const email = $('signin-email').value.trim().toLowerCase();
    if (!email) { setMsg('Enter your email address first.', 'err'); return; }

    setBusy(true);
    try {
      // THE SAME CODE, MAILED AGAIN — which is what the owner asked for, 2026-10-22:
      // "When a code is sent and resend button is clicked, the same code is to be sent
      // again." So this call carries `resend`, and the backend re-mails the digits that
      // are already out instead of issuing a second code that would retire the first.
      const res = await apiPost('login', { email: email, device: deviceLabel(), portal: 'customer', resend: true });
      if (res && res.status === 'ok' && res.otpRequired) {
        if (res.codeSent === false) {
          // The server's 60-second gap is still running. Restart the visible countdown
          // rather than pretending a mail went out.
          flow.resentAt = Date.now();
          setMsg('That code went out a moment ago — give it a minute to arrive.', 'ok');
        } else {
          flow.resent = Math.min(RESEND_MAX, flow.resent + 1);
          flow.resentAt = Date.now();
          setMsg('We sent you the same code again. The earlier mail works too.', 'ok');
        }
      } else if (res && res.tooMany) {
        flow.resent = RESEND_MAX;
        setMsg(msgOf(res) || crLine(), 'err');
      } else {
        setMsg(msgOf(res) || 'Could not send just now — wait a minute and press it again.', 'err');
      }
    } catch (e) {
      setMsg('Could not reach us just now. Check your connection and try again.', 'err');
    } finally {
      setBusy(false);
      paintResend();
      if (flow.resent < RESEND_MAX) setTimeout(tickResend, 1000);
    }
  }

  function setBusy(on) {
    flow.busy = !!on;
    $('signin-go').disabled = !!on;
    $('signin-go').textContent = on ? 'Working…' : goLabel();
  }

  async function submitSignin() {
    if (flow.busy) return;

    const email = $('signin-email').value.trim().toLowerCase();
    const code  = $('signin-code').value.trim();

    if (!email) { setMsg('Enter your email address.', 'err'); return; }
    if (flow.step === 2 && !code) { setMsg('Enter the 6-digit code we emailed you.', 'err'); return; }

    setBusy(true);
    try {

      // ── The daily door ──
      // No `password` key at all: the backend reads that absence as the passwordless door.
      const fields = { email: email, device: deviceLabel(), portal: 'customer' };
      if (code) fields.code = code;

      const res = await apiPost('login', fields);

      if (res && res.status === 'ok' && res.sessionToken) {
        saveSession(res.sessionToken, { email: email, customerOf: (res.access && res.access.customerOf) || '' });
        hideSignin();
        await boot();
        return;
      }
      if (res && res.status === 'ok' && res.otpRequired) {
        flow.step = 2;
        flow.resent = 0;
        // Every arrival at the code step starts the server's own 60-second gap. Even
        // when codeSent is false (a live code was reused), the resend must not fire
        // immediately into a throttle that would only answer "give it a minute".
        flow.resentAt = Date.now();
        paintFlow();
        setTimeout(tickResend, 1000);
        if (res.codeSent === false) {
          // TWO different situations answer with codeSent:false, and this screen cannot
          // tell them apart - so it names both rather than guessing. One: a code sent
          // earlier today is still live (it is reused, never reissued). Two: the address
          // has no account. The old wording assumed the second and sent a person with a
          // perfectly good code in their inbox off to reset something they did not need.
          setMsg('No new code was sent to ' + email + '. Either one from earlier today is ' +
                 'still valid - check your inbox and spam folder - or this address is not ' +
                 'registered with us. If you were never set up, write to ' + crEmail() + '.', 'err');
        } else {
          setMsg('We emailed a 6-digit code to ' + email + '.', 'ok');
        }
        $('signin-code').focus();
        return;
      }
      setMsg(msgOf(res), 'err');
    } finally {
      setBusy(false);
    }
  }

  // ── Wiring ────────────────────────────────────────────────────────────────────
  // In ONE function, called from mount() and nowhere else.
  //
  // It used to run as this file was EVALUATED, which was invisible while the portal
  // owned the whole document — the markup had already been parsed by then. Mounted, the
  // document is empty at evaluation time, so the first `$('signin-close')` is null and
  // Automatic card rows. The native horizontal scroll does the moving; this only
  // advances it on a timer, pauses while the pointer or keyboard focus is inside or
  // the row is off screen, and honours prefers-reduced-motion. The arrows are real
  // buttons, so the row can always be driven by hand.
  function wireCarousels() {
    const reduce = !!(window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    document.querySelectorAll('[data-carousel]').forEach(root => {
      const track = root.querySelector('[data-carousel-track]');
      if (!track) return;
      const section = root.closest('section');
      const prev = section ? section.querySelector('[data-carousel-prev]') : null;
      const next = section ? section.querySelector('[data-carousel-next]') : null;
      let paused = false, timer = null, inView = true;
      const cardStep = () => {
        const card = track.children[0];
        if (!card) return track.clientWidth * .8;
        const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
        return card.getBoundingClientRect().width + gap;
      };
      const atEnd = () => track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
      const noOverflow = () => track.scrollWidth <= track.clientWidth + 4;
      const move = dir => {
        if (dir > 0 && atEnd()) {
          // Wrap to the start instantly: a smooth sweep back across ten cards reads
          // as a glitch, not as a slide.
          track.scrollTo({ left: 0, behavior: 'auto' });
          return;
        }
        if (dir < 0 && track.scrollLeft <= 2) return;
        track.scrollBy({ left: dir * cardStep(), behavior: reduce ? 'auto' : 'smooth' });
      };
      const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
      const start = () => {
        stop();
        // A row whose cards already fit (the three products on a wide screen) has
        // nowhere to slide; a timer there would only reset scrollLeft every cycle.
        if (reduce || !inView || noOverflow()) return;
        timer = setInterval(() => {
          if (!paused && !document.hidden) move(1);
        }, 4500);
      };
      if (prev) prev.addEventListener('click', () => { move(-1); start(); });
      if (next) next.addEventListener('click', () => { move(1); start(); });
      root.addEventListener('mouseenter', () => { paused = true; });
      root.addEventListener('mouseleave', () => { paused = false; });
      root.addEventListener('focusin', () => { paused = true; });
      root.addEventListener('focusout', () => { paused = false; });
      root.addEventListener('pointerdown', stop);
      root.addEventListener('pointerup', start);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          entries.forEach(entry => {
            inView = entry.isIntersecting;
            if (inView) start(); else stop();
          });
        }, { threshold: 0.15 }).observe(root);
      }
      start();
    });
  }

  // the throw takes `window.CustomerPortal` down with it: the portal then never appears
  // at all, and the only symptom is a blank page.
  function wirePortal() {
    // Chat entry points stay hidden until a chat backend is configured for this
    // deployment (localhost staging defaults to the local chat server).
    if (!(window.IPChat && window.IPChat.baseUrl && window.IPChat.baseUrl({}))) {
      document.querySelectorAll('[data-route="chat"]').forEach(el => { el.hidden = true; });
    }
    document.querySelectorAll('.js-signin').forEach(el =>
      el.addEventListener('click', e => { e.preventDefault(); showSignin(''); }));

    $('signin-close').addEventListener('click', hideSignin);
    $('signin').addEventListener('click', e => { if (e.target === $('signin')) hideSignin(); });
    $('signin-go').addEventListener('click', submitSignin);
    $('signin-resend').addEventListener('click', e => { e.preventDefault(); resendCode(); });
    document.querySelectorAll('.js-signout').forEach(el => el.addEventListener('click', signOut));
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('.lib-item[data-doc-url]');
      if (!a || a.classList.contains('video') || a.dataset.docExternal) return;
      e.preventDefault();
      openDocViewer(a.dataset.docUrl, a.dataset.docTitle);
    });

    document.querySelectorAll('[data-route]').forEach(el => {
      el.addEventListener('click', (e) => {
        if (el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href').indexOf('#') !== 0) return;
        e.preventDefault();
        const route = String(el.dataset.route || 'home');
        if (route === 'chat') { showPortalChat(); return; }
        if (location.hash === '#/' + route) showPortalPage(route);
        else location.hash = '#/' + route;
        // The Library menu names a platform (or Training videos). The panel opens at
        // the top, so take the customer to the section they picked. The library is
        // painted after the landing read, so retry briefly instead of assuming it is
        // already in the document.
        const model = String(el.dataset.model || '').trim();
        if (model) {
          let tries = 0;
          const jump = () => {
            const target = model.toUpperCase() === 'TRAINING VIDEOS'
              ? document.getElementById('lib-training')
              : Array.from(document.querySelectorAll('#lib-body .lib-model[data-model]'))
                  .find(s => s.dataset.model === model);
            if (target) { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
            if (tries++ < 24) setTimeout(jump, 150);
          };
          setTimeout(jump, 150);
        }
      });
    });
    document.querySelectorAll('#portal-nav [data-nav-group]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const g = btn.closest('.portal-nav-drop');
        if (!g) return;
        const open = !g.classList.contains('is-open');
        closeFormMenu();
        g.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    });
    window.addEventListener('hashchange', () => {
      if (token() && ME) showPortalPage(portalRouteFromHash());
    });
    $('header-who').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCompanyMenu();
    });
    // Mouse users expect the company menu to open on hover, like the section tabs.
    // Only where hover exists: on a touch screen a synthetic mouseenter would open
    // the menu and the following tap would close it again.
    if (window.matchMedia && window.matchMedia('(hover: hover)').matches) {
      const companyWrap = document.querySelector('.company-menu-wrap');
      if (companyWrap) {
        companyWrap.addEventListener('mouseenter', () => {
          if (!$('header-who').hidden && $('company-menu').hidden) toggleCompanyMenu();
        });
        companyWrap.addEventListener('mouseleave', closeCompanyMenu);
      }
    }
    document.querySelectorAll('#company-menu [data-detail]').forEach(b => {
      b.addEventListener('click', () => {
        const detail = b.dataset.detail;
        closeCompanyMenu();
        if (detail === 'photo') { openPortalPhoto(); return; }
        scrollToDetail(detail);
      });
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.company-menu-wrap')) closeCompanyMenu();
      if (!e.target.closest('.portal-nav-drop')) closeFormMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeCompanyMenu();
    });
    $('chat-fab').addEventListener('click', () => {
      if ($('chat-panel').hidden) openChat(); else closeChat();
    });
    $('chat-x').addEventListener('click', closeChat);
    $('chat-expand').addEventListener('click', () => {
      const panel = $('chat-panel');
      iiraSetExpanded(!panel.classList.contains('is-expanded'));
    });
    $('chat-scrim').addEventListener('click', () => iiraSetExpanded(false));
    $('chat-lang').addEventListener('click', iiraToggleLang);
    $('chat-speak').addEventListener('click', iiraToggleSpeak);
    $('chat-send').addEventListener('click', iiraSendComposer);
    $('chat-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        iiraSendComposer();
      }
    });
    $('chat-input').addEventListener('input', () => { iiraAutosize(); iiraUpdateSend(); });
    $('chat-mic').addEventListener('click', iiraToggleVoice);
    $('chat-files').addEventListener('change', e => { iiraAddFiles(e.target.files); e.target.value = ''; });
    $('chat-camera').addEventListener('change', e => { iiraAddFiles(e.target.files); e.target.value = ''; });
    ['raise', 'raise-2', 'raise-3', 'raise-p'].forEach(wireReport);
    ['feedback', 'feedback-p'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.removeAttribute('aria-disabled');
      el.removeAttribute('target');
      el.setAttribute('href', '#');
      el.addEventListener('click', (e) => { e.preventDefault(); openFeedbackForm(); });
    });
    $('back-to-list').addEventListener('click', () => {
      $('report-one').hidden = true;
      $('reports-list').hidden = false;
      $('reports').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('reports-refresh').addEventListener('click', async () => {
      const btn = $('reports-refresh');
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
      await loadTickets();
      btn.textContent = 'Refresh';
      btn.disabled = false;
    });


    // Enter submits from anywhere in the card, which is how a form behaves — and this is a
    // card of one or two fields and a button, so a customer reaching for Enter is certain.
    $('signin').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitSignin(); }
      if (e.key === 'Escape') hideSignin();
    });

    // ── The portal's own wiring ───────────────────────────────────────────────────
    document.querySelectorAll('#portal-tiles .tile').forEach(tile =>
      tile.addEventListener('click', () => openPanel(tile.dataset.panel)));

    // Add / remove a row. The index is position in the CURRENT lists, and renderDetails()
    // is what puts them back on screen — so an add or a remove is one re-render, and no
    // state exists anywhere else.
    function readContactsFromDom() {
      return Array.from(document.querySelectorAll('#cont-rows .detail-row')).map(row => {
        const one = {};
        CONT_KEYS.forEach(k => {
          const el = row.querySelector('[data-k="' + k + '"]');
          one[k] = el ? el.value : '';
        });
        return one;
      });
    }
    function syncAddresses() {
      const host = $('add-addr-rows');
      if (host) DETAIL_ADDRS = Array.from(host.querySelectorAll('textarea')).map(t => t.value);
    }
    function addRow() {
      PROFILE.contacts = readContactsFromDom();
      PROFILE.contacts.push({ name: '', role: '', phone: '', email: '' });
      paintContacts();
    }
    $('add-addr-add').addEventListener('click', () => {
      syncAddresses();
      DETAIL_ADDRS.push('');
      paintAddAddresses();
    });
    $('cont-add').addEventListener('click', () => addRow());

    $('panel-details').addEventListener('click', e => {
      const b = e.target.closest ? e.target.closest('.detail-del') : null;
      if (!b) return;
      if (b.dataset.delAddr != null) {
        syncAddresses();
        DETAIL_ADDRS.splice(Number(b.dataset.delAddr), 1);
        paintAddAddresses();
        return;
      }
      PROFILE.contacts = readContactsFromDom();
      PROFILE.contacts.splice(Number(b.dataset.i), 1);
      paintContacts();
    });

    $('profile-save').addEventListener('click', async () => {
      const msg = $('profile-msg');
      const btn = $('profile-save');
      // The lists are read from the DOM, then BOTH are posted: the backend replaces the
      // pair together, so sending one and not the other would empty what was not sent.
      const addresses = PROFILE.addresses || [];
      const contacts  = collectRows('#cont-rows', CONT_KEYS);
      const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
      const additionalAddresses = Array.from(document.querySelectorAll('#add-addr-rows textarea'))
        .map(t => t.value.trim()).filter(Boolean);
      const details = {
        companyName: val('co-name'), gst: val('co-gst'), egcaId: val('co-egca'),
        contactPhone: val('co-phone'), contactEmail: val('co-email'),
        registeredAddress: val('co-reg-address'),
        additionalAddresses: additionalAddresses
      };
      btn.disabled = true;
      msg.className = 'msg';
      msg.textContent = 'Saving…';
      const res = await apiPost('saveCustomerProfile', {
        addresses: JSON.stringify(addresses),
        contacts:  JSON.stringify(contacts),
        details:   JSON.stringify(details)
      });
      btn.disabled = false;
      if (res && res.status === 'ok') {
        PROFILE = res.profile || PROFILE;
        paintPortal();
        $('profile-msg').className = 'msg ok';
        $('profile-msg').textContent = 'Saved. The desk sees this on your next ticket.';
      } else {
        msg.className = 'msg err';
        msg.textContent = msgOf(res);
      }
    });

    // A rating, once. The stars are painted from the stored value, so a reload shows the
    // answer the customer already gave instead of asking again.
    $('one-body').addEventListener('click', async e => {
      const b = e.target.closest ? e.target.closest('.rate-star') : null;
      if (!b) return;
      const box = b.closest('.rate');
      if (!box) return;
      const ir = box.dataset.ir;
      const stars = Number(b.dataset.stars);
      const out = $('rate-msg');
      if (out) { out.textContent = 'Saving…'; }
      const res = await apiPost('rateIR', { irNumber: ir, stars: String(stars) });
      if (res && res.status === 'ok') {
        if (STAGE[ir]) STAGE[ir].rating = stars;
        const all = box.querySelectorAll('.rate-star');
        for (let i = 0; i < all.length; i++) {
          all[i].setAttribute('aria-pressed', Number(all[i].dataset.stars) <= stars ? 'true' : 'false');
        }
        if (out) out.textContent = 'Thank you — recorded.';
      } else if (out) {
        out.textContent = msgOf(res);
      }
    });



    // The footer's two links used to LEAVE — they were `customer.html#products` and
    // `customer.html#support`, addresses into this same page. They now open the panel
    // that answers them. Navigation away from the portal is the one thing a link in
    // its own footer must not do: the customer came here to stay.
    document.querySelectorAll('a[data-open-panel]').forEach(a => {
      a.addEventListener('click', ev => {
        ev.preventDefault();
        const name = a.getAttribute('data-open-panel');
        // Signed out, there is no portal panel to open: #portal is the customer's
        // private space and this page is not showing it to them. Send them to the
        // public section that answers the same question instead.
        if (!token() || !ME) {
          const publicId = { library: 'products', contact: 'support' }[name];
          const target = publicId && document.getElementById(publicId);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        // Signed in, go through the ROUTE so the URL, the nav and the panel all
        // agree — and so the container is brought back by the same function that
        // hides the marketing band (see openPanel's note).
        const route = name === 'contact' ? 'contact' : name;
        if (location.hash === '#/' + route) showPortalPage(route);
        else location.hash = '#/' + route;
      });
    });

    wireCarousels();
    wireVideoCards();

    // A link from the invitation email may carry them straight to the sheet.
    if (location.hash === '#signin' && !token()) showSignin('');
  }

  // The caller decides WHEN. Everything above is definitions; nothing touches the
  // document until mount() runs.
  let _portalChatHandle = null;
  function showPortalChat() {
    if (!window.IPChat) return;
    if (!_portalChatHandle) {
      _portalChatHandle = window.IPChat.mount(document.body, {
        baseUrl: window.IPChat.baseUrl ? window.IPChat.baseUrl({}) : '',
        getIdentity: () => ({
          email: (ME && ME.email) || '',
          name: (ME && ME.name) || '',
          company: (ME && ME.customerOf) || (PORTAL_DATA && PORTAL_DATA.profile && (PORTAL_DATA.profile.company || PORTAL_DATA.profile.name)) || '',
          role: 'customer',
        }),
        getIrs: () => (TICKETS || []).map(t => t.ir).filter(Boolean),
        faqHref: './faq.html',
        onAskIira: () => {
          const panel = document.getElementById('chat-panel');
          if (panel && panel.hidden && typeof openChat === 'function') openChat();
        },
      });
    }
    _portalChatHandle.open();
  }
  window.CustomerPortal = {
    mount: function (root) {
      if (!root) return;
      const probe = /[?&]state=/.test(location.search);
      // A hash route (in-app navigation) wins; otherwise the query's `route` is the
      // cold-entry hint. With neither, this is the portal's home.
      const pending = probe ? '' : portalRouteFromHash();
      if (!token() && !probe && pending === 'home') {
        location.replace(appLoginUrl());
        return;
      }
      root.innerHTML = PORTAL_HTML;
      wirePortal();   // now that the markup is really in the document
      if (!token()) {
        // A routed entry — customer.html?route=support/new, which is where the staff
        // app's CS Form lands — is one screen being asked for. Ask for the sign-in
        // HERE, and boot() will open that screen once the code is accepted. A plain
        // visit still leaves for the app root, the one login page.
        showSignin(pending === 'support/new'
          ? 'Sign in to raise an IR, then try again.'
          : 'Sign in to open this page.');
        return;
      }
      boot();
    }
  };
})();
