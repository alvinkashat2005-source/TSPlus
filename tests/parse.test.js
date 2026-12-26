const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/shared/parse.js');

test('normalizeCourseCode', () => {
  assert.equal(P.normalizeCourseCode('cse 12'), 'CSE-012');
  assert.equal(P.normalizeCourseCode('CSE12'), 'CSE-012');
  assert.equal(P.normalizeCourseCode('math20c'), 'MATH-020C');
  assert.equal(P.normalizeCourseCode('ANTH-2'), 'ANTH-002');
  assert.equal(P.normalizeCourseCode('cse 100'), 'CSE-100');
  assert.equal(P.normalizeCourseCode('  cogs 108  '), 'COGS-108');
  assert.equal(P.normalizeCourseCode('ece 45 '), 'ECE-045');
  assert.equal(P.normalizeCourseCode('CSE-012'), 'CSE-012');
  assert.equal(P.normalizeCourseCode('linear algebra'), null);
  assert.equal(P.normalizeCourseCode('Smith'), null);
  assert.equal(P.normalizeCourseCode('pm 10'), null);
  assert.equal(P.normalizeCourseCode('cse 1000'), null);
});

test('findCourseCode', () => {
  assert.equal(P.findCourseCode('CSE 12 - Basic Data Structures'), 'CSE 12');
  assert.equal(P.findCourseCode('MATH-020C Calculus'), 'MATH 20C');
  assert.equal(P.findCourseCode('LE A00 MWF 10:00 AM'), null);
  assert.equal(P.findCourseCode('Units 4 COGS 108'), 'COGS 108');
});

test('parseDays', () => {
  assert.deepEqual(P.parseDays('MWF'), ['M', 'W', 'F']);
  assert.deepEqual(P.parseDays('TuTh'), ['Tu', 'Th']);
  assert.deepEqual(P.parseDays('TTh'), ['Tu', 'Th']);
  assert.deepEqual(P.parseDays('MTWRF'), ['M', 'Tu', 'W', 'Th', 'F']);
  assert.deepEqual(P.parseDays('Mon, Wed'), ['M', 'W']);
  assert.deepEqual(P.parseDays('Mo We Fr'), ['M', 'W', 'F']);
  assert.deepEqual(P.parseDays('Thursday'), ['Th']);
  assert.deepEqual(P.parseDays('Hello'), []);
});

test('parseTime', () => {
  assert.equal(P.parseTime('10:00 AM'), 600);
  assert.equal(P.parseTime('10:00a'), 600);
  assert.equal(P.parseTime('12:30p'), 750);
  assert.equal(P.parseTime('12:00 AM'), 0);
  assert.equal(P.parseTime('22:15'), 1335);
  assert.equal(P.parseTime('1:00'), 780);
  assert.equal(P.parseTime('2:00 p.m.'), 840);
});

test('extractMeetings: WebReg style', () => {
  const m = P.extractMeetings('LE A00 MWF 10:00a-10:50a CENTR 115');
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].days, ['M', 'W', 'F']);
  assert.equal(m[0].start, 600);
  assert.equal(m[0].end, 650);
  assert.equal(m[0].type, 'LE');
  assert.equal(m[0].location, 'CENTR 115');
});

test('extractMeetings: SAP style with spelled days', () => {
  const m = P.extractMeetings('Lecture Tu, Th 2:00 PM - 3:20 PM Price Center');
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].days, ['Tu', 'Th']);
  assert.equal(m[0].start, 840);
  assert.equal(m[0].end, 920);
});

test('extractMeetings: several meetings, exam skipped', () => {
  const text = 'LE A00 TuTh 11:00-12:20pm PCYNH 106 DI A01 F 3:00p-3:50p CENTR 212 FI 12/12/2026 S 11:30a-2:29p TBA';
  const m = P.extractMeetings(text);
  assert.equal(m.length, 2);
  assert.deepEqual(m[0].days, ['Tu', 'Th']);
  assert.equal(m[0].start, 660);
  assert.equal(m[0].end, 740);
  assert.deepEqual(m[1].days, ['F']);
  assert.equal(m[1].start, 900);
});

test('extractMeetings: ignores unit ranges', () => {
  assert.equal(P.extractMeetings('Units 2-4 Variable').length, 0);
});

test('findConflicts', () => {
  const courses = [
    { id: 'a', meetings: [{ days: ['M', 'W'], start: 600, end: 650 }] },
    { id: 'b', meetings: [{ days: ['W'], start: 630, end: 700 }] },
    { id: 'c', meetings: [{ days: ['Tu'], start: 600, end: 650 }] }
  ];
  assert.deepEqual([...P.findConflicts(courses)], ['a|b']);
});

test('computeGpa', () => {
  const r = P.computeGpa([
    { units: 4, grade: 'A' },
    { units: 4, grade: 'B+' },
    { units: 2, grade: 'P' },
    { units: 4, grade: 'W' },
    { units: 4, grade: 'C', include: false }
  ]);
  assert.equal(r.gpa, 3.65);
  assert.equal(r.gpaUnits, 8);
  assert.equal(r.units, 10);
  assert.equal(P.computeGpa([]).gpa, null);
});

