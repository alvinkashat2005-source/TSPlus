/*
 * Fixes that apply across TSS, based on snapshots of the real pages
 * (Schedule of Classes, Academic History, My Timetable and others):
 *
 *  - Compact tables: on phones, UI5 tables move extra columns into a "pop-in"
 *    under each row, one field per line. In Academic History that made every
 *    course about 320px tall. The pop-in becomes a 3-column grid (CSS in
 *    page.css); long values get a full row. On computers those details share
 *    one line.
 *  - Fewer filters: Schedule of Classes stacks 13 filter fields (about 900px)
 *    above the results. The search box, required filters, filled-in filters
 *    and the one you are typing in stay; the rest fold behind "More filters".
 *    On computers that turns three rows of filters into one. Whether you left
 *    them open is remembered.
 *  - Fit to phone: page header photos shrink and the timetable uses the full
 *    screen width (CSS only, in page.css).
 *  - Forms (the TEA request): fields with a fixed 30% width and the questions
 *    block use the full width, the "Step 2" / "Review" button sits at the end
 *    of its step instead of floating over it (CSS only), and tables whose
 *    fixed columns leave another one a letter wide size to their content.
 *  - Top bar: TSS's header (#header-shellArea, 52px) slides away while you
 *    scroll down a page and comes back when you scroll up, reach the top or
 *    open another page. TSS pages scroll inside a panel, not the document,
 *    so scrolling is watched on any tall element.
 */
