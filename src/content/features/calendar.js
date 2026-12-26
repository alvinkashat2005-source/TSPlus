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
 *  - Days at once: TSS asks for the calendar's days again each time you go home, and its server takes
 *    five or six seconds (from a recording of the real site). Until then the dots are the ones from last
 *    time, kept in this browser, and it does not say "No classes", which nobody knows yet.
 *  - Classes in order: the day's classes under that calendar go by start time
 *    (TSS can list the 8 PM one above the 7 PM one). CSS order only.
 */
(function () {
  const SKIP = 'script, style, textarea, input, select, [contenteditable], #tssplus-root';
  const HAS_CLOCK = /\d:[0-5]\d/;
  const DOTS = 'calendarDots'; // { '202612': { '20261201': 'rgb(...)' } }: the marked days of the months seen last
  const MONTHS_KEPT = 6;
  const DRAWN_MS = 800; // TSS has the days: it draws them within this
  const GIVE_UP_MS = 25000;

  TSSPlus.register({
    name: 'calendar',
    start(ctx) {
      this.ctx = ctx;
      this.changed = new Map(); // text node -> { from, to }
      this.dots = {};
      this.asked = Date.now();
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
      ctx.store.get(DOTS, {}).then((dots) => {
        this.dots = dots;
        ctx.onReady(this.run);
      });
      this.onEvents = () => {
        clearTimeout(this.eventsTimer);
        this.asked = Date.now();
        this.drawn = false;
        const loading = this.eventsState() === 'loading';
        this.eventsTimer = setTimeout(() => {
          if (!loading) this.drawn = true;
          this.apply();
        }, loading ? GIVE_UP_MS : DRAWN_MS);
        this.apply();
      };
      document.addEventListener('tssplus:events', this.onEvents);
    },
    update() {
      this.apply();
    },
    stop() {
      this.unsub && this.unsub();
      this.restore();
      document.removeEventListener('tssplus:events', this.onEvents);
      clearTimeout(this.eventsTimer);
      document.querySelectorAll('.tssp-dot').forEach((el) => el.remove());
      document.documentElement.classList.remove('tssp-cal', 'tssp-calwait');
    },

    apply() {
      if (!document.body) return;
      document.documentElement.classList.add('tssp-cal');
      this.convert();
      this.sortDay();
      this.markDays();
    },

    /** What TSS is doing about the calendar's days (main-world.js): 'loading', 'here', 'failed' or null. */
    eventsState() {
      return document.documentElement.getAttribute('data-tssp-events');
    },

    /** The home page's calendar: last time's dots while TSS asks for the days, and TSS's own remembered once they are there. */
    markDays() {
      const html = document.documentElement;
      const days = [...document.querySelectorAll('.sapOvpBaseCard .sapUiCal .sapUiCalItem[data-sap-day]:not(.sapUiCalItemOtherMonth)')];
      const theirs = days.filter((d) => d.querySelector('.sapUiCalSpecialDate'));
      const state = this.eventsState();
      const waiting = Boolean(days.length) && !theirs.length && (state === 'loading' || state === 'here') && !this.drawn && Date.now() - this.asked < GIVE_UP_MS;
      if (html.classList.contains('tssp-calwait') !== waiting) html.classList.toggle('tssp-calwait', waiting);
      for (const day of days) {
        const iso = day.getAttribute('data-sap-day');
        const color = waiting ? (this.dots[iso.slice(0, 6)] || {})[iso] : '';
        const old = day.querySelector('.tssp-dot');
        if (!color) old && old.remove();
        else if (!old) {
          const dot = this.ctx.h('div', { class: 'tssp-dot', 'aria-hidden': 'true' });
          dot.style.backgroundColor = color;
          day.prepend(dot);
        }
      }
      // Theirs, whole: a day without a class any more goes too.
      if (state !== 'here' || !this.drawn || !days.length) return;
      const month = days[0].getAttribute('data-sap-day').slice(0, 6);
      const now = Object.fromEntries(theirs.map((d) => [d.getAttribute('data-sap-day'), getComputedStyle(d.querySelector('.sapUiCalSpecialDate')).backgroundColor]));
      if (JSON.stringify(now) === JSON.stringify(this.dots[month] || {})) return;
      const all = { ...this.dots, [month]: now };
      this.dots = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)).slice(-MONTHS_KEPT));
      this.ctx.store.set(DOTS, this.dots);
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
