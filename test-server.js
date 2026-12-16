/* End-to-end test of the server: sign in (test mode), take a full mock, practice, mistakes. */
'use strict';
process.env.DATA_FILE = require('path').join(require('os').tmpdir(), 'satm-test-' + process.pid + '.json');
delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.SESSION_SECRET;
const { server, init } = require('./server.js');
const bank = require('./bank.js');
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
init().then(() => server.listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  const call = async (p, body) => {
    const r = await fetch(base + p, body === undefined ? { headers: { cookie } } : { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  let r = await call('/'); assert(r.status === 200 && r.body.includes('SAT math mock'), 'index');
  r = await call('/health'); assert(r.body.ok, 'health');
  r = await call('/api/me'); assert(r.status === 401, 'needs sign-in');
  r = await call('/api/config'); assert(r.body.appName && !('googleClientId' in r.body), 'config');
  r = await call('/api/auth/google', { credential: 'x' }); assert(r.status === 404 || r.status === 401, 'google route gone');
  r = await call('/api/auth/signup', { name: 'Ali', username: 'a', password: 'secret1' }); assert(r.status === 400, 'short username refused');
  r = await call('/api/auth/signup', { name: 'Ali', username: 'ali_07', password: '123' }); assert(r.status === 400, 'short password refused');
  r = await call('/api/auth/signup', { name: '', username: 'ali_07', password: 'secret1' }); assert(r.status === 400, 'name needed');
  r = await call('/api/auth/signup', { name: 'Ali', username: 'Ali_07', password: 'secret1' }); assert(r.status === 200, 'signup');
  const { store } = require('./server.js'); const rec = await store.get('user:' + (await store.get('login:ali_07')));
  assert(rec && rec.pass && rec.pass.hash && !JSON.stringify(rec).includes('secret1'), 'password stored hashed');
  r = await call('/api/auth/logout', {}); cookie = '';
  r = await call('/api/auth/signup', { name: 'Other', username: 'ALI_07', password: 'secret2' }); assert(r.status === 409, 'username taken (any case)');
  r = await call('/api/auth/login', { username: 'ali_07', password: 'wrong!!' }); assert(r.status === 401, 'wrong password');
  r = await call('/api/auth/login', { username: 'nobody', password: 'secret1' }); assert(r.status === 401, 'unknown user');
  r = await call('/api/auth/login', { username: 'ALI_07 ', password: 'secret1' }); assert(r.status === 200, 'login');
  r = await call('/api/auth/password', { old: 'nope', password: 'secret9' }); assert(r.status === 401, 'change pw needs old');
  r = await call('/api/auth/password', { old: 'secret1', password: 'secret9' }); assert(r.status === 200, 'change pw');
  r = await call('/api/auth/logout', {}); cookie = '';
  r = await call('/api/auth/login', { username: 'ali_07', password: 'secret1' }); assert(r.status === 401, 'old pw no longer works');
  r = await call('/api/auth/login', { username: 'ali_07', password: 'secret9' }); assert(r.status === 200, 'new pw works');
  r = await call('/api/me'); assert(r.body.name === 'Ali' && r.body.username === 'ali_07', 'me');
  // tampered cookie is refused
  const good = cookie; cookie = cookie.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
  r = await call('/api/me'); assert(r.status === 401, 'tampered cookie refused'); cookie = good;

  // phone install files
  for (const f of ['/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png']) {
    const rr = await fetch(base + f); assert(rr.status === 200, 'serves ' + f);
    if (f.endsWith('.png')) { const b = Buffer.from(await rr.arrayBuffer()); assert(b.slice(1, 4).toString() === 'PNG', f + ' is a png'); }
  }
  { const mf = await (await fetch(base + '/manifest.webmanifest')).json(); assert(mf.display === 'standalone' && mf.icons.length === 3 && mf.start_url, 'manifest'); }
  // goal: target score and test date
  r = await call('/api/goal', { target: 950, examDate: '2027-03-06' }); assert(r.status === 400, 'target over 800 refused');
  r = await call('/api/goal', { target: 700, examDate: 'soon' }); assert(r.status === 400, 'bad date refused');
  r = await call('/api/goal', { target: 712, examDate: '2027-03-06' }); assert(r.status === 200 && r.body.goal.target === 710, 'goal saved, rounded to 10');
  r = await call('/api/me'); assert(r.body.goal && r.body.goal.examDate === '2027-03-06' && r.body.activeInfo === null, 'goal in me');
  // resume: answers, current question and time left are kept; the clock does not run while away
  r = await call('/api/mock/start', {}); const rid = r.body.id; assert(r.body.secondsLeft === 2100 && r.body.progress === null, 'fresh module');
  const ans = Array(22).fill(null); ans[0] = '1'; ans[5] = '3/4';
  r = await call('/api/mock/' + rid + '/save', { stage: 1, left: 1800, ans, mark: [false, true], elim: [[false, true, false, false]], cur: 6 }); assert(r.body.ok && r.body.secondsLeft === 1800, 'progress saved');
  r = await call('/api/mock/' + rid + '/save', { stage: 1, left: 2000, ans, mark: [false, true], elim: [[false, true, false, false]], cur: 6 }); assert(r.body.secondsLeft === 1800, 'time left cannot go back up');
  await new Promise((ok) => setTimeout(ok, 1100));
  r = await call('/api/me'); assert(r.body.activeInfo && r.body.activeInfo.cur === 6 && r.body.activeInfo.answered === 2 && r.body.activeInfo.secondsLeft === 1800, 'home shows the mock in progress');
  assert(Array.isArray(r.body.act) && r.body.act.length >= 1, 'study activity recorded');
  r = await call('/api/mock/active'); assert(r.body.secondsLeft === 1800 && r.body.progress.cur === 6 && r.body.progress.ans[5] === '3/4' && r.body.progress.mark[1] === true && r.body.progress.elim[0][1] === true, 'resume restores everything');
  r = await call('/api/mock/' + rid + '/save', { stage: 2, left: 10, ans }); assert(r.body.ok === false, 'wrong stage ignored');
  r = await call('/api/mock/abandon', {});
  // staying signed in: an old cookie gets renewed
  { const { signSession } = require('./auth.js'); const { store: st } = require('./server.js'); const sec = await st.get('config:secret');
    const old = 'satm=' + encodeURIComponent(signSession({ uid: await st.get('login:ali_07'), exp: Date.now() + 5 * 864e5 }, sec));
    const rr = await fetch(base + '/api/me', { headers: { cookie: old } }); const sc = rr.headers.get('set-cookie') || '';
    assert(rr.status === 200 && /Max-Age=15552000/.test(sc), 'session renewed for 180 days'); }

  for (const plan of ['strong', 'weak']) {
    r = await call('/api/mock/start', {}); assert(r.body.stage === 1 && r.body.questions.length === 22, 'module 1');
    const m1 = r.body; const id = m1.id;
    assert(!JSON.stringify(m1).includes('"key"') && !JSON.stringify(m1).includes('explain') && !JSON.stringify(m1).includes('accept'), 'no answers leak in module 1');
    r = await call('/api/mock/active'); assert(r.body.active && r.body.id === id, 'active mock');
    r = await call('/api/mock/start', {}); assert(r.body.id === id, 'start again resumes');
    // answer: strong = all right, weak = all blank
    const mock = JSON.parse(require('fs').existsSync(process.env.DATA_FILE) ? '{}' : '{}');
    const rec = await store.get('mock:' + id);
    const keyFor = (ref) => { const q = bank.fromRef(ref); return q.type === 'mc' ? String(q.key) : String(bank.keyLabel(q)).split(/\s+or\s+|,\s*/)[0].trim(); };
    const a1 = plan === 'strong' ? rec.m1.map(keyFor) : [];
    r = await call('/api/mock/' + id + '/submit', { stage: 1, answers: a1 }); assert(r.body.stage === 2 && r.body.questions.length === 22, 'module 2');
    assert(r.body.route === (plan === 'strong' ? 'm2hard' : 'm2easy'), 'routing ' + plan);
    const t1 = new Set(rec.m1.map((x) => x.t)); const rec2 = await store.get('mock:' + id);
    assert(rec2.m2.filter((x) => t1.has(x.t)).length <= 5, 'module 2 mostly avoids module 1 question types');
    r = await call('/api/mock/' + id + '/submit', { stage: 1, answers: a1 }); assert(r.status === 409, 'cannot resubmit module 1');
    const a2 = plan === 'strong' ? rec2.m2.map(keyFor) : [];
    r = await call('/api/mock/' + id + '/submit', { stage: 2, answers: a2 }); assert(r.body.finished, 'finished');
    const res = r.body.result;
    console.log(plan, 'score', res.score, 'correct', res.correct, '/', res.total, 'route', res.route);
    if (plan === 'strong') assert(res.score === 800 && res.correct === 44, 'perfect = 800'); else assert(res.score === 200 && res.correct === 0, 'blank = 200');
    assert(res.modules[0][0].explain.length > 0 && res.modules[0][0].keyLabel, 'explanations in result');
    r = await call('/api/mock/' + id + '/result'); assert(r.body.score === res.score, 'result again');
  }
  r = await call('/api/history'); assert(r.body.history.length === 2, 'history');
  r = await call('/api/me'); assert(r.body.mistakes === 44 && r.body.best === 800 && !r.body.active, 'me after mocks: ' + JSON.stringify([r.body.mistakes, r.body.best]));
  // practice
  for (const f of [{}, { domain: 'geo' }, { domain: 'adv', topic: 'Quadratics', level: 'H' }, { weak: true }, { tid: 'sys-solve' }]) {
    r = await call('/api/practice/next', f); assert(r.status === 200 && r.body.token, 'practice next ' + JSON.stringify(f));
    const q = r.body.question; if (f.domain) assert(q.domain === f.domain, 'domain filter'); if (f.level) assert(q.level === f.level, 'level filter'); if (f.topic) assert(q.topic === f.topic, 'topic filter');
    const ref = JSON.parse(Buffer.from(r.body.token.split('.')[0], 'base64url').toString());
    const full = bank.fromRef(ref); const right = full.type === 'mc' ? String(full.key) : String(bank.keyLabel(full)).split(/\s+or\s+|,\s*/)[0].trim();
    let c = await call('/api/practice/check', { token: r.body.token, answer: right }); assert(c.body.correct === true, 'practice right');
    c = await call('/api/practice/check', { token: r.body.token, answer: full.type === 'mc' ? String((full.key + 1) % 4) : '99999' }); assert(c.body.correct === false && c.body.explain.length, 'practice wrong');
  }
  r = await call('/api/practice/check', { token: 'eyJ0IjoiYWxnLWRpc3RyaWJ1dGUiLCJzIjoxLCJwIjowfQ.forged', answer: '1' }); assert(r.status === 400, 'forged token refused');
  // mistakes
  r = await call('/api/mistakes'); const ms = r.body.mistakes; assert(ms.length >= 45, 'mistakes listed ' + ms.length);
  const m0 = ms[0]; const f0 = bank.fromRef(m0.ref); const right0 = f0.type === 'mc' ? String(f0.key) : String(bank.keyLabel(f0)).split(/\s+or\s+|,\s*/)[0].trim();
  r = await call('/api/practice/check', { token: m0.token, answer: right0, retry: true, mistakeId: m0.mid }); assert(r.body.correct, 'retry right');
  r = await call('/api/mistakes'); assert(r.body.mistakes.length === ms.length - 1, 'retried mistake removed');
  r = await call('/api/mistakes/remove', { id: r.body.mistakes[0].mid }); r = await call('/api/mistakes'); assert(r.body.mistakes.length === ms.length - 2, 'remove');
  r = await call('/api/mock/start', {}); r = await call('/api/mock/abandon', {}); r = await call('/api/mock/active'); assert(!r.body.active, 'abandon');
  // owner's stats page
  r = await call('/admin'); assert(r.status === 200 && r.body.includes('owner stats') && !r.body.includes('ali_07'), 'admin page has no data in it');
  delete process.env.ADMIN_KEY; r = await call('/api/admin/stats', { key: 'x' }); assert(r.status === 503, 'closed without ADMIN_KEY');
  process.env.ADMIN_KEY = 'owner-key-123';
  r = await call('/api/admin/stats', { key: 'wrong' }); assert(r.status === 403 && !r.body.students, 'wrong key refused');
  r = await call('/api/admin/stats', {}); assert(r.status === 403, 'no key refused');
  r = await call('/api/admin/stats?fresh=1', { key: 'owner-key-123' }); const st = r.body;
  assert(r.status === 200 && st.students === 1 && st.active1 === 1 && st.mocksFinished === 2 && st.mocksStarted === 4 && st.bestScore === 800 && st.avgScore === 500, 'stats numbers ' + JSON.stringify(st));
  assert(st.days.length === 7 && st.days[6].day === st.today && st.days[6].signups === 1 && st.days[6].finished === 2 && st.days[6].started === 4, 'stats by day');
  assert(st.recent[0].username === 'ali_07' && st.recent[0].mocks === 2 && st.recent[0].target === 710, 'newest students');
  assert(!JSON.stringify(st).includes('hash') && !JSON.stringify(st).includes('salt') && !JSON.stringify(st).includes('secret'), 'no passwords in stats');
  const savedCookie = cookie; cookie = ''; await call('/api/auth/signup', { name: 'Bek', username: 'bek_1', password: 'secret1' }); cookie = savedCookie;
  r = await call('/api/admin/stats', { key: 'owner-key-123' }); assert(r.body.students === 1, 'cached for a minute');
  r = await call('/api/admin/stats?fresh=1', { key: 'owner-key-123' }); assert(r.body.students === 2 && r.body.newToday === 2 && r.body.recent[0].username === 'bek_1', 'refresh shows the new student');
  r = await call('/api/auth/logout', {}); r = await call('/api/me'); assert(r.status === 401, 'logout');
  console.log('SERVER TESTS PASSED');
  server.close(); try { require('fs').unlinkSync(process.env.DATA_FILE); } catch (e) {}
  process.exit(0);
}));
