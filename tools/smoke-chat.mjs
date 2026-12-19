// Smoke test for the staging Chat service and its archive / visibility contract.
//   node tools/smoke-chat.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeReporter } from './harness.mjs';
import { startChatServer } from './chat-server.mjs';

const r = makeReporter();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipassbook-chat-smoke-'));
const srv = await startChatServer({ port: 0, dataDir, devAuth: true });
const base = srv.url;

async function session(email, name, company, role) {
  const res = await fetch(base + '/api/chat/dev-session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name, company, role }),
  });
  const d = await res.json();
  if (!d.token) throw new Error('no token for ' + email + ': ' + JSON.stringify(d));
  return d;
}
function api(token) {
  return async (method, url, body) => {
    const res = await fetch(base + '/api/chat' + url, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
}
const sleep = ms => new Promise(res => setTimeout(res, ms));

try {
  const monish = await session('monish.raza@indrones.com', 'Monish Raza', '', 'employee');
  const ravi = await session('ravi@indrones.com', 'Ravi', '', 'employee');
  const eng = await session('engineer@indrones.com', 'Engineer', '', 'employee');
  const priya = await session('priya@acme.test', 'Priya', 'Acme Survey', 'customer');
  const john = await session('john@acme.test', 'John', 'Acme Survey', 'customer');
  const beta = await session('beta@other.test', 'Beta', 'Other Co', 'customer');
  const M = api(monish.token), E = api(eng.token), R = api(ravi.token), P = api(priya.token), J = api(john.token), B = api(beta.token);

  r.head('chat sessions and support pool');
  r.ok('support emails are flagged support by the server', monish.me.support === true && ravi.me.support === true && eng.me.support === false, [monish.me, ravi.me, eng.me]);
  const bootP = (await P('GET', '/bootstrap')).data;
  r.ok('a customer gets their personal support thread and company group', bootP.conversations.some(c => c.type === 'customer_person') && bootP.conversations.some(c => c.type === 'customer_company'), bootP.conversations.map(c => c.type));
  const pp = bootP.conversations.find(c => c.type === 'customer_person');
  const pg = bootP.conversations.find(c => c.type === 'customer_company');
  r.ok('customer display title is Indrones Support', pp.displayTitle === 'Indrones Support', pp.displayTitle);
  const bootJ = (await J('GET', '/bootstrap')).data;
  const jp = bootJ.conversations.find(c => c.type === 'customer_person');
  r.ok('another operator gets their own separate personal thread', jp && jp.id !== pp.id, [pp.id, jp && jp.id]);
  r.ok('both operators share the same company group', bootJ.conversations.some(c => c.id === pg.id), bootJ.conversations.map(c => c.id));
  const bootB = (await B('GET', '/bootstrap')).data;
  r.ok('another company cannot see Acme threads', !bootB.conversations.some(c => c.id === pp.id || c.id === pg.id), bootB.conversations.map(c => c.id));
  const bootM = (await M('GET', '/bootstrap')).data;
  r.ok('the support pool sees all customer threads', bootM.conversations.some(c => c.id === pp.id) && bootM.conversations.some(c => c.id === pg.id), bootM.conversations.map(c => c.id));
  const bootE = (await E('GET', '/bootstrap')).data;
  r.ok('non-support employees do not see live customer chats', !bootE.conversations.some(c => c.type !== 'internal'), bootE.conversations.map(c => c.type));

  r.head('customer chat, handled-by and evidence mirroring');
  const pMsg = await P('POST', '/conversations/' + pp.id + '/messages', {
    text: 'Battery dropped after firmware update',
    clientId: 'c1',
    attachments: [{ name: 'flight.bin', mime: 'application/octet-stream', dataBase64: Buffer.from('FAKE-BIN-DATA').toString('base64') }],
  });
  r.ok('customer can post to their own thread', pMsg.status === 200 && pMsg.data.message && pMsg.data.message.text.includes('Battery'), pMsg);
  const jRead = await J('GET', '/conversations/' + pp.id + '/messages');
  r.ok('another operator cannot read Priya private thread', jRead.status === 404, jRead.status);
  const mList = await M('GET', '/conversations/' + pp.id + '/messages');
  r.ok('support can read the customer thread', mList.status === 200 && mList.data.messages.length === 1, mList.data);
  const handled = await M('POST', '/conversations/' + pp.id + '/messages', { text: 'We are checking the log now.', clientId: 'c2' });
  r.ok('support reply updates handledBy', handled.status === 200 && handled.data.conversation.handledBy && handled.data.conversation.handledBy.name === 'Monish Raza', handled.data.conversation.handledBy);
  const irTag = await M('PATCH', '/conversations/' + pp.id, { title: 'IR409 — Battery sag', irNumbers: ['IR409'] });
  r.ok('staff can tag a customer thread with an IR and name it', irTag.status === 200 && irTag.data.conversation.irNumbers.includes('IR409') && irTag.data.conversation.title.includes('IR409'), irTag.data.conversation);

  const byId = path.join(dataDir, 'by-id');
  const t409 = path.join(byId, 'IR409', 'chat', 'conversation-' + pp.id + '.md');
  const a409 = path.join(byId, 'IR409', 'chat', 'attachments', 'flight.bin');
  r.ok('tagging writes the transcript into By ID/IR409/chat', fs.existsSync(t409) && /Battery dropped after firmware update/.test(fs.readFileSync(t409, 'utf8')) && /We are checking the log now/.test(fs.readFileSync(t409, 'utf8')), fs.existsSync(t409));
  r.ok('existing attachments are backfilled into the IR folder', fs.existsSync(a409) && fs.readFileSync(a409, 'utf8') === 'FAKE-BIN-DATA');
  const secondTag = await M('PATCH', '/conversations/' + pp.id, { irNumbers: ['IR409', 'IR410'] });
  r.ok('tagging a second IR later backfills existing transcript and files',
    secondTag.status === 200 && fs.existsSync(path.join(byId, 'IR410', 'chat', 'conversation-' + pp.id + '.md')) &&
    fs.existsSync(path.join(byId, 'IR410', 'chat', 'attachments', 'flight.bin')));
  const afterTag = await P('POST', '/conversations/' + pp.id + '/messages', { text: 'Thanks, sharing one more photo', clientId: 'c3' });
  r.ok('future messages continue syncing into both tagged IR folders',
    afterTag.status === 200 && /sharing one more photo/.test(fs.readFileSync(path.join(byId, 'IR410', 'chat', 'conversation-' + pp.id + '.md'), 'utf8')));
  const attachments = mList.data.messages[0].attachments;
  r.ok('attachment metadata is returned and downloadable only to visible users', attachments.length === 1 && attachments[0].name === 'flight.bin', attachments);
  const dl = await fetch(base + '/api/chat/attachments/' + attachments[0].id + '?token=' + priya.token);
  r.ok('the customer can download their own attachment', dl.status === 200 && (await dl.text()) === 'FAKE-BIN-DATA');
  const dlOther = await fetch(base + '/api/chat/attachments/' + attachments[0].id + '?token=' + beta.token);
  r.ok('another customer cannot download it', dlOther.status === 404, dlOther.status);
  const irCtxM = await M('GET', '/ir/IR409');
  r.ok('all employees can read the IR-tagged transcript from the IR context endpoint', irCtxM.status === 200 && irCtxM.data.conversations.some(c => c.id === pp.id && c.messages.length >= 2), irCtxM.data && irCtxM.data.conversations.length);
  const irCtxE = await E('GET', '/ir/IR409');
  r.ok('a non-support employee sees the IR transcript read-only (cannot open live customer chat)',
    irCtxE.status === 200 && irCtxE.data.conversations.some(c => c.id === pp.id && c.canOpen === false));
  const irCtxP = await P('GET', '/ir/IR409');
  r.ok('a customer cannot call the employee IR-context endpoint', irCtxP.status === 403, irCtxP.status);

  r.head('internal DMs and groups');
  const createInt = await M('POST', '/conversations', { type: 'internal', memberEmails: ['engineer@indrones.com'], title: '', irNumbers: ['IR411'] });
  r.ok('an employee can start an internal chat with another employee', createInt.status === 200 && createInt.data.conversation.type === 'internal', createInt.data);
  const intId = createInt.data.conversation.id;
  r.ok('untitled internal conversation display title contains the IR number', /^IR411/.test(createInt.data.conversation.displayTitle), createInt.data.conversation.displayTitle);
  const im = await E('POST', '/conversations/' + intId + '/messages', { text: 'Internal note: check motor 2', clientId: 'i1', attachments: [{ name: 'note.txt', mime: 'text/plain', dataBase64: Buffer.from('motor note').toString('base64') }] });
  r.ok('the other member can reply', im.status === 200, im.status);
  const bootR = (await R('GET', '/bootstrap')).data;
  r.ok('a non-member cannot see the internal conversation', !bootR.conversations.some(c => c.id === intId), bootR.conversations.map(c => c.id));
  const rRead = await R('GET', '/conversations/' + intId + '/messages');
  r.ok('a non-member cannot read internal messages', rRead.status === 404, rRead.status);
  r.ok('tagged internal chat archives to By ID/IR411 with its file',
    fs.existsSync(path.join(byId, 'IR411', 'chat', 'conversation-' + intId + '.md')) &&
    fs.readFileSync(path.join(byId, 'IR411', 'chat', 'conversation-' + intId + '.md'), 'utf8').includes('Internal note: check motor 2') &&
    fs.existsSync(path.join(byId, 'IR411', 'chat', 'attachments', 'note.txt')));
  const engCreate = await E('POST', '/conversations', { type: 'customer_person', customerEmail: 'priya@acme.test' });
  r.ok('a non-support employee cannot start a customer thread', engCreate.status === 403, engCreate.status);
  const custCreate = await P('POST', '/conversations', { type: 'internal', memberEmails: ['monish.raza@indrones.com'] });
  r.ok('a customer cannot create an internal employee chat', custCreate.status === 403, custCreate.status);

  r.head('company group and read state');
  const cg = await J('POST', '/conversations/' + pg.id + '/messages', { text: 'Company-wide question', clientId: 'g1' });
  r.ok('a company operator can post in the company group', cg.status === 200, cg.status);
  const pView = await P('GET', '/conversations/' + pg.id + '/messages');
  r.ok('all company users see the company group', pView.status === 200 && pView.data.messages.some(m => m.text === 'Company-wide question'));
  const betaView = await B('GET', '/conversations/' + pg.id + '/messages');
  r.ok('other companies cannot read the group', betaView.status === 404, betaView.status);
  const unread = (await P('GET', '/bootstrap')).data.conversations.find(c => c.id === pg.id).unread;
  r.ok('unread counts reflect messages after the last read marker', unread > 0, unread);
  const beforeRead = (await M('GET', '/conversations/' + pp.id + '/messages')).data.messages.length;
  await P('POST', '/conversations/' + pp.id + '/messages', { text: 'One more detail', clientId: 'c4' });
  await R('POST', '/conversations/' + pp.id + '/read', {});
  // Ravi only read; Priya own message shouldn't be unread for her, but Monish's unread count should be present.
  const mBoot = (await M('GET', '/bootstrap')).data;
  const mConv = mBoot.conversations.find(c => c.id === pp.id);
  r.ok('a support member sees an unread count for messages after their own read marker', mConv.unread > 0, mConv.unread);
  await M('POST', '/conversations/' + pp.id + '/read', {});
  const mBoot2 = (await M('GET', '/bootstrap')).data;
  r.ok('marking read clears the unread count', mBoot2.conversations.find(c => c.id === pp.id).unread === 0);

  r.head('live events over SSE');
  const ctrl = new AbortController();
  const sseRes = await fetch(base + '/api/chat/events?token=' + monish.token, { signal: ctrl.signal });
  const reader = sseRes.body.getReader();
  const dec = new TextDecoder();
  let seen = '';
  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        seen += dec.decode(value, { stream: true });
        if (seen.includes('event: message') && seen.includes('Live hello from SSE')) break;
      }
    } catch (_) {}
  })();
  await sleep(150);
  const sentLive = await P('POST', '/conversations/' + pp.id + '/messages', { text: 'Live hello from SSE', clientId: 'c5' });
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && !seen.includes('Live hello from SSE')) await sleep(40);
  ctrl.abort();
  await Promise.race([pump, sleep(300)]);
  r.ok('a message sent by one user is pushed to another over SSE', sentLive.status === 200 && seen.includes('event: hello') && seen.includes('event: message') && seen.includes('Live hello from SSE'), seen.slice(0, 300));

  r.head('the app and portal wire Chat as an overlay with IR Discuss action');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const portal = fs.readFileSync(new URL('../portal.js', import.meta.url), 'utf8');
  const customer = fs.readFileSync(new URL('../customer.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const deploy = fs.readFileSync(new URL('./deploy-ghpages.mjs', import.meta.url), 'utf8');
  r.ok('employee shell links chat.js, nav-chat and the IR Discuss button',
    /<script src="chat\.js"><\/script>[\s\S]*?<script src="app\.js"><\/script>/.test(html) &&
    /id="nav-chat" href="#\/chat"/.test(html) && /id="ir-chat-btn"/.test(html));
  r.ok('customer page links chat.js and the portal exposes Chat with support',
    /<script src="chat\.js"><\/script>[\s\S]*?<script src="portal\.js"><\/script>/.test(customer) &&
    /data-route="chat"/.test(portal) && /function showPortalChat/.test(portal));
  r.ok('the router knows #/chat and the IR Discuss button opens a new tagged chat',
    /if \(parts\[0\] === 'chat'\) return \{ name: 'chat' \}/.test(app) &&
    /showChat\(\{ newChat: true, ir/.test(app) && /function applyChatEntry/.test(app));
  r.ok('chat stylesheet/script ship and precache',
    /'chat\.css'/.test(deploy) && /'chat\.js'/.test(deploy) &&
    /'\.\/chat\.css'/.test(sw) && /'\.\/chat\.js'/.test(sw));
  r.ok('Chat has Help & FAQ and Ask IIRA links wired to the host',
    /id="ipc-ask-iira"/.test(fs.readFileSync(new URL('../chat.js', import.meta.url), 'utf8')) &&
    /id="ipc-faq-link"/.test(fs.readFileSync(new URL('../chat.js', import.meta.url), 'utf8')) &&
    /onOpenFaq/.test(fs.readFileSync(new URL('../chat.js', import.meta.url), 'utf8')) &&
    /onAskIira/.test(fs.readFileSync(new URL('../chat.js', import.meta.url), 'utf8')) &&
    /\.ipc-help-links/.test(fs.readFileSync(new URL('../chat.css', import.meta.url), 'utf8')));
  r.ok('...employee FAQ goes in-app and portal FAQ/IIRA use their existing routes',
    /faqHref: '#\/faq'/.test(app) && /onAskIira:/.test(app) &&
    /faqHref: '\.\/faq\.html'/.test(portal) && /onAskIira:/.test(portal));
} finally {
  await srv.close();
  try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (_) {}
}
r.finish();
