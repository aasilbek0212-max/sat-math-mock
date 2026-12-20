/* SAT math mock: web server (Node 20+, no extra packages).
   Environment variables (set them on Render):
     UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN   keep students' accounts and scores in Upstash Redis
                        (without them data goes to a file, which Render's free plan wipes on every restart)
     SESSION_SECRET     optional: any long random text; if missing, one is made once and kept in the store
     ADMIN_TG_IDS       optional: your Telegram ID (send /myid to the bot), so /stats in the bot shows you the owner stats; several IDs = comma-separated
     TELEGRAM_BOT_TOKEN optional: the token BotFather gives you, to turn on the Telegram bot (question of the day, exam reminders)
     ADMIN_KEY          your private key for the owner's stats page at /admin (no key set = the page stays closed)
     DESMOS_KEY         optional: your own Desmos API key (a public demo key is used otherwise)
     (phone reminders need no setting: the app makes its own push key once and keeps it in the store)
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
const { makePush } = require('./push.js');

const env = process.env;
const PORT = Number(env.PORT) || 3000;
let SECRET = env.SESSION_SECRET || null; // set in init()
const DESMOS_KEY = env.DESMOS_KEY || env.DESMOS_API_KEY || 'dcb31709b452b1cf9dc26972add0fda6'; // Desmos public demo key
const store = makeStore(env);
const PUSH = makePush({ store, env });
const REMIND_AFTER = Math.max(1, Number(env.REMIND_AFTER_MIN) || 60) * 60e3; // remind a student this long after they leave a mock unfinished
const MODULE_SECONDS = 35 * 60;
// tournament: answers saved up to 20 s after the time runs out still count, and a submit up to 60 s late is taken as sent
const TOUR_SAVE_GRACE = 20e3, TOUR_GRACE = 60e3;
const COOKIE = 'satm';
const MAX_HISTORY = 100, MAX_MISTAKES = 300;

const INDEX = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
// a short fingerprint of the app page, so an open app can tell when a newer version has been deployed
const APP_VERSION = require('crypto').createHash('sha256').update(INDEX).digest('hex').slice(0, 12);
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
  s.r = ((s.r || '') + (ok ? '1' : '0')).slice(-10); // the last 10 answers, for mastery levels
}
// topic mastery: 0 not started, 1 started, 2 familiar, 3 proficient, 4 mastered (recent answers count most)
const MASTERY = ['Not started', 'Started', 'Familiar', 'Proficient', 'Mastered'];
function masteryOf(s) {
  if (!s || !s.n) return 0;
  const r = s.r || '';
  const acc = r.length >= 5 ? r.split('').filter((x) => x === '1').length / r.length : s.c / s.n;
  if (s.n >= 10 && r.length >= 10 && acc >= 0.9) return 4;
  if (s.n >= 6 && acc >= 0.7) return 3;
  if (s.n >= 3 && acc >= 0.5) return 2;
  return 1;
}
// ---------- mistake notebook: why it was missed, and spaced review ----------
// A missed question comes back after 2 days, then after 7 days. Right three times in a row, and it leaves the notebook.
const MISTAKE_KINDS = { careless: 'Careless slip', concept: 'Didn\'t know how', timing: 'Ran out of time' };
const SPACED_DAYS = [0, 2, 7];
const DAY_MS = 864e5;
function mistakeDue(m) { return typeof m.due === 'number' ? m.due : m.at || 0; }
function spacedRetry(u, id, correct) {
  const m = u.mistakes.find((x) => x.id === id); if (!m) return null;
  const now = Date.now();
  if (!correct) { m.box = 0; m.due = now + DAY_MS; return { box: 0, back: 1, left: true }; }
  m.box = (m.box || 0) + 1;
  if (m.box >= SPACED_DAYS.length) { u.mistakes = u.mistakes.filter((x) => x.id !== id); u.mastered = (u.mastered || 0) + 1; return { box: m.box, done: true }; }
  m.due = now + SPACED_DAYS[m.box] * DAY_MS;
  return { box: m.box, back: SPACED_DAYS[m.box], left: true };
}
function mistakeCounts(u) {
  const now = Date.now(), kinds = { careless: 0, concept: 0, timing: 0 };
  let due = 0; for (const m of u.mistakes) { if (mistakeDue(m) <= now) due++; if (kinds[m.kind] != null) kinds[m.kind]++; }
  return { due, kinds, mastered: u.mastered || 0 };
}
function addMistake(u, q, resp, from) {
  u.mistakes = u.mistakes.filter((m) => !(m.ref.t === q.ref.t && m.ref.s === q.ref.s));
  u.mistakes.unshift({ id: newId(), ref: q.ref, resp: resp == null ? null : String(resp), from, at: Date.now(), box: 0, due: Date.now() });
  if (u.mistakes.length > MAX_MISTAKES) u.mistakes.length = MAX_MISTAKES;
}

// ---------- SAT math mock Pro ----------
// PRO_LIMITS=on turns on the free limits. Until then every student gets every feature, so nobody is locked out before Pro is on sale.
const PRO_LIMITS = String(env.PRO_LIMITS || '').toLowerCase() === 'on';
const FREE_MOCKS_PER_WEEK = 1;
const WEEK = 7 * 864e5;
const isPro = (u) => !!(u && u.pro && u.pro.until > Date.now());
const hasPro = (u) => !PRO_LIMITS || isPro(u); // may this student use Pro features right now?
function freeMocks(u) {
  const recent = (u.starts || []).filter((t) => t > Date.now() - WEEK).sort((a, b) => a - b);
  const left = Math.max(0, FREE_MOCKS_PER_WEEK - recent.length);
  return { left, next: left ? null : recent[recent.length - FREE_MOCKS_PER_WEEK] + WEEK };
}
function proView(u) {
  return { active: isPro(u), until: isPro(u) ? u.pro.until : null, limits: PRO_LIMITS, open: hasPro(u),
    freeMocks: hasPro(u) ? null : freeMocks(u), price: String(env.PRO_PRICE || '').slice(0, 80) || null, how: String(env.PRO_HOW || '').slice(0, 400) || null };
}
function grantPro(u, days, src) {
  const from = isPro(u) ? u.pro.until : Date.now();
  u.pro = { until: from + Math.round(days) * 864e5, src, at: Date.now() };
}
// free students see the first step of an explanation for a question they got wrong; Pro shows every step, the trap and the tip
function lockReview(q, open) {
  if (open || q.correct || !Array.isArray(q.explain)) return q;
  // free: the note for the wrong answer the student picked; Pro: the note for every wrong answer
  const why = Array.isArray(q.why) ? q.why.map((w, i) => (String(i) === String(q.resp) ? w : null)) : null;
  const hiddenWhy = Array.isArray(q.why) ? q.why.filter(Boolean).length - (why ? why.filter(Boolean).length : 0) : 0;
  return Object.assign(q, { lockedSteps: Math.max(0, q.explain.length - 1) + (q.trap ? 1 : 0) + (q.tip ? 1 : 0) + (q.fast ? 1 : 0) + hiddenWhy, explain: q.explain.slice(0, 1), trap: null, tip: null, fast: null, why });
}
// which topics would have added the most points to this mock: each topic's missed questions are counted as right and the score worked out again
function predictGain(mock) {
  const q1 = mock.m1.map((r) => bank.fromRef(r)), q2 = (mock.m2 || []).map((r) => bank.fromRef(r));
  const items = q1.map((q, i) => ({ q, a: mock.a1[i], m: 1 })).concat(q2.map((q, i) => ({ q, a: mock.a2[i], m: 2 })));
  items.forEach((x) => { x.ok = bank.isCorrect(x.q, x.a); });
  const byTopic = {};
  for (const x of items) if (!x.ok) (byTopic[x.q.domain + '|' + x.q.topic] = byTopic[x.q.domain + '|' + x.q.topic] || []).push(x);
  const out = [];
  for (const [k, miss] of Object.entries(byTopic)) {
    const flip = new Set(miss);
    const m1 = items.filter((x) => x.m === 1).map((x) => ({ level: x.q.level, correct: x.ok || flip.has(x) }));
    const route = mock.route === 'm2easy' ? bank.routeFromModule1(m1) : mock.route; // fixing module 1 can open the harder module 2
    const sc = bank.scaledScore(items.map((x) => ({ level: x.q.level, correct: x.ok || flip.has(x) })), route);
    const [domain, topic] = k.split('|');
    out.push({ domain, domainName: bank.DOMAINS[domain], topic, missed: miss.length, gain: Math.max(0, sc - mock.score) });
  }
  out.sort((a, b) => b.gain - a.gain || b.missed - a.missed);
  return out.filter((x) => x.gain > 0).slice(0, 3);
}
// a week-by-week plan to the test date, built again from the student's latest results each time it is opened
function studyPlan(u) {
  const g = u.goal; if (!g || !g.examDate) return { needGoal: true };
  const today = Date.parse(dayOf(Date.now()) + 'T00:00:00Z'), exam = Date.parse(g.examDate + 'T00:00:00Z');
  const days = Math.round((exam - today) / 864e5);
  if (days < 0) return { passed: true };
  const best = (u.history || []).reduce((m, h) => Math.max(m, h.score), 0);
  const last = (u.history || [])[0];
  // topics to work on: the ones the latest mock says are worth the most points, then the lowest accuracy, then topics not tried yet
  const pri = [];
  const add = (d, t, why) => { if (!pri.some((x) => x.domain === d && x.topic === t)) pri.push({ domain: d, domainName: bank.DOMAINS[d], topic: t, why }); };
  for (const x of u.lastGain || []) add(x.domain, x.topic, `worth about ${x.gain} points on your last mock`);
  const tried = [];
  for (const [d, ts] of Object.entries(bank.TOPICS)) for (const t of ts) { const st = u.stats[d + '|' + t]; if (st && st.n >= 2) tried.push({ d, t, p: st.c / st.n, st }); }
  tried.sort((a, b) => a.p - b.p);
  for (const x of tried) if (x.p < 0.85) add(x.d, x.t, `${x.st.c} of ${x.st.n} right so far`);
  for (const [d, ts] of Object.entries(bank.TOPICS)) for (const t of ts) if (!u.stats[d + '|' + t]) add(d, t, 'not practiced yet');
  const weeks = Math.max(1, Math.ceil(days / 7));
  const start = best || (last ? last.score : 0);
  const gap = g.target - start;
  const plan = [];
  const shown = Math.min(weeks, 6);
  for (let w = 0; w < shown; w++) {
    const isLast = w === weeks - 1;
    const from = today + w * WEEK, to = Math.min(exam, from + 6 * 864e5);
    const focus = isLast ? [] : pri.slice((w * 2) % Math.max(1, pri.length), (w * 2) % Math.max(1, pri.length) + 2);
    const mocks = isLast ? 1 : weeks - w <= 4 ? 2 : 1;
    const aim = start && gap > 0 ? Math.min(g.target, Math.round((start + (gap * (w + 1)) / weeks) / 10) * 10) : null;
    plan.push({ week: w + 1, from: dayOf(from), to: dayOf(to), test: isLast, mocks, focus, aim,
      note: isLast ? 'Test week: one timed mock early in the week, then your mistake notebook. Rest the day before.' : null });
  }
  return { days, weeks, target: g.target, examDate: g.examDate, best: best || null, plan, more: weeks > shown ? weeks - shown : 0, basedOn: last ? last.at : null };
}

// ---------- question shapes for the browser ----------
function reviewQ(q, resp) {
  const ok = bank.isCorrect(q, resp);
  return {
    id: q.id, type: q.type, stem: q.stem, fig: q.fig, table: q.table, choices: q.choices || null,
    domain: q.domain, domainName: bank.DOMAINS[q.domain], topic: q.topic, skill: q.skill,
    level: q.level, levelName: bank.LEVELS[q.level], band: bank.BANDS[q.level],
    key: q.type === 'mc' ? q.key : null, keyLabel: bank.keyLabel(q), resp: resp == null ? null : resp, correct: ok,
    explain: q.explain, trap: q.trap, tip: q.tip, fast: q.fast || null, why: q.why || null, ref: q.ref, token: signTok(q.ref)
  };
}
const publicQ = (q) => Object.assign(bank.publicQ(q), { ref: undefined });

// ---------- mocks ----------
const mockKey = (id) => 'mock:' + id;
async function startMock(u, opt = {}) {
  // a tournament mock uses the same seed, so every student gets the same kinds of questions in the same order at the same difficulty,
  // and its own numbers (numSeed), so passing answers to a friend doesn't help
  const seed = opt.tour ? TOUR_SEED : randSeed();
  const numSeed = opt.tour ? randSeed() : undefined;
  await ensureMem(u);
  // a new mock skips, where it can, the question types of the student's last mock, so two mocks in a row feel different
  let lastTypes = new Set();
  if (!opt.tour && u.history && u.history[0]) { try { const last = await store.get(mockKey(u.history[0].id)); if (last) lastTypes = new Set(last.m1.concat(last.m2 || []).map((r) => r.t)); } catch (e) {} }
  const m1 = bank.buildModule(seed, 'm1', opt.tour ? { numSeed } : memOpts(u, lastTypes));
  remember(u, m1);
  const mock = { id: newId(), uid: u.uid, seed, created: Date.now(), stage: 1, route: null,
    m1: m1.map((q) => q.ref), a1: [], m2: null, a2: [], start1: Date.now(), start2: null, used1: 0, used2: 0, prog1: null, prog2: null, done: null };
  if (opt.tour) { mock.tour = opt.tour; mock.numSeed = numSeed; }
  if (opt.asg) mock.asg = opt.asg;
  mock.rq = 1;
  await store.set(mockKey(mock.id), mock);
  await store.set('rq:' + u.uid, mock.id);
  u.active = mock.id; await saveUser(u);
  return mock;
}
function moduleView(mock) {
  const n = mock.stage;
  const refs = n === 1 ? mock.m1 : mock.m2;
  return { id: mock.id, stage: n, route: mock.route, questions: refs.map((r) => publicQ(bank.fromRef(r))),
    secondsLeft: secondsLeft(mock), totalSeconds: MODULE_SECONDS, progress: mock['prog' + n] || null,
    tour: !!mock.tour, deadlineIn: mock.tour ? tourDeadline(mock) - Date.now() : null };
}
// a tournament module ends at a fixed time on the server's clock: it keeps running if the student leaves
const tourDeadline = (mock) => (mock.stage === 1 ? mock.start1 : mock.start2) + MODULE_SECONDS * 1000;
// time used so far in the current module; the clock only runs while the student has the exam open
function secondsLeft(mock) {
  if (mock.tour) return Math.max(0, Math.min(MODULE_SECONDS, Math.round((tourDeadline(mock) - Date.now()) / 1000)));
  const n = mock.stage, used = mock['used' + n];
  if (typeof used === 'number') return Math.max(0, MODULE_SECONDS - used);
  const started = n === 1 ? mock.start1 : mock.start2; // mocks started before this update
  return Math.max(0, MODULE_SECONDS - Math.floor((Date.now() - started) / 1000));
}
function activeSummary(mock) {
  const p = mock['prog' + mock.stage];
  const n = (mock.stage === 1 ? mock.m1 : mock.m2).length;
  return { id: mock.id, stage: mock.stage, cur: p ? p.cur : 0, answered: p ? p.ans.filter((a) => a != null).length : 0, total: n, secondsLeft: secondsLeft(mock), tour: !!mock.tour };
}
function cleanAnswers(arr, n) { const out = []; for (let i = 0; i < n; i++) { const v = Array.isArray(arr) ? arr[i] : null; out.push(v == null || v === '' ? null : String(v).slice(0, 12)); } return out; }
// signals for teachers, per question: times the student left the app, seconds away, pastes and copies (counted on the device)
function cleanFlags(arr, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = Array.isArray(arr) && arr[i] && typeof arr[i] === 'object' ? arr[i] : {};
    const k = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
    out.push({ away: k(f.away, 99), awaySec: k(f.awaySec, MODULE_SECONDS), paste: k(f.paste, 99), copy: k(f.copy, 99) });
  }
  return out;
}
// seconds spent on each question, measured on the student's device while that question was on screen
function cleanTimes(arr, n) { const out = []; for (let i = 0; i < n; i++) { const v = Math.round(Number(Array.isArray(arr) ? arr[i] : 0)); out.push(Number.isFinite(v) ? Math.max(0, Math.min(MODULE_SECONDS, v)) : 0); } return out; }
function resultView(mock, u) {
  const open = !u || hasPro(u);
  const withSec = (q, t, i) => (Array.isArray(t) ? Object.assign(q, { sec: t[i] || 0 }) : q);
  const q1 = mock.m1.map((r, i) => withSec(lockReview(reviewQ(bank.fromRef(r), mock.a1[i]), open), mock.t1, i));
  const q2 = (mock.m2 || []).map((r, i) => withSec(lockReview(reviewQ(bank.fromRef(r), mock.a2[i]), open), mock.t2, i));
  const all = q1.concat(q2);
  const dom = {}; for (const d of Object.keys(bank.DOMAINS)) dom[d] = { name: bank.DOMAINS[d], n: 0, c: 0 };
  const lev = { E: { n: 0, c: 0 }, M: { n: 0, c: 0 }, H: { n: 0, c: 0 } };
  for (const q of all) { dom[q.domain].n++; lev[q.level].n++; if (q.correct) { dom[q.domain].c++; lev[q.level].c++; } }
  return { id: mock.id, created: mock.created, done: mock.done, route: mock.route, score: mock.score,
    correct: all.filter((q) => q.correct).length, total: all.length, domains: dom, levels: lev, modules: [q1, q2], moduleSeconds: MODULE_SECONDS, timed: !!(mock.t1 || mock.t2), predict: mock.done ? predictView(mock, open) : null };
}

function predictView(mock, open) {
  const top = predictGain(mock);
  const total = top.reduce((a, x) => a + x.gain, 0);
  return open ? { topics: top, total } : { locked: true, count: top.length, total };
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
  try { rv.centre = await centreOf(u); } catch (e) { rv.centre = null; }
  if (mock.tour) {
    try { const rows = await tourRows(), mine = rows.find((r) => r.uid === u.uid); rv.tour = { title: TOUR.title, day: TOUR.day, place: mine ? mine.place : null, count: rows.length, counted: !!mine }; } catch (e) { rv.tour = { title: TOUR.title }; }
  }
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
  const body = cert && cert.k === 't'
    ? `<div class="ok">Valid certificate</div><h1>${escHtml(cert.n)}</h1><p class="sc"><b>${escHtml(ordinal(cert.p))}</b> place</p>
       <p>of ${cert.of} students in the <b>${escHtml(cert.title || 'New Year SAT Math Tournament')}</b> on <b>${escHtml(date)}</b>, with a score of <b>${cert.s}</b> / 800${cert.u ? ` (username ${escHtml(cert.u)})` : ''}.</p>
       <p class="code">Certificate ${escHtml(code)}</p>`
    : cert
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
// one study streak for the whole app: days in a row with any studying (mocks, practice, Daily 5), on the same Tashkent days as the Daily 5 streak
function studyStreak(u) {
  const days = new Set((u.act || []).map(dayOf)), today = dayOf(Date.now());
  let d = days.has(today) ? today : prevDay(today), n = 0;
  while (days.has(d)) { n++; d = prevDay(d); }
  const week = new Set((u.act || []).filter((t) => t > Date.now() - 7 * 864e5).map(dayOf)).size;
  return { current: n, week, today: days.has(today) };
}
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

// ---------- Santa's hard question: one extra-hard question a day; a right answer wins a gold gift ----------
async function santaSet(u) {
  const today = dayOf(Date.now());
  if (u.santa && u.santa.day === today) return u.santa;
  await ensureMem(u);
  const pool = bank.TEMPLATES.filter((t) => t.level === 'H');
  const q = bank.pickFresh(randSeed(), pool, memOpts(u), false);
  remember(u, [q]);
  u.santa = { day: today, ref: q.ref, ans: null, ok: null };
  return u.santa;
}
function santaInfo(u) {
  const today = dayOf(Date.now()), s = u.santa && u.santa.day === today ? u.santa : null;
  return { doneToday: !!(s && s.ok !== null), right: !!(s && s.ok), gifts: u.gifts || 0 };
}
function santaView(u) {
  const s = u.santa, q = bank.fromRef(s.ref);
  const question = s.ok !== null ? Object.assign(reviewQ(q, s.ans), { answered: true, ref: undefined })
    : Object.assign(publicQ(q), { answered: false, topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], domainName: bank.DOMAINS[q.domain] });
  return { day: s.day, ...santaInfo(u), question };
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
    const score = (t) => { const s = u.stats[t.domain + '|' + t.topic]; return s && s.n >= ENOUGH ? (s.c + 1) / (s.n + 2) : 0.5; };
    const ranked = [...new Set(pool.map((t) => t.domain + '|' + t.topic))].map((k) => ({ k, v: score(pool.find((t) => t.domain + '|' + t.topic === k)) })).sort((a, b) => a.v - b.v);
    const worst = new Set(ranked.slice(0, 4).map((x) => x.k));
    pool = pool.filter((t) => worst.has(t.domain + '|' + t.topic));
  }
  return pool;
}

// a topic is ranked as weak or strong only after this many answers; before that it shows "Not enough data yet"
const ENOUGH = 8;
function weakTopics(u) {
  const out = [];
  for (const [d, topics] of Object.entries(bank.TOPICS)) for (const t of topics) { const s = u.stats[d + '|' + t] || { n: 0, c: 0 }; out.push({ domain: d, domainName: bank.DOMAINS[d], topic: t, n: s.n, c: s.c, lv: masteryOf(s) }); }
  return out;
}

// ---------- saved questions, quick check, challenges ----------
const MAX_SAVED = 200;
const DIAG_LEVELS = ['E', 'M', 'M', 'H'], DIAG_SECONDS = 20 * 60;
function diagView(run) {
  return { start: run.start, seconds: DIAG_SECONDS, now: Date.now(), questions: run.refs.map((r) => { const q = bank.fromRef(r); return Object.assign(publicQ(q), { topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], domainName: bank.DOMAINS[q.domain] }); }) };
}
const CH_LEVELS = ['E', 'E', 'E', 'M', 'M', 'M', 'M', 'H', 'H', 'H'], CH_SECONDS = 25 * 60, CH_TTL = 30 * 86400;
const CH_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const chKey = (c) => 'ch:' + c;
const chCode = () => Array.from(crypto.randomBytes(6), (b) => CH_ABC[b % CH_ABC.length]).join('');
const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
function chBoard(ch) { return ch.res.slice().sort((a, b) => b.right - a.right || a.ms - b.ms); }
function chView(ch, u) {
  let board = chBoard(ch);
  if (ch.asg && !(u && ch.by === u.uid)) board = board.filter((r) => u && r.uid === u.uid); // classroom sets: students see only their own result
  const mine = u ? ch.res.find((r) => r.uid === u.uid) : null;
  return { code: ch.code, byName: ch.byName, mineIsCreator: !!(u && ch.by === u.uid), topic: ch.topic ? ch.topic.topic : null, n: ch.refs.length, seconds: CH_SECONDS,
    created: ch.created, ends: ch.created + CH_TTL * 1000, played: !!mine, mine: mine ? { right: mine.right, ms: mine.ms, rank: board.indexOf(mine) + 1 } : null,
    board: board.slice(0, 30).map((r, i) => ({ rank: i + 1, name: r.name, right: r.right, ms: r.ms, me: !!(u && r.uid === u.uid) })), players: board.length };
}

// ---------- owner's stats ----------
function sameKey(a, b) {
  const h = (x) => crypto.createHash('sha256').update(x).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
let STATS_CACHE = null;
const adminFails = new Map(); // wrong owner keys per address (right keys are never limited, so the page can refresh itself)
// who connected the Telegram bot, and how they use it (for the owner's /admin page)
async function telegramStats() {
  const users = (await store.getMany(await store.keys('user:'))).filter(Boolean).filter((u) => u.role !== 'teacher');
  const now = Date.now(), wk = now - 7 * 864e5;
  const active = (u) => (u.act || []).some((t) => t > wk) || (u.seen || 0) > wk;
  const linked = users.filter((u) => u.tg && u.tg.chat), not = users.filter((u) => !(u.tg && u.tg.chat));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const hours = {}; linked.forEach((u) => { const h = BOT && BOT.hourOf ? BOT.hourOf(u) : 18; hours[h] = (hours[h] || 0) + 1; });
  const on = linked.filter((u) => u.tg.on !== false).length;
  const actL = linked.filter(active).length, actN = not.filter(active).length;
  const mocks = (list) => (list.length ? Math.round((list.reduce((a, u) => a + (u.history || []).length, 0) / list.length) * 10) / 10 : 0);
  return {
    total: users.length, linked: linked.length, linkedPct: pct(linked.length, users.length), on, onPct: pct(on, linked.length),
    activeLinkedPct: pct(actL, linked.length), activeOthersPct: pct(actN, not.length), mocksLinked: mocks(linked), mocksOthers: mocks(not), hours,
    bot: BOT && BOT.username ? BOT.username : null,
    people: linked.sort((a, b) => ((b.tg.at || 0) - (a.tg.at || 0))).slice(0, 200).map((u) => ({ username: u.username || '', name: u.name || '', at: u.tg.at || null, on: u.tg.on !== false,
      hour: BOT && BOT.hourOf ? BOT.hourOf(u) : 18, mocks: (u.history || []).length, best: Math.max(0, ...(u.history || []).map((h) => h.score || 0)), active: active(u) })),
  };
}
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
    withGoal, practiced, daily1, tgLinked, proCount: users.filter(isPro).length, days: days.map((d) => perDay[d]), recent, store: store.kind };
  STATS_CACHE = { at: now, data };
  return data;
}

// ---------- invite friends: 3 friends who sign up with a student's link give that student 7 days of Pro ----------
const INVITE_NEED = 3, INVITE_DAYS = 7, INVITE_MAX_REWARDS = 10;
const ipHash = (req) => crypto.createHmac('sha256', SECRET).update((req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim()).digest('hex').slice(0, 16);
async function creditInvite(req, nu, inv) {
  const rname = String(inv || '').trim().toLowerCase().replace(/^@/, '');
  if (!/^[a-z0-9_.]{3,24}$/.test(rname) || rname === nu.username) return;
  const ruid = await store.get(loginKey(rname)); if (!ruid || ruid === nu.uid) return;
  const r = await getUser(ruid); if (!r) return;
  nu.by = r.uid;
  const iv = r.inv = r.inv || { list: [], ips: {}, rewards: 0 };
  const ip = ipHash(req), seen = iv.ips[ip] || 0;
  if (seen >= 2) return; // the same phone or network counts for at most 2 friends of the same student
  iv.ips[ip] = seen + 1;
  const ipKeys = Object.keys(iv.ips); if (ipKeys.length > 300) delete iv.ips[ipKeys[0]];
  iv.list.unshift({ n: nu.name, u: nu.username, at: Date.now() }); if (iv.list.length > 200) iv.list.length = 200;
  iv.count = (iv.count || 0) + 1;
  if (Math.floor(iv.count / INVITE_NEED) > iv.rewards && iv.rewards < INVITE_MAX_REWARDS) { iv.rewards++; grantPro(r, INVITE_DAYS, 'invite'); iv.last = Date.now(); }
  await saveUser(r);
}
function inviteView(u) {
  const iv = u.inv || { list: [], rewards: 0 }, n = iv.count || 0;
  return { code: u.username || '', n, need: INVITE_NEED, days: INVITE_DAYS, rewards: iv.rewards || 0, max: INVITE_MAX_REWARDS, toNext: INVITE_NEED - (n % INVITE_NEED),
    last: iv.last || null, friends: (iv.list || []).slice(0, 30).map((f) => ({ name: f.n, username: f.u, at: f.at })) };
}

// ---------- learning centres: a centre's link puts its students' results under that centre ----------
const centreKey = (c) => 'centre:' + c, centreMemKey = (c) => 'centrem:' + c, centreLogoKey = (c) => 'centrelogo:' + c;
const cleanCentre = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
async function centreOf(u) {
  if (!u.centre) return null;
  const c = await store.get(centreKey(u.centre.code));
  return c ? { code: c.code, name: c.name, logo: c.logo ? `/centre-logo/${c.code}?v=${c.logo}` : null, since: u.centre.at } : null;
}
async function joinCentre(u, code) {
  code = cleanCentre(code); if (!code) return null;
  const c = await store.get(centreKey(code)); if (!c) return null;
  if (u.centre && u.centre.code === code) return c;
  if (u.centre) await leaveCentre(u);
  u.centre = { code, at: Date.now() };
  const mem = (await store.get(centreMemKey(code))) || [];
  if (!mem.includes(u.uid)) { mem.push(u.uid); await store.set(centreMemKey(code), mem); }
  return c;
}
async function leaveCentre(u) {
  if (!u.centre) return;
  const code = u.centre.code; u.centre = null;
  const mem = await store.get(centreMemKey(code));
  if (Array.isArray(mem) && mem.includes(u.uid)) await store.set(centreMemKey(code), mem.filter((x) => x !== u.uid));
}
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;
async function adminCentres(b) {
  const name = String(b.name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const logo = typeof b.logo === 'string' && b.logo ? b.logo : null;
  if (logo && (!LOGO_RE.test(logo) || logo.length > 150000)) return { error: 'The logo must be a PNG, JPG or WebP picture under about 100 KB.', ...(await centreList()) };
  let msg = null;
  if (b.action === 'create') {
    if (!name) return { error: 'Type the centre\'s name.', ...(await centreList()) };
    let code; do { code = Array.from(crypto.randomBytes(6), (x) => B32[x % 32]).join(''); } while (await store.get(centreKey(code)));
    const c = { code, name, made: Date.now(), logo: logo ? Date.now() : null };
    if (logo) await store.set(centreLogoKey(code), logo);
    await store.set(centreKey(code), c); await store.set(centreMemKey(code), []);
    msg = `${name} is ready. Its link is below.`;
  }
  if (b.action === 'edit' || b.action === 'delete' || b.action === 'students') {
    const code = cleanCentre(b.code), c = await store.get(centreKey(code));
    if (!c) return { error: 'That centre was not found.', ...(await centreList()) };
    if (b.action === 'edit') {
      if (name) c.name = name;
      if (logo) { await store.set(centreLogoKey(code), logo); c.logo = Date.now(); }
      if (b.removeLogo) { await store.del(centreLogoKey(code)); c.logo = null; }
      await store.set(centreKey(code), c); msg = `${c.name} is updated.`;
    }
    if (b.action === 'delete') {
      await store.del(centreKey(code)); await store.del(centreLogoKey(code)); await store.del(centreMemKey(code));
      msg = `${c.name} is deleted. Its students keep their accounts and scores.`;
    }
    if (b.action === 'students') return { centre: { code, name: c.name }, students: await centreStudents(code), ...(await centreList()) };
  }
  return { msg, ...(await centreList()) };
}
async function centreMembers(code) {
  const mem = (await store.get(centreMemKey(code))) || [];
  return (await store.getMany(mem.map(userKey))).filter((x) => x && x.centre && x.centre.code === code);
}
async function centreStudents(code) {
  return (await centreMembers(code)).map((u) => {
    const best = u.history.reduce((m, h) => Math.max(m, h.score), 0);
    return { name: u.name || '', username: u.username || '', joined: u.centre.at, seen: u.seen || u.created, mocks: u.history.length, best: best || null,
      last: u.history[0] ? { score: u.history[0].score, at: u.history[0].at } : null, target: u.goal ? u.goal.target : null, practiced: u.practiced || 0 };
  }).sort((a, b) => (b.best || 0) - (a.best || 0) || (b.seen || 0) - (a.seen || 0));
}
async function centreList() {
  const keys = (await store.keys('centre:')).filter((k) => !k.startsWith('centrem:') && !k.startsWith('centrelogo:'));
  const cs = (await store.getMany(keys)).filter(Boolean).sort((a, b) => b.made - a.made);
  const out = [];
  for (const c of cs) {
    const us = await centreMembers(c.code), bests = us.map((u) => u.history.reduce((m, h) => Math.max(m, h.score), 0)).filter(Boolean);
    out.push({ code: c.code, name: c.name, made: c.made, logo: c.logo ? `/centre-logo/${c.code}?v=${c.logo}` : null, students: us.length,
      mocks: us.reduce((s, u) => s + u.history.length, 0), avgBest: bests.length ? Math.round(bests.reduce((s, x) => s + x, 0) / bests.length / 10) * 10 : null });
  }
  return { centres: out };
}

// ---------- New Year tournament: one free mock on one day, the same questions for everyone, its own board and certificates for the top 10 ----------
const TOUR = (() => {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(env.TOURNEY_DAY || '') ? env.TOURNEY_DAY : '2026-12-31';
  const start = Date.parse(day + 'T00:00:00+05:00'); // Tashkent time
  // starts are allowed from 00:00 to 22:00; the server clock then gives everyone at most 71 minutes, so all results are in by 23:15
  const end = start + 22 * 3600e3;
  return { id: 'ny-' + day, day, start, end, finish: end + 75 * 60e3, until: start + 8 * 864e5, remindAt: start - 3600e3, title: 'New Year SAT Math Tournament', top: 10 };
})();
const TOUR_SEED = (() => { let h = 2166136261; for (const ch of TOUR.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; })();
const tourKey = () => 'tour:' + TOUR.id;
function tourPhase(now = Date.now()) { return now < TOUR.start ? 'soon' : now < TOUR.end ? 'open' : now < TOUR.finish ? 'finishing' : now < TOUR.until ? 'over' : 'gone'; }
async function tourRows() {
  const b = (await store.get(tourKey())) || {};
  return Object.entries(b).map(([uid, v]) => ({ uid, name: v.n, score: v.s, t: v.t, at: v.at })).sort((a, c) => c.score - a.score || a.t - c.t || a.at - c.at).map((r, i) => Object.assign(r, { place: i + 1 }));
}
// time a tournament mock took, by the server's clock: module 1 from its start to its submit, module 2 from its start to the finish
function tourTime(mock) {
  const m1 = Math.max(0, Math.min(MODULE_SECONDS, Math.round(((mock.sub1 || mock.start2 || mock.done) - mock.start1) / 1000)));
  const m2 = Math.max(0, Math.min(MODULE_SECONDS, Math.round((mock.done - (mock.start2 || mock.done)) / 1000)));
  return m1 + m2;
}
async function tourAdd(u, mock) {
  if (mock.tour !== TOUR.id || !(mock.start1 < TOUR.end) || mock.done > TOUR.finish) return;
  const b = (await store.get(tourKey())) || {};
  if (b[u.uid]) return;
  b[u.uid] = { n: u.username || u.name, s: mock.score, t: tourTime(mock), at: mock.done };
  await store.set(tourKey(), b, 60 * 864e5);
}
const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
async function tourView(u) {
  const phase = tourPhase(), rows = phase === 'soon' ? [] : await tourRows(), mine = rows.find((r) => r.uid === u.uid);
  const used = !!(u.tour && u.tour.id === TOUR.id);
  let playing = null;
  if (used && !mine && u.active && u.active === u.tour.mock) playing = u.active;
  let cert = null;
  if (phase === 'over' && mine && mine.place <= TOUR.top) {
    const code = certCode('tour:' + TOUR.id + ':' + u.uid);
    try { if (!(await store.get(certKey(code)))) await store.set(certKey(code), { n: u.name || u.username || 'Student', u: u.username || '', s: mine.score, d: TOUR.start + 12 * 3600e3, k: 't', p: mine.place, of: rows.length, title: TOUR.title }); } catch (e) { console.warn('tour certificate', e.message); }
    cert = { code, name: u.name || u.username || 'Student', place: mine.place, of: rows.length, score: mine.score, day: TOUR.day, title: TOUR.title };
  }
  return { id: TOUR.id, title: TOUR.title, day: TOUR.day, start: TOUR.start, end: TOUR.end, finish: TOUR.finish, until: TOUR.until, top: TOUR.top, phase, used, playing,
    count: rows.length, board: rows.slice(0, 20).map((r) => ({ place: r.place, name: r.name, score: r.score, t: r.t, me: r.uid === u.uid })),
    me: mine ? { place: mine.place, score: mine.score, t: mine.t } : null, cert };
}

// ---------- classrooms: teachers (made only with a code from the owner) make classrooms, students join with a code ----------
const clsKey = (c) => 'cls:' + c, tcodeKey = (c) => 'tcode:' + c;
const isTeacher = (u) => !!u && u.role === 'teacher';
const MAX_CLASSES = 20, MAX_IN_CLASS = 300, MAX_JOINED = 5, MAX_ASG = 60;
async function newClassCode() { for (let i = 0; i < 10; i++) { const c = chCode(); if (!(await store.get(clsKey(c)))) return c; } throw new Error('no code'); }
function asgPublic(a) { return { id: a.id, kind: a.kind, title: a.title, topic: a.topic || null, domain: a.domain || null, domainName: a.domain ? bank.DOMAINS[a.domain] : null, created: a.created, due: a.due || null, ch: a.ch || null }; }
function asgTitle(kind, topic) { return kind === 'mock' ? 'Full mock' : topic ? '10 questions: ' + topic : '10 mixed questions'; }
// what a student sees of their classrooms: the name, the teacher and each assignment with their own result only
async function studentClasses(u) {
  const out = [];
  for (const code of u.cls || []) {
    const c = await store.get(clsKey(code)); if (!c || !c.students.includes(u.uid)) continue;
    const mineOf = (a) => { const r = a.res && a.res[u.uid]; if (!r) return null; const { flagged, q, dom, ...rest } = r; void flagged; void q; void dom; return rest; }; // flags are for the teacher only
    out.push({ code: c.code, name: c.name, teacher: c.byName, unread: (c.sunread && c.sunread[u.uid]) || 0, asg: c.asg.slice(-20).reverse().map((a) => Object.assign(asgPublic(a), { mine: mineOf(a) })) });
  }
  return out;
}
function classSummary(c) { return { code: c.code, name: c.name, created: c.created, students: c.students.length, asg: c.asg.length }; }
async function classDetail(c) {
  const studs = [];
  const agg = {};
  for (const uid of c.students) {
    const s = await getUser(uid); if (!s) continue;
    const best = s.history.reduce((m, h) => Math.max(m, h.score), 0) || null;
    studs.push({ uid, name: s.name, username: s.username, best, last: s.history[0] ? { score: s.history[0].score, at: s.history[0].at } : null, mocks: s.history.length, practiced: s.practiced || 0, seen: s.seen || s.created, joined: (s.clsAt && s.clsAt[c.code]) || null });
    for (const [k, v] of Object.entries(s.stats || {})) { const a = agg[k] || (agg[k] = { n: 0, c: 0 }); a.n += v.n; a.c += v.c; }
  }
  const topics = Object.entries(agg).map(([k, v]) => { const [d, t] = k.split('|'); return { domain: d, domainName: bank.DOMAINS[d], topic: t, n: v.n, c: v.c }; })
    .filter((t) => t.n >= ENOUGH).sort((a, b) => a.c / a.n - b.c / b.n);
  const scores = studs.map((x) => x.best).filter(Boolean);
  return Object.assign(classSummary(c), { students: studs.sort((a, b) => (b.best || 0) - (a.best || 0)), count: studs.length,
    avgBest: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length / 10) * 10 : null,
    active7: studs.filter((x) => x.seen && Date.now() - x.seen < 7 * 864e5).length,
    weakTopics: topics.slice(0, 5), enough: ENOUGH, unread: c.unread || {},
    asg: c.asg.slice().reverse().map((a) => Object.assign(asgPublic(a), { res: Object.fromEntries(Object.entries(a.res || {}).map(([k, v]) => [k, Object.assign({}, v, { q: undefined, dom: undefined })])), done: Object.keys(a.res || {}).filter((k) => c.students.includes(k)).length })) });
}
// "worth a look" signals for one question. They are hints for the teacher, never proof: a phone call or a slow connection can cause them too.
const FLAG_FAST = { E: 4, M: 7, H: 10 }; // a right answer faster than this many seconds
function flagReasons(q, correct, sec, f) {
  const out = [];
  if (f && f.away) out.push(`left the app ${f.away === 1 ? 'once' : f.away + ' times'}${f.awaySec ? ` (${f.awaySec >= 60 ? Math.floor(f.awaySec / 60) + ' min' + (f.awaySec % 60 ? ' ' + (f.awaySec % 60) + ' s' : '') : f.awaySec + ' s'} away)` : ''}`);
  if (f && f.paste) out.push('pasted an answer');
  if (f && f.copy) out.push('copied the question');
  if (correct && sec != null && sec > 0 && sec < (FLAG_FAST[q.level] || 5) && q.level !== 'E') out.push(`right answer in ${sec} s on a ${q.level === 'H' ? 'hard' : 'medium'} question`);
  return out;
}
async function teacherReview(c, a, uid) {
  const r = a.res && a.res[uid]; if (!r) return { error: 'This student has not finished this task yet.' };
  const st = await getUser(uid);
  const rows = [];
  if (a.kind === 'mock' && r.mid) {
    const mock = await store.get(mockKey(r.mid));
    if (!mock || mock.uid !== uid) return { error: 'This mock could not be found.' };
    [[mock.m1, mock.a1, mock.t1, mock.f1, 1], [mock.m2 || [], mock.a2, mock.t2, mock.f2, 2]].forEach(([refs, ans, times, flags, mod]) => refs.forEach((ref, i) => {
      const q = bank.fromRef(ref), resp = ans ? ans[i] : null, ok = bank.isCorrect(q, resp), sec = times ? times[i] : null;
      rows.push({ mod, no: i + 1, ok, blank: resp == null || resp === '', resp: resp == null ? null : (q.type === 'mc' ? 'ABCD'[Number(resp)] : resp), key: bank.keyLabel(q), topic: q.topic, level: q.level, sec, stem: q.stem, fig: q.fig || null, table: q.table || null, choices: q.choices || null, keyIdx: q.type === 'mc' ? q.key : null, respIdx: q.type === 'mc' && resp != null ? Number(resp) : null, flags: flagReasons(q, ok, sec, flags ? flags[i] : null) });
    }));
  } else if (Array.isArray(r.q)) {
    r.q.forEach(([ref, resp], i) => { const q = bank.fromRef(ref), ok = bank.isCorrect(q, resp);
      rows.push({ mod: 0, no: i + 1, ok, blank: resp == null || resp === '', resp: resp == null ? null : (q.type === 'mc' ? 'ABCD'[Number(resp)] : resp), key: bank.keyLabel(q), topic: q.topic, level: q.level, sec: null, stem: q.stem, fig: q.fig || null, table: q.table || null, choices: q.choices || null, keyIdx: q.type === 'mc' ? q.key : null, respIdx: q.type === 'mc' && resp != null ? Number(resp) : null, flags: [] }); });
  } else return { error: 'Question details are kept for tasks finished after this update.' };
  return { student: { uid, name: st ? st.name : '', username: st ? st.username : '' }, task: asgPublic(a), result: { score: r.score || null, right: r.right != null ? r.right : r.correct, n: r.n || r.total, at: r.at },
    rows, flagged: rows.filter((x) => x.flags.length).length };
}
function flagCount(r) { return r && typeof r.flagged === 'number' ? r.flagged : 0; }
// questions between a student and the teacher, private to the two of them
const chatKey = (code, uid) => 'clschat:' + code + ':' + uid;
const MAX_CHAT = 200;
async function chatPost(c, studentUid, from, text) {
  const list = (await store.get(chatKey(c.code, studentUid))) || [];
  const m = { id: newId(), from, text, at: Date.now() };
  list.push(m); if (list.length > MAX_CHAT) list.splice(0, list.length - MAX_CHAT);
  await store.set(chatKey(c.code, studentUid), list);
  c.unread = c.unread || {};
  if (from === 's') c.unread[studentUid] = (c.unread[studentUid] || 0) + 1; else { c.sunread = c.sunread || {}; c.sunread[studentUid] = (c.sunread[studentUid] || 0) + 1; }
  await store.set(clsKey(c.code), c);
  // tell the other side: the bot if they connected it, otherwise it waits in the classroom
  const to = await getUser(from === 's' ? c.by : studentUid), me = await getUser(from === 's' ? studentUid : c.by);
  let via = 'app';
  if (to && BOT && BOT.ready && to.tg && to.tg.chat) {
    const who = me ? (me.name || me.username) : 'Someone';
    const head = from === 's' ? `\u{1F4AC} <b>New question from ${tgEsc(who)}</b> in ${tgEsc(c.name)}` : `\u{1F469}\u{200D}\u{1F3EB} <b>Your teacher ${tgEsc(who)} answered</b> in ${tgEsc(c.name)}`;
    try { await BOT.sendText(to.tg.chat, `${head}\n\n${tgEsc(text.slice(0, 700))}`, { reply_markup: BOT.appButton(from === 's' ? '\u{1F4AC} Answer in the classroom' : '\u{1F4AC} Open my classroom', from === 's' ? '#tclass/' + c.code : '#classes') }); via = 'telegram'; }
    catch (e) { console.warn('class message', e.message); }
  }
  return { m, via };
}
async function recordAssignment(u, asgRef, result) {
  if (!asgRef) return;
  const c = await store.get(clsKey(asgRef.cls)); if (!c || !c.students.includes(u.uid)) return;
  const a = c.asg.find((x) => x.id === asgRef.id); if (!a) return;
  a.res = a.res || {}; if (a.res[u.uid]) return; // the first try counts
  a.res[u.uid] = Object.assign({ at: Date.now() }, result);
  try { const tr = await teacherReview(c, a, u.uid); if (!tr.error) a.res[u.uid].flagged = tr.flagged; } catch (e) {}
  await store.set(clsKey(c.code), c);
}
async function adminTeachers(body) {
  if (body.action === 'codes') {
    const n = Math.max(1, Math.min(20, Math.floor(Number(body.count)) || 1)); const made = [];
    for (let i = 0; i < n; i++) { const code = 'TCH-' + chCode().slice(0, 4) + '-' + chCode().slice(0, 4); await store.set(tcodeKey(code), { made: Date.now(), used: null }); made.push(code); }
    const list = (await store.get('tcodes')) || []; await store.set('tcodes', made.concat(list).slice(0, 300));
    return Object.assign(await adminTeachers({ action: 'list' }), { made, msg: `Made ${n} teacher code${n === 1 ? '' : 's'}.` });
  }
  if (body.action === 'make' || body.action === 'remove') {
    const uname = String(body.username || '').trim().toLowerCase().replace(/^@/, '');
    const uid = /^[a-z0-9_.]{3,24}$/.test(uname) ? await store.get(loginKey(uname)) : null; const t = uid && (await getUser(uid));
    if (!t) return Object.assign(await adminTeachers({ action: 'list' }), { error: 'No student with that username.' });
    if (body.action === 'make') await makeTeacher(t, 'owner'); else { t.role = null; await saveUser(t); await setTeacherList(t.uid, false); }
    return Object.assign(await adminTeachers({ action: 'list' }), { msg: body.action === 'make' ? `@${uname} is now a teacher.` : `@${uname} is no longer a teacher. Their classrooms stay, but they can't open them until they are a teacher again.` });
  }
  const teachers = [];
  for (const uid of (await store.get('teachers')) || []) { const t = await getUser(uid); if (t && isTeacher(t)) teachers.push({ username: t.username, name: t.name, classes: (t.teach || []).length, since: t.teacherAt || null }); }
  const codes = [];
  for (const code of ((await store.get('tcodes')) || []).slice(0, 60)) { const c = await store.get(tcodeKey(code)); if (c && !c.used) codes.push({ code, made: c.made }); }
  return { teachers, unused: codes };
}
async function setTeacherList(uid, on) { const l = (await store.get('teachers')) || []; const n = on ? (l.includes(uid) ? l : l.concat(uid)) : l.filter((x) => x !== uid); await store.set('teachers', n); }
async function makeTeacher(u, how) { u.role = 'teacher'; u.teacherAt = Date.now(); u.teacherHow = how; u.teach = u.teach || []; await saveUser(u); await setTeacherList(u.uid, true); }
async function useTeacherCode(u, raw) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 14);
  const c = code && (await store.get(tcodeKey(code)));
  if (!c || c.used) return 'That teacher code is not valid or was already used.';
  c.used = { uid: u.uid, at: Date.now() }; await store.set(tcodeKey(code), c);
  await makeTeacher(u, 'code');
  return null;
}

// ---------- reports from students about a question ----------
const REPORT_REASONS = { answer: 'The answer looks wrong', typo: 'A typo or a wrong number', unclear: 'The question is unclear', figure: 'The picture or table is wrong', other: 'Something else' };
const OWNER_TG = () => String(env.ADMIN_TG_IDS || '').split(/[\s,;]+/).filter((x) => /^\d+$/.test(x));
const tgEsc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function reportQ(r) {
  try {
    const q = bank.fromRef(r.ref);
    const tex = String(q.stem).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); // math kept for the app
    const lite = tex.replace(/\\[()]/g, '').replace(/\\circ/g, '\u00B0').replace(/\\cdot/g, '\u00B7').replace(/\\(frac|dfrac)\{([^{}]*)\}\{([^{}]*)\}/g, '($2)/($3)').replace(/\\sqrt\{([^{}]*)\}/g, '\u221A($1)').replace(/\\pi/g, '\u03C0').replace(/\\[a-zA-Z]+/g, '').replace(/[{}]/g, '');
    return { stem: (tgLib.plain(q.stem) || lite).slice(0, 300), stemTex: tex.slice(0, 300), answer: bank.keyLabel(q), topic: q.topic, level: bank.LEVELS[q.level], answerOf: (x) => (q.type === 'mc' && /^[0-3]$/.test(String(x)) ? 'ABCD'[Number(x)] : String(x)) };
  } catch (e) { return { stem: '(this question could not be rebuilt)', stemTex: '', answer: '', topic: 'SAT Math', level: '' }; }
}
// the owner gets a bot message for each new report (Telegram IDs in ADMIN_TG_IDS)
async function notifyOwnerReport(r) {
  const ids = OWNER_TG(); if (!ids.length || !BOT || !BOT.ready) return 0;
  const q = reportQ(r);
  const text = [`\u{1F6A9} <b>New problem report</b>`, `${tgEsc(REPORT_REASONS[r.reason] || r.reason)} · from @${tgEsc(r.username || 'student')} · in ${tgEsc(r.where)}`,
    r.text ? `"${tgEsc(r.text)}"` : '', '', `<b>Question:</b> ${tgEsc(q.stem)}`, `<b>Expected answer:</b> ${tgEsc(q.answer)}${r.resp != null ? ` · student chose ${tgEsc(q.answerOf ? q.answerOf(r.resp) : r.resp)}` : ''}`,
    r.tutor ? `<b>AI tutor told them:</b> ${tgEsc(r.tutor.slice(0, 600))}` : '', `${tgEsc(q.topic)} · ${tgEsc(q.level)} · template ${tgEsc(r.ref.t)}, seed ${r.ref.s}`].filter((x) => x !== '').join('\n');
  let n = 0;
  for (const id of ids) { try { await BOT.sendText(Number(id), text, { reply_markup: BOT.appButton('Open reports on /admin', 'admin') }); n++; } catch (e) { console.warn('report alert', e.message); } }
  return n;
}
// the owner answers a report from /admin: the student who sent it hears back in the bot, or in the app if Telegram isn't connected
async function answerReport(r, status, note) {
  const u = await getUser(r.uid); if (!u) return 'gone';
  const q = reportQ(r);
  const head = `Thank you for reporting a problem with a ${q.topic} question.`;
  const body = status === 'fixed' ? "You were right, and it's fixed now. \u{1F389} Reports like yours make SAT math mock better for everyone."
    : 'We checked it, and the question and its answer are correct. \u{1F44D}';
  const extra = note ? (status === 'fixed' ? `Note from SAT math mock: ${note}` : `Here's why: ${note}`) : (status === 'fixed' ? '' : 'Open the step-by-step solution to see how the answer is reached.');
  const plainText = [head, body, extra].filter(Boolean).join(' ');
  if (BOT && BOT.ready && u.tg && u.tg.chat) {
    try {
      await BOT.sendText(u.tg.chat, [`<b>${status === 'fixed' ? '\u{2705} Fixed, thank you! \u{1F64F}' : '\u{1F50D} Thanks for checking! \u{1F64F}'}</b>`, tgEsc(head + ' ' + body), extra ? tgEsc(extra) : '', '', `<i>Your report: ${tgEsc(q.stem.slice(0, 160))}${q.stem.length > 160 ? '…' : ''}</i>`].filter((x) => x !== '').join('\n'),
        { reply_markup: BOT.appButton('Open SAT math mock') });
      return 'telegram';
    } catch (e) { console.warn('report reply', e.message); }
  }
  u.notices = (u.notices || []).filter((x) => !x.seen).slice(0, 9);
  u.notices.unshift({ id: newId(), at: Date.now(), title: status === 'fixed' ? 'Fixed, thank you!' : 'Thanks for checking!', text: plainText, q: q.stemTex.slice(0, 220) });
  await saveUser(u);
  return 'app';
}
async function adminReports(body) {
  let list = (await store.get('reports')) || [];
  if (body.action === 'close' || body.action === 'reopen') {
    const r = list.find((x) => x.id === body.id); if (r) { r.open = body.action === 'reopen'; await store.set('reports', list); }
  }
  if (body.action === 'answer') {
    const r = list.find((x) => x.id === body.id);
    if (!r) return { error: 'That report is gone.' };
    if (r.res) return { error: 'This report was already answered.' };
    const status = body.status === 'fixed' ? 'fixed' : body.status === 'ok' ? 'ok' : null;
    if (!status) return { error: 'Choose Fixed or Not a mistake.' };
    const note = String(body.note || '').replace(/[<>]/g, '').trim().slice(0, 400);
    r.res = { status, note, at: Date.now(), via: 'pending' }; r.open = false; await store.set('reports', list);
    r.res.via = await answerReport(r, status, note);
    list = (await store.get('reports')) || []; const r2 = list.find((x) => x.id === r.id); if (r2) { r2.res = r.res; r2.open = false; await store.set('reports', list); }
    body.msg = r.res.via === 'telegram' ? `@${r.username} got your answer in the Telegram bot.` : r.res.via === 'app' ? `@${r.username} has no Telegram connected, so your answer shows in the app next time they open it.` : 'That student account no longer exists.';
  }
  const view = (r) => {
    let stem = '', answer = '', topic = '', level = '';
    try { const q = bank.fromRef(r.ref); stem = (tgLib.plain(q.stem) || String(q.stem).replace(/<[^>]+>/g, ' ')).slice(0, 220); answer = bank.keyLabel(q); topic = q.topic; level = bank.LEVELS[q.level]; } catch (e) { stem = '(this question could not be rebuilt)'; }
    return { id: r.id, at: r.at, username: r.username, reason: REPORT_REASONS[r.reason] || r.reason, text: r.text, where: r.where, open: r.open, template: r.ref.t, seed: r.ref.s, stem, answer, topic, level, res: r.res || null, resp: r.resp == null ? null : r.resp, tutor: r.tutor || null };
  };
  const open = list.filter((r) => r.open);
  return { open: open.length, total: list.length, reports: open.slice(0, 50).map(view), closed: list.filter((r) => !r.open).slice(0, 10).map(view), msg: body.msg || null, alerts: OWNER_TG().length > 0 && !!(BOT && BOT.ready) };
}

// ---------- owner's Pro tools: give or take Pro by username, and make one-time Pro codes ----------
const codeFails = new Map();
async function findByUsername(name) {
  const uname = String(name || '').trim().replace(/^@/, '').toLowerCase();
  if (!uname) return null;
  const uid = await store.get(loginKey(uname));
  if (uid) return await getUser(uid);
  const keys = await store.keys('user:');
  return (await store.getMany(keys)).filter(Boolean).find((x) => (x.username || '').toLowerCase() === uname) || null;
}
async function adminPro(b) {
  const days = Math.max(1, Math.min(3660, Math.round(Number(b.days) || 30)));
  let msg = null;
  if (b.action === 'grant' || b.action === 'revoke') {
    const u = await findByUsername(b.username);
    if (!u) return { error: 'No student with that username.', ...(await proList()) };
    if (b.action === 'grant') { grantPro(u, days, 'admin'); msg = `@${u.username} has Pro until ${dayOf(u.pro.until)}.`; }
    else { u.pro = null; msg = `Pro removed from @${u.username}.`; }
    await saveUser(u); STATS_CACHE = null;
  }
  if (b.action === 'codes') {
    const n = Math.max(1, Math.min(20, Math.round(Number(b.count) || 1)));
    const made = [];
    for (let i = 0; i < n; i++) {
      let code; do { code = 'PRO-' + Array.from(crypto.randomBytes(8), (x) => B32[x % 32]).join('').replace(/^(.{4})(.{4})$/, '$1-$2'); } while (await store.get('procode:' + code));
      await store.set('procode:' + code, { days, made: Date.now(), used: null }); made.push(code);
    }
    msg = `${n} new code${n > 1 ? 's' : ''}, ${days} days of Pro each.`;
    return { msg, made, ...(await proList()) };
  }
  return { msg, ...(await proList()) };
}
async function proList() {
  const users = (await store.getMany(await store.keys('user:'))).filter(Boolean);
  const pro = users.filter(isPro).sort((a, b) => a.pro.until - b.pro.until).map((u) => ({ username: u.username || '', name: u.name || '', until: u.pro.until, src: u.pro.src }));
  const ck = await store.keys('procode:'); const cv = await store.getMany(ck);
  const codes = ck.map((k, i) => cv[i] && { code: k.slice(8), ...cv[i] }).filter(Boolean);
  const unused = codes.filter((c) => !c.used).sort((a, b) => b.made - a.made).slice(0, 50).map((c) => ({ code: c.code, days: c.days, made: c.made }));
  return { limits: PRO_LIMITS, price: env.PRO_PRICE || '', pro, unused, codesUnused: codes.filter((c) => !c.used).length, codesUsed: codes.filter((c) => c.used).length };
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
  if (req.method === 'GET' && p.startsWith('/centre-logo/')) {
    const lg = await store.get(centreLogoKey(cleanCentre(p.slice(13))));
    const m2 = lg && LOGO_RE.exec(lg);
    if (!m2) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': 'image/' + m2[1], 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' });
    return res.end(Buffer.from(m2[2], 'base64'));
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

  if (req.method === 'POST' && p === '/api/admin/centres') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req).catch(() => null);
    if (!body) return fail(res, 413, 'That picture is too big. Please use one under about 100 KB.');
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await adminCentres(body));
  }
  if (req.method === 'POST' && p === '/api/admin/announce') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await adminAnnounce(body));
  }
  if (req.method === 'POST' && p === '/api/admin/telegram') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await telegramStats());
  }
  if (req.method === 'POST' && p === '/api/admin/ratings') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    const list = (await store.get('ratings')) || [];
    const dist = Array(11).fill(0); list.forEach((x) => dist[x.score]++);
    const tutor = { on: tutorOn(), model: TUTOR_MODEL, usedToday: Number(await store.get('tutor:n:' + dayOf(Date.now()))) || 0, cap: TUTOR_DAILY_CAP, lastOk: TUTOR_STATUS.lastOk, lastError: TUTOR_STATUS.lastError };
    return send(res, 200, { count: list.length, avg: list.length ? Math.round((list.reduce((a, x) => a + x.score, 0) / list.length) * 10) / 10 : null, dist: dist.slice(1), latest: list.slice(0, 60), tutor });
  }
  if (req.method === 'POST' && p === '/api/admin/teachers') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await adminTeachers(body));
  }
  if (req.method === 'POST' && p === '/api/admin/reports') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    { const out = await adminReports(body); if (out.error) return fail(res, 400, out.error); return send(res, 200, out); }
  }
  if (req.method === 'GET' && p === '/api/centre/peek') {
    const c = await store.get(centreKey(cleanCentre(url.searchParams.get('code'))));
    if (!c) return fail(res, 404, 'That centre link is not valid any more.');
    return send(res, 200, { code: c.code, name: c.name, logo: c.logo ? `/centre-logo/${c.code}?v=${c.logo}` : null });
  }
  if (req.method === 'GET' && p === '/api/invite/peek') {
    const uname = String(url.searchParams.get('u') || '').trim().toLowerCase();
    const uid = /^[a-z0-9_.]{3,24}$/.test(uname) ? await store.get(loginKey(uname)) : null;
    const r = uid && (await getUser(uid));
    if (!r) return fail(res, 404, 'Invite not found.');
    return send(res, 200, { name: r.name || r.username, username: r.username, need: INVITE_NEED, days: INVITE_DAYS });
  }
  if (req.method === 'POST' && p === '/api/admin/pro') {
    if (!env.ADMIN_KEY) return fail(res, 503, 'Add ADMIN_KEY on Render first.');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = adminFails.get(ip);
    if (bad && Date.now() - bad.t < 10 * 60e3 && bad.n >= 10) return fail(res, 429, 'Too many wrong keys. Please wait a few minutes.');
    const body = await readBody(req);
    if (!sameKey(String(body.key || ''), env.ADMIN_KEY)) {
      const h = bad && Date.now() - bad.t < 10 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; adminFails.set(ip, h); if (adminFails.size > 2000) adminFails.clear();
      return fail(res, 403, 'Wrong key.');
    }
    return send(res, 200, await adminPro(body));
  }
  if (req.method === 'GET' && p === '/api/challenge/peek') {
    const ch = await store.get(chKey(cleanCode(url.searchParams.get('code'))));
    if (!ch) return fail(res, 404, 'That challenge has ended or the code is wrong.');
    return send(res, 200, { code: ch.code, byName: ch.byName, n: ch.refs.length, topic: ch.topic ? ch.topic.topic : null, players: ch.res.length });
  }
  if (p === '/api/config') return send(res, 200, { appName: 'SAT math mock', desmosKey: DESMOS_KEY, moduleSeconds: MODULE_SECONDS, v: APP_VERSION });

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
      if (body.role === 'teacher') {
        // a teacher account needs a code from the owner, so a student can't make themselves a teacher
        const code = String(body.tcode || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 14);
        const tc = code && (await store.get(tcodeKey(code)));
        if (!tc || tc.used) { await store.del(loginKey(username)); return fail(res, 403, 'That teacher code is not valid or was already used. Teacher codes come from the SAT math mock team.'); }
      }
      const u = blankUser({ uid, name, username, pass: await hashPassword(password) });
      if (body.role === 'teacher') { const err = await useTeacherCode(u, body.tcode); if (err) { await store.del(loginKey(username)); return fail(res, 403, err); } }
      try { if (body.inv) await creditInvite(req, u, body.inv); } catch (e) { console.warn('invite', e.message); }
      try { if (body.centre) await joinCentre(u, body.centre); } catch (e) { console.warn('centre', e.message); }
      await saveUser(u);
      setSession(req, res, { uid });
      return send(res, 200, { ok: true });
    }
    const uid = await store.get(loginKey(username));
    const u = uid && (await getUser(uid));
    const ok = await checkPassword(password, u ? u.pass : { salt: 'AAAAAAAAAAAAAAAAAAAAAA==', hash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
    if (!u || !ok) return fail(res, 401, 'Wrong username or password.');
    if (body.role === 'teacher' && !isTeacher(u)) return fail(res, 403, 'This is a student account, so it can\'t sign in as a teacher. Choose Student to sign in.');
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
    if (u.push && u.push.length && !u.inPushList) { u.inPushList = 1; await pushListAdd(u.uid); await saveUser(u); }
    // keep the student signed in: renew the cookie when it is more than a day old
    if (!sess.exp || sess.exp - Date.now() < (SESSION_DAYS - 1) * 864e5) setSession(req, res, { uid: u.uid });
    // when the student last opened the app (saved at most every 30 minutes), for the owner's stats page
    if (!u.seen || Date.now() - u.seen > 30 * 60e3) { u.seen = Date.now(); await saveUser(u); }
    const best = u.history.reduce((m, h) => Math.max(m, h.score), 0);
    let active = null;
    if (u.active) { const mk = await store.get(mockKey(u.active)); if (mk && !mk.done) active = activeSummary(mk); else { u.active = null; await saveUser(u); } }
    return send(res, 200, { name: u.name, username: u.username || '', active: u.active, activeInfo: active, mocks: u.history.length, best, last: u.history[0] || null,
      first: u.history.length ? u.history[u.history.length - 1].score : null, recent: u.history.slice(0, 5).map((h) => ({ score: h.score, at: h.at })), tree: u.history.slice(0, 20).map((h) => ({ score: h.score, at: h.at })),
      goal: u.goal || null, act: (u.act || []).slice(-120), joined: u.created, daily: dailyStreak(u), santa: santaInfo(u), streak: studyStreak(u), pro: proView(u), lbHide: !!u.lbHide, role: isTeacher(u) ? 'teacher' : 'student', classes: (u.cls || []).length,
      telegram: { bot: BOT && BOT.username ? BOT.username : null, linked: !!(u.tg && u.tg.chat), on: !!(u.tg && u.tg.on), hour: BOT && BOT.hourOf ? BOT.hourOf(u) : 18, hours: BOT && BOT.HOURS ? BOT.HOURS : [] },
      fact: factView(u), factStats: u.factStats || { n: 0, right: 0 }, saver: !u.saverOff, notices: (u.notices || []).filter((x) => !x.seen).slice(0, 5), tutor: tutorOn() ? { left: tutorLeft(u), perDay: isPro(u) ? TUTOR_PER_DAY_PRO : TUTOR_PER_DAY } : null,
      practiced: u.practiced || 0, mistakes: u.mistakes.length, mistakesInfo: mistakeCounts(u), topics: weakTopics(u), enough: ENOUGH, mastery: MASTERY,
      saved: (u.saved || []).map((x) => x.ref.t + ':' + x.ref.s), diag: u.diag || null, invite: inviteView(u), centre: await centreOf(u).catch(() => null),
      tour: { phase: tourPhase(), day: TOUR.day, start: TOUR.start, end: TOUR.end, used: !!(u.tour && u.tour.id === TOUR.id), title: TOUR.title }, domains: bank.DOMAINS, levels: bank.LEVELS, bands: bank.BANDS });
  }
  if (req.method === 'GET' && p === '/api/plan') {
    if (!hasPro(u)) return send(res, 200, { locked: true, weeks: u.goal ? Math.max(1, Math.ceil((Date.parse(u.goal.examDate) - Date.now()) / WEEK)) : null });
    return send(res, 200, studyPlan(u));
  }
  if (req.method === 'POST' && p === '/api/pro/redeem') {
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const bad = codeFails.get(u.uid + ip);
    if (bad && Date.now() - bad.t < 15 * 60e3 && bad.n >= 8) return fail(res, 429, 'Too many wrong codes. Please wait 15 minutes.');
    const body = await readBody(req);
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^PRO/, '');
    const pretty = 'PRO-' + code.slice(0, 4) + '-' + code.slice(4, 8);
    const c = code.length === 8 ? await store.get('procode:' + pretty) : null;
    if (!c || c.used) {
      const h = bad && Date.now() - bad.t < 15 * 60e3 ? bad : { t: Date.now(), n: 0 }; h.n++; codeFails.set(u.uid + ip, h); if (codeFails.size > 2000) codeFails.clear();
      return fail(res, 400, c && c.used ? 'This code was already used.' : 'That code is not right. Check it and try again.');
    }
    c.used = { uid: u.uid, username: u.username || '', at: Date.now() };
    await store.set('procode:' + pretty, c);
    grantPro(u, c.days, 'code'); await saveUser(u);
    return send(res, 200, { ok: true, pro: proView(u) });
  }
  if (req.method === 'GET' && p === '/api/push/key') {
    return send(res, 200, { key: PUSH.publicKey(), count: (u.push || []).length });
  }
  if (req.method === 'POST' && p === '/api/push/subscribe') {
    const body = await readBody(req);
    const sub = PUSH.cleanSub(body.sub);
    if (!sub) return fail(res, 400, 'This browser gave a subscription the app could not use.');
    u.push = (u.push || []).filter((x) => x.endpoint !== sub.endpoint); u.push.unshift(sub); u.push.length = Math.min(u.push.length, 4);
    await saveUser(u); await pushListAdd(u.uid);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/push/unsubscribe') {
    const body = await readBody(req);
    u.push = (u.push || []).filter((x) => x.endpoint !== String(body.endpoint || '')); await saveUser(u);
    return send(res, 200, { ok: true });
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
    const sb = await readBody(req).catch(() => ({}));
    if (sb.tour) {
      const ph = tourPhase();
      if (ph === 'soon') return fail(res, 400, 'The tournament opens on December 31 at midnight, Tashkent time.');
      if (u.tour && u.tour.id === TOUR.id) {
        const old = u.active === u.tour.mock ? await store.get(mockKey(u.active)) : null;
        if (old && !old.done) return send(res, 200, moduleView(old));
        return fail(res, 409, 'You have already used your tournament try.');
      }
      if (ph !== 'open') return fail(res, 400, 'Starting time is over: the last start was 22:00 Tashkent time. The results are on the tournament page.');
      if (u.active) { const old = await store.get(mockKey(u.active)); if (old && !old.done) return send(res, 409, { error: 'Finish or leave the mock you have open, then start the tournament.', code: 'active' }); }
      const mock = await startMock(u, { tour: TOUR.id });
      u.tour = { id: TOUR.id, mock: mock.id, at: Date.now() }; await saveUser(u);
      try { await store.incr('count:started'); await store.incr('count:started:' + dayOf(Date.now())); } catch (e) { console.warn('count failed', e.message); }
      return send(res, 200, moduleView(mock));
    }
    let asgRef = null;
    if (sb.asg && sb.asg.cls && sb.asg.id) {
      const c = await store.get(clsKey(cleanCode(sb.asg.cls)));
      const a = c && c.students.includes(u.uid) && c.asg.find((x) => x.id === sb.asg.id && x.kind === 'mock');
      if (!a) return fail(res, 404, 'That assignment is not in your classroom any more.');
      if (a.res && a.res[u.uid]) return fail(res, 409, 'You already finished this assignment.');
      asgRef = { cls: c.code, id: a.id };
    }
    if (u.active) { const old = await store.get(mockKey(u.active)); if (old && !old.done) return send(res, 200, moduleView(old)); }
    if (!hasPro(u) && !asgRef) {
      const fm = freeMocks(u);
      if (!fm.left) return send(res, 402, { error: 'Your free mock for this week is used.', upgrade: 'mocks', next: fm.next });
    }
    if (!asgRef) u.starts = (u.starts || []).filter((t) => t > Date.now() - 30 * 864e5).concat(Date.now()); // an assigned mock doesn't use the free weekly mock
    const mock = await startMock(u, asgRef ? { asg: asgRef } : {});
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
    if (mock.done) return send(res, 200, { finished: true, result: await withCert(u, mock, resultView(mock, u)) });
    const body = await readBody(req);
    if (Number(body.stage) !== mock.stage) return fail(res, 409, 'This module was already submitted');
    if (mock.tour && Date.now() > tourDeadline(mock) + TOUR_GRACE) { const pr = mock['prog' + mock.stage]; body.answers = pr ? pr.ans : []; }
    { const pr = mock['prog' + mock.stage]; const n = (mock.stage === 1 ? mock.m1 : mock.m2).length;
      mock['t' + mock.stage] = cleanTimes(Array.isArray(body.times) ? body.times : pr && pr.times, n);
      mock['f' + mock.stage] = cleanFlags(Array.isArray(body.flags) ? body.flags : pr && pr.flags, n); }
    if (mock.stage === 1) {
      mock.a1 = cleanAnswers(body.answers, mock.m1.length);
      const qs = mock.m1.map((r) => bank.fromRef(r));
      const items = qs.map((q, i) => ({ level: q.level, correct: bank.isCorrect(q, mock.a1[i]) }));
      mock.route = bank.routeFromModule1(items);
      const avoid = new Set(mock.m1.map((r) => r.t));
      await ensureMem(u);
      const m2q = bank.buildModule((mock.seed ^ 0x9e3779b9) >>> 0, mock.route, mock.tour ? { numSeed: (mock.numSeed ^ 0x9e3779b9) >>> 0 } : memOpts(u, avoid));
      mock.m2 = m2q.map((q) => q.ref);
      mock.stage = 2; mock.start2 = Date.now(); mock.used2 = 0;
      // tournament: module 2's clock starts after a 1-minute break (or as soon as the student taps Start, which only uses less of it)
      if (mock.tour) { mock.sub1 = Math.min(Date.now(), mock.start1 + MODULE_SECONDS * 1000); mock.start2 = Date.now() + 60e3; }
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
    const rv = resultView(mock, u);
    try { u.lastGain = predictGain(mock); } catch (e) { u.lastGain = []; }
    const domShort = {}; for (const [d, v] of Object.entries(rv.domains)) domShort[d] = [v.c, v.n];
    u.history.unshift({ id: mock.id, at: mock.done, score: mock.score, correct: rv.correct, total: rv.total, route: mock.route, dom: domShort });
    if (u.history.length > MAX_HISTORY) u.history.length = MAX_HISTORY;
    u.active = null; addActivity(u); await saveUser(u);
    try { await lbAdd(u, mock.score, mock.done); } catch (e) { console.warn('leaderboard', e.message); }
    if (mock.tour) { try { await tourAdd(u, mock); } catch (e) { console.warn('tournament', e.message); } }
    if (mock.asg) { try { await recordAssignment(u, mock.asg, { score: mock.score, correct: rv.correct, total: rv.total, mid: mock.id, dom: domShort }); } catch (e) { console.warn('assignment', e.message); } }
    const out = await withCert(u, mock, rv);
    // ask "Rate our app" after this full mock, unless they rated already or tapped Not now after the same mock count
    if (!(u.rate && u.rate.done) && !(u.rate && u.rate.snooze >= u.history.length)) out.askRate = true;
    return send(res, 200, { finished: true, result: out });
  }
  if (req.method === 'POST' && (m = /^\/api\/mock\/([\w-]+)\/save$/.exec(p))) {
    // saves answers, marks, crossed-out choices, the current question and the time left, so the student can continue on any device
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid || mock.done) return send(res, 200, { ok: false });
    const body = await readBody(req);
    if (Number(body.stage) !== mock.stage) return send(res, 200, { ok: false });
    const n = (mock.stage === 1 ? mock.m1 : mock.m2).length;
    if (mock.tour && Date.now() > tourDeadline(mock) + TOUR_SAVE_GRACE) return send(res, 200, { ok: false, secondsLeft: 0 });
    const left = mock.tour ? NaN : Math.max(0, Math.min(MODULE_SECONDS, Math.round(Number(body.left))));
    if (Number.isFinite(left)) { const used = MODULE_SECONDS - left; const k = 'used' + mock.stage; mock[k] = Math.max(typeof mock[k] === 'number' ? mock[k] : 0, used); }
    const bools = (a) => Array.from({ length: n }, (_, i) => !!(Array.isArray(a) && a[i]));
    mock['prog' + mock.stage] = { ans: cleanAnswers(body.ans, n), mark: bools(body.mark),
      elim: Array.from({ length: n }, (_, i) => [0, 1, 2, 3].map((k) => !!(Array.isArray(body.elim) && Array.isArray(body.elim[i]) && body.elim[i][k]))),
      cur: Math.max(0, Math.min(n - 1, Math.floor(Number(body.cur)) || 0)), review: !!body.review, times: cleanTimes(body.times, n), flags: cleanFlags(body.flags, n), at: Date.now() };
    const requeue = !mock.rq || mock.reminded;
    if (requeue) { mock.rq = 1; mock.reminded = null; }
    await store.set(mockKey(mock.id), mock);
    if (requeue) await store.set('rq:' + u.uid, mock.id);
    if (!u.act || !u.act.length || Date.now() - u.act[u.act.length - 1] > 20 * 60e3) { addActivity(u); await saveUser(u); }
    return send(res, 200, { ok: true, secondsLeft: secondsLeft(mock) });
  }
  if (req.method === 'GET' && (m = /^\/api\/mock\/([\w-]+)\/result$/.exec(p))) {
    const mock = await store.get(mockKey(m[1]));
    if (!mock || mock.uid !== u.uid || !mock.done) return fail(res, 404, 'Result not found');
    return send(res, 200, await withCert(u, mock, resultView(mock, u)));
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
    const mk = q.domain + '|' + q.topic, lvBefore = masteryOf(u.stats[mk]);
    if (!body.retry) { addStat(u, q, rv.correct); u.practiced = (u.practiced || 0) + 1; }
    const lvAfter = masteryOf(u.stats[mk]);
    if (lvAfter !== lvBefore) rv.mastery = { topic: q.topic, from: lvBefore, to: lvAfter, name: MASTERY[lvAfter] };
    addActivity(u);
    if (!rv.correct && !body.retry) addMistake(u, q, resp, 'practice');
    if (body.mistakeId) rv.spaced = spacedRetry(u, body.mistakeId, rv.correct);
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

  if (req.method === 'GET' && p === '/api/santa') { const had = u.santa && u.santa.day === dayOf(Date.now()); await santaSet(u); if (!had) await saveUser(u); return send(res, 200, santaView(u)); }
  if (req.method === 'POST' && p === '/api/santa/answer') {
    const body = await readBody(req); await santaSet(u); const st = u.santa;
    if (st.ok === null) {
      const q = bank.fromRef(st.ref); const resp = body.answer == null || body.answer === '' ? null : String(body.answer).slice(0, 12);
      if (resp == null) return fail(res, 400, 'Please choose an answer first.');
      const ok = bank.isCorrect(q, resp); st.ans = resp; st.ok = ok;
      addStat(u, q, ok); u.practiced = (u.practiced || 0) + 1; if (!ok) addMistake(u, q, resp, 'santa'); addActivity(u);
      if (ok) u.gifts = (u.gifts || 0) + 1;
      await saveUser(u);
    }
    return send(res, 200, santaView(u));
  }

  // ---- Telegram ----
  if (req.method === 'POST' && p === '/api/telegram/link') {
    if (!BOT || !BOT.username) return fail(res, 503, 'The Telegram bot is not set up yet.');
    const code = crypto.randomBytes(9).toString('base64url');
    await store.set('tglink:' + code, { uid: u.uid, exp: Date.now() + 30 * 60e3 }, 1800);
    return send(res, 200, { url: `https://t.me/${BOT.username}?start=${code}`, bot: BOT.username });
  }
  if (req.method === 'POST' && p === '/api/telegram/hour') {
    // the time of the daily bot reminder, in Tashkent time; also turns reminders back on
    const body = await readBody(req); const h = Number(body.hour);
    if (!u.tg || !u.tg.chat) return fail(res, 400, 'Connect Telegram first.');
    if (!BOT || !BOT.HOURS || !BOT.HOURS.includes(h)) return fail(res, 400, 'Choose one of the times shown.');
    u.tg.hour = h; u.tg.on = true; await saveUser(u);
    return send(res, 200, { ok: true, hour: h });
  }
  if (req.method === 'POST' && p === '/api/tutor') {
    const body = await readBody(req);
    const ref = readTok(body.token); if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'Bad question');
    const r = await tutorExplain(u, bank.fromRef(ref), body.answer == null ? null : String(body.answer).slice(0, 12));
    if (r.error) return send(res, r.status || 400, { error: r.error, limit: !!r.limit });
    return send(res, 200, r);
  }
  if (req.method === 'POST' && p === '/api/rate') {
    // "Rate our app": a score from 1 to 10 and optional written feedback, once per student
    const body = await readBody(req);
    if (body.later) { u.rate = { done: false, snooze: (u.history || []).length }; await saveUser(u); return send(res, 200, { ok: true }); }
    const score = Math.round(Number(body.score));
    if (!(score >= 1 && score <= 10)) return fail(res, 400, 'Choose a number from 1 to 10.');
    if (u.rate && u.rate.done) return fail(res, 400, 'Thanks, we already have your rating.');
    const text = String(body.text || '').replace(/[<>]/g, '').trim().slice(0, 1000);
    const list = (await store.get('ratings')) || [];
    list.unshift({ at: Date.now(), username: u.username || '', score, text, mocks: (u.history || []).length });
    if (list.length > 1000) list.length = 1000;
    await store.set('ratings', list);
    u.rate = { done: true, at: Date.now(), score }; await saveUser(u);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/fact') {
    const body = await readBody(req); const { f, order, day } = factToday();
    if (u.fact && u.fact.day === day) return send(res, 200, factView(u));
    const pick = Math.floor(Number(body.pick)); if (!(pick >= 0 && pick < order.length)) return fail(res, 400, 'Choose an answer');
    const right = order[pick] === f.a;
    u.fact = { day, pick, right }; u.factStats = u.factStats || { n: 0, right: 0 }; u.factStats.n++; if (right) u.factStats.right++;
    await saveUser(u);
    return send(res, 200, Object.assign(factView(u), { stats: u.factStats }));
  }
  if (req.method === 'POST' && p === '/api/notices/seen') {
    const body = await readBody(req);
    (u.notices || []).forEach((x) => { if (x.id === body.id || body.all) x.seen = Date.now(); });
    u.notices = (u.notices || []).filter((x) => !x.seen || Date.now() - x.seen < 864e5); await saveUser(u);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/saver') {
    // the evening message that saves a study streak: on (default) or off
    const body = await readBody(req); u.saverOff = !body.on; await saveUser(u);
    return send(res, 200, { ok: true, on: !u.saverOff });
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
    const now = Date.now();
    const list = u.mistakes.map((x) => Object.assign(lockReview(reviewQ(bank.fromRef(x.ref), x.resp), hasPro(u)), { mid: x.id, at: x.at, from: x.from, token: signTok(x.ref), kind: x.kind || null, box: x.box || 0, due: mistakeDue(x), isDue: mistakeDue(x) <= now }));
    list.sort((a, b) => (b.isDue - a.isDue) || (a.isDue ? b.at - a.at : a.due - b.due));
    return send(res, 200, Object.assign({ mistakes: list, kindNames: MISTAKE_KINDS, spacedDays: SPACED_DAYS }, mistakeCounts(u)));
  }
  if (req.method === 'POST' && p === '/api/mistakes/kind') {
    // the student says why they missed it: a careless slip, a concept they didn't know, or running out of time
    const body = await readBody(req);
    const kind = MISTAKE_KINDS[body.kind] ? body.kind : null;
    let m = body.id ? u.mistakes.find((x) => x.id === body.id) : null;
    if (!m && body.token) { const ref = readTok(body.token); if (ref) m = u.mistakes.find((x) => x.ref.t === ref.t && x.ref.s === ref.s); }
    if (!m) return send(res, 200, { ok: false });
    m.kind = kind; await saveUser(u);
    return send(res, 200, { ok: true, kind, counts: mistakeCounts(u) });
  }
  if (req.method === 'POST' && p === '/api/mistakes/remove') {
    const body = await readBody(req);
    u.mistakes = u.mistakes.filter((x) => x.id !== body.id); await saveUser(u);
    return send(res, 200, { ok: true });
  }

  // ---- hints in practice: the first step of the worked solution ----
  if (req.method === 'GET' && p === '/api/invite') return send(res, 200, inviteView(u));
  if (req.method === 'POST' && p === '/api/centre/join') {
    const b = await readBody(req);
    const c = await joinCentre(u, b.code);
    if (!c) return fail(res, 404, 'That centre link is not valid any more.');
    await saveUser(u); return send(res, 200, { centre: await centreOf(u) });
  }
  if (req.method === 'POST' && p === '/api/centre/leave') { await leaveCentre(u); await saveUser(u); return send(res, 200, { centre: null }); }
  if (req.method === 'GET' && p === '/api/tour') return send(res, 200, await tourView(u));
  if (req.method === 'POST' && p === '/api/practice/hint') {
    const body = await readBody(req);
    const ref = readTok(body.token); if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'Bad question');
    const q = bank.fromRef(ref);
    const steps = Array.isArray(q.explain) ? q.explain : [];
    return send(res, 200, { hint: steps.length >= 2 ? steps[0] : null });
  }

  // ---- saved questions with the student's own note ----
  if (req.method === 'GET' && p === '/api/saved') {
    const list = (u.saved || []).map((x) => { const q = bank.fromRef(x.ref); return q ? Object.assign(lockReview(reviewQ(q, x.resp), hasPro(u)), { sid: x.id, note: x.note || '', at: x.at, from: x.from || '' }) : null; }).filter(Boolean);
    return send(res, 200, { saved: list });
  }
  // ---- classrooms ----
  if (req.method === 'GET' && p === '/api/class/mine') {
    if (isTeacher(u)) {
      const list = []; for (const code of u.teach || []) { const c = await store.get(clsKey(code)); if (c && c.by === u.uid) list.push(classSummary(c)); }
      return send(res, 200, { role: 'teacher', teach: list, classes: await studentClasses(u) });
    }
    return send(res, 200, { role: 'student', classes: await studentClasses(u) });
  }
  if (req.method === 'POST' && p === '/api/class/chat') {
    // a student asks the teacher of one of their classrooms; only the two of them can read it
    const body = await readBody(req); const c = await store.get(clsKey(cleanCode(body.code)));
    if (!c || !c.students.includes(u.uid)) return fail(res, 404, 'Classroom not found.');
    let via = null;
    if (body.text != null) {
      const text = String(body.text).replace(/[<>]/g, '').trim().slice(0, 1000); if (!text) return fail(res, 400, 'Type your question first.');
      const day = dayOf(Date.now()); u.chatDay = u.chatDay && u.chatDay.d === day ? u.chatDay : { d: day, n: 0 };
      if (u.chatDay.n >= 30) return fail(res, 429, 'That is a lot of messages for one day. Your teacher can answer these first.');
      u.chatDay.n++; await saveUser(u);
      via = (await chatPost(c, u.uid, 's', text)).via;
    }
    if (c.sunread && c.sunread[u.uid]) { c.sunread[u.uid] = 0; await store.set(clsKey(c.code), c); }
    return send(res, 200, { messages: (await store.get(chatKey(c.code, u.uid))) || [], teacher: c.byName, via });
  }
  if (req.method === 'POST' && p === '/api/class/peek') {
    const body = await readBody(req); const c = await store.get(clsKey(cleanCode(body.code)));
    if (!c) return fail(res, 404, 'No classroom has that code. Check it with your teacher.');
    return send(res, 200, { code: c.code, name: c.name, teacher: c.byName, students: c.students.length, member: c.students.includes(u.uid) });
  }
  if (req.method === 'POST' && p === '/api/class/join') {
    const body = await readBody(req); const c = await store.get(clsKey(cleanCode(body.code)));
    if (!c) return fail(res, 404, 'No classroom has that code. Check it with your teacher.');
    if (c.by === u.uid) return fail(res, 400, 'This is your own classroom.');
    u.cls = u.cls || [];
    if (!c.students.includes(u.uid)) {
      if (u.cls.length >= MAX_JOINED) return fail(res, 400, `You are in ${MAX_JOINED} classrooms already. Leave one to join another.`);
      if (c.students.length >= MAX_IN_CLASS) return fail(res, 400, 'This classroom is full. Ask your teacher.');
      c.students.push(u.uid); await store.set(clsKey(c.code), c);
    }
    if (!u.cls.includes(c.code)) u.cls.push(c.code);
    u.clsAt = Object.assign(u.clsAt || {}, { [c.code]: Date.now() }); await saveUser(u);
    return send(res, 200, { ok: true, name: c.name, classes: await studentClasses(u) });
  }
  if (req.method === 'POST' && p === '/api/class/leave') {
    const body = await readBody(req); const code = cleanCode(body.code); const c = await store.get(clsKey(code));
    if (c) { c.students = c.students.filter((x) => x !== u.uid); await store.set(clsKey(code), c); }
    u.cls = (u.cls || []).filter((x) => x !== code); await saveUser(u);
    return send(res, 200, { ok: true, classes: await studentClasses(u) });
  }
  if (req.method === 'POST' && p === '/api/teacher/redeem') {
    const body = await readBody(req);
    if (isTeacher(u)) return send(res, 200, { ok: true });
    const err = await useTeacherCode(u, body.code); if (err) return fail(res, 400, err);
    return send(res, 200, { ok: true });
  }
  if (p.startsWith('/api/teach/')) {
    if (!isTeacher(u)) return fail(res, 403, 'Only teacher accounts can do this.');
    const body = req.method === 'POST' ? await readBody(req) : {};
    const own = async (code) => { const c = await store.get(clsKey(cleanCode(code))); return c && c.by === u.uid ? c : null; };
    if (p === '/api/teach/create') {
      const name = String(body.name || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 50);
      if (!name) return fail(res, 400, 'Give the classroom a name, for example "SAT group A".');
      u.teach = (u.teach || []);
      if (u.teach.length >= MAX_CLASSES) return fail(res, 400, `You have ${MAX_CLASSES} classrooms. Delete one to make another.`);
      const c = { code: await newClassCode(), name, by: u.uid, byName: u.name, created: Date.now(), students: [], asg: [] };
      await store.set(clsKey(c.code), c); u.teach.push(c.code); await saveUser(u);
      return send(res, 200, await classDetail(c));
    }
    const c = await own(body.code || url.searchParams.get('code'));
    if (!c) return fail(res, 404, 'Classroom not found.');
    if (p === '/api/teach/class') return send(res, 200, await classDetail(c));
    if (p === '/api/teach/review') {
      const a = c.asg.find((x) => x.id === body.asg); if (!a) return fail(res, 404, 'Task not found.');
      if (!c.students.includes(body.uid)) return fail(res, 404, 'This student is not in the classroom.');
      const r = await teacherReview(c, a, body.uid); if (r.error) return fail(res, 404, r.error);
      return send(res, 200, r);
    }
    if (p === '/api/teach/chat') {
      if (!c.students.includes(body.uid)) return fail(res, 404, 'This student is not in the classroom.');
      if (body.text != null) {
        const text = String(body.text).replace(/[<>]/g, '').trim().slice(0, 1000); if (!text) return fail(res, 400, 'Type your answer first.');
        await chatPost(c, body.uid, 't', text);
      }
      if (c.unread && c.unread[body.uid]) { c.unread[body.uid] = 0; await store.set(clsKey(c.code), c); }
      const st = await getUser(body.uid);
      return send(res, 200, { messages: (await store.get(chatKey(c.code, body.uid))) || [], student: { uid: body.uid, name: st ? st.name : '', username: st ? st.username : '' } });
    }
    if (p === '/api/teach/rename') { const n = String(body.name || '').replace(/[<>]/g, '').trim().slice(0, 50); if (n) { c.name = n; await store.set(clsKey(c.code), c); } return send(res, 200, await classDetail(c)); }
    if (p === '/api/teach/delete') {
      for (const uid of c.students) { const st = await getUser(uid); if (st) { st.cls = (st.cls || []).filter((x) => x !== c.code); await saveUser(st); } }
      await store.del(clsKey(c.code)); u.teach = (u.teach || []).filter((x) => x !== c.code); await saveUser(u);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/teach/remove') {
      c.students = c.students.filter((x) => x !== body.uid); await store.set(clsKey(c.code), c);
      const st = await getUser(String(body.uid || '')); if (st) { st.cls = (st.cls || []).filter((x) => x !== c.code); await saveUser(st); }
      return send(res, 200, await classDetail(c));
    }
    if (p === '/api/teach/assign') {
      if (c.asg.length >= MAX_ASG) c.asg.shift();
      const kind = body.kind === 'mock' ? 'mock' : 'set';
      const topic = kind === 'set' && body.topic && body.domain && (bank.TOPICS[body.domain] || []).includes(body.topic) ? { domain: body.domain, topic: body.topic } : null;
      const due = /^\d{4}-\d{2}-\d{2}$/.test(String(body.due || '')) ? String(body.due) : null;
      const a = { id: newId(), kind, title: asgTitle(kind, topic && topic.topic), topic: topic ? topic.topic : null, domain: topic ? topic.domain : null, created: Date.now(), due, res: {} };
      if (kind === 'set') {
        // the same 10 questions for the whole class, played like a challenge whose board only the teacher sees
        const used = new Set(), qs = [];
        for (const lv of CH_LEVELS) {
          let pool = bank.TEMPLATES.filter((t) => t.level === lv && !used.has(t.id) && (!topic || (t.domain === topic.domain && t.topic === topic.topic)));
          if (!pool.length) pool = bank.TEMPLATES.filter((t) => !used.has(t.id) && (!topic || (t.domain === topic.domain && t.topic === topic.topic)));
          if (!pool.length) pool = bank.TEMPLATES.filter((t) => t.level === lv);
          const q = bank.pickFresh(randSeed(), pool, {}, qs.length === 5);
          if (topic) used.add(q.ref.t + ':' + q.ref.s); else used.add(q.ref.t);
          qs.push(q);
        }
        let code = ''; for (let tries = 0; tries < 8; tries++) { code = chCode(); if (!(await store.get(chKey(code)))) break; }
        const ch = { code, by: u.uid, byName: u.name, topic, refs: qs.map((q) => q.ref), created: Date.now(), st: {}, res: [], asg: { cls: c.code, id: a.id } };
        await store.set(chKey(code), ch, CH_TTL); a.ch = code;
      }
      c.asg.push(a); await store.set(clsKey(c.code), c);
      return send(res, 200, await classDetail(c));
    }
    if (p === '/api/teach/unassign') { c.asg = c.asg.filter((x) => x.id !== body.id); await store.set(clsKey(c.code), c); return send(res, 200, await classDetail(c)); }
    return fail(res, 404, 'Not found');
  }
  if (req.method === 'POST' && p === '/api/report') {
    const body = await readBody(req);
    let ref = null, where = '';
    if (body.token) { ref = readTok(body.token); where = String(body.from || 'review').slice(0, 20); }
    else if (body.mock) {
      const mock = await store.get(mockKey(String(body.mock)));
      const st = Number(body.stage), i = Math.floor(Number(body.i));
      const refs = mock && mock.uid === u.uid ? (st === 1 ? mock.m1 : st === 2 ? mock.m2 : null) : null;
      if (refs && i >= 0 && i < refs.length) { ref = refs[i]; where = 'mock'; }
    }
    if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'That question could not be found.');
    const reason = REPORT_REASONS[body.reason] ? body.reason : 'other';
    const text = String(body.text || '').replace(/[<>]/g, '').trim().slice(0, 500);
    const resp = body.answer == null || body.answer === '' ? null : String(body.answer).slice(0, 12);
    let tutorSaid = null; if (resp != null) { try { tutorSaid = await store.get(tutorCacheKey(ref, resp)); } catch (e) {} }
    const day = dayOf(Date.now());
    u.reports = (u.reports || []).filter((t) => t.d === day);
    if (u.reports.length >= 20) return fail(res, 429, 'Thanks for all your reports today. You can send more tomorrow.');
    u.reports.push({ d: day }); await saveUser(u);
    const list = (await store.get('reports')) || [];
    list.unshift({ id: newId(), at: Date.now(), uid: u.uid, username: u.username || '', ref: { t: ref.t, s: ref.s, p: ref.p ? 1 : 0 }, reason, text, where, open: true, resp, tutor: tutorSaid ? String(tutorSaid).slice(0, 1500) : null });
    if (list.length > 300) list.length = 300;
    await store.set('reports', list);
    notifyOwnerReport(list[0]).catch(() => {});
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/saved/add') {
    const body = await readBody(req);
    const ref = readTok(body.token); if (!ref || !bank.BY_ID[ref.t]) return fail(res, 400, 'Bad question');
    u.saved = u.saved || [];
    const note = String(body.note || '').replace(/[<>]/g, '').slice(0, 300);
    let it = u.saved.find((x) => x.ref.t === ref.t && x.ref.s === ref.s);
    if (it) { if (body.note != null) it.note = note; }
    else {
      if (u.saved.length >= MAX_SAVED) return fail(res, 400, 'You have ' + MAX_SAVED + ' saved questions. Remove a few to save more.');
      it = { id: newId(), ref, note, resp: body.resp == null ? null : String(body.resp).slice(0, 12), from: String(body.from || '').slice(0, 20), at: Date.now() };
      u.saved.unshift(it);
    }
    await saveUser(u);
    return send(res, 200, { ok: true, id: it.id, key: ref.t + ':' + ref.s });
  }
  if (req.method === 'POST' && p === '/api/saved/note') {
    const body = await readBody(req);
    const it = (u.saved || []).find((x) => x.id === body.id); if (!it) return fail(res, 404, 'Not found');
    it.note = String(body.note || '').replace(/[<>]/g, '').slice(0, 300); await saveUser(u);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && p === '/api/saved/remove') {
    const body = await readBody(req);
    let key = null;
    if (body.token) { const ref = readTok(body.token); if (ref) key = ref.t + ':' + ref.s; }
    u.saved = (u.saved || []).filter((x) => x.id !== body.id && (x.ref.t + ':' + x.ref.s) !== key); await saveUser(u);
    return send(res, 200, { ok: true });
  }

  // ---- quick check: 16 questions in 20 minutes for a starting score ----
  if (req.method === 'POST' && p === '/api/diag/start') {
    const run = u.diagRun;
    if (run && Date.now() - run.start < DIAG_SECONDS * 1000 + 60e3) return send(res, 200, diagView(run));
    await ensureMem(u);
    const used = new Set(), qs = [];
    for (const d of Object.keys(bank.DOMAINS)) for (const lv of DIAG_LEVELS) {
      let pool = bank.TEMPLATES.filter((t) => t.domain === d && t.level === lv && !used.has(t.id));
      if (!pool.length) pool = bank.TEMPLATES.filter((t) => t.domain === d && !used.has(t.id));
      const q = bank.pickFresh(randSeed(), pool, memOpts(u), qs.length % 5 === 3);
      used.add(q.ref.t); qs.push(q);
    }
    remember(u, qs);
    u.diagRun = { refs: qs.map((q) => q.ref), start: Date.now() }; await saveUser(u);
    return send(res, 200, diagView(u.diagRun));
  }
  if (req.method === 'POST' && p === '/api/diag/submit') {
    const run = u.diagRun; if (!run) return fail(res, 400, 'Start the quick check first.');
    const body = await readBody(req); const ans = Array.isArray(body.answers) ? body.answers : [];
    const qs = run.refs.map((r) => bank.fromRef(r));
    const items = qs.map((q, i) => { const a = ans[i] == null || ans[i] === '' ? null : String(ans[i]).slice(0, 12); return { q, a, ok: bank.isCorrect(q, a) }; });
    for (const x of items) { if (x.a !== null) addStat(u, x.q, x.ok); if (!x.ok && x.a !== null) addMistake(u, x.q, x.a, 'quick check'); }
    const score = bank.scaledScore(items.map((x) => ({ level: x.q.level, correct: x.ok })), 'm2hard');
    const right = items.filter((x) => x.ok).length;
    const byDomain = {};
    for (const x of items) { const d = byDomain[x.q.domain] || (byDomain[x.q.domain] = { name: bank.DOMAINS[x.q.domain], n: 0, c: 0 }); d.n++; if (x.ok) d.c++; }
    u.diag = { score, low: Math.max(200, score - 50), high: Math.min(800, score + 50), right, n: items.length, at: Date.now(), byDomain };
    u.diagRun = null; addActivity(u); await saveUser(u);
    return send(res, 200, Object.assign({}, u.diag, { review: items.map((x) => lockReview(reviewQ(x.q, x.a), hasPro(u))) }));
  }

  // ---- challenge a friend: the same 10 questions, best score and time wins ----
  if (req.method === 'POST' && p === '/api/challenge/create') {
    const body = await readBody(req);
    const today = dayOf(Date.now());
    if (!u.chDay || u.chDay.day !== today) u.chDay = { day: today, n: 0 };
    if (u.chDay.n >= 20) return fail(res, 429, 'That is 20 challenges today. Try again tomorrow.');
    const topic = body.topic && body.domain && (bank.TOPICS[body.domain] || []).includes(body.topic) ? { domain: body.domain, topic: body.topic } : null;
    await ensureMem(u);
    const used = new Set(), qs = [];
    for (const lv of CH_LEVELS) {
      let pool = bank.TEMPLATES.filter((t) => t.level === lv && !used.has(t.id) && (!topic || (t.domain === topic.domain && t.topic === topic.topic)));
      if (!pool.length) pool = bank.TEMPLATES.filter((t) => !used.has(t.id) && (!topic || (t.domain === topic.domain && t.topic === topic.topic)));
      if (!pool.length) pool = bank.TEMPLATES.filter((t) => t.level === lv);
      const q = bank.pickFresh(randSeed(), pool, memOpts(u), qs.length === 5);
      if (topic) used.add(q.ref.t + ':' + q.ref.s); else used.add(q.ref.t);
      qs.push(q);
    }
    let code = '';
    for (let tries = 0; tries < 8; tries++) { code = chCode(); if (!(await store.get(chKey(code)))) break; }
    const ch = { code, by: u.uid, byName: u.name, topic, refs: qs.map((q) => q.ref), created: Date.now(), st: {}, res: [] };
    await store.set(chKey(code), ch, CH_TTL);
    u.chDay.n++; u.chs = [code].concat((u.chs || []).filter((c) => c !== code)).slice(0, 20); await saveUser(u);
    return send(res, 200, chView(ch, u));
  }
  if (req.method === 'GET' && p === '/api/challenge') {
    const ch = await store.get(chKey(cleanCode(url.searchParams.get('code'))));
    if (!ch) return fail(res, 404, 'That challenge has ended or the code is wrong.');
    return send(res, 200, chView(ch, u));
  }
  if (req.method === 'POST' && p === '/api/challenge/start') {
    const body = await readBody(req);
    const ch = await store.get(chKey(cleanCode(body.code)));
    if (!ch) return fail(res, 404, 'That challenge has ended or the code is wrong.');
    if (ch.res.some((r) => r.uid === u.uid)) return send(res, 200, chView(ch, u));
    if (!ch.st[u.uid]) { ch.st[u.uid] = Date.now(); await store.set(chKey(ch.code), ch, CH_TTL); }
    return send(res, 200, Object.assign(chView(ch, u), { questions: ch.refs.map((r) => { const q = bank.fromRef(r); return Object.assign(publicQ(q), { topic: q.topic, level: q.level, levelName: bank.LEVELS[q.level], domainName: bank.DOMAINS[q.domain] }); }), started: ch.st[u.uid] }));
  }
  if (req.method === 'POST' && p === '/api/challenge/submit') {
    const body = await readBody(req);
    const ch = await store.get(chKey(cleanCode(body.code)));
    if (!ch) return fail(res, 404, 'That challenge has ended or the code is wrong.');
    if (ch.res.some((r) => r.uid === u.uid)) return send(res, 200, chView(ch, u));
    const start = ch.st[u.uid]; if (!start) return fail(res, 400, 'Start the challenge first.');
    const ans = Array.isArray(body.answers) ? body.answers : [];
    const qs = ch.refs.map((r) => bank.fromRef(r));
    const items = qs.map((q, i) => { const a = ans[i] == null || ans[i] === '' ? null : String(ans[i]).slice(0, 12); return { q, a, ok: bank.isCorrect(q, a) }; });
    const ms = Math.min(Date.now() - start, CH_SECONDS * 1000);
    ch.res.push({ uid: u.uid, name: u.name, right: items.filter((x) => x.ok).length, ms, at: Date.now() });
    if (ch.res.length > 200) ch.res = ch.res.slice(0, 200);
    await store.set(chKey(ch.code), ch, CH_TTL);
    for (const x of items) { if (x.a !== null) addStat(u, x.q, x.ok); if (!x.ok && x.a !== null) addMistake(u, x.q, x.a, ch.asg ? 'class' : 'challenge'); }
    if (ch.asg) { try { await recordAssignment(u, ch.asg, { right: items.filter((x) => x.ok).length, n: items.length, ms, q: ch.refs.map((r, i) => [r, items[i].a]) }); } catch (e) { console.warn('assignment', e.message); } }
    if (ch.by !== u.uid) u.chs = [ch.code].concat((u.chs || []).filter((c) => c !== ch.code)).slice(0, 20);
    addActivity(u); await saveUser(u);
    return send(res, 200, Object.assign(chView(ch, u), { review: items.map((x) => lockReview(reviewQ(x.q, x.a), hasPro(u))) }));
  }
  if (req.method === 'GET' && p === '/api/challenges') {
    const out = [];
    for (const code of (u.chs || []).slice(0, 10)) { const ch = await store.get(chKey(code)); if (ch) out.push(chView(ch, u)); }
    return send(res, 200, { challenges: out });
  }

  return fail(res, 404, 'Not found');
}

// the session secret: from SESSION_SECRET, or made once and kept in the store so sign-ins survive restarts
async function init() {
  if (!PUSH.publicKey()) await PUSH.init();
  if (SECRET) return;
  await store.add('config:secret', crypto.randomBytes(32).toString('base64url'));
  SECRET = await store.get('config:secret');
}
// ---------- reminders for a mock left unfinished ----------
// When a student leaves a mock and doesn't come back within an hour, they get a phone notification (with a badge on the app icon)
// and, if they linked the bot, a Telegram message. At most 3 reminders per mock, none after 7 days. Runs while the server is awake.
function reminderText(mock) {
  const a = activeSummary(mock), min = Math.ceil(a.secondsLeft / 60);
  return { title: 'Your SAT mock is waiting', body: `You stopped at question ${a.cur + 1} of Module ${a.stage}, with ${min} ${min === 1 ? 'minute' : 'minutes'} left. Pick up right where you left off.` };
}
async function remindTick(now) {
  now = now || Date.now(); let sent = 0;
  for (const k of await store.keys('rq:')) {
    const uid = k.slice(3), mid = await store.get(k);
    const [u, mock] = await Promise.all([getUser(uid), mid ? store.get(mockKey(mid)) : null]);
    if (!u || !mock || mock.done || u.active !== mock.id || mock.reminded || now - mock.created > 7 * 864e5) { await store.del(k); continue; }
    const p = mock['prog' + mock.stage];
    const last = Math.max(p && p.at ? p.at : 0, mock.stage === 1 ? mock.start1 : mock.start2 || 0);
    if (now - last < REMIND_AFTER) continue;
    await store.del(k);
    if ((mock.rcount || 0) >= 3) continue;
    const t = reminderText(mock); let any = false;
    const subs = u.push || []; const keep = [];
    for (const sub of subs) {
      const r = await PUSH.send(sub, { title: t.title, body: t.body, url: '/#home', tag: 'mock-' + mock.id, badge: 1 });
      if (r !== 'gone') keep.push(sub); if (r === 'ok') any = true;
    }
    if (keep.length !== subs.length) { u.push = keep; await saveUser(u); }
    if (BOT && BOT.ready && u.tg && u.tg.chat && u.tg.on !== false) {
      try { await BOT.sendText(u.tg.chat, `<b>${t.title}</b>\n${t.body}`, { reply_markup: BOT.appButton('Continue my mock', '#home') }); any = true; }
      catch (e) { console.warn('telegram reminder', e.message); }
    }
    mock.reminded = now; mock.rcount = (mock.rcount || 0) + 1; await store.set(mockKey(mock.id), mock);
    if (any) sent++;
  }
  if (sent) console.log('Mock reminders sent:', sent);
  return sent;
}
// ---------- AI tutor: why the student's own wrong answer is wrong (Google Gemini, free tier) ----------
// Turned on by GEMINI_API_KEY on Render. Without it, the tutor button never shows.
// Only the question, the choices, the solution and the student's answer are sent: no name, username or account details.
const TUTOR_KEY = env.GEMINI_API_KEY || '';
// models to try in order: GEMINI_MODEL if set, then Google's current Flash-Lite models. A model Google has retired is skipped.
const TUTOR_MODELS = [...new Set([/^[\w.-]+$/.test(env.GEMINI_MODEL || '') ? env.GEMINI_MODEL : null, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'].filter(Boolean))];
let TUTOR_MODEL = TUTOR_MODELS[0];
const TUTOR_STATUS = { lastOk: null, lastError: null }; // shown to the owner on /admin
const TUTOR_PER_DAY = 5, TUTOR_PER_DAY_PRO = 15;
const TUTOR_DAILY_CAP = Math.max(1, Number(env.TUTOR_DAILY_CAP) || 300); // all students together, to stay inside the free daily limit
const tutorOn = () => !!TUTOR_KEY;
function tutorLeft(u) { const t = u.tutor && u.tutor.day === dayOf(Date.now()) ? u.tutor.n : 0; return Math.max(0, (isPro(u) ? TUTOR_PER_DAY_PRO : TUTOR_PER_DAY) - t); }
const TEX_WORDS = [[/\\le(?![a-z])/g, '\u2264'], [/\\ge(?![a-z])/g, '\u2265'], [/\\ne(?![a-z])/g, '\u2260'], [/\\cdot/g, '\u00B7'], [/\\times/g, '\u00D7'], [/\\circ/g, '\u00B0'], [/\\pi/g, '\u03C0'], [/\\left|\\right/g, '']];
const tutorPlain = (h) => TEX_WORDS.reduce((t, [re, to]) => t.replace(re, to), String(h || '')).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').trim();
function tutorPrompt(q, resp) {
  const L = ['A', 'B', 'C', 'D'];
  const lines = ['You are a friendly SAT Math tutor. A student answered this digital SAT question incorrectly.', '', 'Question:', tutorPlain(q.stem)];
  if (q.table) lines.push('Table: ' + JSON.stringify(q.table).slice(0, 800));
  if (q.fig) lines.push('(The question also shows a figure. Rely on the solution below for what it shows.)');
  if (q.type === 'mc') { lines.push('', 'Choices:'); q.choices.forEach((c, i) => lines.push(L[i] + ') ' + tutorPlain(c))); lines.push('', 'Correct answer: ' + L[q.key] + ') ' + tutorPlain(q.choices[q.key]), "Student's answer (wrong): " + L[Number(resp)] + ') ' + tutorPlain(q.choices[Number(resp)])); }
  else lines.push('', 'Correct answer: ' + bank.keyLabel(q), "Student's answer (wrong): " + resp);
  lines.push('', 'Official solution:', ...(q.explain || []).map((x, i) => (i + 1) + '. ' + tutorPlain(x)));
  if (q.why && q.type === 'mc' && q.why[Number(resp)]) lines.push('', 'Known reason students pick this answer: ' + tutorPlain(q.why[Number(resp)]));
  lines.push('', "Explain to the student, in 3 to 5 short sentences, the most likely mistake that leads to their answer, and then how to reach the correct answer. Speak to them as \"you\". Use the same numbers as the question. The correct answer and the official solution above are checked and always right: never say the student's answer is right, never name another choice as correct, and follow the official solution. Write plain text only: no markdown, no headings, no lists. Write any math inline between \\( and \\), in LaTeX.");
  return lines.join('\n');
}
// a quick guard: an explanation that names a different correct choice, or calls the student's choice right, is not shown
function tutorContradicts(q, resp, text) {
  if (q.type !== 'mc') return false;
  const L = ['A', 'B', 'C', 'D'], key = L[q.key], mine = L[Number(resp)];
  const said = [...text.matchAll(/(?:correct|right) (?:answer|choice|option) (?:is|would be|should be)\s*\(?([A-D])\b/gi)].map((m) => m[1].toUpperCase());
  if (said.some((x) => x !== key)) return true;
  if (new RegExp(`\\b(?:choice|answer|option)\\s*\\(?${mine}\\)?\\s+is\\s+(?:correct|right)`, 'i').test(text)) return true;
  if (/\byour answer (?:is|was) (?:correct|right)/i.test(text)) return true;
  return false;
}
const tutorCacheKey = (ref, resp) => 'tutor:c:' + crypto.createHash('sha1').update(JSON.stringify([ref, String(resp)])).digest('hex').slice(0, 24);
async function tutorExplain(u, q, resp) {
  if (!tutorOn()) return { error: 'The AI tutor is not set up yet.', status: 503 };
  if (resp == null || resp === '' || bank.isCorrect(q, resp)) return { error: 'The AI tutor explains wrong answers only.', status: 400 };
  if (q.type === 'mc' && !(Number(resp) >= 0 && Number(resp) <= 3)) return { error: 'Bad answer', status: 400 };
  const ck = tutorCacheKey(q.ref, resp);
  const cached = await store.get(ck);
  if (cached) return { text: cached, left: tutorLeft(u), cached: true };
  if (!tutorLeft(u)) return { error: `You've used today's ${isPro(u) ? TUTOR_PER_DAY_PRO : TUTOR_PER_DAY} AI tutor explanations. They come back tomorrow.`, status: 429, limit: true };
  const day = dayOf(Date.now());
  if (Number(await store.get('tutor:n:' + day)) >= TUTOR_DAILY_CAP) return { error: 'The AI tutor is very busy today. Please try again tomorrow.', status: 429 };
  let text = '';
  const fail = (status, msg, owner) => { TUTOR_STATUS.lastError = { at: Date.now(), status, model: TUTOR_MODEL, msg: owner }; console.warn('tutor', status, owner); return { error: msg, status: 502 }; };
  try {
    let r, j;
    for (let k = TUTOR_MODELS.indexOf(TUTOR_MODEL); k < TUTOR_MODELS.length; k++) {
      TUTOR_MODEL = TUTOR_MODELS[Math.max(0, k)];
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20e3);
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${TUTOR_MODEL}:generateContent`, {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': TUTOR_KEY },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: tutorPrompt(q, resp) }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 400 } }) });
      clearTimeout(tm);
      j = await r.json().catch(() => ({}));
      if (r.status === 404 && k + 1 < TUTOR_MODELS.length) { console.warn('tutor: model', TUTOR_MODEL, 'not available, trying the next one'); continue; } // a retired model
      break;
    }
    if (!r.ok) {
      const gm = (j && j.error && j.error.message) || '';
      if (r.status === 429) return fail(429, 'The AI tutor is very busy right now. Please try again in a minute.', 'Google\'s free limit was reached (429). ' + gm);
      if (r.status === 400 || r.status === 401 || r.status === 403) return fail(r.status, 'The AI tutor is not working right now. Please try again later.', 'Google refused the key (' + r.status + '). Check GEMINI_API_KEY on Render. ' + gm);
      if (r.status === 404) return fail(404, 'The AI tutor is not working right now. Please try again later.', 'Google has no model named ' + TUTOR_MODEL + '. Set GEMINI_MODEL on Render to a current model. ' + gm);
      return fail(r.status, 'The AI tutor could not answer just now. Please try again later.', 'Google answered ' + r.status + '. ' + gm);
    }
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    text = parts.map((x) => x.text || '').join('').replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim().slice(0, 1500);
  } catch (e) { return fail(0, 'The AI tutor could not answer just now. Please try again later.', 'No answer from Google: ' + e.message); }
  if (!text) return fail(200, 'The AI tutor could not answer this one. The step-by-step solution is below.', 'Google sent an empty answer.');
  if (tutorContradicts(q, resp, text)) { TUTOR_STATUS.lastBad = { at: Date.now(), t: q.ref.t }; console.warn('tutor: answer contradicted the key, hidden', q.ref.t, q.ref.s); return { error: "The AI tutor's explanation didn't match the official solution, so it isn't shown. The step-by-step solution below is checked.", status: 502 }; }
  await store.incr('tutor:n:' + day); TUTOR_STATUS.lastOk = { at: Date.now(), model: TUTOR_MODEL };
  u.tutor = { day, n: (u.tutor && u.tutor.day === day ? u.tutor.n : 0) + 1 }; await saveUser(u);
  await store.set(ck, text, 60 * 864e5);
  return { text, left: tutorLeft(u) };
}

// one friendly line for the top of the daily bot message, and the button that goes with it
function nudgeLine(u, now) {
  now = now || Date.now();
  const lastMock = (u.history && u.history[0] && u.history[0].at) || 0;
  const name = (u.name || '').split(' ')[0];
  const hi = name ? `Hey ${tgEsc(name)}` : 'Hey my friend';
  if (!lastMock || now - lastMock > 5 * 864e5) return { text: `\u{1F44B} ${hi}! How about a full mock today? Afterwards we look at your mistakes together, so you know exactly what to practise. \u{1F4CA}`, button: '\u{1F4DD} Take a mock', hash: '#home' };
  const due = mistakeCounts(u).due;
  if (due) return { text: `\u{1F44B} ${hi}! ${due} question${due === 1 ? '' : 's'} from your mistake notebook ${due === 1 ? 'is' : 'are'} ready for a second try. \u{1F4D2} Fixing old mistakes is the fastest way to gain points.`, button: '\u{1F4D2} Open my notebook', hash: '#mistakes' };
  const lines = [`\u{1F31F} ${hi}! Here's today's question. Small steps every day add up. \u{1F4AA}`, `\u{2600}\u{FE0F} ${hi}! A quick one to keep your brain warm: \u{1F9E0}`, `\u{1F680} ${hi}! Ready? Today's question is below.`];
  return { text: lines[Math.floor(now / 864e5) % lines.length], button: null };
}
// ---------- reminders for classroom tasks with a due date ----------
const DUE_HOUR = 17; // Tashkent time
async function dueTick(now) {
  now = now || Date.now();
  if (new Date(now + 5 * 3600e3).getUTCHours() < DUE_HOUR) return 0;
  const day = dayOf(now);
  if (!(await store.add('due:' + day, now))) return 0;
  let sent = 0;
  for (const k of await store.keys('cls:')) {
    const c = await store.get(k); if (!c || !Array.isArray(c.asg)) continue;
    let changed = false;
    for (const a of c.asg) {
      if (!a.due) continue;
      const left = Math.round((Date.parse(a.due + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 864e5);
      if (left < 0 || left > 2) continue;
      a.rem = a.rem || {};
      for (const uid of c.students) {
        if (a.res && a.res[uid]) continue; // done: no more reminders
        if (a.rem[uid] != null && a.rem[uid] <= left) continue; // already reminded at this step
        const u = await getUser(uid); if (!u) continue;
        const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : 'in 2 days';
        const icon = left === 0 ? '\u{23F0}' : left === 1 ? '\u{1F4C5}' : '\u{1F4DD}';
        const text = `${icon} "${a.title}" from ${c.byName} in ${c.name} is due ${when}${left === 0 ? '. There is still time to finish it today!' : '.'}`;
        let ok = false;
        if (BOT && BOT.ready && u.tg && u.tg.chat && u.tg.on !== false) {
          try { await BOT.sendText(u.tg.chat, `<b>${tgEsc(text)}</b>\n\nYour teacher sees your result when you finish. Good luck! \u{1F4AA}`, { reply_markup: BOT.appButton('\u{1F4DA} Open my classroom', '#classes') }); ok = true; }
          catch (e) { console.warn('due reminder', e.message); }
        }
        if (!ok) { u.notices = (u.notices || []).filter((x) => !x.seen && x.asg !== a.id).slice(0, 9); u.notices.unshift({ id: newId(), at: now, title: left === 0 ? 'Due today' : 'Coming up', text: text + ' Your teacher sees your result when you finish.', asg: a.id, link: 'classes' }); await saveUser(u); }
        a.rem[uid] = left; changed = true; sent++;
        await new Promise((r) => setTimeout(r, 40));
      }
    }
    if (changed) await store.set(k, c);
  }
  if (sent) console.log('Due-date reminders sent:', sent);
  return sent;
}
// ---------- "Did you know?": one fact a day with a one-tap guess (facts.js) ----------
const FACTS = require('./facts.js');
const factDayNo = (now) => Math.floor(Date.parse(dayOf(now || Date.now()) + 'T00:00:00Z') / 864e5);
// a fixed mixed order, so history, SAT and test-day facts take turns; the same fact for everyone on the same day
function factRand(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function factShuffle(arr, seed) { const R = factRand(seed); const out = arr.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; }
const FACT_ORDER = factShuffle(FACTS.map((_, i) => i), 20261220);
function factToday(now) {
  const n = factDayNo(now), f = FACTS[FACT_ORDER[((n % FACTS.length) + FACTS.length) % FACTS.length]];
  // the right answer moves around: shuffle the choices the same way all day
  const order = factShuffle(f.choices.map((_, i) => i), n * 7919 + 17);
  return { f, order, day: dayOf(now || Date.now()) };
}
function factView(u, now) {
  const { f, order, day } = factToday(now);
  const mine = u.fact && u.fact.day === day ? u.fact : null;
  const v = { id: f.id, kind: f.kind, q: f.q, choices: order.map((i) => f.choices[i]), answered: !!mine };
  if (mine) Object.assign(v, { pick: mine.pick, answer: order.indexOf(f.a), right: mine.right, story: f.story });
  return v;
}
// a short fact for the bot's daily message, every third day (only facts without math, which Telegram can't show)
function factLine(now) {
  const n = factDayNo(now); if (n % 3) return '';
  const { f } = factToday(now); if (/\\\(/.test(f.story)) return '';
  return `\u{1F4A1} <b>Did you know?</b> ${tgEsc(f.story)}`;
}
// ---------- streak saver: one evening message when a study streak of 2 days or more would end at midnight ----------
const SAVER_HOUR = 20; // Tashkent time
async function pushListAdd(uid) { const l = (await store.get('push:list')) || []; if (!l.includes(uid)) { l.push(uid); await store.set('push:list', l); } }
function saverText(n) {
  return { title: `Keep your ${n}-day streak`, body: `You've studied ${n} days in a row. Today's Daily 5 takes about 5 minutes and keeps the streak alive. It ends at midnight, Tashkent time.` };
}
async function streakSaverTick(now) {
  now = now || Date.now();
  if (new Date(now + 5 * 3600e3).getUTCHours() < SAVER_HOUR) return 0;
  const day = dayOf(now);
  if (!(await store.add('saver:' + day, now))) return 0;
  const ids = new Set([...((await store.get('tg:list')) || []), ...((await store.get('push:list')) || [])]);
  let sent = 0;
  for (const uid of ids) {
    const u = await getUser(uid); if (!u || u.saverOff || u.saverDay === day) continue;
    const ss = studyStreak(u); if (ss.current < 2 || ss.today) continue;
    const t = saverText(ss.current); let any = false;
    const subs = u.push || [], keep = [];
    for (const sub of subs) { const r = await PUSH.send(sub, { title: t.title, body: t.body, url: '/#daily', tag: 'streak-' + day }); if (r !== 'gone') keep.push(sub); if (r === 'ok') any = true; }
    if (keep.length !== subs.length) u.push = keep;
    if (BOT && BOT.ready && u.tg && u.tg.chat && u.tg.on !== false) {
      try { await BOT.sendText(u.tg.chat, `\u{1F525} <b>${t.title}</b> \u{1F525}\n${t.body} \u{1F4AA}`, { reply_markup: BOT.appButton("\u{26A1} Do today's Daily 5", '#daily') }); any = true; }
      catch (e) { console.warn('streak saver', e.message); }
    }
    u.saverDay = day; await saveUser(u);
    if (any) sent++;
    await new Promise((r) => setTimeout(r, 40));
  }
  if (sent) console.log('Streak savers sent:', sent);
  return sent;
}
function startReminders() {
  setInterval(() => dueTick().catch((e) => console.warn('due reminders', e.message)), 10 * 60e3).unref();
  setTimeout(() => dueTick().catch(() => {}), 100e3).unref();
  setInterval(() => streakSaverTick().catch((e) => console.warn('streak saver', e.message)), 10 * 60e3).unref();
  setTimeout(() => streakSaverTick().catch(() => {}), 90e3).unref();
  setInterval(() => remindTick().catch((e) => console.warn('reminders', e.message)), 5 * 60e3).unref();
  setTimeout(() => remindTick().catch(() => {}), 60e3).unref();
}
// ---------- tournament messages in the bot: a reminder 1 hour before it opens, and an announcement the owner sends from /admin ----------
const tashTime = (t) => new Date(t + 5 * 3600e3).toISOString().slice(11, 16);
const tourDayName = () => new Date(TOUR.day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
function tourInfoText() {
  return `${tashTime(TOUR.start)} to ${tashTime(TOUR.end)}`;
}
function tourLine(u, now) { // added to the evening question on the day before and on the day itself
  now = now || Date.now();
  if (now < TOUR.start - 30 * 3600e3 || now >= TOUR.end || (u.tour && u.tour.id === TOUR.id)) return '';
  return now < TOUR.start ? `\u{1F386} <b>Tomorrow: the New Year SAT Math Tournament.</b> One free try, any time from ${tourInfoText()} Tashkent time. The top ${TOUR.top} get certificates.`
    : `\u{1F386} <b>The New Year SAT Math Tournament is open now.</b> You can start until ${tashTime(TOUR.end)} Tashkent time.`;
}
const ANNOUNCE_TEXT = () => `\u{1F386} New Year SAT Math Tournament\n\n${tourDayName()}, Tashkent time. Start any time from ${tourInfoText()}.\n\nOne free try: a full adaptive mock with 44 questions and 70 minutes. Everyone gets the same kinds of questions at the same difficulty. The top ${TOUR.top} get a certificate that anyone can check.\n\nGood luck!`;
async function botRecipients() {
  const out = [];
  for (const uid of (await store.get('tg:list')) || []) { const u = await getUser(uid); if (u && u.tg && u.tg.chat && u.tg.on !== false) out.push(u); }
  return out;
}
const annTexts = () => Object.fromEntries(Object.entries(ANN_KINDS).map(([k, v]) => [k, { title: v.title, text: v.text() }]));
async function botBroadcast(users, text, button, tag, hash) {
  let sent = 0, failed = 0;
  for (const u of users) {
    try { await BOT.sendText(u.tg.chat, text, { reply_markup: BOT.appButton(button, hash || '#tour') }); sent++; }
    catch (e) { failed++; if (/blocked|deactivated|not found/i.test(e.message)) { u.tg.on = false; await saveUser(u); } }
    if (tag) { const st = (await store.get(tag)) || {}; st.sent = sent; st.failed = failed; await store.set(tag, st, 30 * 864e5); }
    await new Promise((r) => setTimeout(r, 60)); // Telegram allows about 30 messages a second
  }
  return { sent, failed };
}
async function tourRemindTick(now) {
  now = now || Date.now();
  if (!BOT || !BOT.ready || now < TOUR.remindAt || now >= TOUR.start) return 0;
  if (!(await store.add('tour:remind:' + TOUR.id, now))) return 0;
  const users = (await botRecipients()).filter((u) => !(u.tour && u.tour.id === TOUR.id));
  const r = await botBroadcast(users, `\u23F0 <b>The New Year SAT Math Tournament opens in 1 hour</b>, at ${tashTime(TOUR.start)} Tashkent time.\n\nYou can start any time until ${tashTime(TOUR.end)} on ${tourDayName()}. One free try, 70 minutes, and the top ${TOUR.top} get certificates.`, 'Open the tournament');
  console.log('Tournament reminders sent:', r.sent);
  return r.sent;
}
// ready texts for the owner's announcement card; nothing is sent until the owner presses Send on /admin
const NEWS_TEXT = () => `\u{1F195} New in SAT math mock: the AI tutor \u{1F916}

Got a question wrong? Tap "Ask the AI tutor" under the solution, and it explains why your answer was wrong and how to get the right one, step by step. \u{1F4A1} You get 5 explanations a day, free.

Also new: a note on why each wrong choice is tempting \u{26A0}\u{FE0F}, a fast way for every question \u{26A1}, and your pacing after each mock \u{23F1}\u{FE0F}.

\u{1F1FA}\u{1F1FF} Yangi: AI ustoz! Javobingiz noto'g'ri bo'lsa, yechim ostidagi "Ask the AI tutor" tugmasini bosing. AI ustoz xatoingizni va to'g'ri yo'lni tushuntirib beradi. Har kuni 5 ta tushuntirish bepul. \u{1F680}`;
const ANN_KINDS = { news: { title: "What's new", button: 'Open SAT math mock', hash: '#home', text: NEWS_TEXT }, tour: { title: 'Tournament', button: 'Open the tournament', hash: '#tour', text: () => ANNOUNCE_TEXT() } };
async function adminAnnounce(body) {
  const tag = 'ann:last';
  const last = (await store.get(tag)) || (await store.get('ann:' + TOUR.id));
  const kind = ANN_KINDS[body.kind] ? body.kind : 'news';
  if (body.action === 'send') {
    if (!BOT || !BOT.ready) return { error: 'The Telegram bot is not running, so nothing was sent.' };
    if (last && last.running && Date.now() - last.at < 30 * 60e3) return { error: 'An announcement is still being sent.' };
    if (last && Date.now() - last.at < 10 * 60e3) return { error: 'You sent one less than 10 minutes ago. Please wait before sending another.' };
    const raw = String(body.text || '').trim().slice(0, 1500);
    if (!raw) return { error: 'Type the announcement first.' };
    const users = await botRecipients();
    const st = { at: Date.now(), text: raw, total: users.length, sent: 0, failed: 0, running: true };
    await store.set(tag, st, 30 * 864e5);
    const html = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    botBroadcast(users, html, ANN_KINDS[kind].button, tag, ANN_KINDS[kind].hash).then(async (r) => { const s2 = (await store.get(tag)) || st; Object.assign(s2, r, { running: false }); await store.set(tag, s2, 30 * 864e5); })
      .catch((e) => console.warn('announcement', e.message));
    return { msg: `Sending to ${users.length} student${users.length === 1 ? '' : 's'} now.`, last: st, recipients: users.length, text: ANN_KINDS[kind].text(), texts: annTexts(), bot: true };
  }
  return { recipients: (await botRecipients()).length, last: last || null, text: ANN_KINDS.news.text(), texts: annTexts(), bot: !!(BOT && BOT.ready), remindAt: TOUR.remindAt };
}
async function startBot() {
  BOT = tgLib.makeBot({ token: env.TELEGRAM_BOT_TOKEN, store, bank, publicUrl: PUBLIC_URL, secret: SECRET, getUser, saveUser, dayOf, pickQuestion: botQuestion, countdownText, santaInfo,
    ownerStats, tourLine, tutorExplain, tutorOn, nudgeLine, factLine, adminIds: String(env.ADMIN_TG_IDS || '').split(/[\s,;]+/).filter((x) => /^\d+$/.test(x)) });
  if (!BOT) return;
  await BOT.init();
  setInterval(() => BOT.tick().catch((e) => console.warn('reminders', e.message)), 10 * 60e3).unref();
  setInterval(() => tourRemindTick().catch((e) => console.warn('tournament reminder', e.message)), 5 * 60e3).unref();
  setTimeout(() => tourRemindTick().catch(() => {}), 40e3).unref();
  setTimeout(() => BOT.tick().catch(() => {}), 30e3).unref();
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) fail(res, 500, 'Something went wrong. Please try again.'); else res.end(); });
});
if (require.main === module) {
  init().then(() => server.listen(PORT, () => {
    startBot().catch((e) => console.warn('bot', e.message));
    startReminders();
    console.log(`SAT math mock on port ${PORT} (data: ${store.kind})`);
    if (store.kind === 'file') console.warn('WARNING: no Upstash settings, so accounts and scores are kept in a file that Render wipes on restart.');
  })).catch((e) => { console.error('Could not start:', e); process.exit(1); });
  const stop = () => { try { store.flush(); } catch (e) {} process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
module.exports = { server, store, init, startBot, countdownText, remindTick, tourRemindTick, streakSaverTick, mistakeCounts, nudgeLine, dueTick, factToday, factLine, FACTS, TOUR, tourLine, _bot: () => BOT, _setBot: (b) => { BOT = b; } };
