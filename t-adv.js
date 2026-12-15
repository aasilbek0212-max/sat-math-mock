/* Advanced Math templates: polynomials, exponents & radicals, functions, exponential models, quadratics. */
'use strict';
const { Fr, num, money, frac, poly, lin, sgn, paren, coef, plane, gcd, round, table, sq, cm } = require('./core.js');
const L = String.raw;
const M = (s) => L`\(${s}\)`;

module.exports = [
  // ---------------- Polynomials ----------------
  { id: 'adv-expand', domain: 'adv', topic: 'Polynomials', skill: 'Multiply binomials', level: 'E',
    gen(R) {
      const a = R.int(1, 5), b = R.nz(-9, 9), c = R.int(1, 5), d = R.nz(-9, 9);
      const A = a * c, B = a * d + b * c, C = b * d;
      return { stem: L`Which expression is equivalent to ${M(L`(${lin(a, b)})(${lin(c, d)})`)}?`,
        answer: M(poly([[A, 'x^2'], [B, 'x'], [C, '']])), wrong: [M(poly([[A, 'x^2'], [C, '']])), M(poly([[A, 'x^2'], [b + d, 'x'], [C, '']])), M(poly([[A, 'x^2'], [-B || 1, 'x'], [-C, '']]))],
        explain: [L`Multiply every term by every term: ${M(L`${coef(a, 'x')}\cdot ${coef(c, 'x')} + ${coef(a, 'x')}\cdot ${paren(d)} + ${paren(b)}\cdot ${coef(c, 'x')} + ${paren(b)}\cdot ${paren(d)}`)}.`, L`Combine the middle terms: ${M(poly([[A, 'x^2'], [B, 'x'], [C, '']]))}.`],
        trap: 'Forgetting the two middle (outer and inner) products is the classic mistake.' };
    } },
  { id: 'adv-combine', domain: 'adv', topic: 'Polynomials', skill: 'Add and subtract polynomials', level: 'E',
    gen(R) {
      const p = R.int(2, 9), q = R.nz(-9, 9), r = R.nz(-9, 9), s = R.nz(-9, 9), e = R.pick([2, 3]);
      const b = p - r, c = q - s;
      return { stem: L`${M(L`(${poly([[p, `x^${e}`], [q, '']])}) - (${poly([[r, `x^${e}`], [s, '']])})`)}<br>The given expression is equivalent to ${M(L`bx^${e} ${c < 0 ? '-' : '+'} ${Math.abs(c)}`)}, where ${M('b')} is a constant. What is the value of ${M('b')}?`,
        answer: num(b), wrong: [num(p + r), num(-b), num(c)], nums: true, spr: b,
        explain: [L`Distribute the minus sign: ${M(poly([[p, `x^${e}`], [q, ''], [-r, `x^${e}`], [-s, '']]))}.`, L`Combine like terms: ${M(poly([[b, `x^${e}`], [c, '']]))}, so ${M(L`b = ${b}`)}.`],
        trap: 'The minus sign applies to every term in the second parentheses.' };
    } },
  { id: 'adv-gcf', domain: 'adv', topic: 'Polynomials', skill: 'Factor a common factor', level: 'E',
    gen(R) {
      const g = R.int(2, 9), a = R.int(2, 7), b = R.nz(-6, 6);
      // g*(a x^2 + b x + 1)
      return { stem: L`Which expression is equivalent to ${M(poly([[g * a, 'x^2'], [g * b, 'x'], [g, '']]))}?`,
        answer: M(L`${g}(${poly([[a, 'x^2'], [b, 'x'], [1, '']])})`), wrong: [M(L`${g}(${poly([[a, 'x^2'], [b, 'x']])})`), M(L`${g}x(${poly([[a, 'x'], [b, '']])}) + ${g}`).replace('+ -', '- '), M(L`${a}x^2(${poly([[g, ''], [b, 'x']])})`)],
        explain: [L`Every coefficient is a multiple of ${M(g)}.`, L`Factor it out: ${M(L`${g}(${poly([[a, 'x^2'], [b, 'x'], [1, '']])})`)}. Check by distributing back.`],
        tip: 'Check a choice fast: plug in x = 1 into the original and the choice; equivalent expressions give the same value.' };
    } },
  { id: 'adv-zeros-cubic', domain: 'adv', topic: 'Polynomials', skill: 'Zeros and coefficients of a polynomial', level: 'H',
    gen(R) {
      const r = R.sample([-7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8], 3);
      const a = -(r[0] + r[1] + r[2]), b = r[0] * r[1] + r[0] * r[2] + r[1] * r[2], c = -r[0] * r[1] * r[2];
      const ask = R.pick(['a', 'c']);
      const ans = ask === 'a' ? a : c;
      return { stem: L`${M(L`g(x) = x^3 + ax^2 + bx + c`)}<br>The function ${M('g')} is defined by the given equation, where ${M('a')}, ${M('b')}, and ${M('c')} are integer constants. The zeros of the function are ${M(r[0])}, ${M(r[1])}, and ${M(r[2])}. What is the value of ${M(ask)}?`,
        answer: num(ans), wrong: [num(-ans), num(ask === 'a' ? b : a), num(ask === 'a' ? -c : -a)], nums: true, spr: ans,
        explain: [L`A cubic with leading coefficient 1 and zeros ${M(L`${r.join(', ')}`)} is ${M(L`(x ${sgn(-r[0])})(x ${sgn(-r[1])})(x ${sgn(-r[2])})`)}.`, L`Expanding gives ${M(poly([[1, 'x^3'], [a, 'x^2'], [b, 'x'], [c, '']]))}.`, L`So ${M(L`${ask} = ${ans}`)}.`],
        tip: 'Shortcut: a = -(sum of zeros) and c = -(product of zeros) when the leading coefficient is 1.' };
    } },
  { id: 'adv-factor-theorem', domain: 'adv', topic: 'Polynomials', skill: 'Factor theorem', level: 'M',
    gen(R) {
      const k = R.nz(-6, 6), v = R.int(1, 9);
      return { stem: L`For the polynomial function ${M('p')}, ${M(L`p(${k}) = 0`)} and ${M(L`p(0) = ${v}`)}. Which of the following must be a factor of ${M('p(x)')}?`,
        answer: M(L`x ${sgn(-k)}`), wrong: [M(L`x ${sgn(k)}`), M(L`x ${sgn(-v)}`), M(L`x ${sgn(v)}`)],
        explain: [L`If ${M(L`p(${k}) = 0`)}, then ${M(k)} is a zero of ${M('p')}.`, L`By the factor theorem, ${M(L`x - (${k}) = x ${sgn(-k)}`)} is a factor.`],
        trap: 'The zero is k, so the factor is (x − k): the sign flips.' };
    } },
  { id: 'adv-rational-sum', domain: 'adv', topic: 'Polynomials', skill: 'Add rational expressions', level: 'H',
    gen(R) {
      const a = R.nz(-7, 7), b = R.except(-7, 7, [a, 0]);
      // 1/(x+a) + 1/(x+b) = (2x + a + b)/((x+a)(x+b))
      const den = poly([[1, 'x^2'], [a + b, 'x'], [a * b, '']]);
      return { stem: L`Which expression is equivalent to ${M(L`\frac{1}{x ${sgn(a)}} + \frac{1}{x ${sgn(b)}}`)}, for ${M('x')} where the expression is defined?`,
        answer: M(L`\frac{${poly([[2, 'x'], [a + b, '']])}}{${den}}`), wrong: [M(L`\frac{2}{2x ${sgn(a + b)}}`), M(L`\frac{2}{${den}}`), M(L`\frac{${poly([[2, 'x'], [a * b, '']])}}{${den}}`)],
        explain: [L`Use the common denominator ${M(L`(x ${sgn(a)})(x ${sgn(b)}) = ${den}`)}.`, L`The numerator becomes ${M(L`(x ${sgn(b)}) + (x ${sgn(a)}) = ${poly([[2, 'x'], [a + b, '']])}`)}.`],
        trap: 'You cannot add fractions by adding numerators and denominators separately.' };
    } },
  // ---------------- Exponents & radicals ----------------
  { id: 'exp-laws', domain: 'adv', topic: 'Exponents & Radicals', skill: 'Laws of exponents', level: 'E',
    gen(R) {
      const a = R.int(2, 9), b = R.int(2, 9), c = R.int(2, 6);
      const e = a + b - c;
      if (e <= 1) return this.gen(R);
      return { stem: L`${M(L`\frac{x^{${a}}\cdot x^{${b}}}{x^{${c}}} = x^{k}`)}<br>The given equation is true for all positive values of ${M('x')}, where ${M('k')} is a constant. What is the value of ${M('k')}?`,
        answer: num(e), wrong: [num(a * b - c), num(a + b + c), num(Math.round((a * b) / c))], nums: true, spr: e,
        explain: [L`When multiplying powers with the same base, add exponents: ${M(L`x^{${a}}\cdot x^{${b}} = x^{${a + b}}`)}.`, L`When dividing, subtract: ${M(L`x^{${a + b} - ${c}} = x^{${e}}`)}, so ${M(L`k = ${e}`)}.`] };
    } },
  { id: 'exp-rational', domain: 'adv', topic: 'Exponents & Radicals', skill: 'Rational exponents', level: 'M',
    gen(R) {
      const n = R.pick([3, 4, 5, 7]), m = R.except(2, 9, [n]); if (gcd(m, n) !== 1) return this.gen(R);
      return { stem: L`Which expression is equivalent to ${M(L`\sqrt[${n}]{x^{${m}}}`)}, where ${M('x > 0')}?`,
        answer: M(L`x^{\frac{${m}}{${n}}}`), wrong: [M(L`x^{\frac{${n}}{${m}}}`), M(L`x^{${m * n}}`), M(L`x^{${m + n}}`)],
        explain: [L`The ${M('n')}th root is the same as the power ${M(L`\frac{1}{n}`)}.`, L`${M(L`\sqrt[${n}]{x^{${m}}} = (x^{${m}})^{\frac{1}{${n}}} = x^{\frac{${m}}{${n}}}`)}.`],
        trap: 'The power goes on top, the root goes on the bottom.' };
    } },
  { id: 'exp-radical-eq', domain: 'adv', topic: 'Exponents & Radicals', skill: 'Radical equations and extraneous roots', level: 'H',
    gen(R) {
      // sqrt(x + a) = x - b. Squaring gives x^2 - (2b+1)x + (b^2 - a) = 0 with roots r1 = b + t (valid) and r2 = b + 1 - t (extraneous when t >= 2)
      const b = R.int(1, 7), t = R.int(2, 6);
      const r1 = b + t, r2 = b + 1 - t, a = b * b - r1 * r2;
      if (r2 + a < 0 || a === 0) return this.gen(R);
      const fac = (r) => (r === 0 ? 'x' : L`(x ${sgn(-r)})`);
      return { stem: L`${M(L`\sqrt{x ${sgn(a)}} = x - ${b}`)}<br>What is the solution to the given equation?`,
        answer: num(r1), wrong: [num(r2), num(b), num(r1 + r2), num(r1 * r2)], nums: true, spr: r1,
        explain: [L`Square both sides: ${M(L`x ${sgn(a)} = (x - ${b})^2 = ${poly([[1, 'x^2'], [-2 * b, 'x'], [b * b, '']])}`)}.`, L`Rearrange: ${M(L`${poly([[1, 'x^2'], [-(2 * b + 1), 'x'], [b * b - a, '']])} = 0`)}, so ${M(L`${fac(r1)}${fac(r2)} = 0`)}.`, L`Check ${M(L`x = ${r2}`)}: the right side is ${M(L`${r2} - ${b} = ${r2 - b}`)}, which is negative, but a square root can't be negative. So it is extraneous. Check ${M(L`x = ${r1}`)}: ${M(L`\sqrt{${r1 + a}} = ${t}`)} and ${M(L`${r1} - ${b} = ${t}`)}. The solution is ${M(L`x = ${r1}`)}.`],
        trap: 'Always plug back in after squaring both sides; squaring can create fake solutions.',
        verify(q) { return Math.sqrt(r1 + a) === r1 - b && !(Math.sqrt(r2 + a) === r2 - b); } };
    } },
  // ---------------- Functions ----------------
  { id: 'fn-evaluate', domain: 'adv', topic: 'Functions', skill: 'Evaluate a function', level: 'E',
    gen(R) {
      const a = R.nz(-4, 5), b = R.nz(-12, 12), k = R.pick([-5, -4, -3, -2, 2, 3, 4, 5]);
      const v = a * k * k + b;
      return { stem: L`The function ${M('f')} is defined by ${M(L`f(x) = ${poly([[a, 'x^2'], [b, '']])}`)}. What is the value of ${M(L`f(${k})`)}?`,
        answer: num(v), wrong: [num(a * k + b), num(-a * k * k + b), num((a * k) * (a * k) + b)], nums: true, spr: v,
        explain: [L`Substitute ${M(L`x = ${k}`)}: ${M(L`f(${k}) = ${cm(a)}(${k})^2 ${b < 0 ? '-' : '+'} ${Math.abs(b)}`)}.`, L`${M(L`(${k})^2 = ${k * k}`)}, so ${M(L`f(${k}) = ${num(a * k * k)} ${b < 0 ? '-' : '+'} ${Math.abs(b)} = ${v}`)}.`],
        trap: 'Square the input first, then multiply by the coefficient. A negative input squared is positive.' };
    } },
  { id: 'fn-solve-input', domain: 'adv', topic: 'Functions', skill: 'Find an input from an output', level: 'E',
    gen(R) {
      const a = R.nz(-8, 9), b = R.int(-20, 20), x = R.nz(-9, 12), out = a * x + b;
      return { stem: L`The function ${M('h')} is defined by ${M(L`h(x) = ${lin(a, b)}`)}. If ${M(L`h(c) = ${out}`)}, what is the value of ${M('c')}?`,
        answer: num(x), wrong: [num(a * out + b), num(out), num(x === 0 ? 2 : -x)], nums: true, spr: x,
        explain: [L`Set ${M(L`${lin(a, b)} = ${out}`)} with ${M('x = c')}.`, L`${M(L`${coef(a, 'c')} = ${out - b}`)}, so ${M(L`c = ${x}`)}.`],
        trap: 'h(c) = value means the OUTPUT is given; solve for the input.' };
    } },
  { id: 'fn-transform', domain: 'adv', topic: 'Functions', skill: 'Transformations of functions', level: 'M',
    gen(R) {
      const a = R.nz(-3, 4), b = R.nz(-9, 9), h = R.nz(-5, 5), k = R.nz(-9, 9), x = R.int(-4, 6);
      const f = (t) => a * t * t + b;
      const v = f(x - h) + k;
      return { stem: L`The function ${M('f')} is defined by ${M(L`f(x) = ${poly([[a, 'x^2'], [b, '']])}`)}. The function ${M('g')} is defined by ${M(L`g(x) = f(x ${sgn(-h)}) ${sgn(k)}`)}. What is the value of ${M(L`g(${x})`)}?`,
        answer: num(v), wrong: [num(f(x + h) + k), num(f(x) - h + k), num(f(x - h) - k)], nums: true, spr: v,
        explain: [L`${M(L`g(${x}) = f(${x} ${sgn(-h)}) ${sgn(k)} = f(${x - h}) ${sgn(k)}`)}.`, L`${M(L`f(${x - h}) = ${cm(a)}(${x - h})^2 ${sgn(b)} = ${f(x - h)}`)}.`, L`So ${M(L`g(${x}) = ${f(x - h)} ${sgn(k)} = ${v}`)}.`] };
    } },
  { id: 'fn-graph-read', domain: 'adv', topic: 'Functions', skill: 'Read values from a graph', level: 'M',
    gen(R) {
      // parabola y = a(x - h)^2 + k with integer vertex, ask f(c) at integer point
      const h = R.int(-3, 3), k = R.int(-4, 2), a = R.pick([1, -1, 0.5]);
      const f = (x) => a * (x - h) ** 2 + k;
      const ok = [];
      for (let x = -6; x <= 6; x++) if (Number.isInteger(f(x)) && Math.abs(f(x)) <= 6 && x !== h) ok.push(x);
      if (ok.length < 2) return this.gen(R);
      const c = R.pick(ok), ask = R.pick(['value', 'vertex']);
      if (ask === 'vertex') {
        return { stem: L`The graph of ${M('y = f(x)')} is shown. For what value of ${M('x')} does ${M('f(x)')} reach its ${a > 0 ? 'minimum' : 'maximum'}?`,
          fig: plane({ xmin: -7, xmax: 7, ymin: -7, ymax: 7, fns: [f] }),
          answer: num(h), wrong: [num(k), num(-h || 1), num(f(0))], nums: true, spr: h,
          explain: [L`The ${a > 0 ? 'lowest' : 'highest'} point of the parabola is the vertex, at ${M(L`(${h}, ${k})`)}.`, L`The ${a > 0 ? 'minimum' : 'maximum'} occurs at ${M(L`x = ${h}`)}. (The ${a > 0 ? 'minimum' : 'maximum'} value itself is ${M(k)}.)`],
          trap: 'Read the question: it asks for the x-value, not the minimum/maximum value.' };
      }
      return { stem: L`The graph of ${M('y = f(x)')} is shown. What is the value of ${M(L`f(${c})`)}?`,
        fig: plane({ xmin: -7, xmax: 7, ymin: -7, ymax: 7, fns: [f], points: [[c, f(c)]] }),
        answer: num(f(c)), wrong: [num(c), num(-f(c) || 3), num(k)], nums: true, spr: f(c),
        explain: [L`${M(L`f(${c})`)} is the ${M('y')}-value of the graph when ${M(L`x = ${c}`)}.`, L`The point on the graph is ${M(L`(${c}, ${f(c)})`)}, so ${M(L`f(${c}) = ${f(c)}`)}.`] };
    } },
  { id: 'fn-define-word', domain: 'adv', topic: 'Functions', skill: 'Write a function from words', level: 'M',
    gen(R) {
      const k = R.int(5, 90);
      return { stem: L`The function ${M('f')} gives the product of a number, ${M('x')}, and a number that is ${k} more than ${M('x')}. Which equation defines ${M('f')}?`,
        answer: M(L`f(x) = x^2 + ${k}x`), wrong: [M(L`f(x) = x^2 + ${k}`), M(L`f(x) = x^2 + x + ${k}`), M(L`f(x) = x^2 + ${k}x + ${k}`)],
        explain: [L`The number that is ${k} more than ${M('x')} is ${M(L`x + ${k}`)}.`, L`The product is ${M(L`x(x + ${k}) = x^2 + ${k}x`)}.`] };
    } },
  // ---------------- Exponential ----------------
  { id: 'expo-doubling', domain: 'adv', topic: 'Exponential Functions', skill: 'Write an exponential model', level: 'E',
    gen(R) {
      const n0 = R.int(40, 400), f = R.pick([[2, 'doubled'], [3, 'tripled']]);
      return { stem: L`At the time of posting a video, a channel had ${n0} subscribers. Each day after the video was posted, the number of subscribers ${f[1]} from the previous day. Which equation gives the number of subscribers, ${M('n')}, ${M('d')} days after the video was posted?`,
        answer: M(L`n = ${n0}(${f[0]})^{d}`), wrong: [M(L`n = (${n0})^{d}`), M(L`n = ${n0}\left(\frac{1}{${f[0]}}\right)^{d}`), M(L`n = ${n0} + ${f[0]}d`)],
        explain: [L`The starting value is ${M(n0)}.`, L`Multiplying by ${M(f[0])} each day is exponential growth with base ${M(f[0])}: ${M(L`n = ${n0}(${f[0]})^{d}`)}.`],
        trap: `"${f[1]}" means multiply each day (exponential), not add a fixed amount (linear).` };
    } },
  { id: 'expo-percent', domain: 'adv', topic: 'Exponential Functions', skill: 'Percent growth and decay models', level: 'M',
    gen(R) {
      const P = R.int(8, 60) * 1000, r = R.int(3, 25), dec = R.chance(0.5);
      const base = num(round(1 + (dec ? -r : r) / 100, 2));
      const what = dec ? ['A car was bought for', 'decreases', 'value'] : ['A town had a population of', 'increases', 'population'];
      return { stem: L`${what[0]} ${dec ? money(P) : num(P)}. Its ${what[2]} ${what[1]} by ${r}% each year. Which function gives the ${what[2]}, ${M('V(t)')}, ${M('t')} years later?`,
        answer: M(L`V(t) = ${num(P)}(${base})^{t}`), wrong: [M(L`V(t) = ${num(P)}(${num(round(1 + (dec ? r : -r) / 100, 2))})^{t}`), M(L`V(t) = ${num(P)}(${num(r / 100)})^{t}`), M(L`V(t) = ${num(P)}(1 ${dec ? '-' : '+'} ${r})^{t}`)],
        explain: [L`A ${r}% ${dec ? 'decrease' : 'increase'} leaves ${dec ? 100 - r : 100 + r}% each year, so the multiplier is ${M(base)}.`, L`${M(L`V(t) = ${num(P)}(${base})^{t}`)}.`] };
    } },
  { id: 'expo-interpret', domain: 'adv', topic: 'Exponential Functions', skill: 'Interpret an exponential model', level: 'M',
    gen(R) {
      const B0 = R.int(10, 90) * 100, k = R.int(2, 6), f = R.pick([[2, 'doubles'], [3, 'triples']]);
      return { stem: L`The estimated number of bacteria in a sample is modeled by ${M(L`B(t) = ${num(B0)}(${f[0]})^{\frac{t}{${k}}}`)}, where ${M('t')} is the number of hours after the sample was taken. Which statement is the best interpretation of the model?`,
        answer: `The number of bacteria ${f[1]} every ${k} hours.`, wrong: [`The number of bacteria ${f[1]} every hour.`, `The number of bacteria increases by ${k} every ${f[0]} hours.`, `The number of bacteria increases by ${num(B0)} every ${k} hours.`],
        explain: [L`The exponent ${M(L`\frac{t}{${k}}`)} increases by 1 each time ${M('t')} increases by ${M(k)}.`, L`Each time the exponent goes up by 1, the amount is multiplied by ${M(f[0])}. So the number ${f[1]} every ${k} hours.`] };
    } },
  { id: 'expo-two-points', domain: 'adv', topic: 'Exponential Functions', skill: 'Exponential function from two values', level: 'H',
    gen(R) {
      const b = R.pick([2, 3, 4, 5]), a = R.int(2, 12), x1 = 1, x2 = R.pick([2, 3]);
      const y1 = a * b ** x1, y2 = a * b ** x2;
      return { stem: L`For the exponential function ${M('f')}, the table shows two values of ${M('x')} and their corresponding values of ${M('f(x)')}. The function is defined by ${M(L`f(x) = ab^{x}`)}, where ${M('a')} and ${M('b')} are positive constants. What is the value of ${M('a + b')}?`,
        table: table([M('x'), M('f(x)')], [[num(x1), num(y1)], [num(x2), num(y2)]]),
        answer: num(a + b), wrong: [num(a * b), num(y1 + b), num(b + y2 / y1)], nums: true, spr: a + b,
        explain: [L`Divide: ${M(L`\frac{f(${x2})}{f(${x1})} = ${x2 - x1 === 1 ? 'b' : `b^{${x2 - x1}}`} = \frac{${num(y2)}}{${num(y1)}} = ${num(y2 / y1)}`)}, so ${M(L`b = ${b}`)}.`, L`Then ${M(L`a\cdot ${b} = ${num(y1)}`)}, so ${M(L`a = ${a}`)}.`, L`${M(L`a + b = ${a + b}`)}.`] };
    } },
  { id: 'expo-equivalent', domain: 'adv', topic: 'Exponential Functions', skill: 'Equivalent exponential forms', level: 'H',
    gen(R) {
      const g = R.pick([1.1, 1.2, 1.3, 0.9, 0.8]), P = R.int(2, 9) * 100;
      const sq = round(g * g, 2);
      return { stem: L`The function ${M(L`f(t) = ${P}(${num(sq)})^{t}`)} models the value of an investment, in dollars, ${M('t')} years after it was made. Which equivalent function shows, as a constant or coefficient, the factor by which the value changes every half year?`,
        answer: M(L`f(t) = ${P}(${num(g)})^{2t}`), wrong: [M(L`f(t) = ${P}(${num(round(sq / 2, 3))})^{2t}`), M(L`f(t) = ${P}(${num(round(sq * sq, 4))})^{\frac{t}{2}}`), M(L`f(t) = ${P / 2}(${num(sq)})^{2t}`)],
        explain: [L`${M(L`(${num(g)})^2 = ${num(sq)}`)}, so ${M(L`(${num(sq)})^{t} = (${num(g)})^{2t}`)}.`, L`In ${M(L`${P}(${num(g)})^{2t}`)}, the exponent goes up by 1 every half year, so ${M(num(g))} is the half-year factor.`] };
    } },
  // ---------------- Quadratics ----------------
  { id: 'quad-solve', domain: 'adv', topic: 'Quadratics', skill: 'Solve a quadratic equation', level: 'E',
    gen(R) {
      const r1 = R.int(1, 12), r2 = -R.int(1, 12);
      return { stem: L`${M(L`${poly([[1, 'x^2'], [-(r1 + r2), 'x'], [r1 * r2, '']])} = 0`)}<br>What is the positive solution to the given equation?`,
        answer: num(r1), wrong: [num(-r2), num(r1 + r2 === r1 ? r1 + 1 : Math.abs(r1 + r2)), num(Math.abs(r1 * r2))], nums: true, spr: r1,
        explain: [L`Factor: find two numbers that multiply to ${M(r1 * r2)} and add to ${M(-(r1 + r2))}: ${M(-r1)} and ${M(-r2)}.`, L`${M(L`(x - ${r1})(x + ${-r2}) = 0`)}, so ${M(L`x = ${r1}`)} or ${M(L`x = ${r2}`)}.`, L`The positive solution is ${M(r1)}.`],
        tip: 'Desmos: graph the left side and read the x-intercepts.' };
    } },
  { id: 'quad-vertex-x', domain: 'adv', topic: 'Quadratics', skill: 'Vertex of a parabola', level: 'M',
    gen(R) {
      const a = R.int(2, 20) * R.sign(), b = R.nz(-60, 60), c = R.int(-20, 20);
      const v = new Fr(-b, 2 * a);
      if (v.d > 4) return this.gen(R);
      return { stem: L`${M(L`f(x) = ${poly([[a, 'x^2'], [b, 'x'], [c, '']])}`)}<br>The function ${M('f')} is defined by the given equation. For what value of ${M('x')} does ${M('f(x)')} reach its ${a > 0 ? 'minimum' : 'maximum'}?`,
        answer: num(v.v), wrong: [num(-v.v === v.v ? v.v + 1 : -v.v), num(round(-b / a, 3)), num(c)], nums: true, spr: v,
        explain: [L`For ${M('ax^2 + bx + c')}, the vertex is at ${M(L`x = -\frac{b}{2a}`)}.`, L`${M(L`x = -\frac{${b}}{2(${a})} = ${v.tex()}`)}${v.isInt() ? '' : L` ${M(L`= ${num(v.v)}`)}`}.`],
        tip: 'Desmos: graph f and click the vertex.' };
    } },
  { id: 'quad-one-solution', domain: 'adv', topic: 'Quadratics', skill: 'Discriminant', level: 'H',
    gen(R) {
      const c = R.pick([4, 9, 16, 25, 36, 49, 64, 81, 100, 121, 144]), a = R.pick([1, 1, 4, 9]);
      const k = 2 * Math.sqrt(a * c);
      return { stem: L`${M(L`${coef(a, 'x^2')} + kx + ${c} = 0`)}<br>In the given equation, ${M('k')} is a positive constant. If the equation has exactly one real solution, what is the value of ${M('k')}?`,
        answer: num(k), wrong: [num(Math.sqrt(a * c)), num(4 * a * c), num(k / 2 + 1)], nums: true, spr: k,
        explain: [L`Exactly one real solution means the discriminant is 0: ${M(L`b^2 - 4ac = 0`)}.`, L`${M(L`k^2 - 4(${a})(${c}) = 0`)}, so ${M(L`k^2 = ${4 * a * c}`)}.`, L`Since ${M('k')} is positive, ${M(L`k = ${k}`)}.`] };
    } },
  { id: 'quad-count-solutions', domain: 'adv', topic: 'Quadratics', skill: 'Number of solutions of a system', level: 'H',
    gen(R) {
      const a = R.int(1, 6), h = R.int(-5, 5), k = R.int(-10, 10), d = R.pick([-3, -2, -1, 0, 1, 2, 3]);
      const line = k + d; // y = line, parabola y = a(x-h)^2 + k
      const n = d > 0 ? 2 : d === 0 ? 1 : 0;
      const A = a, B = -2 * a * h, C = a * h * h + k;
      const labels = ['There are no solutions.', 'There is exactly 1 solution.', 'There are exactly 2 solutions.', 'There are exactly 3 solutions.'];
      return { stem: L`${M(L`y = ${poly([[A, 'x^2'], [B, 'x'], [C, '']])}`)}<br>${M(L`y ${sgn(-line)} = 0`)}<br>How many solutions does the given system of equations have?`,
        answer: labels[n], wrong: labels.filter((_, i) => i !== n), keepOrder: false,
        explain: [L`The second equation is the horizontal line ${M(L`y = ${line}`)}.`, L`Complete the square: ${M(L`y = ${cm(a)}${sq(h)} ${sgn(k)}`)}, so the parabola opens up with its lowest point at ${M(L`y = ${k}`)}.`, n === 2 ? L`The line is above the vertex, so it crosses the parabola twice.` : n === 1 ? L`The line passes through the vertex, so it touches once.` : L`The line is below the lowest point, so it never meets the parabola.`],
        tip: 'Desmos: graph both and count the intersections.' };
    } },
  { id: 'quad-projectile', domain: 'adv', topic: 'Quadratics', skill: 'Interpret a quadratic model', level: 'E',
    gen(R) {
      const v = R.int(8, 30), h0 = R.int(2, 40), ask = R.pick(['start', 'coef']);
      return { stem: L`An object is launched from a platform. The equation ${M(L`h = -4.9t^2 + ${v}t + ${h0}`)} gives the height ${M('h')}, in meters, of the object ${M('t')} seconds after it is launched. Which number represents the height, in meters, from which the object was launched?`,
        answer: M(h0), wrong: [M(0), M(4.9), M(v)], nums: false,
        explain: [L`The launch happens at ${M('t = 0')}.`, L`${M(L`h = -4.9(0)^2 + ${v}(0) + ${h0} = ${h0}`)}, so it was launched from ${M(h0)} meters.`] };
    } },
  { id: 'quad-sum-roots', domain: 'adv', topic: 'Quadratics', skill: 'Sum and product of solutions', level: 'H',
    gen(R) {
      const a = R.int(2, 9), b = R.nz(-40, 40), c = R.nz(-30, -1);
      const prod = R.chance(0.4);
      const v = prod ? new Fr(c, a) : new Fr(-b, a);
      return { stem: L`${M(L`${poly([[a, 'x^2'], [b, 'x'], [c, '']])} = 0`)}<br>What is the ${prod ? 'product' : 'sum'} of the solutions to the given equation?`,
        answer: M(v.tex()), wrong: [M(v.neg().tex()), M(new Fr(prod ? -b : c, a).tex()), M(String(prod ? c : -b))], spr: v,
        explain: [prod ? L`For ${M('ax^2 + bx + c = 0')}, the product of the solutions is ${M(L`\frac{c}{a}`)}.` : L`For ${M('ax^2 + bx + c = 0')}, the sum of the solutions is ${M(L`-\frac{b}{a}`)}.`, L`Here that is ${M(prod ? L`\frac{${c}}{${a}} = ${v.tex()}` : L`-\frac{${b}}{${a}} = ${v.tex()}`)}.`] };
    } },
  { id: 'quad-line-parabola', domain: 'adv', topic: 'Quadratics', skill: 'Solve a linear-quadratic system', level: 'H',
    gen(R) {
      const h = R.int(-4, 6), m = R.nz(-6, 7);
      // y = m(x - h), y = (x - h)^2  -> x - h = 0 or m -> points (h,0), (h+m, m^2)
      const p1 = [h, 0], p2 = [h + m, m * m];
      const pt = (p) => M(L`(${p[0]}, ${p[1]})`);
      const pick = R.chance(0.5) ? p2 : p1;
      return { stem: L`${M(L`y = ${cm(m)}(x ${sgn(-h)})`)}<br>${M(L`y = (x ${sgn(-h)})^2`)}<br>Which ordered pair ${M('(x, y)')} is a solution to the given system of equations?`,
        answer: pt(pick), wrong: [pt([h + m, -m * m]), pt([m, h]), pt([h - m, m * m])],
        explain: [L`Set the right sides equal: ${M(L`(x ${sgn(-h)})^2 = ${cm(m)}(x ${sgn(-h)})`)}.`, L`Let ${M(L`u = x ${sgn(-h)}`)}: ${M(L`u^2 = ${coef(m, 'u')}`)}, so ${M('u = 0')} or ${M(L`u = ${m}`)}.`, L`That gives ${pt(p1)} and ${pt(p2)}; ${pt(pick)} is among the choices.`] };
    } },
  { id: 'quad-vertex-form', domain: 'adv', topic: 'Quadratics', skill: 'Equivalent forms of a quadratic', level: 'M',
    gen(R) {
      const a = R.pick([1, 2, 3, -1, -2]), h = R.nz(-6, 6), k = R.int(-9, 9);
      const B = -2 * a * h, C = a * h * h + k;
      return { stem: L`${M(L`f(x) = ${poly([[a, 'x^2'], [B, 'x'], [C, '']])}`)}<br>Which of the following is an equivalent form of the equation that displays the ${a > 0 ? 'minimum' : 'maximum'} value of ${M('f')} as a constant?`,
        answer: M(L`f(x) = ${a === 1 ? '' : a === -1 ? '-' : a}(x ${sgn(-h)})^2 ${sgn(k)}`), wrong: [M(L`f(x) = ${a === 1 ? '' : a === -1 ? '-' : a}(x ${sgn(h)})^2 ${sgn(k)}`), M(L`f(x) = ${a === 1 ? '' : a === -1 ? '-' : a}(x ${sgn(-h)})^2 ${sgn(C)}`), M(L`f(x) = ${a === 1 ? '' : a === -1 ? '-' : a}(x ${sgn(-h)})^2 ${sgn(-k === k ? k + 1 : -k)}`)],
        explain: [L`Vertex form ${M('a(x - h)^2 + k')} shows the ${a > 0 ? 'minimum' : 'maximum'} value ${M('k')}.`, L`The vertex is at ${M(L`x = -\frac{${B}}{2(${a})} = ${h}`)} and ${M(L`f(${h}) = ${k}`)}.`, L`So ${M(L`f(x) = ${a === 1 ? '' : a === -1 ? '-' : a}(x ${sgn(-h)})^2 ${sgn(k)}`)}.`] };
    } },
  { id: 'quad-zeros-a', domain: 'adv', topic: 'Quadratics', skill: 'Quadratic from its zeros', level: 'H',
    gen(R) {
      const p = R.int(2, 12), q = -R.int(1, 9);
      if (Math.abs(1 - p - q) <= 1) return this.gen(R);
      // f = a(x-p)(x-q), a in {2,3}; b = -a(p+q); a + b = a(1 - p - q)
      const ans = [2, 3].map((a) => a * (1 - p - q));
      return { stem: L`The function ${M('f')} is defined by ${M('f(x) = ax^2 + bx + c')}, where ${M('a')}, ${M('b')}, and ${M('c')} are constants and ${M('1 < a < 4')}. The graph of ${M('y = f(x)')} in the ${M('xy')}-plane passes through the points ${M(L`(${p}, 0)`)} and ${M(L`(${q}, 0)`)}. If ${M('a')} is an integer, what could be the value of ${M('a + b')}?`,
        answer: num(ans[0]), wrong: [num(1 - p - q), num(-ans[0]), num(2 * (p + q))], nums: true, spr: ans,
        explain: [L`The zeros give ${M(L`f(x) = a(x - ${p})(x + ${-q})`)}, so ${M(L`b = -a(${p} + ${paren(q)}) = ${coef(-(p + q), 'a')}`)}.`, L`${M(L`a + b = a(1 - ${paren(p + q)}) = ${coef(1 - p - q, 'a')}`)}.`, L`With ${M('a = 2')} that is ${M(ans[0])}; with ${M('a = 3')} it is ${M(ans[1])}. Either answer is correct.`] };
    } },
  { id: 'adv-abs-value', domain: 'adv', topic: 'Functions', skill: 'Absolute value equations', level: 'M',
    gen(R) {
      const a = R.nz(-15, 15), b = R.int(1, 12);
      return { stem: L`What is the sum of the solutions to ${M(L`|x ${sgn(-a)}| = ${b}`)}?`,
        answer: num(2 * a), wrong: [num(a), num(2 * b), num(0 === 2 * a ? 4 : 0)], nums: true, spr: 2 * a,
        explain: [L`${M(L`x ${sgn(-a)} = ${b}`)} or ${M(L`x ${sgn(-a)} = -${b}`)}.`, L`So ${M(L`x = ${a + b}`)} or ${M(L`x = ${a - b}`)}, and the sum is ${M(2 * a)}.`] };
    } },
];
