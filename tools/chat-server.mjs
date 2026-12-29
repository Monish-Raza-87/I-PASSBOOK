// Staging chat service for I-PASSBOOK (zero dependencies).
//
//   node tools/chat-server.mjs [port]
//
// This is the local/staging backend for the in-app Chat UI. It speaks the same
// REST + SSE contract the production chat transport will implement, stores its
// live threads in a JSON store under CHAT_DATA_DIR, and mirrors every IR-tagged
// conversation + attachments into by-id/<IR>/chat/ so the archive contract is
// exercised before the office server / managed backend is chosen.
//
// Auth is DEV-ONLY while in staging: POST /api/chat/dev-session mints a bearer
// token for the supplied identity (the app uses it only on localhost / ?dev=1).
// Production replaces that endpoint with a short-lived token minted by the
// existing Apps Script session; the frontend contract does not change.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const SUPPORT_SEED = [
  ['monish.raza@indrones.com', 'Monish Raza'],
  ['ravi@indrones.com', 'Ravi'],
  ['adhik.nair@indrones.com', 'Adhik Nair'],
  ['angad.kumbhar@indrones.com', 'Angad Kumbhar'],
];
const SUPPORT_EMAILS = new Set(SUPPORT_SEED.map(s => s[0]));
const CHUNK_LIMIT = 20 * 1024 * 1024;

