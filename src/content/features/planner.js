/*
 * Weekly planner: the WebReg-style calendar TSS launched without.
 *  - "Scan this page" reads course codes and meeting times off whatever TSS
 *    page is open (booked courses, schedule of classes, search results)
 *  - courses can also be typed in by hand
 *  - overlapping meetings are flagged as conflicts
 *  - export to .ics for Google Calendar, Apple Calendar or Outlook
 */
(function () {
  const KEY = 'planner';
  const COLORS = ['#00629b', '#c69214', '#6e963b', '#a1303b', '#5b4b9a', '#00808a', '#d46a1f', '#3d5a80', '#8a4f7d', '#4b7f52'];
  const ROW_SELECTOR = 'tr, [role=row], .sapMLIB, .sapMListTblRow, .sapMObjLItem, .sapFCard, [role=listitem], .sapMPanel';
  const HEADING_SELECTOR = 'h1, h2, h3, h4, .sapMTitle, .sapMObjectHeaderTitle, .sapMObjLTitle, .sapMPanelHdr, [role=heading]';

  function textOf(el) {
    // innerText keeps cell boundaries as tabs and newlines; turn them into separators.
    return (el.innerText || el.textContent || '').replace(/[\t\n]+/g, ' | ').replace(/[ \u00a0]+/g, ' ').trim();
  }

  function guessTitle(text, code) {
    const parts = text.split(' | ').map((s) => s.trim()).filter(Boolean);
    const P = globalThis.TSSPlusParse;
    for (const part of parts) {
      const cleaned = part.replace(/^[A-Z]{2,5}[ -]?\d{1,3}[A-Z]{0,2}\s*[-:–]?\s*/, '').trim();
      if (cleaned.length >= 4 && /[a-z]/.test(cleaned) && !P.findTimeRanges(cleaned).length && P.findCourseCode(cleaned) !== code) {
        return cleaned.slice(0, 70);
      }
    }
    return '';
  }

  /** Reads the visible TSS page(s) and returns [{ code, title, meetings }]. */
  function scan(docs) {
    const P = globalThis.TSSPlusParse;
    const found = new Map();
    const add = (ctxCourse, meetings) => {
      if (!ctxCourse || !meetings.length) return;
      const entry = found.get(ctxCourse.code) || { code: ctxCourse.code, title: ctxCourse.title, meetings: [] };
      if (!entry.title && ctxCourse.title) entry.title = ctxCourse.title;
      for (const m of meetings) {
        const dup = entry.meetings.some((x) => x.start === m.start && x.end === m.end && x.days.join() === m.days.join());
        if (!dup) entry.meetings.push(m);
      }
      found.set(ctxCourse.code, entry);
    };

    for (const doc of docs) {
      let current = null;
      const nodes = doc.querySelectorAll(`${ROW_SELECTOR}, ${HEADING_SELECTOR}`);
      for (const node of nodes) {
        if (node.closest('#tssplus-root')) continue;
        const isRow = node.matches(ROW_SELECTOR);
        // Use the innermost rows only, so a table's text is not read twice.
        if (isRow && node.querySelector(ROW_SELECTOR)) {
          // An outer container can still set the course context through its title.
          const own = node.querySelector(HEADING_SELECTOR);
          if (own) {
            const code = P.findCourseCode(textOf(own));
            if (code) current = { code, title: guessTitle(textOf(own), code) };
          }
          continue;
        }
        const text = textOf(node);
        if (!text || text.length > 1500) continue;
        const code = P.findCourseCode(text);
        if (code) current = { code, title: guessTitle(text, code) };
        if (isRow) add(current, P.extractMeetings(text));
      }

      // Fallback for pages without row markup: read line by line.
      if (!found.size) {
        current = null;
        for (const line of (doc.body.innerText || '').split('\n')) {
          const code = P.findCourseCode(line);
          if (code) current = { code, title: guessTitle(line, code) };
          add(current, P.extractMeetings(line));
        }
      }
    }
    return [...found.values()];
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
    },
    stop() {
      delete this.ctx.features.planner;
    },

    async load() {
      const data = await this.ctx.store.get(KEY, { courses: [] });
      this.courses = data.courses || [];
    },
    save() {
      return this.ctx.store.set(KEY, { courses: this.courses });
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
        this.courses.push({ id: this.ctx.uid(), color: this.nextColor(), hidden: false, ...c });
      }
    },

    async open() {
      await this.load();
      this.view = 'main';
      this.scanResults = null;
      let wasNarrow = this.ctx.isNarrow();
      const onResize = () => {
        if (this.ctx.isNarrow() !== wasNarrow) {
          wasNarrow = !wasNarrow;
          this.panel && this.panel.rerender();
        }
      };
      window.addEventListener('resize', onResize);
      this.panel = this.ctx.openPanel({
        id: 'planner', title: 'Weekly planner', width: 760,
        render: (body) => this.render(body),
        onClose: () => window.removeEventListener('resize', onResize)
      });
    },

    render(body) {
      const { h } = this.ctx;
      const P = this.ctx.parse;
      const conflicts = P.findConflicts(this.courses);
      const conflictIds = new Set([...conflicts].flatMap((k) => k.split('|')));
      const s = this.ctx.settings;

      body.append(...[
        h('div', { class: 'row section' },
          h('button', { class: 'btn primary', onclick: () => this.doScan() }, '⤓ Scan this page'),
          h('button', { class: 'btn', onclick: () => { this.view = this.view === 'add' ? 'main' : 'add'; this.panel.rerender(); } }, '+ Add course'),
          h('span', { style: { flex: 1 } }),
          h('button', { class: 'btn', onclick: () => this.exportIcs(), disabled: !this.courses.length }, '📅 Export .ics'),
          h('button', {
            class: 'btn danger',
            disabled: !this.courses.length,
            onclick: async () => {
              if (!confirm('Remove every course from the planner?')) return;
              this.courses = [];
              await this.save();
              this.panel.rerender();
            }
          }, 'Clear')),
        this.scanResults ? this.renderScan() : null,
        this.view === 'add' ? this.renderAdd() : null,
        conflicts.size ? h('div', { class: 'section card', style: { borderColor: 'var(--danger)' } },
          h('b', { style: { color: 'var(--danger)' } }, `⚠ ${conflicts.size} time conflict${conflicts.size > 1 ? 's' : ''}: `),
          [...conflicts].map((k) => k.split('|').map((id) => this.courses.find((c) => c.id === id)?.code).join(' and ')).join('; ')) : null,
        h('div', { class: 'section' }, this.renderCalendar(conflictIds)),
        h('div', { class: 'section' },
          h('h3', {}, `Courses (${this.courses.length})`),
          this.courses.length ? h('div', { class: 'course-list' }, this.courses.map((c) => this.renderCourse(c, conflictIds.has(c.id))))
            : h('div', { class: 'empty' }, 'No courses yet. Open your booked courses or the Schedule of Classes in TSS and press "Scan this page", or add one by hand.')),
        h('div', { class: 'section' },
          h('h3', {}, 'Calendar export'),
          h('div', { class: 'row' },
            h('label', { class: 'field' }, 'First day of instruction',
              h('input', { type: 'date', value: s.quarterStart, onchange: (e) => this.ctx.saveSettings({ quarterStart: e.target.value }) })),
            h('label', { class: 'field' }, 'Last day of instruction',
              h('input', { type: 'date', value: s.quarterEnd, onchange: (e) => this.ctx.saveSettings({ quarterEnd: e.target.value }) }))),
          h('p', { class: 'muted' }, 'Used for the .ics file so classes repeat weekly for the whole quarter. Finals are not included.'))
      ].filter(Boolean));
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
      if (!week.includes(this.day)) {
        const today = ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'][new Date().getDay()];
        this.day = week.includes(today) ? today : week[0];
      }
      const days = narrow ? [this.day] : week;
      let startH = 8;
      let endH = 18;
      for (const { m } of all) {
        startH = Math.min(startH, Math.floor(m.start / 60));
        endH = Math.max(endH, Math.ceil(m.end / 60));
      }
      const pxPerMin = 0.8;
      const height = (endH - startH) * 60 * pxPerMin;
      const top = (mins) => (mins - startH * 60) * pxPerMin;

      const picker = narrow ? h('div', { class: 'day-picker', role: 'tablist' }, week.map((d) => {
        const count = all.filter(({ m }) => m.days.includes(d)).length;
        return h('button', {
          role: 'tab', 'aria-selected': String(d === this.day), class: d === this.day ? 'on' : '',
          onclick: () => { this.day = d; this.panel.rerender(); }
        }, names[d], h('small', {}, count ? `${count} class${count > 1 ? 'es' : ''}` : 'free'));
      })) : null;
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
            title: `${c.code}${c.title ? ' · ' + c.title : ''}\n${meetingText(m)}`,
            style: {
              top: `${top(m.start)}px`, height: `${Math.max(18, (m.end - m.start) * pxPerMin)}px`, background: c.color,
              left: `calc(${(item.lane / item.lanes) * 100}% + 2px)`, width: `calc(${100 / item.lanes}% - 4px)`, right: 'auto'
            }
          },
          h('b', {}, `${c.code}${m.type ? ' ' + m.type : ''}`),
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
          h('div', {}, h('span', { class: 'code' }, c.code), c.section ? ` ${c.section}` : '', c.title ? h('span', { class: 'muted' }, ` · ${c.title}`) : '',
            conflict ? h('span', { class: 'badge bad', style: { marginLeft: '6px' } }, 'conflict') : null),
          h('div', { class: 'muted' }, c.meetings.length ? c.meetings.map(meetingText).join('  ·  ') : 'No meeting times')),
        h('button', { class: 'btn small', onclick: async () => { c.hidden = !c.hidden; await this.save(); this.panel.rerender(); } }, c.hidden ? 'Show' : 'Hide'),
        h('button', {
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

    doScan() {
      this.scanResults = scan(this.ctx.allDocuments());
      this.scanChecked = new Set(this.scanResults.map((_, i) => i));
      this.panel.rerender();
    },

    renderScan() {
      const { h } = this.ctx;
      const results = this.scanResults;
      if (!results.length) {
        return h('div', { class: 'section card' },
          h('b', {}, 'Nothing found on this page.'),
          h('p', { class: 'muted' }, 'Open a page that lists courses with their days and times (your booked courses, or a course in the Schedule of Classes with its sections expanded), then scan again. You can always add courses by hand.'),
          h('button', { class: 'btn small', onclick: () => { this.scanResults = null; this.panel.rerender(); } }, 'OK'));
      }
      return h('div', { class: 'section card' },
        h('h3', {}, `Found ${results.length} course${results.length > 1 ? 's' : ''} on this page`),
        results.map((r, i) => h('label', { class: 'scan-item' },
          h('input', {
            type: 'checkbox', checked: this.scanChecked.has(i),
            onchange: (e) => (e.target.checked ? this.scanChecked.add(i) : this.scanChecked.delete(i))
          }),
          h('div', {}, h('b', {}, r.code), r.title ? h('span', { class: 'muted' }, ` · ${r.title}`) : '',
            h('div', { class: 'muted' }, r.meetings.map(meetingText).join('  ·  '))))),
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('button', {
            class: 'btn primary',
            onclick: async () => {
              results.forEach((r, i) => this.scanChecked.has(i) && this.addCourse(r));
              await this.save();
              this.scanResults = null;
              this.panel.rerender();
            }
          }, 'Add selected'),
          h('button', { class: 'btn', onclick: () => { this.scanResults = null; this.panel.rerender(); } }, 'Cancel')));
    },

    exportIcs() {
      const s = this.ctx.settings;
      try {
        const ics = this.ctx.parse.buildIcs(this.courses, { quarterStart: s.quarterStart, quarterEnd: s.quarterEnd });
        this.ctx.download('ucsd-schedule.ics', ics, 'text/calendar');
      } catch (e) {
        this.ctx.toast(e.message, { id: 'ics' });
      }
    }
  });

  // Exposed for tests.
  globalThis.TSSPlusPlannerScan = scan;
})();
