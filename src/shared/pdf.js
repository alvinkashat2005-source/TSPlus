/*
 * A small PDF writer for TS+ (no libraries, no network): pages of text, lines
 * and filled boxes in the standard Helvetica fonts, which every PDF reader
 * has built in. Used for the unofficial transcript on Academic History.
 *
 * Coordinates are in points (1/72 inch) from the top-left of the page.
 * Text is encoded as WinAnsi (Latin-1 plus curly quotes and dashes);
 * other characters become "?".
 */
(function (root) {
  // Helvetica and Helvetica-Bold advance widths (per 1000 em) for codes 32 to 255.
  const W_REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,0,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,0,737,552,400,549,333,333,333,576,537,333,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,549,611,556,556,556,556,500,556,500];
  const W_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,0,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,0,737,552,400,549,333,333,333,576,556,333,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,549,611,611,611,611,611,556,611,556];
  const WIN = { 0x20ac: 128, 0x201a: 130, 0x192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x2c6: 136, 0x2030: 137,
    0x160: 138, 0x2039: 139, 0x152: 140, 0x17d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149,
    0x2013: 150, 0x2014: 151, 0x2dc: 152, 0x2122: 153, 0x161: 154, 0x203a: 155, 0x153: 156, 0x17e: 158, 0x178: 159 };

  /** Unicode text to WinAnsi byte codes. */
  function encode(str) {
    const out = [];
    for (const ch of String(str ?? '')) {
      const u = ch.codePointAt(0);
      if (u === 9 || u === 10 || u === 13) out.push(32);
      else if ((u >= 32 && u < 127) || (u >= 160 && u < 256)) out.push(u);
      else if (WIN[u]) out.push(WIN[u]);
      else out.push(63);
    }
    return out;
  }

  function measure(str, size, bold) {
    const table = bold ? W_BOLD : W_REG;
    let w = 0;
    for (const c of encode(str)) w += table[c - 32] || 556;
    return (w * size) / 1000;
  }

  /** Splits text into lines no wider than `width`, breaking at spaces (or inside very long words). */
  function wrap(str, width, size, bold) {
    const lines = [];
    for (const para of String(str ?? '').split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? line + ' ' + word : word;
        if (measure(next, size, bold) <= width) {
          line = next;
          continue;
        }
        if (line) lines.push(line);
        line = word;
        while (measure(line, size, bold) > width && line.length > 1) {
          let cut = line.length - 1;
          while (cut > 1 && measure(line.slice(0, cut), size, bold) > width) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
      lines.push(line);
    }
    return lines;
  }

  const num = (n) => (Math.round(n * 100) / 100).toString();
  const rgb = (c) => (c || [0, 0, 0]).map((v) => num(v / 255)).join(' ');
  function pdfString(str) {
    return '(' + encode(str).map((c) => (c === 40 || c === 41 || c === 92 ? '\\' + String.fromCharCode(c)
      : c < 32 || c > 126 ? '\\' + c.toString(8).padStart(3, '0') : String.fromCharCode(c))).join('') + ')';
  }

  function create({ width = 612, height = 792 } = {}) {
    const pages = [];
    let ops = null;
    const doc = {
      width, height,
      get pageCount() { return pages.length; },
      addPage() {
        ops = [];
        pages.push(ops);
        return doc;
      },
      /** Draws on an earlier page (1-based), e.g. for "page 1 of 3" footers. */
      onPage(n) {
        ops = pages[n - 1];
        return doc;
      },
      measure,
      wrap,
      text(str, x, y, { size = 10, bold = false, color, align = 'left', angle = 0 } = {}) {
        const w = measure(str, size, bold);
        const dx = align === 'right' ? -w : align === 'center' ? -w / 2 : 0;
        const py = height - y;
        let m;
        if (angle) {
          const a = (angle * Math.PI) / 180;
          const [c, s] = [Math.cos(a), Math.sin(a)];
          m = `${num(c)} ${num(s)} ${num(-s)} ${num(c)} ${num(x + dx * c)} ${num(py + dx * s)}`;
        } else m = `1 0 0 1 ${num(x + dx)} ${num(py)}`;
        ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${m} Tm ${pdfString(str)} Tj ET`);
        return w;
      },
      rect(x, y, w, h, { fill, stroke, lineWidth = 0.5 } = {}) {
        const box = `${num(x)} ${num(height - y - h)} ${num(w)} ${num(h)} re`;
        if (fill && stroke) ops.push(`${rgb(fill)} rg ${rgb(stroke)} RG ${num(lineWidth)} w ${box} B`);
        else if (fill) ops.push(`${rgb(fill)} rg ${box} f`);
        else ops.push(`${rgb(stroke)} RG ${num(lineWidth)} w ${box} S`);
      },
      line(x1, y1, x2, y2, { color, lineWidth = 0.5 } = {}) {
        ops.push(`${rgb(color)} RG ${num(lineWidth)} w ${num(x1)} ${num(height - y1)} m ${num(x2)} ${num(height - y2)} l S`);
      },
      /** The finished file. */
      bytes() {
        const objs = [];
        const add = (body) => objs.push(body) && objs.length;
        const catalog = add('');
        const pagesObj = add('');
        const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
        const kids = [];
        for (const p of pages) {
          const stream = p.join('\n');
          const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
          kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${width} ${height}] ` +
            `/Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`));
        }
        objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
        objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
        // Every character in the file is a single byte (text was escaped above), so string length = byte offset.
        let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
        const offsets = [];
        objs.forEach((body, i) => {
          offsets.push(out.length);
          out += `${i + 1} 0 obj\n${body}\nendobj\n`;
        });
        const xref = out.length;
        out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
        out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        const bytes = new Uint8Array(out.length);
        for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
        return bytes;
      }
    };
    return doc;
  }

  const api = { create, measure, wrap, encode };
  root.TSSPlusPdf = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