test('buildIcs', () => {
  const ics = P.buildIcs(
    [{ id: 'x', code: 'CSE 12', title: 'Data Structures', meetings: [{ days: ['Tu', 'Th'], start: 660, end: 740, type: 'LE', location: 'PCYNH 106' }] }],
    { quarterStart: '2027-01-04', quarterEnd: '2027-03-12', now: new Date(Date.UTC(2026, 11, 18)) }
  );
  assert.match(ics, /DTSTART;TZID=America\/Los_Angeles:20270105T110000/); // Jan 4 2027 is a Monday
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270313T075959Z/);
  assert.match(ics, /LOCATION:PCYNH 106/);
  assert.throws(() => P.buildIcs([], { quarterStart: '', quarterEnd: '' }));
});

test('maintenanceState', () => {
  // 07:30 UTC on Dec 18 is 23:30 PST on Dec 17.
  assert.equal(P.maintenanceState(new Date(Date.UTC(2026, 11, 18, 7, 30))).state, 'down');
  // 20:00 UTC is noon PST.
  assert.equal(P.maintenanceState(new Date(Date.UTC(2026, 11, 18, 20, 0))).state, 'up');
  // 06:50 UTC is 22:50 PST, ten minutes before downtime.
  const soon = P.maintenanceState(new Date(Date.UTC(2026, 11, 18, 6, 50)));
  assert.equal(soon.state, 'soon');
  assert.equal(soon.minutesLeft, 10);
});

test('routeKey', () => {
  assert.equal(P.routeKey('https://tss.ucsd.edu/fiori#YStudent-Overview'), 'tss.ucsd.edu/fiori#YStudent-Overview');
  assert.equal(P.routeKey('https://tss.ucsd.edu/fiori?sap-client=100#YSchedule-view?sap-xapp-state=ABCDEF0123456789ABCDEF&/Detail/A123456789'),
    'tss.ucsd.edu/fiori#YSchedule-view&/Detail/A000000000');
  assert.equal(P.routeKey('https://tss.ucsd.edu/fiori#Course-display&/Item/ZZ3f9a8b7c6d5e4f3a2b1c'), 'tss.ucsd.edu/fiori#Course-display&/Item/…');
  assert.equal(P.routeKey('https://tss.ucsd.edu/fiori'), 'tss.ucsd.edu/fiori#');
});

test('to12h', () => {
  assert.equal(P.to12h('11:00 - 12:20 (01:20hr)'), '11:00 AM - 12:20 PM (1h 20m)');
  assert.equal(P.to12h('19:00 - 19:50 (00:50hr)'), '7:00 PM - 7:50 PM (50m)');
  assert.equal(P.to12h('17:00 - 19:50 (02:50hr)'), '5:00 PM - 7:50 PM (2h 50m)');
  assert.equal(P.to12h('00:30 - 02:00'), '12:30 AM - 2:00 AM');
  assert.equal(P.to12h(' 08:00 - 09:00 '), ' 8:00 AM - 9:00 AM ');
  assert.equal(P.to12h('(03:00hr)'), '(3h)');
  assert.equal(P.to12h('12:00 - 13:00(01:00hr)'), '12:00 PM - 1:00 PM (1h)');
  assert.equal(P.to12h('10:30'), null);
  assert.equal(P.to12h('11:00 AM - 12:20 PM'), null);
  assert.equal(P.to12h('Room 11:00'), null);
  assert.equal(P.to12h('25:00 - 26:00'), null);
});

test('termOf and splitCourse', () => {
  assert.deepEqual(P.termOf('Fall Quarter', '2024/2025'), { label: 'Fall Quarter 2024', short: 'Fall Qtr 2024', order: 20240 });
  assert.deepEqual(P.termOf('Winter Quarter', '2024/2025'), { label: 'Winter Quarter 2025', short: 'Winter Qtr 2025', order: 20241 });
  // TSS writes summer sessions with digits.
  assert.equal(P.termOf('Summer Session 1', '2024/2025').short, 'Sum Ses I 2025');
  assert.equal(P.termOf('Summer Session 2', '2024/2025').short, 'Sum Ses II 2025');
  assert.ok(P.termOf('Summer Session 1', '2024/2025').order < P.termOf('Summer Session 2', '2024/2025').order);
  assert.equal(P.termOf('Summer Session II', '2023/2024').label, 'Summer Session II 2024');
  assert.ok(P.termOf('Summer Session II', '2023/2024').order < P.termOf('Fall Quarter', '2024/2025').order);
  assert.deepEqual(P.splitCourse('CAT-001'), { subject: 'CAT', number: '1' });
  assert.deepEqual(P.splitCourse('POLI-011D'), { subject: 'POLI', number: '11D' });
  assert.deepEqual(P.splitCourse('MATH 20A'), { subject: 'MATH', number: '20A' });
});

