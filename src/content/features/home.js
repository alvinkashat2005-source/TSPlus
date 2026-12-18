/*
 * Tidies the TSS home page, mostly for phones:
 *  - Main campus mode: hides the "Extended Studies (DES)" and "UCSD Alumni"
 *    sections, which do not apply to main campus students
 *  - App grid: on phones, turns long link lists ("TSS Apps", "More Links")
 *    into a grid of icons, like a phone's home screen
 *  - Empty widgets: drops big "nothing here" illustrations
 *  - Marks each section so dark mode can outline it
 *
 * TSS's markup is not public, so sections are found from their titles: a
 * section is the largest block around a title that does not also contain
 * another title of the same kind.
 */
(function () {
  const HEAD_SEL = '.sapMTitle, .sapFCardTitle, .sapMPanelHdr, .sapUshellSectionTitle, .sapUxAPObjectPageSectionTitle, ' +
    '.sapMObjectHeaderTitle, [role=heading], h1, h2, h3, h4, h5, h6, ' +
    // UI5 Web Components keep the title in an attribute; the text itself is in a shadow root.
    'ui5-title, ui5-card-header[title-text], [title-text], [header-text]';
  const ROW_SEL = 'li, [role=listitem], .sapMLIB';
  const ICON_SEL = 'img, svg, .sapUiIcon, .sapMImg, .sapMAvatar, .sapFAvatar';
  const NOT_FOR_MAIN_CAMPUS = [/^Extended Studies(\s*\(DES\))?$/i, /^UCSD Alumni$/i];
  const VOLATILE = /^(sapMFocus|sapMLIBFocus|sapUiFocus|sapMPressed|sapMActive|sapMHover|tssp-)/;
  const MARKS = ['data-tssp-section', 'data-tssp-grid', 'data-tssp-tile', 'data-tssp-tile-icon',
    'data-tssp-tile-text', 'data-tssp-tile-extra', 'data-tssp-flat'];

  const text = (el) => (el.getAttribute('title-text') || el.getAttribute('header-text') || el.textContent || '').replace(/\s+/g, ' ').trim();
  const sig = (el) => el.tagName + '.' + [...el.classList].filter((c) => !VOLATILE.test(c)).sort().join('.');

  function headings(doc) {
    const all = [...doc.querySelectorAll(HEAD_SEL)].filter((h) => {
      if (h.closest('#tssplus-root')) return false;
      const t = text(h);
      return t.length >= 2 && t.length <= 60 && !h.querySelector(HEAD_SEL); // innermost only
    });
    return all;
  }

  /** The block that belongs to one title, or null when it cannot be told apart. */
  function sectionFor(heading, all) {
    const s = sig(heading);
    const peers = all.filter((x) => x !== heading && sig(x) === s);
    if (!peers.length) return null;
    let cur = heading;
    while (cur.parentElement) {
      const p = cur.parentElement;
      if (peers.some((x) => p.contains(x))) return cur === heading ? null : cur;
      if (p === cur.ownerDocument.body) break;
      cur = p;
    }
    return null;
  }

  /** Every element strictly between `top` and `leaf`. */
  function between(top, leaf) {
    const out = [];
    for (let el = leaf.parentElement; el && el !== top; el = el.parentElement) out.push(el);
    return out;
  }

  function firstTextElement(row, skip) {
    const walker = row.ownerDocument.createTreeWalker(row, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.data.trim() && !(skip && skip.contains(n)) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const n = walker.nextNode();
    return n ? n.parentElement : null;
  }

  /** Marks a list of icon + label rows so CSS can lay it out as a grid. */
  function gridify(section) {
    const rows = [...section.querySelectorAll(ROW_SEL)].filter((r) => !r.querySelector(ROW_SEL));
    const groups = new Map();
    for (const r of rows) {
      const g = groups.get(r.parentElement) || [];
      g.push(r);
      groups.set(r.parentElement, g);
    }
    const [list, items] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0] || [];
    if (!list || items.length < 3) return;
    const tiles = [];
    for (const row of items) {
      const icon = row.querySelector(ICON_SEL);
      const label = firstTextElement(row, icon);
      if (!icon || !label || label === row || label.contains(icon) || icon.contains(label)) return; // not an icon list
      tiles.push({ row, icon, label });
    }
    list.setAttribute('data-tssp-grid', '');
    for (const { row, icon, label } of tiles) {
      row.setAttribute('data-tssp-tile', '');
      icon.setAttribute('data-tssp-tile-icon', '');
      label.setAttribute('data-tssp-tile-text', '');
      const path = new Set([...between(row, icon), ...between(row, label)]);
      // Flatten wrappers so the icon and label become direct grid children;
      // hide everything else in the row (arrows, descriptions, counters).
      for (const el of path) el.setAttribute('data-tssp-flat', '');
      for (const el of [row, ...path]) {
        for (const child of el.children) {
          if (child !== icon && child !== label && !path.has(child)) child.setAttribute('data-tssp-tile-extra', '');
        }
      }
    }
  }

  /** Drops big illustrations from sections that say there is nothing to show. */
  function tidyEmpty(section, ctx) {
    const words = section.textContent + ' ' + ctx.shadowRoots(section).map((r) => r.textContent).join(' ');
    if (!/\b(no|0) (classes|events|items|tasks|results|data|courses)\b|nothing (to show|here)/i.test(words)) return;
    for (const el of ctx.deepQueryAll(section, '.sapMIllustratedMessageIllustration, ui5-illustrated-message, svg, img')) {
      if (el.hasAttribute('data-tssp-hide')) continue;
      if (el.getBoundingClientRect().height >= 90) ctx.hideEl(el, 'empty');
    }
  }

  TSSPlus.register({
    name: 'home',
    start(ctx) {
      this.ctx = ctx;
      this.run = () => this.apply();
      ctx.onReady(this.run);
      this.unsub = ctx.onMutations(this.run);
      // TSS keeps building the page after it loads, and web components render
      // without changes this observer can see, so check again a few times early on.
      this.timers = [600, 1500, 3000, 6000, 10000].map((ms) => setTimeout(this.run, ms));
      this.onHash = () => [300, 1200, 3000].forEach((ms) => this.timers.push(setTimeout(this.run, ms)));
      window.addEventListener('hashchange', this.onHash);
    },
    update() {
      this.apply();
    },
    clear() {
      const html = document.documentElement;
      html.classList.remove('tssp-appgrid', 'tssp-tidy');
      for (const m of MARKS) document.querySelectorAll(`[${m}]`).forEach((el) => el.removeAttribute(m));
      this.ctx.unhideAll('campus');
      this.ctx.unhideAll('empty');
    },
    apply() {
      const s = this.ctx.settings;
      const html = document.documentElement;
      if (!document.body) return;
      html.classList.toggle('tssp-appgrid', !!s.appGrid);
      html.classList.toggle('tssp-tidy', !!s.tidyEmpty);
      // Undo what a setting that was turned off had hidden.
      if (!s.mainCampusMode) this.ctx.unhideAll('campus');
      if (!s.tidyEmpty) this.ctx.unhideAll('empty');

      const all = headings(document);
      for (const h of all) {
        const section = sectionFor(h, all);
        if (!section) continue;
        const title = text(h);
        if (section.getAttribute('data-tssp-section') !== title) section.setAttribute('data-tssp-section', title);
        if (s.mainCampusMode && NOT_FOR_MAIN_CAMPUS.some((re) => re.test(title))) {
          this.ctx.hideEl(section, 'campus');
          continue;
        }
        if (s.appGrid && !section.querySelector('[data-tssp-grid]')) gridify(section);
        if (s.tidyEmpty) tidyEmpty(section, this.ctx);
      }
    },
    stop() {
      this.unsub && this.unsub();
      (this.timers || []).forEach(clearTimeout);
      window.removeEventListener('hashchange', this.onHash);
      this.clear();
    }
  });

  // Exposed for tests.
  globalThis.TSSPlusHome = { headings, sectionFor };
})();
