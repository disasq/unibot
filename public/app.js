import {
  gradeSummary, attendanceSummary, status, round, trimesterInfo, addDays,
  HOLIDAYS, PASS, SCHOLARSHIP, ATT_MIN, PERIOD_WEIGHTS,
} from './calc.js';

const tg = window.Telegram?.WebApp;

// Lucide-style outline icons
const ICONS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  usercheck: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
  cap: '<path d="M21.42 10.92a1 1 0 0 0-.02-1.84L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.83l8.57 3.91a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  pin: '<path d="M20 10c0 5-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  door: '<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3M13 20h9M10 12v.01"/><path d="M13 4.56v16.16a1 1 0 0 1-1.24.97L5 20V5.56a2 2 0 0 1 1.51-1.94l4-1A2 2 0 0 1 13 4.56z"/>',
  video: '<path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
};
const icon = (name, size = 18) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const MAP_URL = 'https://lighthouse.openether.link/map';
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_RU = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const DAYS_FULL = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const GRID = ['08:00-08:50', '09:00-09:50', '10:00-10:50', '11:00-11:50', '12:00-12:50', '13:05-13:55', '14:00-14:50',
  '15:00-15:50', '16:00-16:50', '17:00-17:50', '18:00-18:50', '19:00-19:50', '20:00-20:50', '21:00-21:50'];
const PERIOD_NAMES = { mid: 'Register Midterm', end: 'Register Endterm', final: 'Final' };
const TITLES = { today: 'Сегодня', schedule: 'Расписание', att: 'Посещаемость', grades: 'Оценки', deadlines: 'Дедлайны' };

let S = null;                 // server state
let tab = location.hash.slice(1) in TITLES ? location.hash.slice(1) : 'today';
let day = null;               // selected weekday in schedule
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const haptic = (t = 'light') => tg?.HapticFeedback?.impactOccurred?.(t);

// ---------- API ----------
const devUser = new URLSearchParams(location.search).get('dev');
async function call(path, method = 'GET', body) {
  const headers = { 'content-type': 'application/json' };
  if (tg?.initData) headers['x-init-data'] = tg.initData;
  else if (devUser) headers['x-dev-user'] = devUser;
  const r = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: 'Сервер ответил не JSON' }));
  if (!r.ok || j.error) throw new Error(j.error || `Ошибка ${r.status}`);
  if (j.user) { S = j; render(); }
  return j;
}
async function act(fn, ok) {
  try { const r = await fn(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); haptic(); return r; }
  catch (e) { toast(e.message); tg?.HapticFeedback?.notificationOccurred?.('error'); throw e; }
}
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function openLink(url) {
  if (tg?.openLink) tg.openLink(url, { try_instant_view: false }); // Telegram in-app browser, stays inside Telegram
  else window.open(url, '_blank');
}

// ---------- helpers ----------
const courseName = (id) => S.courses.find((c) => c.id === id)?.name || '—';
const semester = () => ({ start: S.user.semester_start, end: S.user.semester_end });
const inSem = (d) => { const s = semester(); return (!s.start || d >= s.start) && (!s.end || d <= s.end); };
const mark = (slotId, date) => S.attendance.find((a) => a.slot_id === slotId && a.date === date)?.status;
const nowMin = () => S.today.minutes;
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function roomQuery(s) {
  if (s.assembly_hall) return 'Assembly Hall';
  let r = (s.room || '').trim();
  if (!r) return null;
  if (s.building === 'main' && !/^C\d/i.test(r)) r = 'C1.' + r;
  if (s.building === 'iec' && !/^IEC/i.test(r)) r = 'IEC-' + r;
  return r;
}
function roomLabel(s) {
  if (s.mode === 'online') return s.teams_link ? 'Teams' : 'Online';
  return roomQuery(s) || (s.building === 'korkem' ? 'Korkem' : s.building === 'iec' ? 'IEC' : '');
}
function roomButton(s) {
  const label = roomLabel(s);
  if (!label) return '';
  if (s.mode === 'online') {
    return s.teams_link ? `<button class="room link" data-action="teams" data-id="${s.id}">${icon('video')}${label}</button>` : `<span class="room">${icon('video')}${label}</span>`;
  }
  return `<button class="room" data-action="map" data-id="${s.id}">${icon('door')}${esc(label)}</button>`;
}

function courseStat(c) {
  const slots = S.slots.filter((s) => s.course_id === c.id);
  const marks = S.attendance.filter((a) => a.course_id === c.id && inSem(a.date));
  const sem = semester();
  const att = sem.start && sem.end && slots.length ? attendanceSummary(slots, {
    present: marks.filter((m) => m.status === 'present').length,
    absent: marks.filter((m) => m.status === 'absent').length,
  }, sem, S.today.date) : null;
  return { att, grades: gradeSummary(S.components.filter((x) => x.course_id === c.id)) };
}
const pct = (v) => `${round(v * 100)}%`;
const needText = (v) => v === undefined || v === null ? '—' : v === Infinity || v > 100 ? 'нереально' : v <= 0 ? 'уже ✓' : `${round(v)}`;

