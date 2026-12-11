// Minimal iCalendar parser: enough for Moodle calendar export and Outlook/Teams schedules.
const TZ_OFFSET_MIN = 300; // Asia/Almaty, UTC+5 (no DST)

export function parseICS(text) {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(finish(cur)); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const head = line.slice(0, i);
    const value = line.slice(i + 1);
    const [name, ...params] = head.split(';');
    const p = {};
    for (const kv of params) { const [k, v] = kv.split('='); p[k.toUpperCase()] = v; }
    cur[name.toUpperCase()] = { value, params: p };
  }
  return events.filter((e) => e.start);
}

function unescape(s = '') {
  return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
}

// returns unix ms
export function parseDate(prop) {
  if (!prop) return null;
  const v = prop.value.trim();
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (z) return utc;
  // floating or TZID time: treat as local Almaty time
  return utc - TZ_OFFSET_MIN * 60000;
}

function finish(e) {
  const start = parseDate(e.DTSTART);
  const end = parseDate(e.DTEND) ?? start;
  return {
    uid: e.UID?.value || `${e.SUMMARY?.value}-${start}`,
    summary: unescape(e.SUMMARY?.value),
    description: unescape(e.DESCRIPTION?.value),
    location: unescape(e.LOCATION?.value),
    category: unescape(e.CATEGORIES?.value),
    url: e.URL?.value || null,
    rrule: e.RRULE?.value || null,
    start,
    end,
  };
}

// local (Almaty) parts of a timestamp
export function localParts(ms) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    weekday: ((d.getUTCDay() + 6) % 7) + 1,
  };
}

// Events with zero duration are deadlines (Moodle "due" events).
export function toDeadlines(events) {
  return events
    .filter((e) => e.end - e.start < 60000)
    .map((e) => ({
      uid: e.uid,
      title: e.summary.replace(/\s+(is due|должно быть выполнено|closes|закрывается)$/i, '').trim() || e.summary,
      course: e.category || null,
      due_at: Math.floor(e.start / 1000),
      url: e.url,
    }));
}

// Events with a duration are classes: collapse repeats into weekly slots.
export function toSlots(events) {
  const map = new Map();
  for (const e of events) {
    if (e.end - e.start < 60000) continue;
    const s = localParts(e.start);
    const en = localParts(e.end);
    const name = e.summary || e.category || 'Без названия';
    const key = `${name}|${s.weekday}|${s.time}|${en.time}`;
    const prev = map.get(key);
    if (prev) { prev.count++; continue; }
    const loc = e.location || '';
    map.set(key, {
      course: name,
      weekday: s.weekday,
      start: s.time,
      end: en.time,
      room: loc.replace(/https?:\/\/\S+/g, '').trim() || null,
      teams_link: (e.description + ' ' + loc).match(/https:\/\/teams\.microsoft\.com\/\S+/)?.[0] || null,
      count: e.rrule ? 99 : 1,
    });
  }
  return [...map.values()].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
}