(function () {
  const PHONE = '(max-width: 640px)';
  const WIDE_TEXT = 22; // pop-in values longer than this get a row of their own
  const THIN_COL = 40; // a named table column narrower than this shows one letter per line
  const REASON = 'filters';
  const TIME_RANGE = /^\d{1,2}:\d{2}\s*[ap]\.?m\.?\s*[-\u2013]\s*\d{1,2}:\d{2}\s*[ap]\.?m\.?$/i;
  const OPEN_KEY = 'filtersOpen'; // filter bars you opened with "More filters"
  const HEAD_MOVE = 30; // px of scrolling in one direction before the top bar moves
  const HEAD_TOP = 60; // the bar always shows above this scroll position
  const HEAD_SETTLE = 400; // ms to ignore scrolling after the bar moves (the page resizes)

  function filled(item) {
    if ([...item.querySelectorAll('input')].some((i) => i.type !== 'hidden' && i.value.trim())) return true;
    return Boolean(item.querySelector('.sapMTokenizer:not(.sapMTokenizerEmpty), .sapMToken'));
  }

  function keepFilter(item) {
    return Boolean(item.querySelector('.sapMSF, .sapMLabelRequired')) || filled(item) || item.contains(document.activeElement);
  }

  TSSPlus.register({
    name: 'phone',
    start(ctx) {
      this.ctx = ctx;
      this.phone = matchMedia(PHONE);
      this.openBars = new Set();
      this.run = () => this.apply();
      this.phone.addEventListener('change', this.run);
      this.unsub = ctx.onMutations(this.run);
      // SAP draws its filter bar several times while a page opens, each time without the button and with every
      // filter back. This one does not wait its turn as onMutations does, so neither is ever seen.
      this.bars = document.getElementsByClassName('sapUiMdcFilterBarBase');
      this.plain = new WeakMap(); // filter bar -> its number of filters, when none of them folds
      this.drawn = [];
      this.barWatch = new MutationObserver(() => this.refold());
      ctx.onReady(() => this.barWatch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tssp-folded', 'data-tssp-hide'] }));
      // Re-check when a filter loses focus: it may have been cleared.
      this.onFocusOut = () => setTimeout(this.run, 50);
      document.addEventListener('focusout', this.onFocusOut, true);
      this.scrolls = new WeakMap();
      this.onScroll = (e) => this.scrolled(e.target);
      document.addEventListener('scroll', this.onScroll, { capture: true, passive: true });
      this.onRoute = () => this.showHead();
      addEventListener('hashchange', this.onRoute);
      this.onHeadFocus = (e) => e.target.closest && e.target.closest('#header-shellArea') && this.showHead();
      document.addEventListener('focusin', this.onHeadFocus, true);
      ctx.store.get(OPEN_KEY, []).then((keys) => {
        this.openBars = new Set([...keys, ...this.openBars]);
        ctx.onReady(this.run);
      });
    },
    update() {
      this.apply();
    },
    stop() {
      this.phone.removeEventListener('change', this.run);
      clearTimeout(this.topTimer);
      document.removeEventListener('focusout', this.onFocusOut, true);
      document.removeEventListener('scroll', this.onScroll, { capture: true });
      removeEventListener('hashchange', this.onRoute);
      document.removeEventListener('focusin', this.onHeadFocus, true);
      this.unsub && this.unsub();
      this.barWatch.disconnect();
      this.removeFilters();
      document.documentElement.classList.remove('tssp-tables', 'tssp-phonefit', 'tssp-autohead', 'tssp-headhidden');
      for (const a of ['data-tssp-wide', 'data-tssp-span', 'data-tssp-none', 'data-tssp-nolabel']) {
        document.querySelectorAll(`[${a}]`).forEach((el) => el.removeAttribute(a));
      }
      this.unfitTables();
    },

    apply() {
      const html = document.documentElement;
      if (!document.body) return;
      html.classList.add('tssp-tables');
      html.classList.add('tssp-phonefit');
      this.markWideValues();
      this.fitTables();
      this.dropButtons();
      this.foldFilters();
      const head = document.getElementById('header-shellArea');
      const auto = Boolean(this.phone.matches && head);
      html.classList.toggle('tssp-autohead', auto);
      if (!auto) html.classList.remove('tssp-headhidden');
      else if (head.offsetHeight) html.style.setProperty('--tssp-head-h', head.offsetHeight + 'px');
    },

    /** Moves the top bar after enough scrolling in one direction. */
    scrolled(target) {
      const html = document.documentElement;
      if (!html.classList.contains('tssp-autohead')) return;
      const el = target === document ? document.scrollingElement : target;
      // Only the page itself: ignore dropdown lists, wide tables and other small scrollers.
      if (!el || !el.clientHeight || el.clientHeight < innerHeight * 0.5 || el.closest('#header-shellArea, #tssplus-root')) return;
      const top = el.scrollTop;
      const st = this.scrolls.get(el) || { last: top, run: 0 };
      const delta = top - st.last;
      st.last = top;
      this.scrolls.set(el, st);
      if (Date.now() < (this.headUntil || 0)) {
        // Back at the top already, where no more scrolling comes: look again once the bar has settled.
        clearTimeout(this.topTimer);
        if (top < HEAD_TOP) this.topTimer = setTimeout(() => el.isConnected && el.scrollTop < HEAD_TOP && this.showHead(), HEAD_SETTLE);
        return;
      }
      if (top < HEAD_TOP) return this.showHead();
      st.run = Math.sign(delta) === Math.sign(st.run) ? st.run + delta : delta;
      if (st.run > HEAD_MOVE) this.setHead(true);
      else if (st.run < -HEAD_MOVE) this.setHead(false);
    },

    showHead() {
      this.setHead(false);
    },

    setHead(hidden) {
      const html = document.documentElement;
      if (html.classList.contains('tssp-headhidden') === hidden) return;
      html.classList.toggle('tssp-headhidden', hidden);
      this.headUntil = Date.now() + HEAD_SETTLE;
      this.scrolls = new WeakMap();
    },

    markWideValues() {
      // Every time, not once: TSS reuses rows for other data.
      const mark = (row, name, on) => { if (row.hasAttribute(name) !== on) row.toggleAttribute(name, on); };
      for (const row of document.querySelectorAll('.sapMListTblSubCntRow')) {
        const val = row.querySelector('.sapMListTblSubCntVal');
        if (!val) continue;
        const t = val.textContent.trim();
        mark(row, 'data-tssp-wide', t.length > WIDE_TEXT);
        mark(row, 'data-tssp-span', TIME_RANGE.test(t)); // "12:00 PM - 12:50 PM" on one line
        mark(row, 'data-tssp-none', !t && !val.querySelector('.sapUiIcon, img, input, button, [role=img], [role=progressbar]'));
      }
    },

    /** Marks tables whose fixed column widths squeeze another column to about a letter (TEA attachments). */
    fitTables() {
      for (const table of document.querySelectorAll('table.sapMListTbl:not([data-tssp-fit])')) {
        const heads = [...table.querySelectorAll(':scope > thead > tr > th.sapMListTblHeaderCell')];
        if (!heads.some((th) => th.style.width)) continue;
        const thin = (th) => {
          const w = th.getBoundingClientRect().width;
          return w > 0 && w < THIN_COL && th.textContent.trim().length > 3;
        };
        if (heads.some(thin)) table.setAttribute('data-tssp-fit', '');
      }
    },

    /** Marks tables on phones whose button is wider than its column and cut off (a TEA request's "Go to Enrollment"). */
    dropButtons() {
      if (!this.phone.matches) return;
      for (const btn of document.querySelectorAll('table.sapMListTbl:not([data-tssp-drop]) > tbody > tr > td.sapMListTblCell > button.sapMBtn')) {
        const cell = btn.parentElement;
        if (!(btn.querySelector('.sapMBtnContent, bdi') || btn).textContent.trim()) continue; // an icon
        if (btn.offsetWidth > cell.clientWidth && cell.clientWidth) btn.closest('table').setAttribute('data-tssp-drop', '');
      }
    },

    unfitTables() {
      for (const a of ['data-tssp-fit', 'data-tssp-drop']) document.querySelectorAll(`[${a}]`).forEach((el) => el.removeAttribute(a));
    },

    /** Folds a filter bar SAP has just drawn again. At most 40 times in 5 seconds, should something else keep undoing it. */
    refold() {
      if (!this.bars.length) return;
      const undone = [...this.bars].some((bar) => {
        const layout = bar.querySelector('.sapUiAFLayout');
        if (!layout || this.plain.get(bar) === layout.children.length) return false;
        return !layout.hasAttribute('data-tssp-folded') || !bar.querySelector('.tssp-filter-toggle') ||
          (!this.openBars.has(bar.id || 'filters') && !layout.querySelector(`[data-tssp-hide="${REASON}"]`));
      });
      if (!undone) return;
      const now = Date.now();
      this.drawn = this.drawn.filter((t) => now - t < 5000);
      if (this.drawn.length >= 40) return;
      this.drawn.push(now);
      this.foldFilters();
    },

    foldFilters() {
      for (const bar of document.querySelectorAll('.sapUiMdcFilterBarBase')) {
        const layout = bar.querySelector('.sapUiAFLayout');
        if (!layout) continue;
        const key = bar.id || 'filters';
        const open = this.openBars.has(key);
        const items = [...layout.children].filter((el) => el.classList.contains('sapUiAFLayoutItem') && !el.classList.contains('sapUiAFLayoutSpacer'));
        let folded = 0;
        for (const item of items) {
          this.emptyLabel(item);
          const fold = !open && !keepFilter(item);
          if (fold) {
            this.ctx.hideEl(item, REASON);
            folded++;
          } else if (item.getAttribute('data-tssp-hide') === REASON) {
            this.ctx.unhideEl(item);
          }
        }
        const extra = open ? items.filter((item) => !keepFilter(item)).length : folded;
        if (extra) this.plain.delete(bar);
        else this.plain.set(bar, layout.children.length);
        this.toggleButton(bar, layout, key, open, extra);
      }
    },

    toggleButton(bar, layout, key, open, extra) {
      let btn = bar.querySelector(':scope .tssp-filter-toggle');
      // TSS floats Go and Adapt Filters over the last filter row, at a spot it works out
      // from every filter; with some folded away they landed on top of the Term field.
      // The mark puts them on a row of their own (page.css).
      layout.toggleAttribute('data-tssp-folded', Boolean(extra));
      if (!extra) {
        btn && btn.remove();
        return;
      }
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tssp-filter-toggle';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          if (this.openBars.has(key)) this.openBars.delete(key);
          else this.openBars.add(key);
          this.ctx.store.set(OPEN_KEY, [...this.openBars]);
          this.apply();
        });
      }
      if (btn.previousElementSibling !== layout) layout.after(btn);
      const label = open ? 'Fewer filters' : `More filters (${extra})`;
      if (btn.textContent !== label) btn.textContent = label;
      btn.setAttribute('aria-expanded', String(open));
    },

    /** Hides the empty label over a field (the search box in Schedule of Classes). */
    emptyLabel(item) {
      const label = item.querySelector('label');
      const cell = label && label.closest('.sapUiVltCell');
      if (!cell || cell.querySelector('input')) return;
      const empty = !label.textContent.replace(/[\s:*]/g, '');
      if (cell.hasAttribute('data-tssp-nolabel') !== empty) cell.toggleAttribute('data-tssp-nolabel', empty);
    },

    removeFilters() {
      this.ctx.unhideAll(REASON);
      document.querySelectorAll('.tssp-filter-toggle').forEach((b) => b.remove());
      document.querySelectorAll('[data-tssp-folded]').forEach((el) => el.removeAttribute('data-tssp-folded'));
    }
  });
})();