test('summarizeHistory', () => {
  const row = (code, grade, session, year, points, extra = {}) => ({ code, title: code, grade, session, year, level: 'Lower Division', attempted: '4.00', earned: grade && grade !== 'F' ? '4.00' : '0.00', points, ...extra });
  const s = P.summarizeHistory([
    row('CSE-008A', 'A', 'Fall Quarter', '2024/2025', '16.00'),
    row('MATH-020A', 'B+', 'Fall Quarter', '2024/2025', '13.20'),
    row('CAT-001', 'P', 'Fall Quarter', '2024/2025', '0.00'),
    row('CSE-008B', 'A-', 'Winter Quarter', '2024/2025', ''),
    row('POLI-100B', 'A', 'Winter Quarter', '2024/2025', '16.00', { level: 'Upper Division' }),
    row('CSE-100', '', 'Fall Quarter', '2025/2026', '')
  ]);
  // Newest term first; inside a term by subject, then number.
  assert.deepEqual(s.terms.map((t) => t.label), ['Fall Quarter 2025', 'Winter Quarter 2025', 'Fall Quarter 2024']);
  assert.deepEqual(s.terms[2].courses.map((c) => c.code), ['CAT-001', 'CSE-008A', 'MATH-020A']);
  assert.equal(s.terms[2].gpa, 3.65);
  assert.equal(s.terms[2].passed, 12);
  assert.equal(s.terms[1].points, 30.8); // A- computed: 3.7 * 4
  assert.equal(s.letter.gpaUnits, 16);
  assert.equal(s.letter.gpa, 3.75);
  assert.equal(s.pnp.attempted, 4);
  assert.equal(s.pnp.passed, 4);
  assert.equal(s.total.passed, 20);
  assert.equal(s.upperPassed, 4);
  assert.equal(s.inProgress, 1);
  assert.equal(s.terms[0].gpa, null);
  assert.equal(P.whatIfGpa(s, [{ units: 4, grade: 'A' }]), 3.8);
});

test('summarizeHistory works from Units alone (the computer layout)', () => {
  const row = (code, grade, points) => ({ code, title: code, grade, points, units: '4.00', attempted: '', earned: '', level: '', session: 'Fall Quarter', year: '2024/2025' });
  const s = P.summarizeHistory([row('ABC-125', 'A', '16.0000'), row('ABC-010', 'F', '0.0000'), row('ABC-110A', 'P', ''), row('ABC-200', 'NP', ''), row('ABC-101', '', '')]);
  assert.equal(s.letter.gpa, 2);
  assert.equal(s.total.attempted, 16);
  assert.equal(s.total.passed, 8);
  assert.equal(s.upperPassed, 8);
  assert.equal(s.inProgress, 1);
});

test('compareCourses puts newer terms first and sorts naturally inside a term', () => {
  const c = (code, session, year) => ({ code, session, year });
  const list = [c('POLI-030', 'Summer Session 1', '2024/2025'), c('CSE-006R', 'Spring Quarter', '2024/2025'),
    c('POLI-104Q', 'Fall Quarter', '2025/2026'), c('CAT-003', 'Spring Quarter', '2024/2025'), c('POLI-104O', 'Fall Quarter', '2025/2026'),
    c('POLI-030', 'Spring Quarter', '2024/2025'), c('POLI-006', 'Spring Quarter', '2024/2025')];
  assert.deepEqual(list.sort(P.compareCourses).map((x) => x.code + ' ' + x.session[0]),
    ['POLI-104O F', 'POLI-104Q F', 'POLI-030 S', 'CAT-003 S', 'CSE-006R S', 'POLI-006 S', 'POLI-030 S']);
});

test('classesFromAppointments turns a week of timetable entries into weekly meetings', () => {
  const at = (d, h, m, mins, fields) => ({ start: +new Date(2027, 0, d, h, m), end: +new Date(2027, 0, d, h, m + mins), ...fields });
  const cse = { title: 'CSE-012 Basic Data Structures', text: 'Lecture', data: { Room: 'CENTR 115' } };
  const math = { title: 'Calculus III', text: 'LE', data: { ModuleShort: 'MATH-020C', Building: 'PCYNH', Room: '106' } };
  const r = P.classesFromAppointments([
    at(11, 10, 0, 50, cse), at(13, 10, 0, 50, cse), at(15, 10, 0, 50, cse),
    at(12, 17, 0, 50, { title: 'CSE-012 Basic Data Structures', text: 'Discussion', data: { Room: 'WLH 2001' } }),
    at(16, 8, 0, 179, { title: 'CSE-012 Basic Data Structures', text: 'Final Exam' }),
    at(11, 10, 0, 50, math), at(13, 10, 0, 50, math),
    at(12, 14, 0, 80, { title: 'COGS-108', text: 'Data Science in Practice · LE · CSB 001' }),
    at(14, 14, 0, 80, { title: 'COGS-108', text: 'Data Science in Practice · LE · CSB 001' }),
    { start: +new Date(2027, 0, 11), end: +new Date(2027, 0, 12), title: 'Holiday' },
    at(14, 9, 0, 30, { title: 'Office hours' })
  ]);
  const by = Object.fromEntries(r.courses.map((c) => [c.code || c.title, c]));
  assert.deepEqual(Object.keys(by).sort(), ['COGS 108', 'CSE 12', 'MATH 20C', 'Office hours']);
  assert.deepEqual(by['CSE 12'].meetings, [
    { type: 'LE', days: ['M', 'W', 'F'], start: 600, end: 650, location: 'CENTR 115' },
    { type: 'DI', days: ['Tu'], start: 1020, end: 1070, location: 'WLH 2001' }]);
  assert.equal(by['CSE 12'].title, 'Basic Data Structures');
  assert.deepEqual(by['MATH 20C'].meetings, [{ type: 'LE', days: ['M', 'W'], start: 600, end: 650, location: 'PCYNH 106' }]);
  assert.equal(by['MATH 20C'].title, 'Calculus III');
  assert.deepEqual(by['COGS 108'].meetings, [{ type: 'LE', days: ['Tu', 'Th'], start: 840, end: 920, location: 'CSB 001' }]);
  assert.equal(by['COGS 108'].title, 'Data Science in Practice');
  assert.equal(r.first, '2027-01-11');
  assert.equal(r.last, '2027-01-15');
});

