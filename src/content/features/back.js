/*
 * TSS's back button in a tab TSS opened by itself.
 *
 * Schedule of Classes' "Go To Enrollment" opens the enrollment page in a new
 * tab (seen in collected snapshots: the page starts from scratch, with no
 * address history in the tab). TSS's back button then has nowhere to go and
 * does nothing. When that happens, TS+ closes the tab, which brings back the
 * tab you came from, just as you left it.
 *
 * TS+ only steps in when TSS's own back did nothing: the tab has no history,
 * it was opened from TSS (another TSS tab opened it or sent you here), and
 * the address has not changed a moment after the tap. A tab you opened
 * yourself (a bookmark, a typed address) is never closed.
 */
(function () {
  const BACK = '#backBtn';
  const WAIT_MS = 500;

  function openedFromTss() {
    let opener = null;
    try {
      opener = window.opener;
    } catch (_) {
      opener = null;
    }
    if (opener) return true;
    try {
      return new URL(document.referrer).hostname === location.hostname;
    } catch (_) {
      return false;
    }
  }

  TSSPlus.register({
    name: 'back',
    setting: 'backClosesTab',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.onTap = (e) => {
        if (!e.target || !e.target.closest || !e.target.closest(BACK)) return;
        if (history.length > 1 || !openedFromTss()) return;
        const before = location.href;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.closeIfStuck(before), WAIT_MS);
      };
      document.addEventListener('click', this.onTap, true);
    },
    stop() {
      document.removeEventListener('click', this.onTap, true);
      clearTimeout(this.timer);
    },

    closeIfStuck(before) {
      if (location.href !== before || history.length > 1) return; // TSS went back after all
      // window.close() from the page's own world (main-world.js): the tab was opened by a script.
      document.dispatchEvent(new CustomEvent('tssplus:close-tab'));
      this.timer = setTimeout(() => {
        this.ctx.toast('This page opened in its own tab. Switch back to your other TSS tab, or close this one.', { id: 'back', timeout: 6000 });
      }, 400);
    }
  });
})();
