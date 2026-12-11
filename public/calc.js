// Shared math: used by the Mini App and by the worker (bot messages).
// Formula: Total = 0.3 * RegMid + 0.3 * RegEnd + 0.4 * Final.

export const PERIOD_WEIGHTS = { mid: 0.3, end: 0.3, final: 0.4 };
export const PASS = 50;        // 50–69: passed, no scholarship
export const SCHOLARSHIP = 70; // 70–100: scholarship
export const ATT_MIN = 0.7;    // attendance >= 70% inclusive, otherwise retake
export const FINAL_MIN = 50;   // final exam must be >= 50
export const REG_MIN = 25;     // RegMid and RegEnd each >= 25
export const ADMISSION = 50;   // (RegMid + RegEnd) / 2 >= 50 to be admitted to the final

// KZ public holidays inside trimesters (MM-DD); no classes these days
export const HOLIDAYS = ['01-01', '01-02', '01-07', '03-08', '03-21', '03-22', '03-23',
  '05-01', '05-07', '05-09', '07-06', '08-30', '10-25', '12-16'];

const pct = (c) => (Number(c.score) / (Number(c.max) || 100)) * 100;

// components: [{period:'mid'|'end'|'final', weight, score|null, max}]
export function gradeSummary(components) {
  const out = { periods: {}, known: 0, remainingWeight: 0, warnings: [] };
  for (const p of Object.keys(PERIOD_WEIGHTS)) {
    const list = components.filter((c) => c.period === p);
    const sumW = list.reduce((s, c) => s + Number(c.weight || 0), 0);
    if (!list.length || sumW <= 0) {
      // no breakdown: whole period is one unknown block
      out.remainingWeight += PERIOD_WEIGHTS[p] * 100;
      out.periods[p] = { score: null, done: 0, sumW: 0 };
      continue;
    }
    if (Math.abs(sumW - 100) > 0.01) out.warnings.push(`${p}: веса в сумме ${round(sumW)}%, а не 100%`);
    let gotW = 0, got = 0;
    for (const c of list) {
      const share = (PERIOD_WEIGHTS[p] * Number(c.weight)) / sumW; // share of total (0..1)
      if (c.score === null || c.score === undefined || c.score === '') {
        out.remainingWeight += share * 100;
      } else {
        out.known += share * pct(c);
        gotW += Number(c.weight);
        got += Number(c.weight) * pct(c);
      }
    }
    out.periods[p] = {
      score: gotW === sumW ? got / sumW : null,       // final period score when complete
      partial: gotW > 0 ? got / gotW : null,          // average of what's graded so far
      done: gotW / sumW,
      sumW,
    };
  }
  out.remainingWeight = round(out.remainingWeight, 4); // in "points of total"
  out.known = round(out.known, 4);
  out.max = out.known + out.remainingWeight;             // if 100 on everything left
  out.needPass = need(out, PASS);
  out.needScholarship = need(out, SCHOLARSHIP);
  out.complete = out.remainingWeight === 0;
  out.rules = rules(out.periods);
  // final exam: max(50, what the total needs) once registers are known
  const mid = out.periods.mid, end = out.periods.end, fin = out.periods.final;
  if (mid.score != null && end.score != null && fin.score == null) {
    const reg = 0.3 * mid.score + 0.3 * end.score;
    out.finalFor = (t) => Math.max(FINAL_MIN, (t - reg) / 0.4);
    out.needFinalPass = out.finalFor(PASS);
    out.needFinalScholarship = out.finalFor(SCHOLARSHIP);
  }
  return out;
}

// AITU rules: each register >= 25, admission avg >= 50, final >= 50
function rules(periods) {
  const r = [];
  const mid = periods.mid?.score, end = periods.end?.score, fin = periods.final?.score;
  if (mid != null) r.push({ key: 'mid', ok: mid >= REG_MIN, text: `RegMid ≥ ${REG_MIN}` });
  if (end != null) r.push({ key: 'end', ok: end >= REG_MIN, text: `RegEnd ≥ ${REG_MIN}` });
  if (mid != null && end != null) r.push({ key: 'adm', ok: (mid + end) / 2 >= ADMISSION, text: `Допуск (RM+RE)/2 ≥ ${ADMISSION}` });
  else if (mid != null) {
    const needEnd = Math.max(REG_MIN, 2 * ADMISSION - mid);
    r.push({ key: 'adm', ok: needEnd <= 100, pending: true, text: `Для допуска нужен RegEnd ≥ ${round(needEnd)}` });
  }
  if (fin != null) r.push({ key: 'fin', ok: fin >= FINAL_MIN, text: `Финал ≥ ${FINAL_MIN}` });
  return r;
}

