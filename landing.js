// The film landing: poster first, one film, then the spotlight card.
//
// This file owns the film, the two space buttons on it, and opening/closing the
// card — and nothing else. The card itself, both forms, the code step and the
// language picker are app.js's: pressing a button here opens #auth-container and
// asks app.js's own door state machine for the chosen space.
//
// The load order is the feature, and it is in this order for a reason: the
// poster is painted by CSS before this script runs, this script asks for no
// video bytes until the page is idle, and the element only fades in once a real
// frame has been decoded. A slow link therefore costs a picture, never a
// spinner and never a black rectangle.
(function () {
  'use strict';

  var hero = document.getElementById('landing-film');
  if (!hero) return;

  var video = document.getElementById('landing-film-video');
  var back = document.getElementById('lf-back');
  var openedBy = null;

  // ── The film ─────────────────────────────────────────────────────────────
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saveData = navigator.connection && navigator.connection.saveData;
  // The film plays on phones too. The poster is the video's own poster attribute on
  // small screens (a full 16:9 block at the top, shown until / unless the video plays),
  // and the dark layer's full-bleed background on desktop. The SIGMA 100 cut is muted,
  // inline and looped, so mobile browsers can autoplay it. Only an explicit
  // reduced-motion setting or Save-Data leaves the poster standing.
  var wideMq = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : { matches: true };
  var poster = hero.getAttribute('data-poster');
  function paintPoster() {
    if (poster && wideMq.matches) hero.style.backgroundImage = 'url("' + poster + '")';
    else hero.style.backgroundImage = '';
  }
  paintPoster();
  if (wideMq.addEventListener) wideMq.addEventListener('change', paintPoster);

  if (video && !reduce && !saveData) {
    var reveal = function () { video.classList.add('is-ready'); };
    var start = function () {
      if (video.getAttribute('src')) return;
      video.setAttribute('src', video.getAttribute('data-src'));
      video.play().catch(function () { /* autoplay refused: the poster stands */ });
    };
    // The first frame is what gets shown; the opacity only moves after it exists.
    if (video.requestVideoFrameCallback) {
      try { video.requestVideoFrameCallback(reveal); } catch (e) { reveal(); }
    }
    video.addEventListener('playing', reveal, { once: true });
    video.addEventListener('error', function () { video.classList.remove('is-ready'); }, { once: true });
    if (window.requestIdleCallback) requestIdleCallback(start, { timeout: 1200 });
    else setTimeout(start, 200);
  }

  // ── The doors ────────────────────────────────────────────────────────────
  // Not a second sign-in: the chosen space is opened on the spotlight card, which
  // holds the real employee/customer forms and every alternative on them. The card
  // is app.js's #auth-container; this file only opens it over the film and closes it
  // again, so none of the sign-in machinery is duplicated here.
  function openDoor(role, btn) {
    openedBy = btn || null;
    document.body.classList.add('login-open');
    var auth = document.getElementById('auth-container');
    if (auth && auth.style.display === 'none' && typeof showAuth === 'function') showAuth();
    if (typeof showDoorTab === 'function') {
      showDoorTab(role);
    } else {
      var bar = document.getElementById('door-' + role + '-toggle');
      if (bar && bar.getAttribute('aria-expanded') !== 'true') bar.click();
    }
    // app.js focuses the field it wants once the door is open; this only has to
    // move the caret into the column so a keyboard lands in the right place.
    var field = document.getElementById(role === 'customer' ? 'cust-email' : 'auth-email');
    if (field) setTimeout(function () { try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); } }, 60);
    // A playing film behind a blurred scrim is 12 MB of decode for a picture nobody
    // is reading; it holds its frame while the card is up.
    if (video && !video.paused) video.pause();
  }

  function closeDoor() {
    document.body.classList.remove('login-open');
    if (typeof closeCodeView === 'function') closeCodeView(false);
    if (video) video.play().catch(function () { /* the poster stands */ });
    // After the layer is visible again, not during the same style recalc: a
    // control inside a still-hidden box cannot take focus.
    if (openedBy && openedBy.focus) setTimeout(function () { openedBy.focus(); }, 30);
  }

  var employee = document.getElementById('lf-employee');
  var customer = document.getElementById('lf-customer');
  if (employee) employee.addEventListener('click', function () { openDoor('employee', employee); });
  if (customer) customer.addEventListener('click', function () { openDoor('customer', customer); });
  if (back) back.addEventListener('click', closeDoor);

  // The card's own X, and the code step's X. Both return to the film; the code step
  // is a sibling screen, so it has to be taken down explicitly before the card.
  var spotlightClose = document.getElementById('spotlight-close');
  if (spotlightClose) spotlightClose.addEventListener('click', closeDoor);
  var codeClose = document.getElementById('code-close');
  if (codeClose) codeClose.addEventListener('click', closeDoor);

  // Clicking the scrim around the card returns to the film. The card is a child, so a
  // click that starts inside it never matches the stage itself.
  var authStage = document.getElementById('auth-container');
  if (authStage) authStage.addEventListener('click', function (e) {
    if (e.target === authStage) closeDoor();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('login-open')) closeDoor();
  });
})();
