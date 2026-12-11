import { parseICS, toDeadlines } from './ics.js';
import { nowLocal } from './time.js';
import { gradeSummary, attendanceSummary, round } from '../public/calc.js';

export async function upsertUser(db, u, chatId = null) {
  await db.prepare(`INSERT INTO users (id, first_name, chat_id) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET first_name=excluded.first_name, chat_id=COALESCE(excluded.chat_id, users.chat_id)`)
    .bind(u.id, u.first_name || '', chatId).run();
  return db.prepare('SELECT * FROM users WHERE id=?').bind(u.id).first();
}

export async function ensureCourse(db, userId, name) {
  name = String(name || '').trim().slice(0, 80);
  if (!name) throw new Error('Пустое название предмета');
  const r = await db.prepare(`INSERT INTO courses (user_id, name) VALUES (?,?)
    ON CONFLICT(user_id,name) DO UPDATE SET name=excluded.name RETURNING id`).bind(userId, name).first();
  // default breakdown: one block per period
  const has = await db.prepare('SELECT 1 FROM components WHERE course_id=? LIMIT 1').bind(r.id).first();
  if (!has) {
    await db.batch([
      ['mid', 'RegMid'], ['end', 'RegEnd'], ['final', 'Final'],
    ].map(([p, n], i) => db.prepare('INSERT INTO components (user_id, course_id, period, name, weight, pos) VALUES (?,?,?,?,100,?)')
      .bind(userId, r.id, p, n, i)));
  }
  return r.id;
}

export async function loadAll(db, userId) {
  const q = (sql, ...a) => db.prepare(sql).bind(...a).all().then((r) => r.results);
  const [user, courses, slots, components, deadlines, att, items] = await Promise.all([
    db.prepare('SELECT * FROM users WHERE id=?').bind(userId).first(),
    q('SELECT id, name, moodle_id FROM courses WHERE user_id=? ORDER BY name', userId),
    q('SELECT * FROM slots WHERE user_id=? ORDER BY weekday, start', userId),
    q('SELECT * FROM components WHERE user_id=? ORDER BY course_id, period, pos, id', userId),
    q('SELECT * FROM deadlines WHERE user_id=? AND (due_at > unixepoch() - 3*86400 OR done=0) ORDER BY due_at LIMIT 200', userId),
    q('SELECT slot_id, course_id, date, status FROM attendance WHERE user_id=? ORDER BY date', userId),
    q('SELECT * FROM moodle_items WHERE user_id=? ORDER BY course_id, item_id', userId),
  ]);
  return { user, courses, slots, components, deadlines, attendance: att, moodleItems: items };
}

export function publicUser(u) {
  if (!u) return null;
  const { moodle_token, ...rest } = u;
  return { ...rest, moodle_connected: !!moodle_token };
}

// per-course numbers for bot messages
export function courseStats(all, today = nowLocal().date) {
  const sem = { start: all.user.semester_start, end: all.user.semester_end };
  return all.courses.map((c) => {
    const slots = all.slots.filter((s) => s.course_id === c.id);
    const inSem = (d) => (!sem.start || d >= sem.start) && (!sem.end || d <= sem.end);
    const marks = all.attendance.filter((a) => a.course_id === c.id && inSem(a.date));
    const att = sem.start && sem.end && slots.length ? attendanceSummary(slots,
      { present: marks.filter((m) => m.status === 'present').length, absent: marks.filter((m) => m.status === 'absent').length },
      sem, today) : null;
    const g = gradeSummary(all.components.filter((x) => x.course_id === c.id));
    return { course: c, att, grades: g };
  });
}

export async function syncDeadlines(env, user) {
  if (!user.ics_url) return { added: 0 };
  const r = await fetch(user.ics_url, { headers: { 'user-agent': 'UniBot/1.0' } });
  if (!r.ok) throw new Error(`Календарь ответил ${r.status}`);
  const text = await r.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('По ссылке не календарь .ics');
  const list = toDeadlines(parseICS(text)).filter((d) => d.due_at > Date.now() / 1000 - 14 * 86400);
  const db = env.DB;
  const stmts = list.map((d) => db.prepare(`INSERT INTO deadlines (user_id, uid, title, course, due_at, url, source)
      VALUES (?,?,?,?,?,?, 'ics')
      ON CONFLICT(user_id, uid) DO UPDATE SET title=excluded.title, course=excluded.course, url=excluded.url,
        notified = CASE WHEN deadlines.due_at != excluded.due_at THEN '' ELSE deadlines.notified END,
        due_at=excluded.due_at`)
    .bind(user.id, d.uid, d.title.slice(0, 200), d.course, d.due_at, d.url));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  await db.prepare('UPDATE users SET ics_synced_at=unixepoch() WHERE id=?').bind(user.id).run();
  return { added: list.length };
}

export { round };
