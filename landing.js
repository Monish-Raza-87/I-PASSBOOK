// The film landing: poster first, one film, then the doors.
//
// This file owns exactly three things — the film, the two buttons on it, and
// the way back — and nothing else. The doors themselves, both forms, the code
// step and the language picker are app.js's and are untouched by it: pressing
// a button here does what pressing the same door's bar would have done.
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
  // The poster is already the layer's background, so by the time this is read
  // there is a finished picture on screen either way.
  var poster = hero.getAttribute('data-poster');
  if (poster) hero.style.backgroundImage = 'url("' + poster + '")';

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
  // Not a second sign-in: the bar is clicked, exactly as it would be if the
  // person had scrolled to it, so app.js's own expand/focus logic is what runs.
  function openDoor(role, btn) {
    openedBy = btn || null;
    document.body.classList.add('login-open');
    var bar = document.getElementById('door-' + role + '-toggle');
    if (bar && bar.getAttribute('aria-expanded') !== 'true') bar.click();
    // app.js focuses the field it wants once the door is open; this only has to
    // move the caret into the column so a keyboard lands in the right place.
    var field = document.getElementById(role === 'customer' ? 'cust-email' : 'auth-email');
    if (field) setTimeout(function () { try { field.focus({ preventScroll: true }); } catch (e) { field.focus(); } }, 60);
    if (video && !video.paused) video.pause();
  }

  function closeDoor() {
    document.body.classList.remove('login-open');
    if (video) video.play().catch(function () { /* the poster stands */ });
    // After the layer is visible again, not during the same style recalc: a
    // control inside a still-visibility:hidden box cannot take focus.
    if (openedBy && openedBy.focus) setTimeout(function () { openedBy.focus(); }, 30);
  }

  var employee = document.getElementById('lf-employee');
  var customer = document.getElementById('lf-customer');
  if (employee) employee.addEventListener('click', function () { openDoor('employee', employee); });
  if (customer) customer.addEventListener('click', function () { openDoor('customer', customer); });
  if (back) back.addEventListener('click', closeDoor);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('login-open')) closeDoor();
  });
})();
