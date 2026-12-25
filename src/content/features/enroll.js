/*
 * The enrollment page, tidied for phones.
 *
 * A class's enrollment page (My Courses > event package, reached from Schedule
 * of Classes with "Go To Enrollment") is an ObjectPage. From a collected
 * snapshot of the real page (phone, compact):
 *  - title, a big round icon, then seven fields (Course, Credits, Viewing,
 *    Grading Option, Academic Year & Session, Event Package Name, Open Seats),
 *    each a label over a value, some with a small "change" arrow button, one
 *    per row with wide margins;
 *  - a section with the id "loadingSection" that shows TSS's loading dots and
 *    stays empty;
 *  - a 40px floating bottom bar with "Enroll / Save" (SAP's "Book / Save",
 *    reworded by TS+ unless that is off) and a star.
 *
 * On phones TS+:
 *  - makes "Enroll / Save" a big full-width button, growing the bar upward so
 *    nothing is cut off (it is TSS's own button: it does what it did before);
 *  - drops the decorative icon and sets the fields in two columns, with what
 *    you can change (Grading Option, Viewing) as full-width boxes you tap to
 *    pick, which press TSS's own arrow button;
 *  - puts away the loading section once it has stayed empty for a few seconds
 *    (it comes back by itself if TSS ever fills it);
 *  - in the class details, leaves out the labels with nothing under them
 *    (Modality, Credit Options and Event Text were empty in the snapshot).
 * On computers it only drops the icon, the empty labels and spaces and the stuck
 * loading section, and shows the status in the size of the other fields.
 * Nothing is removed from TSS; turning the setting off puts everything back.
 */
