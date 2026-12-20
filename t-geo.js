/* Geometry and Trigonometry templates: lines & angles, triangles, trig, circles, area & volume. */
'use strict';
const { Fr, num, frac, round, shape, plane, gcd, sgn, sq } = require('./core.js');
const L = String.raw;
const M = (s) => L`\(${s}\)`;
const pi = (k) => (k === 1 ? L`\pi` : L`${k}\pi`);

module.exports = [
  { id: 'geo-parallel-angles', domain: 'geo', topic: 'Lines & Angles', skill: 'Angles with parallel lines', level: 'E',
    gen(R) {
      const a = R.int(35, 145); if (a === 90) return this.gen(R);
      const same = R.chance(0.5); const x = same ? a : 180 - a;
      // the labeled angle at the upper intersection is the one below line l and right of the transversal
      const obt = a > 90; const U = obt ? [90, 190] : [230, 190], V = obt ? [230, 10] : [90, 10];
      const at = (y) => U[0] + ((U[1] - y) / (U[1] - V[1])) * (V[0] - U[0]);
      const p1 = [at(60), 60], p2 = [at(140), 140];
      const lab2 = same ? [p2[0] - 34, 132] : [p2[0] + 12, 132];
      const fig = shape({ w: 300, h: 200, pts: { P: [20, 60], Q: [280, 60], S: [20, 140], T: [280, 140], U, V },
        segs: [['P', 'Q'], ['S', 'T'], ['U', 'V']],
        text: [[24, 52, 'ℓ', 'start'], [24, 132, 'm', 'start'], [p1[0] + 12, 80, a + '°', 'start'], [lab2[0], lab2[1], 'x°', 'start']] });
      return { stem: L`In the figure, line ${M(L`\ell`)} is parallel to line ${M('m')}, and both are intersected by a third line. What is the value of ${M('x')}?`, fig,
        answer: num(x), wrong: [num(180 - x), num(90 - (a % 90)), num(Math.abs(x - 45))], nums: true, spr: x,
        explain: [same ? L`The marked angles are alternate interior angles: both lie between the parallel lines, on opposite sides of the third line. So they are equal.` : L`The marked angles are same-side interior angles: both lie between the parallel lines, on the same side of the third line. So they add up to ${M(L`180^\circ`)}.`, same ? L`${M(L`x = ${a}`)}.` : L`${M(L`x = 180 - ${a} = ${x}`)}.`] };
    } },
  { id: 'geo-triangle-sum', domain: 'geo', topic: 'Triangles', skill: 'Angle sum of a triangle', level: 'E',
    gen(R) {
      const k = R.int(2, 4), c = R.int(5, 30), A = R.int(30, 80);
      // angles: A, kx, x + c  sum 180 -> (k+1)x = 180 - A - c
      const rest = 180 - A - c; if (rest % (k + 1)) return this.gen(R);
      const x = rest / (k + 1); if (x < 8 || k * x < 15) return this.gen(R);
      return { stem: L`In triangle ${M('ABC')}, the measure of angle ${M('A')} is ${M(L`${A}^\circ`)}, the measure of angle ${M('B')} is ${M(L`${k}x^\circ`)}, and the measure of angle ${M('C')} is ${M(L`(x + ${c})^\circ`)}. What is the value of ${M('x')}?`,
        answer: num(x), wrong: [num(k * x), num(x + c), num(Math.round((180 - A) / (k + 1)))], nums: true, spr: x,
        explain: [L`The angles of a triangle add to ${M(L`180^\circ`)}: ${M(L`${A} + ${k}x + x + ${c} = 180`)}.`, L`${M(L`${k + 1}x = ${rest}`)}, so ${M(L`x = ${x}`)}.`] };
    } },
  { id: 'geo-similar', domain: 'geo', topic: 'Triangles', skill: 'Similar triangles', level: 'M',
    gen(R) {
      const ad = R.int(2, 9), db = R.int(2, 9), de = R.int(3, 12);
      const bc = new Fr(de * (ad + db), ad);
      if (!bc.isInt() && bc.d > 4) return this.gen(R);
      const fig = shape({ w: 300, h: 210, pts: { A: [150, 20], B: [30, 185], C: [270, 185], D: [150 - 120 * ad / (ad + db), 20 + 165 * ad / (ad + db)], E: [150 + 120 * ad / (ad + db), 20 + 165 * ad / (ad + db)] },
        polys: [['A', 'B', 'C']], segs: [['D', 'E']], names: [['A', -4, -6], ['B', -14, 6], ['C', 6, 6], ['D', -16, 4], ['E', 6, 4]] });
      return { stem: L`In triangle ${M('ABC')}, points ${M('D')} and ${M('E')} lie on ${M(L`\overline{AB}`)} and ${M(L`\overline{AC}`)}, respectively, and ${M(L`\overline{DE}`)} is parallel to ${M(L`\overline{BC}`)}. If ${M(L`AD = ${ad}`)}, ${M(L`DB = ${db}`)}, and ${M(L`DE = ${de}`)}, what is the length of ${M(L`\overline{BC}`)}?`, fig,
        answer: M(bc.tex()), wrong: [M(new Fr(de * db, ad).tex()), M(String(de + db)), M(new Fr(de * ad, ad + db).tex())], spr: bc,
        explain: [L`Since ${M(L`DE \parallel BC`)}, triangle ${M('ADE')} is similar to triangle ${M('ABC')}.`, L`${M(L`\frac{BC}{DE} = \frac{AB}{AD} = \frac{${ad + db}}{${ad}}`)}.`, L`${M(L`BC = ${de} \cdot \frac{${ad + db}}{${ad}} = ${bc.tex()}`)}.`],
        trap: 'Use AB (the whole side), not DB, in the ratio.' };
    } },
  { id: 'geo-pythag', domain: 'geo', topic: 'Triangles', skill: 'Pythagorean theorem', level: 'E',
    gen(R) {
      const t = R.pick([[3, 4, 5], [5, 12, 13], [8, 15, 17], [7, 24, 25], [9, 40, 41], [20, 21, 29]]), k = R.int(1, 4);
      const [a, b, c] = t.map((v) => v * k);
      const askLeg = R.chance(0.4);
      return { stem: askLeg ? L`A right triangle has a hypotenuse of length ${c} and one leg of length ${a}. What is the length of the other leg?` : L`A right triangle has legs of lengths ${a} and ${b}. What is the length of the hypotenuse?`,
        answer: num(askLeg ? b : c), wrong: askLeg ? [num(c - a), num(c + a), num(round(Math.sqrt(c * c + a * a), 2))] : [num(a + b), num(round(Math.sqrt(b * b - a * a), 2)), num(Math.round((a + b) / 2))], nums: true, spr: askLeg ? b : c,
        explain: askLeg ? [L`${M(L`a^2 + b^2 = c^2`)}: ${M(L`${a}^2 + b^2 = ${c}^2`)}.`, L`${M(L`b^2 = ${c * c} - ${a * a} = ${b * b}`)}, so ${M(L`b = ${b}`)}.`] : [L`${M(L`c^2 = ${a}^2 + ${b}^2 = ${a * a} + ${b * b} = ${c * c}`)}.`, L`${M(L`c = \sqrt{${c * c}} = ${c}`)}.`] };
    } },
  { id: 'geo-special-right', domain: 'geo', topic: 'Triangles', skill: 'Special right triangles', level: 'M',
    gen(R) {
      const k = R.int(2, 12), type = R.pick(['306090', '454590']);
      if (type === '454590') return { stem: L`In an isosceles right triangle, each leg has length ${k}. What is the length of the hypotenuse?`,
        answer: M(L`${k}\sqrt{2}`), wrong: [M(L`${k}\sqrt{3}`), M(L`${2 * k}`), M(L`\frac{${k}\sqrt{2}}{2}`)],
        explain: [L`A 45°-45°-90° triangle has sides in the ratio ${M(L`1 : 1 : \sqrt{2}`)}.`, L`So the hypotenuse is ${M(L`${k}\sqrt{2}`)}.`] };
      return { stem: L`In right triangle ${M('PQR')}, angle ${M('Q')} is a right angle, the measure of angle ${M('P')} is ${M(L`30^\circ`)}, and ${M(L`QR = ${k}`)}. What is the length of ${M(L`\overline{PQ}`)}?`,
        answer: M(L`${k}\sqrt{3}`), wrong: [M(L`${k}\sqrt{2}`), M(String(2 * k)), M(L`\frac{${k}\sqrt{3}}{3}`)],
        explain: [L`${M('QR')} is opposite the ${M(L`30^\circ`)} angle, so it is the short leg.`, L`In a 30°-60°-90° triangle the sides are ${M(L`x : x\sqrt{3} : 2x`)}, so the long leg ${M('PQ')} is ${M(L`${k}\sqrt{3}`)} and the hypotenuse is ${M(2 * k)}.`] };
    } },
  { id: 'trig-ratio', domain: 'geo', topic: 'Trigonometry', skill: 'Sine, cosine, and tangent', level: 'M',
    gen(R) {
      const t = R.pick([[3, 4, 5], [5, 12, 13], [8, 15, 17], [7, 24, 25], [20, 21, 29]]);
      const [a, b, c] = t; // right angle at C, BC = a (opposite A), AC = b
      const ask = R.pick(['sin A', 'cos A', 'tan A', 'cos B', 'sin B', 'tan B']);
      const val = { 'sin A': [a, c], 'cos A': [b, c], 'tan A': [a, b], 'cos B': [a, c], 'sin B': [b, c], 'tan B': [b, a] }[ask];
      const fig = shape({ w: 280, h: 190, pts: { A: [30, 165], B: [250, 25], C: [250, 165] }, polys: [['A', 'B', 'C']], right: [['C', 'A', 'B']], names: [['A', -14, 6], ['B', 4, -4], ['C', 6, 14]],
        text: [[140, 182, String(b)], [262, 100, String(a), 'start'], [128, 86, String(c)]] });
      const v = new Fr(val[0], val[1]); const fn = '\\' + ask;
      return { stem: L`In right triangle ${M('ABC')}, angle ${M('C')} is a right angle, ${M(L`BC = ${a}`)}, ${M(L`AC = ${b}`)}, and ${M(L`AB = ${c}`)}. What is the value of ${M(fn)}?`, fig,
        answer: M(v.tex()), wrong: [M(new Fr(val[1], val[0]).tex()), M(new Fr(val[0] === a ? b : a, c).tex()), M(new Fr(a, b).tex()), M(new Fr(b, a).tex()), M(new Fr(c, a).tex())], spr: v,
        explain: [L`SOH-CAH-TOA: sine = opposite/hypotenuse, cosine = adjacent/hypotenuse, tangent = opposite/adjacent.`, L`For angle ${M(ask.split(' ')[1])}, ${M(fn + L` = \frac{${val[0]}}{${val[1]}}`)}.`] };
    } },
  { id: 'trig-complement', domain: 'geo', topic: 'Trigonometry', skill: 'Sine and cosine of complementary angles', level: 'H',
    gen(R) {
      const p = R.int(2, 5), q = R.int(1, 4), x = R.int(5, 15);
      const a = p * x + R.int(-10, 10), b0 = 90 - a; // b0 = q x + s
      const s = b0 - q * x; if (a <= 0 || b0 <= 0) return this.gen(R);
      const c = a - p * x;
      return { stem: L`In a right triangle, the two acute angles measure ${M(L`(${p}k ${sgn(c) === ' + 0' ? '' : sgn(c)})^\circ`)} and ${M(L`(${q}k ${sgn(s) === ' + 0' ? '' : sgn(s)})^\circ`)}, so that ${M(L`\sin((${p}k ${sgn(c) === ' + 0' ? '' : sgn(c)})^\circ) = \cos((${q}k ${sgn(s) === ' + 0' ? '' : sgn(s)})^\circ)`)}. What is the value of ${M('k')}?`,
        answer: num(x), wrong: [num(round((90 - c - s) / (p - q === 0 ? 1 : Math.abs(p - q)), 2)), num(a), num(b0)], nums: true, spr: x,
        explain: [L`${M(L`\sin(\theta) = \cos(90^\circ - \theta)`)}, so the two angles add to ${M(L`90^\circ`)}.`, L`${M(L`${p}k ${sgn(c) === ' + 0' ? '' : sgn(c)} + ${q}k ${sgn(s) === ' + 0' ? '' : sgn(s)} = 90`)}, so ${M(L`${p + q}k = ${90 - c - s}`)} and ${M(L`k = ${x}`)}.`] };
    } },
  { id: 'circle-eq-radius', domain: 'geo', topic: 'Circles', skill: 'Equation of a circle (complete the square)', level: 'H',
    gen(R) {
      const h = R.nz(-9, 9), k = R.nz(-9, 9), r = R.int(2, 12);
      const D = -2 * h, E = -2 * k, F = h * h + k * k - r * r;
      return { stem: L`${M(L`x^2 ${sgn(D)}x + y^2 ${sgn(E)}y ${F === 0 ? '' : sgn(F)} = 0`)}<br>The graph of the given equation in the ${M('xy')}-plane is a circle. What is the length of the circle's radius?`,
        answer: num(r), wrong: [num(r * r), num(Math.abs(F) || r + 1), num(Math.abs(h) + Math.abs(k))], nums: true, spr: r,
        explain: [L`Complete the square: ${M(L`(x ${sgn(h * -1)})^2 - ${h * h} + (y ${sgn(-k)})^2 - ${k * k} ${F === 0 ? '' : sgn(F)} = 0`)}.`, L`${M(L`(x ${sgn(-h)})^2 + (y ${sgn(-k)})^2 = ${r * r}`)}, so the radius is ${M(L`\sqrt{${r * r}} = ${r}`)}.`],
        trap: 'The right side is r², not r. Take the square root.' };
    } },
  { id: 'circle-point', domain: 'geo', topic: 'Circles', skill: 'Points on a circle', level: 'M',
    gen(R) {
      const h = R.int(-8, 8), k = R.int(-8, 8), r = R.int(3, 10), sideRight = R.chance(0.5);
      const px = sideRight ? h + r : h - r;
      return { stem: L`In the ${M('xy')}-plane, the graph of ${M(L`${sq(h)} + ${sq(k, 'y')} = ${r * r}`)} is a circle. The point ${M(L`(${px}, c)`)} lies on the circle. What is the value of ${M('c')}?`,
        answer: num(k), wrong: [num(r), num(-k === k ? k + r : -k), num(k + r)], nums: true, spr: k,
        explain: [L`Substitute ${M(L`x = ${px}`)}: ${M(L`(${px - h})^2 + ${sq(k, 'c')} = ${r * r}`)}.`, L`${M(L`${(px - h) ** 2} + ${sq(k, 'c')} = ${r * r}`)}, so ${M(L`${sq(k, 'c')} = 0`)} and ${M(L`c = ${k}`)}.`],
        tip: 'The point is exactly one radius left or right of the center, so it sits level with the center.' };
    } },
  { id: 'circle-basic', domain: 'geo', topic: 'Circles', skill: 'Circumference and area', level: 'E',
    gen(R) {
      const r = R.int(2, 40), ask = R.pick(['diam', 'area']);
      if (ask === 'diam') return { stem: L`A circle has a circumference of ${M(pi(2 * r))} centimeters. What is the diameter, in centimeters, of the circle?`,
        answer: num(2 * r), wrong: [num(r), num(4 * r), num(r * r)], nums: true, spr: 2 * r,
        explain: [L`${M(L`C = \pi d`)}, so ${M(L`\pi d = ${2 * r}\pi`)}.`, L`${M(L`d = ${2 * r}`)}.`] };
      return { stem: L`Circle ${M('T')} has a radius of ${r} millimeters. What is the area, in square millimeters, of circle ${M('T')}?`,
        answer: M(pi(r * r)), wrong: [M(pi(r)), M(pi(2 * r)), M(pi(4 * r))],
        explain: [L`${M(L`A = \pi r^2 = \pi(${r})^2 = ${pi(r * r)}`)}.`] };
    } },
  { id: 'circle-arc', domain: 'geo', topic: 'Circles', skill: 'Arc length and radians', level: 'M',
    gen(R) {
      const r = R.int(3, 18), deg = R.pick([30, 40, 45, 60, 72, 90, 120, 135, 150, 216, 240, 270]);
      const k = new Fr(deg * r, 180); // arc = (deg/360)(2 pi r) = deg r pi / 180
      return { stem: L`A circle has a radius of ${r} inches. A central angle of ${M(L`${deg}^\circ`)} intercepts an arc of length ${M(L`k\pi`)} inches. What is the value of ${M('k')}?`,
        answer: M(k.tex()), wrong: [M(new Fr(deg * r, 360).tex()), M(new Fr(deg * r * r, 360).tex()), M(new Fr(deg, 180).tex())], spr: k,
        explain: [L`Arc length ${M(L`= \frac{${deg}}{360}\cdot 2\pi(${r})`)}.`, L`${M(L`= ${k.tex()}\pi`)}, so ${M(L`k = ${k.tex()}`)}.`] };
    } },
  { id: 'geo-radians', domain: 'geo', topic: 'Circles', skill: 'Convert radians and degrees', level: 'M',
    gen(R) {
      const n = R.int(1, 17), d = R.pick([2, 3, 4, 5, 6, 8, 9, 10, 12, 18]); if (gcd(n, d) !== 1) return this.gen(R);
      const deg = (180 * n) / d;
      return { stem: L`What is the measure, in degrees, of an angle of ${M(L`\frac{${n === 1 ? '' : n}\pi}{${d}}`)} radians?`,
        answer: num(deg), wrong: [num(round((360 * n) / d, 2)), num(round((90 * n) / d, 2)), num(round((n * d * 180) / 3.14, 0))], nums: true, spr: deg,
        explain: [L`${M(L`\pi`)} radians ${M(L`= 180^\circ`)}.`, L`${M(L`\frac{${n === 1 ? '' : n}\pi}{${d}} \cdot \frac{180^\circ}{\pi} = ${num(deg)}^\circ`)}.`] };
    } },
  { id: 'vol-cylinder', domain: 'geo', topic: 'Area & Volume', skill: 'Volume of solids', level: 'E',
    gen(R) {
      const s = R.pick(['cylinder', 'prism', 'cone']);
      if (s === 'prism') { const l = R.int(2, 15), w = R.int(2, 15), h = R.int(2, 15);
        return { stem: L`A right rectangular prism has a length of ${l} centimeters, a width of ${w} centimeters, and a height of ${h} centimeters. What is the volume, in cubic centimeters, of the prism?`,
          answer: num(l * w * h), wrong: [num(l + w + h), num(2 * (l * w + w * h + l * h)), num(l * w)], nums: true, spr: l * w * h,
          explain: [L`${M(L`V = lwh = ${l}\cdot ${w}\cdot ${h} = ${l * w * h}`)}.`] }; }
      const r = R.int(2, 9), h = R.int(2, 15) * (s === 'cone' ? 3 : 1);
      const v = s === 'cone' ? (r * r * h) / 3 : r * r * h;
      return { stem: L`A right circular ${s} has a radius of ${r} feet and a height of ${h} feet. What is the volume, in cubic feet, of the ${s}?`,
        answer: M(pi(v)), wrong: [M(pi(s === 'cone' ? r * r * h : r * h)), M(pi(2 * r * h)), M(pi(s === 'cone' ? r * h : (r * r * h) / (h % 3 === 0 ? 3 : 1) + r))],
        explain: [s === 'cone' ? L`${M(L`V = \frac{1}{3}\pi r^2 h`)} (on the reference sheet).` : L`${M(L`V = \pi r^2 h`)} (on the reference sheet).`, L`${M(s === 'cone' ? L`\frac{1}{3}\pi(${r})^2(${h}) = ${pi(v)}` : L`\pi(${r})^2(${h}) = ${pi(v)}`)}.`] };
    } },
  { id: 'vol-scale', domain: 'geo', topic: 'Area & Volume', skill: 'Scaling area and volume', level: 'H',
    gen(R) {
      const k = R.pick([2, 3, 4, 5]), V = R.int(2, 30), what = R.pick(['volume', 'area']);
      const ans = what === 'volume' ? V * k ** 3 : V * k * k;
      return { stem: what === 'volume' ? L`A cube has a volume of ${V} cubic inches. A second cube has edges that are ${k} times as long as the edges of the first cube. What is the volume, in cubic inches, of the second cube?` : L`A square has an area of ${V} square meters. A second square has sides that are ${k} times as long. What is the area, in square meters, of the second square?`,
        answer: num(ans), wrong: [num(V * k), num(what === 'volume' ? V * k * k : V * k ** 3), num(V + k)], nums: true, spr: ans,
        explain: [what === 'volume' ? L`Scaling every length by ${M(k)} scales volume by ${M(L`${k}^3 = ${k ** 3}`)}.` : L`Scaling every length by ${M(k)} scales area by ${M(L`${k}^2 = ${k * k}`)}.`, L`${M(L`${V} \times ${what === 'volume' ? k ** 3 : k * k} = ${ans}`)}.`] };
    } },
  { id: 'area-rect', domain: 'geo', topic: 'Area & Volume', skill: 'Area and perimeter', level: 'E',
    gen(R) {
      const w = R.int(3, 20), m = R.int(2, 3), c = R.int(1, 8), l = m * w + c;
      return { stem: L`The length of a rectangle is ${c} more than ${m} times its width. The perimeter of the rectangle is ${2 * (l + w)} centimeters. What is the area, in square centimeters, of the rectangle?`,
        answer: num(l * w), wrong: [num(l + w), num(l * l), num(2 * l * w)], nums: true, spr: l * w,
        explain: [L`${M(L`2(w + ${m}w + ${c}) = ${2 * (l + w)}`)}, so ${M(L`${m + 1}w + ${c} = ${l + w}`)} and ${M(L`w = ${w}`)}.`, L`Length ${M(L`= ${m}(${w}) + ${c} = ${l}`)}.`, L`Area ${M(L`= ${l}\times ${w} = ${l * w}`)}.`],
        trap: 'The question asks for area, not width or length.' };
    } },
  { id: 'geo-sphere', domain: 'geo', topic: 'Area & Volume', skill: 'Volume of a sphere', level: 'M',
    gen(R) {
      const r = R.pick([3, 6, 9, 12, 15]);
      const v = (4 * r ** 3) / 3;
      return { stem: L`A sphere has a diameter of ${2 * r} meters. What is the volume, in cubic meters, of the sphere?`,
        answer: M(pi(v)), wrong: [M(pi((4 * (2 * r) ** 3) / 3)), M(pi(4 * r * r)), M(pi(r ** 3))],
        explain: [L`The radius is half the diameter: ${M(L`r = ${r}`)}.`, L`${M(L`V = \frac{4}{3}\pi r^3 = \frac{4}{3}\pi(${r})^3 = ${pi(v)}`)}.`],
        trap: 'The formula uses the radius. Halve the diameter first.' };
    } },
  { id: 'geo-isosceles', domain: 'geo', topic: 'Triangles', skill: 'Isosceles triangles', level: 'M',
    gen(R) {
      const top = 2 * R.int(8, 70); if (top === 60 || top === 72 || 180 - top === (180 - top) / 2) return this.gen(R);
      const base = (180 - top) / 2;
      return { stem: L`In isosceles triangle ${M('JKL')}, ${M(L`JK = JL`)} and the measure of angle ${M('J')} is ${M(L`${top}^\circ`)}. What is the measure, in degrees, of angle ${M('K')}?`,
        answer: num(base), wrong: [num(top), num(180 - top), num(90 - top / 4)], nums: true, spr: base,
        explain: [L`Since ${M('JK = JL')}, the angles opposite those sides, ${M('L')} and ${M('K')}, are equal.`, L`${M(L`2\angle K = 180 - ${top} = ${180 - top}`)}, so ${M(L`\angle K = ${num(base)}^\circ`)}.`] };
    } },
  { id: 'geo-inscribed', domain: 'geo', topic: 'Circles', skill: 'Central and inscribed angles', level: 'H',
    gen(R) {
      const c = 2 * R.int(15, 85); if (c === 90 || c === 120) return this.gen(R); // even, so half is a whole number
      return { stem: L`Points ${M('A')}, ${M('B')}, and ${M('C')} lie on a circle with center ${M('O')}. The measure of central angle ${M('AOB')} is ${M(L`${c}^\circ`)}, and point ${M('C')} is on the major arc ${M('AB')}. What is the measure, in degrees, of inscribed angle ${M('ACB')}?`,
        answer: num(c / 2), wrong: [num(c), num(180 - c), num(360 - c)], nums: true, spr: c / 2,
        explain: [L`An inscribed angle is half of the central angle that intercepts the same arc.`, L`${M(L`\angle ACB = \frac{${c}}{2} = ${c / 2}^\circ`)}.`] };
    } },
];
