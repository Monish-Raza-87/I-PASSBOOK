/* I-PASSBOOK Chat - shared transport + UI for employee and customer pages.
   Classic script (window.IPChat). Staging transport is REST + SSE; production
   swaps the base URL/token endpoint without changing the UI contract. */
(function () {
  'use strict';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }
  const isLocal = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname || '');
  function baseUrl(opts) {
    if (opts && opts.baseUrl) return String(opts.baseUrl).replace(/\/+$/, '');
    if (window.IP_CHAT_URL) return String(window.IP_CHAT_URL).replace(/\/+$/, '');
    try { const saved = localStorage.getItem('ipb_chat_url'); if (saved) return saved.replace(/\/+$/, ''); } catch (_) {}
    return isLocal() ? 'http://127.0.0.1:8787' : '';
  }
  function ensureCss() {
    if (document.getElementById('ipc-css')) return;
    const link = document.createElement('link');
    link.id = 'ipc-css';
    link.rel = 'stylesheet';
    let v = 'staging';
    try { if (typeof APP_VERSION !== 'undefined') v = APP_VERSION; } catch (_) {}
    link.href = 'chat.css?v=' + encodeURIComponent(v);
    document.head.appendChild(link);
  }
  function initials(name, email) {
    const s = String(name || email || '?').trim();
    const parts = s.split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function shortTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
  }
  function dayLabel(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const today = new Date(); const y = new Date(Date.now() - 86400000);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function fileSize(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
    return (n / 1048576).toFixed(1) + ' MB';
  }
  function fileData(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve({ name: file.name, mime: file.type || 'application/octet-stream', size: file.size, dataBase64: String(fr.result || '') });
      fr.onerror = () => reject(new Error('Could not read ' + file.name));
      fr.readAsDataURL(file);
    });
  }
  function apiClient(base, token) {
    return async function api(pathname, init) {
      const opts = init || {};
      const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
      if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = 'Bearer ' + token;
      let res;
      try { res = await fetch(base + '/api/chat' + pathname, Object.assign({}, opts, { headers })); }
      catch (_) { throw new Error('Chat server is unreachable.'); }
      let data = null;
      try { data = await res.json(); } catch (_) {}
      if (!res.ok || (data && data.status === 'error')) throw new Error((data && data.message) || ('Request failed (' + res.status + ')'));
      return data;
    };
  }

  function mount(target, options) {
    ensureCss();
    const opts = options || {};
    const host = target || document.body;
    const old = document.getElementById('ipc-overlay');
    if (old) old.remove();
    const overlay = document.createElement('div');
    overlay.id = 'ipc-overlay';
    overlay.className = 'ipc-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <div class="ipc-shell" id="ipc-shell">
        <aside class="ipc-side">
          <div class="ipc-side-head">
            <div class="ipc-brand"><b>Chat</b><small id="ipc-me"></small></div>
            <button type="button" class="ipc-icon-btn" id="ipc-close" title="Close chat" aria-label="Close chat">&times;</button>
          </div>
          <div class="ipc-side-tools">
            <button type="button" class="ipc-new-btn" id="ipc-new">+ New chat</button>
          </div>
          <div class="ipc-tabs" id="ipc-tabs"></div>
          <div class="ipc-search"><input type="search" id="ipc-search" placeholder="Search chats" autocomplete="off" /></div>
          <div class="ipc-list" id="ipc-conv-list"></div>
          <div class="ipc-help-links">
            <button type="button" class="ipc-help-link" id="ipc-ask-iira">Ask IIRA</button>
            <a class="ipc-help-link" id="ipc-faq-link" href="./faq.html">Help &amp; FAQ</a>
          </div>
          <div class="ipc-conn" id="ipc-conn">Connecting...</div>
        </aside>
        <main class="ipc-main">
          <div class="ipc-main-head" id="ipc-head"></div>
          <div class="ipc-msg-wrap" id="ipc-msg-wrap"><div class="ipc-msgs" id="ipc-msgs"></div></div>
          <div class="ipc-compose" id="ipc-compose">
            <div class="ipc-stage" id="ipc-stage"></div>
            <div class="ipc-compose-row">
              <button type="button" class="ipc-attach-btn" id="ipc-attach" title="Attach files">Attach</button>
              <input type="file" id="ipc-file" multiple hidden accept="image/png,image/jpeg,image/webp,application/pdf,.bin,.log,.txt,.csv,application/octet-stream" />
              <textarea id="ipc-input" rows="1" placeholder="Write a message..."></textarea>
              <button type="button" class="ipc-send" id="ipc-send">Send</button>
            </div>
            <div class="ipc-compose-hint">Enter to send · Shift+Enter for a new line</div>
          </div>
        </main>
      </div>
      <div class="ipc-modal-host" id="ipc-modal-host"></div>`;
    host.appendChild(overlay);

    const $ = sel => overlay.querySelector(sel);
    // Help links stay available even when the chat backend is offline or not
    // configured: FAQ and IIRA are independent of the conversation transport.
    const faqLink = $('#ipc-faq-link');
    if (faqLink) {
      if (opts.faqHref) faqLink.setAttribute('href', opts.faqHref);
      faqLink.addEventListener('click', (e) => {
        if (typeof opts.onOpenFaq === 'function') {
          e.preventDefault();
          close();
          opts.onOpenFaq();
          return;
        }
        close(); // default href navigates the page (e.g. ./faq.html in the portal)
      });
    }
    const askIiraBtn = $('#ipc-ask-iira');
    if (askIiraBtn) {
      askIiraBtn.addEventListener('click', () => {
        if (typeof opts.onAskIira === 'function') { close(); opts.onAskIira(); return; }
        const fab = document.getElementById('chat-fab');
        if (fab) { close(); fab.click(); return; }
        const standby = document.getElementById('iira-standby-btn');
        if (standby) { close(); standby.click(); return; }
        const hostBox = $('#ipc-modal-host');
        if (hostBox) {
          const toast = document.createElement('div');
          toast.className = 'ipc-toast';
          toast.textContent = 'IIRA is available from the portal support button.';
          hostBox.appendChild(toast);
          setTimeout(() => toast.remove(), 3200);
        }
      });
    }

    let base = baseUrl(opts);
    let token = '';
    let identity = {};
    let me = null;
    let conversations = [];
    let directory = { employees: [], customers: [], companies: [] };
    let supportPool = [];
    let activeId = '';
    let messages = {};
    let staged = [];
    let filter = 'all';
    let search = '';
    let conn = 'connecting';
    let esCtrl = null;
    let reconnectTimer = null;
    let currentTitle = '';
    let typingUsers = {};
    let typingTimers = {};
    let lastTypingSent = 0;
    let sending = {};
    let api = null;
    let closed = false;

    function setConn(state, text) {
      conn = state;
      const el = $('#ipc-conn');
      if (el) {
        el.textContent = text || (state === 'online' ? 'Connected' : state === 'connecting' ? 'Connecting...' : 'Reconnecting...');
        el.dataset.state = state;
      }
    }
    function activeConv() { return conversations.find(c => c.id === activeId) || null; }
    function canUseChat() { return !!me; }
    function isStaff() { return me && me.role !== 'customer'; }
    function isSupport() { return isStaff() && !!me.support; }

    function sortConvs() {
      conversations.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }
    function replaceConv(summary) {
      if (!summary || !summary.id) return;
      const i = conversations.findIndex(c => c.id === summary.id);
      if (i >= 0) conversations[i] = Object.assign({}, conversations[i], summary);
      else conversations.push(summary);
      sortConvs();
    }

    async function ensureAuth() {
      let identityNext = typeof opts.getIdentity === 'function' ? await opts.getIdentity() : (opts.identity || {});
      identityNext = Object.assign({ email: '', name: '', company: '', role: 'employee' }, identityNext || {});
      if (isLocal()) {
        const as = new URLSearchParams(location.search).get('chatAs');
        if (as) {
          if (as.indexOf('customer:') === 0) identityNext = { email: as.slice(9), name: identityNext.name || 'Customer', company: identityNext.company || 'Customer Company', role: 'customer' };
          else identityNext = { email: as.replace(/^employee:/, ''), name: identityNext.name || '', company: '', role: 'employee' };
        }
      }
      const nextKey = String(identityNext.email || '').toLowerCase();
      const curKey = String((me && me.email) || '').toLowerCase();
      if (token && api) {
        if (!nextKey || !curKey || nextKey === curKey) return;
        // Account changed in this tab: drop the previous account's token, UI
        // state and stream so nothing from the old session can be reused.
        unsubscribe();
        token = ''; api = null; me = null; conversations = [];
        directory = { employees: [], customers: [], companies: [] };
        supportPool = []; activeId = ''; messages = {}; staged = [];
        filter = 'all'; search = ''; typingUsers = {}; typingTimers = {}; sending = {}; currentTitle = '';
      }
      identity = identityNext;
      if (opts.getToken) token = await opts.getToken();
      if (!token) {
        if (!isLocal() && !opts.devAuth) throw new Error('Chat sign-in is not configured.');
        const dev = await fetch(base + '/api/chat/dev-session', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: identity.email, name: identity.name, company: identity.company, role: identity.role }),
        }).then(r => r.json());
        if (!dev || dev.status !== 'ok' || !dev.token) throw new Error((dev && dev.message) || 'Could not sign in to chat.');
        token = dev.token;
        if (!me) me = dev.me || identity;
      }
      api = apiClient(base, token);
      if (!me) me = identity;
    }

    async function open() {
      closed = false;
      overlay.hidden = false;
      document.body.classList.add('ipc-open');
      if (!base) {
        $('#ipc-conn').textContent = 'Chat backend is not configured for this build.';
        $('#ipc-msgs').innerHTML = `<div class="ipc-empty"><h3>Chat is not configured</h3><p>Set the chat service URL for this deployment. Ask IIRA and the support form still work.</p></div>`;
        return;
      }
      setConn('connecting');
      if (typeof opts.onOpen === 'function') opts.onOpen();
      try {
        await ensureAuth();
        const boot = await api('/bootstrap');
        me = boot.me || identity;
        conversations = boot.conversations || [];
        directory = boot.directory || { employees: [], customers: [], companies: [] };
        supportPool = boot.supportPool || [];
        sortConvs();
        paintMe();
        paintTabs();
        subscribe();
        if (!activeId) {
          const own = conversations.find(c => c.type === (me.role === 'customer' ? 'customer_person' : 'internal'))
            || conversations.find(c => c.type !== 'internal') || conversations[0];
          if (own) activeId = own.id;
        }
        if (activeId) await openConversation(activeId, true);
        else { paintAll(); }
      } catch (e) {
        setConn('error', 'Chat unavailable');
        $('#ipc-msgs').innerHTML = `<div class="ipc-empty"><h3>Chat is offline</h3><p>${esc((e && e.message) || 'Could not reach chat.')}</p><p>Ask IIRA, email, or the support form remain available.</p><button type="button" class="ipc-new-btn" id="ipc-retry">Try again</button></div>`;
        const retry = $('#ipc-retry'); if (retry) retry.addEventListener('click', () => open());
      }
    }

    function paintMe() {
      const el = $('#ipc-me');
      if (el && me) el.textContent = me.role === 'customer' ? (me.company || 'Customer') : (me.name || me.email) + (isSupport() ? ' · Support' : '');
      const nb = $('#ipc-new');
      if (nb) nb.hidden = !me;
    }

    function handleStreamEvent(name, data) {
      try {
        if (name === 'hello') { setConn('online', 'Connected'); return; }
        if (name === 'conversation') {
          const s = JSON.parse(data); replaceConv(s); paintList(); if (s.id === activeId) paintHead();
          return;
        }
        if (name === 'message') {
          const ev = JSON.parse(data);
          const cid = ev.conversationId;
          if (!messages[cid]) messages[cid] = [];
          upsertMessage(cid, ev.message);
          if (cid === activeId) {
            paintMessages(true);
            if (document.visibilityState === 'visible' && ev.message.sender && ev.message.sender.email !== me.email) markRead(cid);
          } else if (ev.message.sender && ev.message.sender.email !== me.email) {
            const c = conversations.find(x => x.id === cid);
            if (c) { c.unread = (c.unread || 0) + 1; paintList(); }
          }
          return;
        }
        if (name === 'typing') {
          const ev = JSON.parse(data);
          if (!ev || !ev.user || ev.user.email === me.email) return;
          typingUsers[ev.conversationId] = ev.user.name || ev.user.email;
          clearTimeout(typingTimers[ev.conversationId]);
          typingTimers[ev.conversationId] = setTimeout(() => { delete typingUsers[ev.conversationId]; if (activeId === ev.conversationId) paintHead(); }, 3200);
          if (activeId === ev.conversationId) paintHead();
        }
      } catch (_) {}
    }
    function unsubscribe() {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      if (esCtrl) { try { esCtrl.abort(); } catch (_) {} esCtrl = null; }
    }
    function subscribe() {
      unsubscribe();
      let attempt = 0;
      const connect = async () => {
        if (closed) return;
        const ctrl = new AbortController();
        esCtrl = ctrl;
        try {
          // fetch streaming instead of EventSource so the bearer token travels in
          // an Authorization header, never in the event-stream URL.
          const res = await fetch(base + '/api/chat/events', {
            headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
            cache: 'no-store', signal: ctrl.signal,
          });
          if (!res.ok || !res.body) throw new Error('stream failed');
          setConn('online', 'Connected');
          attempt = 0;
          const reader = res.body.getReader();
          const dec = new TextDecoder();
          let buf = '';
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += dec.decode(value, { stream: true });
            let cut;
            while ((cut = buf.indexOf('\n\n')) >= 0) {
              const block = buf.slice(0, cut); buf = buf.slice(cut + 2);
              let evName = 'message', data = '';
              block.split(/\r?\n/).forEach(line => {
                if (line.indexOf('event:') === 0) evName = line.slice(6).trim();
                else if (line.indexOf('data:') === 0) data += line.slice(5).trim();
              });
              if (data) handleStreamEvent(evName, data);
            }
          }
        } catch (_) { /* aborted or connection dropped */ }
        if (!closed && esCtrl === ctrl) {
          setConn('reconnecting', 'Reconnecting...');
          attempt++;
          reconnectTimer = setTimeout(connect, Math.min(1000 * Math.pow(2, attempt - 1), 15000));
        }
      };
      connect();
    }
    const ATT_IMAGE_MIME = /^image\/(png|jpe?g|webp|gif)$/i;
    const attCache = new Map();
    function attachmentBlob(att) {
      if (!att || !att.id) return Promise.reject(new Error('Missing attachment'));
      if (attCache.has(att.id)) return attCache.get(att.id);
      const p = fetch(base + '/api/chat/attachments/' + encodeURIComponent(att.id), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      }).then(async res => {
        if (!res.ok) throw new Error('Could not open attachment');
        const blob = await res.blob();
        // Only the four raster image types may carry an image MIME. Everything else
        // is forced to an inert binary type, whatever the server or caller claimed,
        // so a blob URL can never become same-origin executable HTML/SVG.
        const type = ATT_IMAGE_MIME.test(att.mime || '') && ATT_IMAGE_MIME.test(blob.type || att.mime || '')
          ? String(att.mime || blob.type).toLowerCase()
          : 'application/octet-stream';
        const safeBlob = (type !== blob.type) ? new Blob([blob], { type }) : blob;
        return { url: URL.createObjectURL(safeBlob), name: att.name || 'attachment', mime: type };
      }).catch(err => { attCache.delete(att.id); throw err; });
      attCache.set(att.id, p);
      return p;
    }
    async function hydrateAttachments(root) {
      if (!root || !root.querySelectorAll) return;
      const nodes = root.querySelectorAll('[data-att-id]');
      for (const el of nodes) {
        const id = el.getAttribute('data-att-id');
        const att = {
          id,
          name: el.getAttribute('data-att-name') || 'attachment',
          mime: el.getAttribute('data-att-mime') || '',
        };
        try {
          const rec = await attachmentBlob(att);
          if (!el.isConnected) continue;
          if (el.tagName === 'IMG') el.src = rec.url;
          else {
            el.href = rec.url;
            if (el.hasAttribute('data-download')) el.setAttribute('download', rec.name);
          }
        } catch (_) { /* leave the placeholder inert */ }
      }
    }
    function attachmentAnchor(a, extraClass) {
      const attrs = `data-att-id="${esc(a.id)}" data-att-name="${esc(a.name || 'attachment')}" data-att-mime="${esc(a.mime || '')}"`;
      if (ATT_IMAGE_MIME.test(a.mime || '')) {
        return `<a class="${extraClass}" href="#" ${attrs} target="_blank" rel="noopener"><img ${attrs} alt="${esc(a.name || '')}" loading="lazy" /></a>`;
      }
      return `<a class="${extraClass}" href="#" ${attrs} data-download="1">${esc(a.name || 'attachment')}</a>`;
    }
    function attachmentBlobForTest() { return null; }

    function paintTabs() {
      const tabs = me && me.role === 'customer'
        ? [['all', 'All'], ['unread', 'Unread']]
        : [['all', 'All'], ['customers', 'Customers'], ['internal', 'Internal'], ['unread', 'Unread']];
      const box = $('#ipc-tabs');
      if (!box) return;
      if (!tabs.some(t => t[0] === filter)) filter = 'all';
      box.innerHTML = tabs.map(([k, label]) => `<button type="button" class="ipc-tab${filter === k ? ' is-active' : ''}" data-tab="${k}">${esc(label)}</button>`).join('');
    }

    function filteredConvs() {
      const q = String(search || '').trim().toLowerCase();
      return conversations.filter(c => {
        if (filter === 'customers' && c.type === 'internal') return false;
        if (filter === 'internal' && c.type !== 'internal') return false;
        if (filter === 'unread' && !(c.unread > 0)) return false;
        if (!q) return true;
        const hay = [c.displayTitle, c.title, c.company, c.customerName, c.customerEmail, (c.irNumbers || []).join(' '), (c.lastMessage && c.lastMessage.text) || ''].join(' ').toLowerCase();
        return hay.indexOf(q) >= 0;
      });
    }

    function typeLabel(c) {
      if (c.type === 'internal') return 'Internal';
      if (c.type === 'customer_company') return 'Company group';
      return 'Customer';
    }

    function paintList() {
      const box = $('#ipc-conv-list');
      if (!box) return;
      const list = filteredConvs();
      if (!list.length) {
        box.innerHTML = `<div class="ipc-list-empty">${conversations.length ? 'No chats match.' : 'No conversations yet.'}${isStaff() ? ' Start a new chat to begin.' : ''}</div>`;
        return;
      }
      box.innerHTML = list.map(c => {
        const last = c.lastMessage ? c.lastMessage.text : '';
        const unread = Number.isFinite(Number(c.unread)) ? Math.max(0, Number(c.unread)) : 0;
        const irs = (c.irNumbers || []).slice(0, 2).map(ir => `<span class="ipc-mini-ir">${esc(ir)}</span>`).join('');
        return `<button type="button" class="ipc-conv${c.id === activeId ? ' is-active' : ''}${unread > 0 ? ' has-unread' : ''}" data-conv="${esc(c.id)}">
          <span class="ipc-avatar">${esc(initials(c.displayTitle, c.customerEmail))}</span>
          <span class="ipc-conv-body">
            <span class="ipc-conv-top"><span class="ipc-conv-name">${esc(c.displayTitle)}</span><span class="ipc-conv-time">${esc(shortTime(c.updatedAt))}</span></span>
            <span class="ipc-conv-sub"><span class="ipc-conv-prev">${esc(last || typeLabel(c))}</span>${irs}${unread > 0 ? `<span class="ipc-unread">${esc(unread)}</span>` : ''}</span>
          </span>
        </button>`;
      }).join('');
    }

    function irList() {
      try {
        const list = typeof opts.getIrs === 'function' ? opts.getIrs() : [];
        return Array.isArray(list) ? list.map(x => typeof x === 'string' ? x : (x && (x.irNumber || x.id || x))).filter(Boolean) : [];
      } catch (_) { return []; }
    }

    function paintHead() {
      const box = $('#ipc-head');
      const c = activeConv();
      if (!box) return;
      if (!c) {
        box.innerHTML = '<div class="ipc-head-title">Chat</div>';
        $('#ipc-compose').hidden = true;
        return;
      }
      $('#ipc-compose').hidden = false;
      const staff = isStaff();
      const metaBits = [typeLabel(c), c.company || '', c.customerEmail && staff ? c.customerEmail : ''].filter(Boolean);
      const handled = c.handledBy && c.type !== 'internal' ? `<span class="ipc-handled">Handled by ${esc(c.handledBy.name || c.handledBy.email)}</span>` : '';
      const typing = typingUsers[c.id] ? `<span class="ipc-typing">${esc(typingUsers[c.id])} is typing...</span>` : '';
      const chips = (c.irNumbers || []).map(ir => `<span class="ipc-ir-chip">${esc(ir)}<button type="button" data-remove-ir="${esc(ir)}" title="Remove IR label">&times;</button></span>`).join('');
      const irOptions = irList().filter(ir => !(c.irNumbers || []).includes(ir)).slice(0, 80).map(ir => `<option value="${esc(ir)}"></option>`).join('');
      const canTag = opts.allowIrTagging !== false;
      box.innerHTML = `
        <div class="ipc-head-main">
          <button type="button" class="ipc-back" id="ipc-back" title="Back to conversations" aria-label="Back to conversations">&#8592;</button>
          <div class="ipc-head-titles">
            ${staff
              ? `<input class="ipc-title-input" id="ipc-title" value="${esc(c.title || '')}" placeholder="${esc(c.displayTitle)}" aria-label="Conversation name" />`
              : `<div class="ipc-head-title">${esc(c.displayTitle)}</div>`}
            <div class="ipc-head-meta">${metaBits.map(esc).join(' · ')}${handled}${typing}</div>
          </div>
        </div>
        ${canTag ? `<div class="ipc-ir-row"><span class="ipc-ir-label">IR labels</span>${chips || '<span class="ipc-ir-none">Not linked to an IR</span>'}
          <input id="ipc-ir-input" class="ipc-ir-input" list="ipc-ir-options" placeholder="Tag IR, e.g. IR409" autocomplete="off" />
          <datalist id="ipc-ir-options">${irOptions}</datalist>
          <button type="button" class="ipc-mini-btn" id="ipc-ir-add">Tag IR</button></div>` : ''}`;
      currentTitle = c.title || '';
    }

    function attachmentUrl(att) {
      return base + '/api/chat/attachments/' + encodeURIComponent(att.id);
    }
    function messageHtml(m, c) {
      const mine = m.sender && me && m.sender.email === me.email;
      const who = m.sender && (m.sender.name || m.sender.email) || 'Unknown';
      const role = m.sender && m.sender.role === 'employee' && c.type !== 'internal' ? 'Support' : (m.sender && m.sender.role === 'customer' ? 'Customer' : '');
      const atts = (m.attachments || []).map((a, idx) => {
        if (m._pending && a._local) return `<span class="ipc-att-chip">${esc(a.name)} · ${fileSize(a.size)}</span>`;
        if (ATT_IMAGE_MIME.test(a.mime || '')) return attachmentAnchor(a, 'ipc-att-img');
        const attrs = `data-att-id="${esc(a.id)}" data-att-name="${esc(a.name || 'attachment')}" data-att-mime="${esc(a.mime || '')}"`;
        return `<a class="ipc-att-chip" href="#" ${attrs} data-download="1">${esc(a.name)} · ${fileSize(a.size)}</a>`;
      }).join('');
      const status = m._pending ? '<span class="ipc-msg-state">Sending...</span>'
        : m._failed ? `<span class="ipc-msg-state is-failed">Failed <button type="button" class="ipc-retry" data-retry="${esc(m.clientId || m.id)}">Retry</button></span>` : '';
      return `<div class="ipc-msg${mine ? ' mine' : ''}${m._failed ? ' failed' : ''}" data-msg-id="${esc(m.id || '')}">
        <span class="ipc-avatar${mine ? ' mine' : ''}">${esc(initials(who))}</span>
        <div class="ipc-msg-body">
          <div class="ipc-msg-meta"><b>${esc(who)}</b>${role ? `<span class="ipc-role">${esc(role)}</span>` : ''}<time>${esc(shortTime(m.createdAt))}</time></div>
          ${m.text ? `<div class="ipc-bubble">${esc(m.text).replace(/\n/g, '<br>')}</div>` : ''}
          ${atts ? `<div class="ipc-atts">${atts}</div>` : ''}
          ${status}
        </div>
      </div>`;
    }

    function paintMessages(scrollBottom) {
      const box = $('#ipc-msgs');
      const wrap = $('#ipc-msg-wrap');
      const c = activeConv();
      if (!box) return;
      if (!c) { box.innerHTML = ''; return; }
      const list = messages[c.id] || [];
      if (!list.length) {
        box.innerHTML = `<div class="ipc-empty"><h3>${c.type === 'internal' ? 'Start an internal conversation' : (me.role === 'customer' ? 'Chat with Indrones Support' : 'Start the conversation')}</h3><p>${me.role === 'customer' ? 'Ask about any IR or after-sales topic. Files you share here are kept with the support conversation.' : 'Use the IR tags above to file this conversation and its files into the IR context.'}</p></div>`;
        return;
      }
      let lastDay = '';
      const html = list.map(m => {
        const day = dayLabel(m.createdAt);
        let sep = '';
        if (day && day !== lastDay) { sep = `<div class="ipc-day">${esc(day)}</div>`; lastDay = day; }
        return sep + messageHtml(m, c);
      }).join('');
      const nearBottom = !wrap || (wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 180);
      box.innerHTML = html;
      hydrateAttachments(box);
      if (scrollBottom || nearBottom) {
        requestAnimationFrame(() => { if (wrap) wrap.scrollTop = wrap.scrollHeight; });
      }
    }

    function paintStage() {
      const box = $('#ipc-stage');
      if (!box) return;
      box.innerHTML = staged.map((f, i) => `<span class="ipc-stage-item">${esc(f.name)} · ${fileSize(f.size)}<button type="button" data-remove-file="${i}" title="Remove">&times;</button></span>`).join('');
      box.hidden = !staged.length;
    }

    function paintAll() {
      if (!canUseChat()) return;
      paintTabs(); paintList(); paintHead(); paintMessages(true); paintStage();
      const shell = $('#ipc-shell');
      if (shell) shell.classList.toggle('is-mobile-active', !!activeId);
    }

    function paintComposer() {
      const input = $('#ipc-input');
      const c = activeConv();
      if (input) input.disabled = !c;
    }

    function scrollBottom() {
      const wrap = $('#ipc-msg-wrap');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }

    async function openConversation(id, silent) {
      activeId = id;
      const shell = $('#ipc-shell');
      if (shell) shell.classList.add('is-mobile-active');
      const c = activeConv();
      if (!c) return;
      if (!messages[id]) {
        try {
          const res = await api('/conversations/' + encodeURIComponent(id) + '/messages');
          messages[id] = res.messages || [];
          if (res.conversation) replaceConv(res.conversation);
        } catch (e) {
          messages[id] = [];
          setConn('error', (e && e.message) || 'Could not load messages');
        }
      }
      c.unread = 0;
      paintAll();
      paintComposer();
      markRead(id);
      if (!silent) {
        const input = $('#ipc-input');
        if (input && window.matchMedia && window.matchMedia('(min-width: 760px)').matches) input.focus();
      }
    }

    function upsertMessage(cid, msg) {
      const list = messages[cid] || (messages[cid] = []);
      const byId = list.findIndex(m => m.id && m.id === msg.id);
      const byClient = msg.clientId ? list.findIndex(m => m.clientId && m.clientId === msg.clientId) : -1;
      if (byId >= 0) {
        list[byId] = Object.assign({}, msg);
        if (byClient >= 0 && byClient !== byId) list.splice(byClient, 1);
      } else if (byClient >= 0) {
        list[byClient] = Object.assign({}, msg);
      } else {
        list.push(msg);
      }
    }

    async function markRead(cid) {
      const c = conversations.find(x => x.id === cid);
      if (c) c.unread = 0;
      try { await api('/conversations/' + encodeURIComponent(cid) + '/read', { method: 'POST', body: '{}' }); } catch (_) {}
    }

    async function sendMessage() {
      const c = activeConv();
      const input = $('#ipc-input');
      if (!c || !input || sending[c.id]) return;
      const text = String(input.value || '').trim();
      const files = staged.slice();
      if (!text && !files.length) return;
      const clientId = 'tmp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      const local = {
        id: clientId, clientId, conversationId: c.id, sender: { email: me.email, name: me.name, role: me.role },
        text, attachments: files.map(f => ({ name: f.name, mime: f.type || '', size: f.size, _local: true })),
        createdAt: new Date().toISOString(), _pending: true, _files: files,
      };
      (messages[c.id] = messages[c.id] || []).push(local);
      input.value = ''; input.style.height = '';
      staged = []; paintStage(); paintMessages(true);
      sending[c.id] = true;
      try {
        const att = [];
        for (const f of files) att.push(await fileData(f));
        const res = await api('/conversations/' + encodeURIComponent(c.id) + '/messages', {
          method: 'POST', body: JSON.stringify({ text, clientId, attachments: att }),
        });
        upsertMessage(c.id, res.message);
        if (res.conversation) replaceConv(res.conversation);
        if (activeId === c.id) { paintHead(); paintMessages(true); paintList(); }
      } catch (e) {
        local._pending = false; local._failed = true; local._error = (e && e.message) || 'Send failed';
        local.id = local.clientId;
        paintMessages(false);
        setConn('error', 'Message not sent - retry');
      } finally {
        sending[c.id] = false;
      }
    }

    async function retryMessage(clientId) {
      const c = activeConv();
      if (!c) return;
      const list = messages[c.id] || [];
      const msg = list.find(m => m.clientId === clientId || m.id === clientId);
      if (!msg || !msg._failed) return;
      const text = msg.text || '';
      const atts = msg.attachments || [];
      msg._failed = false; msg._pending = true; paintMessages(true);
      try {
        const bodyAtts = [];
        for (const f of (msg._files || [])) bodyAtts.push(await fileData(f));
        const res = await api('/conversations/' + encodeURIComponent(c.id) + '/messages', {
          method: 'POST', body: JSON.stringify({ text: text || atts.map(a => a.name).join(', '), clientId, attachments: bodyAtts }),
        });
        upsertMessage(c.id, res.message);
        if (res.conversation) replaceConv(res.conversation);
        paintMessages(true); paintList();
      } catch (e) {
        msg._failed = true; msg._pending = false; msg.id = msg.clientId; paintMessages(false);
      }
    }

    function onTyping() {
      const c = activeConv();
      if (!c || !conn || conn === 'error') return;
      const now = Date.now();
      if (now - lastTypingSent < 1500) return;
      lastTypingSent = now;
      api('/conversations/' + encodeURIComponent(c.id) + '/typing', { method: 'POST', body: '{"typing":true}' }).catch(() => {});
    }

    async function patchConversation(patch) {
      const c = activeConv();
      if (!c) return;
      try {
        const res = await api('/conversations/' + encodeURIComponent(c.id), { method: 'PATCH', body: JSON.stringify(patch) });
        if (res.conversation) { replaceConv(res.conversation); paintHead(); paintList(); }
      } catch (e) { alertChat((e && e.message) || 'Could not update chat.'); paintHead(); }
    }

    function alertChat(msg) {
      const box = $('#ipc-modal-host');
      if (!box) return;
      const toast = document.createElement('div');
      toast.className = 'ipc-toast'; toast.textContent = msg;
      box.appendChild(toast);
      setTimeout(() => toast.remove(), 3500);
    }

    function openNewModal(preset) {
      const pre = preset || {};
      const modalHost = $('#ipc-modal-host');
      if (!modalHost) return;
      if (me.role === 'customer') {
        api('/conversations', { method: 'POST', body: JSON.stringify({ type: 'customer_person' }) })
          .then(r => { if (r.conversation) { replaceConv(r.conversation); openConversation(r.conversation.id); paintAll(); } });
        return;
      }
      const employees = directory.employees.filter(e => e.email !== me.email);
      const customers = directory.customers || [];
      const companies = directory.companies || [];
      const support = isSupport();
      const initialType = (pre.type === 'customer_person' || pre.type === 'customer_company') && support ? pre.type : 'internal';
      const initialIr = Array.isArray(pre.irNumbers) ? pre.irNumbers.join(', ') : (pre.ir || '');
      const initialTitle = pre.title || (pre.ir ? pre.ir + ' — ' : '');
      modalHost.innerHTML = `<div class="ipc-modal-scrim" data-close-modal="1"></div>
        <div class="ipc-modal" role="dialog" aria-modal="true" aria-label="New chat">
          <div class="ipc-modal-head"><b>New chat</b><button type="button" class="ipc-icon-btn" data-close-modal="1">&times;</button></div>
          <div class="ipc-modal-body">
            <div class="ipc-type-tabs">
              <button type="button" class="ipc-type-tab${initialType === 'internal' ? ' is-active' : ''}" data-new-type="internal">Internal</button>
              ${support ? `<button type="button" class="ipc-type-tab${initialType === 'customer_person' ? ' is-active' : ''}" data-new-type="customer_person">Customer</button><button type="button" class="ipc-type-tab${initialType === 'customer_company' ? ' is-active' : ''}" data-new-type="customer_company">Company group</button>` : ''}
            </div>
            <label class="ipc-field-label" for="ipc-new-title">Conversation name <span>optional</span></label>
            <input id="ipc-new-title" class="ipc-input" value="${esc(initialTitle)}" placeholder="Auto-named from participants / IR" />
            <label class="ipc-field-label" for="ipc-new-ir">IR label <span>optional</span></label>
            <input id="ipc-new-ir" class="ipc-input" value="${esc(initialIr)}" list="ipc-new-irs" placeholder="e.g. IR409" autocomplete="off" />
            <datalist id="ipc-new-irs">${irList().map(ir => `<option value="${esc(ir)}"></option>`).join('')}</datalist>
            <div id="ipc-new-picker"></div>
          </div>
          <div class="ipc-modal-foot"><button type="button" class="ipc-mini-btn" data-close-modal="1">Cancel</button><button type="button" class="ipc-send" id="ipc-new-go">Start chat</button></div>
        </div>`;
      let newType = initialType;
      const paintPicker = () => {
        const box = $('#ipc-new-picker');
        if (!box) return;
        if (newType === 'internal') {
          box.innerHTML = `<div class="ipc-field-label">Add employees</div><div class="ipc-pick-list">${employees.length ? employees.map(e => `<label class="ipc-pick"><input type="checkbox" value="${esc(e.email)}" /> <span>${esc(e.name || e.email)}</span>${e.support ? '<small>Support</small>' : ''}</label>`).join('') : '<p class="ipc-empty-note">No other employees are registered in the staging directory yet.</p>'}</div>`;
        } else if (newType === 'customer_person') {
          box.innerHTML = `<div class="ipc-field-label">Customer</div><select id="ipc-new-customer" class="ipc-input">${customers.length ? customers.map(c => `<option value="${esc(c.email)}">${esc(c.name || c.email)} · ${esc(c.company || '')}</option>`).join('') : '<option value="">No customers yet - sign in as a customer first</option>'}</select>`;
        } else {
          box.innerHTML = `<div class="ipc-field-label">Company</div><select id="ipc-new-company" class="ipc-input">${companies.length ? companies.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('') : '<option value="">No companies yet</option>'}</select>`;
        }
      };
      paintPicker();
      modalHost.querySelectorAll('[data-close-modal]').forEach(el => el.addEventListener('click', () => { modalHost.innerHTML = ''; }));
      modalHost.querySelectorAll('[data-new-type]').forEach(el => el.addEventListener('click', () => {
        newType = el.dataset.newType;
        modalHost.querySelectorAll('[data-new-type]').forEach(x => x.classList.toggle('is-active', x === el));
        paintPicker();
      }));
      $('#ipc-new-go').addEventListener('click', async () => {
        const title = String($('#ipc-new-title').value || '').trim();
        const irs = String($('#ipc-new-ir').value || '').split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
        const payload = { type: newType, title, irNumbers: irs };
        if (newType === 'internal') {
          payload.memberEmails = [...modalHost.querySelectorAll('#ipc-new-picker input[type="checkbox"]:checked')].map(i => i.value);
          if (!payload.memberEmails.length) { alertChat('Pick at least one employee.'); return; }
        } else if (newType === 'customer_person') {
          payload.customerEmail = ($('#ipc-new-customer') || {}).value || '';
          if (!payload.customerEmail) { alertChat('No customer available.'); return; }
        } else {
          payload.company = ($('#ipc-new-company') || {}).value || '';
          if (!payload.company) { alertChat('No company available.'); return; }
        }
        try {
          const res = await api('/conversations', { method: 'POST', body: JSON.stringify(payload) });
          modalHost.innerHTML = '';
          if (res.conversation) {
            replaceConv(res.conversation);
            activeId = res.conversation.id;
            messages[activeId] = messages[activeId] || [];
            paintAll();
            await openConversation(activeId);
          }
        } catch (e) { alertChat((e && e.message) || 'Could not start chat.'); }
      });
    }

    // Event wiring (delegated on overlay hosts that persist).
    $('#ipc-close').addEventListener('click', close);
    $('#ipc-new').addEventListener('click', () => openNewModal());
    $('#ipc-tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-tab]'); if (!b) return;
      filter = b.dataset.tab; paintTabs(); paintList();
    });
    $('#ipc-search').addEventListener('input', e => { search = e.target.value || ''; paintList(); });
    $('#ipc-conv-list').addEventListener('click', e => {
      const b = e.target.closest('[data-conv]'); if (!b) return;
      openConversation(b.dataset.conv);
    });
    $('#ipc-head').addEventListener('click', e => {
      if (e.target.closest('#ipc-back')) { const shell = $('#ipc-shell'); if (shell) shell.classList.remove('is-mobile-active'); return; }
      const rm = e.target.closest('[data-remove-ir]');
      if (rm) { const c = activeConv(); if (c) patchConversation({ irNumbers: (c.irNumbers || []).filter(x => x !== rm.dataset.removeIr) }); return; }
      if (e.target.closest('#ipc-ir-add')) {
        const inp = $('#ipc-ir-input');
        const c = activeConv();
        if (!inp || !c) return;
        const add = String(inp.value || '').split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(Boolean);
        if (!add.length) return;
        patchConversation({ irNumbers: [...new Set((c.irNumbers || []).concat(add))] });
        inp.value = '';
      }
    });
    $('#ipc-head').addEventListener('keydown', e => {
      if (e.target.id === 'ipc-ir-input' && e.key === 'Enter') { e.preventDefault(); const b = $('#ipc-ir-add'); if (b) b.click(); }
      if (e.target.id === 'ipc-title' && e.key === 'Enter') e.target.blur();
    });
    $('#ipc-head').addEventListener('change', e => {
      if (e.target.id === 'ipc-title') {
        const val = String(e.target.value || '').trim();
        if (val !== currentTitle) patchConversation({ title: val });
      }
    });
    $('#ipc-file').addEventListener('change', e => {
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      const room = Math.max(0, 5 - staged.length);
      staged = staged.concat(files.slice(0, room));
      if (files.length > room) alertChat('Up to 5 attachments per message.');
      e.target.value = '';
      paintStage();
    });
    $('#ipc-stage').addEventListener('click', e => {
      const b = e.target.closest('[data-remove-file]'); if (!b) return;
      staged.splice(Number(b.dataset.removeFile), 1); paintStage();
    });
    $('#ipc-attach').addEventListener('click', () => { const f = $('#ipc-file'); if (f) f.click(); });
    $('#ipc-input').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    $('#ipc-input').addEventListener('input', e => {
      const el = e.target; el.style.height = 'auto'; el.style.height = Math.min(140, el.scrollHeight) + 'px'; onTyping();
    });
    $('#ipc-send').addEventListener('click', sendMessage);
    $('#ipc-msgs').addEventListener('click', e => {
      const b = e.target.closest('[data-retry]'); if (!b) return;
      retryMessage(b.dataset.retry);
    });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.hidden === false) { const m = $('#ipc-modal-host'); if (m && m.innerHTML) m.innerHTML = ''; } });

    async function loadIrContext(ir, root) {
      if (!root) return;
      if (!base) { root.innerHTML = ''; return; }
      root.innerHTML = `<div class="ipc-ir-context"><div class="ipc-ir-ctx-head">Chats tagged ${esc(ir)}</div><p class="ipc-empty-note">Loading...</p></div>`;
      try {
        await ensureAuth();
        const data = await api('/ir/' + encodeURIComponent(ir));
        if (root.dataset && root.dataset.ir && root.dataset.ir !== ir) return;
        renderIrContext(ir, data.conversations || [], root);
      } catch (e) {
        root.innerHTML = `<div class="ipc-ir-context"><div class="ipc-ir-ctx-head">Chats tagged ${esc(ir)}</div><p class="ipc-empty-note">${esc((e && e.message) || 'Chat context unavailable.')}</p></div>`;
      }
    }
    function renderIrContext(ir, list, root) {
      if (!list.length) {
        root.innerHTML = `<div class="ipc-ir-context"><div class="ipc-ir-ctx-head">Chats tagged ${esc(ir)}</div><p class="ipc-empty-note">No chat is tagged to this IR yet. Use Discuss to start one, or tag an existing chat with ${esc(ir)}.</p></div>`;
        return;
      }
      const cards = list.map(c => {
        const msgs = (c.messages || []).map(m => {
          const atts = (m.attachments || []).map(a => {
            if (ATT_IMAGE_MIME.test(a.mime || '')) {
              return attachmentAnchor(a, 'ipc-ir-att');
            }
            const attrs = `data-att-id="${esc(a.id)}" data-att-name="${esc(a.name || 'attachment')}" data-att-mime="${esc(a.mime || '')}"`;
            return `<a class="ipc-ir-att" href="#" ${attrs} data-download="1">${esc(a.name)} (${fileSize(a.size)})</a>`;
          }).join('');
          return `<div class="ipc-ir-msg">
            <div class="ipc-ir-msg-meta"><b>${esc((m.sender && (m.sender.name || m.sender.email)) || 'Unknown')}</b><time>${esc(new Date(m.createdAt).toLocaleString())}</time></div>
            ${m.text ? `<div class="ipc-bubble">${esc(m.text).replace(/\n/g, '<br>')}</div>` : ''}
            ${atts ? `<div class="ipc-atts">${atts}</div>` : ''}
          </div>`;
        }).join('');
        const meta = `${c.type === 'internal' ? 'Internal' : (c.type === 'customer_company' ? 'Company group' : 'Customer')} · ${(c.messages || []).length} message${(c.messages || []).length === 1 ? '' : 's'}${c.handledBy ? ' · handled by ' + (c.handledBy.name || c.handledBy.email) : ''}`;
        return `<details class="ipc-ir-card"${list.length === 1 ? ' open' : ''}>
          <summary><span class="ipc-ir-card-title">${esc(c.displayTitle)}</span><span class="ipc-ir-card-meta">${esc(meta)}</span></summary>
          <div class="ipc-ir-msgs">${msgs || '<p class="ipc-empty-note">No messages yet.</p>'}</div>
          ${c.canOpen ? `<div class="ipc-ir-card-foot"><button type="button" class="ipc-mini-btn" data-open-live-chat="${esc(c.id)}">Open live chat</button></div>` : ''}
        </details>`;
      }).join('');
      root.innerHTML = `<div class="ipc-ir-context"><div class="ipc-ir-ctx-head">Chats tagged ${esc(ir)} <span>${list.length}</span></div>${cards}</div>`;
      hydrateAttachments(root);
      if (root.querySelectorAll) root.querySelectorAll('[data-open-live-chat]').forEach(b => b.addEventListener('click', () => {
        open().then(() => openConversation(b.dataset.openLiveChat));
      }));
    }

    async function refresh() {
      if (!canUseChat()) return open();
      try {
        const boot = await api('/bootstrap');
        me = boot.me || me; conversations = boot.conversations || conversations;
        directory = boot.directory || directory; supportPool = boot.supportPool || supportPool;
        sortConvs(); paintMe(); paintAll();
      } catch (_) {}
    }
    function close() {
      closed = true;
      overlay.hidden = true;
      document.body.classList.remove('ipc-open');
      unsubscribe();
      if (typeof opts.onClose === 'function') opts.onClose();
    }
    function destroy() {
      close();
      overlay.remove();
    }
    return { open, close, destroy, refresh, newChat: openNewModal, loadIrContext, isOpen: () => !overlay.hidden, overlay };
  }

  window.IPChat = { version: '0.1.0-staging', mount, baseUrl, isLocal };
})();
