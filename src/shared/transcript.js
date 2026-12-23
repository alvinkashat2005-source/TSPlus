/*
 * Unofficial transcript PDF, laid out like the "Academic History" PDF the old
 * TritonLink made: general information, cumulative summary, courses by term
 * with term totals, transfer credit and academic events, with a "Not an
 * Official Transcript" watermark on every page.
 *
 * build(data) -> Uint8Array, where data is:
 *   { student: { name, id, program, college, major, minor }, career, created: Date,
 *     summary: TSSPlusParse.summarizeHistory(...), external: [{ school, credits, date }],
 *     events: [{ name, date }] }
 */
(function (root) {
  const PAGE_W = 612;
  const PAGE_H = 792;
  const M = 40; // side margin
  const BOTTOM = PAGE_H - 56;
  const GOLD = [214, 150, 0];
  const GREY_FILL = [220, 220, 220];
  const RULE = [0, 0, 0];
  const MUTED = [120, 120, 120];

  const pad2 = (n) => String(n).padStart(2, '0');
  const f2 = (n) => (n == null ? '' : Number(n).toFixed(2));
  const f3 = (n) => (n == null ? '0.000' : Number(n).toFixed(3));

  function stamp(d) {
    return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function build(data) {
    const pdf = root.TSSPlusPdf.create({ width: PAGE_W, height: PAGE_H });
    let y = 0;

    const newPage = () => {
      pdf.addPage();
      // Watermark first, so the transcript draws over it.
      pdf.text('Not an Official Transcript', PAGE_W / 2 - 10, PAGE_H / 2 + 40, { size: 58, color: [228, 228, 228], align: 'center', angle: 52 });
      y = 48;
    };
    const ensure = (h) => {
      if (y + h > BOTTOM) {
        newPage();
        return true;
      }
      return false;
    };
    const heading = (str, size = 12, color) => {
      ensure(size + 28);
      y += size + 6;
      pdf.text(str, PAGE_W / 2, y, { size, bold: true, align: 'center', color });
      y += 8;
    };

    /**
     * A table. cols: [{ title, w, align }]; rows: arrays of cell strings.
     * `boxed` draws cell borders and shades rows, like the course tables.
     */
    const table = (cols, rows, { boxed = true, size = 9, headerSize = 9 } = {}) => {
      const x0 = M;
      const lineH = size + 2;
      const drawHeader = () => {
        const titleLines = cols.map((c) => pdf.wrap(c.title, c.w - 6, headerSize, true));
        const h = Math.max(...titleLines.map((l) => l.length)) * (headerSize + 2) + 6;
        let x = x0;
        cols.forEach((c, i) => {
          if (boxed) pdf.rect(x, y, c.w, h, { stroke: RULE });
          titleLines[i].forEach((t, j) => {
            const tx = c.align === 'right' ? x + c.w - 3 : x + 3;
            pdf.text(t, tx, y + headerSize + 2 + j * (headerSize + 2), { size: headerSize, bold: true, align: c.align === 'right' ? 'right' : 'left' });
          });
          x += c.w;
        });
        y += h;
      };
      ensure(40);
      drawHeader();
      rows.forEach((row, r) => {
        const cells = cols.map((c, i) => pdf.wrap(row[i] ?? '', c.w - 6, size, false));
        const h = Math.max(...cells.map((l) => l.length)) * lineH + 5;
        if (ensure(h)) drawHeader();
        let x = x0;
        cols.forEach((c, i) => {
          if (boxed) pdf.rect(x, y, c.w, h, r % 2 === 0 ? { fill: GREY_FILL, stroke: RULE } : { stroke: RULE });
          cells[i].forEach((t, j) => {
            const tx = c.align === 'right' ? x + c.w - 3 : x + 3;
            pdf.text(t, tx, y + size + 1 + j * lineH, { size, align: c.align === 'right' ? 'right' : 'left' });
          });
          x += c.w;
        });
        y += h;
      });
    };

    newPage();
    const s = data.summary;
    const career = data.career || 'Undergraduate';

    // Title block
    y += 8;
    pdf.text('Academic History', PAGE_W / 2, y + 10, { size: 18, bold: true, align: 'center', color: GOLD });
    y += 30;
    pdf.text('***This is Not an Official Transcript***', PAGE_W / 2, y, { size: 11, bold: true, align: 'center' });
    y += 17;
    pdf.text(`Create Date: ${stamp(data.created || new Date())}`, PAGE_W / 2, y, { size: 11, bold: true, align: 'center' });
    heading('General Information');

    const st = data.student || {};
    const info = [['Student', st.name], ['TSN', st.id], ['Program', st.program || career], ['College', st.college], ['Major', st.major], ['Minor', st.minor]]
      .filter(([, v]) => v && String(v).trim());
    for (const [label, value] of info) {
      y += 14;
      pdf.text(`${label}:`, 205, y, { size: 10, bold: true, align: 'right' });
      pdf.text(String(value), 210, y, { size: 10, bold: true });
    }
    y += 6;

    // Cumulative summary
    heading('Cumulative Summary');
    const sumCols = [
      { title: 'Grade Option', w: 80, align: 'right' }, { title: 'UC Units Attempted', w: 112, align: 'right' },
      { title: 'Units Passed', w: 82, align: 'right' }, { title: 'GPA Units', w: 78, align: 'right' },
      { title: 'Grade Points', w: 90, align: 'right' }, { title: 'GPA', w: 90, align: 'right' }
    ];
    const sumRow = (name, b) => [name, f2(b.attempted), f2(b.passed), f2(b.gpaUnits), f2(b.points), f3(b.gpa)];
    table(sumCols, [sumRow('Letter', s.letter), sumRow('P/NP', s.pnp), sumRow('TOTAL', s.total)], { boxed: false, size: 10, headerSize: 10 });
    y += 14;
    pdf.text(`Total UCSD Upper Division Units Passed: ${f2(s.upperPassed)}`, M, y, { size: 9, bold: true });
    y += 18;
    for (const line of pdf.wrap('All units are quarter units. TS+ calculated these totals from the courses TSS lists under Academic History' +
      (data.career ? ` (${data.career})` : '') + (data.external && data.external.length ? ' and the credits under External Work. Units passed include transfer credit; units attempted and the GPA are UC only' : '') + '. They may differ from your official record, for example after repeated courses or other adjustments.', PAGE_W - 2 * M, 9, false)) {
      pdf.text(line, M, y, { size: 9 });
      y += 11;
    }

    // Courses by term
    heading(`UCSD ${career} Courses by Term`);
    const courseCols = [
      { title: 'Subject', w: 62 }, { title: 'Course', w: 62 }, { title: 'Course Title', w: 236 },
      { title: 'Units', w: 52, align: 'right' }, { title: 'Grade', w: 50 }, { title: 'Points', w: 70, align: 'right' }
    ];
    for (const term of s.terms) {
      // Keep a term's courses and totals on one page when they fit on one.
      const rowsH = term.courses.reduce((h, c) => h + pdf.wrap(c.title, 230, 9, false).length * 11 + 5, 0);
      const termH = 40 + rowsH + 60;
      if (termH <= BOTTOM - 48) ensure(termH);
      else ensure(110);
      y += 16;
      pdf.text(`Term: ${term.short || term.label}`, M, y, { size: 11, bold: true });
      y += 3;
      pdf.line(M, y, M + pdf.measure(`Term: ${term.short || term.label}`, 11, true), y, { lineWidth: 0.8 });
      y += 2;
      table(courseCols, term.courses.map((c) => [c.subject, c.number, c.title, f2(c.attempted), c.grade || '', c.points == null ? '' : f2(c.points)]));
      ensure(46);
      y += 14;
      const left = M + 160;
      const right = M + 370;
      const pair = (label, value, x, yy) => {
        pdf.text(label, x, yy, { size: 9 });
        pdf.text(value, x + 150, yy, { size: 9, align: 'right' });
      };
      pair('Term Units Passed:', f2(term.passed), left, y);
      pair('Term GPA:', f3(term.gpa), right, y);
      pair('Term Grade Points:', f2(term.points), left, y + 12);
      pair('Term GPA Units:', f2(term.gpaUnits), left, y + 24);
      y += 30;
    }
    if (s.inProgress) {
      ensure(20);
      y += 12;
      pdf.text(`${s.inProgress} course${s.inProgress === 1 ? '' : 's'} without a final grade yet ${s.inProgress === 1 ? 'is' : 'are'} not counted in the totals.`, M, y, { size: 9, color: MUTED });
      y += 6;
    }

    // Transfer credit and events, when TSS showed them
    if (data.external && data.external.length) {
      heading('Transfer Credit');
      table([{ title: 'Entity Name', w: 300 }, { title: 'Issue Date', w: 120 }, { title: 'Credit', w: 112, align: 'right' }],
        data.external.map((e) => [e.school, e.date || '', e.credits || '']));
    }
    if (data.events && data.events.length) {
      heading('Academic Events');
      table([{ title: 'Event', w: 412 }, { title: 'Date', w: 120 }], data.events.map((e) => [e.name, e.date || '']), { boxed: false });
    }

    // Footers
    const n = pdf.pageCount;
    for (let i = 1; i <= n; i++) {
      pdf.onPage(i);
      pdf.text(`page ${i} of ${n}`, PAGE_W / 2, PAGE_H - 28, { size: 9, color: MUTED, align: 'center' });
      pdf.text('Made by TS+ from TSS. Not an official UC San Diego document.', M, PAGE_H - 28, { size: 7, color: MUTED });
    }
    return pdf.bytes();
  }

  const api = { build };
  root.TSSPlusTranscript = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
