/*
 * Pure helpers with no DOM or chrome.* access, so they can be unit tested
 * in Node (tests/parse.test.js) and reused by every content feature.
 */
(function (root) {
  // ---------- Course codes ----------

  // Words that look like a subject code but are not one.
  const NOT_SUBJECTS = new Set([
    'AM', 'PM', 'PT', 'PST', 'PDT', 'TBA', 'TBD', 'ID', 'TSN', 'PID', 'GPA', 'LE', 'DI', 'LA', 'SE',
    'FI', 'MI', 'ST', 'RM', 'BLDG', 'UNITS', 'UNIT', 'UC', 'UCSD', 'SAP', 'TEA', 'AS', 'TO', 'OF',
    'IN', 'ON', 'AT', 'BY', 'OR', 'AND', 'THE', 'NO', 'MAX', 'MIN', 'SEAT', 'SEATS', 'WAIT', 'CRN',
    'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'DEC', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'FALL', 'WI', 'SP', 'FA', 'SU', 'S1', 'S2', 'Q', 'WK', 'WEEK'
  ]);

  const CODE_INPUT_RE = /^\s*([A-Za-z]{2,5})\s*-?\s*(\d{1,3})([A-Za-z]{0,2})\s*$/;

  /**
   * Turns what a student types ("cse 12", "math20c", "ANTH-2") into the
   * format TSS search expects ("CSE-012", "MATH-020C", "ANTH-002").
   * Returns null when the text does not look like a course code.
   */
  function normalizeCourseCode(input) {
    if (typeof input !== 'string') return null;
    const m = input.match(CODE_INPUT_RE);
    if (!m) return null;
    const subject = m[1].toUpperCase();
    if (NOT_SUBJECTS.has(subject)) return null;
    return `${subject}-${m[2].padStart(3, '0')}${m[3].toUpperCase()}`;
  }

  const CODE_IN_TEXT_RE = /\b([A-Z]{2,5})[ \u00a0-]?(\d{1,3})([A-Z]{0,2})\b/g;

  /** Finds the first course code in a block of text, as "CSE 12". */
  function findCourseCode(text) {
    if (!text) return null;
    CODE_IN_TEXT_RE.lastIndex = 0;
    let m;
    while ((m = CODE_IN_TEXT_RE.exec(text))) {
      if (NOT_SUBJECTS.has(m[1])) continue;
      if (text[m.index + m[0].length] === ':') continue; // "MWF 10:00" is a time, not a course
      return `${m[1]} ${String(parseInt(m[2], 10))}${m[3]}`;
    }
    return null;
  }

  // ---------- Days and times ----------

  const DAY_ORDER = ['M', 'Tu', 'W', 'Th', 'F', 'Sa', 'Su'];
  const BYDAY = { M: 'MO', Tu: 'TU', W: 'WE', Th: 'TH', F: 'FR', Sa: 'SA', Su: 'SU' };
  // JS getDay(): 0 = Sunday
  const JS_DAY = { Su: 0, M: 1, Tu: 2, W: 3, Th: 4, F: 5, Sa: 6 };

  const DAY_WORDS = [
    [/^(monday|mon)$/i, 'M'],
    [/^(tuesday|tues|tue)$/i, 'Tu'],
    [/^(wednesday|wed)$/i, 'W'],
    [/^(thursday|thurs|thur|thu)$/i, 'Th'],
    [/^(friday|fri)$/i, 'F'],
    [/^(saturday|sat)$/i, 'Sa'],
    [/^(sunday|sun)$/i, 'Su']
  ];

  /**
   * Parses day strings in the many shapes registrars use:
   * "MWF", "TuTh", "TTh", "MTWRF", "Mon, Wed", "Mo We Fr", "Tuesday".
   * Returns days in week order with no duplicates, or [] when unsure.
   */
  function parseDays(str) {
    if (!str) return [];
    const out = new Set();
    const words = str.split(/[\s,/&+]+/).filter(Boolean);
    for (const word of words) {
      // Whole words like "Mon" or "Thursday".
      if (word.length >= 3) {
        let matched = false;
        for (const [re, day] of DAY_WORDS) {
          if (re.test(word)) {
            out.add(day);
            matched = true;
            break;
          }
        }
        if (matched) continue;
      }
      // Packed letters like "MWF", "TuTh", "MTWRF".
      const tokens = word.match(/Th|Tu|Sa|Su|Mo|We|Fr|M|T|W|R|F|S|U/g);
      if (!tokens || tokens.join('') !== word) return [];
      for (const t of tokens) {
        const day = { Th: 'Th', Tu: 'Tu', Sa: 'Sa', Su: 'Su', Mo: 'M', We: 'W', Fr: 'F', M: 'M', T: 'Tu', W: 'W', R: 'Th', F: 'F', S: 'Sa', U: 'Su' }[t];
        out.add(day);
      }
    }
    return DAY_ORDER.filter((d) => out.has(d));
  }

  const TIME_RE = /(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*(m\.?)?/i;

  /** "10:00 AM" | "10:00a" | "22:15" | "1:00" -> minutes since midnight. */
  function parseTime(str, { assumePmBelow = 7 } = {}) {
    const m = String(str).trim().match(TIME_RE);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2], 10) : 0;
    if (h > 23 || min > 59) return null;
    const mer = m[3] ? m[3].toLowerCase() : null;
    if (mer === 'p' && h < 12) h += 12;
    else if (mer === 'a' && h === 12) h = 0;
    else if (!mer && h < assumePmBelow) h += 12; // classes do not start at 1 a.m.
    return h * 60 + min;
  }

  const T = String.raw`\d{1,2}(?::\d{2})?\s*(?:[ap]\.?\s*m?\.?)?`;
  const RANGE_RE = new RegExp(`(${T})\\s*(?:-|\u2013|\u2014|to)\\s*(${T})`, 'gi');

  /** Every time range in text, with its position. */
  function findTimeRanges(text) {
    const out = [];
    RANGE_RE.lastIndex = 0;
    let m;
    while ((m = RANGE_RE.exec(text))) {
      const rawStart = m[1].trim();
      const rawEnd = m[2].trim();
      // A range needs a colon or a meridiem somewhere, otherwise "1-2" in "Units 1-2" matches.
      if (!/[:apAP]/.test(rawStart + rawEnd)) continue;
      const endMer = (rawEnd.match(/[ap]/i) || [])[0];
      const startMer = (rawStart.match(/[ap]/i) || [])[0];
      let end = parseTime(rawEnd);
      let start;
      if (!startMer && endMer) {
        // "11:00-12:20pm": try the end's meridiem first, then the other one.
        start = parseTime(rawStart + endMer);
        if (start > end) start = parseTime(rawStart + (endMer.toLowerCase() === 'p' ? 'a' : 'p'));
      } else {
        start = parseTime(rawStart);
      }
      if (start == null || end == null) continue;
      if (end <= start && !endMer) end += 12 * 60;
      if (end <= start || end - start > 6 * 60) continue;
      out.push({ start, end, index: m.index, length: m[0].length });
    }
    return out;
  }

  const DAYS_TOKEN_RE = /((?:\b(?:Mon(?:day)?|Tue(?:s(?:day)?)?|Wed(?:nesday)?|Thu(?:rs?(?:day)?)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?|Mo|Tu|We|Th|Fr|Sa|Su)\b[\s,/&]*)+|\b[MTWRFSU][MTWRFSUuha]{0,9}\b)/g;
  const EXAM_RE = /\b(FI|MI|FINAL|MIDTERM|EXAM)\b|\d{1,2}\/\d{1,2}\/\d{2,4}/i;
  const TYPE_RE = /\b(LE|DI|LA|SE|ST|LECTURE|DISCUSSION|LAB|SEMINAR|STUDIO|TUTORIAL|TU)\b/i;

  function lastDaysBefore(text) {
    let found = null;
    DAYS_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = DAYS_TOKEN_RE.exec(text))) {
      const days = parseDays(m[0].trim());
      if (days.length) found = days;
    }
    return found;
  }

  /**
   * Pulls weekly meetings out of a row of text such as
   * "LE A00 MWF 10:00a-10:50a CENTR 115" or "Lecture Tu, Th 2:00 PM - 3:20 PM".
   * Exams (dated or marked FI/MI) are skipped because they are not weekly.
   */
  function extractMeetings(text) {
    if (!text) return [];
    const meetings = [];
    const ranges = findTimeRanges(text);
    let prevEnd = 0;
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i];
      const before = text.slice(Math.max(prevEnd, r.index - 40), r.index);
      const afterLimit = i + 1 < ranges.length ? ranges[i + 1].index : r.index + r.length + 40;
      const after = text.slice(r.index + r.length, Math.min(afterLimit, r.index + r.length + 25));
      prevEnd = r.index + r.length;
      if (EXAM_RE.test(before.slice(-25))) continue;
      const days = lastDaysBefore(before) || lastDaysBefore(after.split(/\s{2,}|\|/)[0]);
      if (!days || !days.length) continue;
      const typeMatch = before.match(TYPE_RE);
      const location = (after.match(/^\s*([A-Z]{2,6}\s+\d{1,4}[A-Z]?)\b/) || [])[1] || '';
      meetings.push({ days, start: r.start, end: r.end, type: typeMatch ? typeMatch[1].toUpperCase().slice(0, 2) : '', location });
    }
    return meetings;
  }

  function formatMinutes(mins) {
    const h24 = Math.floor(mins / 60);
    const m = mins % 60;
    const h = ((h24 + 11) % 12) + 1;
    return `${h}:${String(m).padStart(2, '0')}${h24 < 12 ? 'a' : 'p'}`;
  }

  // ---------- Conflicts ----------

  /** Returns a Set of "courseId|courseId" keys for meetings that overlap. */
  function findConflicts(courses) {
    const slots = [];
    for (const c of courses) {
      if (c.hidden) continue;
      for (const mt of c.meetings || []) {
        for (const d of mt.days) slots.push({ id: c.id, d, s: mt.start, e: mt.end });
      }
    }
    const out = new Set();
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        if (a.id !== b.id && a.d === b.d && a.s < b.e && b.s < a.e) {
          out.add([a.id, b.id].sort().join('|'));
        }
      }
    }
    return out;
  }

  // ---------- GPA ----------

  const GRADE_POINTS = {
    'A+': 4.0, A: 4.0, 'A-': 3.7,
    'B+': 3.3, B: 3.0, 'B-': 2.7,
    'C+': 2.3, C: 2.0, 'C-': 1.7,
    'D+': 1.3, D: 1.0, 'D-': 0.7,
    F: 0.0
  };
  // Grades that appear on a transcript but do not count toward GPA.
  const NON_GPA_GRADES = new Set(['P', 'NP', 'S', 'U', 'W', 'I', 'IP', 'NR', 'WIP', 'RD', 'NG']);
  const ANY_GRADE_RE = /^(A\+|A-|A|B\+|B-|B|C\+|C-|C|D\+|D-|D|F|P|NP|S|U|W|I|IP|NR|WIP|RD|NG)$/;

  function isGrade(str) {
    return ANY_GRADE_RE.test(String(str).trim());
  }

  /** rows: [{ units, grade, include? }] -> { gpa, units, points, countedUnits } */
  function computeGpa(rows) {
    let points = 0;
    let gpaUnits = 0;
    let units = 0;
    for (const r of rows) {
      if (r.include === false) continue;
      const u = Number(r.units) || 0;
      const g = String(r.grade || '').trim().toUpperCase();
      if (g in GRADE_POINTS) {
        points += GRADE_POINTS[g] * u;
        gpaUnits += u;
        units += u;
      } else if (g === 'P' || g === 'S') {
        units += u;
      }
    }
    return {
      gpa: gpaUnits ? Math.round((points / gpaUnits) * 1000) / 1000 : null,
      points: Math.round(points * 100) / 100,
      gpaUnits,
      units
    };
  }

  // ---------- iCalendar export ----------

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function parseDate(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function icsDate(d) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }

  function icsEscape(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  const VTIMEZONE = [
    'BEGIN:VTIMEZONE',
    'TZID:America/Los_Angeles',
    'BEGIN:DAYLIGHT',
    'TZOFFSETFROM:-0800',
    'TZOFFSETTO:-0700',
    'TZNAME:PDT',
    'DTSTART:19700308T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:-0700',
    'TZOFFSETTO:-0800',
    'TZNAME:PST',
    'DTSTART:19701101T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
    'END:STANDARD',
    'END:VTIMEZONE'
  ];

  /**
   * Builds an .ics file with one weekly repeating event per meeting.
   * quarterStart / quarterEnd are "YYYY-MM-DD" strings.
   */
  function buildIcs(courses, { quarterStart, quarterEnd, now = new Date() } = {}) {
    const start = parseDate(quarterStart);
    const end = parseDate(quarterEnd);
    if (!start || !end || end < start) throw new Error('Set the first and last day of instruction first.');
    const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
    // The standard wants the end of a repeat in UTC: just before midnight Pacific on the last day.
    const after = new Date(end);
    after.setDate(after.getDate() + 1);
    const until = `${icsDate(after)}T075959Z`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TS+//TSS Plus//EN', 'CALSCALE:GREGORIAN', ...VTIMEZONE];
    for (const c of courses) {
      if (c.hidden) continue;
      for (const [n, mt] of (c.meetings || []).entries()) {
        if (!mt.days.length) continue;
        // First date on or after the quarter start that falls on one of the meeting days.
        const first = new Date(start);
        const wanted = new Set(mt.days.map((d) => JS_DAY[d]));
        while (!wanted.has(first.getDay())) first.setDate(first.getDate() + 1);
        if (first > end) continue;
        const st = `${icsDate(first)}T${pad(Math.floor(mt.start / 60))}${pad(mt.start % 60)}00`;
        const en = `${icsDate(first)}T${pad(Math.floor(mt.end / 60))}${pad(mt.end % 60)}00`;
        const title = [c.code, mt.type, c.section].filter(Boolean).join(' ');
        lines.push(
          'BEGIN:VEVENT',
          `UID:tssplus-${c.id}-${n}@tssplus`,
          `DTSTAMP:${stamp}`,
          `SUMMARY:${icsEscape(title)}`,
          `DESCRIPTION:${icsEscape(c.title || '')}`,
          mt.location ? `LOCATION:${icsEscape(mt.location)}` : null,
          `DTSTART;TZID=America/Los_Angeles:${st}`,
          `DTEND;TZID=America/Los_Angeles:${en}`,
          `RRULE:FREQ=WEEKLY;BYDAY=${mt.days.map((d) => BYDAY[d]).join(',')};UNTIL=${until}`,
          'END:VEVENT'
        );
      }
    }
    lines.push('END:VCALENDAR');
    return lines.filter((l) => l !== null).join('\r\n') + '\r\n';
  }

  // ---------- Time zone helpers ----------

  /** Hour and minute in Pacific time for a Date. */
  function pacificClock(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
    }).formatToParts(date);
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    return { hour: get('hour'), minute: get('minute') };
  }

  /** TSS is down nightly from 11 p.m. to 7 a.m. Pacific. */
  function maintenanceState(date = new Date(), { startHour = 23, endHour = 7, warnMinutes = 20 } = {}) {
    const { hour, minute } = pacificClock(date);
    const mins = hour * 60 + minute;
    const s = startHour * 60;
    const e = endHour * 60;
    const inWindow = s > e ? mins >= s || mins < e : mins >= s && mins < e;
    if (inWindow) return { state: 'down', minutesLeft: (e - mins + 1440) % 1440 };
    const until = (s - mins + 1440) % 1440;
    if (until <= warnMinutes) return { state: 'soon', minutesLeft: until };
    return { state: 'up', minutesLeft: until };
  }

  // ---------- Pass enroll (classes saved for an enrollment pass) ----------

  /**
   * A time as TSS writes it on My Appointment Times, "11/17/2026, 01:50:00 pm PT"
   * (Pacific time), as milliseconds since 1970; NaN when it is not one.
   */
  function pacificTime(textIn) {
    const m = String(textIn || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?m\.?/i);
    if (!m) return NaN;
    let hour = Number(m[4]) % 12;
    if (/p/i.test(m[7])) hour += 12;
    const wall = Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), hour, Number(m[5]), Number(m[6] || 0));
    // The Pacific offset at that moment: guess, then correct once (enough across a DST change).
    const offsetAt = (t) => {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t));
      const get = (type) => Number(parts.find((p) => p.type === type).value);
      return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - t;
    };
    let t = wall - offsetAt(wall);
    t = wall - offsetAt(t);
    return t;
  }

  /**
   * One name for a term, from the enrollment page ("2026/2027 - Winter Quarter")
   * or My Appointment Times ("2026/2027" and "Winter Quarter"): "2026/2027 winter".
   */
  function termKey(year, session) {
    const all = `${year || ''} ${session || ''}`;
    const y = all.match(/\d{4}\s*\/\s*\d{4}/);
    const q = all.match(/\b(fall|winter|spring|summer)\b/i);
    if (!y || !q) return '';
    const summer = /summer/i.test(q[1]) && (all.match(/session\s*(\w+)/i) || [])[1]; // Summer Session I, II...
    return `${y[0].replace(/\s+/g, '')} ${q[1].toLowerCase()}${summer ? ` ${summer.toLowerCase()}` : ''}`;
  }

  /** The pass open now for a term ({ name, opens, closes }), the next one, or null. */
  function passFor(passes, term, now = Date.now()) {
    const mine = (passes || []).filter((p) => p.term === term && p.opens && p.closes).sort((a, b) => a.opens - b.opens);
    return { open: mine.find((p) => p.opens <= now && now <= p.closes) || null, next: mine.find((p) => p.opens > now) || null, known: mine.length > 0 };
  }

  /*
   * What a TSS message after Enroll / Save says, one sentence at a time:
   * 'enrolled' or 'waitlisted' only when it says so plainly, 'fail' when it says
   * what is wrong, '' when it says neither (or both). Refusals hold the words of a
   * success: "Your booking was unsuccessful.", "The waitlist is full."
   */
  const SAYS_NO = new RegExp('\\bno\\b(?!\\.)|n[\'\u2019]t\\b|\\b(?:not|never|cannot|unable|unsuccessful(?:ly)?|unavailable|fail(?:ed|s|ure)?|errors?|invalid|' +
    'denied|rejected|refused|declined|blocked|closed|full|expired|exceed(?:s|ed|ing)?|maximum|conflict(?:s|ing)?|holds?|must|requires?|required|missing|' +
    'already|another|before|until|unless|only|dropped|cancell?ed|removed|sorry|problem|wrong)\\b', 'i');
  const SAYS_ENROLLED = /\b(?:booking|enroll?ment|registration)\b.*\bsuccessful\b|\bsuccessfully\b.*\b(?:enrolled|booked|registered)\b|\b(?:enrolled|booked|registered)\b.*\bsuccessfully\b|\byou (?:have been|are now) (?:enrolled|booked|registered)\b/i;
