/*
 * "Report a layout problem": saves a text outline of the current TSS page
 * (element types, SAP class names, sizes, colors) so layout and dark mode
 * problems can be fixed without access to a UCSD login.
 *
 * Privacy: page text is masked ("Xxxxx 00") except short interface labels
 * such as section titles, buttons and column headers. Form values, table
 * cells, names and grades never appear in the file.
 */
(function () {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'WBR']);
  // Interface chrome whose words are safe and useful to keep.
  const LABEL_SEL = '.sapMTitle, .sapFCardTitle, .sapMPanelHdr, .sapMGTHdrTxt, .sapUshellTileBaseTitle, .sapMBtnContent, ' +
    '.sapMITBText, .sapMLabel, .sapMColumnHeader, th, [role=columnheader], [role=tab], [role=heading], h1, h2, h3, h4, h5, h6, button, label';
  const MAX_LINES = 6000;

  function mask(text) {
    return text.replace(/[A-Za-z]/g, (c) => (c === c.toUpperCase() ? 'X' : 'x')).replace(/\d/g, '0');
  }

  function directText(el) {
    let t = '';
    for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) t += n.data;
    return t.replace(/\s+/g, ' ').trim();
  }

  function isLabel(el) {
    return el.matches(LABEL_SEL) || Boolean(el.closest(LABEL_SEL));
  }

  function shownText(el) {
    const t = directText(el);
    if (!t) return '';
    // Keep short interface labels; mask everything else, and mask anything that looks personal.
    const personal = /@|\d{5,}|welcome|hello|hi,/i.test(t);
    return isLabel(el) && t.length <= 40 && !personal ? t : mask(t.slice(0, 40));
  }

  function build(ctx) {
    const lines = [];
    const s = ctx.settings;
    lines.push(
      'TS+ page snapshot (text masked except interface labels)',
      `TS+ ${chrome.runtime.getManifest().version}`,
      `Page: ${location.origin}${location.pathname}${location.hash.split('?')[0]}`,
      `Viewport: ${innerWidth}x${innerHeight} @${devicePixelRatio}x, touch=${ctx.isTouch()}`,
      `Browser: ${navigator.userAgent}`,
      `Settings: theme=${s.theme} compact=${s.compact} textScale=${s.textScale} tritonColors=${s.tritonColors}`,
      `<html> classes: ${document.documentElement.className}`,
      `<body> classes: ${document.body.className}`,
      `UI5 theme links: ${[...document.querySelectorAll('link[id^="sap-ui-theme"]')].map((l) => l.href.replace(/^.*\/themes\//, 'themes/')).join(', ') || 'none'}`,
      ''
    );

    const walk = (el, depth) => {
      if (lines.length >= MAX_LINES || depth > 70 || SKIP.has(el.tagName) || el.id === 'tssplus-root') return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') return;
      const r = el.getBoundingClientRect();
      const tag = el.tagName.toLowerCase();
      let line = '  '.repeat(depth) + tag;
      if (el.id) line += '#' + el.id.slice(0, 60);
      const cls = [...el.classList].slice(0, 10);
      if (cls.length) line += '.' + cls.join('.');
      const role = el.getAttribute('role');
      if (role) line += ` [role=${role}]`;
      line += ` ${Math.round(r.width)}x${Math.round(r.height)}`;
      if (cs.position === 'fixed' || cs.position === 'sticky') line += ` pos=${cs.position}`;
      if (cs.visibility === 'hidden') line += ' hidden';
      if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') line += ` bg=${cs.backgroundColor}`;
      if (cs.backgroundImage !== 'none') line += ' bgimg';
      const text = shownText(el);
      if (text) line += ` fg=${cs.color} "${text}"`;
      if (el.hasAttribute('data-tssp-hidden')) line += ' (hidden by TS+)';
      lines.push(line);
      if (tag === 'svg') return;
      if (tag === 'iframe') {
        try {
          if (el.contentDocument && el.contentDocument.body) walk(el.contentDocument.body, depth + 1);
        } catch (_) {
          lines.push('  '.repeat(depth + 1) + '(cross-origin frame)');
        }
        return;
      }
      for (const child of el.children) walk(child, depth + 1);
    };
    walk(document.body, 0);
    if (lines.length >= MAX_LINES) lines.push('... (truncated)');
    return lines.join('\n') + '\n';
  }

  TSSPlus.register({
    name: 'snapshot',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.snapshot = this;
    },
    save() {
      const text = build(this.ctx);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      this.ctx.download(`tssplus-snapshot-${stamp}.txt`, text);
      this.ctx.toast('Saved a page snapshot to your downloads. Send that file to whoever is fixing TS+.', { id: 'snapshot', timeout: 7000 });
      return text;
    }
  });

  globalThis.TSSPlusSnapshot = build;
})();