(function () {
  const FOOTER = '.sapUxAPObjectPageFooter, .sapFDynamicPageActualFooterControl, .sapFDynamicPageFooter, .sapMPageFooter, .sapMFooter-CTX, footer';
  const FOOT_ROOT = '.sapUxAPObjectPageFooter, .sapFDynamicPageFooter, .sapMPageFooter';
  // "Enroll / Save", or SAP's own "Book / Save" before TS+ rewords it.
  const ENROLL_RE = /^(enrol|book(?!mark))/i;
  const LOADING = '[id$="loadingSection"].sapUiLocalBusy, [id$="loadingSection"][aria-busy="true"]';
  const LOADING_GIVE_UP_MS = 4000;
  const HIDE = 'enroll';
  // Field order: what you read first, then what you can change.
  const ORDER = [
    [/^course$/i, 1, 1], [/^credits$/i, 2, 1], [/^open seats$/i, 3, 1], [/^event package/i, 4, 1],
    [/^grading/i, 5, 2], [/^viewing$/i, 6, 2], [/^academic year/i, 7, 2]
  ];
  const MARKS = ['data-tssp-enroll', 'data-tssp-enroll-bar', 'data-tssp-enroll-foot', 'data-tssp-enroll-page',
    'data-tssp-fields', 'data-tssp-field', 'data-tssp-pick', 'data-tssp-wide'];

  const text = (el) => (el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  /** Presses TSS's own button through UI5 (main-world.js); a plain click when UI5 is not there. */
  function press(btn) {
    if (btn.id) {
      let pressed = false;
      const mark = () => (pressed = true);
      btn.addEventListener('tssplus-pressed', mark, { once: true });
      document.dispatchEvent(new CustomEvent('tssplus:press', { detail: btn.id }));
      btn.removeEventListener('tssplus-pressed', mark);
      if (pressed) return;
    }
    btn.click();
  }

  TSSPlus.register({
    name: 'enroll',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.loadingSince = new WeakMap();
      this.pickers = new WeakMap(); // a row you tap to pick -> TSS's button in it
      this.unsub = ctx.onMutations(() => this.apply());
      this.timer = setInterval(() => this.watchLoading(), 1000);
      ctx.onReady(() => this.apply());
    },
    stop() {
      this.unsub && this.unsub();
      clearInterval(this.timer);
      this.clear();
    },
    update() {
      this.apply();
    },

    clear() {
      for (const el of document.querySelectorAll(MARKS.map((m) => `[${m}]`).join(', '))) {
        for (const m of MARKS) el.removeAttribute(m);
        el.style.removeProperty('order');
      }
      this.ctx.unhideAll(HIDE);
    },

    apply() {
      let page = null;
      for (const btn of document.querySelectorAll('button.sapMBtn')) {
        const foot = btn.closest(FOOTER);
        if (!foot || !ENROLL_RE.test(text(btn))) {
          if (btn.hasAttribute('data-tssp-enroll')) btn.removeAttribute('data-tssp-enroll');
          continue;
        }
        if (!btn.hasAttribute('data-tssp-enroll')) btn.setAttribute('data-tssp-enroll', '');
        const bar = btn.closest('.sapMTB, .sapMIBar, .sapMBar');
        if (bar && foot.contains(bar) && !bar.hasAttribute('data-tssp-enroll-bar')) bar.setAttribute('data-tssp-enroll-bar', '');
        // The bar sits in a fixed-height strip: let the strip grow with it, or the button is cut off.
        const root = btn.closest(FOOT_ROOT);
        if (root && root !== bar && !root.hasAttribute('data-tssp-enroll-foot')) root.setAttribute('data-tssp-enroll-foot', '');
        page = page || btn.closest('.sapUxAPObjectPageLayout');
      }
      if (page) this.tidy(page);
    },

    /**
     * The class details (Modality, Meeting Times, Credit Options, Event Text...) are
     * label/value pairs in TSS forms; several are always empty. Pairs with nothing in
     * them are put away, and come back when TSS fills them.
     */
    hideEmptyPairs(page) {
      for (const cell of page.querySelectorAll('.sapUiFormResGridCont > .sapUiRespGridBreak')) {
        const value = cell.nextElementSibling;
        if (!cell.querySelector('.sapMLabel') || !value || value.classList.contains('sapUiRespGridBreak')) continue;
        const empty = !text(value) && !value.querySelector('input, textarea, button, a, img, .sapUiIcon, .sapMObjStatusIcon');
        for (const el of [cell, value]) {
          const mine = el.getAttribute('data-tssp-hide') === HIDE;
          if (empty && !mine) this.ctx.hideEl(el, HIDE);
          else if (!empty && mine) this.ctx.unhideEl(el);
        }
      }
    },

    /** Two columns of fields; the ones you can change become boxes you tap to pick. */
    tidy(page) {
      if (!page.hasAttribute('data-tssp-enroll-page')) page.setAttribute('data-tssp-enroll-page', '');
      this.hideEmptyPairs(page);
      const head = page.querySelector('.sapUxAPObjectPageHeaderContent') || page.querySelector('.sapUxAPObjectPageHeaderDetails');
      if (!head) return;
      const fields = [];
      for (const label of head.querySelectorAll('.sapMLabel')) {
        // A field is the box holding the label and its value (label first, value after).
        let box = label.parentElement;
        while (box && box !== head && !box.querySelector('.sapMObjStatus, .sapMText')) box = box.parentElement;
        if (!box || box === head || fields.some((f) => f.box === box)) continue;
        fields.push({ box, name: text(label) });
      }
      if (fields.length < 3) return;
      const grid = fields[0].box.parentElement;
      if (!fields.every((f) => f.box.parentElement === grid)) return;
      if (!grid.hasAttribute('data-tssp-fields')) grid.setAttribute('data-tssp-fields', '');
      for (const { box, name } of fields) {
        if (box.getAttribute('data-tssp-field') !== name) box.setAttribute('data-tssp-field', name);
        const rule = ORDER.find(([re]) => re.test(name));
        const order = String(rule ? rule[1] : 50);
        if (box.style.getPropertyValue('order') !== order) box.style.setProperty('order', order, 'important');
        // Long values get the whole row (the label does not count).
        const value = text(box).slice(name.length).trim();
        const wide = Boolean(rule && rule[2] === 2) || value.length > 24;
        if (wide !== box.hasAttribute('data-tssp-wide')) box.toggleAttribute('data-tssp-wide', wide);
        const btn = [...box.querySelectorAll('button.sapMBtn')].find((b) => !b.classList.contains('sapMBtnDisabled'));
        const row = btn && btn.parentElement && btn.closest('.sapMHBox, .sapMFlexBox:not([data-tssp-field])');
        if (row && box.contains(row)) {
          if (!row.hasAttribute('data-tssp-pick')) {
            row.setAttribute('data-tssp-pick', '');
            row.setAttribute('role', 'button');
            row.setAttribute('tabindex', '0');
          }
          // UI5 can take the marks off a row it draws again and keep the row: it listens already then, and two would press twice.
          const known = this.pickers.has(row);
          this.pickers.set(row, btn);
          if (known) continue;
          const go = (e) => {
            const now = this.pickers.get(row);
            if (!row.hasAttribute('data-tssp-pick') || now.contains(e.target)) return; // TSS's own arrow handles its own taps
            e.preventDefault();
            press(now);
          };
          row.addEventListener('click', go);
          row.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && go(e));
        }
      }
    },

    /** TSS's "loadingSection" stays empty with its loading dots up: put it away after a few seconds. */
    watchLoading() {
      for (const sec of document.querySelectorAll('[id$="loadingSection"]')) {
        // Empty: nothing in its blocks (its hidden "Show More" link does not count).
        const blocks = [...sec.querySelectorAll('.sapUxAPBlockContainer')];
        const stuck = sec.matches(LOADING) && blocks.length > 0 && blocks.every((b) => !text(b));
        if (!stuck) {
          this.loadingSince.delete(sec);
          if (sec.getAttribute('data-tssp-hide') === HIDE) this.ctx.unhideEl(sec);
          continue;
        }
        if (!this.loadingSince.has(sec)) this.loadingSince.set(sec, Date.now());
        if (Date.now() - this.loadingSince.get(sec) >= LOADING_GIVE_UP_MS) this.ctx.hideEl(sec, HIDE);
      }
    }
  });
})();