// Seen on the real site: "You are enrolled on the waitlist." (TSS's own word there may be "booked").
  const SAYS_WAITLISTED = /\byou(?:['\u2019]re| are| were| have been|['\u2019]ve been)(?: now| successfully)* (?:wait ?-?listed|(?:(?:enrolled|booked|registered|added|placed|put) (?:on|onto|to|in|into|via)|on)(?: the| a| its| this)? wait(?:ing)? ?-?list)\b|\bsuccessfully\b.*\bwait(?:ing)? ?-?list|\bwait(?:ing)? ?-?list.*\bsuccessful(?:ly)?\b/i;
  function enrollAnswer(message) {
    const says = new Set((String(message || '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*/g) || []).map((s) => (s.includes('?') ? ''
      : SAYS_NO.test(s) ? 'fail' : SAYS_WAITLISTED.test(s) ? 'waitlisted' : SAYS_ENROLLED.test(s) ? 'enrolled' : '')));
    if (says.has('waitlisted')) return 'waitlisted'; // "The class is full. You have been added to the waitlist."
    if (says.has('enrolled')) return says.has('fail') ? '' : 'enrolled';
    return says.has('fail') ? 'fail' : '';
  }

  /*
   * A message about the connection or the server, not about the class ("Communication error",
   * "HTTP request failed", "Internal Server Error"). After Enroll / Save it leaves open whether TSS took it.
   */
  const LOST_RE = new RegExp('\\b(?:communicat\\w+|connection|network|gateway|https?|internal server|server) ?(?:\\w+ ){0,3}(?:error|fail\\w*|problem|lost|unavailable|unreachable|time[ds]?[ -]?out)\\b|' +
    '\\b(?:error|fail\\w*|problem|unable|could not|cannot)\\b[^.!?]*\\b(?:communicat\\w+|connect(?:ion|ing)?|network|gateway|(?:the|our|your) server|reach)\\b|' +
    '\\bservice (?:is )?(?:temporarily )?unavailable\\b|\\btime[ds]?[ -]?out\\b|\\b(?:http|status|error)\\D{0,12}5\\d\\d\\b', 'i');
  const answerLost = (message) => LOST_RE.test(String(message || '').replace(/\s+/g, ' '));

  /**
   * A page's name for "Report a layout problem", from its URL: the Fiori app ("#YSchedule-view")
   * plus any inner route ("&/Detail/0000"). Query strings are dropped, and long
   * numbers and tokens are blanked, since they can be IDs.
   */
  function routeKey(href) {
    const url = new URL(href);
    const hash = url.hash || '#';
    const [head, ...inner] = hash.split('&/');
    let key = head.split('?')[0];
    if (inner.length) key += '&/' + inner.join('&/').split('?')[0];
    key = key.replace(/[A-Za-z0-9_-]{16,}/g, (t) => (/\d/.test(t) ? '…' : t)).replace(/\d{4,}/g, (d) => '0'.repeat(d.length));
    return url.hostname + url.pathname + key;
  }

  /*
   * 12-hour clock for TSS's 24-hour times. Only whole texts that are a time,
   * a time range or a range with a duration are changed, e.g. the home page's
   * "11:00 - 12:20 (01:20hr)" becomes "11:00 AM - 12:20 PM (1h 20m)".
   * Returns null when the text is not one of those.
   */
  const CLOCK = String.raw`([01]?\d|2[0-3]):([0-5]\d)`;
  const CLOCK_RE = new RegExp(String.raw`^(\s*)${CLOCK}(?:\s*-\s*${CLOCK})?(?:(\s*)\((\d{1,2}):([0-5]\d)\s*hrs?\))?(\s*)$`, 'i');
  const DURATION_RE = /^(\s*)\((\d{1,2}):([0-5]\d)\s*hrs?\)(\s*)$/i;
  function clock12(h, m) {
    const hour = Number(h);
    return `${hour % 12 || 12}:${m} ${hour < 12 ? 'AM' : 'PM'}`;
  }
  function shortDuration(h, m) {
    const hours = Number(h);
    const mins = Number(m);
    return [hours ? hours + 'h' : '', mins || !hours ? mins + 'm' : ''].filter(Boolean).join(' ');
  }
  function to12h(text) {
    const d = DURATION_RE.exec(text);
    if (d) return `${d[1]}(${shortDuration(d[2], d[3])})${d[4]}`;
    const c = CLOCK_RE.exec(text);
    if (!c) return null;
    const [, lead, h1, m1, h2, m2, gap, dh, dm, tail] = c;
    // A lone "10:30" could be a score or a count; only convert it with a duration.
    if (h2 === undefined && dh === undefined) return null;
    let out = lead + clock12(h1, m1);
    if (h2 !== undefined) out += ' - ' + clock12(h2, m2);
    if (dh !== undefined) out += (gap || ' ') + `(${shortDuration(dh, dm)})`;
    return out + tail;
  }

  /*
   * Academic History: TSS lists each course with Year ("2024/2025"), Session
   * ("Fall Quarter"), Acad. Level, Attempted, Earned and Grade Points, but
   * leaves term and cumulative summaries for "a future release". These turn
   * the course rows into the same numbers the old TritonLink academic history
   * showed. TSS's own Grade Points are used when present.
   */
  const SESSION_ORDER = [[/fall/i, 0], [/winter/i, 1], [/spring/i, 2], [/summer\s*session\s*(i|1)\b/i, 3],
    [/summer\s*session\s*(ii|2)\b/i, 4], [/summer/i, 5]];
  // How the TritonLink academic history wrote terms: "Fall Qtr 2025", "Sum Ses II 2025".
  const SHORT_SESSION = ['Fall Qtr', 'Winter Qtr', 'Spring Qtr', 'Sum Ses I', 'Sum Ses II', 'Summer'];
  const PASS_NO_PASS = new Set(['P', 'NP', 'S', 'U']);
  const PASSING = /^([ABCD][+-]?|P|S)$/;

  function toNumber(v) {
    const n = parseFloat(String(v ?? '').replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  /** "Fall Quarter" + "2024/2025" -> { label: "Fall Quarter 2024", order } (Fall takes the first year). */
  function termOf(session, year) {
    const s = String(session || '').trim();
    const ys = String(year || '').match(/(\d{4})(?:\s*[/-]\s*(\d{2,4}))?/);
    const first = ys ? Number(ys[1]) : 0;
    const idx = (SESSION_ORDER.find(([re]) => re.test(s)) || [null, 6])[1];
    const calYear = ys ? (idx === 0 ? first : first + 1) : null;
    const short = SHORT_SESSION[idx] || s || 'Term';
    return {
      label: [s || 'Term', calYear].filter(Boolean).join(' '),
      short: [short, calYear].filter(Boolean).join(' '),
      order: first * 10 + idx
    };
  }

  /** Newest term first; inside a term by subject, then course number ("6R" before "30"). */
  function compareCourses(a, b) {
    const ta = termOf(a.session, a.year).order;
    const tb = termOf(b.session, b.year).order;
    if (ta !== tb) return tb - ta;
    const ca = splitCourse(a.code);
    const cb = splitCourse(b.code);
    return ca.subject.localeCompare(cb.subject) || ca.number.localeCompare(cb.number, undefined, { numeric: true });
  }

  /** "CAT-001" -> { subject: "CAT", number: "1" }; "POLI-011D" -> "11D". */
  function splitCourse(code) {
    const m = String(code || '').trim().match(/^([A-Za-z]{2,5})[\s-]*0*(\d+[A-Za-z]{0,3})$/);
    return m ? { subject: m[1].toUpperCase(), number: m[2].toUpperCase() } : { subject: String(code || '').trim(), number: '' };
  }

  function bucket() {
    return { attempted: 0, passed: 0, gpaUnits: 0, points: 0, gpa: null };
  }
  function finish(b) {
    const r = (n) => Math.round(n * 100) / 100;
    b.attempted = r(b.attempted);
    b.passed = r(b.passed);
    b.gpaUnits = r(b.gpaUnits);
    b.points = r(b.points);
    b.gpa = gpaOf(b.points, b.gpaUnits);
    return b;
  }

  /**
   * courses: [{ code, title, grade, year, session, level, attempted, earned, units, points }]
   * -> { terms: [{ label, order, courses, ...totals }], letter, pnp, total, upperPassed, inProgress }
   * Letter grades (A+ to F) count toward GPA; P/NP/S/U only toward units; a
   * course with no grade yet (or W, I, IP) counts toward neither.
   */
  function summarizeHistory(courses) {
    const letter = bucket();
    const pnp = bucket();
    const total = bucket();
    const terms = new Map();
    let upperPassed = 0;
    let inProgress = 0;
    for (const c of courses) {
      const grade = String(c.grade || '').trim().toUpperCase();
      const attempted = toNumber(c.attempted) ?? toNumber(c.units) ?? 0;
      // The computer layout has Units but no Attempted, Earned or Acad. Level: a passing grade earns the units,
      // and course numbers 100 to 199 are upper division.
      const earned = toNumber(c.earned) ?? (toNumber(c.units) !== null && PASSING.test(grade) ? attempted : 0);
      const number = parseInt(splitCourse(c.code).number, 10);
      const upper = c.level ? /upper/i.test(c.level) : number >= 100 && number < 200;
      const t = termOf(c.session, c.year);
      if (!terms.has(t.label)) terms.set(t.label, { label: t.label, short: t.short, order: t.order, courses: [], ...bucket() });
      const term = terms.get(t.label);
      let points = null;
      if (grade in GRADE_POINTS) {
        points = toNumber(c.points) ?? GRADE_POINTS[grade] * attempted;
        for (const b of [letter, total, term]) {
          b.attempted += attempted;
          b.gpaUnits += attempted;
          b.points += points;
        }
      } else if (PASS_NO_PASS.has(grade)) {
        points = 0;
        for (const b of [pnp, total, term]) b.attempted += attempted;
      } else if (grade !== 'W') { // withdrawn: no grade is coming
        inProgress += 1;
      }
      if (grade && earned) {
        for (const b of [grade in GRADE_POINTS ? letter : PASS_NO_PASS.has(grade) ? pnp : null, total, term]) if (b) b.passed += earned;
        if (upper) upperPassed += earned;
      }
      term.courses.push({ ...c, ...splitCourse(c.code), grade, attempted, earned, points });
    }
    // Classes taken again after a D or F (an NP never counts toward the GPA). UCSD leaves the first grade out of the GPA (for up to 16 units,
    // with exceptions TSS does not show here), which these totals do not do: history.js says so.
    const when = (c) => termOf(c.session, c.year).order;
    const repeated = [...new Set(courses.filter((c) => /^(D[+-]?|F)$/i.test(String(c.grade || '').trim()) &&
      courses.some((o) => o.code === c.code && !/^W$/i.test(String(o.grade || '').trim()) && when(o) > when(c))).map((c) => c.code))];
    // Newest term first, courses in each term by subject and number, as TritonLink listed them.
    const list = [...terms.values()].sort((a, b) => b.order - a.order).map(finish);
    for (const t of list) t.courses.sort(compareCourses);
    return { terms: list, letter: finish(letter), pnp: finish(pnp), total: finish(total), upperPassed: Math.round(upperPassed * 100) / 100, inProgress, repeated };
  }

  // Exam credit is P/NP; a class at another college has a letter grade.
  const EXAM_CREDIT = /advanced placement|\bAP\b|baccalaureate|\bIB\b|a[- ]levels?\b|\bexams?\b|\bCLEP\b/i;

  /**
   * The same summary with units earned elsewhere ([{ school, credits }]) counted
   * the way TritonLink's academic history did: part of the units passed, exam
   * credit under P/NP and other colleges under Letter, and of the total. Units
   * attempted ("UC-Crdts Attm") and the GPA are UC only.
   */
  function addTransfer(summary, external) {
    const out = { ...summary, letter: { ...summary.letter }, pnp: { ...summary.pnp }, total: { ...summary.total } };
    for (const e of external || []) {
      const n = parseFloat(e.credits) || 0;
      if (n <= 0) continue;
      for (const b of [EXAM_CREDIT.test(e.school) ? out.pnp : out.letter, out.total]) b.passed = Math.round((b.passed + n) * 100) / 100;
    }
    return out;
  }

  /** UC San Diego cuts a GPA off after three decimals: 3.6666 is 3.666. */
  function gpaOf(points, units) {
    return units ? Math.floor((points / units) * 1000 + 1e-6) / 1000 : null;
  }

  /** GPA after adding what-if courses ([{ units, grade }]) to a summary's letter-grade totals. */
  function whatIfGpa(summary, extra) {
    let points = summary.letter.points;
    let units = summary.letter.gpaUnits;
    for (const e of extra) {
      const g = String(e.grade || '').toUpperCase();
      const u = toNumber(e.units) || 0;
      if (g in GRADE_POINTS && u > 0) {
        points += GRADE_POINTS[g] * u;
        units += u;
      }
    }
    return gpaOf(points, units);
  }

  /*
   * My Timetable is a UI5 calendar. main-world.js hands TS+ its appointments
   * ({ start, end } in ms, title, text, description, and the plain values of
   * the data behind each one). These turn any week of them into weekly
   * meetings per course. Exams, all-day entries and entries with no course are
   * left out.
   */
  const JS_DAYS = ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'];
  const TYPE_WORDS = { LECTURE: 'LE', DISCUSSION: 'DI', LAB: 'LA', LABORATORY: 'LA', SEMINAR: 'SE', STUDIO: 'ST', TUTORIAL: 'TU' };
  const APPT_EXAM_RE = /\b(final|midterm|exam|FI|MI)\b/i;
  const APPT_TYPE_RE = /\b(LE|DI|LA|SE|ST|LECTURE|DISCUSSION|LAB|LABORATORY|SEMINAR|STUDIO|TUTORIAL)\b/i;
  // My Timetable names an entry "COMM-080-PR (001-001)": course, meeting type, section.
  const SECTION_TITLE_RE = /^[A-Z]{2,5}[ -]?\d{1,3}[A-Z]{0,2}-([A-Z]{2})\b/;
  const ROOM_RE = /\b([A-Z]{2,6})\s+(\d{1,4}[A-Z]?)\b/g;

  function plainValues(data, keyRe) {
    if (!data || typeof data !== 'object') return [];
    return Object.entries(data).filter(([k, v]) => (!keyRe || keyRe.test(k)) && (typeof v === 'string' || typeof v === 'number') && String(v).trim())
      .map(([, v]) => String(v).trim());
  }

  function apptTitle(texts, code) {
    for (const t of texts) {
      for (const part of t.split(/\s+[·|;,–-]\s+|\n/)) {
        const cleaned = part.replace(/^[A-Z]{2,5}[ -]?\d{1,3}[A-Z]{0,2}\s*[-:–]?\s*/, '').trim();
        if (cleaned.length >= 4 && /[a-z]/.test(cleaned) && !APPT_TYPE_RE.test(cleaned.replace(/\s.*/, '')) && !findTimeRanges(cleaned).length && findCourseCode(cleaned) !== code) {
          return cleaned.slice(0, 70);
        }
      }
    }
    return '';
  }

  function apptLocation(a, code) {
    const d = a.data;
    const building = plainValues(d, /^(building|bldg)/i)[0];
    const room = plainValues(d, /^room/i)[0];
    if (building && room && !room.includes(building)) return `${building} ${room}`;
    const direct = plainValues(d, /room|location|venue|facility|place/i)[0] || a.location;
    if (direct) return String(direct).slice(0, 40);
    // Otherwise a "CENTR 115" style pair in the text that is not the course code.
    for (const t of [a.text, a.description, a.title]) {
      if (!t) continue;
      ROOM_RE.lastIndex = 0;
      let m;
      while ((m = ROOM_RE.exec(t))) {
        const c = `${m[1]} ${parseInt(m[2], 10)}${m[2].replace(/^\d+/, '')}`;
        if (c !== code && !TYPE_WORDS[m[1]] && !/^(LE|DI|LA|SE|ST|TU|AM|PM)$/.test(m[1])) return `${m[1]} ${m[2]}`;
      }
    }
    return '';
  }

  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  /** The Monday of the week a date falls in, as YYYY-MM-DD. */
  function weekOf(d) {
    const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
    return isoDay(m);
  }
  const TERM_GAP_DAYS = 21; // two empty weeks or more between class weeks: a break between quarters
  const FINAL_MINUTES = [179, 180]; // UCSD finals are 3-hour slots: 8:00-10:59, 11:30-2:29, 3:00-5:59, 7:00-9:59

  /**
   * Weekly classes from the UI5 calendar entries of My Timetable.
   * - Finals and midterms are left out: by their name, or by their length
   *   (a 2:59 block), or because they happen only once in a quarter.
   * - TSS can hold more than one quarter at a time. Only one is used: the
   *   one under way on `today`, else the next one, else the latest.
   * Returns { courses: [{ code, title, meetings: [{ type, days, start, end, location }] }], first, last }.
   */
  function classesFromAppointments(appts, today = new Date()) {
    const items = appointmentItems(appts);
    const terms = splitTerms(items);
    const now = weekOf(today);
    const lastWeek = (t) => t[t.length - 1];
    const plusDays = (iso, n) => isoDay(new Date(Date.parse(`${iso}T12:00:00`) + n * 864e5));
    const term = terms.find((t) => t[0] <= now && now <= plusDays(lastWeek(t), 7)) ||
      terms.find((t) => t[0] > now) || terms[terms.length - 1] || [];
    return termClasses(items, term);
  }

  /** The same for every quarter in the entries: [{ q, courses, first, last }], oldest first. */
  function quartersFromAppointments(appts) {
    const items = appointmentItems(appts);
    const weeks = new Map(); // quarter -> its weeks
    for (const t of splitTerms(items)) {
      const q = quarterOf(new Date(`${t[Math.floor((t.length - 1) / 2)]}T12:00:00`));
      weeks.set(q, [...(weeks.get(q) || []), ...t]);
    }
    return [...weeks].map(([q, t]) => ({ q, ...termClasses(items, t) })).filter((x) => x.courses.length).sort((a, b) => a.q.localeCompare(b.q));
  }

  /*
   * Quarters as sortable keys: "2027-1" Winter, "2027-2" Spring, "2027-3" Summer, "2027-4" Fall.
   */
  const QUARTERS = ['', 'Winter', 'Spring', 'Summer', 'Fall'];

  /** The quarter a day of classes falls in. */
  function quarterOf(d) {
    const md = (d.getMonth() + 1) * 100 + d.getDate();
    return `${d.getFullYear()}-${md < 326 ? 1 : md < 615 ? 2 : md < 915 ? 3 : 4}`;
  }

  /** The quarter to plan for on a day: the one going on, or the next one once its classes are over. */
  function planningQuarter(d) {
    const md = (d.getMonth() + 1) * 100 + d.getDate();
    const y = d.getFullYear();
    return md > 1212 ? `${y + 1}-1` : `${y}-${md <= 320 ? 1 : md <= 612 ? 2 : md <= 905 ? 3 : 4}`;
  }

  /**
   * The quarter to look for classes in: the one your pass is for, open or coming up. Without pass times, the one
   * whose schedule UCSD put out last (its enrollment calendars: Winter November 5, Spring February 6, Fall about May 20).
   */
  function browseQuarter(d, passes) {
    const now = d.getTime();
    const known = (passes || []).filter((p) => p.opens && p.closes && now <= p.closes && quarterFromTerm(p.term));
    const open = known.filter((p) => p.opens <= now).sort((a, b) => b.opens - a.opens)[0];
    const next = known.filter((p) => p.opens > now).sort((a, b) => a.opens - b.opens)[0];
    if (open || next) return quarterFromTerm((open || next).term);
    const md = (d.getMonth() + 1) * 100 + d.getDate();
    const y = d.getFullYear();
    return md >= 1105 ? `${y + 1}-1` : `${y}-${md < 206 ? 1 : md < 520 ? 2 : 4}`;
  }

  /** A quarter as TSS's two fields have it: "2027-1" -> { year: "2026/2027", session: "Winter" }. */
  function termFields(q) {
    const [y, n] = String(q).split('-').map(Number);
    if (!y || !QUARTERS[n]) return null;
    const from = n === 4 ? y : y - 1;
    return { year: `${from}/${from + 1}`, session: QUARTERS[n] };
  }

  function nextQuarter(q) {
    const [y, n] = q.split('-').map(Number);
    return n === 4 ? `${y + 1}-1` : `${y}-${n + 1}`;
  }

  /** "Winter 2027" for "2027-1". */
  function quarterLabel(q) {
    const [y, n] = String(q).split('-');
    return `${QUARTERS[n] || ''} ${y}`.trim();
  }

  /** The key for TSS's "Winter Quarter 2026/2027" or "2026/2027 Winter Quarter", or ''. */
  function quarterFromTerm(term) {
    const n = QUARTERS.findIndex((x) => x && new RegExp(x, 'i').test(term));
    const m = /(\d{4})(\s*\/\s*(\d{4}|\d{2}))?/.exec(term);
    if (n < 1 || !m) return '';
    return `${Number(m[1]) + (m[2] && n !== 4 ? 1 : 0)}-${n}`;
  }

  /** The class meetings among UI5 calendar entries, one per entry. */
  function appointmentItems(appts) {
    const items = [];
    for (const a of appts || []) {
      const s = new Date(a.start);
      const e = new Date(a.end);
      if (isNaN(s) || isNaN(e) || e <= s || e - s >= 10 * 3600e3 || s.toDateString() !== e.toDateString()) continue;
      const courseish = plainValues(a.data, /module|course|subject|code|short|class|title|name/i);
      const others = plainValues(a.data).filter((v) => !courseish.includes(v));
      const texts = [a.title, ...courseish, a.text, a.description, ...others].filter(Boolean).map(String);
      if (texts.some((t) => APPT_EXAM_RE.test(t))) continue;
      const start = s.getHours() * 60 + s.getMinutes();
      const end = e.getHours() * 60 + e.getMinutes();
      if (FINAL_MINUTES.includes(end - start)) continue;
      const code = texts.map(findCourseCode).find(Boolean) || '';
      const title = apptTitle(texts, code);
      const key = code || title;
      if (!key) continue;
      const typed = String(a.title || '').match(SECTION_TITLE_RE) ||
        [...plainValues(a.data, /type|category|kind|format/i), a.text || '', a.description || '', a.title || ''].map((t) => String(t).match(APPT_TYPE_RE)).find(Boolean);
      const word = typed ? typed[1].toUpperCase() : '';
      const type = TYPE_WORDS[word] || word.slice(0, 2);
      const location = apptLocation(a, code);
      items.push({ key, code, title, type, start, end, location, day: JS_DAYS[s.getDay()], iso: isoDay(s), week: weekOf(s) });
    }

    return items;
  }

  /** The weeks with classes, split into quarters at the breaks. */
  function splitTerms(items) {
    const weeks = [...new Set(items.map((i) => i.week))].sort();
    const terms = [];
    for (const w of weeks) {
      const t = terms[terms.length - 1];
      if (t && (Date.parse(w) - Date.parse(t[t.length - 1])) / 864e5 < TERM_GAP_DAYS) t.push(w);
      else terms.push([w]);
    }
    return terms;
  }

  /** The weekly meetings per course in one quarter's weeks. */
  function termClasses(items, term) {
    const inTerm = new Set(term);
    let kept = items.filter((i) => inTerm.has(i.week));

    // With a few weeks to go on, a time that comes up in only one week is a one-off (an exam, a review session).
    const slot = (i) => [i.key, i.type, i.start, i.end, i.location, i.day].join('|');
    if (term.length >= 3) {
      const seenIn = new Map();
      for (const i of kept) seenIn.set(slot(i), (seenIn.get(slot(i)) || new Set()).add(i.week));
      kept = kept.filter((i) => seenIn.get(slot(i)).size >= 2);
    }

    const courses = new Map();
    let first = null;
    let last = null;
    for (const i of kept) {
      if (!courses.has(i.key)) courses.set(i.key, { code: i.code, title: i.title, meetings: [] });
      const c = courses.get(i.key);
      if (!c.title && i.title) c.title = i.title;
      let m = c.meetings.find((x) => x.type === i.type && x.start === i.start && x.end === i.end && x.location === i.location);
      if (!m) c.meetings.push((m = { type: i.type, days: [], start: i.start, end: i.end, location: i.location }));
      if (!m.days.includes(i.day)) m.days.push(i.day);
      if (!first || i.iso < first) first = i.iso;
      if (!last || i.iso > last) last = i.iso;
    }
    const list = [...courses.values()];
    for (const c of list) {
      for (const m of c.meetings) m.days.sort((x, y) => DAY_ORDER.indexOf(x) - DAY_ORDER.indexOf(y));
      c.meetings.sort((x, y) => DAY_ORDER.indexOf(x.days[0]) - DAY_ORDER.indexOf(y.days[0]) || x.start - y.start);
    }
    list.sort((x, y) => (x.code || x.title).localeCompare(y.code || y.title));
    return { courses: list, first, last };
  }

  /*
   * Schedule of Classes: a section's "Event Schedule" is one run of text, e.g.
   * "Tu, Th 08:00 am - 09:20 am In Person @ Center Hall Room 119 Final
   * Examination 03/18/2027 08:00 am - 10:59 am In Person @ ...". This splits it
   * into meetings and exams. Returns null when any part is not understood, so
   * the page keeps TSS's own text.
   */
  const SOC_DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|M|W|F)';
  const SOC_EXAM = '(?:Final Exam(?:ination)?|Midterm(?: Exam(?:ination)?)?|Final|Midterm)';
  const SOC_TIME = '(\\d{1,2}):(\\d{2})\\s*([ap])\\.?m\\.?';
  const SOC_SPLIT = new RegExp(`(?<!,)\\s+(?=${SOC_EXAM}\\b)|(?<!,)\\s+(?=${SOC_DAY}(?:\\s*,\\s*${SOC_DAY})*\\s+\\d{1,2}:\\d{2})`, 'gi');
  const SOC_MEET = new RegExp(`^(${SOC_DAY}(?:\\s*,\\s*${SOC_DAY})*)\\s+${SOC_TIME}\\s*-\\s*${SOC_TIME}\\s*(.*)$`, 'i');
  const SOC_EXAM_RE = new RegExp(`^(${SOC_EXAM})\\s+(?:(\\d{1,2})/(\\d{1,2})/(\\d{4})\\s+)?${SOC_TIME}\\s*-\\s*${SOC_TIME}\\s*(.*)$`, 'i');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function socRange(h1, m1, a1, h2, m2, a2) {
    const ap = (a) => (a.toLowerCase() === 'a' ? 'AM' : 'PM');
    const t = (h, m) => `${parseInt(h, 10)}:${m}`;
    return ap(a1) === ap(a2) ? `${t(h1, m1)}–${t(h2, m2)} ${ap(a2)}` : `${t(h1, m1)} ${ap(a1)}–${t(h2, m2)} ${ap(a2)}`;
  }

  function socPlace(rest) {
    const m = String(rest || '').trim().match(/^(In Person|Online|Remote|Hybrid|Synchronous|Asynchronous)?\s*(?:@\s*(.*))?$/i);
    if (!m) return null;
    const mode = m[1] || '';
    const where = (m[2] || '').trim();
    if (/^in person$/i.test(mode)) return where || 'In person';
    return [mode, where].filter(Boolean).join(' · ');
  }

  function formatEventSchedule(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    const out = [];
    for (const seg of clean.split(SOC_SPLIT)) {
      let m = seg.match(SOC_MEET);
      if (m) {
        const place = socPlace(m[8]);
        if (place === null) return null;
        out.push({ kind: 'meet', label: m[1].split(/\s*,\s*/).join(' '), time: socRange(m[2], m[3], m[4], m[5], m[6], m[7]), place });
        continue;
      }
      m = seg.match(SOC_EXAM_RE);
      if (m) {
        const place = socPlace(m[11]);
        if (place === null) return null;
        let day = '';
        if (m[4]) {
          const d = new Date(Number(m[4]), Number(m[2]) - 1, Number(m[3]));
          day = `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
        }
        out.push({ kind: 'exam', label: /^mid/i.test(m[1]) ? 'Midterm' : 'Final', day, time: socRange(m[5], m[6], m[7], m[8], m[9], m[10]), place });
        continue;
      }
      return null;
    }
    return out;
  }

  /*
   * RateMyProfessors: picks the teacher that matches a name from TSS among
   * search results. The last name has to match, and so does the first name:
   * the same name, one a short form of the other ("Rob", "Robert"), the TSS
   * middle name, or an initial on RateMyProfessors ("A. Edwards"). Two different
   * first names that only share a letter ("Arthur", "Anthony") do not match.
   * Ties go to the one with more ratings.
   */
  function nameTokens(name, keepInitials) {
    let n = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const comma = n.match(/^([^,]+),\s*(.+)$/);
    if (comma) n = `${comma[2]} ${comma[1]}`; // "Last, First" -> "First Last"
    return n.toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/)
      .filter((t) => t && (keepInitials || !/^[a-z]$/.test(t)) && !/^(dr|prof|professor|jr|sr|ii|iii|phd)$/.test(t));
  }

  /** "Debora L. Villalvazo" -> "Debora Villalvazo"; "" for Staff or TBA. */
  function professorQuery(name) {
    const t = nameTokens(name);
    if (!t.length || /^(staff|tba|tbd|instructor|faculty)$/.test(t.join(' '))) return '';
    return t.length > 1 ? `${t[0]} ${t[t.length - 1]}` : t[0];
  }

  function pickProfessor(name, candidates) {
    const all = nameTokens(name, true);
    if (all.length < 2) return null;
    const first = all[0];
    if (first.length === 1) return null; // a lone initial on the TSS side is not enough
    const last = all[all.length - 1];
    const middles = all.slice(1, -1).filter((m) => m.length > 1);
    const lasts = new Set([last, all.slice(1).join(' '), all.slice(1).join('-'), nameTokens(all.slice(1).join(' ')).join(' ')]);
    let best = null;
    let bestScore = -1;
    for (const c of candidates || []) {
      const cl = nameTokens(c.lastName).join(' ');
      const cf = nameTokens(c.firstName, true)[0] || '';
      const lastOk = lasts.has(cl) || cl.split(/[\s-]/).includes(last);
      if (!lastOk || !cf) continue;
      let score;
      if (cf === first) score = 4;
      else if (cf.length > 1 && first.length > 1 && (cf.startsWith(first) || first.startsWith(cf)) ) score = 3;
      else if (middles.includes(cf)) score = 2;
      else if (cf.length === 1 && cf === first[0]) score = 1; // "J. Quill" on RateMyProfessors
      else continue;
      const tie = (c.numRatings || 0) / 1e6;
      if (score + tie > bestScore) {
        best = c;
        bestScore = score + tie;
      }
    }
    return best;
  }

  const TYPE_NAMES = { LE: 'Lecture', DI: 'Discussion', LA: 'Lab', SE: 'Seminar', ST: 'Studio', TU: 'Tutorial', PR: 'Practicum', IN: 'Independent study', FI: 'Final exam', MI: 'Midterm', RE: 'Review session', CO: 'Conference', IT: 'Internship', FW: 'Fieldwork', OT: 'Other' };

  /**
   * Everything on My Timetable for one week, by day, for a list a phone can read.
   * TSS's entries are named like "POLI-145C-LE (001-000)" (course, meeting type,
   * section), holidays are whole days named "Christmas Eve", and a final is a
   * class's name on a 2:59 block (or one that says final, midterm or exam).
   * `monday` is the week's Monday as YYYY-MM-DD.
   * Returns [{ iso, items: [{ kind: 'class'|'final'|'holiday'|'event', allDay, start, end, code, type, typeName, section, title }] }]
   * for Monday to Sunday, each day sorted (whole-day items first).
   */
  function timetableWeek(appts, monday) {
    const [y, mo, d] = monday.split('-').map(Number);
    const days = [];
    for (let i = 0; i < 7; i++) days.push({ iso: isoDay(new Date(y, mo - 1, d + i)), items: [] });
    const byIso = new Map(days.map((x) => [x.iso, x]));
    const seen = new Set();
    for (const a of appts || []) {
      const s = new Date(a.start);
      const e = new Date(a.end);
      if (isNaN(s) || isNaN(e)) continue;
      const title = String(a.title || '').replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const midnight = (t) => t.getHours() === 0 && t.getMinutes() === 0;
      const allDay = midnight(s) && (e <= s || midnight(e));
      // A whole-day entry covers each day up to the midnight it ends on.
      const dates = [];
      if (allDay && e - s > 864e5) {
        for (let t = new Date(s); t < e && dates.length < 31; t = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1)) dates.push(isoDay(t));
      } else {
        dates.push(isoDay(s));
      }
      const courseish = plainValues(a.data, /module|course|subject|code|short|class|title|name/i);
      const code = [title, ...courseish, a.text].filter(Boolean).map((t) => findCourseCode(String(t))).find(Boolean) || '';
      const typed = title.match(SECTION_TITLE_RE) ||
        [...plainValues(a.data, /type|category|kind|format/i), a.text || ''].map((t) => String(t).match(APPT_TYPE_RE)).find(Boolean);
      const word = typed ? typed[1].toUpperCase() : '';
      const type = TYPE_WORDS[word] || word.slice(0, 2);
      // A name other than the code, when TSS gives one ("Calculus III").
      const name = code && !findCourseCode(title) ? title : '';
      const section = (title.match(/\((\d{3}-\d{3})\)/) || [])[1] || '';
      const start = s.getHours() * 60 + s.getMinutes();
      const end = allDay ? 24 * 60 : Math.max(start, e.toDateString() === s.toDateString() ? e.getHours() * 60 + e.getMinutes() : 24 * 60);
      const named = title.replace(SECTION_TITLE_RE, '').replace(/\(\d{3}-\d{3}\)/, '');
      const exam = /^(FI|MI)$/.test(type) || APPT_EXAM_RE.test(named) || APPT_EXAM_RE.test(String(a.text || ''));
      const kind = !code ? (allDay ? 'holiday' : 'event') : exam || (!allDay && FINAL_MINUTES.includes(end - start)) ? 'final' : 'class';
      const typeName = kind === 'final' ? (type === 'MI' ? 'Midterm' : 'Final exam') : TYPE_NAMES[type] || type;
      for (const iso of dates) {
        const day = byIso.get(iso);
        if (!day) continue;
        const key = `${iso}|${title}|${start}|${end}`;
        if (seen.has(key)) continue; // TSS can list the same entry twice
        seen.add(key);
        day.items.push({ kind, allDay, start, end, code, type, typeName, section, title: code ? name : title });
      }
    }
    for (const day of days) day.items.sort((a, b) => (b.allDay - a.allDay) || a.start - b.start || a.end - b.end);
    return days;
  }

  /** The Monday (YYYY-MM-DD) of the first week after `monday` that has a class or final, or ''. */
  function nextClassWeek(appts, monday) {
    let best = '';
    for (const a of appts || []) {
      const s = new Date(a.start);
      if (isNaN(s) || !findCourseCode(String(a.title || ''))) continue;
      const w = weekOf(s);
      if (w > monday && (!best || w < best)) best = w;
    }
    return best;
  }

  const api = {
    summarizeHistory, addTransfer, whatIfGpa, termOf, splitCourse, compareCourses, classesFromAppointments, quartersFromAppointments,
    quarterOf, planningQuarter, browseQuarter, termFields, nextQuarter, quarterLabel, quarterFromTerm,
    formatEventSchedule, professorQuery, pickProfessor,
    to12h,
    routeKey, timetableWeek, nextClassWeek, weekOf, isoDay, TYPE_NAMES,
    normalizeCourseCode, findCourseCode, parseDays, parseTime, findTimeRanges, extractMeetings,
    formatMinutes, findConflicts, GRADE_POINTS, NON_GPA_GRADES, isGrade, computeGpa, buildIcs,
    pacificClock, maintenanceState, DAY_ORDER, pacificTime, termKey, passFor, enrollAnswer, answerLost
  };
  root.TSSPlusParse = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
