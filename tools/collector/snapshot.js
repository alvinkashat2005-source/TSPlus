// A TSS page as text: its elements with classes, sizes, colors and real words, plus the page's log (page-log.js).
(function () {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'WBR']);
  const ATTRS = ['title-text', 'header-text', 'heading-text', 'subtitle-text', 'status', 'text', 'accessible-name', 'icon', 'design', 'type', 'slot', 'mode'];
  const MAX_LINES = 6000;

  function directText(el) {
    let t = '';
    for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) t += n.data;
    return t.replace(/\s+/g, ' ').trim();
  }

  /** A page's name from its address: the app and inner route, without queries and long numbers. */
  function routeKey(href) {
    const url = new URL(href);
    const [head, ...inner] = (url.hash || '#').split('&/');
    const key = (head.split('?')[0] + (inner.length ? '&/' + inner.join('&/').split('?')[0] : ''))
      .replace(/[A-Za-z0-9_-]{16,}/g, (t) => (/\d/.test(t) ? '\u2026' : t)).replace(/\d{4,}/g, (d) => '0'.repeat(d.length));
    return url.hostname + url.pathname + key;
  }

  /** Asks a script in the page's own world, which answers at once; null when nobody does. */
  function ask(question, answer, detail) {
    let got = null;
    const on = (e) => { got = e.detail; };
    document.addEventListener(answer, on);
    document.dispatchEvent(new CustomEvent(question, { detail }));
    document.removeEventListener(answer, on);
    try { return got ? JSON.parse(got) : null; } catch (_) { return null; }
  }
  const at = (t) => new Date(t).toISOString().slice(11, 19);

  function build(panel) {
    const html = document.documentElement;
    const lines = ['TS+ page snapshot (real page text)', `TS+ on this page: ${/\btssp-/.test(html.className) || document.getElementById('tssplus-root') ? 'yes' : 'no'}`, `Page: ${location.href}`,
      `Title: ${document.title.trim()}`, `Viewport: ${innerWidth}x${innerHeight} @${devicePixelRatio}x, touch=${matchMedia('(pointer: coarse)').matches}`, `Browser: ${navigator.userAgent}`,
      `<html> classes: ${html.className}`, `<body> classes: ${document.body.className}`,
      `UI5 theme links: ${[...document.querySelectorAll('link[id^="sap-ui-theme"]')].map((l) => l.href.replace(/^.*\/themes\//, 'themes/')).join(', ') || 'none'}`, ''];

    const log = ask('tsscol:read', 'tsscol:log') || { errors: [], nav: [], said: [], messages: [] };
    const list = (title, items, more) => {
      if (!items.length) return;
      lines.push(`${title} (${items.length}):`);
      for (const e of items) lines.push(`  ${at(e.at)} ${e.kind}: ${e.msg}`, ...String(e.where || '').split('\n').filter((l) => l.trim()).slice(0, more).map((l) => `      ${l.trim()}`));
      lines.push('');
    };
    list('What TSS showed and sent in this tab', log.said, 12);
    if (log.messages.length) lines.push(`TSS's message list now (${log.messages.length}):`, ...log.messages.map((m) => `  ${m}`), '');
    list('Errors on this page', log.errors, 8);
    list('Navigation in this tab', log.nav, 0);

    // With TS+ there, its own page script can say what UI5 knows: the timetable's entries, and what icon buttons are.
    const entries = ask('tssplus:read-classes', 'tssplus:classes');
    if (entries && entries.length) {
      lines.push(`UI5 calendar entries (${entries.length}):`, ...entries.slice(0, 1500).map((e) => `  ${new Date(e.start).toString().slice(0, 21)}-${new Date(e.end).toTimeString().slice(0, 5)} ${JSON.stringify({ ...e, start: undefined, end: undefined })}`), '');
    }
    const foot = [...document.querySelectorAll('.sapUxAPObjectPageFooter button.sapMBtn, .sapFDynamicPageFooter button.sapMBtn')].filter((b) => b.id);
    const info = foot.length ? ask('tssplus:read-buttons', 'tssplus:buttons', JSON.stringify(foot.map((b) => b.id))) : null;
    if (info) lines.push('Buttons at the foot of the page:', ...foot.map((b) => `  ${b.id}: "${b.textContent.trim()}" ${JSON.stringify(info[b.id] || {})}`), '');

    const walk = (el, depth) => {
      if (lines.length >= MAX_LINES || depth > 70 || SKIP.has(el.tagName) || el.id === 'tssplus-root' || el.id === 'tsscol-root') return;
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
      for (const a of ATTRS) if (tag.includes('-') && el.hasAttribute(a)) line += ` ${a}="${el.getAttribute(a).slice(0, 80)}"`;
      line += ` ${Math.round(r.width)}x${Math.round(r.height)}`;
      if (cs.position !== 'static' && cs.position !== 'relative') line += ` pos=${cs.position}`;
      if (cs.transform !== 'none') line += ' transform';
      if (/grid|contents/.test(cs.display)) line += ` disp=${cs.display}`;
      if (cs.columnCount !== 'auto') line += ` cols=${cs.columnCount}`;
      if (el.style.height) line += ' fixed-h';
      if (cs.visibility === 'hidden') line += ' hidden';
      if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') line += ` bg=${cs.backgroundColor}`;
      if (cs.backgroundImage !== 'none') line += ' bgimg';
      const text = directText(el).slice(0, 200);
      if (text) line += ` fg=${cs.color} "${text}"`;
      if (/^(input|select|textarea)$/.test(tag)) line += ` value="${String(el.value).slice(0, 80)}"${el.checked ? ' checked' : ''}${el.disabled ? ' disabled' : ''}`;
      if (el.hasAttribute('data-tssp-hide')) line += ` (hidden by TS+: ${el.getAttribute('data-tssp-hide')})`;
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
      if (el.shadowRoot) {
        // Inside a web component. Slots show where the light-DOM children below appear.
        lines.push('  '.repeat(depth + 1) + '#shadow-root');
        for (const child of el.shadowRoot.children) walk(child, depth + 2);
      }
      for (const child of el.children) walk(child, depth + 1);
    };
    if (panel) {
      lines.push(`TS+ panel open: "${panel.getAttribute('aria-label') || ''}"`);
      walk(panel, 1);
      lines.push('', 'Page under the panel:');
    }
    walk(document.body, 0);
    if (lines.length >= MAX_LINES) lines.push('... (truncated)');
    return lines.join('\n') + '\n';
  }

  globalThis.TSSSnapshot = { build, routeKey, ask };
})();