const nowIso = () => new Date().toISOString();
const normEmail = v => String(v || '').trim().toLowerCase();
const id = prefix => prefix + crypto.randomBytes(8).toString('hex');
const hashKey = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 16);
const safeName = s => String(s || 'file').replace(/[\\/:*?"<>|]+/g, '-').replace(/\.\.+/g, '.').slice(0, 120);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > CHUNK_LIMIT) { reject(new Error('Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}

export function startChatServer(opts = {}) {
  const port = opts.port !== undefined ? Number(opts.port) : Number(process.env.CHAT_PORT || 8787);
  const dataDir = path.resolve(opts.dataDir || process.env.CHAT_DATA_DIR || path.join(os.tmpdir(), 'ipassbook-chat-stage'));
  const devAuth = opts.devAuth !== false && process.env.CHAT_DEV_AUTH !== '0';
  const uploadsDir = path.join(dataDir, 'uploads');
  const byIdDir = path.join(dataDir, 'by-id');
  const storeFile = path.join(dataDir, 'store.json');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(byIdDir, { recursive: true });

  let store = { users: {}, conversations: {}, attachments: {} };
  try {
    if (fs.existsSync(storeFile)) store = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  } catch (_) { store = { users: {}, conversations: {}, attachments: {} }; }
  store.users = store.users || {};
  store.conversations = store.conversations || {};
  store.attachments = store.attachments || {};
  for (const [email, name] of SUPPORT_SEED) {
    if (!store.users[email]) store.users[email] = { email, name, role: 'employee', company: '', support: true, active: true };
    else store.users[email].support = true;
  }
  // The local dev identity is treated as support in staging so one browser can
  // exercise both the employee side and customer support threads.
  store.users['dev@indrones.com'] = { email: 'dev@indrones.com', name: 'Dev Admin', role: 'employee', company: '', support: true, active: true };

  const sessions = new Map();
  const clients = new Set();
  const save = () => {
    try {
      const tmp = storeFile + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
      fs.renameSync(tmp, storeFile);
    } catch (_) { /* staging best effort */ }
  };

  const userFor = email => store.users[normEmail(email)] || null;
  const currentUser = req => {
    const u = new URL(req.url, 'http://localhost');
    let token = u.searchParams.get('token') || '';
    const h = req.headers.authorization || '';
    if (!token && /^Bearer\s+/i.test(h)) token = h.replace(/^Bearer\s+/i, '').trim();
    const s = sessions.get(token);
    return s ? userFor(s.email) : null;
  };
  const supportList = () => Object.values(store.users).filter(u => u.role === 'employee' && u.support && u.active !== false)
    .map(u => ({ email: u.email, name: u.name }));
  const isSupport = user => !!(user && user.role === 'employee' && (user.support || SUPPORT_EMAILS.has(user.email)));

  function defaultTitle(conv, viewer) {
    if (conv.title) return conv.title;
    const irs = (conv.irNumbers || []).join(', ');
    const irPrefix = irs ? irs + ' · ' : '';
    if (conv.type === 'customer_person') {
      if (viewer && viewer.role === 'customer') return irPrefix + 'Indrones Support';
      const c = userFor(conv.customerEmail);
      return irPrefix + (c && c.name ? c.name : conv.customerEmail) + ' · ' + (conv.company || 'Customer');
    }
    if (conv.type === 'customer_company') {
      return irPrefix + (viewer && viewer.role === 'customer' ? (conv.company + ' support group') : (conv.company + ' · Customer group'));
    }
    const names = (conv.memberEmails || []).filter(e => e !== (viewer && viewer.email))
      .map(e => { const u = userFor(e); return u ? u.name : e; });
    return irPrefix + (names.join(', ') || 'Internal chat');
  }

  function visibleTo(user, conv) {
    if (!user || !conv) return false;
    if (user.role === 'customer') {
      if (conv.type === 'customer_company') return conv.company === user.company;
      if (conv.type === 'customer_person') return conv.company === user.company && conv.customerEmail === user.email;
      return false;
    }
    if (conv.type === 'internal') return (conv.memberEmails || []).includes(user.email);
    return isSupport(user);
  }
  function summary(conv, viewer) {
    const readAt = (conv.readAt && conv.readAt[viewer.email]) || '1970-01-01T00:00:00.000Z';
    let unread = 0;
    for (const m of conv.messages || []) {
      if (m.sender && m.sender.email !== viewer.email && m.createdAt > readAt) unread++;
    }
    const last = (conv.messages || []).length ? conv.messages[conv.messages.length - 1] : null;
    return {
      id: conv.id, type: conv.type, title: conv.title || '', displayTitle: defaultTitle(conv, viewer),
      customerEmail: conv.customerEmail || '', customerName: conv.customerName || '', company: conv.company || '',
      memberEmails: conv.memberEmails || [], irNumbers: conv.irNumbers || [],
      createdAt: conv.createdAt, updatedAt: conv.updatedAt, readAt: conv.readAt || {},
      supported: isSupport(viewer), handledBy: conv.handledBy || null,
      unread, lastMessage: last ? {
        sender: last.sender && last.sender.name, text: last.text || (last.attachments && last.attachments.length ? '📎 ' + last.attachments[0].name : ''),
        at: last.createdAt,
      } : null,
    };
  }
  const publicMessage = m => ({
    id: m.id, clientId: m.clientId || '', conversationId: m.conversationId,
    sender: m.sender, text: m.text || '', createdAt: m.createdAt,
    attachments: (m.attachments || []).map(a => ({ id: a.id, name: a.name, mime: a.mime, size: a.size })),
  });
  const serializeConv = conv => ({
    id: conv.id, type: conv.type, title: conv.title || '', customerEmail: conv.customerEmail || '',
    customerName: conv.customerName || '', company: conv.company || '', memberEmails: conv.memberEmails || [],
    irNumbers: conv.irNumbers || [], createdAt: conv.createdAt, updatedAt: conv.updatedAt,
    readAt: conv.readAt || {}, handledBy: conv.handledBy || null, messages: conv.messages || [],
  });

  const sseSend = (res, event, data) => {
    try { res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); } catch (_) { /* gone */ }
  };
  function broadcast(event, data, conv) {
    for (const c of clients) {
      if (event !== 'hello' && conv && !visibleTo(c.user, conv)) continue;
      sseSend(c.res, event, event === 'conversation' && conv ? summary(conv, c.user) : data);
    }
  }
  function sendToUser(user, event, data) {
    for (const c of clients) if (c.user.email === user.email) sseSend(c.res, event, data);
  }

  function makeConversation(user, body) {
    const type = String(body.type || 'internal');
    const title = String(body.title || '').trim().slice(0, 120);
    let irNumbers = Array.isArray(body.irNumbers) ? body.irNumbers.map(x => String(x || '').trim().toUpperCase()).filter(Boolean) : [];
    irNumbers = [...new Set(irNumbers)].slice(0, 20);
    if (user.role === 'customer') {
      if (type === 'internal') return { error: 'Customers cannot start internal employee chats.', status: 403 };
      // Customers have exactly their own support thread and company group.
      if (type === 'customer_company') return { conv: ensureCustomerGroup(user) };
      return { conv: ensureCustomerPerson(user) };
    }
    let conv;
    if (type === 'internal') {
      if (user.role !== 'employee') return { error: 'Employees only', status: 403 };
      const emails = [user.email].concat((Array.isArray(body.memberEmails) ? body.memberEmails : [])
        .map(normEmail).filter(e => e && e !== user.email));
      const uniq = [...new Set(emails)].filter(e => userFor(e));
      if (uniq.length < 2) return { error: 'Pick at least one employee to chat with.', status: 400 };
      conv = {
        id: id('conv_'), type: 'internal', title, customerEmail: '', company: '', memberEmails: uniq,
        irNumbers, messages: [], readAt: {}, createdAt: nowIso(), updatedAt: nowIso(), handledBy: null,
      };
      store.conversations[conv.id] = conv;
    } else if (type === 'customer_person' || type === 'customer_company') {
      if (!isSupport(user)) return { error: 'Only the support pool can start customer chats.', status: 403 };
      const target = userFor(body.customerEmail || '');
      if (type === 'customer_person') {
        if (!target || target.role !== 'customer') return { error: 'Customer not found.', status: 400 };
        const existing = Object.values(store.conversations).find(c => c.type === 'customer_person' && c.company === target.company && c.customerEmail === target.email);
        if (existing) {
          if (title || irNumbers.length) { if (title) existing.title = title; if (irNumbers.length) existing.irNumbers = [...new Set(existing.irNumbers.concat(irNumbers))]; existing.updatedAt = nowIso(); archive(existing); }
          return { conv: existing };
        }
        conv = {
          id: id('conv_'), type: 'customer_person', title, customerEmail: target.email, customerName: target.name || '',
          company: target.company || '', memberEmails: [], irNumbers, messages: [], readAt: {}, createdAt: nowIso(), updatedAt: nowIso(), handledBy: null,
        };
      } else {
        const company = String(body.company || (target && target.company) || '').trim();
        if (!company) return { error: 'Company is required.', status: 400 };
        const existing = Object.values(store.conversations).find(c => c.type === 'customer_company' && c.company === company);
        if (existing) {
          if (title || irNumbers.length) { if (title) existing.title = title; if (irNumbers.length) existing.irNumbers = [...new Set(existing.irNumbers.concat(irNumbers))]; existing.updatedAt = nowIso(); archive(existing); }
          return { conv: existing };
        }
        conv = {
          id: id('conv_'), type: 'customer_company', title, customerEmail: '', customerName: '',
          company, memberEmails: [], irNumbers, messages: [], readAt: {}, createdAt: nowIso(), updatedAt: nowIso(), handledBy: null,
        };
      }
      store.conversations[conv.id] = conv;
    } else {
      return { error: 'Unknown conversation type.', status: 400 };
    }
    save();
    archive(conv);
    return { conv };
  }

  function ensureCustomerPerson(user) {
    return Object.values(store.conversations).find(c => c.type === 'customer_person' && c.company === user.company && c.customerEmail === user.email);
  }
  function ensureCustomerGroup(user) {
    return Object.values(store.conversations).find(c => c.type === 'customer_company' && c.company === user.company);
  }
  function ensureCustomerConversations(user) {
    let changed = false;
    if (!ensureCustomerPerson(user)) {
      const conv = {
        id: id('conv_'), type: 'customer_person', title: '', customerEmail: user.email, customerName: user.name || '',
        company: user.company || '', memberEmails: [], irNumbers: [], messages: [], readAt: {},
        createdAt: nowIso(), updatedAt: nowIso(), handledBy: null,
      };
      store.conversations[conv.id] = conv; changed = true;
    }
    if (!ensureCustomerGroup(user)) {
      const conv = {
        id: id('conv_'), type: 'customer_company', title: '', customerEmail: '', customerName: '',
        company: user.company || '', memberEmails: [], irNumbers: [], messages: [], readAt: {},
        createdAt: nowIso(), updatedAt: nowIso(), handledBy: null,
      };
      store.conversations[conv.id] = conv; changed = true;
    }
    if (changed) save();
  }

  function archive(conv) {
    const irs = conv.irNumbers || [];
    if (!irs.length) return;
    const lines = [];
    lines.push('# I-PASSBOOK Chat — ' + defaultTitle(conv, null));
    lines.push('Conversation: ' + conv.id + ' (' + conv.type + ')');
    lines.push('Company: ' + (conv.company || '-') + (conv.customerEmail ? ' · Customer: ' + conv.customerEmail : ''));
    lines.push('IR(s): ' + irs.join(', '));
    lines.push('Archived: ' + nowIso());
    lines.push('');
    for (const m of conv.messages || []) {
      lines.push('[' + m.createdAt + '] ' + (m.sender && m.sender.name ? m.sender.name : 'Unknown') + ' <' + (m.sender && m.sender.email || '') + '>:');
      if (m.text) lines.push(m.text);
      for (const a of m.attachments || []) lines.push('  [attachment] ' + a.name + ' (' + a.mime + ', ' + a.size + ' bytes)');
      lines.push('');
    }
    for (const ir of irs) {
      const dir = path.join(byIdDir, safeName(ir), 'chat');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'conversation-' + conv.id + '.md'), lines.join('\n'));
      const attDir = path.join(dir, 'attachments');
      for (const m of conv.messages || []) {
        for (const a of m.attachments || []) {
          const src = path.join(uploadsDir, a.id);
          if (!fs.existsSync(src)) continue;
          fs.mkdirSync(attDir, { recursive: true });
          const dest = path.join(attDir, safeName(a.name));
          if (!fs.existsSync(dest)) fs.copyFileSync(src, dest);
        }
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      const data = JSON.stringify(body);
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': req.headers.origin || '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS' }); res.end(); return; }
    if (!u.pathname.startsWith('/api/chat/')) { send(404, { status: 'error', message: 'Not found' }); return; }
    try {
      const p = u.pathname.slice('/api/chat'.length);

      if (req.method === 'POST' && p === '/dev-session') {
        if (!devAuth) { send(403, { status: 'error', message: 'Dev auth is disabled' }); return; }
        const body = await readJsonBody(req);
        const email = normEmail(body.email);
        if (!email) { send(400, { status: 'error', message: 'email required' }); return; }
        const role = body.role === 'customer' || body.role === 'employee' ? body.role : (body.company ? 'customer' : 'employee');
        const company = role === 'customer' ? String(body.company || 'Customer').trim() : '';
        const user = store.users[email] || { email };
        user.email = email;
        user.name = String(body.name || user.name || email.split('@')[0]).trim();
        user.role = role;
        user.company = company;
        user.support = role === 'employee' && (SUPPORT_EMAILS.has(email) || email === 'dev@indrones.com' || body.support === true);
        user.active = true;
        store.users[email] = user;
        const token = crypto.randomBytes(24).toString('hex');
        sessions.set(token, { email, at: Date.now() });
        save();
        send(200, { status: 'ok', token, me: { email, name: user.name, role: user.role, company: user.company, support: user.support } });
        return;
      }

      const user = currentUser(req);
      if (!user) { send(401, { status: 'error', message: 'Unauthorized' }); return; }

      if (req.method === 'GET' && p === '/bootstrap') {
        if (user.role === 'customer') ensureCustomerConversations(user);
        const convs = Object.values(store.conversations).filter(c => visibleTo(user, c))
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
          .map(c => summary(c, user));
        const employees = Object.values(store.users).filter(x => x.role === 'employee' && x.active !== false)
          .map(x => ({ email: x.email, name: x.name, support: !!x.support }));
        const customers = Object.values(store.users).filter(x => x.role === 'customer')
          .map(x => ({ email: x.email, name: x.name, company: x.company || '' }));
        const companies = [...new Set(customers.map(c => c.company).filter(Boolean))].sort();
        send(200, {
          status: 'ok', me: { email: user.email, name: user.name, role: user.role, company: user.company || '', support: isSupport(user) },
          supportPool: supportList(), directory: { employees, customers, companies }, conversations: convs,
        });
        return;
      }

      const irMatch = p.match(/^\/ir\/([^/]+)$/);
      if (req.method === 'GET' && irMatch) {
        if (user.role !== 'employee') { send(403, { status: 'error', message: 'Employees only' }); return; }
        const ir = decodeURIComponent(irMatch[1]).trim().toUpperCase();
        const convs = Object.values(store.conversations)
          .filter(c => (c.irNumbers || []).map(x => String(x).toUpperCase()).includes(ir))
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
          .map(c => ({
            id: c.id, type: c.type, displayTitle: defaultTitle(c, user), company: c.company || '',
            updatedAt: c.updatedAt, handledBy: c.handledBy || null, canOpen: visibleTo(user, c),
            messages: (c.messages || []).map(publicMessage),
          }));
        send(200, { status: 'ok', ir, conversations: convs });
        return;
      }

      const msgMatch = p.match(/^\/conversations\/([^/]+)\/messages$/);
      const readMatch = p.match(/^\/conversations\/([^/]+)\/read$/);
      const typingMatch = p.match(/^\/conversations\/([^/]+)\/typing$/);
      const convMatch = p.match(/^\/conversations\/([^/]+)$/);

      if (req.method === 'POST' && p === '/conversations') {
        const body = await readJsonBody(req);
        const out = makeConversation(user, body);
        if (out.error) { send(out.status || 400, { status: 'error', message: out.error }); return; }
        const conv = out.conv;
        save();
        broadcast('conversation', null, conv);
        send(200, { status: 'ok', conversation: summary(conv, user) });
        return;
      }

      if (req.method === 'GET' && msgMatch) {
        const conv = store.conversations[decodeURIComponent(msgMatch[1])];
        if (!conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Conversation not found' }); return; }
        send(200, { status: 'ok', conversation: summary(conv, user), messages: (conv.messages || []).map(publicMessage) });
        return;
      }

      if (req.method === 'POST' && msgMatch) {
        const conv = store.conversations[decodeURIComponent(msgMatch[1])];
        if (!conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Conversation not found' }); return; }
        if (conv.type === 'internal' && user.role !== 'employee') { send(403, { status: 'error', message: 'Employees only' }); return; }
        const body = await readJsonBody(req);
        const text = String(body.text || '').trim().slice(0, 8000);
        const filesIn = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
        if (!text && !filesIn.length) { send(400, { status: 'error', message: 'Message is empty.' }); return; }
        const attachments = [];
        for (const f of filesIn) {
          const name = safeName(f.name || 'file');
          const mime = String(f.mime || 'application/octet-stream');
          const b64 = String(f.dataBase64 || '').replace(/^data:[^,]*,/, '');
          const buf = Buffer.from(b64, 'base64');
          if (!buf.length) continue;
          if (buf.length > 20 * 1024 * 1024) { send(400, { status: 'error', message: 'Attachment ' + name + ' is over 20 MB.' }); return; }
          const attId = id('att_');
          fs.writeFileSync(path.join(uploadsDir, attId), buf);
          const att = { id: attId, name, mime, size: buf.length };
          attachments.push(att);
          store.attachments[attId] = Object.assign({}, att, { conversationId: conv.id, messageId: '' });
        }
        const message = {
          id: id('msg_'), clientId: String(body.clientId || '').slice(0, 80), conversationId: conv.id,
          sender: { email: user.email, name: user.name, role: user.role }, text, attachments,
          createdAt: nowIso(),
        };
        for (const a of attachments) if (store.attachments[a.id]) store.attachments[a.id].messageId = message.id;
        conv.messages = conv.messages || [];
        conv.messages.push(message);
        conv.updatedAt = message.createdAt;
        if ((conv.type === 'customer_person' || conv.type === 'customer_company') && user.role === 'employee' && isSupport(user)) {
          conv.handledBy = { email: user.email, name: user.name };
        }
        // Sender has read their own message.
        conv.readAt = conv.readAt || {};
        conv.readAt[user.email] = message.createdAt;
        archive(conv);
        save();
        const pub = publicMessage(message);
        broadcast('message', { conversationId: conv.id, message: pub }, conv);
        broadcast('conversation', null, conv);
        send(200, { status: 'ok', message: pub, conversation: summary(conv, user) });
        return;
      }

      if (req.method === 'POST' && readMatch) {
        const conv = store.conversations[decodeURIComponent(readMatch[1])];
        if (!conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Conversation not found' }); return; }
        conv.readAt = conv.readAt || {};
        conv.readAt[user.email] = nowIso();
        save();
        sendToUser(user, 'conversation', summary(conv, user));
        send(200, { status: 'ok' });
        return;
      }

      if (req.method === 'POST' && typingMatch) {
        const conv = store.conversations[decodeURIComponent(typingMatch[1])];
        if (!conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Conversation not found' }); return; }
        for (const c of clients) {
          if (c.user.email !== user.email && visibleTo(c.user, conv)) sseSend(c.res, 'typing', { conversationId: conv.id, user: { email: user.email, name: user.name } });
        }
        send(200, { status: 'ok' });
        return;
      }

      if (req.method === 'PATCH' && convMatch) {
        const conv = store.conversations[decodeURIComponent(convMatch[1])];
        if (!conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Conversation not found' }); return; }
        const body = await readJsonBody(req);
        if (Object.prototype.hasOwnProperty.call(body, 'title')) {
          if (user.role !== 'employee') { send(403, { status: 'error', message: 'Only staff can rename chat threads.' }); return; }
          conv.title = String(body.title || '').trim().slice(0, 120);
        }
        if (Object.prototype.hasOwnProperty.call(body, 'irNumbers')) {
          const irs = Array.isArray(body.irNumbers) ? body.irNumbers : [];
          conv.irNumbers = [...new Set(irs.map(x => String(x || '').trim().toUpperCase()).filter(Boolean))].slice(0, 20);
          // Archive/backfill every current IR label. Removing a label never deletes
          // the prior archived copy.
          archive(conv);
        }
        conv.updatedAt = nowIso();
        save();
        broadcast('conversation', null, conv);
        send(200, { status: 'ok', conversation: summary(conv, user) });
        return;
      }

      if (req.method === 'GET' && p.startsWith('/attachments/')) {
        const attId = decodeURIComponent(p.slice('/attachments/'.length));
        const meta = store.attachments[attId];
        const conv = meta && store.conversations[meta.conversationId];
        if (!meta || !conv || !visibleTo(user, conv)) { send(404, { status: 'error', message: 'Attachment not found' }); return; }
        const file = path.join(uploadsDir, attId);
        if (!fs.existsSync(file)) { send(404, { status: 'error', message: 'Attachment missing' }); return; }
        const stat = fs.statSync(file);
        // Attachments are user-supplied bytes. Serve only the raster image types
        // inline; everything else is an inert download and nothing may be sniffed
        // into an executable type on the app's origin.
        const rawMime = String(meta.mime || '').toLowerCase().trim();
        const isRaster = /^image\/(png|jpe?g|webp|gif)$/.test(rawMime);
        const safeMime = isRaster ? rawMime : 'application/octet-stream';
        const safeFile = String(meta.name || 'attachment').replace(/[\r\n"\\]/g, '_');
        res.writeHead(200, {
          'Content-Type': safeMime,
          'Content-Length': stat.size,
          'Content-Disposition': (isRaster ? 'inline' : 'attachment') + '; filename="' + safeFile + '"',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Access-Control-Allow-Origin': req.headers.origin || '*',
          'Cache-Control': 'private, max-age=60',
        });
        fs.createReadStream(file).pipe(res);
        return;
      }

      if (req.method === 'GET' && p === '/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': req.headers.origin || '*',
        });
        res.write('retry: 2500\n\n');
        sseSend(res, 'hello', { email: user.email, at: nowIso() });
        const client = { res, user };
        clients.add(client);
        const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) {} }, 25000);
        req.on('close', () => { clearInterval(ping); clients.delete(client); });
        return;
      }

      send(404, { status: 'error', message: 'Not found' });
    } catch (e) {
      send(400, { status: 'error', message: (e && e.message) || 'Request failed' });
    }
  });

  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server, port: addr.port, url: 'http://127.0.0.1:' + addr.port, dataDir,
        close: () => new Promise(done => {
          for (const c of clients) { try { c.res.end(); } catch (_) {} }
          clients.clear();
          server.close(() => done());
        }),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('chat-server.mjs')) {
  const port = Number(process.argv[2] || process.env.CHAT_PORT || 8787);
  startChatServer({ port }).then(s => {
    console.log('I-PASSBOOK staging chat server');
    console.log('  url      ' + s.url);
    console.log('  data dir ' + s.dataDir);
    console.log('  dev auth ' + 'on (staging only)');
  }).catch(e => { console.error(e); process.exit(1); });
}
