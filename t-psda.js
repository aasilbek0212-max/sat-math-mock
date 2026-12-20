/* Problem-Solving and Data Analysis templates: percent, ratio, units, probability, statistics, scatterplots, studies. */
'use strict';
const { Fr, num, money, frac, round, plane, table, gcd } = require('./core.js');
const L = String.raw;
const M = (s) => L`\(${s}\)`;
const NAMES = ['Aziz', 'Maya', 'Lola', 'Daniel', 'Kamila', 'Sardor', 'Nora', 'Omar', 'Priya', 'Leo', 'Dilnoza', 'Ethan', 'Malika', 'Jasur'];

module.exports = [
  { id: 'pct-of', domain: 'psda', topic: 'Percent; Ratio & Proportion', skill: 'Percent of a number', level: 'E',
    gen(R) {
      const p = R.pick([5, 10, 12, 15, 20, 25, 30, 35, 40, 45, 60, 75, 80, 120, 150]), N = R.int(2, 40) * 20;
      const v = (p * N) / 100;
      return { stem: L`What is ${p}% of ${num(N)}?`, answer: num(v), wrong: [num(N / p), num(p * N / 10), num(N - v)], nums: true, spr: v,
        explain: [L`${p}% means ${M(L`\frac{${p}}{100} = ${num(p / 100)}`)}.`, L`${M(L`${num(p / 100)} \times ${num(N)} = ${num(v)}`)}.`] };
    } },
  { id: 'pct-successive', domain: 'psda', topic: 'Percent; Ratio & Proportion', skill: 'Successive percent changes', level: 'H',
    gen(R) {
      const up = 5 * R.int(1, 12), down = 5 * R.int(1, 10); if (up === down) return this.gen(R);
      const final = round((1 + up / 100) * (1 - down / 100) * 100, 4);
      return { stem: L`The price of a jacket was increased by ${up}%. Later, the new price was decreased by ${down}%. The final price is ${M('p')}% of the original price. What is the value of ${M('p')}?`,
        answer: num(final), wrong: [num(100 + up - down), num(100 - up + down), num(round((1 - up / 100) * (1 + down / 100) * 100, 4))], nums: true, spr: final,
        explain: [L`An increase of ${up}% multiplies by ${M(num(1 + up / 100))}; a decrease of ${down}% multiplies by ${M(num(1 - down / 100))}.`, L`${M(L`${num(1 + up / 100)} \times ${num(1 - down / 100)} = ${num(final / 100)}`)}, which is ${num(final)}% of the original.`],
        trap: `You can't just add ${up}% and subtract ${down}%: the second change is a percent of a different (new) price.` };
    } },
  { id: 'pct-original', domain: 'psda', topic: 'Percent; Ratio & Proportion', skill: 'Find the original amount', level: 'M',
    gen(R) {
      const d = R.pick([10, 15, 20, 25, 30, 35, 40]), orig = R.int(4, 40) * 20, sale = orig * (1 - d / 100);
      return { stem: L`After a ${d}% discount, a phone costs ${money(sale)}. What was the price, in dollars, before the discount?`,
        answer: num(orig), wrong: [num(round(sale * (1 + d / 100), 2)), num(round(sale - sale * d / 100, 2)), num(round(sale + d, 2))], nums: true, spr: orig,
        explain: [L`After a ${d}% discount, the price is ${100 - d}% of the original: ${M(L`${num((100 - d) / 100)}x = ${num(sale)}`)}.`, L`${M(L`x = \frac{${num(sale)}}{${num((100 - d) / 100)}} = ${num(orig)}`)}.`],
        trap: `Adding ${d}% back to the sale price does not give the original, because the ${d}% was taken from the larger original price.` };
    } },
  { id: 'pct-chain', domain: 'psda', topic: 'Percent; Ratio & Proportion', skill: 'Percent of a percent', level: 'H',
    gen(R) {
      const p = R.pick([20, 25, 40, 50, 60, 75, 80, 120, 150]), q = R.pick([20, 25, 40, 50, 60, 75, 80, 125, 200]);
      const v = round((p * q) / 100, 4);
      return { stem: L`The number ${M('a')} is ${p}% of the number ${M('b')}, and ${M('b')} is ${q}% of the number ${M('c')}. The number ${M('a')} is what percent of ${M('c')}?`,
        answer: num(v), wrong: [num(p + q), num(round((p / q) * 100, 2)), num(Math.abs(p - q) || 10)], nums: true, spr: v,
        explain: [L`${M(L`a = ${num(p / 100)}b`)} and ${M(L`b = ${num(q / 100)}c`)}.`, L`So ${M(L`a = ${num(p / 100)} \times ${num(q / 100)}c = ${num(v / 100)}c`)}, which is ${num(v)}% of ${M('c')}.`],
        tip: 'Pick c = 100 and work it out with real numbers.' };
    } },
  { id: 'ratio-recipe', domain: 'psda', topic: 'Percent; Ratio & Proportion', skill: 'Proportions', level: 'E',
    gen(R) {
      const a = R.int(2, 6), b = R.int(3, 9), k = R.int(2, 7);
      const item = R.pick([['cups of flour', 'cookies', 12], ['grams of sugar', 'muffins', 10], ['liters of paint', 'square meters of wall', 8]]);
      const per = item[2];
      return { stem: L`A recipe uses ${a} ${item[0]} to make ${per * b} ${item[1]}. At this rate, how many ${item[0]} are needed to make ${per * b * k} ${item[1]}?`,
        answer: num(a * k), wrong: [num(a + k), num(a * k * per), num(round((per * b * k) / a, 2))], nums: true, spr: a * k,
        explain: [L`${per * b * k} is ${M(k)} times ${per * b}.`, L`So multiply ${M(a)} by ${M(k)}: ${M(a * k)} ${item[0]}.`] };
    } },
  { id: 'unit-speed', domain: 'psda', topic: 'Unit Conversion', skill: 'Convert rates', level: 'M',
    gen(R) {
      const v = R.int(8, 95); // m/s -> km/h
      const kmh = round(v * 3.6, 4);
      return { stem: L`A train travels at a constant speed of ${v} meters per second. What is this speed in kilometers per hour? (${M('1')} kilometer ${M('= 1{,}000')} meters)`,
        answer: num(kmh), wrong: [num(round(v / 3.6, 2)), num(v * 60), num(v * 1000 / 60)], nums: true, spr: kmh,
        explain: [L`${M(L`${v}\ \tfrac{\text{m}}{\text{s}} \times 3{,}600\ \tfrac{\text{s}}{\text{h}} = ${num(v * 3600)}\ \tfrac{\text{m}}{\text{h}}`)}.`, L`Divide by ${M('1{,}000')} to get kilometers: ${M(num(kmh))} km/h.`],
        tip: 'Write the units as fractions; the units you want to cancel must be on opposite sides.' };
    } },
  { id: 'unit-area', domain: 'psda', topic: 'Unit Conversion', skill: 'Convert square units', level: 'H',
    gen(R) {
      const yd = R.int(2, 90);
      return { stem: L`A rug has an area of ${yd} square yards. What is the area of the rug, in square feet? (${M('1')} yard ${M('= 3')} feet)`,
        answer: num(yd * 9), wrong: [num(yd * 3), num(yd * 6), num(round(yd / 9, 2))], nums: true, spr: yd * 9,
        explain: [L`One square yard is ${M(L`3 \text{ ft} \times 3 \text{ ft} = 9`)} square feet.`, L`${M(L`${yd} \times 9 = ${yd * 9}`)} square feet.`],
        trap: 'For square units, multiply by the conversion factor twice (3 × 3 = 9), not once.' };
    } },
  { id: 'unit-density', domain: 'psda', topic: 'Unit Conversion', skill: 'Density and rates', level: 'M',
    gen(R) {
      const d = R.int(2, 12), side = R.int(2, 6);
      const vol = side ** 3, mass = d * vol;
      return { stem: L`A cube made of a certain metal has edges of length ${side} centimeters and a mass of ${num(mass)} grams. What is the density of the metal, in grams per cubic centimeter?`,
        answer: num(d), wrong: [num(mass / (side * side)), num(mass / side), num(mass * vol)], nums: true, spr: d,
        explain: [L`Volume ${M(L`= ${side}^3 = ${vol}`)} cubic centimeters.`, L`Density ${M(L`= \frac{\text{mass}}{\text{volume}} = \frac{${num(mass)}}{${vol}} = ${d}`)} grams per cubic centimeter.`] };
    } },
  { id: 'prob-table', domain: 'psda', topic: 'Probability', skill: 'Conditional probability from a table', level: 'M',
    gen(R) {
      const g = R.pick([['Plays a sport', 'Does not play a sport'], ['Owns a pet', 'Does not own a pet']]);
      const r1 = R.pick(['Grade 10', 'Morning class']), r2 = R.pick(['Grade 11', 'Evening class']);
      const a = R.int(10, 60), b = R.int(10, 60), c = R.int(10, 60), d = R.int(10, 60);
      const cond = R.chance(0.5);
      const v = cond ? new Fr(a, a + c) : new Fr(a, a + b);
      return { stem: L`The table shows the results of a survey of students. If one of the students who ${cond ? g[0].toLowerCase().replace('plays', 'play').replace('owns', 'own') : `are in ${r1.toLowerCase()}`} is selected at random, what is the probability that the student ${cond ? `is in ${r1.toLowerCase()}` : g[0].toLowerCase()}?`,
        table: table(['', g[0], g[1], 'Total'], [[r1, num(a), num(b), num(a + b)], [r2, num(c), num(d), num(c + d)], ['Total', num(a + c), num(b + d), num(a + b + c + d)]]),
        answer: M(v.tex()), wrong: [M(new Fr(a, a + b + c + d).tex()), M(cond ? new Fr(a, a + b).tex() : new Fr(a, a + c).tex()), M(new Fr(cond ? c : b, cond ? a + c : a + b).tex())], spr: v,
        explain: [cond ? L`Only the students in the "${g[0]}" column count: ${M(a + c)} students.` : L`Only the students in the "${r1}" row count: ${M(a + b)} students.`, L`Of those, ${M(a)} are in both groups, so the probability is ${M(L`\frac{${a}}{${cond ? a + c : a + b}}${v.d !== (cond ? a + c : a + b) ? ' = ' + v.tex() : ''}`)}.`],
        trap: 'Read the condition carefully: "of the students who..." sets the denominator.' };
    } },
  { id: 'prob-simple', domain: 'psda', topic: 'Probability', skill: 'Simple probability', level: 'E',
    gen(R) {
      const r = R.int(2, 12), b = R.int(2, 12), gr = R.int(2, 12), tot = r + b + gr;
      const col = R.pick([['red', r], ['blue', b], ['green', gr]]);
      const v = new Fr(col[1], tot);
      return { stem: L`A bag contains ${r} red marbles, ${b} blue marbles, and ${gr} green marbles. If one marble is chosen at random, what is the probability that it is ${col[0]}?`,
        answer: M(v.tex()), wrong: [M(new Fr(col[1], tot - col[1]).tex()), M(new Fr(tot - col[1], tot).tex()), M(new Fr(1, 3).tex())], spr: v,
        explain: [L`There are ${M(L`${r} + ${b} + ${gr} = ${tot}`)} marbles.`, L`Probability ${M(L`= \frac{${col[1]}}{${tot}}${v.d !== tot ? ' = ' + v.tex() : ''}`)}.`] };
    } },
  { id: 'stat-mean-add', domain: 'psda', topic: 'Mean, Median, Mode, Range', skill: 'Mean of a data set', level: 'M',
    gen(R) {
      const n = R.int(4, 9), m = R.int(50, 90), x = R.int(40, 100);
      const newMean = new Fr(n * m + x, n + 1);
      if (!newMean.isInt()) return this.gen(R);
      return { stem: L`The mean score of ${n} students on a quiz is ${m}. When one more student's score is added, the mean of all ${n + 1} scores is ${newMean.v}. What is the score of the added student?`,
        answer: num(x), wrong: [num(newMean.v), num(2 * newMean.v - m), num((n + 1) * newMean.v - n * m + n)], nums: true, spr: x,
        explain: [L`Sum of the first ${n} scores: ${M(L`${n} \times ${m} = ${n * m}`)}.`, L`Sum of all ${n + 1} scores: ${M(L`${n + 1} \times ${newMean.v} = ${(n + 1) * newMean.v}`)}.`, L`The added score is ${M(L`${(n + 1) * newMean.v} - ${n * m} = ${x}`)}.`],
        tip: 'Mean problems are usually sum problems: mean × count = sum.' };
    } },
  { id: 'stat-median-freq', domain: 'psda', topic: 'Mean, Median, Mode, Range', skill: 'Median from a frequency table', level: 'M',
    gen(R) {
      const vals = R.pick([[1, 2, 3, 4, 5], [10, 20, 30, 40, 50], [2, 4, 6, 8, 10]]);
      const freq = vals.map(() => R.int(1, 7));
      const data = []; vals.forEach((v, i) => { for (let k = 0; k < freq[i]; k++) data.push(v); });
      const n = data.length, med = n % 2 ? data[(n - 1) / 2] : (data[n / 2 - 1] + data[n / 2]) / 2;
      const mean = round(data.reduce((a, b) => a + b, 0) / n, 2);
      return { stem: L`The frequency table summarizes a data set of ${n} values. What is the median of the data?`,
        table: table(['Value', 'Frequency'], vals.map((v, i) => [num(v), num(freq[i])])),
        answer: num(med), wrong: [num(vals[2]), num(mean), num(vals[freq.indexOf(Math.max(...freq))])], nums: true, spr: med,
        explain: [L`There are ${M(n)} values, so the median is ${n % 2 ? L`the ${M((n + 1) / 2)}th value` : L`the mean of the ${M(n / 2)}th and ${M(n / 2 + 1)}th values`} in order.`, L`Counting through the table in order gives a median of ${M(num(med))}.`],
        trap: 'Do not take the middle row of the table; the frequencies decide where the middle value is.' };
    } },
  { id: 'stat-outlier', domain: 'psda', topic: 'Mean, Median, Mode, Range', skill: 'Effect of an outlier', level: 'H',
    gen(R) {
      const base = R.sample([12, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], 6).sort((a, b) => a - b);
      const out = R.int(60, 95);
      const all = [...base, out];
      return { stem: L`A data set consists of the values ${all.map((v) => M(v)).join(', ')}. If the value ${M(out)} is removed from the data set, which statement best describes the change?`,
        answer: 'The mean decreases more than the median decreases.', wrong: ['The median decreases more than the mean decreases.', 'The mean and the median decrease by the same amount.', 'The mean increases and the median decreases.'],
        explain: [L`${M(out)} is far larger than the other values, so it pulls the mean up a lot.`, L`The median depends only on the middle position, which moves just a little when one value is removed.`, 'So the mean drops much more than the median.'],
        tip: 'Outliers affect the mean a lot and the median very little.' };
    } },
  { id: 'stat-sd-compare', domain: 'psda', topic: 'Mean, Median, Mode, Range', skill: 'Compare spread (standard deviation)', level: 'H',
    gen(R) {
      const c = R.int(20, 60), sp = R.int(1, 2), wide = R.int(8, 15);
      const A = [c - 2 * sp, c - sp, c, c, c + sp, c + 2 * sp];
      const B = [c - wide, c - Math.round(wide / 2), c, c, c + Math.round(wide / 2), c + wide];
      const first = R.chance(0.5);
      const [S1, S2] = first ? [A, B] : [B, A];
      return { stem: L`Data set X: ${S1.join(', ')}<br>Data set Y: ${S2.join(', ')}<br>Which statement correctly compares the standard deviations of the two data sets?`,
        answer: first ? 'The standard deviation of data set Y is greater.' : 'The standard deviation of data set X is greater.', wrong: [first ? 'The standard deviation of data set X is greater.' : 'The standard deviation of data set Y is greater.', 'The standard deviations are equal.', 'There is not enough information to compare them.'],
        explain: ['Both data sets are centered at the same value, ' + c + '.', 'Standard deviation measures how far values are from the mean. The values in data set ' + (first ? 'Y' : 'X') + ' are much more spread out, so its standard deviation is greater.'] };
    } },
  { id: 'scatter-predict', domain: 'psda', topic: 'Scatterplots', skill: 'Predict with a line of best fit', level: 'E',
    gen(R) {
      const m = R.pick([2, 3, 4, 5, 6, 8, 10]), b = R.int(5, 30);
      const pts = []; for (let x = 1; x <= 10; x++) pts.push([x, Math.max(1, m * x + b + R.int(-Math.max(2, m), Math.max(2, m)))]);
      const ymax = Math.ceil((m * 10 + b + m * 2) / 10) * 10;
      const x0 = R.int(3, 8), y0 = m * x0 + b;
      return { stem: L`The scatterplot shows the relationship between ${M('x')} and ${M('y')} for 10 data points, along with a line of best fit. According to the line of best fit, what is the predicted value of ${M('y')} when ${M(L`x = ${x0}`)}?`,
        fig: plane({ xmin: 0, xmax: 11, ymin: 0, ymax: ymax, ystep: ymax / 10, scatter: pts, bestFit: [m, b] }),
        answer: num(y0), wrong: [num(y0 + Math.round(ymax / 5)), num(y0 - Math.round(ymax / 5)), num(Math.max(1, y0 - Math.round(ymax / 2.5)))], nums: true,
        explain: [L`The line passes through about ${M(L`(0, ${b})`)} and rises about ${M(m)} for each unit of ${M('x')}.`, L`At ${M(L`x = ${x0}`)}, the line is at about ${M(L`${b} + ${m}(${x0}) = ${y0}`)}.`],
        trap: 'Use the line, not the nearest data point.' };
    } },
  { id: 'scatter-slope-meaning', domain: 'psda', topic: 'Scatterplots', skill: 'Interpret a line of best fit', level: 'M',
    gen(R) {
      const m = round(R.int(12, 95) / 10, 1), b = R.int(20, 200);
      const ctx = R.pick([['the number of hours studied', 'the test score, in points', 'hour studied', 'points'], ['the age of a tree, in years', 'the height of the tree, in feet', 'year of age', 'feet'], ['the temperature, in degrees Celsius', 'the number of drinks sold', 'degree Celsius', 'drinks']]);
      return { stem: L`A line of best fit for a set of data is ${M(L`y = ${num(m)}x + ${b}`)}, where ${M('x')} represents ${ctx[0]} and ${M('y')} represents ${ctx[1]}. Which statement is the best interpretation of ${M(num(m))} in this context?`,
        answer: `For each additional ${ctx[2]}, the model predicts an increase of ${num(m)} ${ctx[3]}.`, wrong: [`The model predicts ${num(m)} ${ctx[3]} when x is 0.`, `For each additional ${ctx[2]}, the model predicts an increase of ${b} ${ctx[3]}.`, `For every ${num(m)} increase in x, the model predicts an increase of 1 in y.`],
        explain: [L`${M(num(m))} is the slope: the change in ${M('y')} for each 1-unit increase in ${M('x')}.`, L`The ${M('y')}-intercept ${M(b)} is the predicted value when ${M('x = 0')}.`] };
    } },
  { id: 'study-margin', domain: 'psda', topic: 'Research Organizing (Margin of Error)', skill: 'Margin of error', level: 'M',
    gen(R) {
      const est = R.int(20, 70), moe = R.int(2, 6);
      return { stem: L`Researchers surveyed a random sample of residents of a city and estimated that ${est}% of residents use public transportation, with an associated margin of error of ${moe}%. Which statement is the most appropriate conclusion?`,
        answer: `It is plausible that between ${est - moe}% and ${est + moe}% of all residents of the city use public transportation.`,
        wrong: [`Exactly ${est}% of all residents of the city use public transportation.`, `Between ${est - moe}% and ${est + moe}% of the residents of every city use public transportation.`, `It is plausible that more than ${est + moe}% of residents use public transportation.`],
        explain: [L`A margin of error gives a range of plausible values: ${M(L`${est} \pm ${moe}`)}.`, L`So the true percent is plausibly between ${est - moe}% and ${est + moe}%. The result applies only to the population that was sampled (this city).`] };
    } },
  { id: 'study-sampling', domain: 'psda', topic: 'Research Organizing (Margin of Error)', skill: 'Sampling and conclusions', level: 'E',
    gen(R) {
      const n = R.int(10, 50) * 10;
      return { stem: L`A school wants to know how many of its ${num(n * 5)} students would join a new robotics club. Which method gives a sample most likely to represent all students at the school?`,
        answer: `Surveying ${n} students chosen at random from a list of all students`, wrong: [`Surveying the ${n} students who visit the computer lab`, `Surveying ${n} students who volunteer to answer an online poll`, `Surveying all members of the math team`],
        explain: ['A random sample from the whole population gives every student the same chance of being chosen.', 'The other methods only reach students who are more likely to be interested in robotics, which biases the results.'] };
    } },
];