test('quarters: keys, labels and TSS terms', () => {
  assert.equal(P.quarterOf(new Date(2026, 9, 1)), '2026-4');
  assert.equal(P.quarterOf(new Date(2027, 0, 4)), '2027-1');
  assert.equal(P.planningQuarter(new Date(2026, 11, 1)), '2026-4');
  assert.equal(P.planningQuarter(new Date(2026, 11, 23)), '2027-1'); // winter break
  assert.equal(P.planningQuarter(new Date(2027, 2, 25)), '2027-2'); // spring break
  assert.equal(P.nextQuarter('2026-4'), '2027-1');
  assert.equal(P.quarterLabel('2027-1'), 'Winter 2027');
  assert.equal(P.quarterFromTerm('Fall Quarter 2026/2027'), '2026-4');
  assert.equal(P.quarterFromTerm('2026/2027 Winter Quarter'), '2027-1');
  assert.equal(P.quarterFromTerm('2024/2025 Summer Session 1'), '2025-3');
  assert.equal(P.quarterFromTerm('ABC-125'), '');
});

test('quartersFromAppointments splits a timetable into its quarters', () => {
  const appts = [];
  const add = (y, m, d, title) => appts.push({ start: +new Date(y, m, d, 11, 0), end: +new Date(y, m, d, 12, 20), title });
  for (let w = 0; w < 10; w++) add(2026, 8, 29 + 7 * w, 'ABC-125-LE (001-000)');
  for (let w = 0; w < 5; w++) add(2027, 0, 5 + 7 * w, 'XYZ-010-LE (001-000)');
  const qs = P.quartersFromAppointments(appts);
  assert.deepEqual(qs.map((x) => [x.q, x.courses.map((c) => c.code)]), [['2026-4', ['ABC 125']], ['2027-1', ['XYZ 10']]]);
  assert.equal(qs[1].first, '2027-01-05');
});

test('classesFromAppointments keeps one quarter and leaves out finals and one-offs', () => {
  // Like My Timetable: "CODE-TYPE (section)" titles and nothing else, a fall quarter and the start of winter.
  const at = (y, mo, d, h, m, mins, title) => ({ start: +new Date(y, mo, d, h, m), end: +new Date(y, mo, d, h, m + mins), title, text: '', description: '', type: 'Type01', data: {} });
  const list = [];
  for (let w = 0; w < 10; w++) {
    const d = 28 + w * 7; // Mondays from Sep 28 2026 (day numbers roll over into later months)
    list.push(at(2026, 8, d, 10, 0, 50, 'ABC-125-SE (003-000)'), at(2026, 8, d + 2, 10, 0, 50, 'ABC-125-SE (003-000)'));
    list.push(at(2026, 8, d + 1, 20, 0, 110, 'XYZ-080-PR (001-001)'));
  }
  list.push(at(2026, 11, 11, 8, 0, 179, 'ABC-125-SE (003-000)')); // fall final, named like a class
  list.push(at(2026, 10, 20, 17, 0, 170, 'XYZ-080-LE (001-000)')); // a one-off evening session
  list.push(at(2026, 8, 26, 8, 0, 900, 'XYZ-080-LE (001-000)')); // all-day weekend entry
  for (let w = 0; w < 5; w++) {
    const d = 4 + w * 7; // Mondays from Jan 4 2027
    list.push(at(2027, 0, d + 1, 11, 0, 80, 'DEF-124-SE (001-000)'), at(2027, 0, d + 3, 11, 0, 80, 'DEF-124-SE (001-000)'));
    list.push(at(2027, 0, d, 17, 0, 170, 'GHI-100B-LE (001-000)'));
  }
  list.push(at(2027, 0, 14, 15, 0, 179, 'GHI-100B-LE (001-000)')); // a 2:59 block is an exam

  const winter = P.classesFromAppointments(list, new Date(2026, 11, 20)); // winter break: the coming quarter
  assert.deepEqual(winter.courses.map((c) => c.code), ['DEF 124', 'GHI 100B']);
  assert.deepEqual(winter.courses[1].meetings, [{ type: 'LE', days: ['M'], start: 1020, end: 1190, location: '' }]);
  assert.equal(winter.first, '2027-01-04');
  assert.equal(winter.last, '2027-02-04');

  const fall = P.classesFromAppointments(list, new Date(2026, 9, 14)); // mid fall
  assert.deepEqual(fall.courses.map((c) => [c.code, c.meetings.map((m) => `${m.type} ${m.days.join('')} ${m.start}-${m.end}`)]), [
    ['ABC 125', ['SE MW 600-650']],
    ['XYZ 80', ['PR Tu 1200-1310']]]);
  assert.equal(fall.first, '2026-09-28');

  const later = P.classesFromAppointments(list, new Date(2027, 5, 1)); // after both: the latest
  assert.deepEqual(later.courses.map((c) => c.code), ['DEF 124', 'GHI 100B']);
});

