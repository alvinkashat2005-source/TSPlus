/*
 * Schedule of Classes opens with its two required boxes, Academic Year and
 * Term, empty. TSS fills them in itself, but only once you search (seen in a
 * recording of the real site). TS+ fills them in as the page opens, with the
 * quarter you would be enrolling in (parse.js, browseQuarter).
 *
 * Once each time the page opens, and only while both are empty: what you
 * picked, cleared, or come back to stays. main-world.js does the filling, with
 * SAP's own call for it, and picks from the years and terms TSS offers.
 *
 * In a tab that was open while TS+ was updated, Chrome cuts this copy off from what TS+ saved. It
 * can still fill the boxes, going by the pass times it read before that (core.js, store).
 */
TSSPlus.register({
  name: 'schedule',
  YEAR: 'input[id*="FilterBar::YUCSD_CON_MODULE::FilterField::AcademicYear"]',
  start(ctx) {
    if (!ctx.isTop) return;
    this.ctx = ctx;
    this.run = () => this.apply();
    ctx.store.get('passTimes', []); // read once now, for later
    ctx.onReady(this.run);
    this.unsub = ctx.onMutations(this.run);
  },
  stop() {
    this.unsub && this.unsub();
    this.asked = null;
  },
  async apply() {
    const box = /^#YSchedule-view/i.test(location.hash) ? document.querySelector(this.YEAR) : null;
    if (!box || box === this.asked) return;
    this.asked = box;
    const { parse, store } = this.ctx;
    const want = parse.termFields(parse.browseQuarter(new Date(), await store.get('passTimes', [])));
    if (this.running && want) document.dispatchEvent(new CustomEvent('tssplus:fill-term', { detail: JSON.stringify(want) }));
  }
});
