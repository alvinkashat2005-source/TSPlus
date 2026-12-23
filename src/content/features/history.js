/*
 * GPA and transcript on My Academic History.
 *
 * TSS lists every course (Course, Course Title, Grade, and under each row
 * Year, Session, Acad. Level, Attempted, Earned, Grade Points) but shows
 * "Term summaries (units, GPA, etc.) will be available in a future release"
 * above the table and "This functionality will be available in a future
 * release" under Cumulative Summary. TS+ fills those two spots in:
 *
 *  - above the courses: your GPA, a line per term, and "Transcript PDF";
 *  - under Cumulative Summary: the Letter, P/NP and total table from the old
 *    TritonLink academic history, plus "What if" grades;
 *  - the course list itself, newest term first (TSS does not sort it by
 *    term). The rows are only moved, so turning the feature off puts them
 *    back in TSS's order.
 *
 * On computers TSS lays the same page out differently: one table per term
 * (Course, Course Title, Units, Grading Option, Grade, Grade Points) under a
 * "2026/2027 Fall Quarter" title, already newest first. TS+ reads all of them.
 *
 * That "By Quarter" list is not always whole: TSS was seen leaving a quarter
 * out of it while its own course table, the one phones get and
 * computers show under "By Course", had them, as did the degree audit. So on
 * computers TS+ counts from that table: read through UI5 (main-world.js) if TSS
 * has it at hand, or by switching to "By Course" and back once. A quarter TSS
 * leaves out is listed with its courses. Failing all that, a note says what to do.
 *
 * "Transcript PDF" saves an unofficial transcript laid out like TritonLink's
 * (shared/transcript.js). Everything is computed on the phone from what the
 * page shows; nothing is sent anywhere. Structure from a snapshot of the real
 * page (see tests/e2e/mock-pages.html).
 */
