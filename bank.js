/* Question bank engine: builds questions from templates, picks mocks, checks answers, scores. */
'use strict';
const { rng, hashStr, Fr, plain, fracPlain, near, round } = require('./core.js');

const TEMPLATES = [].concat(require('./t-alg.js'), require('./t-adv.js'), require('./t-psda.js'), require('./t-geo.js'));
const BY_ID = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));

const DOMAINS = {
  alg: 'Algebra',
  adv: 'Advanced Math',
  psda: 'Problem-Solving and Data Analysis',
  geo: 'Geometry and Trigonometry'
};
const LEVELS = { E: 'Easy', M: 'Medium', H: 'Hard' };
const BANDS = { E: '400–550', M: '550–670', H: '670–800' };
const TOPICS = {}; // domain -> [topic]
for (const t of TEMPLATES) { (TOPICS[t.domain] = TOPICS[t.domain] || []); if (!TOPICS[t.domain].includes(t.topic)) TOPICS[t.domain].push(t.topic); }

const M = (s) => '\\(' + s + '\\)';
const numVal = (s) => Number(String(s).replace(/\{,\}/g, '').replace(/[\\()$]/g, ''));

// typed-answer text for a value (fraction or decimal), or null if it cannot fit the SAT answer box
function sprText(v) {
  const f = v instanceof Fr ? v : null;
  const x = f ? f.v : v;
  const lim = x < 0 ? 6 : 5;
  if (f && !f.isInt()) {
    const t = fracPlain(f.n, f.d); if (t.length <= lim) return t;
    const dec = plain(round(x, 10)); if (dec.replace(/^-?0/, '').length <= lim) return dec; // terminating short decimal
    return null;
  }
  const t = plain(x);
  if (t.length <= lim) return t;
  if (t.replace(/^(-?)0\./, '$1.').length <= lim) return t;
  return null;
}

