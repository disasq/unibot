// Everything runs in Asia/Almaty (UTC+5, no DST since 2024).
export const OFFSET_MIN = 300;

export function nowLocal(ms = Date.now()) {
  const d = new Date(ms + OFFSET_MIN * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    weekday: ((d.getUTCDay() + 6) % 7) + 1,
  };
}

export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export const WEEKDAYS = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

export function fmtDue(sec) {
  const d = new Date(sec * 1000 + OFFSET_MIN * 60000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${WEEKDAYS[((d.getUTCDay() + 6) % 7) + 1]} ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function fmtLeft(sec) {
  const s = sec - Date.now() / 1000;
  if (s < 0) return 'просрочено';
  const h = Math.floor(s / 3600);
  if (h < 1) return `${Math.max(1, Math.floor(s / 60))} мин`;
  if (h < 48) return `${h} ч`;
  return `${Math.floor(h / 24)} дн`;
}
