/* SAT math mock: web server (Node 20+, no extra packages).
   Environment variables (set them on Render):
     UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   keep students' accounts and scores in Upstash Redis
                        (without them data goes to a file, which Render's free plan wipes on every restart)
     SESSION_SECRET     optional: any long random text; if missing, one is made once and kept in the store
     ADMIN_TG_IDS       optional: your Telegram ID (send /myid to the bot), so /stats in the bot shows you the owner stats; several IDs = comma-separated
     TELEGRAM_BOT_TOKEN optional: the token BotFather gives you, to turn on the Telegram bot (question of the day, exam reminders)
     ADMIN_KEY          your private key for the owner's stats page at /admin (no key set = the page stays closed)
     DESMOS_KEY         optional: your own Desmos API key (a public demo key is used otherwise)
     PORT               set by Render automatically */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bank = require('./bank.js');
const { makeStore } = require('./store.js');
const { hashPassword, checkPassword, signSession, readSession } = require('./auth.js');
const tgLib = require('./tg.js');

const env = process.env;
const PORT = Number(env.PORT) || 3000;
let SECRET = env.SESSION_SECRET || null; // set in init()
const DESMOS_KEY = env.DESMOS_KEY || env.DESMOS_API_KEY || 'dcb31709b452b1cf9dc26972add0fda6'; // Desmos public demo key
const store = makeStore(env);
const MODULE_SECONDS = 35 * 60;
const COOKIE = 'satm';
const MAX_HISTORY = 100, MAX_MISTAKES = 300;

const INDEX = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
// files that let phones install the app (home-screen icon, offline start)
const STATIC = {};
for (const [name, type] of [['manifest.webmanifest', 'application/manifest+json'], ['admin.webmanifest', 'application/manifest+json'], ['sw.js', 'text/javascript; charset=utf-8'], ['icon-192.png', 'image/png'],
  ['icon-512.png', 'image/png'], ['icon-maskable-512.png', 'image/png'], ['apple-touch-icon.png', 'image/png']]) {
  try { STATIC['/' + name] = { type, body: fs.readFileSync(path.join(__dirname, name)) }; } catch (e) { console.warn('Missing file: ' + name); }
}
const SESSION_DAYS = 180;
const ADMIN_HTML = (() => { try { return fs.readFileSync(path.join(__dirname, 'admin.html'), 'utf8'); } catch (e) { return '<h1>admin.html is missing</h1>'; } })();
const TZ_SHIFT = 5 * 3600e3; // days on the stats page follow Tashkent time (UTC+5)
const dayOf = (t) => new Date(t + TZ_SHIFT).toISOString().slice(0, 10);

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
  const v = signSession(Object.assign({}, data, { exp: Date.now() + SESSION_DAYS * 864e5 }), SECRET);
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(v)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
const newId = () => crypto.randomBytes(9).toString('base64url');
const randSeed = () => crypto.randomBytes(4).readUInt32LE(0);
const signTok = (o) => { const b = Buffer.from(JSON.stringify(o)).toString('base64url'); return b + '.' + crypto.createHmac('sha256', SECRET).update('p' + b).digest('base64url').slice(0, 22); };
const readTok = (t) => { const [b, m] = String(t || '').split('.'); if (!b || !m) return null; const w = crypto.createHmac('sha256', SECRET).update('p' + b).digest('base64url').slice(0, 22); if (w !== m) return null; try { return JSON.parse(Buffer.from(b, 'base64url').toString('utf8')); } catch (e) { return null; } };

// simple per-IP limit so nobody floods the server
const hits = new Map();
function limited(req, max = 240, map = hits) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(); let h = map.get(ip);
  if (!h || now - h.t > 60e3) { h = { t: now, n: 0 }; map.set(ip, h); }
  h.n++; if (map.size > 5000) map.clear();
  return h.n > max;
}

// stricter limit for sign-in tries (per IP)
const authHits = new Map();
function authLimited(req) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(); let h = authHits.get(ip);
  if (!h || now - h.t > 10 * 60e3) { h = { t: now, n: 0 }; authHits.set(ip, h); }
  h.n++; if (authHits.size > 5000) authHits.clear();
  return h.n > 30;
}

