// Moodle mobile web-service client (grades sync).
// AITU logs in via Microsoft, so the token is taken once from the mobile-app launch flow:
//   {MOODLE_URL}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=12345&urlscheme=moodlemobile
// After login the browser tries to open  moodlemobile://token=BASE64  — the user pastes that link.

export function extractToken(input) {
  const s = String(input || '').trim();
  if (/^[a-f0-9]{32}$/i.test(s)) return s;
  const m = s.match(/token=([A-Za-z0-9+/=_-]+)/);
  if (!m) return null;
  try {
    const decoded = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const parts = decoded.split(':::');            // signature:::token[:::privatetoken]
    return /^[a-f0-9]{32}$/i.test(parts[1]) ? parts[1] : null;
  } catch { return null; }
}

// AES-GCM for the stored token (ENC_KEY secret: any long random string)
async function key(env) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(env.ENC_KEY));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealToken(env, token) {
  if (!env.ENC_KEY) return token;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(token)));
  return 'enc:' + btoa(String.fromCharCode(...iv, ...ct));
}
export async function openToken(env, stored) {
  if (!stored?.startsWith('enc:')) return stored;
  const b = Uint8Array.from(atob(stored.slice(4)), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, await key(env), b.slice(12));
  return new TextDecoder().decode(pt);
}

export async function ws(env, token, fn, args = {}) {
  const body = new URLSearchParams({ wstoken: token, wsfunction: fn, moodlewsrestformat: 'json' });
  for (const [k, v] of Object.entries(args)) body.set(k, String(v));
  const r = await fetch(`${env.MOODLE_URL}/webservice/rest/server.php`, { method: 'POST', body });
  const j = await r.json();
  if (j && j.exception) throw new Error(`${fn}: ${j.message || j.errorcode}`);
  return j;
}

const STOP = new Set(['and', 'of', 'the', 'in', 'for', 'to', 'with', 'и', 'в', 'на']);
export function initials(name) {
  return name.replace(/\(.*?\)/g, '').split(/[\s\-–:,]+/).filter((w) => w && !STOP.has(w.toLowerCase()))
    .map((w) => w[0]).join('').toUpperCase();
}
const norm = (s) => s.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');

// pick our course for a Moodle course: exact / contains / abbreviation
export function matchCourse(ours, mc) {
  const names = [mc.shortname, mc.fullname].filter(Boolean);
  for (const c of ours) {
    const n = norm(c.name);
    if (!n) continue;
    if (names.some((x) => norm(x) === n)) return c;
  }
  for (const c of ours) {
    const n = norm(c.name);
    if (n.length >= 4 && names.some((x) => norm(x).includes(n))) return c;
    if (names.some((x) => initials(x) === c.name.toUpperCase().replace(/\s/g, ''))) return c;
  }
  return null;
}

export async function syncGrades(env, user) {
  const db = env.DB;
  const token = await openToken(env, user.moodle_token);
  let uid = user.moodle_userid;
  if (!uid) {
    const info = await ws(env, token, 'core_webservice_get_site_info');
    uid = info.userid;
    await db.prepare('UPDATE users SET moodle_userid=? WHERE id=?').bind(uid, user.id).run();
  }
  const mcourses = await ws(env, token, 'core_enrol_get_users_courses', { userid: uid });
  const { results: ours } = await db.prepare('SELECT * FROM courses WHERE user_id=?').bind(user.id).all();
  let items = 0, updated = 0;
  for (const mc of mcourses.slice(0, 25)) {
    let course = ours.find((c) => c.moodle_id === mc.id) || matchCourse(ours, mc);
    if (!course) {
      const name = mc.shortname || mc.fullname;
      const r = await db.prepare('INSERT INTO courses (user_id, name, moodle_id) VALUES (?,?,?) ON CONFLICT(user_id,name) DO UPDATE SET moodle_id=excluded.moodle_id RETURNING *')
        .bind(user.id, name, mc.id).first();
      course = r; ours.push(r);
    } else if (course.moodle_id !== mc.id) {
      await db.prepare('UPDATE courses SET moodle_id=? WHERE id=?').bind(mc.id, course.id).run();
      course.moodle_id = mc.id;
    }
    let report;
    try { report = await ws(env, token, 'gradereport_user_get_grade_items', { courseid: mc.id, userid: uid }); }
    catch (e) { console.log('grades', mc.id, e.message); continue; }
    const gi = report.usergrades?.[0]?.gradeitems || [];
    const stmts = [];
    for (const g of gi) {
      if (g.itemtype === 'course') continue;
      const name = g.itemtype === 'category' ? `Σ ${g.itemname || 'Категория'}` : (g.itemname || 'Без названия');
      const score = g.graderaw ?? null;
      items++;
      stmts.push(db.prepare(`INSERT INTO moodle_items (user_id, course_id, item_id, name, score, max) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id,item_id) DO UPDATE SET name=excluded.name, score=excluded.score, max=excluded.max, course_id=excluded.course_id`)
        .bind(user.id, course.id, g.id, name, score, g.grademax ?? 100));
      stmts.push(db.prepare('UPDATE components SET score=?, max=? WHERE user_id=? AND moodle_item=?')
        .bind(score, g.grademax ?? 100, user.id, g.id));
    }
    if (stmts.length) {
      const res = await db.batch(stmts);
      updated += res.filter((r, i) => i % 2 === 1).reduce((s, r) => s + (r.meta?.changes || 0), 0);
    }
    // auto-link components to Moodle items with the same name ("Quiz 1" ↔ "Quiz 1")
    const { results: free } = await db.prepare('SELECT id, name FROM components WHERE course_id=? AND moodle_item IS NULL').bind(course.id).all();
    const taken = new Set();
    const links = [];
    for (const c of free) {
      const g = gi.find((x) => x.itemtype !== 'course' && !taken.has(x.id) && x.itemname && norm(x.itemname) === norm(c.name));
      if (!g) continue;
      taken.add(g.id);
      links.push(db.prepare('UPDATE components SET moodle_item=?, score=?, max=? WHERE id=?').bind(g.id, g.graderaw ?? null, g.grademax ?? 100, c.id));
    }
    if (links.length) { await db.batch(links); updated += links.length; }
  }
  await db.prepare('UPDATE users SET moodle_synced_at=? WHERE id=?').bind(Math.floor(Date.now() / 1000), user.id).run();
  return { courses: mcourses.length, items, updated };
}
