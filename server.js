/* SAT math mock: web server (Node 20+, no extra packages).
   Environment variables (set them on Render):
     GOOGLE_CLIENT_ID   the OAuth Client ID from Google Cloud (needed for "Sign in with Google")
     SESSION_SECRET     any long random text (keeps sign-ins safe)
     UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   optional: keep data in Upstash Redis
     DESMOS_KEY         optional: your own Desmos API key (a public demo key is used otherwise)
     PORT               set by Render automatically */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bank = require('./bank.js');
const { makeStore } = require('./store.js');
const { verifyGoogleIdToken, signSession, readSession } = require('./auth.js');

const env = process.env;
const PORT = Number(env.PORT) || 3000;
const CLIENT_ID = (env.GOOGLE_CLIENT_ID || '').trim();
const TEST_MODE = !CLIENT_ID; // no Google Client ID yet: a simple test sign-in is offered instead
const SECRET = env.SESSION_SECRET || (TEST_MODE ? 'test-secret-change-me' : null);
if (!SECRET) { console.error('Please set SESSION_SECRET'); process.exit(1); }
const DESMOS_KEY = env.DESMOS_KEY || 'dcb31709b452b1cf9dc26972add0fda6'; // Desmos public demo key
const store = makeStore(env);
const MODULE_SECONDS = 35 * 60;
const COOKIE = 'satm';
const MAX_HISTORY = 100, MAX_MISTAKES = 300;

const INDEX = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

// ---------- helpers ----------
function send(res, code, body, headers = {}) {
  const isStr = typeof body === 'string';
  res.writeHead(code, Object.assign({ 'Content-Type': isStr ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers));
  res.end(isStr ? body : JSON.stringify(body));
}
const fail = (res, code, msg) => send(res, code, { error: msg });
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 200e3) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
function cookies(req) { const o = {}; for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } return o; }
const isHttps = (req) => (req.headers['x-forwarded-proto'] || '').includes('https');
function setSession(req, res, data) {
  const v = signSession(Object.assign({ exp: Date.now() + 30 * 864e5 }, data), SECRET);
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
const newId = () => crypto.randomBytes(9).toString('base64url');
const randSeed = () => crypto.randomBytes(4).readUInt32LE(0);
const signTok = (o) => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update('p' + b).digest('base64url').slice(0, 22); };
const readTok = (t) => { const [b, m] = String(t || '').split('.'); if (!b || !m) return null; const w = crypto.createHmac('sha256', SECRET).update('p' + b).digest('base64url').slice(0, 22); if (w !== m) return null; try { return JSON.parse(Buffer.from(b, 'base64url').toString('utf8')); } catch (e) { return null; } };

// simple per-IP limit so nobody floods the server
const hits = new Map();
function limited(req, max = 240) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(); let h = hits.get(ip);
  if (!h || now - h.t > 60e3) { h = { t: now, n: 0 }; hits.set(ip, h); }
  h.n++; if (hits.size > 5000) hits.clear();
  return h.n > max;
}

// ---------- users ----------
const userKey = (uid) => 'user:' + uid;
async function getUser(uid) { return await store.get(userKey(uid)); }
async function saveUser(u) { await store.set(userKey(u.uid), u); }
function blankUser(p) { return { uid: p.uid, name: p.name, email: p.email || '', picture: p.picture || '', created: Date.now(), stats: {}, history: [], mistakes: [], active: null, practiced: 0 }; }
function addStat(u, q, ok) {
  const k = q.domain + '|' + q.topic; const s = u.stats[k] || (u.stats[k] = { n: 0, c: 0 });
  s.n++; if (ok) s.c++;
}
function addMistake(u, q, resp, from) {
  u.mistakes = u.mistakes.filter((m) => !(m.ref.t === q.ref.t && m.ref.s === q.ref.s));
  u.mistakes.unshift({ id: newId(), ref: q.ref, resp: resp == null ? null : String(resp), from, at: Date.now() });
  if (u.mistakes.length > MAX_MISTAKES) u.mistakes.length = MAX_MISTAKES;
}

