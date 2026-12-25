/*
 * Ctrl+K / Cmd+K command palette. Jump anywhere in TSS by typing instead of
 * hunting through tiles: quick links, TS+ tools, and every link, tile, tab
 * and button visible on the current page.
 */
(function () {
  const TSS = 'https://tss.ucsd.edu/fiori';
  const LINKS = [
    { label: 'Home', icon: '🏠', url: `${TSS}#YStudent-Overview` },
    { label: 'Schedule of Classes', icon: '🔎', url: `${TSS}#YSchedule-view` },
    { label: 'My Courses', icon: '📖', url: `${TSS}#ZUSModule-display?TileType=MYMOD&/MyModules` },
    { label: 'My Timetable', icon: '📅', url: `${TSS}#ZTimetable-display` },
    { label: 'My Academic History', hint: 'Grades and GPA', icon: '🎓', url: `${TSS}#YStudent-myAcademicHistory` },
    { label: 'My Appointment Times', hint: 'Enrollment passes', icon: '⏰', url: `${TSS}#YStudent-apptTimes` },
    { label: 'My Holds', icon: '✋', url: `${TSS}#YStudent-myHolds` },
    { label: 'My Personal Details', icon: '👤', url: `${TSS}#YStudent-myPersonalDetails` },
    { label: 'My Privacy Details', icon: '🔒', url: `${TSS}#YSharingPermission-maintain` },
    { label: 'My Bank Accounts', icon: '🏦', url: `${TSS}#ZBankAccount-display` },
    { label: 'Triton Enrollment Authorization (TEA)', hint: 'My requests', icon: '📝', url: `${TSS}#YTEA-studentView` },
    { label: 'App Finder', hint: 'All TSS apps', icon: '🧭', url: `${TSS}#Shell-appfinder` },
    { label: 'Degree Audit (uAchieve)', hint: 'New tab', icon: '✅', url: 'https://itsuachieve.ucsd.edu/uAchieveDashboard/general/selectinstitution.html?src=institutionrequired' },
    { label: 'Canvas', hint: 'New tab', icon: '📚', url: 'https://canvas.ucsd.edu' },
    { label: 'TSS help articles', hint: 'New tab', icon: '❓', url: 'https://students.ucsd.edu/my-tritonlink/tools/tool-help/index.html' },
    { label: 'TSS known issues', hint: 'New tab', icon: '🐞', url: 'https://docs.google.com/document/d/1_BmxSW2ygbr1jTFfDyayTF_8097S6dRdtCEjiTiPbi4/edit?usp=sharing' },
    { label: 'Is TSS down? (status page)', hint: 'New tab', icon: '🚦', url: 'https://status.ucsd.edu/' },
    { label: 'Email TSS support', hint: 'tss@ucsd.edu', icon: '✉️', url: 'mailto:tss@ucsd.edu' }
  ];
  const go = (url) => {
    if (url.startsWith(TSS) || url.startsWith('mailto:')) location.href = url;
    else window.open(url, '_blank', 'noopener'); // keeps TSS where it is
  };
  const CLICKABLE = 'a[href], button, [role=button], [role=link], [role=tab], [role=menuitem], .sapMGT, .sapUshellTile, .sapMLnk, .sapMSLI, .sapMStdTile';

  // TSS's (and TS+'s) buttons that change your record: never a search result, where Enter would press them.
  const COMMITS = /^(enrol(?!lment)|book\b|drop\b|un-?enrol|withdraw|save\b|submit|delete|remove|confirm|accept|decline|try again)/i;

  /** Simple fuzzy match: every query character in order, rewarding word starts and runs. */
  function score(label, query) {
    if (!query) return { score: 1, marks: [] };
    const l = label.toLowerCase();
    const q = query.toLowerCase();
    const idx = l.indexOf(q);
    if (idx >= 0) return { score: 100 - idx + (idx === 0 || l[idx - 1] === ' ' ? 50 : 0), marks: [[idx, idx + q.length]] };
    let s = 0;
    let li = 0;
    let prev = -2;
    const marks = [];
    for (const ch of q) {
      if (ch === ' ') continue;
      const found = l.indexOf(ch, li);
      if (found < 0) return null;
      s += found === prev + 1 ? 5 : 1;
      if (found === 0 || l[found - 1] === ' ') s += 3;
      marks.push([found, found + 1]);
      prev = found;
      li = found + 1;
    }
    return { score: s, marks };
  }

  function labelOf(el) {
    const raw = el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.textContent || '';
    return raw.replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function realClick(el) {
    el.scrollIntoView({ block: 'center' });
    el.focus && el.focus();
    const opts = { bubbles: true, cancelable: true, composed: true, view: window };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, opts));
    }
    el.click();
  }

  TSSPlus.register({
    name: 'palette',
    start(ctx) {
      this.ctx = ctx;
      this.onKey = (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          e.stopPropagation();
          if (ctx.isTop) this.toggle();
          else window.top.postMessage({ __tssplus: 'palette' }, '*');
        }
      };
      window.addEventListener('keydown', this.onKey, true);
      if (ctx.isTop) {
        ctx.features.palette = this;
        this.onMessage = (e) => {
          if (e.data && e.data.__tssplus === 'palette' && e.source !== window) this.toggle();
        };
        window.addEventListener('message', this.onMessage);
      }
    },
    stop() {
      window.removeEventListener('keydown', this.onKey, true);
      if (this.onMessage) window.removeEventListener('message', this.onMessage);
      this.close && this.close();
      delete this.ctx.features.palette;
    },

    commands() {
      const f = this.ctx.features;
      const cmds = LINKS.map((l) => ({ ...l, run: () => go(l.url) }));
      if (f.planner) cmds.push({ label: 'Open class planner', hint: 'TS+', icon: '🗓️', run: () => f.planner.open() });
      if (f.history && f.history.available) cmds.push({ label: 'Download transcript PDF', hint: 'TS+', icon: '🎓', run: () => f.history.downloadPdf() });
      if (f.snapshot) cmds.push({ label: 'Report a layout problem', hint: 'Saves a page snapshot', icon: '🩺', run: () => f.snapshot.save() });
      if (f.settings) cmds.push({ label: 'TS+ settings', hint: 'TS+', icon: '⚙️', run: () => f.settings.open() });
      cmds.push({
        label: 'Toggle dark mode', hint: 'TS+', icon: '🌓',
        run: () => {
          // As it looks now: "Match my system" can be either. Light again is UCSD's own look.
          this.ctx.saveSettings({ theme: this.ctx.isDark() ? 'default' : 'sap_horizon_dark' });
        }
      });
      cmds.push({ label: 'Reload this page', hint: 'Fixes most stuck screens', icon: '↻', run: () => location.reload() });

      // Everything clickable on the page right now.
      const seen = new Set(cmds.map((c) => c.label.toLowerCase()));
      for (const doc of this.ctx.allDocuments()) {
        for (const el of doc.querySelectorAll(CLICKABLE)) {
          if (el.closest('#tssplus-root, #shell-header, [aria-hidden=true]')) continue;
          if (el.parentElement && el.parentElement.closest(CLICKABLE)) continue; // nested clickables
          const label = labelOf(el);
          if (el.matches('button, [role=button]') && COMMITS.test(label)) continue;
          if (label.length < 2 || seen.has(label.toLowerCase()) || !this.ctx.isVisible(el)) continue;
          seen.add(label.toLowerCase());
          cmds.push({ label, hint: 'On this page', icon: '↗', run: () => realClick(el) });
        }
      }
      return cmds;
    },

    toggle() {
      if (this.close) this.close();
      else this.open();
    },

    open() {
      const { h } = this.ctx;
      const root = this.ctx.ui();
      const all = this.commands();
      const before = document.activeElement;
      let results = [];
      let sel = 0;
      const input = h('input', { type: 'text', placeholder: 'Search TSS', 'aria-label': 'Command', spellcheck: 'false' });
      const list = h('ul', { role: 'listbox' });
      const wrap = h('div', { class: 'pal-wrap' },
        h('div', { class: 'pal-scrim', onclick: () => this.close() }),
        h('div', { class: 'pal', role: 'dialog', 'aria-label': 'TS+ command palette' },
          input, list,
          this.ctx.isTouch() ? null : h('div', { class: 'foot' }, h('span', {}, h('kbd', {}, '↑↓'), ' move'), h('span', {}, h('kbd', {}, 'Enter'), ' open'), h('span', {}, h('kbd', {}, 'Esc'), ' close'))));

      const highlight = (label, marks) => {
        const out = [];
        let i = 0;
        for (const [a, b] of marks) {
          out.push(label.slice(i, a), h('mark', {}, label.slice(a, b)));
          i = b;
        }
        out.push(label.slice(i));
        return out;
      };

      const draw = () => {
        const q = input.value.trim();
        results = all.map((c) => ({ c, m: score(c.label, q) })).filter((x) => x.m).sort((a, b) => b.m.score - a.m.score).slice(0, 40);
        sel = Math.min(sel, Math.max(0, results.length - 1));
        list.replaceChildren(...results.map((r, i) => h('li', {
          class: i === sel ? 'sel' : '', role: 'option',
          onmousemove: () => { if (sel !== i) { sel = i; draw(); } },
          onclick: () => run(i)
        }, h('span', { class: 'ic' }, r.c.icon || '•'), h('span', {}, highlight(r.c.label, r.m.marks)), h('span', { class: 'k' }, r.c.hint || ''))));
        if (!results.length) list.replaceChildren(h('li', {}, h('span', { class: 'muted' }, 'No matches')));
        list.children[sel]?.scrollIntoView({ block: 'nearest' });
      };

      const run = (i) => {
        const r = results[i];
        if (!r) return;
        this.close();
        r.c.run();
      };

      input.addEventListener('input', () => { sel = 0; draw(); });
      input.addEventListener('keydown', (e) => {
        e.stopPropagation(); // keep UI5 shortcuts from firing while typing
        if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(1, results.length); draw(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { sel = (sel - 1 + results.length) % Math.max(1, results.length); draw(); e.preventDefault(); }
        else if (e.key === 'Enter') { run(sel); e.preventDefault(); }
        else if (e.key === 'Escape') { this.close(); e.preventDefault(); }
      });

      root.append(wrap);
      this.close = () => {
        wrap.remove();
        this.close = null;
        if (before && before !== document.body && before.isConnected) before.focus({ preventScroll: true }); // where you were typing
      };
      draw();
      input.focus();
    }
  });
})();
