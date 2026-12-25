/*
 * My Courses.
 *
 *  - Courses going on or coming up are at the top, soonest first; the ones you
 *    completed are under them, newest first. TSS mixes them. Rows are only
 *    reordered on screen (CSS order), so TSS's own list is untouched.
 *  - On computers each course takes two lines instead of four: its section and
 *    quarter side by side, without the course code TSS repeats above them.
 *  - A course clicked under "Enrolled Courses" on the home page opens here:
 *    home.js leaves a note saying which one, and this presses its row once the
 *    list is up. If it is not in the list, My Courses just stays open.
 *
 * Structure from a snapshot of the real page: one li.sapMObjLItem per course
 * with "POLI-104U (P-001-001)", "Fall Quarter 2026/2027" and a status such as
 * "Enrolled" or "Completed with Success".
 */
(function () {
  const PAGE = /^#ZUSModule-/;
  const LIST = 'ul[id*="mymodList"]';
  const DONE_RE = /^(completed|failed|withdrawn|dropped|cancell?ed|not passed)/i;
  const OPEN_KEY = 'tssp-open-course';
  const OPEN_MS = 20000; // how long after the click a course is still opened

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  function readRow(li) {
    const P = globalThis.TSSPlusParse;
    const attrs = [...li.querySelectorAll('.sapMObjectAttributeDiv')].map(text);
    return {
      code: attrs.map(P.findCourseCode).find(Boolean) || '',
      q: attrs.map(P.quarterFromTerm).find(Boolean) || '',
      done: DONE_RE.test(text(li.querySelector('.sapMObjStatusText')))
    };
  }

  TSSPlus.register({
    name: 'courses',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.run = () => this.apply();
      this.unsub = ctx.onMutations(this.run);
      ctx.onReady(this.run);
      // Left before the list came: the course picked on the home page is not opened on a later visit.
      this.onLeave = () => {
        try {
          if (!PAGE.test(location.hash)) sessionStorage.removeItem(OPEN_KEY);
        } catch (_) {
          /* no storage, no note */
        }
      };
      window.addEventListener('hashchange', this.onLeave);
    },
    stop() {
      window.removeEventListener('hashchange', this.onLeave);
      this.unsub && this.unsub();
      for (const ul of document.querySelectorAll('[data-tssp-sorted]')) {
        ul.removeAttribute('data-tssp-sorted');
        for (const li of ul.children) {
          this.set(li, '', false);
          li.removeAttribute('data-tssp-at');
        }
      }
      document.querySelectorAll('[data-tssp-twice]').forEach((el) => el.removeAttribute('data-tssp-twice'));
    },

    set(li, order, first) {
      if (li.getAttribute('data-tssp-at') !== order) li.setAttribute('data-tssp-at', order); // core.js notices when UI5 takes it, and the order with it
      if (li.style.getPropertyValue('order') !== order) {
        if (order) li.style.setProperty('order', order);
        else li.style.removeProperty('order');
      }
      if (first !== li.hasAttribute('data-tssp-done')) li.toggleAttribute('data-tssp-done', first);
    },

    apply() {
      if (!PAGE.test(location.hash)) return;
      for (const ul of document.querySelectorAll(LIST)) {
        const rows = [...ul.querySelectorAll(':scope > li.sapMObjLItem')].map((li, i) => ({ li, i, ...readRow(li) }));
        if (!rows.length) continue;
        const sorted = [...rows].sort((a, b) => (a.done - b.done) ||
          (a.done ? b.q.localeCompare(a.q) : a.q.localeCompare(b.q)) || a.i - b.i);
        const firstDone = sorted.find((r) => r.done);
        const mixed = firstDone && !sorted[0].done;
        for (const { li } of rows) {
          const [code, section] = li.querySelectorAll('.sapMObjLAttrDiv');
          const twice = Boolean(code && section && text(code) && text(section).startsWith(`${text(code)} (`));
          if (code && twice !== code.hasAttribute('data-tssp-twice')) code.toggleAttribute('data-tssp-twice', twice);
        }
        sorted.forEach((r, n) => this.set(r.li, String(n + 1), Boolean(mixed) && r === firstDone));
        for (const li of ul.children) if (!li.matches('li.sapMObjLItem')) this.set(li, '999', false);
        if (!ul.hasAttribute('data-tssp-sorted')) ul.setAttribute('data-tssp-sorted', '');
        this.openWanted(rows);
      }
    },

    /** Opens the course picked on the home page. */
    openWanted(rows) {
      let want = null;
      try {
        want = JSON.parse(sessionStorage.getItem(OPEN_KEY) || 'null');
      } catch (_) {
        want = null;
      }
      if (!want) return;
      const row = rows.find((r) => r.code === want.code && r.q === want.q && !r.done) || rows.find((r) => r.code === want.code && r.q === want.q);
      const late = Date.now() - want.at > OPEN_MS;
      if (!row && !late) return; // the list may still be filling
      sessionStorage.removeItem(OPEN_KEY);
      if (!row || late) return;
      setTimeout(() => {
        let pressed = false;
        const mark = () => (pressed = true);
        row.li.addEventListener('tssplus-pressed', mark, { once: true });
        document.dispatchEvent(new CustomEvent('tssplus:press', { detail: row.li.id }));
        row.li.removeEventListener('tssplus-pressed', mark);
        if (!pressed) row.li.click();
      }, 0);
    }
  });

  /** For the home page: go to My Courses, and on to one course when given. */
  globalThis.TSSPlusCourses = {
    open(course) {
      try {
        if (course && course.code) sessionStorage.setItem(OPEN_KEY, JSON.stringify({ ...course, at: Date.now() }));
        else sessionStorage.removeItem(OPEN_KEY);
      } catch (_) {
        /* My Courses still opens */
      }
      location.hash = '#ZUSModule-display?TileType=MYMOD&/MyModules';
    }
  };
})();
