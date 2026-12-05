/* ProfilePhoto — the shared "upload, crop, zoom" photo editor.
 *
 * Loaded by BOTH surfaces (index.html for staff, customer.html for the portal),
 * because the crop maths and the modal are the same job on both. It knows
 * nothing about authentication: the caller passes `save` / `remove` callbacks,
 * so the staff app posts with its own session and the portal posts with its own.
 *
 * The output is a square JPEG (384×384, quality .86) — small enough to live in a
 * JSON response and large enough for a 2x retina avatar.
 */
(function () {
  'use strict';

  var STAGE = 280;
  var OUT = 384;

  function injectCss() {
    if (document.getElementById('pp-css')) return;
    var style = document.createElement('style');
    style.id = 'pp-css';
    style.textContent = [
      '#pp-overlay{position:fixed;inset:0;z-index:100000;background:rgba(10,14,22,.58);',
      'display:flex;align-items:center;justify-content:center;padding:18px;',
      'font-family:var(--sans,inherit);}',
      '.pp-card{width:100%;max-width:370px;box-sizing:border-box;',
      'background:var(--surface,var(--surface-gray-1,#fff));',
      'color:var(--fg,var(--ink-gray-8,#171717));',
      'border:1px solid var(--line,var(--outline-gray-3,#c7c7c7));',
      'border-radius:18px;padding:16px;box-shadow:0 22px 70px rgba(0,0,0,.42);}',
      '.pp-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px;}',
      '.pp-head h2{font-size:1rem;line-height:1.2;margin:0;font-weight:600;}',
      '.pp-x{border:0;background:transparent;color:inherit;font-size:1.35rem;line-height:1;',
      'width:32px;height:32px;border-radius:50%;cursor:pointer;opacity:.7;}',
      '.pp-x:hover{opacity:1;background:var(--surface-2,var(--surface-gray-3,rgba(0,0,0,.06)));}',
      '.pp-stage{position:relative;width:min(280px,70vw);height:min(280px,70vw);',
      'margin:0 auto;overflow:hidden;border-radius:14px;background:#e8ecf3;',
      'touch-action:none;cursor:grab;border:1px solid rgba(0,0,0,.06);}',
      '.pp-stage.dragging{cursor:grabbing;}',
      '.pp-stage img{position:absolute;left:0;top:0;max-width:none;max-height:none;',
      'user-select:none;-webkit-user-drag:none;pointer-events:none;display:block;}',
      '.pp-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;',
      'text-align:center;padding:24px;font-size:.85rem;color:#5b6472;}',
      '.pp-zoom{display:flex;align-items:center;gap:10px;margin:14px 2px 4px;font-size:.78rem;',
      'letter-spacing:.02em;text-transform:uppercase;color:var(--fg-muted,#5a6273);}',
      '.pp-zoom input{flex:1;accent-color:var(--accent,#2440d8);}',
      '.pp-hint{margin:6px 2px 12px;font-size:.74rem;line-height:1.4;color:var(--fg-muted,#5a6273);}',
      '.pp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.pp-spacer{flex:1 1 auto;}',
      '.pp-btn{appearance:none;border:1px solid var(--line,var(--outline-gray-3,#c7c7c7));',
      'background:transparent;color:inherit;border-radius:10px;padding:8px 12px;',
      'font:inherit;font-size:.8rem;font-weight:500;cursor:pointer;}',
      '.pp-btn:hover{background:var(--surface-2,var(--surface-gray-3,rgba(0,0,0,.05)));}',
      '.pp-btn[disabled]{opacity:.45;cursor:not-allowed;}',
      '.pp-primary{background:var(--accent,#2440d8);border-color:var(--accent,#2440d8);',
      'color:var(--accent-fg,#fff);}',
      '.pp-primary:hover{filter:brightness(1.06);}',
      '.pp-danger{color:#b42318;border-color:rgba(180,35,24,.35);}',
      '.pp-msg{margin:10px 2px 0;min-height:1.1em;font-size:.76rem;line-height:1.35;color:#b42318;}',
      '.pp-msg.ok{color:var(--ok,#1d6b45);}'
    ].join('');
    document.head.appendChild(style);
  }

  function close() {
    var old = document.getElementById('pp-overlay');
    if (old && old.parentNode) old.parentNode.removeChild(old);
  }

  function openEditor(opts) {
    opts = opts || {};
    injectCss();
    close();

    var record = null;
    var img = null, natW = 0, natH = 0;
    var zoom = 1, ox = 0, oy = 0;
    var drag = null;
    var unlocked = opts.canEdit !== false;
    var canRemove = unlocked && typeof opts.remove === 'function';

    var overlay = document.createElement('div');
    overlay.id = 'pp-overlay';
    overlay.innerHTML = [
      '<div class="pp-card" role="dialog" aria-modal="true" aria-label="Profile photo">',
      '  <div class="pp-head"><h2>Profile photo</h2>',
      '    <button type="button" class="pp-x" data-pp="close" aria-label="Close">×</button></div>',
      '  <div class="pp-stage" data-pp="stage"><div class="pp-empty" data-pp="empty">',
      '    Choose a photo from your device, then drag and zoom it.</div></div>',
      '  <label class="pp-zoom">Zoom <input type="range" min="1" max="3" step="0.01" value="1" data-pp="zoom"></label>',
      '  <p class="pp-hint">The square is what people see. Drag to move the photo; pinch or use the slider to zoom.</p>',
      '  <div class="pp-actions">',
      '    <input type="file" accept="image/*" data-pp="file" hidden>',
      '    <button type="button" class="pp-btn" data-pp="choose">Choose photo</button>',
      canRemove ? '    <button type="button" class="pp-btn pp-danger" data-pp="remove">Remove</button>' : '',
      '    <span class="pp-spacer"></span>',
      '    <button type="button" class="pp-btn" data-pp="cancel">Cancel</button>',
      '    <button type="button" class="pp-btn pp-primary" data-pp="save" disabled>Save photo</button>',
      '  </div>',
      '  <p class="pp-msg" data-pp="msg" role="status"></p>',
      '</div>'
    ].join('');
    document.body.appendChild(overlay);

    var card = overlay.querySelector('.pp-card');
    var stage = overlay.querySelector('[data-pp="stage"]');
    var empty = overlay.querySelector('[data-pp="empty"]');
    var zoomInput = overlay.querySelector('[data-pp="zoom"]');
    var fileInput = overlay.querySelector('[data-pp="file"]');
    var saveBtn = overlay.querySelector('[data-pp="save"]');
    var removeBtn = overlay.querySelector('[data-pp="remove"]');
    var msg = overlay.querySelector('[data-pp="msg"]');

    function say(text, ok) {
      msg.textContent = text || '';
      msg.className = 'pp-msg' + (ok ? ' ok' : '');
    }

    function stageSize() { return stage.clientWidth || STAGE; }
    function baseScale() {
      var s = stageSize();
      return Math.max(s / (natW || 1), s / (natH || 1));
    }

    function paint() {
      if (!img) return;
      var s = stageSize();
      var sc = baseScale() * zoom;
      var dw = natW * sc, dh = natH * sc;
      ox = Math.min(0, Math.max(s - dw, ox));
      oy = Math.min(0, Math.max(s - dh, oy));
      img.style.width = dw + 'px';
      img.style.height = dh + 'px';
      img.style.transform = 'translate(' + ox + 'px,' + oy + 'px)';
    }

    function center() {
      var s = stageSize();
      var sc = baseScale() * zoom;
      ox = (s - natW * sc) / 2;
      oy = (s - natH * sc) / 2;
      paint();
    }

    function load(src) {
      var next = new Image();
      next.onload = function () {
        if (src.indexOf('blob:') === 0) { try { URL.revokeObjectURL(src); } catch (e) { /* ignore */ } }
        if (!next.naturalWidth || !next.naturalHeight) { say('That image could not be read.'); return; }
        // Replacing an already-chosen photo must not leave the old <img> stacked
        // underneath the new one.
        var oldImg = stage.querySelector('img');
        if (oldImg && oldImg.parentNode) oldImg.parentNode.removeChild(oldImg);
        img = next;
        natW = next.naturalWidth;
        natH = next.naturalHeight;
        img.className = '';
        img.alt = '';
        if (empty && empty.parentNode) empty.parentNode.removeChild(empty);
        empty = null;
        stage.appendChild(img);
        zoom = 1;
        zoomInput.value = '1';
        center();
        saveBtn.disabled = false;
        say('');
      };
      next.onerror = function () {
        if (src.indexOf('blob:') === 0) { try { URL.revokeObjectURL(src); } catch (e) { /* ignore */ } }
        say('That image could not be read.');
      };
      next.src = src;
    }

    function readFile(file) {
      if (!file) return;
      if (!/^image\//.test(String(file.type || ''))) { say('Choose an image file (JPEG or PNG).'); return; }
      if (file.size > 15 * 1024 * 1024) { say('That image is too large. Pick one under 15 MB.'); return; }
      say('');
      var url = '';
      try { url = URL.createObjectURL(file); }
      catch (e) { say('That image could not be opened.'); return; }
      load(url);
    }

    overlay.addEventListener('click', function (e) {
      var action = e.target && e.target.getAttribute ? e.target.getAttribute('data-pp') : null;
      if (e.target === overlay) { close(); return; }
      if (!action) return;
      if (action === 'close' || action === 'cancel') { close(); return; }
      if (action === 'choose') { fileInput.click(); return; }
      if (action === 'remove') { doRemove(); return; }
      if (action === 'save') { doSave(); return; }
    });

    fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      readFile(f);
    });

    zoomInput.addEventListener('input', function () {
      if (!img) return;
      var s = stageSize();
      var oldSc = baseScale() * zoom;
      var cx = (s / 2 - ox) / oldSc;
      var cy = (s / 2 - oy) / oldSc;
      zoom = parseFloat(zoomInput.value) || 1;
      var newSc = baseScale() * zoom;
      ox = s / 2 - cx * newSc;
      oy = s / 2 - cy * newSc;
      paint();
    });

    stage.addEventListener('pointerdown', function (e) {
      if (!img) return;
      drag = { x: e.clientX, y: e.clientY, ox: ox, oy: oy };
      stage.classList.add('dragging');
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* older browser */ }
      e.preventDefault();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag) return;
      ox = drag.ox + (e.clientX - drag.x);
      oy = drag.oy + (e.clientY - drag.y);
      paint();
    });
    ['pointerup', 'pointercancel'].forEach(function (t) {
      stage.addEventListener(t, function () {
        drag = null;
        stage.classList.remove('dragging');
      });
    });

    function doSave() {
      if (!img) { say('Choose a photo first.'); return; }
      saveBtn.disabled = true;
      say('Saving…', true);
      var s = stageSize();
      var sc = baseScale() * zoom;
      var sx = -ox / sc, sy = -oy / sc, sw = s / sc, sh = s / sc;
      var canvas = document.createElement('canvas');
      canvas.width = OUT;
      canvas.height = OUT;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT, OUT);
      try {
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, OUT, OUT);
      } catch (e) {
        saveBtn.disabled = false;
        say('That image could not be cropped. Try another one.');
        return;
      }
      var data = '';
      try { data = canvas.toDataURL('image/jpeg', 0.86); }
      catch (e) {
        saveBtn.disabled = false;
        say('That image could not be prepared. Try another photo.');
        return;
      }
      Promise.resolve(opts.save(data)).then(function (res) {
        if (!res || res.status !== 'ok') {
          saveBtn.disabled = false;
          say((res && res.message) || 'Could not save the photo.');
          return;
        }
        if (opts.onSaved) opts.onSaved(res.photo || data, res);
        close();
      }).catch(function () {
        saveBtn.disabled = false;
        say('Could not reach the server. Try again.');
      });
    }

    function doRemove() {
      if (!canRemove) return;
      if (!window.confirm('Remove your profile photo?')) return;
      removeBtn.disabled = true;
      say('Removing…', true);
      Promise.resolve(opts.remove()).then(function (res) {
        if (!res || res.status !== 'ok') {
          removeBtn.disabled = false;
          say((res && res.message) || 'Could not remove the photo.');
          return;
        }
        if (opts.onRemoved) opts.onRemoved(res);
        close();
      }).catch(function () {
        removeBtn.disabled = false;
        say('Could not reach the server. Try again.');
      });
    }

    // On the overlay, not document: the overlay is removed with the listener, so
    // closing with Cancel/outside cannot leave a keydown handler behind.
    overlay.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') close();
    });

    if (opts.photo) load(opts.photo);
    else say('');
    if (!unlocked) {
      saveBtn.style.display = 'none';
      if (removeBtn) removeBtn.style.display = 'none';
      say('This account uses the Indrones logo.');
    }
    var first = overlay.querySelector('.pp-x');
    if (first) { try { first.focus(); } catch (e) { /* ignore */ } }
  }

  window.ProfilePhoto = { openEditor: openEditor, close: close };
})();
