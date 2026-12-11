import { upsertUser, ensureCourse, loadAll, publicUser, syncDeadlines } from './data.js';
import { parseICS, toSlots, toDeadlines } from './ics.js';
import { cookieHeader, validateCookie, scrapeGrades, sealToken, CookieDead } from './moodle.js';
import { nowLocal } from './time.js';

const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, n = 200) => (v == null ? null : String(v).trim().slice(0, n) || null);

async function state(env, userId) {
  const all = await loadAll(env.DB, userId);
  return { ...all, user: publicUser(all.user), today: nowLocal(), moodleUrl: env.MOODLE_URL };
}

function cleanSlot(b) {
  const weekday = Number(b.weekday);
  if (!(weekday >= 1 && weekday <= 7)) throw err('Неверный день');
  if (!TIME.test(b.start) || !TIME.test(b.end) || b.start >= b.end) throw err('Неверное время');
  const link = str(b.teams_link, 600);
  if (link && !/^https:\/\//.test(link)) throw err('Ссылка должна начинаться с https://');
  return {
    weekday, start: b.start, end: b.end,
    kind: b.kind === 'practice' ? 'practice' : 'lecture',
    mode: b.mode === 'online' ? 'online' : 'offline',
    building: ['main', 'iec', 'korkem'].includes(b.building) ? b.building : 'main',
    assembly_hall: b.assembly_hall ? 1 : 0,
    room: str(b.room, 40),
    teams_link: link,
  };
}

async function fetchIcs(body) {
  if (body.text) return String(body.text).slice(0, 2_000_000);
  const u = str(body.url, 1000);
  if (!u || !/^https:\/\//.test(u)) throw err('Нужна https-ссылка на календарь');
  const r = await fetch(u.replace(/^webcal:/, 'https:'));
  if (!r.ok) throw err(`Календарь ответил ${r.status}`);
  return r.text();
}

export async function api(env, tgUser, req, url) {
  const db = env.DB;
  const uid = tgUser.id;
  await upsertUser(db, tgUser);
  const path = url.pathname.replace(/^\/api/, '');
  const m = req.method;
  const body = m === 'GET' || m === 'DELETE' ? {} : await req.json().catch(() => ({}));
  let mm;

  if (path === '/state' && m === 'GET') return state(env, uid);

  if (path === '/settings' && m === 'PUT') {
    const s = body;
    for (const k of ['semester_start', 'semester_end']) if (s[k] && !DATE.test(s[k])) throw err('Неверная дата');
    const ics = str(s.ics_url, 1000);
    if (ics && !/^(https|webcal):\/\//.test(ics)) throw err('Ссылка календаря должна быть https://');
    await db.prepare(`UPDATE users SET semester_start=?, semester_end=?, ics_url=?, notify_daily=?, notify_deadlines=?, notify_attendance=? WHERE id=?`)
      .bind(s.semester_start || null, s.semester_end || null, ics ? ics.replace(/^webcal:/, 'https:') : null,
        s.notify_daily ? 1 : 0, s.notify_deadlines ? 1 : 0, s.notify_attendance ? 1 : 0, uid).run();
    return state(env, uid);
  }

  // ---- schedule ----
  if (path === '/slots' && m === 'POST') {
    const s = cleanSlot(body);
    const courseId = await ensureCourse(db, uid, body.course);
    if (body.id) {
      await db.prepare(`UPDATE slots SET course_id=?, weekday=?, start=?, end=?, kind=?, mode=?, building=?, assembly_hall=?, room=?, teams_link=? WHERE id=? AND user_id=?`)
        .bind(courseId, s.weekday, s.start, s.end, s.kind, s.mode, s.building, s.assembly_hall, s.room, s.teams_link, body.id, uid).run();
    } else {
      await db.prepare(`INSERT INTO slots (user_id, course_id, weekday, start, end, kind, mode, building, assembly_hall, room, teams_link) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(uid, courseId, s.weekday, s.start, s.end, s.kind, s.mode, s.building, s.assembly_hall, s.room, s.teams_link).run();
    }
    return state(env, uid);
  }
  if ((mm = path.match(/^\/slots\/(\d+)$/)) && m === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM slots WHERE id=? AND user_id=?').bind(mm[1], uid),
      db.prepare('DELETE FROM attendance WHERE slot_id=? AND user_id=?').bind(mm[1], uid),
    ]);
    return state(env, uid);
  }
  if (path === '/slots/import' && m === 'POST') {
    const list = (body.slots || []).slice(0, 80);
    if (body.replace) await db.prepare('DELETE FROM slots WHERE user_id=?').bind(uid).run();
    for (const raw of list) {
      const s = cleanSlot(raw);
      const courseId = await ensureCourse(db, uid, raw.course);
      await db.prepare(`INSERT INTO slots (user_id, course_id, weekday, start, end, kind, mode, building, assembly_hall, room, teams_link) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(uid, courseId, s.weekday, s.start, s.end, s.kind, s.mode, s.building, s.assembly_hall, s.room, s.teams_link).run();
    }
    return state(env, uid);
  }
  if (path === '/ics/preview' && m === 'POST') {
    const text = await fetchIcs(body);
    if (!text.includes('BEGIN:VCALENDAR')) throw err('Это не .ics календарь');
    const events = parseICS(text);
    return { slots: toSlots(events), deadlines: toDeadlines(events).length, events: events.length };
  }

  // ---- courses ----
  if ((mm = path.match(/^\/courses\/(\d+)$/))) {
    const id = Number(mm[1]);
    const own = await db.prepare('SELECT id FROM courses WHERE id=? AND user_id=?').bind(id, uid).first();
    if (!own) throw err('Нет такого предмета', 404);
    if (m === 'PUT') {
      const name = str(body.name, 80);
      if (!name) throw err('Пустое название');
      await db.prepare('UPDATE courses SET name=? WHERE id=?').bind(name, id).run();
    } else if (m === 'DELETE') {
      await db.batch(['slots', 'attendance', 'components', 'moodle_items'].map((t) =>
        db.prepare(`DELETE FROM ${t} WHERE course_id=? AND user_id=?`).bind(id, uid))
        .concat(db.prepare('DELETE FROM courses WHERE id=?').bind(id)));
    }
    return state(env, uid);
  }
  if (path === '/courses' && m === 'POST') {
    await ensureCourse(db, uid, body.name);
    return state(env, uid);
  }

  // ---- attendance ----
  if (path === '/attendance' && m === 'POST') {
    const ids = [].concat(body.slot_id).map(Number);
    if (!DATE.test(body.date)) throw err('Неверная дата');
    if (body.date > nowLocal().date) throw err('Будущие пары отмечать рано');
    const stmts = [];
    for (const id of ids) {
      const slot = await db.prepare('SELECT course_id FROM slots WHERE id=? AND user_id=?').bind(id, uid).first();
      if (!slot) continue;
      stmts.push(body.status
        ? db.prepare(`INSERT INTO attendance (user_id, slot_id, course_id, date, status) VALUES (?,?,?,?,?)
            ON CONFLICT(user_id, slot_id, date) DO UPDATE SET status=excluded.status`)
          .bind(uid, id, slot.course_id, body.date, body.status === 'absent' ? 'absent' : 'present')
        : db.prepare('DELETE FROM attendance WHERE user_id=? AND slot_id=? AND date=?').bind(uid, id, body.date));
    }
    if (stmts.length) await db.batch(stmts);
    return state(env, uid);
  }

  // ---- grades ----
  if (path === '/components' && m === 'PUT') {
    const courseId = Number(body.course_id);
    const own = await db.prepare('SELECT id FROM courses WHERE id=? AND user_id=?').bind(courseId, uid).first();
    if (!own) throw err('Нет такого предмета', 404);
    const list = (body.components || []).slice(0, 60);
    const stmts = [db.prepare('DELETE FROM components WHERE course_id=? AND user_id=?').bind(courseId, uid)];
    list.forEach((c, i) => {
      if (!['mid', 'end', 'final'].includes(c.period)) throw err('Неверный период');
      const w = Number(c.weight), max = Number(c.max) || 100;
      const score = c.score === '' || c.score == null ? null : Number(c.score);
      if (!(w > 0 && w <= 100)) throw err('Вес должен быть от 0 до 100');
      if (score != null && !(score >= 0 && score <= max)) throw err(`Оценка «${c.name}» вне 0–${max}`);
      stmts.push(db.prepare('INSERT INTO components (user_id, course_id, period, name, weight, score, max, pos, moodle_item) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(uid, courseId, c.period, str(c.name, 80) || 'Без названия', w, score, max, i, c.moodle_item ? Number(c.moodle_item) : null));
    });
    await db.batch(stmts);
    return state(env, uid);
  }

  // ---- deadlines ----
  if (path === '/deadlines' && m === 'POST') {
    const due = Number(body.due_at);
    if (!str(body.title) || !(due > 0)) throw err('Нужно название и дата');
    await db.prepare(`INSERT INTO deadlines (user_id, uid, title, course, due_at, source) VALUES (?,?,?,?,?, 'manual')`)
      .bind(uid, `manual-${Date.now()}`, str(body.title), str(body.course, 80), due).run();
    return state(env, uid);
  }
  if ((mm = path.match(/^\/deadlines\/(\d+)$/))) {
    if (m === 'PATCH') await db.prepare('UPDATE deadlines SET done=? WHERE id=? AND user_id=?').bind(body.done ? 1 : 0, mm[1], uid).run();
    if (m === 'DELETE') await db.prepare('DELETE FROM deadlines WHERE id=? AND user_id=?').bind(mm[1], uid).run();
    return state(env, uid);
  }
  if (path === '/deadlines/sync' && m === 'POST') {
    const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(uid).first();
    if (!user.ics_url) throw err('Сначала вставь ссылку календаря Moodle в настройках');
    const r = await syncDeadlines(env, user);
    return { ...(await state(env, uid)), synced: r };
  }

  // ---- Moodle grades (cookie scraping) ----
  if (path === '/moodle/connect' && m === 'POST') {
    const cookie = cookieHeader(body.cookie);
    if (!cookie) throw err('Вставь значение cookie MoodleSession');
    let courses;
    try { courses = await validateCookie(env, cookie); }
    catch (e) { throw err(e.code === 'COOKIE_DEAD' ? 'Кука не принята — скопируй свежую MoodleSession и войди в Moodle заново' : 'Не достучался до Moodle: ' + e.message); }
    await db.prepare('UPDATE users SET moodle_token=? WHERE id=?').bind(await sealToken(env, body.cookie.trim()), uid).run();
    const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(uid).first();
    const r = await scrapeGrades(env, user).catch((e) => { throw err('Кука принята, но оценки не прочитались: ' + e.message); });
    return { ...(await state(env, uid)), synced: r, moodleName: `${courses} курсов` };
  }
  if (path === '/moodle/sync' && m === 'POST') {
    const user = await db.prepare('SELECT * FROM users WHERE id=?').bind(uid).first();
    if (!user.moodle_token) throw err('Moodle не подключён');
    let r;
    try { r = await scrapeGrades(env, user); }
    catch (e) {
      if (e.code === 'COOKIE_DEAD') { await db.prepare('UPDATE users SET moodle_token=NULL WHERE id=?').bind(uid).run(); throw err('Кука Moodle истекла — вставь свежую в настройках'); }
      throw err(e.message);
    }
    return { ...(await state(env, uid)), synced: r };
  }
  if (path === '/moodle' && m === 'DELETE') {
    await db.batch([
      db.prepare('UPDATE users SET moodle_token=NULL, moodle_userid=NULL WHERE id=?').bind(uid),
      db.prepare('DELETE FROM moodle_items WHERE user_id=?').bind(uid),
    ]);
    return state(env, uid);
  }

  if (path === '/me' && m === 'DELETE') {
    await db.batch(['slots', 'attendance', 'components', 'moodle_items', 'deadlines', 'prompts', 'courses']
      .map((t) => db.prepare(`DELETE FROM ${t} WHERE user_id=?`).bind(uid))
      .concat(db.prepare('DELETE FROM users WHERE id=?').bind(uid)));
    return { deleted: true };
  }

  throw err('Не найдено', 404);
}
