/*
 * "Report a layout problem": saves a text outline of the current TSS page
 * (element types, SAP class names, sizes, colors) so layout and dark mode
 * problems can be fixed without access to a UCSD login.
 *
 * Privacy: page text is masked ("Xxxxx 00") except short interface labels
 * such as section titles, buttons and column headers. Form values, table
 * cells, names and grades never appear in the file.
 *
 * build(ctx, { raw: true }) keeps the real text instead. Collect mode uses it,
 * because it is a debugging tool for the developer's own account.
 */
(function () {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'WBR']);
  // Interface chrome whose words are safe and useful to keep.
  const LABEL_SEL = '.sapMListTblSubCntHdr, .sapMObjStatusTitle, .sapUxAPAnchorBar, .sapUxAPObjectPageSectionTitle, .sapMSegBBtn, .sapOvpCardTitle, .sapMSLITitleOnly, .sapMSLITitle, .sapUiUnifiedLegendDescription, .sapMTitle, .sapFCardTitle, .sapMPanelHdr, .sapMGTHdrTxt, .sapUshellTileBaseTitle, .sapMBtnContent, ' +
    '.sapMITBText, .sapMLabel, .sapMColumnHeader, th, [role=columnheader], [role=tab], [role=heading], h1, h2, h3, h4, h5, h6, button, label';
  const MAX_LINES = 6000;
  let raw = false; // set for the length of one build() call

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

  // Words that  appear unmasked in interface labels. TSS also puts personal
  // details in label-like places (a page header with your name, "Date of Birth:
  // 01/02/2003"), so labels are masked word by word: only these words are kept,
  // and digits are always blanked. The first list comes from real TSS labels.
  const VOCAB = new Set((
    'acad academic account accounts activities adapt address addresses adm admissions advising aid all alumni an and appl appointment apps attendance audit authorization available awarded bank billing birth blocks building calendar campus cancel canceled canvas cap cash center changes citizens city class classes clearinghouse click closed closes code cohort college contact correspondence country course courses credits cumulative current date dates day deactivate december degree degrees department deposit desc details development diego direct directed directory do edit effective email emergency enrollment enrollments evaluations event events expression external fee fees filters financial first for fri gender go grade group here history hold holds holiday honors id identity in information instruction instructor international is last legal level links lived load location mail mailing main maintain major make materials meeting method middle mobile modality mon more multiple my name national new next no non not number of officially opens opt order orientation other pass period permanent person personal persons phone planner postal privacy pronouns publish purposes quarters reason received recognized refund region register related relationship remove request requests requirements residency san sat save schedule school seats second section sections select selected session sexual social standard status street student studies submission suffix summary sun system tea teaching telephone term textbook the this thu times timetable title to today total transcripts triton tritonpay tss tue tuition type uc undergraduate unit university upcoming view virtual vote waitlists wed week wishlisted work year ' +
    'a about accept action actions active add added after again agree alert all also amount any app application apply approve approved archive are as at attachment attachments back balance be before begin below book booked booking bookings browse business but by can cancelled card cards change charge check choose clear close collapse comment comments complete completed confirm continue copy create created credit customize dashboard data default delete deleted description deselect detail dialog disabled discussion display document documents done down download drop due duration e-mail each early end ended ends enroll enrolled enter error example exam exams expand export failed fall false field file filter final find finish first from full go grades graduate grading group header help hide high home hour hours if import inactive include info instructions items its january february march     september october november key keep lab label language later learn lecture less letter limit list loading lock log login logout low manage max maximum me menu message messages min minimum minutes missing modify module modules attempted earned points passed gpa units quarter month months monday tuesday wednesday thursday friday saturday sunday move name names need never news no none note notes notification notifications now of off ok on one online only open optional options or out overview page pages paid password pay payment pending per phone please preferences preview previous print priority profile program progress quarter quick read ready record records refresh reject remaining reset result results return review room save saved search see send set settings share show sign size skip sort spring start started state step submit submitted success  support switch tab table tabs task tasks text time tip top true try units unknown up update updated upload use user valid value values version waitlist waitlisted warning welcome what when where which winter with yes you your'
  ).split(/\s+/));

  function maskWords(t) {
    return t.replace(/\d/g, '0').replace(/[A-Za-z][A-Za-z'’]*/g, (w) => (w.length > 1 && VOCAB.has(w.toLowerCase()) ? w : mask(w)));
  }

  function keepOrMask(t, isUiLabel) {
    if (raw) return t.slice(0, 200);
    // Mask everything except known words in short interface labels.
    return isUiLabel && t.length <= 60 && !t.includes('@') ? maskWords(t) : mask(t.slice(0, 40));
  }

  function shownText(el) {
    const t = directText(el);
    return t ? keepOrMask(t, isLabel(el)) : '';
  }

  // Web component attributes worth seeing: titles are interface labels, icons are icon names.
  const LABEL_ATTRS = ['title-text', 'header-text', 'heading-text', 'subtitle-text', 'status', 'text', 'accessible-name'];
  const SAFE_ATTRS = ['icon', 'design', 'type', 'slot', 'mode', 'separators', 'variant', 'size', 'interactive'];
  function componentAttrs(el) {
    if (!el.tagName.includes('-')) return '';
    const out = [];
    for (const a of LABEL_ATTRS) if (el.hasAttribute(a)) out.push(`${a}="${keepOrMask(el.getAttribute(a).trim(), true)}"`);
    for (const a of SAFE_ATTRS) if (el.hasAttribute(a)) out.push(`${a}="${el.getAttribute(a).slice(0, 40)}"`);
    return out.length ? ' ' + out.join(' ') : '';
  }

  function build(ctx, opts = {}) {
    raw = Boolean(opts.raw);
    try {
      return buildLines(ctx);
    } finally {
      raw = false;
    }
  }

  function buildLines(ctx) {
    const lines = [];
    const s = ctx.settings;
    lines.push(
      raw ? 'TS+ page snapshot (real page text)' : 'TS+ page snapshot (text masked except interface labels)',
      `TS+ ${chrome.runtime.getManifest().version}`,
      `Page: ${raw ? location.href : 'https://' + TSSPlusParse.routeKey(location.href)}`,
      `Title: ${keepOrMask(document.title.trim(), true)}`,
      `Viewport: ${innerWidth}x${innerHeight} @${devicePixelRatio}x, touch=${ctx.isTouch()}`,
      `Browser: ${navigator.userAgent}`,
      `Tab: ${history.length} address${history.length === 1 ? '' : 'es'} in its history, ${(() => { try { return window.opener ? 'opened by another tab' : 'not opened by another tab'; } catch (_) { return 'opener unknown'; } })()}, came from ${document.referrer ? new URL(document.referrer).hostname : 'nowhere (typed, bookmark or new tab)'}`,
      `Settings: theme=${s.theme} compact=${s.compact} textScale=${s.textScale} tritonColors=${s.tritonColors}`,
      `Settings changed from the defaults: ${Object.entries(TSSPlusSettings.DEFAULTS).filter(([k, v]) => typeof v !== 'object' && s[k] !== v).map(([k]) => `${k}=${s[k]}`).join(' ') || 'none'}`,
      `<html> classes: ${document.documentElement.className}`,
      `<body> classes: ${document.body.className}`,
      `UI5 version: ${document.querySelector('script[src*="sap-ui-core"], script[src*="sap-ui-custom"]')?.src.replace(/^.*\/resources\//, 'resources/') || 'unknown'}`,
      `Web components on page: ${[...new Set([...document.querySelectorAll('*')].filter((e) => e.tagName.includes('-')).map((e) => e.tagName.toLowerCase()))].slice(0, 40).join(', ') || 'none'}`,
      `UI5 theme links: ${[...document.querySelectorAll('link[id^="sap-ui-theme"]')].map((l) => l.href.replace(/^.*\/themes\//, 'themes/')).join(', ') || 'none'}`,
      ''
    );

    // Script errors, TSS's own logged errors and failed requests on this page (raw snapshots only).
    if (raw) {
      let got = null;
      const on = (e) => { got = typeof e.detail === 'string' ? e.detail : null; };
      document.addEventListener('tssplus:errors', on);
      try {
        document.dispatchEvent(new CustomEvent('tssplus:read-errors'));
      } finally {
        document.removeEventListener('tssplus:errors', on);
      }
      let errors = null;
      let nav = [];
      let said = [];
      let messages = [];
      try {
        const parsed = got ? JSON.parse(got) : null;
        errors = Array.isArray(parsed) ? parsed : parsed && parsed.errors;
        nav = (parsed && parsed.nav) || [];
        said = (parsed && parsed.said) || [];
        messages = (parsed && parsed.messages) || [];
      } catch (_) { errors = null; }
      if (said.length) {
        lines.push(`What TSS showed and sent in this tab (${said.length}, oldest first):`);
        for (const s of said) {
          lines.push(`  ${new Date(s.at).toISOString().slice(11, 19)} ${s.kind}: ${s.msg}`);
          if (s.where) lines.push(...String(s.where).split('\n').filter(Boolean).slice(0, 12).map((l) => `      ${l.trim()}`));
        }
        lines.push('');
      }
      if (messages.length) lines.push(`TSS's message list now (${messages.length}):`, ...messages.map((m) => `  ${m}`), '');
      if (errors && errors.length) {
        lines.push(`Errors on this page (${errors.length}), oldest first:`);
        for (const e of errors) {
          lines.push(`  ${new Date(e.at).toISOString().slice(11, 19)} ${e.kind}: ${e.msg}`);
          if (e.where) lines.push(...String(e.where).split('\n').filter(Boolean).slice(0, 8).map((l) => `      ${l.trim()}`));
        }
        lines.push('');
      } else if (errors) {
        lines.push('Errors on this page: none', '');
      }
      if (nav.length) {
        lines.push(`Navigation in this tab (${nav.length}, latest last):`, ...nav.map((n) => `  ${new Date(n.at).toISOString().slice(11, 19)} ${n.kind}: ${n.msg}`), '');
      }
      // TSS keeps opened apps around, hidden; which are there and which one shows.
      const apps = [...document.querySelectorAll('[id^="application-"]')].filter((el) => /^application-[A-Za-z]\w*-[A-Za-z]\w*$/.test(el.id.replace(/-component.*$/, '')) && !el.parentElement.closest('[id^="application-"]'));
      if (apps.length) {
        lines.push(`TSS apps open in this tab: ${apps.map((el) => `${el.id} (${el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' ? 'shown' : 'hidden'})`).join(', ')}`, '');
      }
      // Icon-only buttons at the foot of the page (the enrollment page's star is TSS's wishlist), as UI5 has them.
      const footBtns = [...document.querySelectorAll('.sapUxAPObjectPageFooter button.sapMBtn, .sapFDynamicPageFooter button.sapMBtn')].filter((b) => b.id && !b.textContent.trim());
      if (footBtns.length) {
        let info = '{}';
        const onBtns = (e) => { info = typeof e.detail === 'string' ? e.detail : '{}'; };
        document.addEventListener('tssplus:buttons', onBtns);
        try {
          document.dispatchEvent(new CustomEvent('tssplus:read-buttons', { detail: JSON.stringify(footBtns.map((b) => b.id)) }));
        } finally {
          document.removeEventListener('tssplus:buttons', onBtns);
        }
        let parsed = {};
        try { parsed = JSON.parse(info) || {}; } catch (_) { /* none */ }
        lines.push('Icon buttons at the foot of the page:', ...footBtns.map((b) => {
          const i = parsed[b.id];
          return `  ${b.id}: ${i ? `icon=${i.icon || '-'} tooltip=${i.tooltip || '-'} type=${i.type || '-'}${i.toggle ? ` toggle pressed=${i.pressed}` : ''}` : 'not a UI5 button'}`;
        }), '');
      }
      const broken = document.documentElement.getAttribute('data-tssp-flp-broken');
      if (broken) lines.push(`TSS's launchpad failed to close an app at ${new Date(Number(broken)).toISOString().slice(11, 19)}`, '');
    }

    // What the class planner can read from UI5 calendars (My Timetable). Masked: only the field names.
    const planner = ctx.features.planner;
    const entries = planner && planner.readEntries ? planner.readEntries() : null;
    if (entries && entries.length) {
      lines.push(`UI5 calendar entries (${entries.length}), as the class planner reads them:`);
      for (const e of entries.slice(0, raw ? 1500 : 80)) {
        if (raw) {
          // One short line each, with only the fields that have something in them.
          const day = new Date(e.start);
          const rest = Object.fromEntries(Object.entries(e).filter(([k, v]) => !['start', 'end'].includes(k) && v !== '' && !(v && typeof v === 'object' && !Object.keys(v).length)));
          lines.push(`  ${day.toDateString()} ${day.toTimeString().slice(0, 5)}-${new Date(e.end).toTimeString().slice(0, 5)} ${JSON.stringify(rest)}`);
        } else {
          lines.push(`  fields: ${['title', 'text', 'description', 'type'].filter((k) => e[k]).join(', ')}; data: ${Object.keys(e.data || {}).join(', ') || 'none'}`);
        }
      }
      const found = TSSPlusParse.classesFromAppointments(entries);
      lines.push(`  -> planner understood ${found.courses.length} course${found.courses.length === 1 ? '' : 's'}, using ${found.first || '?'} to ${found.last || '?'}` +
        (raw ? `: ${found.courses.map((c) => `${c.code || c.title} (${c.meetings.map((m) => `${m.type} ${m.days.join('')} ${TSSPlusParse.formatMinutes(m.start)}-${TSSPlusParse.formatMinutes(m.end)} ${m.location}`.trim()).join('; ')})`).join(', ')}` : ''), '');
    } else if (entries) {
      lines.push('UI5 calendar entries: none on this page', '');
    }
    if (planner && planner.host && planner.host.isConnected && planner.debugLines) {
      lines.push(`Class planner on this page, showing: ${planner.tab}`, ...planner.debugLines(raw).map((l) => '  ' + l), '');
    }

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
      line += componentAttrs(el);
      line += ` ${Math.round(r.width)}x${Math.round(r.height)}`;
      if (cs.position !== 'static' && cs.position !== 'relative') line += ` pos=${cs.position}`;
      if (cs.transform !== 'none') line += ' transform';
      if (/grid|contents/.test(cs.display)) line += ` disp=${cs.display}`;
      if (cs.columnCount !== 'auto') line += ` cols=${cs.columnCount}`;
      if (el.style.height) line += ' fixed-h';
      if (cs.visibility === 'hidden') line += ' hidden';
      if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') line += ` bg=${cs.backgroundColor}`;
      if (cs.backgroundImage !== 'none') line += ' bgimg';
      const text = shownText(el);
      if (text) line += ` fg=${cs.color} "${text}"`;
      if (raw && /^(input|select|textarea)$/.test(tag)) line += ` value="${String(el.value).slice(0, 80)}"${el.checked ? ' checked' : ''}${el.disabled ? ' disabled' : ''}`;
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
    // An open TS+ panel (collect mode and so on) lives in TS+'s shadow root, which the page walk skips.
    const panel = ctx.currentPanel && ctx.currentPanel();
    if (panel && panel.id !== 'snapshot' && panel.id !== 'collect') {
      lines.push(`TS+ panel open: "${panel.title}" (${panel.id}), narrow=${ctx.isNarrow()}`);
      const feature = ctx.features[panel.id];
      if (feature && feature.debugLines) {
        try {
          lines.push(...feature.debugLines(raw).map((l) => '  ' + l));
        } catch (e) {
          lines.push(`  (could not read its state: ${e && e.message})`);
        }
      }
      walk(panel.el, 1);
      lines.push('', 'Page under the panel:');
    }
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
      const lines = text.split('\n').length;
      this.offer({
        title: 'Report a layout problem',
        name: `tssplus-snapshot-${stamp()}.txt`,
        text,
        intro: `Snapshot of this page is ready (${lines} lines). It lists the page's building blocks, sizes and colors. ` +
          'Text on the page is blanked out except short labels like section titles and buttons, so names, ID numbers, grades and form values are not included.'
      });
      return text;
    },

    /** A panel to share, download or copy a text file. Also used by collect mode. */
    offer({ title, intro, name, text, extra }) {
      const file = typeof File === 'function' ? new File([text], name, { type: 'text/plain' }) : null;
      const canShareFile = Boolean(file && navigator.canShare && navigator.canShare({ files: [file] }));
      this.ctx.openPanel({
        id: 'snapshot',
        title,
        width: 520,
        render: (body) => {
          const { h } = this.ctx;
          const status = h('div', { class: 'muted', role: 'status' });
          body.append(
            h('p', {}, intro),
            h('div', { class: 'row section' },
              canShareFile ? h('button', {
                class: 'btn primary',
                onclick: async () => {
                  try {
                    await navigator.share({ files: [file], title });
                  } catch (e) {
                    if (e.name !== 'AbortError') status.textContent = `Sharing failed (${e.message}). Try Download instead.`;
                  }
                }
              }, 'Share…') : null,
              h('button', {
                class: canShareFile ? 'btn' : 'btn primary',
                onclick: () => {
                  this.ctx.download(name, text);
                  status.textContent = `Saved ${name} to your downloads.`;
                }
              }, 'Download file'),
              h('button', {
                class: 'btn',
                onclick: async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    status.textContent = 'Copied. Paste it into a message or a text file.';
                  } catch (_) {
                    status.textContent = 'Copying is blocked here. Use Download instead.';
                  }
                }
              }, 'Copy text')),
            status,
            extra || null,
            h('details', {}, h('summary', { class: 'muted' }, 'Preview'),
              h('pre', { style: { whiteSpace: 'pre', overflow: 'auto', maxHeight: '50vh', fontSize: '11px', background: 'var(--bg-2)', padding: '8px', borderRadius: '8px' } },
                text.slice(0, 20000))));
        }
      });
    }
  });

  function stamp() {
    return new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  }

  globalThis.TSSPlusSnapshot = { build, stamp };
})();
