// Login-on-film previews — shared behaviour for the four concept pages.
// Review only. The form is a static mock: nothing is sent anywhere, and the
// final "verify" step only raises a toast. It exists so the four shells can be
// judged with the same content and the same states.
(function () {
  'use strict';

  var body = document.body;
  var concept = body.getAttribute('data-concept') || '1';
  var film = document.getElementById('lp-film');
  var video = document.querySelector('.lp-video');
  var shell = document.querySelector('[data-auth-shell]');
  var scrim = document.querySelector('[data-scrim]');
  var modal = document.querySelector('[data-modal]');
  var lastFocus = null;
  var state = { role: 'employee', passMode: false, email: '' };

  // ── The film: poster first, source on idle, fade on the first real frame ──
  var poster = film && film.getAttribute('data-poster');
  if (film && poster) film.style.backgroundImage = 'url("' + poster + '")';
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (video && !reduce) {
    var reveal = function () { video.classList.add('is-ready'); };
    var start = function () {
      if (video.getAttribute('src')) return;
      video.setAttribute('src', video.getAttribute('data-src'));
      video.play().catch(function () { /* poster stands */ });
    };
    if (video.requestVideoFrameCallback) {
      try { video.requestVideoFrameCallback(reveal); } catch (e) { reveal(); }
    }
    video.addEventListener('playing', reveal, { once: true });
    if (window.requestIdleCallback) requestIdleCallback(start, { timeout: 1200 });
    else setTimeout(start, 200);
  }

  if (!shell) return;

  // ── One auth surface, four shells ─────────────────────────────────────────
  shell.innerHTML = [
    '<div class="lp-auth-head">',
    '  <div class="lp-tabs" role="tablist" aria-label="Choose a space">',
    '    <button type="button" role="tab" data-role="employee" aria-selected="true">Employee space</button>',
    '    <button type="button" role="tab" data-role="customer" aria-selected="false">Customer space</button>',
    '  </div>',
    '  <button type="button" class="lp-x" data-close aria-label="Back to the film">&times;</button>',
    '</div>',
    '<div class="lp-auth-body" data-state="email">',
    '  <p class="lp-kicker" data-kicker>Employee access</p>',
    '  <h2 class="lp-h2" data-title>Employee space</h2>',
    '  <p class="lp-sub" data-sub></p>',
    '  <form class="lp-form" novalidate>',
    '    <label class="lp-field"><span data-email-label>Work email</span>',
    '      <input type="email" data-email placeholder="you@indrones.com" autocomplete="email" spellcheck="false">',
    '    </label>',
    '    <p class="lp-hint" data-hint></p>',
    '    <label class="lp-field lp-pass" data-pass-wrap hidden><span>Password</span>',
    '      <input type="password" data-password placeholder="Your password" autocomplete="current-password">',
    '    </label>',
    '    <p class="lp-error" data-error hidden></p>',
    '    <button type="submit" class="lp-primary" data-continue>Continue</button>',
    '  </form>',
    '  <div class="lp-or" data-or><span>or</span></div>',
    '  <button type="button" class="lp-google" data-google><span class="lp-g" aria-hidden="true">G</span> Continue with Google</button>',
    '  <div class="lp-links">',
    '    <button type="button" class="lp-link" data-password-toggle>Use password instead</button>',
    '    <button type="button" class="lp-link" data-unlock>Unlock with fingerprint</button>',
    '  </div>',
    '  <p class="lp-fine" data-fine>By continuing you acknowledge the <a href="../terms.html">Terms &amp; Conditions</a> and <a href="../privacy.html">Privacy Policy</a>.</p>',
    '  <p class="lp-fine lp-register" data-register hidden>Not registered yet? Write to <b>customer.relations@indrones.com</b> for onboarding.</p>',
    '</div>',
    '<div class="lp-auth-body lp-code" data-state="code" hidden>',
    '  <button type="button" class="lp-back" data-back>&larr; Back</button>',
    '  <p class="lp-kicker">Check your email</p>',
    '  <h2 class="lp-h2">Enter the 6-digit code</h2>',
    '  <p class="lp-sub">We sent it to <b data-code-email></b></p>',
    '  <div class="lp-otp" data-otp></div>',
    '  <p class="lp-error" data-code-error hidden></p>',
    '  <button type="button" class="lp-primary" data-verify>Verify and enter</button>',
    '  <p class="lp-fine">The code is valid for this working day. Preview only — no code is sent.</p>',
    '  <button type="button" class="lp-link lp-resend" data-resend>Resend the code</button>',
    '</div>',
    '<div class="lp-auth-foot">',
    '  <a href="../faq.html">Help &amp; FAQ</a>',
    '  <label class="lp-lang"><span>Language</span><select data-lang><option>English</option><option>हिन्दी</option></select></label>',
    '</div>'
  ].join('');

  var $ = function (sel) { return shell.querySelector(sel); };
  var tabs = shell.querySelectorAll('.lp-tabs [data-role]');
  var emailState = $('[data-state="email"]');
  var codeState = $('[data-state="code"]');
  var kicker = $('[data-kicker]');
  var title = $('[data-title]');
  var sub = $('[data-sub]');
  var hint = $('[data-hint]');
  var email = $('[data-email]');
  var emailLabel = $('[data-email-label]');
  var passWrap = $('[data-pass-wrap]');
  var password = $('[data-password]');
  var errorEl = $('[data-error]');
  var codeError = $('[data-code-error]');
  var continueBtn = $('[data-continue]');
  var googleBtn = $('[data-google]');
  var orEl = $('[data-or]');
  var passToggle = $('[data-password-toggle]');
  var unlockBtn = $('[data-unlock]');
  var fine = $('[data-fine]');
  var register = $('[data-register]');
  var codeEmail = $('[data-code-email]');
  var otpWrap = $('[data-otp]');
  var verifyBtn = $('[data-verify]');
  var backBtn = $('[data-back]');
  var resendBtn = $('[data-resend]');

  for (var i = 0; i < 6; i++) {
    var input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'numeric';
    input.autocomplete = 'one-time-code';
    input.maxLength = 1;
    input.setAttribute('aria-label', 'Digit ' + (i + 1));
    otpWrap.appendChild(input);
  }
  var otp = Array.prototype.slice.call(otpWrap.querySelectorAll('input'));

  var ROLES = {
    employee: {
      kicker: 'Employee access',
      title: 'Employee space',
      sub: 'Sign in with your Indrones email. We will send a 6-digit code.',
      hint: 'Use the address your account was provisioned with.',
      label: 'Work email',
      placeholder: 'you@indrones.com',
      google: true,
      password: true
    },
    customer: {
      kicker: 'Customer access',
      title: 'Customer space',
      sub: 'Sign in with the official email registered with us.',
      hint: 'Use the email given during onboarding.',
      label: 'Registered email',
      placeholder: 'you@company.com',
      google: false,
      password: false
    }
  };

  // ── State ─────────────────────────────────────────────────────────────────
  function setRole(role, keepValues) {
    state.role = role;
    var r = ROLES[role];
    tabs.forEach(function (b) {
      var on = b.getAttribute('data-role') === role;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    kicker.textContent = r.kicker;
    title.textContent = r.title;
    sub.textContent = r.sub;
    hint.textContent = r.hint;
    emailLabel.textContent = r.label;
    email.placeholder = r.placeholder;
    googleBtn.hidden = !r.google;
    orEl.hidden = !r.google;
    passToggle.hidden = !r.password;
    register.hidden = role !== 'customer';
    fine.hidden = role === 'customer';
    if (!keepValues) resetForm();
    setPasswordMode(false);
    if (role === 'customer') {
      email.placeholder = 'you@company.com';
    }
  }

  function setPasswordMode(on) {
    if (on && !ROLES[state.role].password) on = false;
    state.passMode = on;
    passWrap.hidden = !on;
    continueBtn.textContent = on ? 'Sign in' : 'Continue';
    passToggle.textContent = on ? 'Use a 6-digit code instead' : 'Use password instead';
    if (on) setTimeout(function () { password.focus(); }, 30);
  }

  function resetForm() {
    email.value = '';
    password.value = '';
    errorEl.hidden = true;
    codeError.hidden = true;
    otp.forEach(function (o) { o.value = ''; });
    showState('email');
  }

  function showState(which) {
    emailState.hidden = which !== 'email';
    codeState.hidden = which !== 'code';
    if (which === 'email') {
      emailState.scrollTop = 0;
      setTimeout(function () {
        try { email.focus({ preventScroll: true }); } catch (e) { email.focus(); }
      }, 30);
    } else {
      codeState.scrollTop = 0;
      setTimeout(function () { otp[0].focus(); }, 40);
    }
  }

  function showError(el, msg) {
    el.textContent = msg;
    el.hidden = false;
  }

  // ── Open / close ──────────────────────────────────────────────────────────
  function open(role, trigger) {
    if (!ROLES[role]) role = 'employee';
    lastFocus = trigger || document.activeElement;
    body.classList.add('open');
    body.setAttribute('data-open-role', role);
    shell.setAttribute('aria-hidden', 'false');
    setRole(role);
    resetForm();
    shell.scrollTop = 0;
    setTimeout(function () {
      try { email.focus({ preventScroll: true }); } catch (e) { email.focus(); }
    }, concept === '3' ? 260 : 380);
  }

  function close() {
    body.classList.remove('open');
    body.removeAttribute('data-open-role');
    shell.setAttribute('aria-hidden', 'true');
    setPasswordMode(false);
    if (lastFocus && lastFocus.focus) {
      setTimeout(function () { lastFocus.focus(); }, 60);
    }
  }

  document.querySelectorAll('[data-open]').forEach(function (b) {
    b.addEventListener('click', function () { open(b.getAttribute('data-open'), b); });
  });

  shell.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-close]')) { close(); return; }
    var tab = t.closest('[data-role]');
    if (tab) { setRole(tab.getAttribute('data-role')); return; }
    if (t.closest('[data-back]')) { showState('email'); return; }
    if (t.closest('[data-password-toggle]')) { setPasswordMode(!state.passMode); return; }
    if (t.closest('[data-google]')) { toast('Preview: Google sign-in would open from here.'); return; }
    if (t.closest('[data-unlock]')) { toast('Preview: fingerprint / pattern unlock would run here.'); return; }
    if (t.closest('[data-resend]')) { toast('Preview: a fresh code would be sent to ' + (state.email || 'the address above') + '.'); return; }
    if (t.closest('[data-verify]')) { verify(); return; }
  });

  if (scrim) scrim.addEventListener('click', close);
  if (modal) modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && body.classList.contains('open')) close();
  });

  // ── The mock form ─────────────────────────────────────────────────────────
  shell.querySelector('.lp-form').addEventListener('submit', function (e) {
    e.preventDefault();
    submit();
  });

  function submit() {
    var value = email.value.trim();
    errorEl.hidden = true;
    if (!value || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      showError(errorEl, 'Enter a valid email address.');
      email.focus();
      return;
    }
    state.email = value;
    if (state.passMode) {
      if (!password.value) {
        showError(errorEl, 'Enter your password.');
        password.focus();
        return;
      }
      toast('Preview: password sign-in would continue into ' + ROLES[state.role].title + '.');
      return;
    }
    codeEmail.textContent = value;
    showState('code');
  }

  email.addEventListener('input', function () { errorEl.hidden = true; });
  password.addEventListener('input', function () { errorEl.hidden = true; });

  otp.forEach(function (el, i) {
    el.addEventListener('input', function () {
      el.value = el.value.replace(/\D/g, '').slice(-1);
      codeError.hidden = true;
      if (el.value && otp[i + 1]) otp[i + 1].focus();
    });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Backspace' && !el.value && otp[i - 1]) {
        otp[i - 1].focus();
        otp[i - 1].value = '';
        e.preventDefault();
      }
      if (e.key === 'ArrowLeft' && otp[i - 1]) { otp[i - 1].focus(); e.preventDefault(); }
      if (e.key === 'ArrowRight' && otp[i + 1]) { otp[i + 1].focus(); e.preventDefault(); }
    });
    el.addEventListener('paste', function (e) {
      var text = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
      if (!text) return;
      e.preventDefault();
      text.split('').forEach(function (d, j) { if (otp[j]) otp[j].value = d; });
      (otp[Math.min(text.length, 5)] || otp[5]).focus();
    });
  });

  function verify() {
    codeError.hidden = true;
    var code = otp.map(function (o) { return o.value; }).join('');
    if (code.length !== 6) {
      showError(codeError, 'Enter all six digits.');
      otp[0].focus();
      return;
    }
    toast('Preview: verified. The live build would open ' + ROLES[state.role].title + '.');
  }

  // ── Toast ─────────────────────────────────────────────────────────────────
  var toastEl = document.createElement('div');
  toastEl.className = 'lp-toast';
  toastEl.setAttribute('role', 'status');
  document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2800);
  }

  // ── Initial paint / deep link ─────────────────────────────────────────────
  setRole('employee');
  shell.setAttribute('aria-hidden', 'true');

  var q = new URLSearchParams(window.location.search);
  var openRole = q.get('open');
  if (openRole === 'employee' || openRole === 'customer') {
    setTimeout(function () {
      open(openRole, document.querySelector('[data-open="' + openRole + '"]'));
    }, 250);
  }

  // Mark the switcher's current concept.
  document.querySelectorAll('.lp-switch a').forEach(function (a) {
    if (a.getAttribute('data-concept') === concept) a.classList.add('is-active');
  });
})();
