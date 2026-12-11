import { tg } from './telegram.js';
import { upsertUser, loadAll, courseStats, round } from './data.js';
import { nowLocal, fmtDue, fmtLeft, WEEKDAYS } from './time.js';
import { trimesterInfo, status } from '../public/calc.js';

const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const appButton = (env, text = 'Открыть приложение') => ({ inline_keyboard: [[{ text, web_app: { url: env.APP_URL } }]] });

export async function setupBot(env, origin) {
  const appUrl = env.APP_URL || origin;
  return {
    webhook: await tg(env, 'setWebhook', {
      url: `${origin}/bot`, secret_token: env.WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'], drop_pending_updates: true,
    }),
    commands: await tg(env, 'setMyCommands', { commands: [
      { command: 'today', description: 'Пары и дедлайны на сегодня' },
      { command: 'deadlines', description: 'Ближайшие дедлайны' },
      { command: 'att', description: 'Посещаемость по предметам' },
      { command: 'grades', description: 'Оценки и сколько нужно набрать' },
      { command: 'app', description: 'Открыть приложение' },
    ] }),
    menu: await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Учёба', web_app: { url: appUrl } } }),
  };
}

export async function handleUpdate(env, update) {
  if (update.callback_query) return onCallback(env, update.callback_query);
  const msg = update.message;
  if (!msg?.text || msg.chat.type !== 'private') return;
  await upsertUser(env.DB, msg.from, msg.chat.id);
  const cmd = msg.text.split(/[\s@]/)[0];
  const send = (text, extra = {}) => tg(env, 'sendMessage', { chat_id: msg.chat.id, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

  if (cmd === '/start' || cmd === '/app') {
    return send(
      `Привет, ${esc(msg.from.first_name)}.\n\nЯ слежу за расписанием, посещаемостью, оценками и дедлайнами из Moodle.\n\n` +
      `1. Открой приложение и заполни расписание (вручную или из .ics).\n2. В настройках укажи даты триместра и ссылку календаря Moodle.\n` +
      `3. После каждой пары я спрошу, был ли ты. Враньё на твоей совести.`,
      { reply_markup: appButton(env) });
  }
  const all = await loadAll(env.DB, msg.from.id);
  if (cmd === '/today') return send(todayText(all), { reply_markup: appButton(env) });
  if (cmd === '/deadlines') return send(deadlinesText(all, 14 * 86400, 15) || 'Дедлайнов нет. Подозрительно.');
  if (cmd === '/att') return send(attText(all));
  if (cmd === '/grades') return send(gradesText(all));
  return send('Команды: /today /deadlines /att /grades', { reply_markup: appButton(env) });
}

async function onCallback(env, cq) {
  const [kind, ids, date, st] = (cq.data || '').split(':');
  if (kind !== 'att') return tg(env, 'answerCallbackQuery', { callback_query_id: cq.id });
  const uid = cq.from.id;
  const stmts = [];
  for (const id of ids.split('.').map(Number)) {
    const slot = await env.DB.prepare('SELECT course_id FROM slots WHERE id=? AND user_id=?').bind(id, uid).first();
    if (slot) stmts.push(env.DB.prepare(`INSERT INTO attendance (user_id, slot_id, course_id, date, status) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id, slot_id, date) DO UPDATE SET status=excluded.status`).bind(uid, id, slot.course_id, date, st === 'p' ? 'present' : 'absent'));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const all = await loadAll(env.DB, uid);
  const slot = all.slots.find((s) => s.id === Number(ids.split('.')[0]));
  const stat = slot && courseStats(all).find((c) => c.course.id === slot.course_id);
  let tail = '';
  if (stat?.att) {
    const a = stat.att;
    tail = a.skipsLeft < 0 ? `\n🚨 Лимит пропусков превышен на ${-a.skipsLeft}. Привет, летка.`
      : `\nПосещаемость ${round(a.current * 100)}%, пропусков в запасе: ${a.skipsLeft}`;
  }
  await tg(env, 'editMessageText', {
    chat_id: cq.message.chat.id, message_id: cq.message.message_id, parse_mode: 'HTML',
    text: `${cq.message.text}\n\n${st === 'p' ? '✅ Был' : '❌ Пропустил'}${tail}`,
  });
  return tg(env, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'Записал' });
}

export function todayText(all) {
  const t = nowLocal();
  const slots = all.slots.filter((s) => s.weekday === t.weekday);
  const name = (id) => all.courses.find((c) => c.id === id)?.name || '?';
  let out = `<b>${WEEKDAYS[t.weekday]}, ${t.date.slice(8)}.${t.date.slice(5, 7)}</b>`;
  const tri = trimesterInfo(all.user?.semester_start, all.user?.semester_end, t.date);
  if (tri && tri.week >= 1 && tri.week <= tri.weeks) {
    out += ` · неделя ${tri.week}/${tri.weeks}`;
    if (tri.toRk1 > 0 && tri.toRk1 <= 14) out += `\n⚠️ До РК1 ${tri.toRk1} дн.`;
    if (tri.toRk2 > 0 && tri.toRk2 <= 14) out += `\n⚠️ До РК2 ${tri.toRk2} дн.`;
  }
  out += '\n\n';
  out += slots.length ? slots.map((s) => `<code>${s.start}</code> ${esc(name(s.course_id))}${s.mode === 'online' ? ' · онлайн' : s.room ? ' · ' + esc(s.room) : ''}`).join('\n')
    : 'Пар нет. Отдыхай, но не слишком.';
  const dl = deadlinesText(all, 48 * 3600, 5);
  if (dl) out += `\n\n<b>Дедлайны (48 ч)</b>\n${dl}`;
  const danger = courseStats(all).filter((c) => c.att && (c.att.skipsLeft <= 1 || c.att.paceFinal < 0.7));
  if (danger.length) out += '\n\n<b>Посещаемость на грани</b>\n' + danger.map((c) => `• ${esc(c.course.name)}: в запасе ${Math.max(0, c.att.skipsLeft)}, в таком темпе будет ${round(c.att.paceFinal * 100)}%`).join('\n');
  return out;
}

export function deadlinesText(all, horizonSec, limit) {
  const now = Date.now() / 1000;
  return all.deadlines.filter((d) => !d.done && d.due_at > now && d.due_at < now + horizonSec).slice(0, limit)
    .map((d) => `• <b>${esc(d.title)}</b>${d.course ? ' · ' + esc(d.course) : ''}\n   ${fmtDue(d.due_at)} (через ${fmtLeft(d.due_at)})`).join('\n');
}

function attText(all) {
  const st = courseStats(all).filter((c) => c.att);
  if (!st.length) return 'Нет данных. Заполни расписание и даты триместра в приложении.';
  return '<b>Посещаемость</b> (минимум 70%)\n\n' + st.map(({ course, att: a }) =>
    `${a.skipsLeft < 0 ? '🚨' : a.skipsLeft <= 1 || a.paceFinal < 0.7 ? '⚠️' : '✅'} <b>${esc(course.name)}</b>\n` +
    `   сейчас ${round(a.current * 100)}% · прогноз ${round(a.paceFinal * 100)}% · можно пропустить ещё ${Math.max(0, a.skipsLeft)}`).join('\n');
}

function gradesText(all) {
  const st = courseStats(all);
  if (!st.length) return 'Предметов нет.';
  const f = (v) => (v === Infinity || v > 100 ? 'нереально' : v <= 0 ? 'уже есть' : round(v) + '%');
  return '<b>Оценки</b>\n\n' + st.map(({ course, grades: g }) => {
    const head = `<b>${esc(course.name)}</b>: набрано ${round(g.known)} из ${round(g.known + g.remainingWeight)} возможных`;
    if (g.complete) return `${head}\n   итог ${round(g.known)} → ${({ scholarship: 'стипендия ✅', pass: 'без стипендии', fail: 'не сдал' })[status(g.known)]}`;
    const fin = g.needFinalScholarship != null
      ? `\n   на финале нужно: ${f(g.needFinalPass)} чтобы сдать, ${f(g.needFinalScholarship)} на стипендию`
      : `\n   в среднем на остальном: ${f(g.needPass)} чтобы сдать, ${f(g.needScholarship)} на стипендию`;
    const bad = g.rules.filter((r) => !r.ok).map((r) => `\n   🚨 ${r.text}`).join('');
    return head + fin + bad;
  }).join('\n\n');
}