// ---------- question shapes for the browser ----------
function reviewQ(q, resp) {
  const ok = bank.isCorrect(q, resp);
  return {
    id: q.id, type: q.type, stem: q.stem, fig: q.fig, table: q.table, choices: q.choices || null,
    domain: q.domain, domainName: bank.DOMAINS[q.domain], topic: q.topic, skill: q.skill,
    level: q.level, levelName: bank.LEVELS[q.level], band: bank.BANDS[q.level],
    key: q.type === 'mc' ? q.key : null, keyLabel: bank.keyLabel(q), resp: resp == null ? null : resp, correct: ok,
    explain: q.explain, trap: q.trap, tip: q.tip, ref: q.ref
  };
}
const publicQ = (q) => Object.assign(bank.publicQ(q), { ref: undefined });

// ---------- mocks ----------
const mockKey = (id) => 'mock:' + id;
async function startMock(u) {
  const seed = randSeed();
  const m1 = bank.buildModule(seed, 'm1');
  const mock = { id: newId(), uid: u.uid, seed, created: Date.now(), stage: 1, route: null,
    m1: m1.map((q) => q.ref), a1: [], m2: null, a2: [], start1: Date.now(), start2: null, done: null };
  await store.set(mockKey(mock.id), mock);
  u.active = mock.id; await saveUser(u);
  return mock;
}
function moduleView(mock) {
  const n = mock.stage;
  const refs = n === 1 ? mock.m1 : mock.m2;
  const started = n === 1 ? mock.start1 : mock.start2;
  return { id: mock.id, stage: n, route: mock.route, questions: refs.map((r) => publicQ(bank.fromRef(r))),
    secondsLeft: Math.max(0, MODULE_SECONDS - Math.floor((Date.now() - started) / 1000)), totalSeconds: MODULE_SECONDS };
}
function cleanAnswers(arr, n) { const out = []; for (let i = 0; i < n; i++) { const v = Array.isArray(arr) ? arr[i] : null; out.push(v == null || v === '' ? null : String(v).slice(0, 12)); } return out; }
function resultView(mock) {
  const q1 = mock.m1.map((r, i) => reviewQ(bank.fromRef(r), mock.a1[i]));
  const q2 = (mock.m2 || []).map((r, i) => reviewQ(bank.fromRef(r), mock.a2[i]));
  const all = q1.concat(q2);
  const dom = {}; for (const d of Object.keys(bank.DOMAINS)) dom[d] = { name: bank.DOMAINS[d], n: 0, c: 0 };
  const lev = { E: { n: 0, c: 0 }, M: { n: 0, c: 0 }, H: { n: 0, c: 0 } };
  for (const q of all) { dom[q.domain].n++; lev[q.level].n++; if (q.correct) { dom[q.domain].c++; lev[q.level].c++; } }
  return { id: mock.id, created: mock.created, done: mock.done, route: mock.route, score: mock.score,
    correct: all.filter((q) => q.correct).length, total: all.length, domains: dom, levels: lev, modules: [q1, q2] };
}

// ---------- practice ----------
function pickPracticeTemplate(u, f) {
  let pool = bank.TEMPLATES.filter((t) => (!f.domain || t.domain === f.domain) && (!f.topic || t.topic === f.topic) && (!f.level || t.level === f.level) && (!f.tid || t.id === f.tid));
  if (f.weak && !f.topic && !f.tid) {
    // weak areas: topics with the lowest accuracy (unseen topics count as 50%)
    const score = (t) => { const s = u.stats[t.domain + '|' + t.topic]; return s && s.n ? (s.c + 1) / (s.n + 2) : 0.5; };
    const ranked = [...new Set(pool.map((t) => t.domain + '|' + t.topic))].map((k) => ({ k, v: score(pool.find((t) => t.domain + '|' + t.topic === k)) })).sort((a, b) => a.v - b.v);
    const worst = new Set(ranked.slice(0, 4).map((x) => x.k));
    pool = pool.filter((t) => worst.has(t.domain + '|' + t.topic));
  }
  if (!pool.length) return null;
  return pool[crypto.randomInt(pool.length)];
}

