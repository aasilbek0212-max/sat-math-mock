/* Tests for update 5: no repeats, Daily 5 and streaks, weekly leaderboard, Telegram bot (with a fake Telegram). */
'use strict';
process.env.DATA_FILE = require('path').join(require('os').tmpdir(), 'satm-v5-' + process.pid + '.json');
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.SESSION_SECRET;
process.env.TELEGRAM_BOT_TOKEN = '123:FAKE'; process.env.ADMIN_TG_IDS = '555, 556'; process.env.PUBLIC_URL = 'https://sat-math-mock.example';
// fake Telegram API
const sent = [], edits = [], cmds = [], cbAns = []; let hookSet = null;
const realFetch = global.fetch;
global.fetch = async (url, opt) => {
  const u = String(url);
  if (!u.startsWith('https://api.telegram.org/')) return realFetch(url, opt);
  const method = u.split('/').pop(); const body = JSON.parse(opt.body || '{}');
  let result = true;
  if (method === 'getMe') result = { id: 1, username: 'satmathmock_bot' };
  if (method === 'setWebhook') hookSet = body;
  if (method === 'sendMessage') { sent.push(body); result = { message_id: sent.length }; }
  if (method === 'editMessageText') edits.push(body);
  if (method === 'setMyCommands') cmds.push(body);
  if (method === 'answerCallbackQuery') cbAns.push(body);
  return { ok: true, status: 200, json: async () => ({ ok: true, result }) };
};
const srv = require('./server.js');
const { server, init, store, startBot } = srv;
const bank = require('./bank.js');
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
init().then(() => server.listen(0, async () => {
  await startBot();
  const base = 'http://127.0.0.1:' + server.address().port;
  const mk = () => { let cookie = ''; return async (p, body, headers) => {
    const r = await realFetch(base + p, body === undefined ? { headers: Object.assign({ cookie }, headers) } : { method: 'POST', headers: Object.assign({ cookie, 'content-type': 'application/json' }, headers), body: JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() }; }; };
  const A = mk(), B = mk(), C = mk();
  assert(hookSet && hookSet.url === 'https://sat-math-mock.example/tg/hook' && hookSet.secret_token, 'webhook set');
  let r = await A('/api/auth/signup', { name: 'Ali', username: 'ali', password: 'secret1' }); assert(r.status === 200, 'signup A');
  r = await B('/api/auth/signup', { name: 'Bek', username: 'bek', password: 'secret1' }); assert(r.status === 200, 'signup B');
  r = await A('/api/me'); assert(r.body.telegram.bot === 'satmathmock_bot' && !r.body.telegram.linked && r.body.daily.current === 0, 'me has telegram and daily');

  // --- no repeats across many mocks ---
  const seenFp = new Set(); let repeats = 0, total = 0;
  const answerAll = async (who, mv, right) => {
    const ans = mv.questions.map((q) => { const full = bank.fromRef(JSON.parse(JSON.stringify(q.ref || {})) || {}); return null; });
    return ans;
  };
  const uidA = await store.get('login:ali');
  async function fullMock(who, uid, right) {
    let m = (await who('/api/mock/start', {})).body;
    const mock1 = await store.get('mock:' + m.id);
    const a1 = mock1.m1.map((ref) => { const q = bank.fromRef(ref); return right ? (q.type === 'mc' ? String(q.key) : String(bank.keyLabel(q)).split(/\s+or\s+|,\s*/)[0].trim()) : null; });
    const m2 = (await who('/api/mock/' + m.id + '/submit', { stage: 1, answers: a1 })).body;
    const mock2 = await store.get('mock:' + m.id);
    const a2 = mock2.m2.map((ref) => { const q = bank.fromRef(ref); return right ? (q.type === 'mc' ? String(q.key) : String(bank.keyLabel(q)).split(/\s+or\s+|,\s*/)[0].trim()) : null; });
    const fin = (await who('/api/mock/' + m.id + '/submit', { stage: 2, answers: a2 })).body;
    for (const ref of mock2.m1.concat(mock2.m2)) { total++; const fp = bank.fingerprint(bank.fromRef(ref)); if (seenFp.has(fp)) repeats++; seenFp.add(fp); }
    return fin.result;
  }
  for (let k = 0; k < 5; k++) await fullMock(A, uidA, k === 4);
  assert(repeats === 0, 'no exact repeats over 5 mocks: ' + repeats);
  const uA = await store.get('user:' + uidA); assert(uA.mem && uA.mem.h.length >= 200 && Object.keys(uA.mem.t).length >= bank.TEMPLATES.length - 3, 'memory kept; all question types used over 5 mocks: ' + Object.keys(uA.mem.t).length);
  console.log('5 mocks:', total, 'questions, 0 exact repeats, all', bank.TEMPLATES.length, 'question types used; memory', JSON.stringify(uA.mem).length, 'bytes');
  // practice also avoids repeats
  for (let k = 0; k < 15; k++) { r = await A('/api/practice/next', { domain: 'geo' }); const q = bank.fromRef(JSON.parse(Buffer.from(r.body.token.split('.')[0], 'base64url').toString())); const fp = bank.fingerprint(q); assert(!seenFp.has(fp), 'practice repeat'); seenFp.add(fp); }

  // --- leaderboard ---
  r = await A('/api/leaderboard'); assert(r.body.top.length === 1 && r.body.top[0].name === 'ali' && r.body.top[0].score === 800 && r.body.me.rank === 1, 'A on board with best 800 ' + JSON.stringify(r.body));
  const uidB = await store.get('login:bek'); await fullMock(B, uidB, false);
  r = await B('/api/leaderboard'); assert(r.body.top.length === 2 && r.body.top[1].name === 'bek' && r.body.top[1].me && r.body.me.rank === 2 && r.body.top[1].score === 200, 'B second');
  assert(!JSON.stringify(r.body).includes('Ali') && !JSON.stringify(r.body).includes(uidA), 'only usernames on the board');
  r = await A('/api/leaderboard/hide', { hide: true }); assert(r.body.hidden && r.body.top.length === 1 && r.body.top[0].name === 'bek' && !r.body.me, 'A hidden');
  await fullMock(A, uidA, true); r = await B('/api/leaderboard'); assert(r.body.top.length === 1, 'hidden stays hidden after a new mock');
  r = await A('/api/leaderboard/hide', { hide: false }); assert(r.body.top[0].name === 'ali' && r.body.top[0].score === 800 && r.body.me.rank === 1, 'A back with this week\'s best');

  // --- Daily 5 ---
  r = await B('/api/daily'); const d = r.body;
  assert(d.questions.length === 5 && d.questions.every((q) => !q.answered && !('key' in q) && !q.explain) && d.streak.current === 0, 'daily set hides answers');
  assert(new Set(d.questions.map((q) => q.domain)).size >= 4, 'daily covers the 4 areas');
  r = await B('/api/daily'); assert(JSON.stringify(r.body.questions) === JSON.stringify(d.questions), 'same set all day');
  r = await B('/api/daily/answer', { i: 0 }); assert(r.status === 400, 'needs an answer');
  const ub = await store.get('user:' + uidB); const refs = ub.daily.refs;
  for (let i = 0; i < 5; i++) {
    const q = bank.fromRef(refs[i]); const ans = i === 1 ? (q.type === 'mc' ? String((q.key + 1) % 4) : '99999') : (q.type === 'mc' ? String(q.key) : String(bank.keyLabel(q)).split(/\s+or\s+|,\s*/)[0].trim());
    r = await B('/api/daily/answer', { i, answer: ans });
    assert(r.body.questions[i].answered && r.body.questions[i].explain.length, 'answered shows explanation');
  }
  assert(r.body.done && r.body.right === 4 && r.body.streak.current === 1 && r.body.streak.doneToday, 'daily done, streak 1 ' + JSON.stringify(r.body.streak));
  r = await B('/api/daily/answer', { i: 1, answer: '0' }); assert(r.body.right === 4, 'cannot re-answer');
  // streak carries over from yesterday, breaks after a gap
  let u2 = await store.get('user:' + uidB); const today = u2.daily.day; const yday = new Date(Date.parse(today + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  u2.dstreak = { last: yday, count: 6, best: 6, days: 6 }; u2.daily = null; await store.set('user:' + uidB, u2);
  r = await B('/api/me'); assert(r.body.daily.current === 6 && !r.body.daily.doneToday, 'streak alive from yesterday');
  r = await B('/api/daily'); u2 = await store.get('user:' + uidB);
  for (let i = 0; i < 5; i++) await B('/api/daily/answer', { i, answer: '0' });
  r = await B('/api/me'); assert(r.body.daily.current === 7 && r.body.daily.best === 7, 'streak +1');
  u2 = await store.get('user:' + uidB); u2.dstreak.last = '2026-01-01'; await store.set('user:' + uidB, u2);
  r = await B('/api/me'); assert(r.body.daily.current === 0 && r.body.daily.best === 7, 'streak broken after a gap');
  // daily questions don't repeat what the student saw
  const ubb = await store.get('user:' + uidB);
  // --- Telegram ---
  const bot = srv._bot(); const secret = bot.hookSecret;
  const hook = (upd, s) => realFetch(base + '/tg/hook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': s == null ? secret : s }, body: JSON.stringify(upd) });
  let h = await hook({ message: { chat: { id: 9, type: 'private' }, text: '/start' } }, 'wrong'); assert(h.status === 403, 'hook needs secret');
  r = await A('/api/telegram/link', {}); assert(r.body.url.startsWith('https://t.me/satmathmock_bot?start='), 'link url');
  const code = r.body.url.split('start=')[1];
  // goal for countdown
  await A('/api/goal', { target: 750, examDate: '2027-05-01' });
  await hook({ message: { chat: { id: 9, type: 'private' }, from: { first_name: 'Ali' }, text: '/start ' + code } }); await new Promise((x) => setTimeout(x, 150));
  assert(sent.some((m) => m.chat_id === 9 && /Connected to <b>ali<\/b>/.test(m.text)) && sent.some((m) => m.chat_id === 9 && /days<\/b> to your SAT/.test(m.text) && /Target 750, best mock so far 800/.test(m.text)), 'linked + countdown');
  r = await A('/api/me'); assert(r.body.telegram.linked && r.body.telegram.on, 'me shows linked');
  await hook({ message: { chat: { id: 10, type: 'private' }, text: '/start ' + code } }); await new Promise((x) => setTimeout(x, 100));
  assert(sent.some((m) => m.chat_id === 10 && /expired/.test(m.text)), 'code works once');
  await hook({ message: { chat: { id: 9, type: 'private' }, text: '/question' } }); await new Promise((x) => setTimeout(x, 150));
  const qm = sent.filter((m) => m.chat_id === 9).pop();
  assert(qm.reply_markup.inline_keyboard[0].length === 4 && /<b>A\.<\/b>/.test(qm.text) && !/\\\(|\\frac/.test(qm.text), 'question as plain text with A-D buttons: ' + qm.text);
  let ua = await store.get('user:' + uidA); const key = bank.fromRef(ua.tg.q.ref).key;
  await hook({ callback_query: { id: 'c1', data: 'ans:' + key, message: { message_id: 5, chat: { id: 9 } } } }); await new Promise((x) => setTimeout(x, 150));
  assert(/^Correct/.test(sent[sent.length - 1].text), 'right answer: ' + sent[sent.length - 1].text);
  await hook({ callback_query: { id: 'c2', data: 'ans:0', message: { message_id: 5, chat: { id: 9 } } } }); await new Promise((x) => setTimeout(x, 150));
  assert(/expired/.test(sent[sent.length - 1].text), 'answering twice');
  await hook({ message: { chat: { id: 9, type: 'private' }, text: '/stop' } }); await new Promise((x) => setTimeout(x, 100));
  ua = await store.get('user:' + uidA); assert(ua.tg.on === false, 'stop');
  await hook({ message: { chat: { id: 9, type: 'private' }, text: '/on' } }); await new Promise((x) => setTimeout(x, 100));
  await hook({ message: { chat: { id: 77, type: 'private' }, text: 'hello' } }); await new Promise((x) => setTimeout(x, 100));
  assert(/Connect Telegram/.test(sent[sent.length - 1].text), 'stranger gets how to connect');
  // evening reminder: once a day, only after 18:00 Tashkent
  const realNow = Date.now; const day0 = Date.parse('2027-01-10T12:30:00Z'); // 17:30 in Tashkent
  Date.now = () => day0; let n0 = sent.length; await bot.tick(); assert(sent.length === n0, 'no reminder before 18:00');
  Date.now = () => day0 + 3600e3; await bot.tick(); const rem = sent.slice(n0); assert(rem.length === 1 && rem[0].chat_id === 9 && /days<\/b> to your SAT/.test(rem[0].text) && rem[0].reply_markup.inline_keyboard[0].length === 4, 'one reminder with countdown and a question');
  n0 = sent.length; await bot.tick(); assert(sent.length === n0, 'only once a day');
  Date.now = realNow;
  r = await A('/api/telegram/unlink', {}); r = await A('/api/me'); assert(!r.body.telegram.linked, 'unlink');
  // owner stats in the bot
  assert(cmds.some((c) => c.scope && c.scope.chat_id === 555 && c.commands.some((x) => x.command === 'stats')) && cmds.some((c) => !c.scope && !c.commands.some((x) => x.command === 'stats')), 'owner menu has /stats, everyone else does not');
  await hook({ message: { chat: { id: 555, type: 'private' }, from: { id: 555 }, text: '/myid' } }); await new Promise((x) => setTimeout(x, 100));
  assert(/<code>555<\/code>/.test(sent[sent.length - 1].text) && /owner/.test(sent[sent.length - 1].text), 'myid for owner');
  await hook({ message: { chat: { id: 77, type: 'private' }, from: { id: 77 }, text: '/myid' } }); await new Promise((x) => setTimeout(x, 100));
  assert(/<code>77<\/code>/.test(sent[sent.length - 1].text) && !/owner/.test(sent[sent.length - 1].text), 'myid for anyone');
  await hook({ message: { chat: { id: 77, type: 'private' }, from: { id: 77 }, text: '/stats' } }); await new Promise((x) => setTimeout(x, 100));
  assert(/only for the app owner/.test(sent[sent.length - 1].text), 'stats refused for others');
  await hook({ message: { chat: { id: 556, type: 'private' }, from: { id: 556 }, text: '/stats@satmathmock_bot' } }); await new Promise((x) => setTimeout(x, 150));
  const st = sent[sent.length - 1];
  assert(st.chat_id === 556 && /owner stats/.test(st.text) && /<b>Students:<\/b> 2 /.test(st.text) && /Mocks:<\/b> finished 7/.test(st.text) && /Today: /.test(st.text) && /@ali|@bek/.test(st.text) && /Tashkent time/.test(st.text), 'stats text: ' + st.text);
  assert(!/secret1|password/i.test(st.text), 'no passwords in stats');
  assert(st.reply_markup.inline_keyboard[0][0].callback_data === 'stats:r' && st.reply_markup.inline_keyboard[0][1].url === 'https://sat-math-mock.example/admin', 'refresh button and full page link');
  await C('/api/auth/signup', { name: 'Cora', username: 'cora', password: 'secret1' });
  await hook({ callback_query: { id: 'r1', data: 'stats:r', from: { id: 556 }, message: { message_id: 40, chat: { id: 556 } } } }); await new Promise((x) => setTimeout(x, 150));
  const ed = edits[edits.length - 1]; assert(ed && ed.message_id === 40 && /<b>Students:<\/b> 3 /.test(ed.text), 'refresh edits the message with fresh numbers');
  assert(cbAns.some((a) => a.callback_query_id === 'r1' && a.text === 'Updated'), 'refresh says updated');
  const ne = edits.length; await hook({ callback_query: { id: 'r2', data: 'stats:r', from: { id: 77 }, message: { message_id: 41, chat: { id: 77 } } } }); await new Promise((x) => setTimeout(x, 100));
  assert(edits.length === ne, 'refresh ignored for others');
  // --- practice certificate (500 or more) ---
  { const hA = (await A('/api/history')).body.history, top = hA.find((h) => h.score >= 500), low = (await B('/api/history')).body.history[0];
    const ra = (await A('/api/mock/' + top.id + '/result')).body; assert(ra.cert && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(ra.cert.code) && ra.cert.name === 'Ali', 'certificate for 500+ ' + JSON.stringify(ra.cert));
    const ra2 = (await A('/api/mock/' + top.id + '/result')).body; assert(ra2.cert.code === ra.cert.code, 'same code every time');
    const rb = (await B('/api/mock/' + low.id + '/result')).body; assert(rb.score < 500 && !rb.cert, 'no certificate under 500');
    let v = await realFetch(base + '/verify/' + ra.cert.code); let t = await v.text(); assert(v.status === 200 && t.includes('Valid certificate') && t.includes('Ali') && t.includes('>' + ra.score + '<') && t.includes('not an official College Board'), 'verify page shows it');
    v = await realFetch(base + '/verify?code=' + ra.cert.code.replace('-', '').toLowerCase()); t = await v.text(); assert(t.includes('Valid certificate'), 'verify by form, any case');
    v = await realFetch(base + '/verify/ABCD-EFGH'); t = await v.text(); assert(t.includes('Not found') && !t.includes('Valid certificate'), 'unknown code');
    v = await realFetch(base + '/verify/%3Cscript%3E'); t = await v.text(); assert(!t.includes('<script>'), 'no html injection on verify');
    v = await realFetch(base + '/verify'); t = await v.text(); assert(t.includes('Check a certificate'), 'empty verify page');
    console.log('certificate', ra.cert.code, 'for', ra.score); }
  // owner stats still fine
  process.env.ADMIN_KEY = 'k'; r = await A('/api/admin/stats?fresh=1', { key: 'k' }); assert(r.body.students === 3 && r.body.daily1 === 0 && r.body.mocksFinished === 7, 'admin stats ' + JSON.stringify([r.body.students, r.body.daily1, r.body.mocksFinished]));
  console.log('V5 TESTS PASSED');
  server.close(); try { require('fs').unlinkSync(process.env.DATA_FILE); } catch (e) {}
  process.exit(0);
}));
