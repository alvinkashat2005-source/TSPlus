/*
 * The Enroll button, up front.
 *
 * On a class's enrollment page (My Courses > event package, reached from
 * Schedule of Classes with "Go To Enrollment"), TSS puts "Enroll / Save"
 * (SAP's "Book / Save", reworded by TS+ unless that is turned off) in
 * its floating bottom bar as one ordinary-sized button beside a star. On
 * phones TS+ makes it a big full-width button, so the one thing the page is
 * for is the first thing you see. It is TSS's own button, only bigger: it does
 * exactly what it did before.
 *
 * Seen in a screenshot of the real page (phone, dark theme): the bar holds
 * "Enroll / Save" and a star, above it TSS's loading dots.
 */
(function () {
  const FOOTER = '.sapFDynamicPageActualFooterControl, .sapFDynamicPageFooter, .sapUxAPObjectPageFooter, .sapMPageFooter, .sapMFooter-CTX, footer';
  // "Enroll / Save", or SAP's own "Book / Save" when TS+'s Enroll wording is off.
  const ENROLL_RE = /^(enrol|book(?!mark))/i;
  const MARK = 'data-tssp-enroll';
  const BAR = 'data-tssp-enroll-bar';

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  TSSPlus.register({
    name: 'enroll',
    setting: 'bigEnroll',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.unsub = ctx.onMutations(() => this.apply());
      ctx.onReady(() => this.apply());
    },
    stop() {
      this.unsub && this.unsub();
      this.clear();
    },
    update() {
      this.apply();
    },

    clear() {
      for (const el of document.querySelectorAll(`[${MARK}], [${BAR}]`)) {
        el.removeAttribute(MARK);
        el.removeAttribute(BAR);
      }
    },

    apply() {
      for (const btn of document.querySelectorAll('button.sapMBtn, button[class*="sapMBtn"]')) {
        const foot = btn.closest(FOOTER);
        const on = Boolean(foot) && ENROLL_RE.test(text(btn));
        if (on === btn.hasAttribute(MARK)) continue;
        const bar = btn.closest('.sapMTB, .sapMIBar, .sapMBar') || btn.parentElement;
        if (on) {
          btn.setAttribute(MARK, '');
          if (bar && foot.contains(bar)) bar.setAttribute(BAR, '');
        } else {
          btn.removeAttribute(MARK);
          if (bar && !bar.querySelector(`[${MARK}]`)) bar.removeAttribute(BAR);
        }
      }
    }
  });
})();