test('formatEventSchedule splits a section\'s schedule into meetings and exams', () => {
  assert.deepEqual(P.formatEventSchedule('Tu, Th 08:00 am - 09:20 am In Person @ Center Hall Room 119 Final Examination 03/18/2027 08:00 am - 10:59 am In Person @ Center Hall Room 119'), [
    { kind: 'meet', label: 'Tu Th', time: '8:00–9:20 AM', place: 'Center Hall Room 119' },
    { kind: 'exam', label: 'Final', day: 'Thu, Mar 18', time: '8:00–10:59 AM', place: 'Center Hall Room 119' }]);
  assert.deepEqual(P.formatEventSchedule('Mo, We, Fr 11:00 am - 12:20 pm Online'), [{ kind: 'meet', label: 'Mo We Fr', time: '11:00 AM–12:20 PM', place: 'Online' }]);
  assert.deepEqual(P.formatEventSchedule('Fr 02:00 pm - 02:50 pm In Person @ WLH 2001 Midterm 02/05/2027 07:00 pm - 08:50 pm In Person @ Peterson Hall 108')
    .map((x) => x.label + ' ' + (x.day || '') + ' ' + x.time + ' ' + x.place), ['Fr  2:00–2:50 PM WLH 2001', 'Midterm Fri, Feb 5 7:00–8:50 PM Peterson Hall 108']);
  assert.equal(P.formatEventSchedule('To be announced'), null);
  assert.equal(P.formatEventSchedule(''), null);
});

test('professorQuery and pickProfessor match TSS names to RateMyProfessors', () => {
  assert.equal(P.professorQuery('Jordan A. Quill'), 'jordan quill');
  assert.equal(P.professorQuery('Quill, Jordan'), 'jordan quill');
  assert.equal(P.professorQuery('Staff'), '');
  const c = [
    { firstName: 'Jordan', lastName: 'Quill', numRatings: 3 },
    { firstName: 'Jordan', lastName: 'Quill', numRatings: 40 },
    { firstName: 'Jordana', lastName: 'Quillen', numRatings: 90 },
    { firstName: 'Avery', lastName: 'Quill', numRatings: 80 }];
  assert.equal(P.pickProfessor('Jordan Quill', c), c[1]);
  assert.equal(P.pickProfessor('J. Quill', c), null); // a lone initial is not enough to search
  assert.equal(P.pickProfessor('Jo Quill', [c[3], c[0]]), c[0]);
  assert.equal(P.pickProfessor('José Núñez', [{ firstName: 'Jose', lastName: 'Nunez', numRatings: 2 }]).lastName, 'Nunez');
  assert.equal(P.pickProfessor('Mary Smith-Jones', [{ firstName: 'Mary', lastName: 'Smith-Jones', numRatings: 1 }]).lastName, 'Smith-Jones');
  assert.equal(P.pickProfessor('Riley Stone', c), null);
  // Different first names that share a letter are different people.
  assert.equal(P.pickProfessor('Avery B. Edwards', [{ firstName: 'Alexis', lastName: 'Edwards', numRatings: 9 }]), null);
  assert.equal(P.pickProfessor('Avery Edwards Jr.', [{ firstName: 'Alexis', lastName: 'Edwards', numRatings: 9 }, { firstName: 'Avery', lastName: 'Edwards', numRatings: 1 }]).firstName, 'Avery');
  // A middle name someone goes by, and an initial on RateMyProfessors.
  assert.equal(P.pickProfessor('Jordan Blake Quill', [{ firstName: 'Blake', lastName: 'Quill', numRatings: 2 }]).firstName, 'Blake');
  assert.equal(P.pickProfessor('Jordan Quill', [{ firstName: 'J.', lastName: 'Quill', numRatings: 2 }]).firstName, 'J.');
  assert.equal(P.pickProfessor('Jordan Quill', [{ firstName: 'K.', lastName: 'Quill', numRatings: 2 }]), null);
});