// average % needed on everything still ungraded to reach target
function need(s, target) {
  if (s.remainingWeight === 0) return s.known >= target ? 0 : Infinity;
  const v = ((target - s.known) / s.remainingWeight) * 100;
  return v <= 0 ? 0 : v;
}

export function status(total) {
  if (total >= SCHOLARSHIP) return 'scholarship';
  if (total >= PASS) return 'pass';
  return 'fail';
}

// ---------- attendance ----------
// count occurrences of a weekday (1=Mon..7=Sun) between two YYYY-MM-DD dates inclusive
export function countWeekday(fromISO, toISO, weekday, holidays = HOLIDAYS) {
  if (!fromISO || !toISO || fromISO > toISO) return 0;
  let n = 0;
  const b = Date.parse(toISO + 'T00:00:00Z');
  const a = Date.parse(fromISO + 'T00:00:00Z');
  const dayA = ((new Date(a).getUTCDay() + 6) % 7) + 1;
  for (let t = a + (((weekday - dayA + 7) % 7) * 86400000); t <= b; t += 7 * 86400000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (!holidays.includes(iso.slice(5)) && !holidays.includes(iso)) n++;
  }
  return n;
}

export function countWeekdayRaw(fromISO, toISO, weekday) {
  if (!fromISO || !toISO || fromISO > toISO) return 0;
  const a = Date.parse(fromISO + 'T00:00:00Z');
  const b = Date.parse(toISO + 'T00:00:00Z');
  const dayA = ((new Date(a).getUTCDay() + 6) % 7) + 1;
  const first = a + (((weekday - dayA + 7) % 7) * 86400000);
  if (first > b) return 0;
  return Math.floor((b - first) / (7 * 86400000)) + 1;
}

// slots: course's weekly slots [{weekday}], marks: {present, absent}
// semester: {start, end}, today: 'YYYY-MM-DD'
export function attendanceSummary(slots, marks, semester, today) {
  const total = slots.reduce((s, sl) => s + countWeekday(semester.start, semester.end, sl.weekday), 0);
  const heldTo = today < semester.end ? today : semester.end;
  const held = slots.reduce((s, sl) => s + countWeekday(semester.start, heldTo, sl.weekday), 0);
  const { present = 0, absent = 0 } = marks;
  const marked = present + absent;
  const allowedAbsences = Math.floor(total * (1 - ATT_MIN) + 1e-9);
  const left = Math.max(0, total - held);
  const current = marked ? present / marked : 1;
  const bestCase = total ? (total - absent) / total : 1;        // attend everything left
  const pace = marked ? (present / marked) : 1;                  // same pace to the end
  const paceAbsences = absent + Math.round(left * (1 - pace));
  return {
    total, held, left, present, absent, unmarked: Math.max(0, held - marked),
    current, bestCase, pace,
    paceFinal: total ? (total - paceAbsences) / total : 1,
    allowedAbsences,
    skipsLeft: allowedAbsences - absent,                           // <0 → already failed
    ok: bestCase >= ATT_MIN - 1e-9,
  };
}

export function round(n, d = 1) {
  const k = 10 ** d;
  return Math.round(n * k) / k;
}

// Trimester: 10 weeks of classes, РК1 = week 5, РК2 = week 10.
export function addDays(iso, n) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
}
export function trimesterInfo(start, end, today) {
  if (!start) return null;
  const week = Math.floor((Date.parse(today) - Date.parse(start)) / (7 * 86400000)) + 1;
  const rk1 = { from: addDays(start, 28), to: addDays(start, 33) };
  const rk2 = { from: addDays(start, 63), to: end || addDays(start, 68) };
  const days = (iso) => Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
  return { week, weeks: end ? Math.round((Date.parse(end) - Date.parse(start)) / (7 * 86400000)) : 10,
    rk1, rk2, toRk1: days(rk1.from), toRk2: days(rk2.from), toEnd: end ? days(end) : null };
}
