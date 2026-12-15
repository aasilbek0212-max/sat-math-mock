/* Algebra templates: linear expressions, equations, systems, functions, inequalities. */
'use strict';
const { Fr, num, money, frac, fracPlain, poly, lin, sgn, paren, coef, plane, gcd, round, table } = require('./core.js');
const L = String.raw;
const M = (s) => L`\(${s}\)`;
const NAMES = ['Aziz', 'Maya', 'Lola', 'Daniel', 'Kamila', 'Sardor', 'Nora', 'Omar', 'Priya', 'Leo', 'Dilnoza', 'Ethan', 'Malika', 'Jasur', 'Sofia', 'Timur'];

module.exports = [
  // ---------------- Expressions & linear equations ----------------
  { id: 'alg-distribute', domain: 'alg', topic: 'Expressions', skill: 'Equivalent linear expressions', level: 'E',
    gen(R) {
      const a = R.int(3, 19), b = R.nz(-9, 12);
      return { stem: L`Which expression is equivalent to ${M(L`${a}(x${sgn(b)})`)}?`,
        answer: M(lin(a, a * b)), wrong: [M(lin(a, b)), M(lin(a, a + b)), M(lin(a + b, a * b))],
        explain: [L`Distribute ${M(a)} to both terms inside the parentheses: ${M(L`${a}\cdot x + ${a}\cdot ${paren(b)}`)}.`, L`This gives ${M(lin(a, a * b))}.`],
        trap: 'Multiplying only the first term by the outside number is the most common mistake here.' };
    } },
  { id: 'alg-solve-paren', domain: 'alg', topic: 'Linear Equations', skill: 'Solve a linear equation', level: 'E',
    gen(R) {
      const a = R.int(2, 9), x = R.nz(-8, 15), b = R.nz(-9, 9), c = a * (x + b);
      return { stem: L`${M(L`${a}(x${sgn(b)}) = ${num(c)}`)}<br>What value of ${M('x')} is the solution to the given equation?`,
        answer: num(x), wrong: [num(c / a + b), num(c - b), num(x + 2 * b)].map(String), nums: true, spr: x,
        explain: [L`Divide both sides by ${M(a)}: ${M(L`x${sgn(b)} = ${num(c / a)}`)}.`, L`${b > 0 ? 'Subtract' : 'Add'} ${M(Math.abs(b))}: ${M(L`x = ${num(x)}`)}.`] };
    } },
  { id: 'alg-value-of-multiple', domain: 'alg', topic: 'Linear Equations', skill: 'Find the value of an expression', level: 'M',
    gen(R) {
      const p = R.int(2, 9), q = R.except(2, 9, [p]);
      if (gcd(p, q) !== 1) return this.gen(R);
      const x = q * R.int(2, 12), r = R.int(5, 60), s = (p / q) * x + r, k = R.pick([q, 2 * q, 3 * q]);
      return { stem: L`If ${M(L`${frac(p, q)}x + ${r} = ${num(s)}`)}, what is the value of ${M(coef(k, 'x'))}?`,
        answer: num(k * x), wrong: [num(x), num((s - r) * k), num(k * x + r)], nums: true, spr: k * x,
        explain: [L`Subtract ${M(r)}: ${M(L`${frac(p, q)}x = ${num(s - r)}`)}.`, L`Multiply by ${M(frac(q, p))}: ${M(L`x = ${num(x)}`)}.`, L`So ${M(L`${k}x = ${k}(${num(x)}) = ${num(k * x)}`)}.`],
        tip: 'You can skip finding x: multiply both sides by the number that turns the coefficient into what the question asks for.' };
    } },
  { id: 'alg-solve-for', domain: 'alg', topic: 'Expressions', skill: 'Rearrange a formula', level: 'M',
    gen(R) {
      const k = R.int(2, 7), b = R.int(2, 9);
      return { stem: L`${M(L`x = ${k}a(b + ${b})`)}<br>The given equation relates the positive numbers ${M('a')}, ${M('b')}, and ${M('x')}. Which equation correctly expresses ${M('a')} in terms of ${M('b')} and ${M('x')}?`,
        answer: M(L`a = \frac{x}{${k}(b + ${b})}`), wrong: [M(L`a = \frac{x}{${k}} - (b + ${b})`), M(L`a = \frac{${k}(b + ${b})}{x}`), M(L`a = ${k}x(b + ${b})`)],
        explain: [L`${M('a')} is multiplied by ${M(L`${k}(b + ${b})`)}.`, L`Undo the multiplication by dividing both sides by ${M(L`${k}(b + ${b})`)}: ${M(L`a = \frac{x}{${k}(b + ${b})}`)}.`] };
    } },
  { id: 'alg-ratio-scale', domain: 'alg', topic: 'Expressions', skill: 'Ratios of expressions', level: 'M',
    gen(R) {
      const r = R.int(2, 9), c = R.int(2, 9) * 3, d = R.pick([2, 3, 4, 5]);
      const v = (c * r) / d;
      if (!Number.isInteger(v)) return this.gen(R);
      return { stem: L`If ${M(L`\frac{x}{y} = ${r}`)} and ${M(L`\frac{${c}x}{${d}y} = k`)}, what is the value of ${M('k')}?`,
        answer: num(v), wrong: [num(c * r), num(c / d), num(r * d)], nums: true, spr: v,
        explain: [L`Rewrite: ${M(L`\frac{${c}x}{${d}y} = \frac{${c}}{${d}}\cdot\frac{x}{y}`)}.`, L`Substitute ${M(L`\frac{x}{y} = ${r}`)}: ${M(L`\frac{${c}}{${d}}\cdot ${r} = ${num(v)}`)}.`] };
    } },
  { id: 'alg-string-cut', domain: 'alg', topic: 'Linear Equations', skill: 'Write and solve a linear equation', level: 'E',
    gen(R) {
      const y = R.int(4, 20), m = R.int(2, 4), k = R.int(1, 9), x = m * y + k, L0 = x + y;
      return { stem: L`A piece of string with a length of ${num(L0)} inches is cut into two parts. One part has a length of ${M('x')} inches, and the other part has a length of ${M('y')} inches. The value of ${M('x')} is ${k} more than ${m} times the value of ${M('y')}. What is the value of ${M('x')}?`,
        answer: num(x), wrong: [num(y), num(L0 - k), num(m * L0)], nums: true, spr: x,
        explain: [L`Write two equations: ${M(L`x + y = ${L0}`)} and ${M(L`x = ${m}y + ${k}`)}.`, L`Substitute: ${M(L`${m}y + ${k} + y = ${L0}`)}, so ${M(L`${m + 1}y = ${L0 - k}`)} and ${M(L`y = ${y}`)}.`, L`Then ${M(L`x = ${m}(${y}) + ${k} = ${x}`)}.`],
        trap: 'The question asks for x, not y. Check which variable you solved for.' };
    } },
  { id: 'alg-no-solution', domain: 'alg', topic: 'Linear Equations', skill: 'Equations with no solution', level: 'H',
    gen(R) {
      const a = R.int(2, 7), m = R.int(2, 6), b = R.nz(-9, 9), c = R.except(-30, 30, [m * b, 0]);
      return { stem: L`${M(L`${m}(${a}x${sgn(b)}) = kx${sgn(c)}`)}<br>In the given equation, ${M('k')} is a constant. The equation has no solution. What is the value of ${M('k')}?`,
        answer: num(m * a), wrong: [num(a), num(m + a), num(c)], nums: true, spr: m * a,
        explain: [L`Expand the left side: ${M(lin(m * a, m * b))}.`, L`A linear equation has no solution when both sides have the same ${M('x')}-coefficient but different constants.`, L`The constants are ${M(m * b)} and ${M(c)}, which are different, so ${M(L`k = ${m * a}`)}.`],
        tip: 'Same slope, different constant = no solution. Same slope and same constant = infinitely many solutions.' };
    } },
  { id: 'alg-infinite-solutions', domain: 'alg', topic: 'Linear Equations', skill: 'Equations with infinitely many solutions', level: 'H',
    gen(R) {
      const a = R.int(2, 6), b = R.nz(-8, 8), m = R.int(2, 5);
      return { stem: L`${M(L`${m}(${lin(a, b)}) + ${a}x = px + q`)}<br>In the given equation, ${M('p')} and ${M('q')} are constants. If the equation has infinitely many solutions, what is the value of ${M('p + q')}?`,
        answer: num(m * a + a + m * b), wrong: [num(m * a + m * b), num(m * a + a), num(a + b)], nums: true, spr: m * a + a + m * b,
        explain: [L`Simplify the left side: ${M(L`${lin(m * a, m * b)} + ${a}x = ${lin(m * a + a, m * b)}`)}.`, L`Infinitely many solutions means both sides are identical, so ${M(L`p = ${m * a + a}`)} and ${M(L`q = ${m * b}`)}.`, L`${M(L`p + q = ${m * a + a + m * b}`)}.`] };
    } },
  // ---------------- Systems ----------------
  { id: 'sys-solve', domain: 'alg', topic: 'Linear System of Equations', skill: 'Solve a system of equations', level: 'E',
    gen(R) {
      const x = R.nz(-6, 9), y = R.nz(-6, 9), a = R.int(1, 5), b = R.nz(-4, 5), c = R.int(1, 4);
      if (a * (-1) - b * c === 0) return this.gen(R);
      const e1 = a * x + b * y, e2 = c * x - y, ask = R.pick(['x', 'y']);
      const ans = ask === 'x' ? x : y;
      return { stem: L`${M(L`${poly([[a, 'x'], [b, 'y']])} = ${e1}`)}<br>${M(L`${poly([[c, 'x'], [-1, 'y']])} = ${e2}`)}<br>The solution to the given system of equations is ${M('(x, y)')}. What is the value of ${M(ask)}?`,
        answer: num(ans), wrong: [num(ask === 'x' ? y : x), num(x + y), num(-ans)], nums: true, spr: ans,
        explain: [L`From the second equation, ${M(L`y = ${lin(c, -e2)}`)}.`, L`Substitute into the first: ${M(L`${coef(a, 'x')} ${b < 0 ? '-' : '+'} ${Math.abs(b) === 1 ? '' : Math.abs(b)}(${lin(c, -e2)}) = ${e1}`)}, which gives ${M(L`x = ${x}`)}.`, L`Then ${M(L`y = ${c}(${x}) - ${paren(e2)} = ${y}`)}.`, L`So ${M(L`${ask} = ${ans}`)}.`],
        tip: 'Desmos: type both equations and click the intersection point.' };
    } },
  { id: 'sys-tickets', domain: 'alg', topic: 'Linear System of Equations', skill: 'Systems in context', level: 'M',
    gen(R) {
      const pa = R.int(9, 20), pc = R.int(4, pa - 2), A = R.int(20, 90), C = R.int(20, 90);
      const item = R.pick([['adult', 'child', 'tickets to a school play'], ['large', 'small', 'boxes of cookies'], ['premium', 'regular', 'notebooks']]);
      const tot = A + C, money_ = pa * A + pc * C;
      return { stem: L`A store sold ${tot} ${item[2]}: ${item[0]} ones for ${money(pa)} each and ${item[1]} ones for ${money(pc)} each. The total revenue was ${money(money_)}. How many ${item[0]} ${item[2].split(' ')[0]} were sold?`,
        answer: num(A), wrong: [num(C), num(Math.round(money_ / pa)), num(tot - Math.round(money_ / (pa + pc)))], nums: true, spr: A,
        explain: [L`Let ${M('a')} be the ${item[0]} count and ${M('c')} the ${item[1]} count: ${M(L`a + c = ${tot}`)} and ${M(L`${pa}a + ${pc}c = ${money_}`)}.`, L`Substitute ${M(L`c = ${tot} - a`)}: ${M(L`${pa}a + ${pc}(${tot} - a) = ${money_}`)}, so ${M(L`${pa - pc}a = ${money_ - pc * tot}`)}.`, L`${M(L`a = ${A}`)}.`] };
    } },
  { id: 'sys-no-solution', domain: 'alg', topic: 'Linear System of Equations', skill: 'Systems with no solution', level: 'H',
    gen(R) {
      const a = R.int(2, 9), b = R.nz(-9, 9), c = R.int(1, 40), m = R.pick([2, 3, 4, 5, Fr.of(1).div(2)]);
      const mf = Fr.of(m), d = mf.mul(b);
      if (!d.isInt()) return this.gen(R);
      const e = mf.mul(c).add(R.nz(1, 9)).v;
      const k = mf.mul(a);
      return { stem: L`${M(L`${poly([[a, 'x'], [b, 'y']])} = ${c}`)}<br>${M(L`kx ${d.v < 0 ? '-' : '+'} ${Math.abs(d.v) === 1 ? '' : Math.abs(d.v)}y = ${num(e)}`)}<br>In the given system of equations, ${M('k')} is a constant. If the system has no solution, what is the value of ${M('k')}?`,
        answer: M(k.tex()), wrong: [M(new Fr(a * b, d.v).tex()), M(String(d.v)), M(String(-k.v))].filter((w) => w !== M(k.tex())), spr: k,
        explain: [L`A system of two lines has no solution when the lines are parallel: same ratio of coefficients for ${M('x')} and ${M('y')}, but not the same line.`, L`The ${M('y')}-coefficient changed from ${M(b)} to ${M(d.v)}, a factor of ${M(mf.tex())}.`, L`So ${M('k')} must be ${M(L`${mf.tex()} \cdot ${a} = ${k.tex()}`)}. The constants (${M(c)} times ${M(mf.tex())} is ${M(mf.mul(c).tex())}, not ${M(num(e))}) differ, so the lines are parallel, not the same.`] };
    } },
  { id: 'sys-infinite', domain: 'alg', topic: 'Linear System of Equations', skill: 'Systems with infinitely many solutions', level: 'H',
    gen(R) {
      const a = R.int(1, 6), b = R.int(2, 7), c = R.int(2, 12), m = R.int(2, 5);
      return { stem: L`${M(L`${poly([[a, 'x'], [b, 'y']])} = ${c}`)}<br>${M(L`${m * a}x + ry = s`)}<br>In the given system of equations, ${M('r')} and ${M('s')} are constants. If the system has infinitely many solutions, what is the value of ${M('r + s')}?`,
        answer: num(m * b + m * c), wrong: [num(b + c), num(m * b), num(m * c)], nums: true, spr: m * (b + c),
        explain: [L`Infinitely many solutions means the second equation is a multiple of the first.`, L`The ${M('x')}-coefficient went from ${M(a)} to ${M(m * a)}, so everything is multiplied by ${M(m)}.`, L`${M(L`r = ${m}(${b}) = ${m * b}`)} and ${M(L`s = ${m}(${c}) = ${m * c}`)}, so ${M(L`r + s = ${m * (b + c)}`)}.`] };
    } },
  // ---------------- Linear functions ----------------
  { id: 'lin-slope-points', domain: 'alg', topic: 'Linear Functions', skill: 'Slope from two points', level: 'E',
    gen(R) {
      const x1 = R.int(-8, 6), x2 = R.except(-8, 10, [x1]), y1 = R.int(-9, 9), y2 = R.int(-9, 12);
      const s = new Fr(y2 - y1, x2 - x1);
      return { stem: L`A line in the ${M('xy')}-plane passes through the points ${M(L`(${x1}, ${y1})`)} and ${M(L`(${x2}, ${y2})`)}. What is the slope of the line?`,
        answer: M(s.tex()), wrong: [M(new Fr(x2 - x1, (y2 - y1) || 7).tex()), M(new Fr(y2 + y1, (x2 + x1) || 3).tex()), M(s.neg().tex())], spr: s,
        explain: [L`Slope ${M(L`= \frac{y_2 - y_1}{x_2 - x_1} = \frac{${y2} - ${paren(y1)}}{${x2} - ${paren(x1)}} = \frac{${y2 - y1}}{${x2 - x1}}`)}.`, L`This simplifies to ${M(s.tex())}.`],
        trap: 'Rise over run: the change in y goes on top.' };
    } },
  { id: 'lin-interpret', domain: 'alg', topic: 'Linear Functions', skill: 'Interpret a linear model', level: 'M',
    gen(R) {
      const base = R.int(30, 90), rate = R.int(8, 45), ctx = R.pick([
        ['A plumber charges a fixed fee plus an hourly rate. The total charge, in dollars, for a job that takes', 'h', 'hours', 'the plumber charges per hour', 'the fixed fee for a job'],
        ['A gym charges a one-time sign-up fee plus a monthly fee. The total cost, in dollars, of a membership for', 'm', 'months', 'the gym charges per month', 'the one-time sign-up fee'],
        ['A delivery service charges a base price plus a price per mile. The cost, in dollars, of a delivery of', 'd', 'miles', 'the service charges per mile', 'the base price of a delivery']]);
      const askRate = R.chance(0.5);
      const right = askRate ? `The amount, in dollars, ${ctx[3]}` : `The amount, in dollars, of ${ctx[4]}`;
      const wrongs = askRate ? [`The amount, in dollars, of ${ctx[4]}`, `The total cost, in dollars, for ${ctx[2]} combined`, `The number of ${ctx[2]} for each dollar charged`] : [`The amount, in dollars, ${ctx[3]}`, `The total cost, in dollars, for one of the ${ctx[2]}`, `The number of ${ctx[2]} the customer pays for`];
      return { stem: L`${ctx[0]} ${M(ctx[1])} ${ctx[2]} is given by ${M(L`C = ${base} + ${rate}${ctx[1]}`)}. What is the best interpretation of ${M(askRate ? rate : base)} in this context?`,
        answer: right, wrong: wrongs,
        explain: [L`In ${M(L`C = ${base} + ${rate}${ctx[1]}`)}, the number multiplied by ${M(ctx[1])} is the rate: it is added once for each of the ${ctx[2]}.`, L`The number on its own is charged even when ${M(L`${ctx[1]} = 0`)}, so it is the fixed starting amount.`, L`So ${M(askRate ? rate : base)} is ${right.charAt(0).toLowerCase() + right.slice(1)}.`] };
    } },
  { id: 'lin-two-values', domain: 'alg', topic: 'Linear Functions', skill: 'Build a linear function from values', level: 'M',
    gen(R) {
      const m = R.nz(-6, 7), b = R.int(-15, 20), x1 = R.int(-3, 4), x2 = x1 + R.int(2, 5), x3 = R.except(-6, 12, [x1, x2]);
      const f = (x) => m * x + b;
      return { stem: L`For the linear function ${M('f')}, ${M(L`f(${x1}) = ${f(x1)}`)} and ${M(L`f(${x2}) = ${f(x2)}`)}. What is the value of ${M(L`f(${x3})`)}?`,
        answer: num(f(x3)), wrong: [num(m * x3), num(f(x3) + m), num(f(x2) + x3 - x2)], nums: true, spr: f(x3),
        explain: [L`Slope ${M(L`m = \frac{${f(x2)} - ${paren(f(x1))}}{${x2} - ${paren(x1)}} = ${m}`)}.`, L`Use ${M(L`f(${x1}) = ${f(x1)}`)}: ${M(L`${f(x1)} = ${m}(${x1}) + b`)}, so ${M(L`b = ${b}`)}.`, L`${M(L`f(x) = ${lin(m, b)}`)}, so ${M(L`f(${x3}) = ${m}(${x3}) ${b < 0 ? '-' : '+'} ${Math.abs(b)} = ${f(x3)}`)}.`] };
    } },
  { id: 'lin-perpendicular', domain: 'alg', topic: 'Linear Functions', skill: 'Parallel and perpendicular lines', level: 'H',
    gen(R) {
      const a = R.nz(-5, 6), b = R.nz(-5, 6), c = R.int(-20, 20), px = R.nz(-4, 4) * a, py = R.int(-9, 9);
      // line ax + by = c has slope -a/b; perpendicular slope b/a
      const s = new Fr(b, a), yint = Fr.of(py).sub(s.mul(px));
      const par = R.chance(0.35);
      const sl = par ? new Fr(-a, b) : s; const yi = Fr.of(py).sub(sl.mul(px));
      return { stem: L`Line ${M('p')} is defined by ${M(L`${poly([[a, 'x'], [b, 'y']])} = ${c}`)}. Line ${M('q')} is ${par ? 'parallel' : 'perpendicular'} to line ${M('p')} in the ${M('xy')}-plane and passes through the point ${M(L`(${px}, ${py})`)}. What is the ${M('y')}-coordinate of the ${M('y')}-intercept of line ${M('q')}?`,
        answer: M(yi.tex()), wrong: [M(Fr.of(py).add(sl.mul(px)).tex()), M(Fr.of(py).sub((par ? s : new Fr(-a, b)).mul(px)).tex()), M(new Fr(c, b).tex()), M(yi.neg().tex()), M(Fr.of(px).sub(sl.mul(py)).tex())], spr: yi,
        explain: [L`Rewrite line ${M('p')}: ${M(L`y = ${poly([[new Fr(-a, b), 'x'], [new Fr(c, b), '']])}`)}, so its slope is ${M(new Fr(-a, b).tex())}.`, par ? L`Parallel lines have the same slope, so line ${M('q')} has slope ${M(sl.tex())}.` : L`Perpendicular slopes are negative reciprocals, so line ${M('q')} has slope ${M(sl.tex())}.`, L`Use the point: ${M(L`${py} = ${sl.tex()}(${px}) + b`)}, so ${M(L`b = ${yi.tex()}`)}.`] };
    } },
  { id: 'lin-graph-eq', domain: 'alg', topic: 'Linear Functions', skill: 'Match a graph to its equation', level: 'E',
    gen(R) {
      const m = R.pick([-3, -2, -1, 1, 2, 3, new Fr(1, 2), new Fr(-1, 2), new Fr(2, 3), new Fr(-3, 2)]), b = R.int(-4, 4);
      const mf = Fr.of(m);
      const eq = (mm, bb) => M(L`y = ${poly([[mm, 'x'], [bb, '']])}`);
      return { stem: L`The graph of a line is shown. Which equation defines the line?`,
        fig: plane({ xmin: -6, xmax: 6, ymin: -6, ymax: 6, fns: [(x) => mf.v * x + b] }),
        answer: eq(mf, b), wrong: [eq(mf.neg(), b), eq(mf, -b === b ? b + 2 : -b), eq(new Fr(mf.d, mf.n), b)],
        explain: [L`The line crosses the ${M('y')}-axis at ${M(L`(0, ${b})`)}, so the ${M('y')}-intercept is ${M(b)}.`, L`Moving right ${M(mf.d)}, the line goes ${mf.n > 0 ? 'up' : 'down'} ${M(Math.abs(mf.n))}, so the slope is ${M(mf.tex())}.`, L`The equation is ${eq(mf, b)}.`] };
    } },
  { id: 'lin-table', domain: 'alg', topic: 'Linear Functions', skill: 'Linear function from a table', level: 'M',
    gen(R) {
      const m = R.nz(-5, 8), b = R.int(-12, 20), x0 = R.int(-2, 3), dx = R.int(1, 3);
      const xs = [x0, x0 + dx, x0 + 2 * dx], ys = xs.map((x) => m * x + b);
      const f = (mm, bb) => M(L`f(x) = ${lin(mm, bb)}`);
      return { stem: L`The table shows three values of ${M('x')} and their corresponding values of ${M('f(x)')}, where ${M('f')} is a linear function. Which equation defines ${M('f')}?`,
        table: table([M('x'), M('f(x)')], xs.map((x, i) => [num(x), num(ys[i])])),
        answer: f(m, b), wrong: [f(m * dx === m ? m + 1 : m * dx, ys[0]), f(b, m), f(m, ys[0] === b ? b + m : ys[0])],
        explain: [L`Each time ${M('x')} increases by ${M(dx)}, ${M('f(x)')} changes by ${M(m * dx)}, so the slope is ${M(L`\frac{${m * dx}}{${dx}} = ${m}`)}.`, L`Use the point ${M(L`(${xs[0]}, ${ys[0]})`)}: ${M(L`${ys[0]} = ${m}(${xs[0]}) + b`)}, so ${M(L`b = ${b}`)}.`] };
    } },
  { id: 'lin-model-word', domain: 'alg', topic: 'Linear Functions', skill: 'Write a linear model', level: 'E',
    gen(R) {
      const start = R.int(150, 900), rate = R.int(5, 40), name = R.pick(NAMES);
      const t = R.pick([['saves', 'has', 'dollars in a savings account', 'weeks', 'w', '+'], ['drains', 'has', 'liters of water in a tank', 'minutes', 'm', '-']]);
      const sign = t[5];
      const ans = M(L`y = ${start} ${sign} ${rate}${t[4]}`);
      return { stem: t[0] === 'saves'
        ? L`${name} has ${money(start)} in a savings account and adds ${money(rate)} each week. Which equation gives the amount ${M('y')}, in dollars, in the account after ${M('w')} weeks?`
        : L`A tank holds ${num(start)} liters of water. Water drains from the tank at a constant rate of ${rate} liters per minute. Which equation gives the amount ${M('y')}, in liters, left in the tank after ${M('m')} minutes?`,
        answer: ans, wrong: [M(L`y = ${rate} ${sign} ${start}${t[4]}`), M(L`y = ${start}${t[4]} ${sign} ${rate}`), M(L`y = ${start} ${sign === '+' ? '-' : '+'} ${rate}${t[4]}`)],
        explain: [L`The starting amount is ${M(start)}, the value when ${M(L`${t[4]} = 0`)}.`, L`Each ${t[3].slice(0, -1)} the amount ${sign === '+' ? 'grows' : 'drops'} by ${M(rate)}, so the rate is ${M(sign === '+' ? rate : -rate)} per ${t[3].slice(0, -1)}.`, L`So ${ans}.`] };
    } },
  { id: 'lin-intercepts', domain: 'alg', topic: 'Linear Functions', skill: 'Intercepts of a line', level: 'H',
    gen(R) {
      const a = R.nz(-9, 9), b = R.nz(-9, 9), c = a * b * R.nz(-3, 3);
      // ax + by = c: x-int c/a, y-int c/b
      const xi = c / a, yi = c / b;
      return { stem: L`The graph of ${M(L`${poly([[a, 'x'], [b, 'y']])} = ${c}`)} in the ${M('xy')}-plane has an ${M('x')}-intercept at ${M('(r, 0)')} and a ${M('y')}-intercept at ${M('(0, s)')}. What is the value of ${M('r + s')}?`,
        answer: num(xi + yi), wrong: [num(c / b + c / b), num(-(xi + yi)), num(a + b)], nums: true, spr: xi + yi,
        explain: [L`Set ${M('y = 0')}: ${M(L`${coef(a, 'x')} = ${c}`)}, so ${M(L`r = ${num(xi)}`)}.`, L`Set ${M('x = 0')}: ${M(L`${coef(b, 'y')} = ${c}`)}, so ${M(L`s = ${num(yi)}`)}.`, L`${M(L`r + s = ${num(xi + yi)}`)}.`] };
    } },
  // ---------------- Inequalities ----------------
  { id: 'ineq-budget', domain: 'alg', topic: 'Linear Inequalities', skill: 'Write an inequality', level: 'E',
    gen(R) {
      const budget = R.int(15, 60), p1 = round(R.int(120, 480) / 100, 2), p2 = round(R.int(130, 520) / 100, 2);
      if (p1 === p2) return this.gen(R);
      const f = (x) => num(x.toFixed(2));
      return { stem: L`A shopper has ${money(budget)} to spend on pens and notebooks. Each pen costs ${money(p1)}, and each notebook costs ${money(p2)}. Which inequality represents the possible numbers of pens, ${M('p')}, and notebooks, ${M('n')}, the shopper can buy?`,
        answer: M(L`${f(p1)}p + ${f(p2)}n \le ${budget}`), wrong: [M(L`${f(p1)}p + ${f(p2)}n \ge ${budget}`), M(L`${f(p2)}p + ${f(p1)}n \le ${budget}`), M(L`${f(p2)}p + ${f(p1)}n \ge ${budget}`)],
        explain: [L`Cost of pens: ${M(L`${f(p1)}p`)}. Cost of notebooks: ${M(L`${f(p2)}n`)}.`, L`The total can be at most ${money(budget)}, so ${M(L`${f(p1)}p + ${f(p2)}n \le ${budget}`)}.`] };
    } },
  { id: 'ineq-greatest-int', domain: 'alg', topic: 'Linear Inequalities', skill: 'Solve a linear inequality', level: 'M',
    gen(R) {
      const a = R.int(2, 9), b = R.nz(-20, 20), c = R.int(1, 6), d = R.nz(-20, 20);
      // a? We'll use -a x + b > c x + d  -> (b-d) > (a+c)x -> x < (b-d)/(a+c)
      const k = a + c, bound = (b - d) / k;
      const greatest = Number.isInteger(bound) ? bound - 1 : Math.floor(bound);
      return { stem: L`${M(L`-${a}x ${b < 0 ? '-' : '+'} ${Math.abs(b)} > ${lin(c, d)}`)}<br>What is the greatest integer value of ${M('x')} that satisfies the given inequality?`,
        answer: num(greatest), wrong: [num(greatest + 1), num(-greatest), num(Math.floor((d - b) / k))], nums: true, spr: greatest,
        explain: [L`Collect ${M('x')}-terms: ${M(L`${b - d} > ${k}x`)}.`, L`Divide by ${M(k)}: ${M(L`x < ${frac(b - d, k)}`)}${Number.isInteger(bound) ? '' : L` (about ${M(num(round(bound, 2)))})`}.`, L`The greatest integer that is strictly less than that is ${M(greatest)}.`],
        trap: 'Strict inequality: if the bound is an integer, that integer itself is not allowed.' };
    } },
  { id: 'ineq-system-point', domain: 'alg', topic: 'Linear Inequalities', skill: 'Systems of inequalities', level: 'M',
    gen(R) {
      const m1 = R.int(1, 3), b1 = R.int(-3, 2), m2 = -R.int(1, 3), b2 = R.int(6, 12);
      const ok = (x, y) => y > m1 * x + b1 && y < m2 * x + b2;
      const cand = [];
      for (let x = -4; x <= 6; x++) for (let y = -6; y <= 14; y++) cand.push([x, y]);
      const good = cand.filter(([x, y]) => ok(x, y)), bad = cand.filter(([x, y]) => !ok(x, y) && (y > m1 * x + b1 || y < m2 * x + b2));
      const g = R.pick(good); const bs = R.sample(bad, 3);
      const pt = ([x, y]) => M(L`(${x}, ${y})`);
      return { stem: L`${M(L`y > ${lin(m1, b1)}`)}<br>${M(L`y < ${lin(m2, b2)}`)}<br>For which of the following points ${M('(x, y)')} is the point a solution to the given system of inequalities in the ${M('xy')}-plane?`,
        answer: pt(g), wrong: bs.map(pt),
        explain: [L`Test ${pt(g)}: ${M(L`${g[1]} > ${m1}(${g[0]}) ${b1 < 0 ? '-' : '+'} ${Math.abs(b1)} = ${m1 * g[0] + b1}`)} is true.`, L`${M(L`${g[1]} < ${m2}(${g[0]}) + ${b2} = ${m2 * g[0] + b2}`)} is also true, so the point satisfies both inequalities.`, 'Each other choice makes at least one inequality false.'],
        tip: 'Desmos shades both regions; the solution is where the shading overlaps.' };
    } },
  { id: 'ineq-max-items', domain: 'alg', topic: 'Linear Inequalities', skill: 'Inequalities in context', level: 'M',
    gen(R) {
      const cap = R.int(8, 20) * 100, driver = R.int(150, 260), box = R.int(25, 70);
      const maxB = Math.floor((cap - driver) / box);
      return { stem: L`An elevator can carry at most ${num(cap)} pounds. A worker who weighs ${driver} pounds is moving boxes that each weigh ${box} pounds. What is the maximum number of boxes the worker can take in one trip with the worker inside the elevator?`,
        answer: num(maxB), wrong: [num(maxB + 1), num(Math.floor(cap / box)), num(Math.round((cap + driver) / box))], nums: true, spr: maxB,
        explain: [L`${M(L`${driver} + ${box}b \le ${num(cap)}`)}, so ${M(L`${box}b \le ${num(cap - driver)}`)}.`, L`${M(L`b \le ${num(round((cap - driver) / box, 2))}`)}.`, L`The number of boxes must be a whole number, so the maximum is ${M(maxB)}.`] };
    } },
  { id: 'ineq-range', domain: 'alg', topic: 'Linear Inequalities', skill: 'Compound inequalities in context', level: 'E',
    gen(R) {
      const lo = round(R.int(100, 150) / 10, 1), hi = round(lo + R.int(15, 40) / 10, 1), w = R.int(40, 200);
      return { stem: L`A geologist estimates that the volume of a rock is greater than ${num(lo)} cubic feet but less than ${num(hi)} cubic feet. The rock weighs ${w} pounds per cubic foot. Which inequality represents the estimated total weight ${M('x')}, in pounds, of the rock?`,
        answer: M(L`${w}(${num(lo)}) < x < ${w}(${num(hi)})`), wrong: [M(L`${w} + ${num(lo)} < x < ${w} + ${num(hi)}`), M(L`${w} - ${num(hi)} < x < ${w} - ${num(lo)}`), M(L`\frac{${w}}{${num(hi)}} < x < \frac{${w}}{${num(lo)}}`)],
        explain: [L`Weight = (pounds per cubic foot) ${M(L`\times`)} (cubic feet).`, L`Multiply each end of the volume range by ${M(w)}: ${M(L`${w}(${num(lo)}) < x < ${w}(${num(hi)})`)}.`] };
    } },
];
