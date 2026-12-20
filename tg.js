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
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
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
  const { token, store, bank, publicUrl, secret, getUser, saveUser, dayOf, pickQuestion, countdownText, ownerStats } = opts;
  const adminIds = new Set((opts.adminIds || []).map(String));
  const isAdmin = (from) => !!(from && adminIds.has(String(from.id)));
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
  // reminder times a student can choose, in Tashkent time
  const HOURS = [7, 12, 16, 18, 20, 21], DEFAULT_HOUR = 18;
  const hourOf = (u) => (u && u.tg && HOURS.includes(u.tg.hour) ? u.tg.hour : DEFAULT_HOUR);
  const hourText = (h) => String(h).padStart(2, '0') + ':00';
  const hourButtons = (cur) => ({ inline_keyboard: [HOURS.slice(0, 3), HOURS.slice(3)].map((row) => row.map((h) => ({ text: (h === cur ? '\u2713 ' : '') + hourText(h), callback_data: 'hr:' + h }))) });
  const appButton = (text, hash) => ({ inline_keyboard: [[{ text, url: publicUrl + '/' + (hash || '') }]] });

  bot.init = async () => {
    try {
      const me = await api('getMe'); bot.username = me.username;
      if (publicUrl) await api('setWebhook', { url: publicUrl + '/tg/hook', secret_token: hookSecret, allowed_updates: ['message', 'callback_query'] });
      await api('setMyCommands', { commands: [
        { command: 'question', description: 'A new SAT Math question' },
        { command: 'countdown', description: 'Days left to your SAT and your progress' },
        { command: 'time', description: 'Choose when your daily reminder comes' },
        { command: 'stop', description: 'Stop daily reminders' },
        { command: 'on', description: 'Turn daily reminders back on' },
        { command: 'help', description: 'What this bot does' }] });
      // the owner also sees /stats in the bot's menu
      for (const id of adminIds) {
        await api('setMyCommands', { scope: { type: 'chat', chat_id: Number(id) }, commands: [
          { command: 'stats', description: 'Owner stats: students, mocks, scores' },
          { command: 'question', description: 'A new SAT Math question' },
          { command: 'countdown', description: 'Days left to your SAT and your progress' },
          { command: 'myid', description: 'Show my Telegram ID' }] }).catch(() => {});
      }
      bot.ready = true;
      console.log('Telegram bot @' + bot.username + (publicUrl ? ' (webhook set)' : ' (no public address, webhook not set)'));
    } catch (e) { console.warn('Telegram bot not started:', e.message); }
  };

  const send = (chat, text, extra) => api('sendMessage', Object.assign({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }, extra || {}));
  bot.sendText = send; bot.appButton = appButton;

  async function userByChat(chat) { const uid = await store.get('tgchat:' + chat); return uid ? await getUser(uid) : null; }

  // ---- holiday touches: a seasonal greeting (Dec 1 to Jan 10, Tashkent time) and the daily gift nudge ----
  function festiveLine(now) {
    const d = new Date((now || Date.now()) + 5 * 3600e3), mo = d.getUTCMonth(), day = d.getUTCDate();
    if (mo === 11 && day <= 24) return '\u{1F384} <b>Happy holidays from SAT math mock!</b>';
    if (mo === 11) return '\u2744\uFE0F <b>The New Year is almost here.</b> Finish the year strong!';
    if (mo === 0 && day <= 10) return '\u{1F386} <b>Happy New Year from SAT math mock!</b>';
    return '';
  }
  bot.festiveLine = festiveLine;
  const giftInfo = (u) => (opts.santaInfo ? opts.santaInfo(u) : null);
  const giftRow = () => [{ text: '\u{1F381} Open today\'s gift', url: publicUrl + '/#santa' }];
  function giftLine(u) {
    const g = giftInfo(u); if (!g || g.doneToday) return '';
    return '\u{1F381} <b>Your gift is ready:</b> Santa\'s hard question for today is waiting in the app. Get it right to earn a gold gift badge' + (g.gifts ? ` (you have ${g.gifts}).` : '.');
  }
  bot.giftLine = giftLine;

  async function sendQuestion(u, chat, intro, extraRows) {
    const q = await pickQuestion(u);
    if (!q) return send(chat, 'Open the app for today\'s practice.', { reply_markup: appButton('Open SAT math mock', '#daily') });
    const tq = textQuestion(q);
    u.tg.q = { ref: q.ref, at: Date.now() }; await saveUser(u);
    const lines = [(intro ? intro + '\n\n' : '') + `<b>${esc(q.topic)}</b> · ${esc(bank.LEVELS[q.level])}`, '', esc(tq.stem), '', ...tq.choices.map((c, k) => `<b>${L[k]}.</b> ${esc(c)}`)];
    return send(chat, lines.join('\n'), { reply_markup: { inline_keyboard: [L.map((l, k) => ({ text: l, callback_data: 'ans:' + k }))].concat(extraRows || []) } });
  }

  // ---- owner stats (only for Telegram IDs listed in ADMIN_TG_IDS) ----
  const statsButtons = () => ({ inline_keyboard: [[{ text: 'Refresh', callback_data: 'stats:r' }, { text: 'Open full stats', url: publicUrl + '/admin' }]] });
  async function statsText() {
    const s = await ownerStats(true);
    const n = (v) => (v == null ? '–' : Number(v).toLocaleString('en-US'));
    const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const time = new Date(s.at + 5 * 3600e3).toISOString().slice(11, 19);
    const lines = ['<b>SAT math mock: owner stats</b>', '',
      `<b>Students:</b> ${n(s.students)} (new today ${n(s.newToday)}, last 7 days ${n(s.new7)})`,
      `<b>Active:</b> today ${n(s.active1)} · 7 days ${n(s.active7)} · 30 days ${n(s.active30)}`,
      `<b>Mocks:</b> finished ${n(s.mocksFinished)} · started ${n(s.mocksStarted)} · in progress ${n(s.inProgress)}`,
      `<b>Scores:</b> average ${s.avgScore == null ? '–' : s.avgScore} · best ${s.bestScore == null ? '–' : s.bestScore}`,
      `<b>Practice:</b> ${n(s.practiced)} answered · Daily 5 today ${n(s.daily1)}`,
      `<b>Telegram connected:</b> ${n(s.tgLinked)} · <b>with a target:</b> ${n(s.withGoal)}`,
      '', '<b>Last 7 days</b> (new / active / mocks finished)',
      ...s.days.slice().reverse().map((d) => `${d.day === s.today ? 'Today' : day(d.day)}: ${d.signups} / ${d.active} / ${d.finished}`)];
    const newest = (s.recent || []).slice(0, 5).map((u) => '@' + esc(u.username)).join(', ');
    if (newest) lines.push('', '<b>Newest:</b> ' + newest);
    lines.push('', `<i>Updated ${time} Tashkent time</i>`);
    return lines.join('\n');
  }

  async function onMessage(m) {
    const chat = m.chat && m.chat.id; if (!chat || m.chat.type !== 'private') return;
    const text = String(m.text || '').trim();
    const [cmd0, arg] = text.split(/\s+/);
    const cmd = (cmd0 || '').replace(/@\w+$/, '').toLowerCase();
    if (cmd === '/myid') return send(chat, `Your Telegram ID is <code>${esc(String(m.from && m.from.id))}</code>.` + (isAdmin(m.from) ? '\n\nYou are set as the owner: send /stats any time.' : ''));
    if (cmd === '/stats') {
      if (!isAdmin(m.from)) return send(chat, 'This command is only for the app owner.');
      if (!ownerStats) return send(chat, 'Stats are not available.');
      return send(chat, await statsText(), { reply_markup: statsButtons() });
    }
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
      const fl = festiveLine();
      await send(chat, (fl ? fl + '\n\n' : '') + `Connected to <b>${esc(u.username || u.name)}</b> on SAT math mock.\n\nEvery day at ${hourText(hourOf(u))} (Tashkent time) I'll send you a question of the day and how many days are left to your SAT. Send /time to choose another time, /question for another question, or /stop to pause reminders.`);
      return send(chat, countdownText(u), { reply_markup: appButton('Open SAT math mock') });
    }
    const u = await userByChat(chat);
    if (!u || !u.tg) return send(chat, (festiveLine() ? festiveLine() + '\n\n' : '') + 'Hi! I send SAT Math questions and exam reminders.\n\nTo connect: open SAT math mock, sign in, open the menu and tap <b>Connect Telegram</b>.', { reply_markup: appButton('Open SAT math mock') });
    if (cmd === '/question') return sendQuestion(u, chat);
    if (cmd === '/countdown') { const gl = giftLine(u); return send(chat, countdownText(u) + (gl ? '\n\n' + gl : ''), { reply_markup: gl ? { inline_keyboard: [giftRow()] } : appButton('Open SAT math mock') }); }
    if (cmd === '/stop') { u.tg.on = false; await saveUser(u); return send(chat, 'Daily reminders are off. Send /on to turn them back on.'); }
    if (cmd === '/on') { u.tg.on = true; await saveUser(u); return send(chat, `Daily reminders are on. You'll get one each day at ${hourText(hourOf(u))} (Tashkent time). Send /time to change it.`); }
    if (cmd === '/time') return send(chat, `Your daily reminder comes at <b>${hourText(hourOf(u))}</b> (Tashkent time).${u.tg.on === false ? ' Reminders are paused right now; send /on to restart them.' : ''}\n\nChoose a new time:`, { reply_markup: hourButtons(hourOf(u)) });
    return send(chat, '<b>Commands</b>\n/question: a new SAT Math question\n/countdown: days left to your SAT and your progress\n/time: choose when your daily reminder comes\n/stop: pause daily reminders\n/on: turn them back on', { reply_markup: appButton('Open SAT math mock') });
  }

  async function onCallback(cb) {
    const chat = cb.message && cb.message.chat.id; const data = String(cb.data || '');
    if (data === 'stats:r') {
      if (!chat || !isAdmin(cb.from) || !ownerStats) return api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
      const t = await statsText();
      await api('answerCallbackQuery', { callback_query_id: cb.id, text: 'Updated' }).catch(() => {});
      try { await api('editMessageText', { chat_id: chat, message_id: cb.message.message_id, text: t, parse_mode: 'HTML', reply_markup: statsButtons() }); }
      catch (e) { if (!/not modified/.test(e.message)) await send(chat, t, { reply_markup: statsButtons() }); }
      return;
    }
    await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (!chat) return;
    const u = await userByChat(chat); if (!u || !u.tg) return;
    if (data === 'next') return sendQuestion(u, chat);
    if (data === 'tutor') {
      const w = u.tg.wrong; if (!w || !opts.tutorExplain) return send(chat, 'That question has expired. Send /question for a new one.');
      try { await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [[{ text: 'Another question', callback_data: 'next' }]] } }); } catch (e) {}
      const r = await opts.tutorExplain(u, bank.fromRef(w.ref), String(w.k));
      if (r.error) return send(chat, esc(r.error));
      const t = String(r.text).replace(/\\\((.+?)\\\)/g, (m0, tex) => { const x = plain('\\(' + tex + '\\)'); return x == null ? tex : x; });
      return send(chat, '\u{1F916} <b>AI tutor</b>\n' + esc(t) + `\n\n\u{1F4A1} <i>${r.left} AI tutor explanation${r.left === 1 ? '' : 's'} left today.</i>`, { reply_markup: { inline_keyboard: [[{ text: 'Another question', callback_data: 'next' }]] } });
    }
    const hm = /^hr:(\d{1,2})$/.exec(data);
    if (hm && HOURS.includes(Number(hm[1]))) {
      u.tg.hour = Number(hm[1]); u.tg.on = true; await saveUser(u);
      try { await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: hourButtons(u.tg.hour) }); } catch (e) {}
      return send(chat, `\u{2705} Done! Your daily reminder now comes at <b>${hourText(u.tg.hour)}</b> (Tashkent time). \u{23F0}`);
    }
    const m = /^ans:(\d)$/.exec(data); if (!m) return;
    if (!u.tg.q) return send(chat, 'That question has expired. Send /question for a new one.');
    const q = bank.fromRef(u.tg.q.ref); const tq = textQuestion(q); const k = Number(m[1]);
    u.tg.q = null; await saveUser(u);
    try { await api('editMessageReplyMarkup', { chat_id: chat, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } }); } catch (e) {}
    const right = k === q.key;
    const lines = [right ? `\u{2705} Correct, it's <b>${L[q.key]}</b>! ${['\u{1F389}', '\u{1F525}', '\u{1F4AA}', '\u{1F31F}'][Date.now() % 4]}` : `\u{274C} Not quite. You chose ${L[k]}; the answer is <b>${L[q.key]}</b>. You'll get the next one! \u{1F4AA}`, '', ...tq.explain.map(esc)];
    const rows = [[{ text: 'Another question', callback_data: 'next' }, { text: 'Daily 5 in the app', url: publicUrl + '/#daily' }]];
    if (!right && opts.tutorExplain && opts.tutorOn && opts.tutorOn()) { u.tg.wrong = { ref: q.ref, k }; await saveUser(u); rows.unshift([{ text: 'Why was my answer wrong? (AI tutor)', callback_data: 'tutor' }]); }
    return send(chat, lines.join('\n'), { reply_markup: { inline_keyboard: rows } });
  }

  bot.handle = async (update) => {
    try { if (update.message) await onMessage(update.message); else if (update.callback_query) await onCallback(update.callback_query); }
    catch (e) { console.warn('telegram update failed:', e.message); }
  };

  // the daily reminder, at the hour each student chose (18:00 Tashkent time unless they changed it).
  // Each hour is sent once a day; if the server was asleep at that hour, it goes out as soon as the server wakes the same day.
  bot.tick = async () => {
    if (!bot.ready) return;
    const now = Date.now(); const tHour = new Date(now + 5 * 3600e3).getUTCHours();
    const day = dayOf(now);
    let list = null, sent = 0;
    for (const h of HOURS) {
      if (h > tHour) break;
      if (h === DEFAULT_HOUR && (await store.get('tg:sent:' + day))) continue; // sent today by the earlier version
      if (!(await store.add('tg:sent:' + day + ':' + h, now))) continue;
      list = list || (await store.get('tg:list')) || [];
      for (const uid of list) {
        const u = await getUser(uid);
        if (!u || !u.tg || !u.tg.on || hourOf(u) !== h || u.tg.last === day) continue;
        const fl = festiveLine(now), gl = giftLine(u);
        const tl = opts.tourLine ? opts.tourLine(u, now) : '';
        const nd = opts.nudgeLine ? opts.nudgeLine(u, now) : null; // one friendly line: a mock, the notebook, or a hello
        const fct = opts.factLine ? opts.factLine(now) : ''; // a short "Did you know?" every third day
        const intro = [nd && nd.text, fl, tl, fct, countdownText(u, true), gl].filter(Boolean).join('\n\n');
        const rows = []; if (nd && nd.button) rows.push([{ text: nd.button, url: publicUrl + '/' + nd.hash }]); if (gl) rows.push(giftRow());
        try { u.tg.last = day; await saveUser(u); await sendQuestion(u, u.tg.chat, intro, rows.length ? rows : null); sent++; }
        catch (e) { if (/blocked|deactivated|not found/i.test(e.message)) { u.tg.on = false; await saveUser(u); } }
        await new Promise((r) => setTimeout(r, 60));
      }
    }
    if (sent) console.log('Telegram reminders sent:', sent);
    return sent;
  };
  bot.HOURS = HOURS; bot.hourOf = hourOf; bot.hourText = hourText;
  return bot;
}
module.exports = { makeBot, textQuestion, plain };