test('timetableWeek lays out one week of My Timetable for a phone list', () => {
  const at = (m, d, h, mi) => +new Date(2026, m - 1, d, h, mi);
  const appts = [
    { start: at(12, 24, 0, 0), end: at(12, 24, 0, 0), title: 'Christmas Eve', type: 'Type03' },
    { start: at(12, 25, 0, 0), end: at(12, 26, 0, 0), title: 'Christmas Day     (guaranteed)', type: 'Type03' },
    { start: at(12, 21, 10, 0), end: at(12, 21, 10, 50), title: 'ABC-125-SE (003-000)' },
    { start: at(12, 21, 10, 0), end: at(12, 21, 10, 50), title: 'ABC-125-SE (003-000)' }, // listed twice by TSS
    { start: at(12, 21, 8, 0), end: at(12, 21, 9, 20), title: 'DEF-124-PR (001-001)' },
    { start: at(12, 22, 8, 0), end: at(12, 22, 10, 59), title: 'ABC-125-SE (003-000)' },
    { start: at(12, 28, 9, 0), end: at(12, 28, 9, 50), title: 'GHI-100B-LE (001-000)' }
  ];
  const days = P.timetableWeek(appts, '2026-12-21');
  assert.deepEqual(days.map((d) => d.iso), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.deepEqual(days[0].items.map((i) => `${i.code} ${i.typeName} ${i.section} ${i.start}`), ['DEF 124 Practicum 001-001 480', 'ABC 125 Seminar 003-000 600']);
  assert.equal(days[1].items[0].kind, 'final');
  assert.equal(days[1].items[0].typeName, 'Final exam');
  assert.deepEqual(days[3].items.map((i) => [i.kind, i.allDay, i.title]), [['holiday', true, 'Christmas Eve']]);
  assert.deepEqual(days[4].items.map((i) => i.title), ['Christmas Day (guaranteed)']);
  assert.equal(days[5].items.length, 0);
  assert.equal(P.nextClassWeek(appts, '2026-12-21'), '2026-12-28');
  assert.equal(P.nextClassWeek(appts, '2026-12-28'), '');
});

test('pacificTime', () => {
  assert.equal(new Date(P.pacificTime('11/17/2026, 01:50:00 pm PT')).toISOString(), '2026-11-17T21:50:00.000Z'); // PST, UTC-8
  assert.equal(new Date(P.pacificTime('01/03/2027, 11:59:59 pm PT')).toISOString(), '2027-01-04T07:59:59.000Z');
  assert.equal(new Date(P.pacificTime('01/04/2027, 12:00:00 am PT')).toISOString(), '2027-01-04T08:00:00.000Z');
  assert.equal(new Date(P.pacificTime('05/20/2027, 08:00:00 am PT')).toISOString(), '2027-05-20T15:00:00.000Z'); // PDT, UTC-7
  assert.equal(new Date(P.pacificTime('05/20/2027, 12:30 pm')).toISOString(), '2027-05-20T19:30:00.000Z');
  assert.ok(Number.isNaN(P.pacificTime('Not Allowed')));
});

test('termKey', () => {
  assert.equal(P.termKey('2026/2027 - Winter Quarter'), '2026/2027 winter');
  assert.equal(P.termKey('2026/2027', 'Winter Quarter'), '2026/2027 winter');
  assert.equal(P.termKey('Fall Quarter 2026/2027'), '2026/2027 fall');
  assert.equal(P.termKey('2026/2027', 'Summer Session I'), '2026/2027 summer i');
  assert.equal(P.termKey('Main Campus All Courses (UN)'), '');
});

test('passFor', () => {
  const t = '2026/2027 winter';
  const passes = [
    { term: t, name: 'First Pass', opens: 100, closes: 200 },
    { term: t, name: 'Second Pass', opens: 300, closes: 400 },
    { term: '2026/2027 spring', name: 'First Pass', opens: 150, closes: 500 }
  ];
  assert.equal(P.passFor(passes, t, 150).open.name, 'First Pass');
  assert.equal(P.passFor(passes, t, 150).next.name, 'Second Pass');
  assert.equal(P.passFor(passes, t, 250).open, null);
  assert.equal(P.passFor(passes, t, 250).next.name, 'Second Pass');
  assert.equal(P.passFor(passes, t, 450).open, null);
  assert.equal(P.passFor(passes, t, 450).known, true);
  assert.equal(P.passFor(passes, '2027/2028 fall', 150).known, false);
});

test('transfer credit is part of the units passed, not of the UC units attempted or the GPA', () => {
  const s = P.summarizeHistory([
    { code: 'ABC-125', grade: 'A', year: '2026/2027', session: 'Fall Quarter', attempted: '4.00', earned: '4.00', points: '16.0000' },
    { code: 'XYZ-006', grade: 'P', year: '2026/2027', session: 'Fall Quarter', attempted: '4.00', earned: '4.00' }
  ]);
  const all = P.addTransfer(s, [{ school: 'Advanced Placement Credit', credits: '20.00' }, { school: 'Example College', credits: '4.50' }]);
  assert.deepEqual([all.letter, all.pnp, all.total].map((b) => [b.attempted, b.passed, b.gpaUnits, b.gpa]),
    [[4, 8.5, 4, 4], [4, 24, 0, null], [8, 32.5, 4, 4]]);
  assert.equal(s.total.passed, 8);
});

test('a GPA is cut off after three decimals, as UC San Diego does', () => {
  const term = (grades) => P.summarizeHistory(grades.map((grade, i) => ({ code: `ABC-10${i}`, grade, year: '2026/2027', session: 'Fall Quarter', units: '4.00' }))).letter.gpa;
  assert.equal(term(['B+', 'A-', 'A+']), 3.666);
  assert.equal(term(['A', 'A-', 'A']), 3.9);
  assert.equal(term(['A', 'A', 'A']), 4);
});

test('enrollAnswer: only plain success wording counts as enrolled or waitlisted', () => {
  const says = (want, list) => list.forEach((m) => assert.equal(P.enrollAnswer(m), want, m));
  says('enrolled', ['Your booking was successful.', 'Booking successful', 'Your enrollment was successful.', 'You have been successfully enrolled in ABC-125.',
    'Successfully registered', 'You are now enrolled in this class.', 'Your booking was successful. Do you want to print it?']);
  says('waitlisted', ['You have been added to the waitlist.', 'You are now on the wait list.', 'You have been waitlisted.', 'Successfully added to the waitlist',
    'The class is full. You have been added to the waitlist.', 'Your booking was successful. You are on the waitlist.',
    // TSS's own words, from a recording of the real site; and the same with SAP's.
    'You are enrolled on the waitlist.', 'Your booking was successful. You are enrolled on the waitlist.', 'You are booked on the waiting list.']);
  // Refusals that hold the words of a success.
  says('fail', ['Your booking was unsuccessful.', 'You cannot be enrolled in this class.', 'The waitlist is full.', 'Class is full.', 'Booking failed', 'You could not be enrolled.',
    'You can\u2019t be added to the waitlist.', 'You have not been successfully enrolled.', 'You are already enrolled in another section.', 'You have been enrolled in the maximum number of units.',
    'Waitlists are not allowed.', 'Students enrolled in another section must drop it first.', 'No seats available', 'Your booking was dropped successfully.',
    'You must select a valid grading option before enrolling in this course.', 'You are not enrolled on the waitlist.',
    'You have previously taken or you are currently enrolled in this course and a grade has not been recorded on to your transcript. You may not enroll in this course until you have been assigned a grade.',
    'Business event 001-000-LE can only be booked via the waiting list']);
  // Neither, or both: the page's Status field decides, else "Check My Courses".
  says('', ['Your request was received.', 'Processing', '', null, 'Enrolled students get an email.', 'Do you want to be added to the waitlist?', 'A waitlist is available.',
    'You are enrolled in ABC-125 at that time.', 'Your booking was successful. You have not paid your fees.']);
});

test('buildIcs follows the calendar standard, and a class keeps its id', () => {
  const a = { id: 'aaa', code: 'ABC 125', meetings: [{ type: 'LE', days: ['Tu', 'Th'], start: 600, end: 650, location: '' }] };
  const b = { id: 'bbb', code: 'ABC 7', meetings: [{ type: 'LE', days: ['F'], start: 1020, end: 1190, location: '' }, { type: 'DI', days: ['M'], start: 480, end: 530, location: '' }] };
  const dates = { quarterStart: '2027-01-04', quarterEnd: '2027-03-12' };
  const lines = (list) => P.buildIcs(list, dates).split('\r\n');
  // With a time zone on the start, a repeat has to end in UTC. The last day ends at midnight Pacific, so its evening class counts.
  const untils = lines([a, b]).filter((l) => l.startsWith('RRULE') && l.includes('WEEKLY')).map((l) => /UNTIL=([^;]+)/.exec(l)[1]);
  assert.deepEqual([...new Set(untils)], ['20270313T075959Z']);
  // Exported again without another class, the ids stay, so importing again does not double it.
  const uids = (list) => lines(list).filter((l) => l.startsWith('UID')).filter((l) => l.includes('bbb'));
  assert.deepEqual(uids([a, b]), uids([{ ...a, hidden: true }, b]));
  assert.equal(new Set(lines([a, b]).filter((l) => l.startsWith('UID'))).size, 3);
});

test('summarizeHistory says which classes were taken again after a D or F', () => {
  const row = (code, grade, session) => ({ code, grade, year: '2026/2027', session, units: '4.00' });
  const again = (list) => P.summarizeHistory(list).repeated;
  assert.deepEqual(again([row('ABC-125', 'F', 'Fall Quarter'), row('ABC-125', 'B', 'Winter Quarter'), row('ABC-010', 'D-', 'Fall Quarter'), row('ABC-010', '', 'Spring Quarter')]), ['ABC-125', 'ABC-010']);
  // Withdrawn the second time: nothing replaces the first grade.
  assert.deepEqual(again([row('ABC-010', 'D', 'Fall Quarter'), row('ABC-010', 'W', 'Spring Quarter')]), []);
  // An NP was never in the GPA, so taking the class again changes nothing there.
  assert.deepEqual(again([row('ABC-010', 'NP', 'Fall Quarter'), row('ABC-010', 'A', 'Spring Quarter')]), []);
  // A class taken twice for credit, a D not taken again, and a D after a better grade are not repeats of that kind.
  assert.deepEqual(again([row('COMM-080', 'A', 'Fall Quarter'), row('COMM-080', '', 'Winter Quarter'), row('ABC-011', 'D+', 'Fall Quarter'), row('ABC-012', 'B', 'Fall Quarter'), row('ABC-012', 'D', 'Winter Quarter')]), []);
});

test('summarizeHistory does not wait for a grade in a class you withdrew from', () => {
  const row = (code, grade) => ({ code, grade, session: 'Fall Quarter', year: '2025/2026', units: '4' });
  assert.equal(P.summarizeHistory([row('ABC-125', 'W'), row('ABC-126', ''), row('ABC-127', 'A')]).inProgress, 1);
});

test('answerLost: words about the connection or the server, not about the class', () => {
  for (const m of ['Communication error', 'HTTP request failed', 'Internal Server Error', 'An error occurred while communicating with the server. Please try again.', 'Your request timed out.', 'Connection error. Try again later.',
    'Service Unavailable', 'HTTP status 502', 'Could not connect. Check your network.', 'The connection to the server was lost', 'Gateway Timeout']) assert.equal(P.answerLost(m), true, m);
  for (const m of ['Your booking was unsuccessful.', 'Class is full.', 'You cannot be enrolled in this class.', 'You have a hold on your account.', 'The waitlist is full.', 'Your booking was successful.',
    'Time conflict with ABC-125.', 'You have exceeded the maximum units.', 'Prerequisites not met: Computer Networks (CSE-123).', 'This section requires department approval to enroll.', 'Enrollment failed: seats unavailable.', '', null]) assert.equal(P.answerLost(m), false, String(m));
});

test('the quarter Schedule of Classes opens with', () => {
  const on = (day, passes) => P.browseQuarter(new Date(`${day}T12:00:00`), passes);
  // When UCSD puts out each schedule: Winter November 5, Spring February 6, Fall about May 20.
  assert.deepEqual(['2026-10-01', '2026-11-04', '2026-11-05', '2026-12-26', '2027-01-10', '2027-02-05', '2027-02-06', '2027-05-19', '2027-05-20', '2027-09-30'].map((d) => on(d)),
    ['2026-4', '2026-4', '2027-1', '2027-1', '2027-1', '2027-1', '2027-2', '2027-2', '2027-4', '2027-4']);
  const pass = (term, from, to) => ({ term, name: 'Pass', opens: Date.parse(from), closes: Date.parse(to) });
  const spring = pass('2026/2027 spring', '2027-02-13', '2027-02-15');
  assert.equal(on('2027-02-01', [spring]), '2027-2'); // your next pass
  assert.equal(on('2027-02-14', [pass('2026/2027 winter', '2026-11-10', '2027-03-01'), spring]), '2027-2'); // two open: the later one
  assert.equal(on('2026-12-26', [pass('2026/2027 fall', '2026-07-15', '2026-09-01')]), '2027-1'); // over: the calendar
  assert.equal(on('2026-12-26', [{ term: 'something else', opens: 1, closes: 4e12 }]), '2027-1');
  assert.deepEqual(P.termFields('2027-1'), { year: '2026/2027', session: 'Winter' });
  assert.deepEqual(P.termFields('2026-4'), { year: '2026/2027', session: 'Fall' });
  assert.equal(P.termFields(''), null);
});

test('TS+ does not put the university\'s name on itself, and says it is unofficial', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const NAME = /(?<![A-Z_])UCSD|UC San Diego|University of California|\bTritons?\b/;
  const manifest = JSON.parse(read('manifest.json'));
  for (const text of [manifest.name, manifest.short_name, manifest.description, JSON.parse(read('package.json')).description]) assert.doesNotMatch(text, NAME);
  assert.match(manifest.description, /^Unofficial\b.*Not affiliated with the university\./);
  assert.ok(manifest.description.length <= 132, 'Chrome\'s store takes 132 characters');
  assert.match(read('README.md'), /TS\+ is unofficial/);
  for (const f of ['src/popup/popup.html', 'src/popup/options.html']) assert.match(read(f), /Unofficial\. Not made, approved or supported by the university/);
  // Words TS+ shows. Left out: comments, the names TSS itself gives its pages and cards, and patterns that look for them.
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter((f) => /\.(js|html)$/.test(f));
  for (const f of files) {
    const code = read(path.join('src', f)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, '')
      .replace(/Triton Enrollment Authorization|Triton Cash Account|Triton Student System|\/\^UCSD Alumni\$\/i|'UC', 'UCSD'/g, '').replace(/\/\^\(?uc san diego\)?\??\$\/i/g, '');
    const at = code.split('\n').find((l) => NAME.test(l));
    assert.equal(at, undefined, `${f}: ${at}`);
  }
});
