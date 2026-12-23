/*
 * Class planner: the WebReg-style calendar TSS launched without. It lives in
 * My Timetable, as a "Class planner | Timetable" switch above TSS's own
 * calendar, and the home page's Upcoming Classes card gets a "Class planner"
 * button that goes there. No floating panel.
 *  - fills itself in: whenever My Timetable is open, TS+ reads its entries
 *    through UI5 (main-world.js) and keeps your classes up to date; My Courses
 *    adds titles and lists enrolled courses whose times it has not seen yet
 *  - courses you are only thinking about can be added by hand
 *  - one quarter at a time, picked from a menu; it opens on the quarter going on, or
 *    the next one between quarters (TSS's timetable covers several at once)
 *  - overlapping meetings are flagged as conflicts
 *  - export to .ics for Google Calendar, Apple Calendar or Outlook
 * Everything stays in the browser's extension storage.
 */
(function () {
  const KEY = 'planner';
  const COLORS = ['#00629b', '#c69214', '#6e963b', '#a1303b', '#5b4b9a', '#00808a', '#d46a1f', '#3d5a80', '#8a4f7d', '#4b7f52'];
  const CALENDAR = '.sapMSinglePC, .sapMPlanCal, .sapUiCalendarApp';
  const TIMETABLE_HASH = '#ZTimetable-display';
  // A meeting's days add up across readings this close together (a Monday holiday does not drop Monday);
  // a class or meeting missing from a reading stays only if it was seen within the week before.
  const MERGE_DAYS = 14;
  const KEEP_DAYS = 7;
  const DATA_VERSION = 3; // 2: one quarter, finals left out; 3: every course says its quarter (c.q)
  const DAY_NAMES = { M: 'Mondays', Tu: 'Tuesdays', W: 'Wednesdays', Th: 'Thursdays', F: 'Fridays', Sa: 'Saturdays', Su: 'Sundays' };
  const TAB_KEY = 'plannerTab';
  const TT_KEY = 'timetableView'; // 'list' (TS+'s readable week on phones) or 'grid' (TSS's own)
  const HIDE = 'planner'; // reason TSS's calendar is hidden while the planner shows
  // Extra styles for the planner inside the page (it shares the panel styles).
  const INPAGE_CSS = `
:host { display: block; }
.inpage { padding: 12px 16px 16px; background: var(--tssp-card, var(--bg)); color: var(--fg); }
.seg { display: flex; gap: 0; margin: 0 0 12px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.seg button { flex: 1; border: 0; background: var(--bg); color: var(--fg); padding: 10px 8px; min-height: 44px; font-weight: 600; cursor: pointer; }
.seg button + button { border-left: 1px solid var(--line); }
.seg button.on { background: var(--navy); color: #fff; box-shadow: inset 0 -3px 0 var(--gold); }
.inpage-body > .section:first-child { margin-top: 0; }
.inpage .plan .section { margin-top: 0; }
.plan-q { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 13px; color: var(--fg-2); }
.plan-q select { flex: 1; min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: var(--bg); color: var(--fg); font: inherit; font-size: 15px; font-weight: 700; }
@media (min-width: 900px) {
  .inpage .plan .plan-q { margin: 0; }
  /* On computers: the week on the left, everything else beside it. */
  .plan { display: grid; grid-template-columns: minmax(0, 1fr) 320px; grid-template-rows: repeat(7, auto) 1fr; gap: 12px 16px; align-items: start; }
  .plan > * { grid-column: 2; min-width: 0; }
  .plan > .plan-cal { grid-column: 1; grid-row: 1 / span 8; }
  .plan .course { flex-wrap: wrap; }
}
.tt-nav { display: flex; align-items: center; gap: 6px; margin: 0 0 10px; }
.tt-nav .btn { min-width: 44px; min-height: 40px; font-size: 18px; line-height: 1; }
.tt-nav .btn.today { font-size: 14px; }
.tt-range { flex: 1; text-align: center; font-weight: 700; font-size: 15px; }
.tt-range small { display: block; font-weight: 400; font-size: 12px; color: var(--fg-2); }
.tt-day { padding: 10px 0 4px; border-top: 1px solid var(--line); }
.tt-day:first-of-type { border-top: 0; padding-top: 2px; }
.tt-day-head { display: flex; align-items: baseline; gap: 8px; font-weight: 700; margin: 0 0 6px; }
.tt-day.today .tt-day-head { color: var(--accent); }
.tt-day-head .badge { font-weight: 600; }
.tt-free { color: var(--fg-2); font-size: 13px; margin: -2px 0 4px; }
.tt-item { display: flex; gap: 10px; align-items: stretch; padding: 8px 10px; margin: 0 0 6px; border-radius: 10px; background: var(--bg-2); border-left: 4px solid var(--accent); }
.tt-time { flex: 0 0 58px; font-variant-numeric: tabular-nums; font-size: 13px; line-height: 1.35; }
.tt-time span { display: block; color: var(--fg-2); }
.tt-what { flex: 1; min-width: 0; }
.tt-what b { font-size: 15px; }
.tt-what .sub { color: var(--fg-2); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tt-item.final { border-left-color: var(--danger); }
.tt-item.final .tag { color: var(--danger); font-weight: 700; }
.tt-item.holiday { background: transparent; border: 1px dashed var(--line); border-left: 4px solid var(--gold); padding: 6px 10px; }
.tt-empty { padding: 14px; text-align: center; color: var(--fg-2); background: var(--bg-2); border-radius: 10px; margin: 0 0 8px; }
.tt-empty .btn { margin-top: 8px; }
.tt-switch { display: flex; justify-content: center; margin: 8px 0 0; }
.tt-switch .btn { font-size: 13px; }
`;

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  /** Asks main-world.js for the UI5 calendar entries on the page; null when UI5 is not there. */
  function readEntries() {
    let got = null;
    const on = (e) => {
      got = typeof e.detail === 'string' ? e.detail : null;
    };
    document.addEventListener('tssplus:classes', on);
    try {
      document.dispatchEvent(new CustomEvent('tssplus:read-classes'));
    } finally {
      document.removeEventListener('tssplus:classes', on);
    }
    try {
      return got ? JSON.parse(got) : null;
    } catch (_) {
      return null;
    }
  }

  /**
   * My Courses (ZUSModule-display): one list item per course with its title,
   * units, "POLI-104U (P-001-001)", "Winter Quarter 2026/2027" and a status
   * such as "Enrolled" or "Completed with Success". Structure from a snapshot
   * of the real page.
   */
  function readMyCourses(doc) {
    const P = globalThis.TSSPlusParse;
    const out = new Map();
    for (const li of doc.querySelectorAll('li.sapMObjLItem')) {
      if (li.closest('#tssplus-root, .sapOvpBaseCard')) continue;
      const title = text(li.querySelector('.sapMObjLTitle'));
      const attrs = [...li.querySelectorAll('.sapMObjectAttributeDiv')].map(text);
      const term = attrs.find((a) => /(fall|winter|spring|summer)[^\d]*\d{4}/i.test(a));
      const codeAttr = attrs.find((a) => P.findCourseCode(a));
      if (!title || !term || !codeAttr) continue;
      const code = P.findCourseCode(codeAttr);
      const section = (codeAttr.match(/\(([^)]+)\)/) || [])[1] || '';
      const entry = { code, title, term, status: text(li.querySelector('.sapMObjStatusText')), units: text(li.querySelector('.sapMObjectNumberText')), section };
      const k = `${code}|${term}`;
      if (!out.has(k) || (!out.get(k).section && section)) out.set(k, entry);
    }
    return [...out.values()];
  }

  /**
   * The home page's Enrolled Courses card: "Example Studies", "ABC-125",
   * "2026/2027 Winter Quarter", under a count such as "3 Of 3". `whole` when the
   * card shows them all.
   */
  function readHomeCourses(doc) {
    const P = globalThis.TSSPlusParse;
    for (const card of doc.querySelectorAll('.sapOvpBaseCard')) {
      const rows = [...card.querySelectorAll('li.sapMObjLItem')];
      const list = rows.map((li) => {
        const attrs = [...li.querySelectorAll('.sapMObjectAttributeDiv')].map(text);
        return {
          code: attrs.map(P.findCourseCode).find(Boolean) || '',
          title: text(li.querySelector('.sapMObjLTitle')),
          term: attrs.find((a) => P.quarterFromTerm(a)) || '',
          units: text(li.querySelector('.sapMObjectNumberText'))
        };
      }).filter((e) => e.code && e.term);
      if (!list.length) continue;
      const count = /(\d+)\s*of\s*(\d+)/i.exec(text(card.querySelector('.ovpHeaderContainer')));
      return { list, whole: Boolean(count) && count[1] === count[2] && Number(count[2]) === rows.length && list.length === rows.length };
    }
    return null;
  }

  function termOrder(term) {
    const P = globalThis.TSSPlusParse;
    const year = (term.match(/\d{4}(\s*\/\s*\d{2,4})?/) || [''])[0];
    return P.termOf(term.replace(/\s*\d{4}.*$/, ''), year);
  }

  function daysApart(a, b) {
    return Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  }

  function sameMeeting(a, b) {
    return a.type === b.type && a.start === b.start && a.end === b.end && a.location === b.location;
  }

  /** Brings what an older TS+ saved up to date: its one quarter becomes the quarter it was read from. */
  function upgrade(data) {
    data.courses = data.courses || [];
    if (data.v === DATA_VERSION) return data;
    const P = globalThis.TSSPlusParse;
    // Before version 2, TSS's classes could mix quarters and hold finals: those are read again.
    if (data.v !== 2) {
      data.courses = data.courses.filter((c) => c.source !== 'tss');
      data.synced = null;
    }
    const q = data.synced && data.synced.first ? P.quarterOf(new Date(`${data.synced.first}T12:00:00`)) : P.planningQuarter(new Date());
    for (const c of data.courses) c.q = c.q || q;
    data.syncs = data.synced ? { [q]: data.synced } : {};
    delete data.synced;
    data.v = DATA_VERSION;
    return data;
  }

  function shortDate(iso) {
    const d = new Date(`${iso}T12:00:00`);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function meetingText(m) {
    const P = globalThis.TSSPlusParse;
    return `${m.type ? m.type + ' ' : ''}${m.days.join('')} ${P.formatMinutes(m.start)}-${P.formatMinutes(m.end)}${m.location ? ' ' + m.location : ''}`;
  }

  TSSPlus.register({
    name: 'planner',
    setting: 'planner',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.planner = this;
      this.tab = 'planner';
      this.ttView = 'list';
      this.unsub = ctx.onMutations(() => this.watch());
      this.onHash = () => this.watch();
      window.addEventListener('hashchange', this.onHash);
      this.onResize = () => {
        if (this.host && this.ctx.isNarrow() !== this.wasNarrow) {
          this.mount();
          this.paint();
        }
      };
      window.addEventListener('resize', this.onResize);
      Promise.all([ctx.store.get(TAB_KEY, 'planner'), ctx.store.get(TT_KEY, 'list')]).then(([t, v]) => {
        this.tab = t === 'timetable' ? 'timetable' : 'planner';
        this.ttView = v === 'grid' ? 'grid' : 'list';
        ctx.onReady(() => this.watch());
      });
    },
    stop() {
      this.unsub && this.unsub();
      clearTimeout(this.syncTimer);
      window.removeEventListener('hashchange', this.onHash);
      window.removeEventListener('resize', this.onResize);
      this.unmount();
      document.querySelectorAll('.tssp-plan-btn').forEach((b) => b.remove());
      document.querySelectorAll('[data-tssp-title]').forEach((t) => t.removeAttribute('data-tssp-title'));
      delete this.ctx.features.planner;
    },
    update() {
      this.watch();
      if (this.host) this.paint();
    },

    readEntries,

    /** What the planner is working from, for snapshots and collect mode. Masked: counts only. */
    debugLines(raw) {
      const s = this.ctx.settings;
      const courses = this.courses || [];
      const out = [
        `Planner settings: plannerSync=${s.plannerSync !== false} clock12=${s.clock12} dates=${this.all ? JSON.stringify(this.termDates()) : '?'}, view=${this.view || 'main'}`,
        `Quarter shown: ${this.q || '?'}; quarters with classes: ${this.all ? [...this.quartersWithClasses()].sort().join(', ') : '?'}`,
        `Synced: ${this.synced ? JSON.stringify({ ...this.synced, at: new Date(this.synced.at).toISOString() }) : 'never'}`,
        `Courses: ${courses.length} (${courses.filter((c) => c.source === 'tss').length} from TSS, ${courses.filter((c) => c.source !== 'tss').length} typed, ${courses.filter((c) => c.hidden).length} hidden)`
      ];
      if (raw) {
        for (const c of courses) out.push('  ' + JSON.stringify(c));
        out.push(`Enrolled (from My Courses): ${JSON.stringify(this.enrolled || [])}`);
        const missing = this.missing && this.enrolled ? this.missing() : null;
        out.push(`Missing times: ${missing ? `${missing.term}: ${missing.list.map((e) => e.code).join(', ')}` : 'none'}`);
        const conflicts = this.ctx.parse.findConflicts(courses);
        out.push(`Conflicts: ${conflicts.size ? [...conflicts].join('; ') : 'none'}`);
      } else {
        out.push(`Enrolled (from My Courses): ${(this.enrolled || []).length}`);
      }
      return out;
    },

    /** Puts the planner in My Timetable and its button on the home page; on My Timetable or My Courses, reads them shortly after they settle. */
    watch() {
      this.mount();
      this.homeButton();
      if (this.ctx.settings.plannerSync === false) return;
      if (!document.querySelector(CALENDAR) && !document.querySelector('li.sapMObjLItem .sapMObjLTitle')) return;
      clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.sync(), 700);
    },

    async sync() {
      const P = this.ctx.parse;
      const saved = await this.ctx.store.get(KEY, { courses: [] });
      const before = JSON.stringify(saved);
      const data = upgrade(saved);
      if (document.querySelector(CALENDAR)) {
        const entries = readEntries();
        if (this.keepEntries(entries) && this.listOn()) this.paint();
        if (entries && entries.length) {
          for (const found of P.quartersFromAppointments(entries)) this.merge(data, found);
        }
      }
      const mine = readMyCourses(document);
      if (mine.length && JSON.stringify((data.enrolled || {}).list) !== JSON.stringify(mine)) data.enrolled = { list: mine, at: Date.now() };
      const home = readHomeCourses(document);
      if (home) this.mergeHome(data, home);
      // A reading that found the same classes changes only the time stamp: nothing to save or redraw.
      const same = (d) => JSON.stringify(d).replace(/"at":\d+/g, '');
      if (same(data) === same(JSON.parse(before))) return;
      await this.ctx.store.set(KEY, data);
      this.use(data);
      if (this.panel) this.panel.rerender();
    },

    /**
     * Puts the classes read from My Timetable for one quarter in place of that quarter's last ones.
     * Readings a week or two apart add up, so a Monday holiday does not drop
     * Monday; a class or meeting missing from this reading stays only if it was
     * seen the week before, so a class you dropped (or last quarter's) goes away. Courses you typed in with the same
     * code are replaced by the TSS ones, keeping their color.
     */
    merge(data, found) {
      const DAY_ORDER = this.ctx.parse.DAY_ORDER;
      // Only readings from before this one count: this reading already covers its own dates.
      const within = (seen, n) => Boolean(seen) && seen < found.first && daysApart(seen, found.first) <= n;
      const recent = (seen) => within(seen, KEEP_DAYS);
      const { q } = found;
      const here = data.courses.filter((c) => c.q === q);
      const keyOf = (c) => c.code || c.title;
      const old = here.filter((c) => c.source === 'tss');
      const codes = new Set(found.courses.map(keyOf));
      const typed = here.filter((c) => c.source !== 'tss' && !codes.has(keyOf(c)));
      const replaced = here.filter((c) => c.source !== 'tss' && codes.has(keyOf(c)));
      const used = new Set(here.map((c) => c.color));
      const color = () => {
        const c = COLORS.find((x) => !used.has(x)) || COLORS[used.size % COLORS.length];
        used.add(c);
        return c;
      };
      const next = found.courses.map((fc) => {
        const prevTss = old.find((c) => keyOf(c) === keyOf(fc));
        const o = prevTss || replaced.find((c) => keyOf(c) === keyOf(fc));
        const meetings = fc.meetings.map((m) => ({ ...m, days: [...m.days], seen: found.last }));
        for (const om of (prevTss && prevTss.meetings) || []) {
          const m = meetings.find((x) => sameMeeting(x, om));
          if (m && within(om.seen, MERGE_DAYS)) m.days = DAY_ORDER.filter((d) => m.days.includes(d) || om.days.includes(d));
          else if (!m && recent(om.seen)) meetings.push({ ...om, days: [...om.days] });
        }
        return { id: o ? o.id : this.ctx.uid(), color: o ? o.color : color(), hidden: o ? Boolean(o.hidden) : false,
          q, code: fc.code, title: fc.title || (o && o.title) || '', meetings, source: 'tss', seen: found.last };
      });
      for (const o of old) if (!codes.has(keyOf(o)) && recent(o.seen)) next.push(o);
      data.courses = [...data.courses.filter((c) => c.q !== q), ...next, ...typed];
      const prev = data.syncs[q];
      const kept = prev && within(prev.last, MERGE_DAYS);
      data.syncs[q] = {
        first: kept && prev.first < found.first ? prev.first : found.first,
        last: kept && prev.last > found.last ? prev.last : found.last,
        at: Date.now()
      };
    },

    /**
     * Brings the list of enrolled courses up to date from the home page, so a class
     * you swapped for another does not linger until you open My Courses again. When
     * the card shows them all, courses of its quarters that are not in it are dropped ones.
     */
    mergeHome(data, { list, whole }) {
      const P = this.ctx.parse;
      const q = (e) => P.quarterFromTerm(e.term);
      const key = (e) => `${q(e)} ${e.code}`;
      const now = new Set(list.map(key));
      const quarters = new Set(list.map(q));
      const saved = (data.enrolled && data.enrolled.list) || [];
      const gone = (e) => whole && quarters.has(q(e)) && !now.has(key(e));
      const kept = saved.filter((e) => !(/enrol/i.test(e.status) && gone(e)));
      const known = new Set(kept.map(key));
      const added = list.filter((e) => !known.has(key(e))).map((e) => ({ ...e, status: 'Enrolled', section: '' }));
      if (added.length || kept.length !== saved.length) data.enrolled = { list: [...kept, ...added], at: Date.now() };
      // Its times go too, unless My Courses says something else about it (a waitlist, say).
      const other = new Set(kept.map(key));
      data.courses = data.courses.filter((c) => !(whole && c.source === 'tss' && c.code && quarters.has(c.q) && !now.has(`${c.q} ${c.code}`) && !other.has(`${c.q} ${c.code}`)));
    },

    /** Keeps the timetable's entries for the week list; true when they changed. */
    keepEntries(entries) {
      if (!entries) return false;
      const sig = entries.map((e) => `${e.start}-${e.end}-${e.title}`).join('|');
      if (sig === this.ttSig) return false;
      this.ttSig = sig;
      this.ttEntries = entries;
      return true;
    },

    /** On a phone, the Timetable tab shows TS+'s week list in place of TSS's 7-column grid. */
    listOn() {
      return this.tab === 'timetable' && this.ttView !== 'grid' && this.ctx.settings.readableTimetable !== false && this.ctx.isNarrow();
    },

    use(data) {
      upgrade(data);
      this.all = data.courses;
      this.syncs = data.syncs || {};
      this.dates = data.dates || {};
      this.enrolled = (data.enrolled && data.enrolled.list) || [];
      this.pick(this.q || this.startQuarter());
    },

    /** Shows one quarter's classes. */
    pick(q) {
      this.q = q;
      this.courses = this.all.filter((c) => c.q === q);
      this.synced = this.syncs[q] || null;
    },

    /** The quarter going on, or the next one between quarters; after spring, fall unless there are summer classes. */
    startQuarter() {
      const P = this.ctx.parse;
      const q = P.planningQuarter(new Date());
      return q.endsWith('-3') && !this.quartersWithClasses().has(q) ? P.nextQuarter(q) : q;
    },

    quartersWithClasses() {
      return new Set([...this.all.map((c) => c.q), ...this.enrolled.map((e) => this.ctx.parse.quarterFromTerm(e.term))].filter(Boolean));
    },

    /** What the menu lists: quarters with classes, the one going on and the two after it. */
    quarters() {
      const P = this.ctx.parse;
      const list = this.quartersWithClasses();
      let q = P.planningQuarter(new Date());
      for (let i = 0; i < 3; i++, q = P.nextQuarter(q)) list.add(q);
      list.add(this.q);
      return [...list].sort();
    },

    /** First and last day of instruction for the calendar file: what you set, or what TS+ knows. */
    termDates() {
      const s = this.ctx.settings;
      const mine = this.dates[this.q] || {};
      const typed = s.quarterStart && this.ctx.parse.quarterOf(new Date(`${s.quarterStart}T12:00:00`)) === this.q; // set before dates were per quarter
      return { start: mine.start || (typed && s.quarterStart) || (this.synced && this.synced.first) || '', end: mine.end || (typed && s.quarterEnd) || '' };
    },

    async setDate(which, value) {
      this.dates[this.q] = { ...this.dates[this.q], [which]: value };
      const data = upgrade(await this.ctx.store.get(KEY, { courses: [] }));
      data.dates = this.dates;
      return this.ctx.store.set(KEY, data);
    },
    async load() {
      this.use(await this.ctx.store.get(KEY, { courses: [] }));
    },
    async save() {
      const data = upgrade(await this.ctx.store.get(KEY, { courses: [] }));
      this.all = data.courses = [...this.all.filter((c) => c.q !== this.q), ...this.courses];
      return this.ctx.store.set(KEY, data);
    },
    nextColor() {
      const used = new Set(this.courses.map((c) => c.color));
      return COLORS.find((c) => !used.has(c)) || COLORS[this.courses.length % COLORS.length];
    },
    addCourse(c) {
      const existing = this.courses.find((x) => x.code === c.code && (x.section || '') === (c.section || ''));
      if (existing) {
        existing.meetings = c.meetings;
        if (c.title) existing.title = c.title;
      } else {
        this.courses.push({ id: this.ctx.uid(), color: this.nextColor(), hidden: false, q: this.q, ...c });
      }
    },
    titleOf(c) {
      if (c.title) return c.title;
      const e = this.enrolled.find((x) => x.code === c.code);
      return e ? e.title : '';
    },

    /** Courses you are enrolled in this quarter (from My Courses) that the planner has no times for. */
    missing() {
      const have = new Set(this.courses.filter((c) => c.meetings.length).map((c) => c.code));
      const list = this.enrolled.filter((e) => /enrol/i.test(e.status) && this.ctx.parse.quarterFromTerm(e.term) === this.q && !have.has(e.code));
      return list.length ? { term: termOrder(list[0].term).label, list } : null;
    },

    onTimetable() {
      return location.hash.startsWith(TIMETABLE_HASH);
    },

    /** TSS's calendar on My Timetable, or null on any other page. */
    timetable() {
      if (!this.onTimetable()) return null;
      return [...document.querySelectorAll('.sapMSinglePC')].find((el) => !el.closest('#tssplus-root, #tssp-planner')) || null;
    },

    /**
     * Where the planner goes on My Timetable: in front of everything TSS has in the
     * page's content. TSS keeps its calendar in a screen-tall box with its own scroll
     * bar; inside it the planner scrolled in a box within the scrolling page, and the
     * two fought (the page would jump back up). Out here the page has one scroll.
     */
    spot(spc) {
      const content = spc.closest('.sapFDynamicPageContent');
      if (!content) return spc;
      let el = spc;
      while (el.parentElement !== content) el = el.parentElement;
      return el;
    },

    /** Keeps the planner at the top of My Timetable (UI5 may redraw the page). */
    mount() {
      const spc = this.timetable();
      if (!spc) return this.unmount();
      if (!this.host) this.build();
      const spot = this.spot(spc);
      if (this.host.nextElementSibling !== spot) {
        const keep = this.scrollState();
        spot.parentNode.insertBefore(this.host, spot);
        this.restoreScroll(keep);
      }
      this.host.classList.toggle('dark', this.ctx.isDark());
      this.host.classList.toggle('contrast', this.ctx.isContrast());
      for (const b of this.tabsEl.children) {
        const on = b.dataset.tab === this.tab;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      }
      for (const el of document.querySelectorAll(`[data-tssp-hide="${HIDE}"]`)) if (el !== spot) this.ctx.unhideEl(el);
      if (this.tab === 'planner' || this.listOn()) this.ctx.hideEl(spot, HIDE);
      else if (spot.getAttribute('data-tssp-hide') === HIDE) this.ctx.unhideEl(spot);
    },

    /** The box the planner scrolls in, and how far down it is. */
    scrollState() {
      let el = this.host && this.host.parentElement;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollTop > 0 || /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return { el, top: el.scrollTop };
        el = el.parentElement;
      }
      const page = document.scrollingElement;
      return page ? { el: page, top: page.scrollTop } : null;
    },

    restoreScroll(keep) {
      if (keep && keep.top && keep.el.isConnected && Math.abs(keep.el.scrollTop - keep.top) > 1) keep.el.scrollTop = keep.top;
    },

    build() {
      const { h } = this.ctx;
      this.host = h('div', { id: 'tssp-planner' });
      const root = this.host.attachShadow({ mode: 'open' });
      this.tabsEl = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'My Timetable' },
        h('button', { type: 'button', role: 'tab', 'data-tab': 'planner', onclick: () => this.setTab('planner') }, 'Class planner'),
        h('button', { type: 'button', role: 'tab', 'data-tab': 'timetable', onclick: () => this.setTab('timetable') }, 'Timetable'));
      const body = h('div', { class: 'inpage-body' });
      root.append(h('style', {}, (globalThis.TSSPlusStyles || '') + INPAGE_CSS), h('div', { class: 'inpage' }, this.tabsEl, body));
      this.panel = { body, rerender: () => this.paint(), close() {} };
      this.view = 'main';
      this.load().then(() => this.paint());
    },

    unmount() {
      if (!this.host) return;
      this.host.remove();
      this.host = null;
      this.panel = null;
      this.ctx.unhideAll(HIDE);
    },

    paint() {
      if (!this.panel || !this.courses) return;
      const body = this.panel.body;
      this.wasNarrow = this.ctx.isNarrow();
      // Redrawing empties the planner for a moment; hold its height so the page does not scroll back up.
      const keep = this.host && this.host.isConnected ? this.scrollState() : null;
      if (keep) body.style.minHeight = body.offsetHeight + 'px';
      body.replaceChildren();
      body.classList.toggle('plan', this.tab === 'planner');
      if (this.tab === 'planner') this.render(body);
      else if (this.listOn()) this.renderTimetable(body);
      else if (this.ctx.settings.readableTimetable !== false && this.ctx.isNarrow()) body.append(this.ttSwitch('Show as a list', 'list'));
      if (keep) {
        body.style.minHeight = '';
        this.restoreScroll(keep);
      }
    },

    setTab(tab) {
      this.tab = tab;
      this.ctx.store.set(TAB_KEY, tab);
      this.view = 'main';
      this.mount();
      this.paint();
    },

    /** A "Class planner" button in the home page's Upcoming Classes card, between its title and the count. */
    homeButton() {
      const { h } = this.ctx;
      for (const title of document.querySelectorAll('.sapOvpCardTitle')) {
        // TSS blanks the title while it redraws the card, so the calendar in it counts too.
        const head = title.closest('.ovpHeaderContainer');
        if (text(title)) title.removeAttribute('data-tssp-title');
        else if (head && title.closest('.sapOvpBaseCard')?.querySelector('.sapUiCal') && !title.hasAttribute('data-tssp-title')) title.setAttribute('data-tssp-title', 'Upcoming Classes');
        if (text(title) !== 'Upcoming Classes' && (text(title) || !title.closest('.sapOvpBaseCard')?.querySelector('.sapUiCal'))) continue;
        if (!head || head.querySelector('.tssp-plan-btn')) continue;
        const item = title.closest('.sapMFlexItem');
        const btn = h('button', { type: 'button', class: 'tssp-plan-btn' }, 'Class planner');
        // The card header itself is a link in TSS; the button handles its own taps.
        for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'keydown', 'keyup']) {
          btn.addEventListener(type, (e) => e.stopPropagation());
        }
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.open();
        });
        if (item && item !== head && item.parentNode === head) item.after(btn);
        else head.append(btn);
      }
    },

    /** Shows the planner: on My Timetable, switched to "Class planner". */
    open() {
      this.go('planner');
    },

    /** Shows TSS's own timetable, e.g. to open a week the planner has no times for. */
    openTimetable() {
      this.go('timetable');
    },

    go(tab) {
      this.tab = tab;
      this.ctx.store.set(TAB_KEY, tab);
      if (this.onTimetable()) {
        this.view = 'main';
        this.mount();
        this.paint();
        this.host && this.host.scrollIntoView({ block: 'start' });
        return;
      }
      const top = window.top;
      if (/\/fiori/.test(top.location.pathname)) top.location.hash = TIMETABLE_HASH;
      else top.location.href = `https://tss.ucsd.edu/fiori${TIMETABLE_HASH}`;
    },

    ttSwitch(label, view) {
      const { h } = this.ctx;
      return h('div', { class: 'tt-switch' }, h('button', {
        type: 'button', class: 'btn small',
        onclick: () => {
          this.ttView = view;
          this.ctx.store.set(TT_KEY, view);
          this.mount();
          this.paint();
        }
      }, label));
    },

    /** My Timetable as a list for one week: each day under the other, every class with its time, name and type. */
    renderTimetable(body) {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      if (!this.ttEntries) this.keepEntries(readEntries());
      const entries = this.ttEntries || [];
      const thisWeek = P.weekOf(new Date());
      if (!this.ttWeek) this.ttWeek = thisWeek;
      const dateOf = (iso) => {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d);
      };
      const goWeek = (iso) => {
        this.ttWeek = iso;
        this.paint();
      };
      const shift = (n) => {
        const d = dateOf(this.ttWeek);
        goWeek(P.isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * n)));
      };
      const days = P.timetableWeek(entries, this.ttWeek);
      const first = dateOf(days[0].iso);
      const last = dateOf(days[6].iso);
      const month = (d) => d.toLocaleDateString('en-US', { month: 'short' });
      const range = first.getMonth() === last.getMonth()
        ? `${month(first)} ${first.getDate()} to ${last.getDate()}`
        : `${month(first)} ${first.getDate()} to ${month(last)} ${last.getDate()}`;
      const weeksAway = Math.round((first - dateOf(thisWeek)) / (7 * 864e5));
      const when = weeksAway === 0 ? 'This week' : weeksAway === 1 ? 'Next week' : weeksAway === -1 ? 'Last week'
        : weeksAway > 0 ? `In ${weeksAway} weeks` : `${-weeksAway} weeks ago`;
      body.append(h('div', { class: 'tt-nav' },
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Previous week', onclick: () => shift(-1) }, '\u2039'),
        h('div', { class: 'tt-range', 'aria-live': 'polite' }, range, h('small', {}, when)),
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Next week', onclick: () => shift(1) }, '\u203a'),
        weeksAway ? h('button', { type: 'button', class: 'btn today', onclick: () => goWeek(thisWeek) }, 'Today') : null));

      const today = P.isoDay(new Date());
      const busy = days.some((d) => d.items.length);
      if (!busy) {
        const next = P.nextClassWeek(entries, this.ttWeek);
        body.append(h('div', { class: 'tt-empty' },
          entries.length ? 'Nothing on your timetable this week.' : 'Your timetable has nothing in it yet.',
          next ? h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => goWeek(next) }, `Next classes: week of ${month(dateOf(next))} ${dateOf(next).getDate()}`)) : null));
      } else {
        for (const [i, day] of days.entries()) {
          if (i >= 5 && !day.items.length) continue; // weekends only when something is on
          const d = dateOf(day.iso);
          const isToday = day.iso === today;
          const box = h('section', { class: `tt-day${isToday ? ' today' : ''}`, 'aria-label': d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) },
            h('div', { class: 'tt-day-head' }, d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), isToday ? h('span', { class: 'badge' }, 'Today') : null));
          if (!day.items.length) box.append(h('div', { class: 'tt-free' }, 'No classes'));
          for (const it of day.items) box.append(this.ttItem(it));
          body.append(box);
        }
      }
      body.append(this.ttSwitch('Show TSS\'s grid', 'grid'));
    },

    ttItem(it) {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      if (it.kind === 'holiday' || it.kind === 'event') {
        return h('div', { class: `tt-item ${it.kind}` },
          h('div', { class: 'tt-time' }, it.allDay ? 'All day' : P.formatMinutes(it.start), it.allDay ? null : h('span', {}, P.formatMinutes(it.end % 1440))),
          h('div', { class: 'tt-what' }, h('b', {}, it.title), it.kind === 'holiday' ? h('div', { class: 'sub' }, 'Holiday') : null));
      }
      const same = (this.all || []).filter((c) => c.code === it.code);
      const course = same.find((c) => c.q === P.quarterOf(new Date(`${this.ttWeek}T12:00:00`))) || same[0];
      const title = (course && course.title) || ((this.enrolled || []).find((e) => e.code === it.code) || {}).title || it.title || '';
      const room = course && ((course.meetings || []).find((m) => m.type === it.type && m.location) || {}).location;
      const sub = [title, room].filter(Boolean).join(' \u00b7 ');
      return h('div', { class: `tt-item ${it.kind}`, style: course && it.kind === 'class' ? { borderLeftColor: course.color } : {} },
        h('div', { class: 'tt-time' }, it.allDay ? 'All day' : P.formatMinutes(it.start), it.allDay ? null : h('span', {}, P.formatMinutes(it.end % 1440))),
        h('div', { class: 'tt-what' },
          h('div', {}, h('b', {}, it.code), ' ', h('span', { class: it.kind === 'final' ? 'tag' : '' }, it.typeName)),
          sub ? h('div', { class: 'sub' }, sub) : null));
    },

    render(body) {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      const conflicts = P.findConflicts(this.courses);
      const conflictIds = new Set([...conflicts].flatMap((k) => k.split('|')));
      const dates = this.termDates();

      const cal = this.renderCalendar(conflictIds);
      const missing = this.missing();
      const viaTss = this.courses.some((c) => c.source === 'tss');
      body.append(...[
        h('label', { class: 'section plan-q' }, h('span', {}, 'Quarter'),
          h('select', { onchange: (e) => { this.pick(e.target.value); this.view = 'main'; this.panel.rerender(); } },
            this.quarters().map((q) => h('option', { value: q, selected: q === this.q }, P.quarterLabel(q))))),
        h('div', { class: 'row section' },
          h('button', { class: 'btn', onclick: () => { this.view = this.view === 'add' ? 'main' : 'add'; this.panel.rerender(); } }, '+ Add a course'),
          h('span', { style: { flex: 1 } }),
          h('button', { class: 'btn', onclick: () => this.exportIcs(), disabled: !this.courses.length }, '📅 Export .ics')),
        this.renderSource(viaTss, missing),
        this.view === 'add' ? this.renderAdd() : null,
        conflicts.size ? h('div', { class: 'section card', style: { borderColor: 'var(--danger)' } },
          h('b', { style: { color: 'var(--danger)' } }, `⚠ ${conflicts.size} time conflict${conflicts.size > 1 ? 's' : ''}: `),
          [...conflicts].map((k) => k.split('|').map((id) => this.courses.find((c) => c.id === id)?.code).join(' and ')).join('; ')) : null,
        cal ? h('div', { class: 'section plan-cal' }, cal) : null,
        h('div', { class: 'section' },
          h('h3', {}, `Courses (${this.courses.length})`),
          this.courses.length ? h('div', { class: 'course-list' }, this.courses.map((c) => this.renderCourse(c, conflictIds.has(c.id))))
            : h('div', { class: 'empty' }, `No classes for ${P.quarterLabel(this.q)} yet.`)),
        h('div', { class: 'section' },
          h('h3', {}, 'Calendar export'),
          h('div', { class: 'row' },
            h('label', { class: 'field' }, 'First day of instruction',
              h('input', { type: 'date', value: dates.start, onchange: (e) => this.setDate('start', e.target.value) })),
            h('label', { class: 'field' }, 'Last day of instruction',
              h('input', { type: 'date', value: dates.end, onchange: (e) => this.setDate('end', e.target.value) }))),
          h('p', { class: 'muted' }, 'Used for the .ics file so classes repeat weekly for the whole quarter. Finals are not included.'))
      ].filter(Boolean));
    },

    /** Where the classes come from, and what is still missing. */
    renderSource(viaTss, missing) {
      const { h } = this.ctx;
      const link = (label) => h('button', { type: 'button', class: 'btn small', onclick: () => this.openTimetable() }, label);
      if (this.ctx.settings.plannerSync === false) return null;
      if (!viaTss && Object.keys(this.syncs).length) {
        // Other quarters came through, so TS+ is reading the timetable: this one has nothing in it.
        return h('div', { class: 'section sync-note muted' }, missing
          ? `No times yet for ${missing.list.map((e) => e.code).join(', ')}.` : 'Classes appear here by themselves once you enroll. Until then, add the ones you are thinking about.');
      }
      if (!viaTss) {
        return h('div', { class: 'section card sync-note' },
          h('b', {}, 'Your classes fill in by themselves.'),
          h('p', { class: 'muted' }, 'TS+ reads them from your timetable. If none show up, switch to Timetable and open a week that has classes.'),
          missing ? h('p', { class: 'muted' }, `Enrolled for ${missing.term}: ${missing.list.map((e) => e.code).join(', ')}.`) : null,
          link(this.onTimetable() ? 'Show timetable' : 'Open My Timetable'));
      }
      const s = this.synced;
      return h('div', { class: 'section sync-note muted' },
        s ? `From your timetable, ${s.first === s.last ? shortDate(s.first) : `${shortDate(s.first)} to ${shortDate(s.last)}`}.` : 'From your timetable.',
        missing && s && daysApart(s.first, s.last) >= 7 ? h('div', {}, `No class times in your timetable for ${missing.list.map((e) => e.code).join(', ')}.`)
          : missing ? h('div', {}, `No times yet for ${missing.list.map((e) => e.code).join(', ')} (${missing.term}). Open that week under Timetable to add them. `, link(this.onTimetable() ? 'Show timetable' : 'Open My Timetable')) : null);
    },

    renderCalendar(conflictIds) {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      const visible = this.courses.filter((c) => !c.hidden);
      const all = visible.flatMap((c) => c.meetings.map((m) => ({ c, m })));
      const weekend = all.some(({ m }) => m.days.includes('Sa') || m.days.includes('Su'));
      const week = weekend ? P.DAY_ORDER : P.DAY_ORDER.slice(0, 5);
      const names = { M: 'Mon', Tu: 'Tue', W: 'Wed', Th: 'Thu', F: 'Fri', Sa: 'Sat', Su: 'Sun' };
      // Phones get one day at a time with a day picker; a 5-column week is unreadable at 400px.
      const narrow = this.ctx.isNarrow();
      if (narrow && !all.length) return null; // nothing to draw; "No classes for Spring 2027 yet" says so
      const busy = (d) => all.some(({ m }) => m.days.includes(d));
      if (!week.includes(this.day) || !this.dayPicked) {
        // Today, or the first day with classes when today is free.
        const today = ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'][new Date().getDay()];
        this.day = week.includes(today) && busy(today) ? today : week.find(busy) || week[0];
      }
      const days = narrow ? [this.day] : week;
      let startH = 8;
      let endH = 18;
      if (narrow) {
        // A day on a phone: from just before your first class to your last, not from 8 to 6.
        startH = Math.ceil(Math.min(...all.map(({ m }) => m.start)) / 60) - 1;
        endH = startH + 4;
      }
      for (const { m } of all) {
        startH = Math.min(startH, Math.floor(m.start / 60));
        endH = Math.max(endH, Math.ceil(m.end / 60));
      }
      // On a computer the week fits the window, within reason.
      const pxPerMin = narrow || !this.host ? 0.8 : Math.min(0.9, Math.max(0.6, (innerHeight - 190) / ((endH - startH) * 60)));
      const height = (endH - startH) * 60 * pxPerMin;
      const top = (mins) => (mins - startH * 60) * pxPerMin;

      const picker = narrow ? h('div', { class: 'day-picker', role: 'tablist' }, week.map((d) => {
        const count = all.filter(({ m }) => m.days.includes(d)).length;
        return h('button', {
          role: 'tab', 'aria-selected': String(d === this.day), class: d === this.day ? 'on' : '',
          onclick: () => { this.day = d; this.dayPicked = true; this.panel.rerender(); }
        }, names[d], h('small', {}, count ? `${count} class${count > 1 ? 'es' : ''}` : 'free'));
      })) : null;
      if (narrow && !busy(this.day)) return h('div', {}, picker, h('div', { class: 'empty' }, `No classes on ${DAY_NAMES[this.day]}.`));
      const cal = h('div', { class: 'cal', style: { gridTemplateColumns: `44px repeat(${days.length}, 1fr)` } });
      cal.append(h('div', { class: 'cal-head' }, h('div', {}, ''), days.map((d) => h('div', {}, names[d]))));
      const times = h('div', { class: 'cal-times', style: { height: `${height}px` } });
      for (let hr = startH + 1; hr < endH; hr++) {
        times.append(h('span', { style: { top: `${top(hr * 60)}px` } }, P.formatMinutes(hr * 60).replace(':00', '')));
      }
      cal.append(times);
      for (const d of days) {
        const col = h('div', { class: 'cal-col', style: { height: `${height}px` } });
        for (let hr = startH + 1; hr < endH; hr++) col.append(h('div', { class: 'cal-line', style: { top: `${top(hr * 60)}px` } }));
        // Lay overlapping meetings out side by side, like a calendar app.
        const today = all.filter(({ m }) => m.days.includes(d)).sort((a, b) => a.m.start - b.m.start || b.m.end - a.m.end);
        const lanes = [];
        let cluster = [];
        let clusterEnd = -1;
        const flush = () => {
          const n = Math.max(1, ...cluster.map((x) => x.lane + 1));
          cluster.forEach((x) => (x.lanes = n));
          cluster = [];
        };
        for (const item of today) {
          if (item.m.start >= clusterEnd) {
            flush();
            lanes.length = 0;
          }
          let lane = lanes.findIndex((end) => end <= item.m.start);
          if (lane < 0) lane = lanes.length;
          lanes[lane] = item.m.end;
          item.lane = lane;
          cluster.push(item);
          clusterEnd = Math.max(clusterEnd, item.m.end);
        }
        flush();
        for (const item of today) {
          const { c, m } = item;
          const clash = item.lanes > 1;
          col.append(h('div', {
            class: `blk${clash ? ' conflict' : ''}`,
            title: `${c.code || ''}${this.titleOf(c) ? ' · ' + this.titleOf(c) : ''}\n${meetingText(m)}`,
            style: {
              top: `${top(m.start)}px`, height: `${Math.max(18, (m.end - m.start) * pxPerMin)}px`, background: c.color,
              left: `calc(${(item.lane / item.lanes) * 100}% + 2px)`, width: `calc(${100 / item.lanes}% - 4px)`, right: 'auto'
            }
          },
          h('b', {}, `${c.code || this.titleOf(c)}${m.type ? ' ' + m.type : ''}`),
          `${P.formatMinutes(m.start)}–${P.formatMinutes(m.end)}`,
          m.location ? h('div', {}, m.location) : null));
        }
        cal.append(col);
      }
      return h('div', {}, picker, cal);
    },

    renderCourse(c, conflict) {
      const { h } = this.ctx;
      return h('div', { class: `course${c.hidden ? ' hidden-course' : ''}` },
        h('input', {
          type: 'color', value: c.color, title: 'Color',
          style: { width: '22px', height: '22px', padding: 0, border: 0, background: 'none', cursor: 'pointer' },
          onchange: async (e) => { c.color = e.target.value; await this.save(); this.panel.rerender(); }
        }),
        h('div', { class: 'grow' },
          h('div', {}, h('span', { class: 'code' }, c.code || this.titleOf(c)), c.section ? ` ${c.section}` : '', c.code && this.titleOf(c) ? h('span', { class: 'muted' }, ` · ${this.titleOf(c)}`) : '',
            c.source === 'tss' ? null : h('span', { class: 'badge', style: { marginLeft: '6px' } }, 'added by you'),
            conflict ? h('span', { class: 'badge bad', style: { marginLeft: '6px' } }, 'conflict') : null),
          h('div', { class: 'muted' }, c.meetings.length ? c.meetings.map(meetingText).join('  ·  ') : 'No meeting times')),
        h('button', { class: 'btn small', onclick: async () => { c.hidden = !c.hidden; await this.save(); this.panel.rerender(); } }, c.hidden ? 'Show' : 'Hide'),
        c.source === 'tss' ? null : h('button', {
          class: 'btn small danger',
          onclick: async () => { this.courses = this.courses.filter((x) => x !== c); await this.save(); this.panel.rerender(); }
        }, 'Remove'));
    },

    renderAdd() {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      const preview = h('div', { class: 'muted' }, 'Example: LE MWF 10:00a-10:50a CENTR 115; DI Tu 5:00p-5:50p');
      const code = h('input', { type: 'text', placeholder: 'CSE 12' });
      const section = h('input', { type: 'text', placeholder: 'A00 (optional)' });
      const title = h('input', { type: 'text', placeholder: 'Basic Data Structures (optional)' });
      const meetings = h('input', { type: 'text', placeholder: 'LE MWF 10:00a-10:50a CENTR 115; DI Tu 5:00p-5:50p' });
      const parseMeetings = () => meetings.value.split(';').flatMap((part) => P.extractMeetings(part));
      meetings.addEventListener('input', () => {
        const ms = parseMeetings();
        preview.textContent = ms.length ? `Understood: ${ms.map(meetingText).join('  ·  ')}` : 'No meeting times recognized yet.';
      });
      const err = h('div', { class: 'error' });
      return h('div', { class: 'section card' },
        h('h3', {}, 'Add a course'),
        h('div', { class: 'row' },
          h('label', { class: 'field' }, 'Course', code),
          h('label', { class: 'field' }, 'Section', section),
          h('label', { class: 'field', style: { flex: 2 } }, 'Title', title)),
        h('div', { class: 'row', style: { marginTop: '8px' } }, h('label', { class: 'field' }, 'Meeting times', meetings)),
        preview, err,
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('button', {
            class: 'btn primary',
            onclick: async () => {
              const c = P.findCourseCode(code.value.toUpperCase().trim()) || code.value.trim().toUpperCase();
              if (!c) { err.textContent = 'Enter a course code.'; return; }
              this.addCourse({ code: c, section: section.value.trim().toUpperCase(), title: title.value.trim(), meetings: parseMeetings() });
              await this.save();
              this.view = 'main';
              this.panel.rerender();
            }
          }, 'Add to planner'),
          h('button', { class: 'btn', onclick: () => { this.view = 'main'; this.panel.rerender(); } }, 'Cancel')));
    },

    exportIcs() {
      const { start, end } = this.termDates();
      try {
        const ics = this.ctx.parse.buildIcs(this.courses, { quarterStart: start, quarterEnd: end });
        this.ctx.download('ucsd-schedule.ics', ics, 'text/calendar');
      } catch (e) {
        this.ctx.toast(e.message, { id: 'ics' });
      }
    }
  });

})();