function make(tid, seed, opts = {}) {
  const t = BY_ID[tid]; if (!t) throw new Error('no template ' + tid);
  let lastErr;
  for (let k = 0; k < 25; k++) {
    try {
      const R = rng((seed + k * 7919) >>> 0);
      const g = t.gen(R);
      // why each wrong option is tempting (why.js), kept only when it lines up with this question's wrong list
      try { let w = WHY[tid]; if (typeof w === 'function') w = w(g); if (Array.isArray(w) && Array.isArray(g.wrong) && w.length === g.wrong.length) g.why = w; } catch (e) {}
      const q = finish(t, g, opts, seed + k * 7919);
      if (q) { if (FAST[tid]) q.fast = FAST[tid]; return q; }
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('could not build ' + tid);
}

// outside math: LaTeX thousands separators and \$ become plain text
function fixText(s) {
  if (s == null) return s;
  return String(s).split(/(\\\(.*?\\\))/s).map((part, i) => (i % 2 ? part : part.replace(/\{,\}/g, ',').replace(/\\\$/g, '$'))).join('');
}
function finish(t, g, opts, seed) {
  g.stem = fixText(g.stem); g.explain = (g.explain || []).map(fixText); g.trap = fixText(g.trap); g.tip = fixText(g.tip);
  if (g.table) g.table = { head: g.table.head.map(fixText), rows: g.table.rows.map((r) => r.map(fixText)) };
  if (!g.nums) { g.answer = fixText(g.answer); g.wrong = (g.wrong || []).map(fixText); }
  const base = { id: t.id + ':' + (seed >>> 0) + (opts.spr ? ':s' : ''), tid: t.id, seed: seed >>> 0, domain: t.domain, topic: t.topic, skill: t.skill, level: t.level,
    stem: g.stem, fig: g.fig || null, table: g.table || null, explain: g.explain || [], trap: g.trap || null, tip: g.tip || null };
  const accept = g.spr == null ? null : (Array.isArray(g.spr) ? g.spr : [g.spr]);
  if (opts.spr && accept) {
    const texts = accept.map(sprText);
    if (texts.every(Boolean)) {
      return Object.assign(base, { type: 'spr', accept: accept.map((v) => (v instanceof Fr ? v.v : v)), keyText: texts.join(' or ') });
    }
    if (opts.strict) return null;
  }
  if (opts.spr && opts.strict) return null; // asked for a typed-answer version only
  if (g.mcOnly === false) return null;
  // multiple choice
  let ans = g.answer, wrong = g.wrong || [];
  const whyOf = new Map(); // choice text -> why it is tempting
  if (g.nums) {
    const a = String(ans);
    const seen = new Set([numVal(a)]); const w = [];
    for (let i = 0; i < wrong.length; i++) { let x = wrong[i]; let v = numVal(x); if (!isFinite(v)) continue; if (Math.abs(v - round(v, 2)) > 1e-9) { v = round(v, 2); x = String(v); } if (seen.has(v)) continue; seen.add(v); w.push(String(x)); if (g.why) whyOf.set(String(x), g.why[i]); if (w.length === 3) break; }
    let off = 1; const av = numVal(a); const step = Number.isInteger(av) ? Math.max(1, Math.round(Math.abs(av) / 10)) : 0.5;
    while (w.length < 3) { for (const v of [av + off * step, av - off * step]) { const vv = round(v, 4); if (w.length < 3 && !seen.has(vv)) { seen.add(vv); w.push(String(vv)); } } off++; }
    const all = [a, ...w].map((s) => ({ s, v: numVal(s) })).sort((p, q) => p.v - q.v);
    const choices = all.map((c) => M(c.s));
    const why = g.why ? all.map((c) => (c.s === a ? null : whyOf.get(c.s) || null)) : null;
    return Object.assign(base, { type: 'mc', choices, key: all.findIndex((c) => c.s === a), keyText: '', why });
  }
  const uniq = []; wrong.forEach((x, i) => { if (x !== ans && !uniq.includes(x)) { uniq.push(x); if (g.why) whyOf.set(x, g.why[i]); } });
  if (uniq.length < 3) return null; // retry with another seed
  const R = rng(seed ^ 0x5bd1e995);
  const order = g.keepOrder ? [ans, ...uniq.slice(0, 3)] : R.shuffle([ans, ...uniq.slice(0, 3)]);
  const why = g.why ? order.map((x) => (x === ans ? null : whyOf.get(x) || null)) : null;
  return Object.assign(base, { type: 'mc', choices: order, key: order.indexOf(ans), why });
}

// what the student sees during a mock (no answer, no explanation)
function publicQ(q) {
  return { id: q.id, type: q.type, stem: q.stem, fig: q.fig, table: q.table, choices: q.choices || null, domain: q.domain };
}
const LETTERS = ['A', 'B', 'C', 'D'];
function keyLabel(q) { return q.type === 'mc' ? LETTERS[q.key] : q.keyText; }

// ---- typed answers: accept fractions, decimals, and SAT-style rounded/truncated decimals ----
function parseTyped(s) {
  s = String(s || '').trim().replace(/\s+/g, '').replace(/,/g, '');
  if (!s) return null;
  if (!/^-?(\d+(\.\d*)?|\.\d+)(\/-?\d+(\.\d*)?)?$/.test(s)) return { bad: true };
  if (s.includes('/')) { const [a, b] = s.split('/').map(Number); if (b === 0) return { bad: true }; return { v: a / b, dec: null, len: s.replace('-', '').length }; }
  const dec = s.includes('.') ? s.split('.')[1].length : 0;
  return { v: Number(s), dec, len: s.replace('-', '').length };
}
function checkTyped(q, s) {
  const p = parseTyped(s); if (!p || p.bad) return false;
  for (const a of q.accept) {
    if (near(p.v, a, 1e-9)) return true;
    if (p.dec != null && p.dec > 0 && p.len >= 5) { // filled the box with a rounded/truncated decimal
      const tol = Math.pow(10, -p.dec);
      if (Math.abs(p.v - a) < tol) return true;
    }
  }
  return false;
}
function isCorrect(q, resp) {
  if (resp == null || resp === '') return false;
  return q.type === 'mc' ? Number(resp) === q.key : checkTyped(q, resp);
}

// ---------------- mock assembly ----------------
// Domain counts per module follow the real test (Algebra 13-15, Advanced 13-15, PSDA 5-7, Geometry 5-7 over 44).
const PLAN = {
  m1: { dom: { alg: 8, adv: 7, psda: 4, geo: 3 }, lev: { E: 7, M: 8, H: 7 } },
  m2hard: { dom: { alg: 7, adv: 8, psda: 3, geo: 4 }, lev: { E: 2, M: 8, H: 12 } },
  m2easy: { dom: { alg: 7, adv: 8, psda: 3, geo: 4 }, lev: { E: 10, M: 9, H: 3 } }
};
const SPR_PER_MODULE = 6;
const LORDER = { E: 0, M: 1, H: 2 };

// a short fingerprint of what the student actually sees (wording, numbers, choices), to never show the same question twice
function fingerprint(q) {
  const txt = [q.stem, q.fig || '', JSON.stringify(q.table || null), (q.choices || []).join('|'), q.keyText || '', q.type].join('#').replace(/\s+/g, '');
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (let i = 0; i < txt.length; i++) { const c = txt.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822507) >>> 0; }
  return (h1.toString(36) + h2.toString(36).slice(0, 3));
}
// options for choosing questions: avoid = template ids to skip if possible, recent = {template id: when last seen (bigger = later)},
// seen = Set of fingerprints the student has already had
function normOpts(o) {
  if (o instanceof Set) return { avoid: o, recent: {}, seen: new Set() };
  o = o || {};
  return { avoid: o.avoid || new Set(), recent: o.recent || {}, seen: o.seen || new Set(), numSeed: o.numSeed };
}
// least recently seen first; never-seen templates come first of all
function freshest(R, pool, o) {
  const score = (t) => (o.avoid.has(t.id) ? 1e15 : 0) + (o.recent[t.id] == null ? -1 : o.recent[t.id]);
  const best = Math.min(...pool.map(score));
  return R.pick(pool.filter((t) => score(t) === best));
}
// a seed for this template whose question the student hasn't seen (tries a few seeds)
function unseenRef(tid, seed, spr, seen) {
  let first = null;
  for (let j = 0; j < 14; j++) {
    const s = (seed + j * 7919) >>> 0;
    if (spr && !tryMake(tid, s, { spr: true, strict: true })) continue;
    const ref = { t: tid, s, p: spr ? 1 : 0 };
    if (!first) first = ref;
    if (!seen.size || !seen.has(fingerprint(fromRef(ref)))) return ref;
  }
  return first || { t: tid, s: seed, p: 0 };
}

function pickModule(seed, planKey, opts) {
  const R = rng(seed);
  const o = normOpts(opts);
  const plan = PLAN[planKey];
  // spread level counts over domains: build a slot list of [domain, level]
  const slots = [];
  const levs = []; for (const [l, n] of Object.entries(plan.lev)) for (let i = 0; i < n; i++) levs.push(l);
  const levShuffled = R.shuffle(levs);
  let i = 0; for (const [d, n] of Object.entries(plan.dom)) for (let k = 0; k < n; k++) slots.push([d, levShuffled[i++]]);
  const used = new Set();
  const chosen = [];
  for (const [d, l] of slots) {
    const tryLevels = l === 'E' ? ['E', 'M', 'H'] : l === 'H' ? ['H', 'M', 'E'] : ['M', R.pick(['E', 'H']), 'E', 'H'];
    let t = null;
    for (const lv of tryLevels) {
      const pool = TEMPLATES.filter((x) => x.domain === d && x.level === lv && !used.has(x.id));
      if (pool.length) { t = freshest(R, pool, o); break; }
    }
    if (!t) continue;
    used.add(t.id); chosen.push(t);
  }
  // order by difficulty (the real test goes roughly easy -> hard), shuffled within a level
  const ordered = R.shuffle(chosen).sort((a, b) => LORDER[a.level] - LORDER[b.level]);
  // choose which questions are typed-answer: prefer ones that support it, spread over the module
  const qs = []; let sprLeft = SPR_PER_MODULE;
  const candidates = R.shuffle(ordered.map((t, k) => k));
  const sprSeed = new Map(); // index -> seed that gives a typed-answer version
  // numSeed (if given) changes only the numbers: the same seed with another numSeed keeps the same question types in the same order
  const ns = o.numSeed != null ? o.numSeed >>> 0 : seed;
  const baseSeed = (k) => (ns * 31 + k * 101 + 7) >>> 0;
  for (const k of candidates) {
    if (sprLeft <= 0) break;
    for (let j = 0; j < 6; j++) { const s = (baseSeed(k) + j * 104729) >>> 0; if (tryMake(ordered[k].id, s, { spr: true, strict: true })) { sprSeed.set(k, s); sprLeft--; break; } }
  }
  ordered.forEach((t, k) => { const ref = sprSeed.has(k) ? unseenRef(t.id, sprSeed.get(k), true, o.seen) : unseenRef(t.id, baseSeed(k), false, o.seen); qs.push(fromRef(ref)); });
  // typed-answer questions sit at the end of each difficulty block, like the real test? Keep order as is.
  return qs;
}
// safe wrapper: make() with strict spr may throw if it cannot; return null
const _make = make;
function tryMake(tid, seed, opts) { try { return _make(tid, seed, opts); } catch (e) { return null; } }

// a question is fully rebuilt from its small reference {t: template id, s: seed, p: 1 if typed-answer}
function fromRef(ref) {
  const q = ref.p ? tryMake(ref.t, ref.s, { spr: true, strict: true }) || _make(ref.t, ref.s, {}) : _make(ref.t, ref.s, {});
  q.ref = { t: ref.t, s: ref.s, p: ref.p ? 1 : 0 };
  return q;
}

function buildModule(seed, planKey, opts) {
  return pickModule(seed, planKey, opts);
}
// one question for practice or the Daily 5: the least recently seen template in the pool, with numbers the student hasn't had
function pickFresh(seed, pool, opts, spr) {
  const R = rng(seed); const o = normOpts(opts);
  if (!pool.length) return null;
  const t = freshest(R, pool, o);
  const wantSpr = spr && !!tryMake(t.id, seed, { spr: true, strict: true });
  return fromRef(unseenRef(t.id, seed, wantSpr, o.seen));
}

// ---------------- scoring ----------------
// A simple item-response model: each question has a difficulty; we estimate ability from all 44 answers
// (a harder module 2 counts for more) and map it to the 200-800 scale.
const DIFF = { E: -1.3, M: 0.1, H: 1.4 };
function scaledScore(items, route) { // items: [{level, correct}]; route: 'm2hard' | 'm2easy'
  if (!items.length) return 200;
  const all = items.every((x) => x.correct), none = items.every((x) => !x.correct);
  let th = 0;
  for (let it = 0; it < 60; it++) {
    let g = -th / 2.2, h = -1 / 2.2; // weak prior keeps estimates finite
    for (const x of items) { const p = 1 / (1 + Math.exp(-1.7 * (th - DIFF[x.level]))); g += 1.7 * ((x.correct ? 1 : 0) - p); h -= 1.7 * 1.7 * p * (1 - p); }
    th -= g / h; th = Math.max(-4, Math.min(4, th));
  }
  let s = 505 + 112 * th;
  if (none) s = 200;
  if (all && items.filter((x) => x.level === 'H').length >= 15) s = 800;
  if (route === 'm2easy') s = Math.min(s, 640); // the easier second module caps the score, like the real test
  return Math.max(200, Math.min(800, Math.round(s / 10) * 10));
}

function routeFromModule1(items) {
  // weighted correctness: hard questions count more
  const w = { E: 1, M: 1.4, H: 1.8 };
  let got = 0, max = 0; for (const x of items) { max += w[x.level]; if (x.correct) got += w[x.level]; }
  return got / max >= 0.55 ? 'm2hard' : 'm2easy';
}

const WHY = require('./why.js');
const FAST = require('./fast.js');
module.exports = { WHY, TEMPLATES, BY_ID, DOMAINS, LEVELS, BANDS, TOPICS, make: (tid, seed, opts) => (opts && opts.strict ? tryMake(tid, seed, opts) : _make(tid, seed, opts)), publicQ, keyLabel, isCorrect, checkTyped, parseTyped, sprText, buildModule, pickFresh, fingerprint, fromRef, scaledScore, routeFromModule1, PLAN };
