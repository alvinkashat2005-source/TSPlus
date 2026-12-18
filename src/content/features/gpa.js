/*
 * GPA calculator. TSS's Academic History does not show a GPA, so this reads
 * courses, units and grades off the page and computes it, with "what if"
 * rows for planned courses.
 */
(function () {
  const KEY = 'gpa';
  const GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F', 'P', 'NP', 'S', 'U', 'W', 'I', 'IP'];
  const ROW_SELECTOR = 'tr, [role=row], .sapMLIB, .sapMListTblRow, .sapMObjLItem, [role=listitem]';
  const CELL_SELECTOR = 'td, [role=gridcell], [role=cell], .sapMListTblCell';
  const TERM_RE = /\b(Fall|Winter|Spring|Summer)(?:\s+Session\s*(?:I{1,2}|[12]))?\s+(?:Quarter\s+)?(\d{4})\b/i;
  const HEADING_SELECTOR = 'h1, h2, h3, h4, .sapMTitle, .sapMPanelHdr, [role=heading], .sapMObjectHeaderTitle';

  function cellsOf(row) {
    const cells = [...row.querySelectorAll(CELL_SELECTOR)].filter((c) => !c.querySelector(CELL_SELECTOR));
    return cells.map((c) => (c.innerText || c.textContent || '').trim()).filter(Boolean);
  }

  /** Reads grade rows from the page: [{ code, title, units, grade, term }]. */
  function scan(docs) {
    const P = globalThis.TSSPlusParse;
    const out = new Map();
    for (const doc of docs) {
      let term = '';
      for (const node of doc.querySelectorAll(`${ROW_SELECTOR}, ${HEADING_SELECTOR}`)) {
        if (node.closest('#tssplus-root')) continue;
        const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
        if (!node.matches(ROW_SELECTOR)) {
          const t = text.match(TERM_RE);
          if (t) term = `${t[1][0].toUpperCase()}${t[1].slice(1).toLowerCase()} ${t[2]}`;
          continue;
        }
        if (node.querySelector(ROW_SELECTOR) || text.length > 600) continue;
        const rowTerm = text.match(TERM_RE);
        if (rowTerm) term = `${rowTerm[1][0].toUpperCase()}${rowTerm[1].slice(1).toLowerCase()} ${rowTerm[2]}`;
        const code = P.findCourseCode(text);
        if (!code) continue;

        let cells = cellsOf(node);
        if (cells.length < 2) cells = text.split(/\s+\|\s+|\s{2,}|\t/).flatMap((s) => s.split(' '));
        let grade = null;
        let units = null;
        for (let i = cells.length - 1; i >= 0; i--) {
          const c = cells[i].trim();
          if (!grade && P.isGrade(c)) grade = c.toUpperCase();
          else if (units === null && /^\d{1,2}(\.\d{1,2})?$/.test(c)) {
            const n = parseFloat(c);
            if (n > 0 && n <= 12) units = n;
          }
        }
        if (!grade || units === null) continue;
        const key = `${code}|${term}`;
        if (!out.has(key)) out.set(key, { code, units, grade, term });
      }
    }
    return [...out.values()];
  }

  TSSPlus.register({
    name: 'gpa',
    setting: 'gpa',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.gpa = this;
    },
    stop() {
      delete this.ctx.features.gpa;
    },
    async load() {
      const data = await this.ctx.store.get(KEY, { rows: [] });
      this.rows = data.rows || [];
    },
    save() {
      return this.ctx.store.set(KEY, { rows: this.rows });
    },
    async open() {
      await this.load();
      this.panel = this.ctx.openPanel({ id: 'gpa', title: 'GPA calculator', width: 640, render: (body) => this.render(body) });
    },

    render(body) {
      const { h, parse: P } = this.ctx;
      const current = P.computeGpa(this.rows.filter((r) => !r.planned));
      const projected = P.computeGpa(this.rows);
      const hasPlanned = this.rows.some((r) => r.planned);
      const fmt = (g) => (g == null ? 'n/a' : g.toFixed(3));

      const summary = h('div', { class: 'gpa-summary section' },
        h('div', { class: 'stat hero' }, h('div', { class: 'l' }, 'Current GPA'), h('div', { class: 'v' }, fmt(current.gpa))),
        h('div', { class: 'stat' }, h('div', { class: 'l' }, hasPlanned ? 'Projected GPA' : 'GPA units'),
          h('div', { class: 'v' }, hasPlanned ? fmt(projected.gpa) : String(current.gpaUnits))),
        h('div', { class: 'stat' }, h('div', { class: 'l' }, 'Total units'), h('div', { class: 'v' }, String(current.units))));

      const terms = [...new Set(this.rows.map((r) => r.term || ''))];
      const table = h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Course'), h('th', { style: { width: '70px' } }, 'Units'),
          h('th', { style: { width: '80px' } }, 'Grade'), h('th', { style: { width: '54px' }, title: 'Count toward GPA' }, 'Count'), h('th', { style: { width: '30px' } }, ''))),
        h('tbody', {}, terms.flatMap((term) => {
          const rows = this.rows.filter((r) => (r.term || '') === term);
          const termGpa = P.computeGpa(rows.filter((r) => !r.planned)).gpa;
          return [
            terms.length > 1 || term ? h('tr', {}, h('td', { colspan: 5, style: { fontWeight: 600, paddingTop: '12px' } },
              term || 'No term', termGpa != null ? h('span', { class: 'muted' }, `  ·  term GPA ${termGpa.toFixed(3)}`) : '')) : null,
            ...rows.map((r) => this.renderRow(r))
          ];
        })));

      body.append(
        summary,
        h('div', { class: 'row section' },
          h('button', { class: 'btn primary', onclick: () => this.doScan() }, '⤓ Scan Academic History'),
          h('button', { class: 'btn', onclick: () => this.addRow(false) }, '+ Add course'),
          h('button', { class: 'btn', onclick: () => this.addRow(true) }, '+ What-if course'),
          h('span', { style: { flex: 1 } }),
          h('button', {
            class: 'btn danger', disabled: !this.rows.length,
            onclick: async () => { if (confirm('Remove all rows?')) { this.rows = []; await this.save(); this.panel.rerender(); } }
          }, 'Clear')),
        this.rows.length ? table : h('div', { class: 'empty' }, 'Open "Academic History" in TSS and press "Scan Academic History", or add courses by hand.'),
        h('p', { class: 'muted', style: { marginTop: '14px' } },
          'Uses UC San Diego grade points (A+ and A = 4.0, A- = 3.7 … F = 0). P, NP, W, I and IP do not count toward GPA; P units still count toward total units. Highlighted rows are what-if courses and only affect the projected GPA. This is an estimate, not your official GPA.')
      );
    },

    renderRow(r) {
      const { h } = this.ctx;
      const update = async (patch) => {
        Object.assign(r, patch);
        await this.save();
        this.panel.rerender();
      };
      return h('tr', { class: r.planned ? 'planned' : '' },
        h('td', {}, h('input', { type: 'text', value: r.code, onchange: (e) => update({ code: e.target.value.toUpperCase() }) })),
        h('td', {}, h('input', { type: 'number', min: 0, max: 12, step: 0.5, value: r.units, onchange: (e) => update({ units: Number(e.target.value) }) })),
        h('td', {}, h('select', { onchange: (e) => update({ grade: e.target.value }) },
          GRADES.map((g) => h('option', { value: g, selected: g === r.grade }, g)))),
        h('td', { style: { textAlign: 'center' } }, h('input', { type: 'checkbox', checked: r.include !== false, onchange: (e) => update({ include: e.target.checked }) })),
        h('td', {}, h('button', { class: 'btn small danger', 'aria-label': 'Remove', onclick: async () => { this.rows = this.rows.filter((x) => x !== r); await this.save(); this.panel.rerender(); } }, '×')));
    },

    async addRow(planned) {
      this.rows.push({ id: this.ctx.uid(), code: planned ? 'PLANNED' : '', units: 4, grade: planned ? 'A' : 'A', term: planned ? 'What-if' : '', planned, include: true });
      await this.save();
      this.panel.rerender();
    },

    async doScan() {
      const found = scan(this.ctx.allDocuments());
      if (!found.length) {
        this.ctx.toast('No grades found on this page. Open Academic History in TSS (expand every term) and try again.', { id: 'gpa-scan' });
        return;
      }
      let added = 0;
      for (const f of found) {
        const existing = this.rows.find((r) => r.code === f.code && (r.term || '') === (f.term || '') && !r.planned);
        if (existing) Object.assign(existing, { units: f.units, grade: f.grade });
        else {
          this.rows.push({ id: this.ctx.uid(), planned: false, include: true, ...f });
          added++;
        }
      }
      await this.save();
      this.panel.rerender();
      this.ctx.toast(`Read ${found.length} graded course${found.length > 1 ? 's' : ''} (${added} new).`, { id: 'gpa-scan', timeout: 3000 });
    }
  });

  globalThis.TSSPlusGpaScan = scan;
})();
