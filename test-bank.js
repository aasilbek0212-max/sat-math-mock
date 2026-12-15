/* Checks every template thousands of times: answers present, choices distinct, no broken text, typed answers accepted. */
'use strict';
const bank = require('./bank.js');
const N = Number(process.argv[2] || 400);
let bad = 0; const seenT = {};
const fail = (t, msg, q) => { bad++; if (!seenT[t+msg] && (seenT[t+msg]=1)) console.log('FAIL', t, msg, q ? JSON.stringify(q).slice(0, 400) : ''); };
const textOf = (q) => [q.stem, ...(q.choices || []), ...(q.explain || []), q.trap || '', q.tip || '', JSON.stringify(q.table || '')].join(' ');
for (const t of bank.TEMPLATES) {
  let spr = 0;
  for (let s = 1; s <= N; s++) {
    let q;
    try { q = bank.make(t.id, s * 2654435761 >>> 0, { spr: s % 2 === 0 }); } catch (e) { fail(t.id, 'throw ' + e.message); continue; }
    const txt = textOf(q);
    if (/undefined|NaN|Infinity|\[object|null\b/.test(txt)) fail(t.id, 'bad text', txt.match(/.{0,60}(undefined|NaN|Infinity|\[object|null\b).{0,40}/)[0]);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(txt)) fail(t.id, 'control char (missing raw string?)', txt.slice(0, 200));
    if (/\+ -|- -|\+ \+|(?<![\d.])1x|(?<![\d.])0x|\^\{?1\}?(?!\d)/.test(txt.replace(/\\frac\{1\}/g, ''))) fail(t.id, 'ugly math', txt.match(/.{0,40}(\+ -|- -|\+ \+|(?<![\d.])1x|(?<![\d.])0x|\^\{?1\}?(?!\d)).{0,20}/)[0]);
    // balanced \( \)
    if ((txt.match(/\\\(/g) || []).length !== (txt.match(/\\\)/g) || []).length) fail(t.id, 'unbalanced math delimiters');
    if (q.type === 'mc') {
      if (!q.choices || q.choices.length !== 4) fail(t.id, 'choices != 4', q);
      else if (new Set(q.choices).size !== 4) fail(t.id, 'duplicate choices', q.choices);
      if (!(q.key >= 0 && q.key < 4)) fail(t.id, 'bad key', q);
      if (!bank.isCorrect(q, q.key) || bank.isCorrect(q, (q.key + 1) % 4)) fail(t.id, 'grading mc');
    } else {
      spr++;
      for (const a of q.accept) {
        const txt2 = bank.sprText(a) || '';
        if (!bank.checkTyped(q, String(a)) && !bank.checkTyped(q, txt2)) fail(t.id, 'typed answer not accepted', q.keyText);
      }
      if (bank.checkTyped(q, String(q.accept[0] + 1))) fail(t.id, 'wrong typed accepted');
    }
    if (t.verify) { try { if (!t.verify(q)) fail(t.id, 'verify failed', q); } catch (e) { fail(t.id, 'verify threw ' + e.message); } }
  }
  t._spr = spr;
}
// mock assembly
const routes = {};
for (let s = 1; s <= 200; s++) {
  const m1 = bank.buildModule(s * 7 + 1, 'm1');
  if (m1.length !== 22) fail('mock', 'm1 length ' + m1.length);
  if (new Set(m1.map((q) => q.tid)).size !== 22) fail('mock', 'm1 repeats a template');
  for (const k of ['m2hard', 'm2easy']) { const m2 = bank.buildModule(s * 13 + 5, k, new Set(m1.map((q) => q.tid))); if (m2.length !== 22) fail('mock', k + ' length ' + m2.length); routes[k] = (routes[k] || 0) + m2.filter((q) => q.type === 'spr').length; }
}
const by = {}; for (const t of bank.TEMPLATES) { const k = t.domain + '-' + t.level; by[k] = (by[k] || 0) + 1; }
console.log('templates:', bank.TEMPLATES.length, by);
console.log('mc-only templates:', bank.TEMPLATES.filter((t) => !t._spr).map((t) => t.id).join(', '));
console.log(bad ? `${bad} problems` : 'ALL CHECKS PASSED');
process.exit(bad ? 1 : 0);
