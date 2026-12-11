import { tg } from './telegram.js';
import { loadAll, syncDeadlines } from './data.js';
import { scrapeGrades } from './moodle.js';
import { todayText } from './bot.js';
import { nowLocal, toMin, fmtDue, fmtLeft } from './time.js';
import { HOLIDAYS } from '../public/calc.js';

const STAGES = [72, 24, 3]; // hours before deadline
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

// Runs every 10 minutes. Free plan allows ~50 outgoing requests per run, so work is budgeted.
export async function cron(env, scheduledTime = Date.now()) {
  const db = env.DB;
  const t = nowLocal(scheduledTime);
  const nowSec = Math.floor(scheduledTime / 1000);
  let budget = 45;
  const send = async (chat_id, text, extra = {}) => {
    if (budget-- <= 0) return;
    await tg(env, 'sendMessage', { chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
  };
  const { results: users } = await db.prepare('SELECT * FROM users WHERE chat_id IS NOT NULL').all();

  for (const user of users) {
    if (budget <= 0) break;
    const inSemester = user.semester_start && user.semester_end && t.date >= user.semester_start && t.date <= user.semester_end
      && !HOLIDAYS.includes(t.date.slice(5));

    // 1) sync Moodle calendar every 2 h, grades every 6 h
    try {
      if (user.ics_url && nowSec - user.ics_synced_at > 2 * 3600 && budget > 5) { budget--; await syncDeadlines(env, user); }
      if (user.moodle_token && nowSec - user.moodle_synced_at > 6 * 3600 && budget > 15) {
        budget -= 10;
        try { await scrapeGrades(env, user); }
        catch (e) {
          if (e.code === 'COOKIE_DEAD') {
            await db.prepare('UPDATE users SET moodle_token=NULL WHERE id=?').bind(user.id).run();
            await send(user.chat_id, '🔑 Кука Moodle истекла — оценки больше не тянутся. Открой приложение → Настройки → вставь свежую MoodleSession, чтобы снова подтягивало.');
          } else { console.log('grades', user.id, e.message); }
        }
      }
    } catch (e) { console.log('sync', user.id, e.message); }

    const all = await loadAll(db, user.id);

    // 2) morning digest at 08:00
    if (user.notify_daily && t.minutes >= 8 * 60 && t.minutes < 11 * 60 && user.last_digest !== t.date) {
      await db.prepare('UPDATE users SET last_digest=? WHERE id=?').bind(t.date, user.id).run();
      const hasSomething = all.slots.some((s) => s.weekday === t.weekday) || all.deadlines.some((d) => !d.done && d.due_at > nowSec && d.due_at < nowSec + 48 * 3600);
      if (hasSomething) await send(user.chat_id, '☀️ ' + todayText(all));
    }

    // 3) attendance question after a block of classes ends (consecutive hours of one subject = one question)
    if (user.notify_attendance && inSemester) {
      const today = all.slots.filter((s) => s.weekday === t.weekday).sort((a, b) => a.start.localeCompare(b.start));
      const blocks = [];
      for (const s of today) {
        const last = blocks.at(-1);
        if (last && last.course_id === s.course_id && toMin(s.start) - toMin(last.slots.at(-1).end) <= 20) last.slots.push(s);
        else blocks.push({ course_id: s.course_id, slots: [s] });
      }
      for (const b of blocks) {
        const endMin = toMin(b.slots.at(-1).end);
        if (t.minutes < endMin || t.minutes > endMin + 90) continue;
        const ids = b.slots.map((s) => s.id);
        const marked = all.attendance.filter((a) => a.date === t.date && ids.includes(a.slot_id)).length;
        if (marked === ids.length) continue;
        const ins = await db.prepare('INSERT OR IGNORE INTO prompts (user_id, slot_id, date) VALUES (?,?,?)').bind(user.id, ids[0], t.date).run();
        if (!ins.meta.changes) continue;
        const name = all.courses.find((c) => c.id === b.course_id)?.name;
        const hours = ids.length > 1 ? ` (${ids.length} ч)` : '';
        await send(user.chat_id, `📍 <b>${esc(name)}</b> ${b.slots[0].start}–${b.slots.at(-1).end}${hours}\nБыл?`, {
          reply_markup: { inline_keyboard: [[
            { text: '✅ Был', callback_data: `att:${ids.join('.')}:${t.date}:p` },
            { text: '❌ Не был', callback_data: `att:${ids.join('.')}:${t.date}:a` },
          ], ...(ids.length > 1 ? [[{ text: 'Частично → отметить в приложении', web_app: { url: env.APP_URL + '#today' } }]] : [])] },
        });
      }
    }

    // 4) deadline reminders: 72 h, 24 h, 3 h before
    if (user.notify_deadlines) {
      for (const d of all.deadlines) {
        if (d.done || d.due_at <= nowSec) continue;
        const left = (d.due_at - nowSec) / 3600;
        const sent = (d.notified || '').split(',').filter(Boolean).map(Number);
        const due = STAGES.filter((h) => left <= h && !sent.includes(h));
        if (!due.length) continue;
        await db.prepare('UPDATE deadlines SET notified=? WHERE id=?').bind([...sent, ...due].join(','), d.id).run();
        const icon = left <= 3 ? '🔥' : left <= 24 ? '⏰' : '📌';
        await send(user.chat_id, `${icon} <b>${esc(d.title)}</b>${d.course ? ' · ' + esc(d.course) : ''}\nДедлайн ${fmtDue(d.due_at)}, осталось ${fmtLeft(d.due_at)}`,
          d.url ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть в Moodle', url: d.url }]] } } : {});
      }
    }
  }
}
