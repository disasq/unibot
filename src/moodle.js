// Moodle grades via cookie scraping.
// AITU disabled the mobile web service (launch.php → "Web service is not available"),
// so instead of a token we replay the user's MoodleSession cookie and parse the
// per-course user grade report (/grade/report/user/index.php?id=COURSEID).

// AES-GCM for the stored cookie (ENC_KEY secret: any long random string).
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

// Accept either a raw MoodleSession value, or a full "name=value; name2=value2" cookie string.
export function cookieHeader(raw) {
  const s = String(raw || '').trim().replace(/^Cookie:\s*/i, '');
  if (!s) return '';
  if (s.includes('=')) return s.replace(/\s*;\s*/g, '; ');     // already name=value(s)
  return `MoodleSession=${s}`;                                  // bare value
}

export class CookieDead extends Error { constructor(m) { super(m); this.code = 'COOKIE_DEAD'; } }

async function get(env, cookie, path) {
  const r = await fetch(`${env.MOODLE_URL}${path}`, {
    headers: { cookie, 'user-agent': 'Mozilla/5.0 UniBot', 'accept-language': 'en' },
    redirect: 'follow',
  });
  const html = await r.text();
  if (/\/login\/index\.php/.test(r.url) || (/name="password"/.test(html) && !/user-grade/.test(html))) {
    throw new CookieDead('Кука Moodle не принята или истекла');
  }
  return html;
}

const stripTags = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
  .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—');
const num = (s) => {
  const t = String(s).replace(/Actions|Grade analysis/g, '').trim();
  if (!t || t === '-' || t === '—') return null;
  const m = t.replace(',', '.').match(/-?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) : null;
};
const cell = (row, col) => {
  const m = row.match(new RegExp(`<t[hd][^>]*class="[^"]*column-${col}[^"]*"[^>]*>([\\s\\S]*?)</t[hd]>`, 'i'));
  return m ? decode(stripTags(m[1])) : null;
};

// Parse /grade/report/user/index.php HTML → { course, items:[{name,score,max}] }.
export function parseGradeReport(html) {
  const items = [];
  let course = null;
  const rows = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    const nm = row.match(/<t[hd][^>]*class="([^"]*column-itemname[^"]*)"[^>]*>([\s\S]*?)<\/t[hd]>/i);
    if (!nm) continue;
    const cls = nm[1];
    const inner = nm[2];
    const link = inner.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
    const name = decode(stripTags(link ? link[1] : inner));
    if (/\bcategory\b/.test(cls)) { if (!course && name) course = name.split('|')[0].trim(); continue; }
    if (!/\bitem\b/.test(cls) || !name) continue;
    const range = cell(row, 'range');                 // "0–100"
    const max = range ? (num(range.split(/[–—-]/).pop()) ?? 100) : 100;
    items.push({ name, score: num(cell(row, 'grade')), max });
  }
  return { course, items };
}

const STOP = new Set(['and', 'of', 'the', 'in', 'for', 'to', 'with', 'и', 'в', 'на']);
export function initials(name) {
  return name.replace(/\(.*?\)/g, '').split(/[\s\-–:,]+/).filter((w) => w && !STOP.has(w.toLowerCase()))
    .map((w) => w[0]).join('').toUpperCase();
}
const norm = (s) => s.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');

// pick our app course for a Moodle course name: exact / contains / abbreviation
export function matchCourse(ours, name) {
  for (const c of ours) if (norm(c.name) === norm(name)) return c;
  for (const c of ours) {
    const n = norm(c.name);
    if (n.length >= 4 && norm(name).includes(n)) return c;
    if (initials(name) === c.name.toUpperCase().replace(/\s/g, '')) return c;
  }
  return null;
}

// stable positive int id for a scraped item (no numeric id when scraping)
export function itemId(courseId, name) {
  const s = `${courseId}|${norm(name)}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return (h % 2_000_000_000) + 1;
}

export async function getCourseIds(env, cookie) {
  const html = await get(env, cookie, '/my/');
  return [...new Set((html.match(/course\/view\.php\?id=(\d+)/g) || []).map((s) => +s.match(/id=(\d+)/)[1]))].slice(0, 30);
}

// Validate a cookie: returns the user's enrolled course count, or throws CookieDead.
export async function validateCookie(env, cookie) {
  const ids = await getCourseIds(env, cookie);
  return ids.length;
}

export async function scrapeGrades(env, user) {
  const db = env.DB;
  const cookie = cookieHeader(await openToken(env, user.moodle_token));
  if (!cookie) throw new CookieDead('Нет куки Moodle');
  const courseIds = await getCourseIds(env, cookie);
  const { results: ours } = await db.prepare('SELECT * FROM courses WHERE user_id=?').bind(user.id).all();
  let items = 0, updated = 0, scanned = 0;
  for (const cid of courseIds) {
    let html;
    try { html = await get(env, cookie, '/grade/report/user/index.php?id=' + cid); }
    catch (e) { if (e.code === 'COOKIE_DEAD') throw e; console.log('grade fetch', cid, e.message); continue; }
    const { course: cname, items: parsed } = parseGradeReport(html);
    if (!parsed.length || !cname) continue;
    scanned++;

    let course = ours.find((c) => c.moodle_id === cid) || matchCourse(ours, cname);
    if (!course) {
      course = await db.prepare(`INSERT INTO courses (user_id, name, moodle_id) VALUES (?,?,?)
        ON CONFLICT(user_id,name) DO UPDATE SET moodle_id=excluded.moodle_id RETURNING *`).bind(user.id, cname.slice(0, 80), cid).first();
      ours.push(course);
    } else if (course.moodle_id !== cid) {
      await db.prepare('UPDATE courses SET moodle_id=? WHERE id=?').bind(cid, course.id).run();
      course.moodle_id = cid;
    }

    const stmts = [];
    for (const it of parsed) {
      const id = itemId(course.id, it.name);
      items++;
      stmts.push(db.prepare(`INSERT INTO moodle_items (user_id, course_id, item_id, name, score, max) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id,item_id) DO UPDATE SET name=excluded.name, score=excluded.score, max=excluded.max, course_id=excluded.course_id`)
        .bind(user.id, course.id, id, it.name, it.score, it.max));
      stmts.push(db.prepare('UPDATE components SET score=?, max=? WHERE user_id=? AND moodle_item=?')
        .bind(it.score, it.max, user.id, id));
    }
    if (stmts.length) {
      const res = await db.batch(stmts);
      updated += res.filter((r, i) => i % 2 === 1).reduce((s, r) => s + (r.meta?.changes || 0), 0);
    }
    // auto-link components to scraped items with the same name
    const { results: free } = await db.prepare('SELECT id, name FROM components WHERE course_id=? AND moodle_item IS NULL').bind(course.id).all();
    const links = [];
    for (const c of free) {
      const it = parsed.find((x) => norm(x.name) === norm(c.name));
      if (!it) continue;
      links.push(db.prepare('UPDATE components SET moodle_item=?, score=?, max=? WHERE id=?')
        .bind(itemId(course.id, it.name), it.score, it.max, c.id));
    }
    if (links.length) { await db.batch(links); updated += links.length; }
  }
  await db.prepare('UPDATE users SET moodle_synced_at=? WHERE id=?').bind(Math.floor(Date.now() / 1000), user.id).run();
  return { courses: scanned, items, updated };
}
