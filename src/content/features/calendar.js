/*
 * Times and calendars.
 *
 *  - 12-hour times: TSS shows class times in 24-hour time on the home page's
 *    "Upcoming Classes" card ("19:00 - 19:50 (00:50hr)"). Texts that are
 *    exactly a time range (see TSSPlusParse.to12h) are rewritten in place,
 *    and put back when the setting is turned off. If TSS redraws one, the
 *    shared observer sees the change and it is converted again.
 *  - Cleaner calendar: the month calendar in home page cards (sap.ui.unified
 *    Calendar, structure from a snapshot of the real card) fills the card,
 *    loses the grey weekend boxes, and shows class days as dots under the
 *    date. CSS in page.css, under html.tssp-cal.
 *  - Classes in order: the day's classes under that calendar go by start time
 *    (TSS can list the 8 PM one above the 7 PM one). CSS order only.
 */
(function () {
  const SKIP = 'script, style, textarea, input, select, [contenteditable], #tssplus-root';
  const HAS_CLOCK = /\d:[0-5]\d/;

  TSSPlus.register({
    name: 'calendar',
    start(ctx) {
      this.ctx = ctx;
      this.changed = new Map(); // text node -> { from, to }
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
    },
    update() {
      this.apply();
    },
    stop() {
      this.unsub && this.unsub();
      this.restore();
      document.documentElement.classList.remove('tssp-cal');
    },

    apply() {
      if (!document.body) return;
      document.documentElement.classList.add('tssp-cal');
      this.convert();
      this.sortDay();
    },

    /** Orders the classes of the day by when they start. */
    sortDay() {
      for (const ul of document.querySelectorAll('.sapOvpBaseCard .columns .sapMListUl')) {
        const rows = [...ul.querySelectorAll(':scope > li.sapMNLI')];
        const at = rows.map((li) => {
          const m = /(\d{1,2}):(\d{2})\s*([AP])?/i.exec((li.querySelector('.sapMNLITitleText') || li).textContent);
          return m ? (m[3] ? (Number(m[1]) % 12) + (/p/i.test(m[3]) ? 12 : 0) : Number(m[1])) * 60 + Number(m[2]) : 1440;
        });
        const sorted = at.every((t, i) => !i || t >= at[i - 1]);
        if (sorted === ul.hasAttribute('data-tssp-day')) ul.toggleAttribute('data-tssp-day', !sorted);
        rows.forEach((li, i) => {
          const order = sorted ? '' : String(at[i]);
          if (li.style.getPropertyValue('order') !== order) li.style.setProperty('order', order);
          if (order && li.getAttribute('data-tssp-at') !== order) li.setAttribute('data-tssp-at', order); // core.js notices when UI5 takes it, and the order with it
          else if (!order && li.hasAttribute('data-tssp-at')) li.removeAttribute('data-tssp-at');
        });
      }
    },

    convert() {
      const P = globalThis.TSSPlusParse;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (HAS_CLOCK.test(n.data) && !n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
      });
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const seen = this.changed.get(n);
        if (seen && seen.to === n.data) continue;
        const to = P.to12h(n.data);
        if (to === null) continue;
        this.changed.set(n, { from: n.data, to });
        n.data = to;
      }
      for (const n of this.changed.keys()) if (!n.isConnected) this.changed.delete(n);
    },

    restore() {
      for (const [n, { from, to }] of this.changed) if (n.isConnected && n.data === to) n.data = from;
      this.changed.clear();
    }
  });
})();