// ---------- render ----------
function render() {
  if (!S) return;
  $('#title').textContent = TITLES[tab];
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const v = $('#view');
  v.innerHTML = ({ today: viewToday, schedule: viewSchedule, att: viewAtt, grades: viewGrades, deadlines: viewDeadlines })[tab]();
  v.querySelector('.pill.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function setupBanner() {
  const miss = [];
  if (!S.user.semester_start) miss.push('даты триместра');
  if (!S.slots.length) miss.push('расписание');
  if (!S.user.ics_url) miss.push('календарь Moodle');
  if (!miss.length) return '';
  return `<div class="card pad tappable" data-action="${S.user.semester_start ? (S.slots.length ? 'settings' : 'go-schedule') : 'settings'}">
    <div class="stat-name">Ещё не настроено</div>
    <div class="muted" style="margin-top:4px">Добавь: ${miss.join(', ')}. Без этого я ничего не посчитаю.</div></div>`;
}

function viewToday() {
  const t = S.today;
  const tri = trimesterInfo(S.user.semester_start, S.user.semester_end, t.date);
  let html = setupBanner();
  let sub = `${DAYS_FULL[t.weekday]}, ${t.date.slice(8)}.${t.date.slice(5, 7)}`;
  if (tri && tri.week >= 1 && tri.week <= tri.weeks) sub += ` · неделя ${tri.week} из ${tri.weeks}`;
  html += `<div class="section-title" style="margin-top:6px">${sub}</div>`;
  if (tri) {
    const warn = [];
    if (tri.toRk1 > 0 && tri.toRk1 <= 21) warn.push(`РК1 через ${tri.toRk1} дн.`);
    if (tri.toRk2 > 0 && tri.toRk2 <= 21) warn.push(`РК2 через ${tri.toRk2} дн.`);
    if (warn.length) html += `<div class="toolbar">${warn.map((w) => `<span class="chip warn">${w}</span>`).join('')}</div>`;
  }
  const holiday = HOLIDAYS.includes(t.date.slice(5));
  const slots = S.slots.filter((s) => s.weekday === t.weekday);
  html += '<div class="card">';
  if (holiday) html += '<div class="empty">Сегодня праздник, пар нет 🎉</div>';
  else if (!slots.length) html += '<div class="empty">Пар нет. Красота.</div>';
  else html += slots.map((s) => {
    const started = toMin(s.start) <= nowMin();
    const now = started && toMin(s.end) > nowMin();
    const m = mark(s.id, t.date);
    return `<div class="row ${now ? 'now' : ''}">
      <span class="time" style="width:auto">${s.start}</span>
      <span class="subj">${esc(courseName(s.course_id))}<small>${s.kind === 'practice' ? 'Практика' : 'Лекция'} ${roomLabel(s) ? '· ' + esc(roomLabel(s)) : ''}</small></span>
      ${s.mode === 'offline' && roomQuery(s) ? `<button class="room" data-action="map" data-id="${s.id}">${icon('pin', 20)}</button>` : ''}
      ${s.mode === 'online' && s.teams_link ? `<button class="room link" data-action="teams" data-id="${s.id}">${icon('video', 20)}</button>` : ''}
      ${started && inSem(t.date) ? `<div class="mark">
        <button class="p ${m === 'present' ? 'on' : ''}" data-action="mark" data-id="${s.id}" data-date="${t.date}" data-st="present">${icon('check')}</button>
        <button class="a ${m === 'absent' ? 'on' : ''}" data-action="mark" data-id="${s.id}" data-date="${t.date}" data-st="absent">${icon('x')}</button></div>` : ''}
    </div>`;
  }).join('');
  html += '</div>';

  const nowSec = Date.now() / 1000;
  const dls = S.deadlines.filter((d) => !d.done && d.due_at > nowSec && d.due_at < nowSec + 3 * 86400);
  html += `<div class="section-title">Дедлайны · 3 дня</div><div class="card">${dls.length ? dls.map(dlRow).join('') : '<div class="empty">Ничего не горит</div>'}</div>`;

  const risky = S.courses.map((c) => ({ c, ...courseStat(c) })).filter((x) => x.att && (x.att.skipsLeft <= 2 || x.att.paceFinal < ATT_MIN));
  if (risky.length) {
    html += `<div class="section-title">Посещаемость на грани</div><div class="card">${risky.map(({ c, att }) =>
      `<div class="row tappable" data-action="att-course" data-id="${c.id}"><span class="subj">${esc(c.name)}</span>
       <span class="chip ${att.skipsLeft < 0 ? 'bad' : 'warn'}">${att.skipsLeft < 0 ? 'летка' : att.paceFinal < ATT_MIN ? `темп ${pct(att.paceFinal)}` : `запас: ${att.skipsLeft}`}</span></div>`).join('')}</div>`;
  }
  return html;
}

function viewSchedule() {
  const t = S.today;
  if (!day) day = t.weekday <= 6 ? t.weekday : 1;
  const count = (d) => S.slots.filter((s) => s.weekday === d).length;
  const maxDay = S.slots.some((s) => s.weekday === 7) ? 7 : 6;
  let html = `<div class="pills">${[1, 2, 3, 4, 5, 6, 7].slice(0, maxDay).map((d) =>
    `<button class="pill ${d === day ? 'on' : ''} ${d === t.weekday ? 'today' : ''}" data-action="day" data-d="${d}">${DAYS[d]}${count(d) ? `<small>${count(d)}</small>` : ''}</button>`).join('')}</div>`;
  html += `<div class="toolbar"><button class="btn soft sm" data-action="import">${icon('download', 16)}Импорт .ics</button>
    <button class="btn ghost sm" data-action="add-custom">${icon('plus', 16)}Своё время</button></div>`;
  const slots = S.slots.filter((s) => s.weekday === day);
  const rows = GRID.map((g) => ({ g, start: g.slice(0, 5), end: g.slice(6) }));
  // off-grid classes get their own rows
  for (const s of slots) if (!rows.some((r) => r.start === s.start)) rows.push({ g: `${s.start}-${s.end}`, start: s.start, end: s.end });
  rows.sort((a, b) => a.start.localeCompare(b.start));
  const isToday = day === t.weekday;
  html += '<div class="card">' + rows.map((r) => {
    const here = slots.filter((s) => s.start === r.start);
    const now = isToday && toMin(r.start) <= nowMin() && toMin(r.end) > nowMin();
    if (!here.length) return `<button class="row ${now ? 'now' : ''}" data-action="new" data-start="${r.start}" data-end="${r.end}">
      <span class="time">${r.g}</span><span class="add">+ add</span></button>`;
    return here.map((s) => `<div class="row tappable ${now ? 'now' : ''}" data-action="edit" data-id="${s.id}">
      <span class="time">${s.start}-${s.end}</span>
      <span class="subj">${esc(courseName(s.course_id))}${s.kind === 'practice' ? '<small>Практика</small>' : ''}</span>
      ${roomButton(s)}</div>`).join('');
  }).join('') + '</div>';
  return html;
}

function viewAtt() {
  let html = setupBanner();
  const sem = semester();
  if (!sem.start || !sem.end) return html + '<div class="empty">Укажи даты триместра в настройках, иначе не посчитать, сколько всего пар.</div>';
  const list = S.courses.map((c) => ({ c, ...courseStat(c) })).filter((x) => x.att);
  if (!list.length) return html + '<div class="empty">Добавь пары в расписание.</div>';
  html += `<div class="muted" style="font-size:14px;margin:0 6px 12px">Минимум ${ATT_MIN * 100}% включительно, иначе летка. Каждый час считается отдельно, праздники не считаются.</div>`;
  for (const { c, att: a } of list) {
    const cls = a.skipsLeft < 0 ? 'bad' : a.skipsLeft <= 1 || a.paceFinal < ATT_MIN ? 'warn' : '';
    html += `<div class="card pad tappable" data-action="att-course" data-id="${c.id}">
      <div class="stat-head"><div><div class="stat-name">${esc(c.name)}</div>
        <div class="muted" style="font-size:13px">отмечено ${a.present + a.absent} из ${a.held} прошедших${a.unmarked ? ` · <b style="color:var(--warn)">${a.unmarked} без отметки</b>` : ''}</div></div>
        <div class="big">${pct(a.current)}</div></div>
      <div class="bar"><i class="${cls}" style="width:${Math.min(100, a.current * 100)}%"></i><b style="left:${ATT_MIN * 100}%"></b></div>
      <div class="kv">
        <span>Можно ещё пропустить</span><span style="color:var(--${a.skipsLeft < 0 ? 'bad' : a.skipsLeft <= 1 ? 'warn' : 'ok'})">${a.skipsLeft < 0 ? `перебор на ${-a.skipsLeft}` : `${a.skipsLeft} из ${a.allowedAbsences}`}</span>
        <span>Прогноз к концу триместра</span><span style="color:${a.paceFinal < ATT_MIN ? 'var(--bad)' : 'inherit'}">${pct(a.paceFinal)}${a.paceFinal < ATT_MIN ? ' → летка' : ''}</span>
        ${Math.abs(a.bestCase - a.paceFinal) > 0.0005 ? `<span>Если больше не пропускать</span><span>${pct(a.bestCase)}</span>` : ''}
        <span>Всего часов за триместр</span><span>${a.total} (осталось ${a.left})</span>
      </div></div>`;
  }
  return html;
}

function viewGrades() {
  let html = `<div class="toolbar"><button class="btn ghost sm" data-action="add-course">${icon('plus', 16)}Предмет</button>
    ${S.user.moodle_connected ? `<button class="btn soft sm" data-action="moodle-sync">${icon('refresh', 16)}Оценки из Moodle</button>` : '<button class="btn soft sm" data-action="settings">Подключить Moodle</button>'}</div>
    <div class="muted" style="font-size:14px;margin:0 6px 12px">Итог = 0.3·RegMid + 0.3·RegEnd + 0.4·Final. ${PASS}–${SCHOLARSHIP - 1}: без стипендии, ${SCHOLARSHIP}+: стипендия. Финал ≥ 50, каждый регистр ≥ 25, допуск (RM+RE)/2 ≥ 50.</div>`;
  if (!S.courses.length) return html + '<div class="empty">Предметов пока нет. Они появятся из расписания, или добавь вручную.</div>';
  for (const c of S.courses) {
    const g = courseStat(c).grades;
    const p = g.periods;
    const st = g.complete ? status(g.known) : null;
    const bad = g.rules.filter((r) => !r.ok);
    const fmtP = (x) => x.score != null ? round(x.score) : x.partial != null ? `${round(x.partial)}…` : '—';
    html += `<div class="card pad tappable" data-action="course" data-id="${c.id}">
      <div class="stat-head"><div class="stat-name">${esc(c.name)}</div>
        ${st ? `<span class="chip ${st === 'scholarship' ? 'ok' : st === 'pass' ? 'warn' : 'bad'}">${({ scholarship: 'стипендия', pass: 'без стипендии', fail: 'не сдал' })[st]}</span>`
          : bad.length ? '<span class="chip bad">риск</span>' : `<span class="chip">${round(g.known)} / ${round(g.max)}</span>`}</div>
      <div class="kv" style="margin-top:10px">
        <span>RegMid · RegEnd · Final</span><span>${fmtP(p.mid)} · ${fmtP(p.end)} · ${fmtP(p.final)}</span>
        <span>Набрано в итог</span><span>${round(g.known)} из ${round(g.known + g.remainingWeight)} возможных</span>
      </div>
      ${g.complete ? '' : `<div class="need">
        <div><small>${g.needFinalPass != null ? 'На финале, чтобы сдать' : 'Средний % дальше, чтобы сдать'}</small><b>${needText(g.needFinalPass ?? g.needPass)}</b></div>
        <div><small>${g.needFinalPass != null ? 'На финале для стипендии' : 'Средний % дальше для стипендии'}</small><b>${needText(g.needFinalScholarship ?? g.needScholarship)}</b></div></div>`}
      ${bad.map((r) => `<div class="rule" style="color:var(--bad);margin-top:8px">🚨 ${r.text}</div>`).join('')}
    </div>`;
  }
  return html;
}

function dlRow(d) {
  const nowSec = Date.now() / 1000;
  const left = d.due_at - nowSec;
  const cls = left < 0 ? 'hot' : left < 86400 ? 'hot' : left < 3 * 86400 ? 'soon' : '';
  const dt = new Date(d.due_at * 1000);
  const when = dt.toLocaleString('ru-RU', { timeZone: 'Asia/Almaty', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const lt = left < 0 ? 'просрочено' : left < 3600 ? `${Math.ceil(left / 60)} мин` : left < 48 * 3600 ? `${Math.floor(left / 3600)} ч` : `${Math.floor(left / 86400)} дн`;
  return `<div class="dl ${d.done ? 'done' : ''}">
    <button class="cb" data-action="dl-done" data-id="${d.id}">${d.done ? '✓' : ''}</button>
    <div class="dl-body tappable" data-action="dl-open" data-id="${d.id}"><div class="dl-title">${esc(d.title)}</div>
      <div class="dl-meta">${d.course ? esc(d.course) + ' · ' : ''}${when}${d.source === 'manual' ? ' · вручную' : ''}</div></div>
    <span class="dl-left ${d.done ? '' : cls}">${d.done ? '' : lt}</span></div>`;
}

function viewDeadlines() {
  let html = `<div class="toolbar"><button class="btn soft sm" data-action="dl-sync">${icon('refresh', 16)}Из Moodle</button>
    <button class="btn ghost sm" data-action="dl-add">${icon('plus', 16)}Свой дедлайн</button></div>`;
  if (!S.user.ics_url) html += `<div class="card pad tappable" data-action="settings"><div class="stat-name">Подключи календарь Moodle</div>
    <div class="muted" style="margin-top:4px">Одна ссылка, и все ассайменты подтянутся сами. Пароль не нужен.</div></div>`;
  const nowSec = Date.now() / 1000;
  const groups = [
    ['Просрочено', (d) => !d.done && d.due_at < nowSec],
    ['24 часа', (d) => !d.done && d.due_at >= nowSec && d.due_at < nowSec + 86400],
    ['Неделя', (d) => !d.done && d.due_at >= nowSec + 86400 && d.due_at < nowSec + 7 * 86400],
    ['Позже', (d) => !d.done && d.due_at >= nowSec + 7 * 86400],
    ['Сделано', (d) => d.done],
  ];
  let any = false;
  for (const [name, f] of groups) {
    const list = S.deadlines.filter(f);
    if (!list.length) continue;
    any = true;
    html += `<div class="section-title">${name} · ${list.length}</div><div class="card">${list.map(dlRow).join('')}</div>`;
  }
  if (!any) html += '<div class="empty">Дедлайнов нет. Либо ты гений, либо календарь не подключён.</div>';
  return html;
}

// ---------- sheets ----------
function sheet(html, onMount) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop"><div class="sheet">${html}</div></div>`;
  const bd = root.firstChild;
  bd.addEventListener('click', (e) => { if (e.target === bd) closeSheet(); });
  tg?.BackButton?.show();
  onMount?.(bd.firstChild);
  return bd.firstChild;
}
function closeSheet() { $('#sheet-root').innerHTML = ''; tg?.BackButton?.hide(); }
tg?.BackButton?.onClick(closeSheet);

function segHTML(name, options, value) {
  return `<div class="seg" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === value ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function bindSegs(root, state, onChange) {
  root.querySelectorAll('[data-seg]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state[seg.dataset.seg] = b.dataset.v;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    haptic('soft'); onChange?.();
  }));
}

function slotSheet(slot) {
  const s = { kind: 'lecture', mode: 'offline', building: 'main', assembly_hall: 0, room: '', teams_link: '', ...slot };
  const isNew = !s.id;
  const placeholder = { main: 'C1.2.345', iec: 'IEC-304', korkem: 'аудитория' };
  const custom = s.custom;
  const el = sheet(`
    <div class="sheet-head"><div class="t">${custom ? 'Новая пара' : `${s.start}-${s.end}`}<small>${DAYS_FULL[s.weekday]}</small></div><span class="badge">ТОЛЬКО ТЫ</span></div>
    ${custom ? `<div class="grid2" style="margin-bottom:10px"><input class="field mono" type="time" id="f-start" value="${s.start}"><input class="field mono" type="time" id="f-end" value="${s.end}"></div>` : ''}
    <input class="field" id="f-course" placeholder="Предмет" list="courses" value="${esc(s.course || '')}" autocomplete="off">
    <datalist id="courses">${S.courses.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
    ${segHTML('kind', [['lecture', 'Лекция'], ['practice', 'Практика']], s.kind)}
    ${segHTML('mode', [['offline', 'Offline'], ['online', 'Online']], s.mode)}
    <div id="offline-box">
      ${segHTML('building', [['main', 'Main'], ['iec', 'IEC'], ['korkem', 'Korkem']], s.building)}
      <label class="check"><input type="checkbox" id="f-hall" ${s.assembly_hall ? 'checked' : ''}> Assembly Hall</label>
      <input class="field mono" id="f-room" placeholder="${placeholder[s.building]}" value="${esc(s.room || '')}" autocomplete="off">
    </div>
    <div id="online-box">
      <button class="paste" type="button" id="paste">📋 Вставить ссылку Teams</button>
      <div class="hint">или впиши вручную</div>
      <input class="field" id="f-teams" placeholder="https://teams.microsoft.com/…" value="${esc(s.teams_link || '')}">
    </div>
    <div class="sheet-foot">
      <button class="btn black" id="save">Сохранить</button>
      ${isNew ? '' : '<button class="btn danger" id="del">Удалить</button>'}
      <button class="btn ghost" id="cancel">Отмена</button>
    </div>`);
  const sync = () => {
    $('#offline-box', el).style.display = s.mode === 'offline' ? '' : 'none';
    $('#online-box', el).style.display = s.mode === 'online' ? '' : 'none';
    $('#f-room', el).placeholder = placeholder[s.building];
    $('#f-room', el).style.display = $('#f-hall', el).checked ? 'none' : '';
  };
  bindSegs(el, s, sync);
  $('#f-hall', el).addEventListener('change', sync);
  sync();
  $('#paste', el).addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); $('#f-teams', el).value = t.trim(); }
    catch { toast('Нет доступа к буферу. Вставь вручную.'); $('#f-teams', el).focus(); }
  });
  $('#cancel', el).addEventListener('click', closeSheet);
  $('#del', el)?.addEventListener('click', () => act(() => call(`/slots/${s.id}`, 'DELETE'), 'Удалено').then(closeSheet));
  $('#save', el).addEventListener('click', () => {
    const body = {
      id: s.id, weekday: s.weekday, course: $('#f-course', el).value,
      start: custom ? $('#f-start', el).value : s.start, end: custom ? $('#f-end', el).value : s.end,
      kind: s.kind, mode: s.mode, building: s.building, assembly_hall: $('#f-hall', el).checked,
      room: $('#f-room', el).value, teams_link: s.mode === 'online' ? $('#f-teams', el).value : null,
    };
    if (!body.course.trim()) return toast('Напиши предмет');
    act(() => call('/slots', 'POST', body), 'Сохранено').then(closeSheet);
  });
  if (isNew) setTimeout(() => $('#f-course', el).focus(), 250);
}

function importSheet() {
  const el = sheet(`
    <div class="sheet-head"><h2>Импорт расписания</h2></div>
    <ol class="steps">
      <li>Экспортируй календарь в <b>.ics</b>: из Moodle (Календарь → Экспорт), Outlook/Teams или Google.</li>
      <li>Вставь ссылку или выбери файл.</li>
      <li>Сними галочки с лишнего и жми «Импорт».</li>
    </ol>
    <input class="field" id="i-url" placeholder="https://…/export_execute.php?…">
    <input type="file" id="i-file" accept=".ics,text/calendar" style="margin:4px 0 12px">
    <button class="btn soft full" id="i-load">Показать пары</button>
    <div id="i-list"></div>`);
  $('#i-load', el).addEventListener('click', async () => {
    const file = $('#i-file', el).files[0];
    const body = file ? { text: await file.text() } : { url: $('#i-url', el).value.trim() };
    if (!body.text && !body.url) return toast('Вставь ссылку или выбери файл');
    const r = await act(() => call('/ics/preview', 'POST', body));
    const list = r.slots;
    if (!list.length) {
      $('#i-list', el).innerHTML = `<div class="empty">В календаре ${r.events} событий, но пар с длительностью нет${r.deadlines ? `. Зато есть ${r.deadlines} дедлайнов: эту ссылку вставь в Настройки → Календарь Moodle` : ''}.</div>`;
      return;
    }
    $('#i-list', el).innerHTML = `<div class="label">Найдено ${list.length} повторяющихся пар</div>` +
      list.map((s, i) => `<label class="import-row"><input type="checkbox" data-i="${i}" ${s.count > 1 ? 'checked' : ''}>
        <span class="mono muted" style="width:96px">${DAYS_RU[s.weekday]} ${s.start}</span><span style="flex:1"><b>${esc(s.course)}</b>${s.room ? ' · ' + esc(s.room) : ''}</span>
        <span class="muted">×${s.count > 50 ? '∞' : s.count}</span></label>`).join('') +
      `<label class="check" style="margin-top:10px"><input type="checkbox" id="i-replace"> Заменить текущее расписание</label>
       <button class="btn black full" id="i-go">Импорт</button>`;
    $('#i-go', el).addEventListener('click', () => {
      const chosen = [...el.querySelectorAll('[data-i]:checked')].map((c) => ({ ...list[c.dataset.i], building: 'main', mode: list[c.dataset.i].teams_link ? 'online' : 'offline' }));
      if (!chosen.length) return toast('Ничего не выбрано');
      act(() => call('/slots/import', 'POST', { slots: chosen, replace: $('#i-replace', el).checked }), `Добавлено ${chosen.length}`).then(closeSheet);
    });
  });
}

function attCourseSheet(courseId) {
  const c = S.courses.find((x) => x.id === courseId);
  const slots = S.slots.filter((s) => s.course_id === courseId);
  const sem = semester();
  const end = S.today.date < sem.end ? S.today.date : sem.end;
  const occ = [];
  for (let d = sem.start; d && d <= end; d = addDays(d, 1)) {
    if (HOLIDAYS.includes(d.slice(5))) continue;
    const wd = ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
    for (const s of slots) if (s.weekday === wd && (d < S.today.date || toMin(s.start) <= nowMin())) occ.push({ d, s });
  }
  occ.reverse();
  const rowsHTML = () => occ.map(({ d, s }) => {
    const m = mark(s.id, d);
    return `<div class="row" style="padding:0 4px;min-height:54px"><span class="time" style="width:auto">${d.slice(8)}.${d.slice(5, 7)} ${DAYS_RU[s.weekday]} ${s.start}</span><span style="flex:1"></span>
      <div class="mark"><button class="p ${m === 'present' ? 'on' : ''}" data-action="mark" data-id="${s.id}" data-date="${d}" data-st="present">${icon('check')}</button>
      <button class="a ${m === 'absent' ? 'on' : ''}" data-action="mark" data-id="${s.id}" data-date="${d}" data-st="absent">${icon('x')}</button></div></div>`;
  }).join('');
  const el = sheet(`<div class="sheet-head"><h2>${esc(c.name)}</h2><button class="btn ghost sm" data-close>Готово</button></div>
    <div class="toolbar"><button class="btn soft sm" id="all-p">Всё без отметки → был</button></div>
    <div id="occ">${occ.length ? rowsHTML() : '<div class="empty">Пар ещё не было</div>'}</div>`);
  el.querySelector('[data-close]').addEventListener('click', closeSheet);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action="mark"]'); if (!b) return;
    e.stopPropagation();
    doMark(b).then(() => { $('#occ', el).innerHTML = rowsHTML(); });
  });
  $('#all-p', el).addEventListener('click', async () => {
    const todo = occ.filter(({ d, s }) => !mark(s.id, d));
    if (!todo.length) return toast('Всё уже отмечено');
    const byDate = {};
    todo.forEach(({ d, s }) => (byDate[d] ||= []).push(s.id));
    for (const [d, ids] of Object.entries(byDate)) await call('/attendance', 'POST', { slot_id: ids, date: d, status: 'present' });
    $('#occ', el).innerHTML = rowsHTML(); toast(`Отмечено ${todo.length}`);
  });
}

// ---------- grades: structure (in settings) + scores (in subject) ----------
const PRESETS = ['Assignment', 'Quiz', 'Lab', 'Midterm', 'Endterm', 'Project', 'Presentation', 'Attendance', 'Final exam'];
const isDefault = (list) => !list.length || list.length === 3 && list.every((c) => ['RegMid', 'RegEnd', 'Final'].includes(c.name) && Number(c.weight) === 100);
const ruleHTML = (r) => `<div class="rule ${r.ok ? (r.pending ? '' : 'ok') : 'bad'}">${icon(r.ok ? (r.pending ? 'info' : 'check') : 'alert', 16)}${r.text}</div>`;
const calcHTML = (comps) => {
  const g = gradeSummary(comps);
  return `<div class="kv" style="margin:4px 4px 0"><span>Набрано в итог</span><span>${round(g.known)}</span>
      <span>Максимум возможно</span><span>${round(g.max)}</span></div>
    ${g.complete ? `<div class="need"><div style="grid-column:1/-1"><small>Итог</small><b>${round(g.known)} · ${({ scholarship: 'стипендия', pass: 'без стипендии', fail: 'не сдал' })[status(g.known)]}</b></div></div>` : `<div class="need">
      <div><small>${g.needFinalPass != null ? 'На финале, чтобы сдать' : 'Средний % дальше, чтобы сдать'}</small><b>${needText(g.needFinalPass ?? g.needPass)}</b></div>
      <div><small>${g.needFinalPass != null ? 'На финале для стипендии' : 'Средний % дальше для стипендии'}</small><b>${needText(g.needFinalScholarship ?? g.needScholarship)}</b></div></div>`}
    <div style="margin-top:10px">${g.rules.map(ruleHTML).join('')}
    ${g.warnings.map((w) => `<div class="rule warn">${icon('alert', 16)}${w}</div>`).join('')}</div>`;
};

// Structure editor: which components, weights, max, Moodle link. Opened from Settings.
function structureSheet(courseId, back) {
  const c = S.courses.find((x) => x.id === courseId);
  let comps = S.components.filter((x) => x.course_id === courseId).map((x) => ({ ...x }));
  if (isDefault(comps)) comps = [];
  const items = S.moodleItems.filter((i) => i.course_id === courseId);
  const el = sheet(`<div class="sheet-head"><input class="field" id="c-name" value="${esc(c.name)}" style="font-weight:800;font-size:20px;margin:0 10px 0 0"><button class="btn ghost sm" data-close>${icon('x', 16)}</button></div>
    <div class="muted" style="font-size:13px;margin:0 4px 12px">Структура из силлабуса: что входит в каждый регистр и сколько весит. Оценки потом вводятся в «Оценках» или подтягиваются из Moodle.</div>
    <div id="periods"></div>
    <div class="sheet-foot"><button class="btn black" id="c-save">Сохранить</button><button class="btn danger" id="c-del">Удалить предмет</button></div>`);
  const draw = () => {
    $('#periods', el).innerHTML = Object.keys(PERIOD_WEIGHTS).map((p) => {
      const list = comps.filter((x) => x.period === p);
      const sumW = list.reduce((s, x) => s + Number(x.weight || 0), 0);
      const bad = list.length && Math.abs(sumW - 100) > 0.01;
      return `<div class="period"><div class="period-head"><b>${PERIOD_NAMES[p]}</b><span class="muted" style="font-size:13px">${PERIOD_WEIGHTS[p] * 100}% итога ·
        <span style="color:${bad ? 'var(--bad)' : 'inherit'}">Σ ${round(sumW)}%</span></span></div>
        ${list.length ? `<div class="comp-cols"><span>Компонент</span><span>Вес %</span><span>Макс</span><span></span></div>` : '<div class="muted" style="font-size:13px;padding:2px 2px 8px">Пусто: регистр будет считаться одной оценкой</div>'}
        ${list.map((x) => { const i = comps.indexOf(x); return `<div class="comp">
          <input data-i="${i}" data-k="name" value="${esc(x.name)}">
          <input data-i="${i}" data-k="weight" type="number" inputmode="decimal" value="${x.weight}">
          <input data-i="${i}" data-k="max" type="number" inputmode="decimal" value="${x.max ?? 100}">
          <button class="x" data-rm="${i}">${icon('x', 16)}</button>
          ${items.length ? `<select data-i="${i}" data-k="moodle_item"><option value="">Moodle: авто по названию</option>${items.map((it) =>
            `<option value="${it.item_id}" ${Number(x.moodle_item) === it.item_id ? 'selected' : ''}>Moodle: ${esc(it.name)}</option>`).join('')}</select>` : ''}
        </div>`; }).join('')}
        <div class="presets">${PRESETS.filter((n) => p === 'final' ? ['Final exam', 'Project', 'Presentation'].includes(n) : n !== 'Final exam')
          .map((n) => `<button data-add="${p}" data-name="${n}">${icon('plus', 13)}${n}</button>`).join('')}
          ${list.length > 1 ? `<button data-even="${p}">Поровну</button>` : ''}</div></div>`;
    }).join('');
  };
  const sync = (e) => {
    const t = e.target; if (t.dataset.i == null) return;
    const x = comps[t.dataset.i];
    x[t.dataset.k] = t.dataset.k === 'name' ? t.value : t.value === '' ? '' : Number(t.value);
    if (t.dataset.k === 'weight') { // live Σ
      const p = x.period; const sum = comps.filter((y) => y.period === p).reduce((s, y) => s + Number(y.weight || 0), 0);
      const span = t.closest('.period').querySelector('.period-head span span');
      span.textContent = `Σ ${round(sum)}%`; span.style.color = Math.abs(sum - 100) > 0.01 ? 'var(--bad)' : 'inherit';
    }
  };
  el.addEventListener('input', sync);
  el.addEventListener('change', sync);
  el.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.rm != null) { comps.splice(Number(t.dataset.rm), 1); draw(); }
    if (t.dataset.add) {
      const p = t.dataset.add, base = t.dataset.name;
      const same = comps.filter((x) => x.period === p && x.name.startsWith(base)).length;
      const single = ['Midterm', 'Endterm', 'Final exam', 'Attendance'].includes(base);
      comps.push({ period: p, name: single && !same ? base : `${base} ${same + 1}`, weight: 0, score: null, max: 100 });
      const list = comps.filter((x) => x.period === p);
      if (list.every((x) => !Number(x.weight) || x === list.at(-1))) list.forEach((x) => { x.weight = round(100 / list.length, 2); });
      draw(); haptic('soft');
    }
    if (t.dataset.even) { const list = comps.filter((x) => x.period === t.dataset.even); list.forEach((x) => { x.weight = round(100 / list.length, 2); }); draw(); }
    if (t.closest('[data-close]')) back ? back() : closeSheet();
  });
  $('#c-save', el).addEventListener('click', async () => {
    const name = $('#c-name', el).value.trim();
    if (name && name !== c.name) await call(`/courses/${c.id}`, 'PUT', { name });
    for (const p of Object.keys(PERIOD_WEIGHTS)) {
      const list = comps.filter((x) => x.period === p);
      const sum = list.reduce((s, x) => s + Number(x.weight || 0), 0);
      if (list.length && Math.abs(sum - 100) > 0.01) return toast(`${PERIOD_NAMES[p]}: веса в сумме ${round(sum)}%, нужно 100%`);
    }
    // empty period → one block, so the formula still works
    const out = [...comps];
    for (const [p, n] of [['mid', 'RegMid'], ['end', 'RegEnd'], ['final', 'Final']]) if (!out.some((x) => x.period === p)) out.push({ period: p, name: n, weight: 100, score: null, max: 100 });
    await act(() => call('/components', 'PUT', { course_id: c.id, components: out }), 'Структура сохранена');
    back ? back() : closeSheet();
  });
  $('#c-del', el).addEventListener('click', () => {
    const go = () => act(() => call(`/courses/${c.id}`, 'DELETE'), 'Предмет удалён').then(() => (back ? back() : closeSheet()));
    if (tg?.showConfirm) tg.showConfirm(`Удалить «${c.name}» вместе с парами, посещаемостью и оценками?`, (ok) => ok && go());
    else if (confirm('Удалить предмет со всеми данными?')) go();
  });
  draw();
}

// Scores: structure is fixed, you only type scores (or they come from Moodle).
function courseSheet(courseId) {
  const c = S.courses.find((x) => x.id === courseId);
  const comps = S.components.filter((x) => x.course_id === courseId).map((x) => ({ ...x }));
  const el = sheet(`<div class="sheet-head"><h2>${esc(c.name)}</h2>
      <div style="display:flex;gap:8px"><button class="btn ghost sm" id="to-struct">${icon('sliders', 16)}Структура</button><button class="btn ghost sm" data-close>${icon('x', 16)}</button></div></div>
    ${isDefault(comps) ? `<div class="card pad tappable" id="hint-struct" style="background:var(--accent-bg);border:0"><b>Структура не настроена</b>
      <div class="muted" style="font-size:14px;margin-top:4px">Сейчас каждый регистр — одна оценка. Задай ассайменты, квизы и веса из силлабуса, тогда считать будет точнее.</div></div>` : ''}
    ${Object.keys(PERIOD_WEIGHTS).map((p) => `<div class="period"><div class="period-head"><b>${PERIOD_NAMES[p]}</b><span class="muted" style="font-size:13px">${PERIOD_WEIGHTS[p] * 100}% итога</span></div>
      ${comps.filter((x) => x.period === p).map((x) => { const i = comps.indexOf(x); const linked = !!x.moodle_item; return `<div class="score-row">
        <div class="score-name">${esc(x.name)}<small>${round(Number(x.weight), 2)}%${linked ? ` · ${icon('link', 12)} Moodle` : ''}</small></div>
        <div class="score-in"><input data-i="${i}" type="number" inputmode="decimal" placeholder="—" value="${x.score ?? ''}" ${linked ? 'readonly' : ''}><span>/${round(x.max ?? 100)}</span></div>
      </div>`; }).join('')}</div>`).join('')}
    <div id="calc"></div>
    <div class="sheet-foot"><button class="btn black" id="c-save">Сохранить оценки</button></div>`);
  const drawCalc = () => { $('#calc', el).innerHTML = calcHTML(comps); };
  el.addEventListener('input', (e) => {
    const t = e.target; if (t.dataset.i == null) return;
    comps[t.dataset.i].score = t.value === '' ? null : Number(t.value);
    drawCalc();
  });
  el.querySelector('[data-close]').addEventListener('click', closeSheet);
  const openStruct = () => structureSheet(courseId, () => courseSheet(courseId));
  $('#to-struct', el).addEventListener('click', openStruct);
  $('#hint-struct', el)?.addEventListener('click', openStruct);
  $('#c-save', el).addEventListener('click', () => act(() => call('/components', 'PUT', { course_id: c.id, components: comps }), 'Сохранено').then(closeSheet));
  drawCalc();
}

function settingsSheet() {
  const u = S.user;
  const el = sheet(`<div class="sheet-head"><h2>Настройки</h2><button class="btn ghost sm" data-close>✕</button></div>
    <div class="label">Триместр (10 недель теории)</div>
    <div class="grid2"><input class="field mono" type="date" id="s-start" value="${u.semester_start || ''}"><input class="field mono" type="date" id="s-end" value="${u.semester_end || ''}"></div>
    <div class="muted" style="font-size:12px;margin:6px 4px 0">Конец подставится сам: +10 недель от начала. РК1 = 5-я неделя, РК2 = 10-я.</div>

    <div class="label">Календарь Moodle (дедлайны)</div>
    <ol class="steps"><li>Moodle → <b>Календарь</b> → <b>Импорт или экспорт календарей</b> → <b>Экспорт</b></li>
      <li>События: <b>Все</b>, период: <b>Недавние и следующие 60 дней</b></li><li><b>Получить URL календаря</b> → скопируй сюда</li></ol>
    <button class="btn ghost sm" id="open-cal" style="margin-bottom:8px">Открыть экспорт в Moodle ${icon('external', 15)}</button>
    <input class="field" id="s-ics" placeholder="https://lms.astanait.edu.kz/calendar/export_execute.php?…" value="${esc(u.ics_url || '')}">

    <div class="label">Оценки из Moodle ${u.moodle_connected ? '<span class="chip ok">подключено</span>' : ''}</div>
    ${u.moodle_connected ? `<div class="muted" style="font-size:13px;margin:0 4px 8px">Оценки тянутся сами раз в 6 часов. Если кука истечёт — бот напишет, вставишь свежую.</div>
      <div class="toolbar"><button class="btn soft sm" id="m-sync">${icon('refresh', 16)}Синхронизировать</button><button class="btn danger sm" id="m-off">Отключить</button></div>`
      : `<ol class="steps"><li><b>На компьютере в Chrome</b> зайди на lms.astanait.edu.kz и войди через Microsoft.</li>
        <li><b>F12</b> → вкладка <b>Application</b> (Приложение) → слева <b>Cookies</b> → <b>lms.astanait.edu.kz</b>.</li>
        <li>Найди строку <b>MoodleSession</b>, скопируй её <b>Value</b> (значение).</li>
        <li>Вставь сюда. Кука хранится зашифрованной, пароль и Microsoft не трогаем.</li></ol>
        <div class="toolbar"><button class="btn ghost sm" id="m-open">Открыть Moodle ${icon('external', 15)}</button></div>
        <textarea class="field mono" id="m-cookie" placeholder="значение MoodleSession (или MoodleSession=…)"></textarea>
        <button class="btn soft full" id="m-connect">Подключить</button>`}

    <div class="label">Структура оценок по предметам</div>
    <div class="card" style="margin-bottom:6px">${S.courses.length ? S.courses.map((c) => {
      const list = S.components.filter((x) => x.course_id === c.id);
      const sum = isDefault(list) ? '<span style="color:var(--warn)">не настроено</span>' : esc(Object.entries(list.reduce((m, x) => { const k = x.name.replace(/\s*\d+$/, ''); m[k] = (m[k] || 0) + 1; return m; }, {})).map(([k, n]) => n > 1 ? `${k} ×${n}` : k).join(' · '));
      return `<button class="row" data-struct="${c.id}" style="min-height:58px"><span class="subj">${esc(c.name)}<small>${sum}</small></span><span class="muted">›</span></button>`;
    }).join('') : '<div class="empty">Сначала добавь предметы</div>'}</div>
    <button class="btn ghost sm" id="s-addcourse" style="margin-bottom:4px">${icon('plus', 16)}Предмет</button>

    <div class="label">Уведомления в боте</div>
    <div class="card pad" style="padding:4px 14px">
      <label class="toggle-row"><span>Утренняя сводка в 08:00</span><input type="checkbox" class="switch" id="n-daily" ${u.notify_daily ? 'checked' : ''}></label>
      <label class="toggle-row"><span>«Был на паре?» после занятия</span><input type="checkbox" class="switch" id="n-att" ${u.notify_attendance ? 'checked' : ''}></label>
      <label class="toggle-row"><span>Дедлайны: за 3 дня, сутки и 3 часа</span><input type="checkbox" class="switch" id="n-dl" ${u.notify_deadlines ? 'checked' : ''}></label>
    </div>
    <div class="sheet-foot"><button class="btn black" id="s-save">Сохранить</button></div>
    <button class="btn danger full" id="wipe" style="margin-top:22px">Удалить все мои данные</button>`);
  el.querySelector('[data-close]').addEventListener('click', closeSheet);
  el.querySelectorAll('[data-struct]').forEach((b) => b.addEventListener('click', () => structureSheet(Number(b.dataset.struct), settingsSheet)));
  $('#s-addcourse', el).addEventListener('click', addCourseSheet);
  $('#s-start', el).addEventListener('change', (e) => { if (e.target.value) $('#s-end', el).value = addDays(e.target.value, 68); });
  $('#open-cal', el).addEventListener('click', () => openLink(`${S.moodleUrl}/calendar/export.php`));
  $('#m-open', el)?.addEventListener('click', () => openLink(`${S.moodleUrl}/my/`));
  $('#m-connect', el)?.addEventListener('click', () => {
    const v = $('#m-cookie', el).value.trim();
    if (!v) return toast('Вставь значение MoodleSession');
    act(() => call('/moodle/connect', 'POST', { cookie: v }),
      (r) => `Подключено: ${r.synced.courses} предметов, ${r.synced.items} оценок`).then(() => settingsSheet());
  });
  $('#m-sync', el)?.addEventListener('click', () => act(() => call('/moodle/sync', 'POST'), (r) => `Обновлено оценок: ${r.synced.updated}`));
  $('#m-off', el)?.addEventListener('click', () => act(() => call('/moodle', 'DELETE'), 'Отключено').then(() => settingsSheet()));
  $('#s-save', el).addEventListener('click', async () => {
    const hadIcs = u.ics_url;
    await act(() => call('/settings', 'PUT', {
      semester_start: $('#s-start', el).value, semester_end: $('#s-end', el).value, ics_url: $('#s-ics', el).value.trim(),
      notify_daily: $('#n-daily', el).checked, notify_attendance: $('#n-att', el).checked, notify_deadlines: $('#n-dl', el).checked,
    }), 'Сохранено');
    if (S.user.ics_url && S.user.ics_url !== hadIcs) act(() => call('/deadlines/sync', 'POST'), (r) => `Дедлайнов из Moodle: ${r.synced.added}`).catch(() => {});
    closeSheet();
  });
  $('#wipe', el).addEventListener('click', () => {
    const go = () => act(() => fetch('/api/me', { method: 'DELETE', headers: tg?.initData ? { 'x-init-data': tg.initData } : { 'x-dev-user': devUser } }), 'Всё удалено').then(() => location.reload());
    if (tg?.showConfirm) tg.showConfirm('Удалить все твои данные без возврата?', (ok) => ok && go()); else if (confirm('Удалить всё?')) go();
  });
}

function dlSheet(d) {
  const isNew = !d;
  if (!isNew) {
    const el = sheet(`<div class="sheet-head"><h2 style="font-size:19px">${esc(d.title)}</h2><button class="btn ghost sm" data-close>✕</button></div>
      <div class="muted" style="margin-bottom:14px">${d.course ? esc(d.course) + ' · ' : ''}${new Date(d.due_at * 1000).toLocaleString('ru-RU', { timeZone: 'Asia/Almaty' })}</div>
      <div class="toolbar">${d.url ? '<button class="btn soft" id="d-open">Открыть в Moodle ' + icon('external', 15) + '</button>' : ''}
      <button class="btn ghost" id="d-done">${d.done ? 'Вернуть' : '✓ Сделано'}</button>
      <button class="btn danger" id="d-del">Удалить</button></div>`);
    el.querySelector('[data-close]').addEventListener('click', closeSheet);
    $('#d-open', el)?.addEventListener('click', () => openLink(d.url));
    $('#d-done', el).addEventListener('click', () => act(() => call(`/deadlines/${d.id}`, 'PATCH', { done: !d.done })).then(closeSheet));
    $('#d-del', el).addEventListener('click', () => act(() => call(`/deadlines/${d.id}`, 'DELETE'), 'Удалено').then(closeSheet));
    return;
  }
  const el = sheet(`<div class="sheet-head"><h2>Свой дедлайн</h2><button class="btn ghost sm" data-close>✕</button></div>
    <input class="field" id="d-title" placeholder="Что сдать">
    <input class="field" id="d-course" placeholder="Предмет" list="courses2"><datalist id="courses2">${S.courses.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
    <input class="field mono" id="d-due" type="datetime-local" value="${S.today.date}T23:59">
    <div class="sheet-foot"><button class="btn black" id="d-save">Добавить</button></div>`);
  el.querySelector('[data-close]').addEventListener('click', closeSheet);
  $('#d-save', el).addEventListener('click', () => {
    const v = $('#d-due', el).value; // local Almaty time
    const due = Math.floor(Date.parse(v + ':00+05:00') / 1000);
    act(() => call('/deadlines', 'POST', { title: $('#d-title', el).value, course: $('#d-course', el).value, due_at: due }), 'Добавлено').then(closeSheet);
  });
}

function addCourseSheet() {
  const el = sheet(`<div class="sheet-head"><h2>Новый предмет</h2><button class="btn ghost sm" data-close>✕</button></div>
    <input class="field" id="n-name" placeholder="Например, SQAT"><div class="sheet-foot"><button class="btn black" id="n-save">Добавить</button></div>`);
  el.querySelector('[data-close]').addEventListener('click', closeSheet);
  $('#n-save', el).addEventListener('click', () => act(() => call('/courses', 'POST', { name: $('#n-name', el).value }), 'Добавлено').then(closeSheet));
  setTimeout(() => $('#n-name', el).focus(), 250);
}

async function doMark(b) {
  const cur = mark(Number(b.dataset.id), b.dataset.date);
  const st = cur === b.dataset.st ? null : b.dataset.st; // tap again = clear
  await act(() => call('/attendance', 'POST', { slot_id: Number(b.dataset.id), date: b.dataset.date, status: st }));
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { tab = tabBtn.dataset.tab; history.replaceState(null, '', '#' + tab); render(); scrollTo(0, 0); haptic('soft'); return; }
  const a = e.target.closest('[data-action]');
  if (!a || a.closest('.sheet') && !['map', 'teams'].includes(a.dataset.action)) return;
  const id = Number(a.dataset.id);
  const slot = () => S.slots.find((s) => s.id === id);
  switch (a.dataset.action) {
    case 'settings': return settingsSheet();
    case 'go-schedule': tab = 'schedule'; return render();
    case 'day': day = Number(a.dataset.d); haptic('soft'); return render();
    case 'new': return slotSheet({ weekday: day, start: a.dataset.start, end: a.dataset.end });
    case 'add-custom': return slotSheet({ weekday: day, start: '13:05', end: '13:55', custom: true });
    case 'edit': { const s = slot(); return slotSheet({ ...s, course: courseName(s.course_id) }); }
    case 'map': e.stopPropagation(); haptic(); return openLink(`${MAP_URL}?search=${encodeURIComponent(roomQuery(slot()))}`);
    case 'teams': e.stopPropagation(); return openLink(slot().teams_link);
    case 'import': return importSheet();
    case 'mark': return doMark(a);
    case 'att-course': return attCourseSheet(id);
    case 'course': return courseSheet(id);
    case 'add-course': return addCourseSheet();
    case 'moodle-sync': return act(() => call('/moodle/sync', 'POST'), (r) => `Обновлено оценок: ${r.synced.updated}`);
    case 'dl-sync': return act(() => call('/deadlines/sync', 'POST'), (r) => `Из Moodle: ${r.synced.added}`);
    case 'dl-add': return dlSheet(null);
    case 'dl-open': return dlSheet(S.deadlines.find((d) => d.id === id));
    case 'dl-done': { const d = S.deadlines.find((x) => x.id === id); return act(() => call(`/deadlines/${id}`, 'PATCH', { done: !d.done })); }
  }
}, true);

window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (h in TITLES && h !== tab) { tab = h; closeSheet(); render(); }
});

// ---------- boot ----------
(async function boot() {
  if (tg) {
    tg.ready(); tg.expand();
    if (tg.colorScheme === 'dark') document.documentElement.dataset.theme = 'dark';
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    tg.setHeaderColor?.(bg); tg.setBackgroundColor?.(bg);
    tg.onEvent?.('themeChanged', () => { document.documentElement.dataset.theme = tg.colorScheme; });
  }
  try { await call('/state'); }
  catch (e) { $('#view').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  setInterval(() => { if (!$('#sheet-root').innerHTML) call('/state').catch(() => {}); }, 60000);
})();