(function () {
  const REASON = 'history';
  const FIELDS = {
    code: /^course$/i,
    title: /^course title$/i,
    grade: /^grade$/i,
    year: /^(academic )?year$/i,
    session: /^(session|term)$/i,
    level: /^(acad\.?\s*level|level)$/i,
    attempted: /^attempted$/i,
    earned: /^earned$/i,
    units: /^units$/i,
    points: /^grade points$/i
  };
  const LOOK_MS = 4000; // how long "By Course" gets to fill
  const UNIT_CHOICES = [1, 2, 3, 4, 5, 6, 8, 12];
  const WHAT_IF_GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'];

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');
  const label = (el) => text(el).replace(/:$/, '').trim();
  const shown = (el) => el && !el.closest('[data-tssp-hide], .sapUiHidden, [hidden]') && el.getClientRects().length > 0;

  /** A UI5 responsive table as records, merging columns and the pop-in fields under each row. */
  function readTable(table) {
    const headers = [...table.querySelectorAll(':scope > thead th.sapMListTblHeaderCell, :scope > thead th[role=columnheader]')].map(label);
    const out = [];
    for (const row of table.querySelectorAll(':scope > tbody > tr.sapMListTblRow')) {
      const rec = {};
      [...row.querySelectorAll(':scope > td.sapMListTblCell')].forEach((td, i) => {
        if (headers[i]) rec[headers[i]] = text(td);
      });
      const sub = row.nextElementSibling;
      if (sub && sub.classList.contains('sapMListTblSubRow')) {
        for (const pair of sub.querySelectorAll('.sapMListTblSubCntRow')) {
          const hdr = pair.querySelector('.sapMListTblSubCntHdr');
          const k = label(hdr && (hdr.querySelector('.sapMText, span') || hdr));
          if (k) rec[k] = text(pair.querySelector('.sapMListTblSubCntVal'));
        }
      }
      out.push(rec);
    }
    return out;
  }

  /**
   * The course rows of a table as { row, sub } pairs, or null when the body
   * holds anything else (group headers, a "no data" row): then it is left alone.
   */
  function rowPairs(table) {
    const body = table.tBodies[0];
    if (!body) return null;
    const pairs = [];
    for (const el of body.children) {
      if (el.classList.contains('sapMListTblRow')) pairs.push({ row: el, sub: null });
      else if (el.classList.contains('sapMListTblSubRow') && pairs.length && !pairs[pairs.length - 1].sub) pairs[pairs.length - 1].sub = el;
      else return null;
    }
    return pairs;
  }

  function pick(rec, re) {
    for (const [k, v] of Object.entries(rec)) if (re.test(k)) return v;
    return '';
  }

  function sectionByTitle(re) {
    for (const t of document.querySelectorAll('.sapUxAPObjectPageSectionTitle')) {
      if (re.test(text(t))) return t.closest('.sapUxAPObjectPageSection') || t.parentElement;
    }
    return null;
  }

  /** "2026/2027 Fall Quarter" above a term's own table, as { year, session }, or null. */
  function termAbove(table) {
    const item = table.closest('.sapFGLI, .sapMLIB');
    for (const t of item ? item.querySelectorAll('.sapMTitle') : []) {
      const m = /^(\d{4}\s*\/\s*\d{4})\s+(.+)$/.exec(text(t));
      if (m) return { year: m[1], session: m[2] };
    }
    return null;
  }

  /** The course table, or all of them when each term has its own: Course and Grade, and per-course units or grade points. */
  function findCourses() {
    let found = null;
    for (const table of document.querySelectorAll('table.sapMListTbl')) {
      if (table.closest('#tssplus-root') || !shown(table)) continue;
      const recs = readTable(table);
      if (!recs.length) continue;
      const keys = new Set(recs.flatMap((r) => Object.keys(r)));
      const has = (re) => [...keys].some((k) => re.test(k));
      if (!has(FIELDS.code) || !has(FIELDS.grade) || !(has(FIELDS.attempted) || has(FIELDS.points))) continue;
      const courses = recs.map((r) => Object.fromEntries(Object.entries(FIELDS).map(([f, re]) => [f, pick(r, re)]))).filter((c) => c.code);
      const term = termAbove(table);
      if (!term) return found || { table, courses };
      found = found || { table, courses: [], perTerm: true };
      found.courses.push(...courses.map((c) => ({ ...c, ...term })));
    }
    return found;
  }

  /** "Undergraduate" or "Non-Degree": which record the page shows. */
  function careerShown() {
    const sec = sectionByTitle(/^academic history$/i);
    return text(sec && sec.querySelector('.sapMITBSelected .sapMITHTextContent, .sapMITBSelected .sapMITBText')) || '';
  }

  const courseKey = (c) => `${c.code}|${globalThis.TSSPlusParse.termOf(c.session, c.year).label}`;
  const keysOf = (courses) => new Set(courses.map(courseKey));

  /** TSS's whole course table as UI5 has it, shown or not: a list of courses, or null. */
  function readWholeList(byTerm) {
    let tables = [];
    const got = (e) => { try { tables = JSON.parse(e.detail) || []; } catch (_) { tables = []; } };
    document.addEventListener('tssplus:courses', got);
    document.dispatchEvent(new CustomEvent('tssplus:read-courses'));
    document.removeEventListener('tssplus:courses', got);
    for (const { heads, rows } of tables) {
      const courses = rows.map((cells) => {
        const rec = Object.fromEntries(heads.map((k, i) => [k, cells[i] || '']));
        return Object.fromEntries(Object.entries(FIELDS).map(([f, re]) => [f, pick(rec, re)]));
      }).filter((c) => c.code && c.year && c.session);
      if (covers(courses, byTerm)) return courses;
    }
    return null;
  }

  /** Is this list about the same record (not the other tab's), and at least as long? */
  function covers(courses, byTerm) {
    const keys = keysOf(courses);
    const mine = [...keysOf(byTerm)];
    return courses.length >= byTerm.length && mine.length > 0 && mine.filter((k) => keys.has(k)).length >= mine.length * 0.8;
  }

  /** The whole list, plus anything only the quarters have; a grade the quarters show wins. */
  function together(byTerm, whole) {
    const shown = new Map(byTerm.map((c) => [courseKey(c), c]));
    const keys = keysOf(whole);
    return [
      ...whole.map((c) => {
        const o = shown.get(courseKey(c));
        return o ? { ...c, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v)) } : c;
      }),
      ...byTerm.filter((c) => !keys.has(courseKey(c)))
    ];
  }

  /** Units earned elsewhere (AP, other colleges), from External Work's "Total Credits". */
  function transferUnits() {
    return sectionRecords(/^external work$/i).reduce((sum, r) => sum + (parseFloat(pick(r, /^total credits?$/i)) || 0), 0);
  }

  function student() {
    const title = document.querySelector('.sapUxAPObjectPageHeaderTitle');
    const name = text(title && title.querySelector('[role=heading]'));
    const id = text(title && (title.querySelector('.sapFDynamicPageTitleExpanded') || title.querySelector('.sapFDynamicPageTitleSnapped')));
    const status = {};
    for (const st of document.querySelectorAll('.sapUxAPObjectPageHeaderDetails .sapMObjStatus, .sapFDynamicPageHeader .sapMObjStatus')) {
      const k = label(st.querySelector('.sapMObjStatusTitle'));
      const v = text(st.querySelector('.sapMObjStatusText'));
      if (k && v && !status[k]) status[k] = v;
    }
    const get = (re) => Object.entries(status).find(([k]) => re.test(k))?.[1] || '';
    return { name, id: /\d{5,}/.test(id) ? id : '', program: get(/^program type$/i), college: get(/^college$/i), major: get(/^major/i), minor: get(/^minor/i) };
  }

  function sectionRecords(titleRe) {
    const sec = sectionByTitle(titleRe);
    const table = sec && sec.querySelector('table.sapMListTbl');
    return table ? readTable(table) : [];
  }

  /** The TSS "future release" note in a section, if it is still there. */
  function placeholder(section, re) {
    if (!section) return null;
    return [...section.querySelectorAll('.sapMMsgStrip')].find((s) => re.test(text(s))) || null;
  }

  TSSPlus.register({
    name: 'history',
    setting: 'gpa',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.history = this;
      this.whatIf = [];
      this.sig = {};
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
    },
    stop() {
      this.unsub && this.unsub();
      clearInterval(this.lookTimer);
      if (this.switching) document.dispatchEvent(new CustomEvent('tssplus:history-view', { detail: 'By Quarter' }));
      this.switching = false;
      this.clear();
      delete this.ctx.features.history;
    },
    update() {
      this.apply();
    },

    clear() {
      this.restoreRows();
      document.querySelectorAll('[data-tssp-ah]').forEach((el) => el.remove());
      this.ctx.unhideAll(REASON);
      document.querySelectorAll('[data-tssp-dup]').forEach((el) => el.removeAttribute('data-tssp-dup'));
      this.sig = {};
    },

    /** True on Academic History once its courses are on screen. */
    get available() {
      return Boolean(this.found);
    },

    apply() {
      if (!document.body || this.switching) return;
      this.found = findCourses();
      if (this.found) this.complete();
      if (!this.found) {
        if (document.querySelector('[data-tssp-ah]')) this.clear();
        return;
      }
      const P = globalThis.TSSPlusParse;
      if (!this.found.perTerm) this.sortRows(this.found.table); // terms with their own tables are in order already
      this.summary = P.summarizeHistory(this.found.courses);
      this.transfer = transferUnits();
      const historySec = sectionByTitle(/^academic history$/i) || this.found.table.closest('.sapUxAPObjectPageSection');
      this.career = text(historySec && historySec.querySelector('.sapMITBSelected .sapMITHTextContent, .sapMITBSelected .sapMITBText')) || '';

      // Above the courses: in place of the "term summaries" note, or just above the table.
      const termNote = placeholder(historySec, /term summar/i);
      const termAnchor = termNote || this.found.table.closest('.sapMPanel') || this.found.table.closest('.sapMList') || this.found.table;
      this.place('terms', termAnchor, Boolean(termNote), () => this.renderTerms());

      this.dedupeNotes(this.found.table.closest('.sapUxAPObjectPageLayout') || document.body);

      // Cumulative Summary: only where TSS still shows its placeholder.
      const cumNote = placeholder(sectionByTitle(/^cumulative summary$/i), /future release/i);
      if (cumNote) this.place('cumulative', cumNote, true, () => this.renderCumulative());
      else document.querySelector('[data-tssp-ah="cumulative"]')?.remove();
    },

    /** Computers: makes the quarters' courses whole from TSS's own course table (see the top). */
    complete() {
      const P = globalThis.TSSPlusParse;
      const { found } = this;
      const career = careerShown();
      this.whole = this.whole || {};
      this.left = [];
      this.unsure = false;
      if (!found.perTerm) {
        // "By Course" is showing: remember it for when you go back to "By Quarter".
        if (found.courses.length && found.courses.every((c) => c.year && c.session)) this.whole[career] = found.courses;
        return;
      }
      const byTerm = found.courses;
      const terms = new Set(byTerm.map((c) => P.termOf(c.session, c.year).label));
      let whole = readWholeList(byTerm);
      if (whole) this.whole[career] = whole;
      else if (this.whole[career] && covers(this.whole[career], byTerm)) {
        // Read a while ago: only for quarters TSS leaves out, so a course you dropped since does not come back.
        whole = this.whole[career].filter((c) => !terms.has(P.termOf(c.session, c.year).label));
      }
      if (!whole) {
        this.unsure = true;
        this.lookByCourse(career);
        return;
      }
      found.courses = together(byTerm, whole);
      this.left = [...new Set(found.courses.map((c) => P.termOf(c.session, c.year).label))].filter((t) => !terms.has(t));
    },

    /** Switches TSS to "By Course", reads its table and switches back; once per record. */
    lookByCourse(career) {
      this.looked = this.looked || new Set();
      const buttons = [...document.querySelectorAll('.sapMSegBBtn')].filter((b) => shown(b) && /^By (Quarter|Course)$/.test(text(b)));
      const quarter = buttons.find((b) => text(b) === 'By Quarter');
      if (this.looked.has(career) || buttons.length !== 2 || !quarter.classList.contains('sapMSegBBtnSel')) return;
      this.looked.add(career);
      this.switching = true;
      const view = (name) => document.dispatchEvent(new CustomEvent('tssplus:history-view', { detail: name }));
      const began = Date.now();
      let size = -1;
      view('By Course');
      this.lookTimer = setInterval(() => {
        const now = careerShown() === career ? findCourses() : null;
        const list = now && !now.perTerm ? now.courses : [];
        // The same length twice in a row: TSS is done filling it.
        const settled = list.length > 0 && list.length === size;
        size = list.length;
        if (settled) this.whole[career] = list;
        if (!settled && Date.now() - began < LOOK_MS) return;
        clearInterval(this.lookTimer);
        view('By Quarter');
        this.lookTimer = setTimeout(() => {
          this.switching = false;
          this.apply();
        }, 300);
      }, 150);
    },

    /**
     * TSS shows some notes twice in a row ("Degrees awarded at UC San Diego will be
     * available in a future release." in Degrees Awarded): the repeat is put away.
     */
    dedupeNotes(root) {
      const seen = new Set();
      for (const strip of root.querySelectorAll('.sapMMsgStrip')) {
        const hiddenBy = strip.getAttribute('data-tssp-hide');
        const mine = strip.hasAttribute('data-tssp-dup');
        if (hiddenBy && !mine) continue; // put away for another reason
        const sec = strip.closest('.sapUxAPObjectPageSection');
        const key = `${sec ? sec.id : ''}|${text(strip)}`;
        const dup = seen.has(key);
        seen.add(key);
        if (dup && !mine) {
          this.ctx.hideEl(strip, REASON);
          strip.setAttribute('data-tssp-dup', '');
        } else if (!dup && mine) {
          strip.removeAttribute('data-tssp-dup');
          this.ctx.unhideEl(strip);
        }
      }
    },

    /**
     * Newest term first, then by subject and number, like the transcript.
     * Each row keeps its pop-in row with it. Rows are stamped with the order
     * TSS gave them so restoreRows can put them back. Does nothing when the
     * rows are already in order, so moving them does not loop.
     */
    sortRows(table) {
      const pairs = rowPairs(table);
      if (!pairs || pairs.length < 2) return;
      const recs = readTable(table);
      if (recs.length !== pairs.length) return;
      this.rowSeq = this.rowSeq || 0;
      const items = pairs.map((p, i) => {
        if (!p.row.hasAttribute('data-tssp-ah-idx')) p.row.setAttribute('data-tssp-ah-idx', String(this.rowSeq++));
        return { ...p, i, c: { code: pick(recs[i], FIELDS.code), session: pick(recs[i], FIELDS.session), year: pick(recs[i], FIELDS.year) } };
      });
      const sorted = [...items].sort((a, b) => globalThis.TSSPlusParse.compareCourses(a.c, b.c) || a.i - b.i);
      if (sorted.every((it, i) => it === items[i])) return;
      const body = table.tBodies[0];
      for (const it of sorted) {
        body.appendChild(it.row);
        if (it.sub) body.appendChild(it.sub);
      }
      this.sortedTable = table;
    },

    /** Puts the course rows back in the order TSS showed them. */
    restoreRows() {
      const table = this.sortedTable;
      this.sortedTable = null;
      const pairs = table && table.isConnected && rowPairs(table);
      if (!pairs) return;
      const idx = (p) => Number(p.row.getAttribute('data-tssp-ah-idx') ?? Infinity);
      const body = table.tBodies[0];
      for (const p of [...pairs].sort((a, b) => idx(a) - idx(b))) {
        body.appendChild(p.row);
        if (p.sub) body.appendChild(p.sub);
      }
    },

    /** Puts a box after a TSS note (hiding the note) or before an element, re-rendering only when its numbers change. */
    place(kind, anchor, replacesNote, render) {
      let box = document.querySelector(`[data-tssp-ah="${kind}"]`);
      const sig = JSON.stringify([this.summary, this.career, this.transfer, this.left, this.unsure, kind === 'cumulative' ? this.whatIf : null]);
      const where = replacesNote ? anchor.nextElementSibling : anchor.previousElementSibling;
      if (box && where !== box) {
        box.remove();
        box = null;
      }
      if (!box || this.sig[kind] !== sig) {
        const fresh = render();
        fresh.setAttribute('data-tssp-ah', kind);
        if (box) box.replaceWith(fresh);
        else if (replacesNote) anchor.after(fresh);
        else anchor.before(fresh);
        this.sig[kind] = sig;
      }
      if (replacesNote && anchor.getAttribute('data-tssp-hide') !== REASON) this.ctx.hideEl(anchor, REASON);
    },

    renderTerms() {
      const { h } = this.ctx;
      const s = this.summary;
      const gpa = s.letter.gpa;
      const terms = s.terms;
      return h('div', { class: 'tssp-ah' },
        h('div', { class: 'tssp-ah-top' },
          h('div', { class: 'tssp-ah-gpa' },
            h('span', { class: 'tssp-ah-big' }, gpa == null ? 'No GPA yet' : gpa.toFixed(3)),
            h('span', { class: 'tssp-ah-label' }, [gpa == null ? '' : 'GPA', this.career].filter(Boolean).join(' · ')),
            h('span', { class: 'tssp-ah-sub' }, `${fmtUnits(s.total.passed)} units passed · ${fmtUnits(s.letter.gpaUnits)} GPA units${this.withTransfer() ? ` · ${this.withTransfer()} with transfer credit` : ''}`)),
          h('button', { type: 'button', class: 'tssp-ah-btn', onclick: () => this.downloadPdf() }, 'Transcript PDF')),
        h('div', { class: 'tssp-ah-terms', role: 'list' }, terms.map((t) => {
          const pending = t.courses.every((c) => !c.grade);
          return h('div', { class: 'tssp-ah-term', role: 'listitem' },
            h('span', { class: 'tssp-ah-term-name' }, t.label),
            h('span', { class: 'tssp-ah-term-nums' }, pending ? `${t.courses.length} course${t.courses.length === 1 ? '' : 's'} in progress`
              : [`${fmtUnits(t.passed)} units`, t.gpa == null ? 'P/NP only' : `GPA ${t.gpa.toFixed(3)}`,
                t.courses.some((c) => !c.grade) ? `${t.courses.filter((c) => !c.grade).length} in progress` : ''].filter(Boolean).join(' · ')),
            (this.left || []).includes(t.label) ? h('span', { class: 'tssp-ah-left' },
              `${t.courses.map((c) => `${c.code} ${c.grade || 'in progress'}`).join(', ')}. TSS leaves this quarter out of the list below.`) : null);
        })),
        this.unsure ? h('div', { class: 'tssp-ah-note tssp-ah-unsure' }, 'TSS\'s By Quarter list can leave a quarter out. If one is missing, press By Course below and TS+ will count everything.') : null,
        h('div', { class: 'tssp-ah-note' }, 'Calculated by TS+ from the courses below, using TSS\'s grade points. Not an official GPA.'));
    },

    /** "60.5": UC San Diego units and transfer credit together, as the degree audit counts them; '' without any. */
    withTransfer() {
      return this.transfer > 0 && !/non-degree/i.test(this.career) ? fmtUnits(Math.round((this.summary.total.passed + this.transfer) * 100) / 100) : '';
    },

    renderCumulative() {
      const { h } = this.ctx;
      const s = this.summary;
      const row = (name, b, cls) => h('tr', { class: cls || '' }, h('th', { scope: 'row' }, name),
        h('td', {}, b.attempted.toFixed(2)), h('td', {}, b.passed.toFixed(2)), h('td', {}, b.gpaUnits.toFixed(2)),
        h('td', { class: 'tssp-ah-pts' }, b.points.toFixed(2)), h('td', {}, b.gpa == null ? '0.000' : b.gpa.toFixed(3)));
      const projected = globalThis.TSSPlusParse.whatIfGpa(s, this.whatIf);
      const setWhatIf = (list) => {
        this.whatIf = list;
        this.apply();
      };
      return h('div', { class: 'tssp-ah' },
        h('table', { class: 'tssp-ah-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Grade option'), h('th', {}, 'Attempted'), h('th', {}, 'Passed'), h('th', {}, 'GPA units'),
            h('th', { class: 'tssp-ah-pts' }, 'Grade points'), h('th', {}, 'GPA'))),
          h('tbody', {}, row('Letter', s.letter), row('P/NP', s.pnp), row('Total', s.total, 'tssp-ah-total'))),
        h('div', { class: 'tssp-ah-sub' }, `Upper division units passed: ${s.upperPassed.toFixed(2)}`),
        this.withTransfer() ? h('div', { class: 'tssp-ah-sub' }, `With transfer credit (${fmtUnits(this.transfer)} units): ${this.withTransfer()} units`) : null,
        h('details', { class: 'tssp-ah-whatif', open: this.whatIf.length > 0 },
          h('summary', {}, 'What if?'),
          h('p', { class: 'tssp-ah-note' }, 'Add courses you are taking or planning, with the grade you expect, to see your GPA after them.'),
          this.whatIf.map((w, i) => h('div', { class: 'tssp-ah-wirow' },
            h('select', { 'aria-label': 'Units', onchange: (e) => setWhatIf(this.whatIf.map((x, j) => (j === i ? { ...x, units: Number(e.target.value) } : x))) },
              UNIT_CHOICES.map((u) => h('option', { value: String(u), selected: u === w.units }, `${u} units`))),
            h('select', { 'aria-label': 'Grade', onchange: (e) => setWhatIf(this.whatIf.map((x, j) => (j === i ? { ...x, grade: e.target.value } : x))) },
              WHAT_IF_GRADES.map((g) => h('option', { value: g, selected: g === w.grade }, g))),
            h('button', { type: 'button', class: 'tssp-ah-x', 'aria-label': 'Remove', onclick: () => setWhatIf(this.whatIf.filter((_, j) => j !== i)) }, '×'))),
          h('div', { class: 'tssp-ah-wirow' },
            h('button', { type: 'button', class: 'tssp-ah-btn tssp-ah-ghost', onclick: () => setWhatIf([...this.whatIf, { units: 4, grade: 'A' }]) }, 'Add a course'),
            this.whatIf.length ? h('span', { class: 'tssp-ah-result' }, `GPA with these: ${projected == null ? 'n/a' : projected.toFixed(3)}`) : null)),
        h('div', { class: 'tssp-ah-top' },
          h('div', { class: 'tssp-ah-note' }, 'Calculated by TS+ from Academic History. Not an official record.'),
          h('button', { type: 'button', class: 'tssp-ah-btn', onclick: () => this.downloadPdf() }, 'Transcript PDF')));
    },

    /** Builds the unofficial transcript and saves it. */
    downloadPdf() {
      try {
        if (!this.found) this.apply();
        if (!this.found) {
          this.ctx.toast('Open My Academic History first.');
          return;
        }
        const ext = sectionRecords(/^external work$/i).map((r) => ({ school: pick(r, /school|entity/i), credits: pick(r, /credit/i), date: pick(r, /date/i) })).filter((e) => e.school);
        const events = sectionRecords(/^academic events$/i).map((r) => ({ name: pick(r, /event/i), date: pick(r, /begin date|^date$/i) })).filter((e) => e.name);
        const now = new Date();
        const bytes = globalThis.TSSPlusTranscript.build({
          student: student(), career: this.career, created: now, summary: this.summary, withTransfer: this.withTransfer(), external: ext, events
        });
        const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const name = `academic-history-${day}.pdf`;
        this.ctx.download(name, bytes, 'application/pdf');
        this.lastPdf = bytes;
        this.ctx.toast(this.unsure ? `Saved ${name}. TSS can leave a quarter out of its By Quarter list: check that yours are all there.` : `Saved ${name} to your downloads. It is unofficial, like TritonLink's was.`, { id: 'transcript', timeout: 5000 });
      } catch (e) {
        console.warn('[TS+] transcript PDF failed', e);
        this.ctx.toast('Could not make the transcript PDF on this page.', { id: 'transcript' });
      }
    }
  });

  function fmtUnits(n) {
    return String(Math.round(n * 100) / 100);
  }
})();