// ---------- users ----------
const userKey = (uid) => 'user:' + uid;
const loginKey = (name) => 'login:' + name;
async function getUser(uid) { return await store.get(userKey(uid)); }
async function saveUser(u) { await store.set(userKey(u.uid), u); }
function blankUser(p) { return { uid: p.uid, name: p.name, username: p.username, pass: p.pass, created: Date.now(), stats: {}, history: [], mistakes: [], active: null, practiced: 0 }; }
// a timestamp each time the student studies (at most one per 20 minutes), for streaks and weekly counts
function addActivity(u) {
  const now = Date.now(); u.act = u.act || [];
  if (!u.act.length || now - u.act[u.act.length - 1] > 20 * 60e3) { u.act.push(now); if (u.act.length > 400) u.act.splice(0, u.act.length - 400); }
}
function cleanGoal(g) {
  if (!g) return null;
  const target = Math.round(Number(g.target) / 10) * 10;
  if (!(target >= 200 && target <= 800)) return null;
  const d = String(g.examDate || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || isNaN(Date.parse(d + 'T00:00:00Z'))) return null;
  const t = Date.parse(d + 'T00:00:00Z');
  if (t < Date.now() - 400 * 864e5 || t > Date.now() + 3 * 365 * 864e5) return null;
  return { target, examDate: d, set: Date.now() };
}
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
  await ensureMem(u);
  const m1 = bank.buildModule(seed, 'm1', memOpts(u));
  remember(u, m1);
  const mock = { id: newId(), uid: u.uid, seed, created: Date.now(), stage: 1, route: null,
    m1: m1.map((q) => q.ref), a1: [], m2: null, a2: [], start1: Date.now(), start2: null, used1: 0, used2: 0, prog1: null, prog2: null, done: null };
  await store.set(mockKey(mock.id), mock);
  u.active = mock.id; await saveUser(u);
  return mock;
}
function moduleView(mock) {
  const n = mock.stage;
  const refs = n === 1 ? mock.m1 : mock.m2;
  return { id: mock.id, stage: n, route: mock.route, questions: refs.map((r) => publicQ(bank.fromRef(r))),
    secondsLeft: secondsLeft(mock), totalSeconds: MODULE_SECONDS, progress: mock['prog' + n] || null };
}
// time used so far in the current module; the clock only runs while the student has the exam open
function secondsLeft(mock) {
  const n = mock.stage, used = mock['used' + n];
  if (typeof used === 'number') return Math.max(0, MODULE_SECONDS - used);
  const started = n === 1 ? mock.start1 : mock.start2; // mocks started before this update
  return Math.max(0, MODULE_SECONDS - Math.floor((Date.now() - started) / 1000));
}
function activeSummary(mock) {
  const p = mock['prog' + mock.stage];
  const n = (mock.stage === 1 ? mock.m1 : mock.m2).length;
  return { id: mock.id, stage: mock.stage, cur: p ? p.cur : 0, answered: p ? p.ans.filter((a) => a != null).length : 0, total: n, secondsLeft: secondsLeft(mock) };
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

// ---------- practice certificates (a full mock scored 500 or more) ----------
const CERT_MIN = 500;
const verifyHits = new Map(); // certificate checks per IP, counted apart from the app's own requests
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, easy to read aloud
function certCode(mockId) {
  const h = crypto.createHmac('sha256', SECRET).update('cert:' + mockId).digest();
  let out = ''; for (let i = 0; i < 8; i++) out += B32[h[i] % 32];
  return out.slice(0, 4) + '-' + out.slice(4);
}
const certKey = (code) => 'cert:' + code;
async function withCert(u, mock, rv) {
  if (!mock.done || !(mock.score >= CERT_MIN)) return rv;
  const code = certCode(mock.id);
  try {
    if (!(await store.get(certKey(code)))) await store.set(certKey(code), { n: u.name || u.username || 'Student', u: u.username || '', s: mock.score, d: mock.done });
  } catch (e) { console.warn('certificate', e.message); }
  rv.cert = { code, name: u.name || u.username || 'Student', min: CERT_MIN };
  return rv;
}
const escHtml = (t) => String(t).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function verifyPage(code, cert) {
  const date = cert ? new Date(cert.d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Tashkent' }) : '';
  const body = cert
    ? `<div class="ok">Valid certificate</div><h1>${escHtml(cert.n)}</h1><p class="sc"><b>${cert.s}</b> / 800</p>
       <p>scored on a full-length digital SAT Math mock exam on <b>${escHtml(date)}</b>${cert.u ? ` (username ${escHtml(cert.u)})` : ''}.</p>
       <p class="code">Certificate ${escHtml(code)}</p>`
    : (code ? `<div class="bad">Not found</div><h1>We couldn't find certificate ${escHtml(code)}</h1><p>Check the code on the certificate and try again.</p>`
      : `<h1>Check a certificate</h1><p>Type the code printed at the bottom of the certificate.</p>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Certificate check · SAT math mock</title><link rel="icon" href="/icon-192.png">
<style>body{margin:0;font:16px/1.5 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:#0c2152;color:#14213d;min-height:100vh;display:grid;place-items:center;padding:20px;box-sizing:border-box}
.c{background:#fff;border-radius:16px;max-width:460px;width:100%;padding:28px;box-shadow:0 20px 60px rgba(0,0,0,.35);text-align:center}
h1{font-size:24px;margin:10px 0 6px}.sc{font-size:22px;margin:4px 0}.sc b{font-size:40px;color:#14306e}.code{color:#5b6b88;font-size:14px;letter-spacing:.06em}
.ok,.bad{display:inline-block;font-weight:700;font-size:13px;padding:4px 12px;border-radius:99px}.ok{background:#e3f5ea;color:#17703f}.bad{background:#fde8e8;color:#a52a2a}
form{display:flex;gap:8px;margin-top:16px}input{flex:1;font:inherit;padding:10px 12px;border:1px solid #cfd8e8;border-radius:8px;text-transform:uppercase}
button,a.b{font:inherit;font-weight:600;background:#14306e;color:#fff;border:0;border-radius:8px;padding:10px 14px;text-decoration:none;cursor:pointer}
.n{color:#5b6b88;font-size:13px;margin-top:18px}</style></head><body><div class="c">${body}
<form action="/verify" method="get"><input name="code" placeholder="ABCD-EFGH" maxlength="9" aria-label="Certificate code" value="${cert ? '' : escHtml(code || '')}"><button>Check</button></form>
<p class="n">A practice certificate from SAT math mock. It is not an official College Board or SAT score.</p>
<p style="margin:14px 0 0"><a class="b" href="/">Try a free SAT Math mock</a></p></div></body></html>`;
}

// ---------- what each student has already seen (so questions don't repeat) ----------
const MEM_MAX = 1500; // fingerprints kept per student (about 30 mocks' worth)
function memOpts(u, avoid) { const m = u.mem || {}; return { recent: m.t || {}, seen: new Set(m.h || []), avoid: avoid || new Set() }; }
function remember(u, qs) {
  const m = u.mem || (u.mem = { n: 0, t: {}, h: [] });
  const have = new Set(m.h);
  for (const q of qs) { m.n++; m.t[q.ref.t] = m.n; const f = bank.fingerprint(q); if (!have.has(f)) { have.add(f); m.h.push(f); } }
  if (m.h.length > MEM_MAX) m.h.splice(0, m.h.length - MEM_MAX);
}
// students who joined before this update: learn what they saw from their last mocks
async function ensureMem(u) {
  if (u.mem) return;
  u.mem = { n: 0, t: {}, h: [] };
  const ids = (u.history || []).slice(0, 6).map((h) => h.id).reverse();
  for (const id of ids) { const mk = await store.get(mockKey(id)); if (mk) remember(u, mk.m1.concat(mk.m2 || []).map((r) => bank.fromRef(r))); }
}

// ---------- Daily 5 and streaks ----------
const DAILY_LEVELS = ['E', 'M', 'M', 'H', 'M'];
const prevDay = (d) => new Date(Date.parse(d + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
function dailyStreak(u) {
  const d = u.dstreak || { last: null, count: 0, best: 0, days: 0 }, today = dayOf(Date.now());
  const alive = d.last === today || d.last === prevDay(today);
  return { current: alive ? d.count : 0, best: d.best || 0, days: d.days || 0, doneToday: d.last === today };
}
async function dailySet(u) {
  const today = dayOf(Date.now());
  if (u.daily && u.daily.day === today) return u.daily;
  await ensureMem(u);
  // one question from each content area, plus one from the student's weakest topic
  const weak = (pickPracticeTemplate(u, { weak: true }) || []);
  const pools = [['alg'], ['adv'], ['psda'], ['geo'], null];
  const qs = []; const used = new Set();
  pools.forEach((doms, i) => {
    const lv = DAILY_LEVELS[i];
    let pool = doms ? bank.TEMPLATES.filter((t) => doms.includes(t.domain) && t.level === lv) : weak.filter((t) => t.level === lv);
    pool = pool.filter((t) => !used.has(t.id));
    if (!pool.length) pool = bank.TEMPLATES.filter((t) => !used.has(t.id) && (!doms || doms.includes(t.domain)));
    const q = bank.pickFresh(randSeed(), pool, memOpts(u), i === 2);
    used.add(q.ref.t); qs.push(q);
  });
  remember(u, qs);
  u.daily = { day: today, refs: qs.map((q) => q.ref), ans: [null, null, null, null, null], ok: [null, null, null, null, null] };
  return u.daily;
}
function dailyView(u) {
  const d = u.daily;
  return { day: d.day, streak: dailyStreak(u), done: d.ok.every((x) => x !== null), right: d.ok.filter((x) => x).length,
    questions: d.refs.map((r, i) => {
      const q = bank.fromRef(r);
      if (d.ok[i] !== null) return Object.assign(reviewQ(q, d.ans[i]), { answered: true, ref: undefined });
      return Object.assign(publicQ(q), { answered: false, topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], domainName: bank.DOMAINS[q.domain] });
    }) };
}

// ---------- weekly leaderboard (Monday to Sunday, Tashkent time) ----------
function weekOf(t) { const d = new Date(t + TZ_SHIFT); const dow = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow)).toISOString().slice(0, 10); }
const lbKey = (w) => 'lb:' + w;
async function lbAdd(u, score, at) {
  if (u.lbHide) return;
  const k = lbKey(weekOf(at)); const b = (await store.get(k)) || {};
  const cur = b[u.uid];
  if (!cur || score > cur.s) { b[u.uid] = { n: u.username || u.name, s: score, at }; await store.set(k, b, 40 * 864e5); }
}
async function lbRemove(u) { const k = lbKey(weekOf(Date.now())); const b = await store.get(k); if (b && b[u.uid]) { delete b[u.uid]; await store.set(k, b, 40 * 864e5); } }
async function leaderboard(u) {
  const week = weekOf(Date.now()); const b = (await store.get(lbKey(week))) || {};
  const rows = Object.entries(b).map(([uid, v]) => ({ uid, name: v.n, score: v.s, at: v.at })).sort((a, c) => c.score - a.score || a.at - c.at);
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.score !== prev) { rank = i + 1; prev = r.score; } r.rank = rank; });
  const mine = rows.find((r) => r.uid === u.uid);
  const end = new Date(Date.parse(week + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10);
  return { week, end, count: rows.length, hidden: !!u.lbHide,
    top: rows.slice(0, 20).map((r) => ({ rank: r.rank, name: r.name, score: r.score, me: r.uid === u.uid })),
    me: mine ? { rank: mine.rank, score: mine.score } : null };
}

