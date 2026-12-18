/*
 * Phone fixes that apply across TSS, based on snapshots of the real pages
 * (Schedule of Classes, Academic History, My Timetable and others):
 *
 *  - Compact tables: on phones, UI5 tables move extra columns into a "pop-in"
 *    under each row, one field per line. In Academic History that made every
 *    course about 320px tall. The pop-in becomes a 3-column grid (CSS in
 *    page.css); long values get a full row.
 *  - Fewer filters: Schedule of Classes stacks 13 filter fields (about 900px)
 *    above the results. The search box, required filters, filled-in filters
 *    and the one you are typing in stay; the rest fold behind "More filters".
 *  - Fit to phone: page header photos shrink and the timetable uses the full
 *    screen width (CSS only, in page.css).
 */
(function () {
  const PHONE = '(max-width: 640px)';
  const WIDE_TEXT = 22; // pop-in values longer than this get a row of their own
  const REASON = 'filters';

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
      // Re-check when a filter loses focus: it may have been cleared.
      this.onFocusOut = () => setTimeout(this.run, 50);
      document.addEventListener('focusout', this.onFocusOut, true);
      ctx.onReady(this.run);
    },
    update() {
      this.apply();
    },
    stop() {
      this.phone.removeEventListener('change', this.run);
      document.removeEventListener('focusout', this.onFocusOut, true);
      this.unsub && this.unsub();
      this.removeFilters();
      document.documentElement.classList.remove('tssp-tables', 'tssp-phonefit');
      document.querySelectorAll('[data-tssp-pop]').forEach((el) => {
        el.removeAttribute('data-tssp-pop');
        el.removeAttribute('data-tssp-wide');
      });
    },

    apply() {
      const s = this.ctx.settings;
      const html = document.documentElement;
      if (!document.body) return;
      html.classList.toggle('tssp-tables', !!s.compactTables);
      html.classList.toggle('tssp-phonefit', !!s.phoneFit);
      if (s.compactTables) this.markWideValues();
      if (s.compactFilters && this.phone.matches) this.foldFilters();
      else this.removeFilters();
    },

    markWideValues() {
      for (const row of document.querySelectorAll('.sapMListTblSubCntRow:not([data-tssp-pop])')) {
        row.setAttribute('data-tssp-pop', '');
        const val = row.querySelector('.sapMListTblSubCntVal');
        if (val && val.textContent.trim().length > WIDE_TEXT) row.setAttribute('data-tssp-wide', '');
      }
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
          const fold = !open && !keepFilter(item);
          if (fold) {
            this.ctx.hideEl(item, REASON);
            folded++;
          } else if (item.getAttribute('data-tssp-hide') === REASON) {
            this.ctx.unhideEl(item);
          }
        }
        const extra = open ? items.filter((item) => !keepFilter(item)).length : folded;
        this.toggleButton(bar, layout, key, open, extra);
      }
    },

    toggleButton(bar, layout, key, open, extra) {
      let btn = bar.querySelector(':scope .tssp-filter-toggle');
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
          this.apply();
        });
      }
      if (btn.previousElementSibling !== layout) layout.after(btn);
      const label = open ? 'Fewer filters' : `More filters (${extra})`;
      if (btn.textContent !== label) btn.textContent = label;
      btn.setAttribute('aria-expanded', String(open));
    },

    removeFilters() {
      this.ctx.unhideAll(REASON);
      document.querySelectorAll('.tssp-filter-toggle').forEach((b) => b.remove());
    }
  });
})();
