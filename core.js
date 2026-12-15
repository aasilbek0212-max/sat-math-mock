/* Question bank core: random numbers, math formatting, figures.
   Every question in this app is generated from a template, so each mock gets fresh numbers
   and every answer is computed by the code, never typed by hand. */
'use strict';

// ---------- seeded random ----------
function rng(seed) {
  let a = (seed >>> 0) || 1;
  const next = () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const R = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    sign: () => (next() < 0.5 ? -1 : 1),
    nz: (lo, hi) => { let v = 0; while (v === 0) v = lo + Math.floor(next() * (hi - lo + 1)); return v; },
    chance: (p) => next() < p,
    shuffle: (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
    sample: (arr, n) => R.shuffle(arr).slice(0, n),
    except: (lo, hi, bad) => { let v; let g = 0; do { v = lo + Math.floor(next() * (hi - lo + 1)); } while (bad.includes(v) && ++g < 200); return v; }
  };
  return R;
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------- number helpers ----------
const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a || 1; };
const lcm = (a, b) => Math.abs(a * b) / gcd(a, b);
const round = (x, d = 0) => { const p = Math.pow(10, d); return Math.round(x * p + (x > 0 ? 1e-9 : -1e-9)) / p; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

// exact fraction
class Fr {
  constructor(n, d = 1) { if (d === 0) throw new Error('zero denominator'); if (d < 0) { n = -n; d = -d; } const g = gcd(n, d); this.n = n / g; this.d = d / g; }
  static of(x) { return x instanceof Fr ? x : new Fr(x, 1); }
  add(o) { o = Fr.of(o); return new Fr(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { o = Fr.of(o); return new Fr(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { o = Fr.of(o); return new Fr(this.n * o.n, this.d * o.d); }
  div(o) { o = Fr.of(o); return new Fr(this.n * o.d, this.d * o.n); }
  neg() { return new Fr(-this.n, this.d); }
  get v() { return this.n / this.d; }
  isInt() { return this.d === 1; }
  eq(o) { o = Fr.of(o); return this.n === o.n && this.d === o.d; }
  tex() { return frac(this.n, this.d); }
}

// number in LaTeX with SAT-style thousands commas
function num(x, d) {
  if (d !== undefined) x = round(x, d);
  if (Math.abs(x) < 1e-12) x = 0;
  let s = String(x);
  if (/e/.test(s)) s = x.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
  let [i, f] = s.split('.');
  const neg = i.startsWith('-'); if (neg) i = i.slice(1);
  if (i.length > 3) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, '{,}');
  return (neg ? '-' : '') + i + (f ? '.' + f : '');
}
// plain-text number (for typed answers & keys)
function plain(x) { if (Math.abs(x) < 1e-12) x = 0; let s = String(round(x, 10)); return s; }
function money(x) { const v = round(x, 2); return '$' + (Number.isInteger(v) ? num(v) : num(v.toFixed(2))).replace(/\{,\}/g, ','); }
// (x - h)^2 written nicely, e.g. sq(0) -> x^2, sq(3) -> (x - 3)^2
const sq = (h, v = 'x') => (h === 0 ? v + '^2' : '(' + v + (h < 0 ? ' + ' + (-h) : ' - ' + h) + ')^2');
const cm = (a) => (a === 1 ? '' : a === -1 ? '-' : String(a));

function frac(n, d = 1) {
  if (d < 0) { n = -n; d = -d; }
  const g = gcd(n, d); n /= g; d /= g;
  if (d === 1) return String(n);
  return (n < 0 ? '-' : '') + '\\frac{' + Math.abs(n) + '}{' + d + '}';
}
// fraction as typed answer string, e.g. "7/3"
function fracPlain(n, d = 1) { if (d < 0) { n = -n; d = -d; } const g = gcd(n, d); n /= g; d /= g; return d === 1 ? String(n) : n + '/' + d; }

// polynomial / linear expression: terms = [[coef, 'x^2'], [coef, 'x'], [coef, '']]
function poly(terms, opts = {}) {
  let out = '';
  for (const [c0, v] of terms) {
    let c = c0;
    if (c instanceof Fr) { if (c.n === 0) continue; }
    else if (c === 0) continue;
    const neg = c instanceof Fr ? c.n < 0 : c < 0;
    const abs = c instanceof Fr ? new Fr(Math.abs(c.n), c.d) : Math.abs(c);
    const absTex = abs instanceof Fr ? abs.tex() : num(abs);
    const one = abs instanceof Fr ? abs.n === 1 && abs.d === 1 : abs === 1;
    const body = v ? ((one ? '' : absTex) + v) : absTex;
    if (!out) out = (neg ? '-' : '') + body;
    else out += (neg ? ' - ' : ' + ') + body;
  }
  return out || '0';
}
const lin = (a, b, x = 'x') => poly([[a, x], [b, '']]);
// signed constant inside parentheses e.g. (x - 3) / (x + 3)
const sgn = (b) => (b === 0 ? '' : b < 0 ? ' - ' + num(-b) : ' + ' + num(b));
const paren = (x) => (x < 0 ? '(' + num(x) + ')' : num(x));
const coef = (a, v) => (a === 1 ? v : a === -1 ? '-' + v : num(a) + v);

// ---------- figures (SVG strings) ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function svgWrap(w, h, inner, label) {
  return `<svg class="fig" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label || 'figure')}" xmlns="http://www.w3.org/2000/svg" font-family="Georgia, serif" font-size="13">${inner}</svg>`;
}
// coordinate plane; opts: {xmin,xmax,ymin,ymax,xstep,ystep, fns:[f], segs, points:[[x,y]], scatter:[[x,y]], bestFit:[m,b], xlabel, ylabel, w,h, firstQuadrant, labels:[[x,y,text]]}
function plane(o) {
  const W = o.w || 300, H = o.h || 300, pad = 34;
  const { xmin, xmax, ymin, ymax } = o;
  const xs = o.xstep || 1, ys = o.ystep || 1;
  const X = (x) => pad + ((x - xmin) / (xmax - xmin)) * (W - pad - 12);
  const Y = (y) => H - pad - ((y - ymin) / (ymax - ymin)) * (H - pad - 12);
  let g = '';
  for (let x = Math.ceil(xmin / xs) * xs; x <= xmax + 1e-9; x += xs) g += `<line x1="${X(x)}" y1="${Y(ymin)}" x2="${X(x)}" y2="${Y(ymax)}" stroke="#dde3ea" stroke-width="1"/>`;
  for (let y = Math.ceil(ymin / ys) * ys; y <= ymax + 1e-9; y += ys) g += `<line x1="${X(xmin)}" y1="${Y(y)}" x2="${X(xmax)}" y2="${Y(y)}" stroke="#dde3ea" stroke-width="1"/>`;
  const ax = Math.min(Math.max(0, ymin), ymax), ay = Math.min(Math.max(0, xmin), xmax);
  g += `<line x1="${X(xmin)}" y1="${Y(ax)}" x2="${X(xmax)}" y2="${Y(ax)}" stroke="#222" stroke-width="1.4"/>`;
  g += `<line x1="${X(ay)}" y1="${Y(ymin)}" x2="${X(ay)}" y2="${Y(ymax)}" stroke="#222" stroke-width="1.4"/>`;
  const lx = o.labelEvery || 1;
  let i = 0;
  for (let x = Math.ceil(xmin / xs) * xs; x <= xmax + 1e-9; x += xs, i++) { if (Math.abs(x) < 1e-9 || i % lx) continue; g += `<text x="${X(x)}" y="${Y(ax) + 15}" text-anchor="middle" font-size="11">${round(x, 4)}</text>`; }
  i = 0;
  for (let y = Math.ceil(ymin / ys) * ys; y <= ymax + 1e-9; y += ys, i++) { if (Math.abs(y) < 1e-9 || i % lx) continue; g += `<text x="${X(ay) - 5}" y="${Y(y) + 4}" text-anchor="end" font-size="11">${round(y, 4)}</text>`; }
  g += `<text x="${X(xmax) - 2}" y="${Y(ax) - 6}" text-anchor="end" font-style="italic">${o.xlabel || 'x'}</text>`;
  g += `<text x="${X(ay) + 6}" y="${Y(ymax) + 12}" font-style="italic">${o.ylabel || 'y'}</text>`;
  if (xmin <= 0 && ymin <= 0) g += `<text x="${X(0) - 5}" y="${Y(0) + 14}" text-anchor="end" font-size="11">O</text>`;
  g += `<clipPath id="c${W}${H}"><rect x="${X(xmin)}" y="${Y(ymax)}" width="${X(xmax) - X(xmin)}" height="${Y(ymin) - Y(ymax)}"/></clipPath>`;
  for (const f of o.fns || []) {
    let d = ''; const n = 240;
    for (let k = 0; k <= n; k++) { const x = xmin + (k / n) * (xmax - xmin); const y = f(x); if (!isFinite(y)) continue; d += (d ? 'L' : 'M') + X(x).toFixed(1) + ' ' + Y(Math.max(ymin - 50 * (ymax - ymin), Math.min(ymax + 50 * (ymax - ymin), y))).toFixed(1); }
    g += `<path d="${d}" fill="none" stroke="#1f5fbf" stroke-width="2.2" clip-path="url(#c${W}${H})"/>`;
  }
  for (const [x, y] of o.scatter || []) g += `<circle cx="${X(x)}" cy="${Y(y)}" r="3.6" fill="#222"/>`;
  if (o.bestFit) { const [m, b] = o.bestFit; g += `<line x1="${X(xmin)}" y1="${Y(m * xmin + b)}" x2="${X(xmax)}" y2="${Y(m * xmax + b)}" stroke="#1f5fbf" stroke-width="2" clip-path="url(#c${W}${H})"/>`; }
  for (const [x, y] of o.points || []) g += `<circle cx="${X(x)}" cy="${Y(y)}" r="4" fill="#1f5fbf"/>`;
  for (const [x, y, t] of o.labels || []) g += `<text x="${X(x) + 6}" y="${Y(y) - 6}" font-size="12">${esc(t)}</text>`;
  return svgWrap(W, H, g, o.alt || 'graph in the xy-plane');
}
// generic polygon figure with labels: pts {A:[x,y]...} in drawing units, sides:[['A','B','label']], marks
function shape(o) {
  const W = o.w || 300, H = o.h || 220;
  let g = '';
  const P = o.pts;
  const xy = (k) => P[k];
  for (const poly of o.polys || []) g += `<polygon points="${poly.map((k) => xy(k).join(',')).join(' ')}" fill="${o.fill || 'none'}" stroke="#222" stroke-width="1.8"/>`;
  for (const [a, b, dash] of o.segs || []) g += `<line x1="${xy(a)[0]}" y1="${xy(a)[1]}" x2="${xy(b)[0]}" y2="${xy(b)[1]}" stroke="#222" stroke-width="1.8" ${dash ? 'stroke-dasharray="5 4"' : ''}/>`;
  for (const c of o.circles || []) g += `<circle cx="${c[0]}" cy="${c[1]}" r="${c[2]}" fill="none" stroke="#222" stroke-width="1.8"/>`;
  for (const [k, dx, dy] of o.names || []) g += `<text x="${xy(k)[0] + dx}" y="${xy(k)[1] + dy}" font-style="italic" font-size="14">${k}</text>`;
  for (const [x, y, t, anchor] of o.text || []) g += `<text x="${x}" y="${y}" text-anchor="${anchor || 'middle'}" font-size="13">${esc(t)}</text>`;
  for (const [k, a, b] of o.right || []) { // right-angle mark at vertex k toward a and b
    const [x, y] = xy(k); const ua = unit(xy(a), [x, y]); const ub = unit(xy(b), [x, y]); const s = 11;
    g += `<polyline points="${x + ua[0] * s},${y + ua[1] * s} ${x + ua[0] * s + ub[0] * s},${y + ua[1] * s + ub[1] * s} ${x + ub[0] * s},${y + ub[1] * s}" fill="none" stroke="#222" stroke-width="1.2"/>`;
  }
  for (const [x, y] of o.dots || []) g += `<circle cx="${x}" cy="${y}" r="3" fill="#222"/>`;
  if (o.note !== false) g += `<text x="${W - 4}" y="${H - 4}" text-anchor="end" font-size="10" fill="#666">Note: Figure not drawn to scale.</text>`;
  return svgWrap(W, H, g, o.alt || 'geometry figure');
}
function unit(p, o) { const dx = p[0] - o[0], dy = p[1] - o[1]; const L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; }

function table(head, rows) { return { head, rows }; }

module.exports = { sq, cm, rng, hashStr, gcd, lcm, round, near, Fr, num, plain, money, frac, fracPlain, poly, lin, sgn, paren, coef, plane, shape, table, svgWrap };