// ---------- Telegram bot ----------
const PUBLIC_URL = String(env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
let BOT = null, TEXT_OK = null;
function countdownText(u, short) {
  const lines = [];
  const g = u.goal; const best = (u.history || []).reduce((m, h) => Math.max(m, h.score), 0);
  if (g) {
    const days = Math.round((Date.parse(g.examDate + 'T00:00:00Z') - Date.parse(dayOf(Date.now()) + 'T00:00:00Z')) / 864e5);
    if (days > 1) lines.push(`<b>${days} days</b> to your SAT.`); else if (days === 1) lines.push('<b>Your SAT is tomorrow.</b> Rest well and trust your practice.'); else if (days === 0) lines.push('<b>Today is your SAT.</b> Good luck!');
    lines.push(best ? `Target ${g.target}, best mock so far ${best}` + (best >= g.target ? '. You\'ve reached it, now make it steady.' : `, ${g.target - best} points to go.`) : `Target ${g.target}. Take a full mock to see where you stand.`);
  } else lines.push(best ? `Best mock so far: ${best}. Set a target and test date in the app to see your countdown.` : 'Set a target score and test date in the app to see your countdown.');
  const ds = dailyStreak(u);
  if (!short || ds.current) lines.push(ds.current ? `Daily 5 streak: ${ds.current} day${ds.current === 1 ? '' : 's'}${ds.doneToday ? '' : '. Keep it going today.'}` : 'Do today\'s Daily 5 in the app to start a streak.');
  return lines.join('\n');
}
async function botQuestion(u) {
  await ensureMem(u);
  // only question types that read well as plain text (no picture or table)
  if (!TEXT_OK) TEXT_OK = bank.TEMPLATES.filter((t) => [1, 2, 3, 4, 5].filter((s) => tgLib.textQuestion(bank.fromRef({ t: t.id, s, p: 0 }))).length >= 3);
  let pool = TEXT_OK.slice();
  for (let k = 0; k < 12 && pool.length; k++) {
    const q = bank.pickFresh(randSeed(), pool, memOpts(u), false);
    if (q && tgLib.textQuestion(q)) { remember(u, [q]); return q; }
    pool = pool.filter((t) => !q || t.id !== q.ref.t);
  }
  return null;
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
  return pool;
}

function weakTopics(u) {
  const out = [];
  for (const [d, topics] of Object.entries(bank.TOPICS)) for (const t of topics) { const s = u.stats[d + '|' + t] || { n: 0, c: 0 }; out.push({ domain: d, domainName: bank.DOMAINS[d], topic: t, n: s.n, c: s.c }); }
  return out;
}

// ---------- owner's stats ----------
function sameKey(a, b) {
  const h = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
let STATS_CACHE = null;
const adminFails = new Map(); // wrong owner keys per address (right keys are never limited, so the page can refresh itself)
async function ownerStats(fresh) {
  if (!fresh && STATS_CACHE && Date.now() - STATS_CACHE.at < 15e3) return STATS_CACHE.data;
  const keys = await store.keys('user:');
  const users = (await store.getMany(keys)).filter(Boolean);
  const now = Date.now(), today = dayOf(now);
  const days = Array.from({ length: 7 }, (_, i) => dayOf(now - (6 - i) * 864e5));
  const daySet = new Set(days);
  const perDay = {}; for (const d of days) perDay[d] = { day: d, signups: 0, active: 0, finished: 0, started: 0 };
  let daily1 = 0, tgLinked = 0, finished = 0, scoreSum = 0, best = 0, inProgress = 0, withGoal = 0, practiced = 0, active1 = 0, active7 = 0, active30 = 0, new7 = 0;
  for (const u of users) {
    const times = (u.act || []).concat(u.seen ? [u.seen] : [], u.created ? [u.created] : []);
    const last = times.length ? Math.max(...times) : 0;
    if (dayOf(last) === today) active1++;
    if (now - last < 7 * 864e5) active7++;
    if (now - last < 30 * 864e5) active30++;
    if (u.created && now - u.created < 7 * 864e5) new7++;
    if (u.created && daySet.has(dayOf(u.created))) perDay[dayOf(u.created)].signups++;
    const seenDays = new Set(times.map(dayOf).filter((d) => daySet.has(d)));
    for (const d of seenDays) perDay[d].active++;
    for (const h of u.history || []) {
      finished++; scoreSum += h.score; best = Math.max(best, h.score);
      if (daySet.has(dayOf(h.at))) perDay[dayOf(h.at)].finished++;
    }
    if (u.active) inProgress++;
    if (u.goal) withGoal++;
    if (u.dstreak && u.dstreak.last === today) daily1++;
    if (u.tg && u.tg.chat) tgLinked++;
    practiced += u.practiced || 0;
  }
  const startedDays = await Promise.all(days.map((d) => store.get('count:started:' + d)));
  days.forEach((d, i) => { perDay[d].started = Number(startedDays[i]) || 0; });
  const recent = users.slice().sort((a, b) => (b.created || 0) - (a.created || 0)).slice(0, 15).map((u) => {
    const times = (u.act || []).concat(u.seen ? [u.seen] : [], u.created ? [u.created] : []);
    return { username: u.username || '', name: u.name || '', joined: u.created || null, lastSeen: times.length ? Math.max(...times) : null,
      mocks: (u.history || []).length, best: (u.history || []).reduce((m, h) => Math.max(m, h.score), 0) || null, target: u.goal ? u.goal.target : null };
  });
  const data = { at: now, today, students: users.length, newToday: perDay[today].signups, new7, active1, active7, active30,
    mocksFinished: finished, mocksStarted: Number(await store.get('count:started')) || 0, inProgress, avgScore: finished ? Math.round(scoreSum / finished / 10) * 10 : null, bestScore: best || null,
    withGoal, practiced, daily1, tgLinked, days: days.map((d) => perDay[d]), recent, store: store.kind };
  STATS_CACHE = { at: now, data };
  return data;
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (req.method === 'GET' && (p === '/' || p === '/index.html')) return send(res, 200, INDEX);
  if (p === '/health') return send(res, 200, { ok: true, store: store.kind });
  if (p === '/favicon.ico') { res.writeHead(301, { Location: '/icon-192.png' }); return res.end(); }
  if (req.method === 'GET' && STATIC[p]) {
    const f = STATIC[p];
    res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': p === '/sw.js' ? 'no-cache' : 'public, max-age=86400' });
    return res.end(f.body);
  }
  if (req.method === 'POST' && p === '/tg/hook') {
    if (!BOT || req.headers['x-telegram-bot-api-secret-token'] !== BOT.hookSecret) return send(res, 403, { ok: false });
    const upd = await readBody(req); send(res, 200, { ok: true }); // answer Telegram at once, then do the work
    return BOT.handle(upd);
  }
  if (req.method === 'GET' && (p === '/admin' || p === '/admin/')) return send(res, 200, ADMIN_HTML, { 'X-Robots-Tag': 'noindex, nofollow' });
  if (req.method === 'GET' && (p === '/verify' || p.startsWith('/verify/'))) {
    const raw = (p.startsWith('/verify/') ? decodeURIComponent(p.slice(8)) : (url.searchParams.get('code') || '')).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const code = raw.length === 8 ? raw.slice(0, 4) + '-' + raw.slice(4) : '';
    if (raw && !code) return send(res, 200, verifyPage(raw.slice(0, 12), null), { 'X-Robots-Tag': 'noindex' });
    if (code && limited(req, 60, verifyHits)) return send(res, 429, '<h1>Too many checks. Please wait a minute.</h1>');
    const cert = code ? await store.get(certKey(code)) : null;
    return send(res, 200, verifyPage(code, cert), { 'X-Robots-Tag': 'noindex' });
  }
  if (!p.startsWith('/api/')) return send(res, 404, '<h1>Not found</h1>');
  if (limited(req)) return fail(res, 429, 'Too many requests. Please wait a minute.');

  // ---- owner's stats page (needs ADMIN_KEY) ----
  if (req.method === 'POST' && p === '/api/admin/stats') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'The stats page is not set up yet. Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await ownerStats(url.searchParams.get('fresh') === '1'));
  }

  if (p === '/api/config') return send(res, 200, { appName: 'SAT math mock', desmosKey: DESMOS_KEY, moduleSeconds: MODULE_SECONDS });

  if (req.method === 'POST' && (p === '/api/auth/signup' || p === '/api/auth/login')) {
    if (authLimited(req)) return fail(res, 429, 'Too many tries. Please wait a few minutes.');
    const body = await readBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (p === '/api/auth/signup') {
      const name = String(body.name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!name) return fail(res, 400, 'Please type your name.');
      if (!/^[a-z0-9_.]{3,24}$/.test(username)) return fail(res, 400, 'Username: 3 to 24 letters, numbers, dots or underscores, no spaces.');
      if (password.length < 6 || password.length > 100) return fail(res, 400, 'Password: at least 6 characters.');
      const uid = 'u' + crypto.randomBytes(8).toString('hex');
      if (!(await store.add(loginKey(username), uid))) return fail(res, 409, 'That username is taken. Please pick another one.');
      const u = blankUser({ uid, name, username, pass: await hashPassword(password) });
      await saveUser(u);
      setSession(req, res, { uid });
      return send(res, 200, { ok: true });
    }
    const uid = await store.get(loginKey(username));
    const u = uid && (await getUser(uid));
    const ok = await checkPassword(password, u ? u.pass : { salt: 'AAAAAAAAAAAAAAAAAAAAAA==', hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
    if (!u || !ok) return fail(res, 401, 'Wrong username or password.');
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
    // keep the student signed in: renew the cookie when it is more than a day old
    if (!sess.exp || sess.exp - Date.now() < (SESSION_DAYS - 1) * 864e5) setSession(req, res, { uid: u.uid });
    // when the student last opened the app (saved at most every 30 minutes), for the owner's stats page
    if (!u.seen || Date.now() - u.seen > 30 * 60e3) { u.seen = Date.now(); await saveUser(u); }
    const best = u.history.reduce((m, h) => Math.max(m, h.score), 0);
    let active = null;
    if (u.active) { const mk = await store.get(mockKey(u.active)); if (mk && !mk.done) active = activeSummary(mk); else { u.active = null; await saveUser(u); } }
    return send(res, 200, { name: u.name, username: u.username || '', active: u.active, activeInfo: active, mocks: u.history.length, best, last: u.history[0] || null,
      first: u.history.length ? u.history[u.history.length - 1].score : null, recent: u.history.slice(0, 5).map((h) => ({ score: h.score, at: h.at })),
      goal: u.goal || null, act: (u.act || []).slice(-120), joined: u.created, daily: dailyStreak(u), lbHide: !!u.lbHide,
      telegram: { bot: BOT && BOT.username ? BOT.username : null, linked: !!(u.tg && u.tg.chat), on: !!(u.tg && u.tg.on) },
      practiced: u.practiced || 0, mistakes: u.mistakes.length, topics: weakTopics(u), domains: bank.DOMAINS, levels: bank.LEVELS, bands: bank.BANDS });
  }
  if (req.method === 'POST' && p === '/api/goal') {
    const body = await readBody(req);
    if (body.clear) { u.goal = null; await saveUser(u); return send(res, 200, { ok: true, goal: null }); }
    const g = cleanGoal(body);
    if (!g) return fail(res, 400, 'Please choose a target score from 200 to 800 and a test date.');
    u.goal = g; await saveUser(u);
    return send(res, 200, { ok: true, goal: g });
  }

  if (req.method === 'POST' && p === '/api/auth/password') {
    if (authLimited(req)) return fail(res, 429, 'Too many tries. Please wait a few minutes.');
    const body = await readBody(req);
    if (!(await checkPassword(String(body.old || ''), u.pass))) return fail(res, 401, 'Your current password is not right.');
    const pw = String(body.password || '');
    if (pw.length < 6 || pw.length > 100) return fail(res, 400, 'Password: at least 6 characters.');
    u.pass = await hashPassword(pw); await saveUser(u);
    return send(res, 200, { ok: true });
  }

  // ---- mock exam ----
  if (req.method === 'POST' && p === '/api/mock/start') {
    if (u.active) { const old = await store.get(mockKey(u.active)); if (old && !old.done) return send(res, 200, moduleView(old)); }
    const mock = await startMock(u);
    try { await store.incr('count:started'); await store.incr('count:started:' + dayOf(Date.now())); } catch (e) { console.warn('count failed', e.message); }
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
    if (mock.done) return send(res, 200, { finished: true, result: await withCert(u, mock, resultView(mock)) });
    const body = await readBody(req);
    if (Number(body.stage) !== mock.stage) return fail(res, 409, 'This module was already submitted');
    if (mock.stage === 1) {
      mock.a1 = cleanAnswers(body.answers, mock.m1.length);
      const qs = mock.m1.map((r) => bank.fromRef(r));
      const items = qs.map((q, i) => ({ level: q.level, correct: bank.isCorrect(q, mock.a1[i]) }));
      mock.route = bank.routeFromModule1(items);
      const avoid = new Set(mock.m1.map((r) => r.t));
      await ensureMem(u);
      const m2q = bank.buildModule((mock.seed ^ 0x9e3779b9) >>> 0, mock.route, memOpts(u, avoid));
      mock.m2 = m2q.map((q) => q.ref);
      mock.stage = 2; mock.start2 = Date.now(); mock.used2 = 0;
      await store.set(mockKey(mock.id), mock);
      remember(u, m2q); await saveUser(u);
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
    u.active = null; addActivity(u); await saveUser(u);
    try { await lbAdd(u, mock.score, mock.done); } catch (e) { console.warn('leaderboard', e.message); }
    return send(res, 200, { finished: true, result: await withCert(u, mock, rv) });
  }
  if (req.method === 'POST' && (m = /^\/api\/mock\/([\w-]+)\/save$/.exec(p))) {
    // saves answers, marks, crossed-out choices, the current question and the time left, so the student can continue on any device
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid || mock.done) return send(res, 200, { ok: false });
    const body = await readBody(req);
    if (Number(body.stage) !== mock.stage) return send(res, 200, { ok: false });
    const n = (mock.stage === 1 ? mock.m1 : mock.m2).length;
    const left = Math.max(0, Math.min(MODULE_SECONDS, Math.round(Number(body.left))));
    if (Number.isFinite(left)) { const used = MODULE_SECONDS - left; const k = 'used' + mock.stage; mock[k] = Math.max(typeof mock[k] === 'number' ? mock[k] : 0, used); }
    const bools = (a) => Array.from({ length: n }, (_, i) => !!(Array.isArray(a) && a[i]));
    mock['prog' + mock.stage] = { ans: cleanAnswers(body.ans, n), mark: bools(body.mark),
      elim: Array.from({ length: n }, (_, i) => [0, 1, 2, 3].map((k) => !!(Array.isArray(body.elim) && Array.isArray(body.elim[i]) && body.elim[i][k]))),
      cur: Math.max(0, Math.min(n - 1, Math.floor(Number(body.cur)) || 0)), review: !!body.review, at: Date.now() };
    await store.set(mockKey(mock.id), mock);
    if (!u.act || !u.act.length || Date.now() - u.act[u.act.length - 1] > 20 * 60e3) { addActivity(u); await saveUser(u); }
    return send(res, 200, { ok: true, secondsLeft: secondsLeft(mock) });
  }
  if (req.method === 'GET' && (m = /^\/api\/mock\/([\w-]+)\/result$/.exec(p))) {
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid || !mock.done) return fail(res, 404, 'Result not found');
    return send(res, 200, await withCert(u, mock, resultView(mock)));
  }
  if (p === '/api/history') return send(res, 200, { history: u.history });

  // ---- practice ----
  if (req.method === 'POST' && p === '/api/practice/next') {
    const f = await readBody(req);
    const pool = pickPracticeTemplate(u, { domain: f.domain, topic: f.topic, level: f.level, tid: f.tid, weak: !!f.weak });
    if (!pool.length) return fail(res, 404, 'No questions match that choice');
    await ensureMem(u);
    const q = bank.pickFresh(randSeed(), pool, memOpts(u), crypto.randomInt(4) === 0);
    remember(u, [q]); await saveUser(u);
    return send(res, 200, { token: signTok(q.ref), question: Object.assign(publicQ(q), { domainName: bank.DOMAINS[q.domain], topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], band: bank.BANDS[q.level] }) });
  }
  if (req.method === 'POST' && p === '/api/practice/check') {
    const body = await readBody(req);
    const ref = readTok(body.token); if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'Bad question');
    const q = bank.fromRef(ref);
    const resp = body.answer == null ? null : String(body.answer).slice(0, 12);
    const rv = reviewQ(q, resp);
    if (!body.retry) { addStat(u, q, rv.correct); u.practiced = (u.practiced || 0) + 1; }
    addActivity(u);
    if (!rv.correct && !body.retry) addMistake(u, q, resp, 'practice');
    if (rv.correct && body.mistakeId) u.mistakes = u.mistakes.filter((x) => x.id !== body.mistakeId);
    await saveUser(u);
    return send(res, 200, rv);
  }

  // ---- Daily 5 ----
  if (req.method === 'GET' && p === '/api/daily') {
    const before = u.daily && u.daily.day; await dailySet(u); if (u.daily.day !== before) await saveUser(u);
    return send(res, 200, dailyView(u));
  }
  if (req.method === 'POST' && p === '/api/daily/answer') {
    const body = await readBody(req); await dailySet(u);
    const i = Math.floor(Number(body.i)); const d = u.daily;
    if (!(i >= 0 && i < d.refs.length)) return fail(res, 400, 'Bad question');
    if (d.ok[i] === null) {
      const q = bank.fromRef(d.refs[i]); const resp = body.answer == null || body.answer === '' ? null : String(body.answer).slice(0, 12);
      if (resp == null) return fail(res, 400, 'Please choose an answer first.');
      const ok = bank.isCorrect(q, resp); d.ans[i] = resp; d.ok[i] = ok;
      addStat(u, q, ok); u.practiced = (u.practiced || 0) + 1; if (!ok) addMistake(u, q, resp, 'daily'); addActivity(u);
      if (d.ok.every((x) => x !== null)) {
        const st = u.dstreak || { last: null, count: 0, best: 0, days: 0 };
        if (st.last !== d.day) { st.count = st.last === prevDay(d.day) ? st.count + 1 : 1; st.best = Math.max(st.best || 0, st.count); st.days = (st.days || 0) + 1; st.last = d.day; }
        u.dstreak = st;
      }
      await saveUser(u);
    }
    return send(res, 200, dailyView(u));
  }

  // ---- Telegram ----
  if (req.method === 'POST' && p === '/api/telegram/link') {
    if (!BOT || !BOT.username) return fail(res, 503, 'The Telegram bot is not set up yet.');
    const code = crypto.randomBytes(9).toString('base64url');
    await store.set('tglink:' + code, { uid: u.uid, exp: Date.now() + 30 * 60e3 }, 1800);
    return send(res, 200, { url: `https://t.me/${BOT.username}?start=${code}`, bot: BOT.username });
  }
  if (req.method === 'POST' && p === '/api/telegram/unlink') {
    if (u.tg && u.tg.chat) await store.del('tgchat:' + u.tg.chat);
    u.tg = null; await saveUser(u);
    return send(res, 200, { ok: true });
  }

  // ---- weekly leaderboard ----
  if (req.method === 'GET' && p === '/api/leaderboard') return send(res, 200, await leaderboard(u));
  if (req.method === 'POST' && p === '/api/leaderboard/hide') {
    const body = await readBody(req); u.lbHide = !!body.hide; await saveUser(u);
    if (u.lbHide) await lbRemove(u);
    else { const w = weekOf(Date.now()); const best = (u.history || []).filter((h) => weekOf(h.at) === w).sort((a, c) => c.score - a.score)[0]; if (best) await lbAdd(u, best.score, best.at); }
    return send(res, 200, await leaderboard(u));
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

// the session secret: from SESSION_SECRET, or made once and kept in the store so sign-ins survive restarts
async function init() {
  if (SECRET) return;
  await store.add('config:secret', crypto.randomBytes(32).toString('base64url'));
  SECRET = await store.get('config:secret');
}
async function startBot() {
  BOT = tgLib.makeBot({ token: env.TELEGRAM_BOT_TOKEN, store, bank, publicUrl: PUBLIC_URL, secret: SECRET, getUser, saveUser, dayOf, pickQuestion: botQuestion, countdownText,
    ownerStats, adminIds: String(env.ADMIN_TG_IDS || '').split(/[\s,;]+/).filter((x) => /^\d+$/.test(x)) });
  if (!BOT) return;
  await BOT.init();
  setInterval(() => BOT.tick().catch((e) => console.warn('reminders', e.message)), 10 * 60e3).unref();
  setTimeout(() => BOT.tick().catch(() => {}), 30e3).unref();
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) fail(res, 500, 'Something went wrong. Please try again.'); else res.end(); });
});
if (require.main === module) {
  init().then(() => server.listen(PORT, () => {
    startBot().catch((e) => console.warn('bot', e.message));
    console.log(`SAT math mock on port ${PORT} (data: ${store.kind})`);
    if (store.kind === 'file') console.warn('WARNING: no Upstash settings, so accounts and scores are kept in a file that Render wipes on restart.');
  })).catch((e) => { console.error('Could not start:', e); process.exit(1); });
  const stop = () => { try { store.flush(); } catch (e) {} process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { server, store, init, startBot, countdownText, _bot: () => BOT };