function weakTopics(u) {
  const out = [];
  for (const [d, topics] of Object.entries(bank.TOPICS)) for (const t of topics) { const s = u.stats[d + '|' + t] || { n: 0, c: 0 }; out.push({ domain: d, domainName: bank.DOMAINS[d], topic: t, n: s.n, c: s.c }); }
  return out;
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) return send(res, 200, INDEX);
  if (p === '/health') return send(res, 200, { ok: true, store: store.kind });
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (!p.startsWith('/api/')) return send(res, 404, '<h1>Not found</h1>');
  if (limited(req)) return fail(res, 429, 'Too many requests. Please wait a minute.');

  if (p === '/api/config') return send(res, 200, { appName: 'SAT math mock', googleClientId: CLIENT_ID, testMode: TEST_MODE, desmosKey: DESMOS_KEY, moduleSeconds: MODULE_SECONDS });

  if (req.method === 'POST' && p === '/api/auth/google') {
    if (TEST_MODE) return fail(res, 400, 'Google sign-in is not set up yet');
    const body = await readBody(req);
    let prof; try { prof = await verifyGoogleIdToken(body.credential, CLIENT_ID); } catch (e) { return fail(res, 401, 'Google sign-in failed: ' + e.message); }
    const uid = 'g' + prof.sub;
    let u = await getUser(uid);
    if (!u) u = blankUser({ uid, name: prof.name, email: prof.email, picture: prof.picture });
    else { u.name = prof.name; u.picture = prof.picture; u.email = prof.email; }
    await saveUser(u);
    setSession(req, res, { uid });
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/auth/test') {
    if (!TEST_MODE) return fail(res, 403, 'Test sign-in is off');
    const body = await readBody(req);
    const name = String(body.name || 'Test student').replace(/[<>]/g, '').slice(0, 40) || 'Test student';
    const uid = 't' + crypto.createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 16);
    let u = await getUser(uid); if (!u) { u = blankUser({ uid, name }); await saveUser(u); }
    setSession(req, res, { uid });
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/auth/logout') {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return send(res, 200, { ok: true });
  }

  // everything below needs a signed-in student
  const sess = readSession(cookies(req)[COOKIE], SECRET);
  const u = sess && (await getUser(sess.uid));
  if (!u) return fail(res, 401, 'Please sign in');

  if (p === '/api/me') {
    const best = u.history.reduce((m, h) => Math.max(m, h.score), 0);
    return send(res, 200, { name: u.name, email: u.email, picture: u.picture, active: u.active, mocks: u.history.length, best, last: u.history[0] || null,
      practiced: u.practiced || 0, mistakes: u.mistakes.length, topics: weakTopics(u), domains: bank.DOMAINS, levels: bank.LEVELS, bands: bank.BANDS });
  }

  // ---- mock exam ----
  if (req.method === 'POST' && p === '/api/mock/start') {
    if (u.active) { const old = await store.get(mockKey(u.active)); if (old && !old.done) return send(res, 200, moduleView(old)); }
    const mock = await startMock(u);
    return send(res, 200, moduleView(mock));
  }
  if (req.method === 'GET' && p === '/api/mock/active') {
    if (!u.active) return send(res, 200, { active: null });
    const mock = await store.get(mockKey(u.active));
    if (!mock || mock.done) return send(res, 200, { active: null });
    return send(res, 200, Object.assign({ active: true }, moduleView(mock)));
  }
  if (req.method === 'POST' && p === '/api/mock/abandon') {
    if (u.active) { await store.del(mockKey(u.active)); u.active = null; await saveUser(u); }
    return send(res, 200, { ok: true });
  }
  let m;
  if (req.method === 'POST' && (m = /^\/api\/mock\/([\w-]+)\/submit$/.exec(p))) {
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid) return fail(res, 404, 'Mock not found');
    if (mock.done) return send(res, 200, { finished: true, result: resultView(mock) });
    const body = await readBody(req);
    if (Number(body.stage) !== mock.stage) return fail(res, 409, 'This module was already submitted');
    if (mock.stage === 1) {
      mock.a1 = cleanAnswers(body.answers, mock.m1.length);
      const qs = mock.m1.map((r) => bank.fromRef(r));
      const items = qs.map((q, i) => ({ level: q.level, correct: bank.isCorrect(q, mock.a1[i]) }));
      mock.route = bank.routeFromModule1(items);
      const avoid = new Set(mock.m1.map((r) => r.t));
      mock.m2 = bank.buildModule((mock.seed ^ 0x9e3779b9) >>> 0, mock.route, avoid).map((q) => q.ref);
      mock.stage = 2; mock.start2 = Date.now();
      await store.set(mockKey(mock.id), mock);
      return send(res, 200, moduleView(mock));
    }
    // module 2: finish
    mock.a2 = cleanAnswers(body.answers, mock.m2.length);
    const q1 = mock.m1.map((r) => bank.fromRef(r)), q2 = mock.m2.map((r) => bank.fromRef(r));
    const items = q1.map((q, i) => ({ q, a: mock.a1[i] })).concat(q2.map((q, i) => ({ q, a: mock.a2[i] })));
    const scored = items.map((x) => ({ level: x.q.level, correct: bank.isCorrect(x.q, x.a) }));
    mock.score = bank.scaledScore(scored, mock.route);
    mock.done = Date.now();
    await store.set(mockKey(mock.id), mock);
    // update the student's record
    items.forEach((x, i) => { addStat(u, x.q, scored[i].correct); if (!scored[i].correct) addMistake(u, x.q, x.a, 'mock'); });
    const rv = resultView(mock);
    const domShort = {}; for (const [d, v] of Object.entries(rv.domains)) domShort[d] = [v.c, v.n];
    u.history.unshift({ id: mock.id, at: mock.done, score: mock.score, correct: rv.correct, total: rv.total, route: mock.route, dom: domShort });
    if (u.history.length > MAX_HISTORY) u.history.length = MAX_HISTORY;
    u.active = null; await saveUser(u);
    return send(res, 200, { finished: true, result: rv });
  }
  if (req.method === 'GET' && (m = /^\/api\/mock\/([\w-]+)\/result$/.exec(p))) {
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid || !mock.done) return fail(res, 404, 'Result not found');
    return send(res, 200, resultView(mock));
  }
  if (p === '/api/history') return send(res, 200, { history: u.history });

  // ---- practice ----
  if (req.method === 'POST' && p === '/api/practice/next') {
    const f = await readBody(req);
    const t = pickPracticeTemplate(u, { domain: f.domain, topic: f.topic, level: f.level, tid: f.tid, weak: !!f.weak });
    if (!t) return fail(res, 404, 'No questions match that choice');
    const seed = randSeed();
    const spr = crypto.randomInt(4) === 0 && !!bank.make(t.id, seed, { spr: true, strict: true });
    const q = bank.fromRef({ t: t.id, s: seed, p: spr ? 1 : 0 });
    return send(res, 200, { token: signTok(q.ref), question: Object.assign(publicQ(q), { domainName: bank.DOMAINS[q.domain], topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], band: bank.BANDS[q.level] }) });
  }
  if (req.method === 'POST' && p === '/api/practice/check') {
    const body = await readBody(req);
    const ref = readTok(body.token); if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'Bad question');
    const q = bank.fromRef(ref);
    const resp = body.answer == null ? null : String(body.answer).slice(0, 12);
    const rv = reviewQ(q, resp);
    if (!body.retry) { addStat(u, q, rv.correct); u.practiced = (u.practiced || 0) + 1; }
    if (!rv.correct && !body.retry) addMistake(u, q, resp, 'practice');
    if (rv.correct && body.mistakeId) u.mistakes = u.mistakes.filter((x) => x.id !== body.mistakeId);
    await saveUser(u);
    return send(res, 200, rv);
  }

  // ---- mistake notebook ----
  if (req.method === 'GET' && p === '/api/mistakes') {
    return send(res, 200, { mistakes: u.mistakes.map((x) => Object.assign(reviewQ(bank.fromRef(x.ref), x.resp), { mid: x.id, at: x.at, from: x.from, token: signTok(x.ref) })) });
  }
  if (req.method === 'POST' && p === '/api/mistakes/remove') {
    const body = await readBody(req);
    u.mistakes = u.mistakes.filter((x) => x.id !== body.id); await saveUser(u);
    return send(res, 200, { ok: true });
  }

  return fail(res, 404, 'Not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) fail(res, 500, 'Something went wrong. Please try again.'); else res.end(); });
});
if (require.main === module) {
  server.listen(PORT, () => console.log(`SAT math mock on port ${PORT} (${TEST_MODE ? 'TEST sign-in, no Google Client ID yet' : 'Google sign-in'}; data: ${store.kind})`));
  const stop = () => { try { store.flush(); } catch (e) {} process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { server, store };
