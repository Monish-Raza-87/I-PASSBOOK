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
  var wall = document.getElementById('landing-film-wall');
  var tiles = wall ? Array.prototype.slice.call(wall.querySelectorAll('video[data-src-mobile]')) : [];
  var back = document.getElementById('lf-back');
  var openedBy = null;

  // ── The film ─────────────────────────────────────────────────────────────
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(reduceMq && reduceMq.matches);
  var net = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  // Desktop plays one full-bleed SIGMA 100 film; a phone shows a wall of four 16:9 landscape
  // tiles (SIGMA 100, SIGMA 25G, SIGMA 25 PRO, SIGMA 100) filling the screen top to bottom.
  // Every element is muted, inline and looped so mobile browsers can autoplay them, and
  // only the elements for the current width get a src — never both sets.
  //
  // The phone wall is network-aware (Network Information API):
  //   good 4G / 5G  → all four films play
  //   poor 4G / 3G  → first film only, the other tiles stay on their poster frames
  //   2G / slow-2g / Save-Data / reduced-motion → posters only, no film bytes
  // "Good" 4G means downlink >= 1.5 Mbps and rtt <= 300 ms; 5G reports as effectiveType
  // '4g' in Chrome, so its higher downlink clears the same gate. Browsers without the
  // API (iOS Safari) keep the previous full-wall behaviour.
  function networkMode() {
    if (reduce) return 'posters';
    if (net && net.saveData) return 'posters';
    if (!net) return 'full';
    var et = String(net.effectiveType || '').toLowerCase();
    if (et === 'slow-2g' || et === '2g') return 'posters';
    if (et === '3g') return 'lite';
    if (et === '4g' || et === '5g') {
      var down = Number(net.downlink);
      var rtt = Number(net.rtt);
      var poor = (isFinite(down) && down > 0 && down < 1.5) || (isFinite(rtt) && rtt > 300);
      return poor ? 'lite' : 'full';
    }
    return 'full';
  }
  var wideMq = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : { matches: true };
  var poster = hero.getAttribute('data-poster');
  function paintPoster() {
    if (poster && wideMq.matches) hero.style.backgroundImage = 'url("' + poster + '")';
    else hero.style.backgroundImage = '';
  }
  paintPoster();
  hero.dataset.filmMode = networkMode();

  function loadedFilms() {
    var list = [];
    if (video && video.getAttribute('src')) list.push(video);
    tiles.forEach(function (t) { if (t.getAttribute('src')) list.push(t); });
    return list;
  }
  function pauseFilms() {
    loadedFilms().forEach(function (v) { if (!v.paused) v.pause(); });
  }
  function playFilms() {
    loadedFilms().forEach(function (v) {
      try {
        var p = v.play();
        if (p && p.catch) p.catch(function () { /* poster stands */ });
      } catch (e) { /* poster stands */ }
    });
  }

  var desktopStarted = false;
  function startDesktopFilm() {
    if (!video || desktopStarted || !wideMq.matches || networkMode() === 'posters') return;
    desktopStarted = true;
    var reveal = function () { video.classList.add('is-ready'); };
    var start = function () {
      if (video.getAttribute('src')) return;
      video.setAttribute('src', video.getAttribute('data-src'));
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay refused: the poster stands */ });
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
  function setTileActive(t, active) {
    if (active) {
      if (!t.getAttribute('src')) t.setAttribute('src', t.getAttribute('data-src-mobile'));
      if (!document.body.classList.contains('login-open') && t.paused) {
        var p = t.play();
        if (p && p.catch) p.catch(function () { /* poster stands */ });
      }
    } else if (t.getAttribute('src')) {
      t.pause();
      t.removeAttribute('src');
      t.load();
    }
  }
  function applyPhoneWall() {
    if (!wall || wideMq.matches) return;
    var mode = networkMode();
    hero.dataset.filmMode = mode;
    var allowed = mode === 'full' ? tiles.length : mode === 'lite' ? 1 : 0;
    tiles.forEach(function (t, i) { setTileActive(t, i < allowed); });
  }
  function startFilms() {
    var mode = networkMode();
    hero.dataset.filmMode = mode;
    if (wideMq.matches) {
      if (mode === 'posters') {
        if (video && video.getAttribute('src')) {
          video.pause();
          video.removeAttribute('src');
          video.load();
          video.classList.remove('is-ready');
          desktopStarted = false;
        }
      } else {
        startDesktopFilm();
      }
      tiles.forEach(function (t) { if (t.getAttribute('src')) t.pause(); });
    } else {
      applyPhoneWall();
    }
  }

  if (wideMq.addEventListener) {
    wideMq.addEventListener('change', function () {
      paintPoster();
      if (wideMq.matches) {
        tiles.forEach(function (t) { if (t.getAttribute('src')) t.pause(); });
        if (video && video.getAttribute('src') && !document.body.classList.contains('login-open')) {
          try { var p = video.play(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* poster stands */ }
        }
      } else if (video && video.getAttribute('src')) {
        video.pause();
      }
      startFilms();
    });
  }
  if (net && typeof net.addEventListener === 'function') {
    net.addEventListener('change', startFilms);
  }
  if (reduceMq && reduceMq.addEventListener) {
    reduceMq.addEventListener('change', function () { reduce = reduceMq.matches; startFilms(); });
  }
  if (window.requestIdleCallback) requestIdleCallback(startFilms, { timeout: 1200 });
  else setTimeout(startFilms, 200);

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
    // A playing film behind a blurred scrim is decode for a picture nobody is reading;
    // every tile holds its frame while the card is up.
    pauseFilms();
  }

  function closeDoor() {
    document.body.classList.remove('login-open');
    if (typeof closeCodeView === 'function') closeCodeView(false);
    playFilms();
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
