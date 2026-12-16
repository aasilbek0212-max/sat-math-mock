/* Telegram bot for SAT math mock: a question of the day and exam-countdown reminders.
   Needs TELEGRAM_BOT_TOKEN on Render. The bot sets its own webhook at <app address>/tg/hook. */
'use strict';
const crypto = require('crypto');

// ---- math to plain text (Telegram can't show LaTeX) ----
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '-': '⁻', n: 'ⁿ', x: 'ˣ', '+': '⁺', '(': '⁽', ')': '⁾', t: 'ᵗ' };
function group(s, i) { // reads {...} starting at s[i] === '{'; returns [content, nextIndex]
  let depth = 0;
  for (let j = i; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}') { depth--; if (!depth) return [s.slice(i + 1, j), j + 1]; } }
  return [s.slice(i + 1), s.length];
}
const simple = (x) => /^[\w.]+$|^-?\d+(\.\d+)?$/.test(x);
function texToText(t) {
  let out = '', i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === '\\') {
      const m = /^\\([a-zA-Z]+|.)/.exec(t.slice(i)); const cmd = m[1]; i += m[0].length;
      if (cmd === 'frac' || cmd === 'tfrac' || cmd === 'dfrac') {
        while (t[i] === ' ') i++; const [a, j] = group(t, i); i = j; while (t[i] === ' ') i++; const [b, k] = group(t, i); i = k;
        const A = texToText(a), B = texToText(b);
        out += (simple(A) ? A : '(' + A + ')') + '/' + (simple(B) ? B : '(' + B + ')');
      } else if (cmd === 'sqrt') { while (t[i] === ' ') i++; const [a, j] = group(t, i); i = j; const A = texToText(a); out += '√' + (simple(A) ? A : '(' + A + ')'); }
      else if (cmd === 'text' || cmd === 'mathrm' || cmd === 'textbf') { const [a, j] = group(t, i); i = j; out += a; }
      else if (cmd === 'overline') { const [a, j] = group(t, i); i = j; out += texToText(a); }
      else {
        const map = { cdot: '·', times: '×', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', pi: 'π', theta: 'θ', circ: '°', pm: '±', angle: '∠', parallel: '∥', ell: 'ℓ',
          sin: 'sin', cos: 'cos', tan: 'tan', left: '', right: '', ',': ' ', ';': ' ', ':': ' ', '!': '', '%': '%', $: '$', '{': '{', '}': '}', ' ': ' ', quad: '  ', infty: '∞', approx: '≈', div: '÷', alpha: 'α', beta: 'β', Delta: 'Δ', triangle: '△', perp: '⊥', ldots: '...', dots: '...' };
        if (!(cmd in map)) return null; // something we can't show in plain text
        out += map[cmd];
      }
    } else if (c === '^') {
      i++; let a; if (t[i] === '{') { const [g, j] = group(t, i); a = texToText(g); i = j; } else { a = t[i]; i++; }
      if (a == null) return null;
      out += [...a].every((ch) => SUP[ch]) ? [...a].map((ch) => SUP[ch]).join('') : '^(' + a + ')';
    } else if (c === '_') { i++; if (t[i] === '{') { const [g, j] = group(t, i); out += texToText(g); i = j; } else { out += t[i]; i++; } }
    else if (c === '{' || c === '}') i++;
    else { out += c; i++; }
  }
  return out;
}
function plain(s) {
  if (s == null) return '';
  let bad = false;
  const r = String(s).replace(/\\\((.+?)\\\)/g, (m, tex) => { const x = texToText(tex); if (x == null) bad = true; return x == null ? '' : x; })
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  if (bad || /\\[a-zA-Z(]/.test(r)) return null;
  return r;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// a question the bot can send: multiple choice, no picture or table, and every part converts cleanly to text
function textQuestion(q) {
  if (q.type !== 'mc' || q.fig || q.table) return null;
  const stem = plain(q.stem), choices = q.choices.map(plain), explain = (q.explain || []).map(plain);
  if (stem == null || choices.some((c) => c == null) || explain.some((e) => e == null)) return null;
  return { stem, choices, explain, key: q.key };
}

function makeBot(opts) {
  const { token, store, bank, publicUrl, secret, getUser, saveUser, dayOf, pickQuestion, countdownText } = opts;
  if (!token) return null;
  const api = async (method, body) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(method + ': ' + (j.description || r.status));
    return j.result;
  };
  const hookSecret = crypto.createHmac('sha256', secret).update('tg-webhook').digest('hex').slice(0, 48);
  const bot = { username: null, ready: false, hookSecret };
  const L = ['A', 'B', 'C', 'D'];
  const appButton = (text, hash) => ({ inline_keyboard: [[{ text, url: publicUrl + '/' + (hash || '') }]] });

  bot.init = async () => {
    try {
      const me = await api('getMe'); bot.username = me.username;
      if (publicUrl) await api('setWebhook', { url: publicUrl + '/tg/hook', secret_token: hookSecret, allowed_updates: ['message', 'callback_query'] });
      await api('setMyCommands', { commands: [
        { command: 'question', description: 'A new SAT Math question' },
        { command: 'countdown', description: 'Days left to your SAT and your progress' },
        { command: 'stop', description: 'Stop daily reminders' },
        { command: 'on', description: 'Turn daily reminders back on' },
        { command: 'help', description: 'What this bot does' }] });
      bot.ready = true;
      console.log('Telegram bot @' + bot.username + (publicUrl ? ' (webhook set)' : ' (no public address, webhook not set)'));
    } catch (e) { console.warn('Telegram bot not started:', e.message); }
  };

  const send = (chat, text, extra) => api('sendMessage', Object.assign({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {}));

  async function userByChat(chat) { const uid = await store.get('tgchat:' + chat); return uid ? await getUser(uid) : null; }

  async function sendQuestion(u, chat, intro) {
    const q = await pickQuestion(u);
    if (!q) return send(chat, 'Open the app for today\'s practice.', { reply_markup: appButton('Open SAT math mock', '#daily') });
    const tq = textQuestion(q);
    u.tg.q = { ref: q.ref, at: Date.now() }; await saveUser(u);
    const lines = [(intro ? intro + '\n\n' : '') + `<b>${esc(q.topic)}</b> · ${esc(bank.LEVELS[q.level])}`, '', esc(tq.stem), '', ...tq.choices.map((c, k) => `<b>${L[k]}.</b> ${esc(c)}`)];
    return send(chat, lines.join('\n'), { reply_markup: { inline_keyboard: [L.map((l, k) => ({ text: l, callback_data: 'ans:' + k }))] } });
  }

  async function onMessage(m) {
    const chat = m.chat && m.chat.id; if (!chat || m.chat.type !== 'private') return;
    const text = String(m.text || '').trim();
    const [cmd, arg] = text.split(/\s+/);
    if (cmd === '/start' && arg) {
      const link = await store.get('tglink:' + arg);
      if (!link || link.exp < Date.now()) return send(chat, 'This link has expired. In the app, open the menu and tap <b>Connect Telegram</b> again.');
      await store.del('tglink:' + arg);
      const u = await getUser(link.uid); if (!u) return send(chat, 'Account not found.');
      if (u.tg && u.tg.chat && u.tg.chat !== chat) await store.del('tgchat:' + u.tg.chat);
      const old = await store.get('tgchat:' + chat); if (old && old !== u.uid) { const o = await getUser(old); if (o) { o.tg = null; await saveUser(o); } }
      u.tg = { chat, on: true, at: Date.now(), name: (m.from && m.from.first_name) || '' };
      await saveUser(u); await store.set('tgchat:' + chat, u.uid);
      const list = (await store.get('tg:list')) || []; if (!list.includes(u.uid)) { list.push(u.uid); await store.set('tg:list', list); }
      await send(chat, `Connected to <b>${esc(u.username || u.name)}</b> on SAT math mock.\n\nEvery evening I'll send you a question of the day and how many days are left to your SAT. Send /question any time for another one, or /stop to pause reminders.`);
      return send(chat, countdownText(u), { reply_markup: appButton('Open SAT math mock') });
    }
    const u = await userByChat(chat);
    if (!u || !u.tg) return send(chat, 'Hi! I send SAT Math questions and exam reminders.\n\nTo connect: open SAT math mock, sign in, open the menu and tap <b>Connect Telegram</b>.', { reply_markup: appButton('Open SAT math mock') });
    if (cmd === '/question') return sendQuestion(u, chat);
    if (cmd === '/countdown') return send(chat, countdownText(u), { reply_markup: appButton('Open SAT math mock') });
    if (cmd === '/stop') { u.tg.on = false; await saveUser(u); return send(chat, 'Daily reminders are off. Send /on to turn them back on.'); }
    if (cmd === '/on') { u.tg.on = true; await saveUser(u); return send(chat, 'Daily reminders are on. You\'ll get one each evening.'); }
    return send(chat, '<b>Commands</b>\n/question: a new SAT Math question\n/countdown: days left to your SAT and your progress\n/stop: pause daily reminders\n/on: turn them back on', { reply_markup: appButton('Open SAT math mock') });
  }

  async function onCallback(cb) {
    const chat = cb.message && cb.message.chat.id; const data = String(cb.data || '');
    await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (!chat) return;
    const u = await userByChat(chat); if (!u || !u.tg) return;
    if (data === 'next') return sendQuestion(u, chat);
    const m = /^ans:(\d)$/.exec(data); if (!m) return;
    if (!u.tg.q) return send(chat, 'That question has expired. Send /question for a new one.');
    const q = bank.fromRef(u.tg.q.ref); const tq = textQuestion(q); const k = Number(m[1]);
    u.tg.q = null; await saveUser(u);
    try { await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }); } catch (e) {}
    const right = k === q.key;
    const lines = [right ? `Correct, it's <b>${L[q.key]}</b>.` : `Not quite. You chose ${L[k]}; the answer is <b>${L[q.key]}</b>.`, '', ...tq.explain.map(esc)];
    return send(chat, lines.join('\n'), { reply_markup: { inline_keyboard: [[{ text: 'Another question', callback_data: 'next' }, { text: 'Daily 5 in the app', url: publicUrl + '/#daily' }]] } });
  }

  bot.handle = async (update) => {
    try { if (update.message) await onMessage(update.message); else if (update.callback_query) await onCallback(update.callback_query); }
    catch (e) { console.warn('telegram update failed:', e.message); }
  };

  // the evening reminder: once a day from 18:00 Tashkent time (sent when the server is awake)
  bot.tick = async () => {
    if (!bot.ready) return;
    const now = Date.now(); const tHour = new Date(now + 5 * 3600e3).getUTCHours();
    if (tHour < 18) return;
    const day = dayOf(now);
    if (!(await store.add('tg:sent:' + day, now))) return;
    const list = (await store.get('tg:list')) || []; let sent = 0;
    for (const uid of list) {
      const u = await getUser(uid);
      if (!u || !u.tg || !u.tg.on) continue;
      try { await sendQuestion(u, u.tg.chat, countdownText(u, true)); sent++; }
      catch (e) { if (/blocked|deactivated|not found/i.test(e.message)) { u.tg.on = false; await saveUser(u); } }
      await new Promise((r) => setTimeout(r, 60));
    }
    console.log('Telegram reminders sent:', sent);
  };
  return bot;
}
module.exports = { makeBot, textQuestion, plain };
