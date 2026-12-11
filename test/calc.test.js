import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeSummary, attendanceSummary, countWeekday, trimesterInfo } from '../public/calc.js';
import { parseICS, toDeadlines, toSlots } from '../src/ics.js';
import { cookieHeader, initials, matchCourse, parseGradeReport, itemId } from '../src/moodle.js';
import { verifyInitData, signInitData } from '../src/telegram.js';

test('grades: syllabus breakdown + needed final', () => {
  const comps = [
    { period: 'mid', weight: 30, score: 80, max: 100 },   // assignment 30% of RegMid
    { period: 'mid', weight: 70, score: 60, max: 100 },   // midterm 70%
    { period: 'end', weight: 100, score: 70, max: 100 },
    { period: 'final', weight: 100, score: null },
  ];
  const g = gradeSummary(comps);
  assert.equal(g.periods.mid.score, 66);                 // 0.3*80+0.7*60
  assert.equal(Math.round(g.known * 10) / 10, 0.3 * 66 + 0.3 * 70); // 40.8
  assert.equal(g.needFinalPass, 50);                     // (50-40.8)/0.4 = 23 → min 50
  assert.ok(Math.abs(g.needFinalScholarship - 73) < 1e-9); // (70-40.8)/0.4
  assert.ok(g.rules.every((r) => r.ok));
});

test('grades: rule violations', () => {
  const g = gradeSummary([
    { period: 'mid', weight: 100, score: 20 }, { period: 'end', weight: 100, score: 70 }, { period: 'final', weight: 100, score: null }]);
  assert.ok(g.rules.find((r) => r.key === 'mid' && !r.ok));
  assert.ok(g.rules.find((r) => r.key === 'adm' && !r.ok)); // (20+70)/2 = 45
});

test('grades: nothing graded', () => {
  const g = gradeSummary([{ period: 'mid', weight: 100, score: null }, { period: 'end', weight: 100, score: null }, { period: 'final', weight: 100, score: null }]);
  assert.equal(g.needPass, 50); assert.equal(g.needScholarship, 70); assert.equal(g.remainingWeight, 100);
});

test('attendance: 10-week trimester, 2 slots/week', () => {
  // 2026-12-07 is Monday; 10 weeks → ends 2027-02-13 (Sat)
  const sem = { start: '2026-12-07', end: '2027-02-13' };
  const slots = [{ weekday: 1 }, { weekday: 3 }]; // Mon, Wed
  // holidays: 12-16 (Wed), 01-07 (Thu - not counted). 20 - 1 = 19
  const a = attendanceSummary(slots, { present: 3, absent: 1 }, sem, '2026-12-21');
  assert.equal(a.total, 19);
  assert.equal(a.allowedAbsences, 5);                     // floor(19*0.3)
  assert.equal(a.skipsLeft, 4);
  assert.equal(a.held, 4);                                // 7,9,14,(16 hol),21
  assert.equal(a.unmarked, 0);
  assert.ok(a.ok);
});

test('countWeekday + trimester', () => {
  assert.equal(countWeekday('2026-12-07', '2026-12-13', 1), 1);
  assert.equal(countWeekday('2026-12-08', '2026-12-13', 1), 0);
  const t = trimesterInfo('2026-12-07', '2027-02-13', '2026-12-11');
  assert.equal(t.week, 1); assert.equal(t.weeks, 10); assert.equal(t.toRk1, 24);
});

const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:123@lms
SUMMARY:Assignment 1 is due
DTSTART:20261215T185900Z
DTEND:20261215T185900Z
CATEGORIES:SQAT
URL:https://lms.astanait.edu.kz/mod/assign/view.php?id=1
END:VEVENT
BEGIN:VEVENT
UID:c1
SUMMARY:Software Architecture
DTSTART;TZID=Asia/Almaty:20261211T130500
DTEND;TZID=Asia/Almaty:20261211T135500
LOCATION:IEC-305
RRULE:FREQ=WEEKLY
END:VEVENT
END:VCALENDAR`;

test('ics: deadlines and slots', () => {
  const ev = parseICS(ICS);
  const d = toDeadlines(ev);
  assert.equal(d.length, 1); assert.equal(d[0].title, 'Assignment 1'); assert.equal(d[0].course, 'SQAT');
  const s = toSlots(ev);
  assert.deepEqual([s[0].weekday, s[0].start, s[0].end, s[0].room], [5, '13:05', '13:55', 'IEC-305']);
});

test('moodle cookie + course match', () => {
  assert.equal(cookieHeader('abc123'), 'MoodleSession=abc123');
  assert.equal(cookieHeader('MoodleSession=xyz; MOODLEID1_=1'), 'MoodleSession=xyz; MOODLEID1_=1');
  assert.equal(cookieHeader('Cookie: MoodleSession=zz'), 'MoodleSession=zz');
  assert.equal(initials('Software Quality Assurance and Testing'), 'SQAT');
  assert.equal(matchCourse([{ name: 'SQAT' }], 'Software Quality Assurance and Testing').name, 'SQAT');
  assert.equal(matchCourse([{ name: 'Information Security Fundamentals' }], 'Information Security Fundamentals').name, 'Information Security Fundamentals');
  assert.ok(itemId(1, 'Midterm') !== itemId(1, 'Endterm'));
  assert.equal(itemId(1, 'Midterm'), itemId(1, 'midterm'));  // norm-stable
});

test('moodle grade report parser (real AITU structure)', () => {
  const html = `<table class="table generaltable user-grade"><tbody>
    <tr><th class="level1 category column-itemname cell c0">ISF | Teacher</th></tr>
    <tr><th class="level2 category column-itemname cell c0">Register(not to edit)</th></tr>
    <tr class="item">
      <th class="level3 item column-itemname cell c0"><span class="accesshide">Attendance</span><a href="/x?sesskey=ZZ&id=1">Attendance</a></th>
      <td class="column-weight">-</td><td class="column-grade">78.00</td><td class="column-range">0&ndash;100</td><td class="column-percentage">78.00 %</td></tr>
    <tr class="item">
      <th class="level3 item column-itemname cell c0"><span class="accesshide">Assignment</span><a href="/x?sesskey=ZZ&id=2">Midterm</a></th>
      <td class="column-weight">-</td><td class="column-grade">-</td><td class="column-range">0&ndash;100</td><td class="column-percentage">-</td></tr></tbody></table>`;
  const { course, items } = parseGradeReport(html);
  assert.equal(course, 'ISF');
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { name: 'Attendance', score: 78, max: 100 });
  assert.deepEqual(items[1], { name: 'Midterm', score: null, max: 100 });
});

test('telegram initData', async () => {
  const data = await signInitData({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 42, first_name: 'Диас' }) }, '1:TEST');
  assert.equal((await verifyInitData(data, '1:TEST')).id, 42);
  assert.equal(await verifyInitData(data, '1:WRONG'), null);
});
