/*
 * TSS's back button, when it does nothing.
 *
 * In a tab TSS opened by itself:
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
 *
 * Anywhere else: some TSS pages swallow the back button (My TEA Requests, when
 * you came from a notification about a request: seen in a collected snapshot,
 * three taps and no change of address). When a second tap within a few seconds
 * still goes nowhere, and TSS is not asking you something, TS+ goes to the
 * home page. One tap is never enough: a page can use it to leave an edit mode.
 */
(function () {
  const BACK = '#backBtn';
  const WAIT_MS = 500;
  const AGAIN_MS = 5000; // two taps this close together that go nowhere mean the button is stuck
  const HOME = '#YStudent-Overview';
  const AT_HOME = /^#?$|^#(Shell-home|YStudent-Overview)(?![\w-])/;
  const ASKING = '.sapMDialog, .sapMBusyDialog, .sapUiLocalBusyIndicator, .sapUshellLoadingDialog';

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
        const before = location.href;
        if (history.length > 1 || !openedFromTss()) return this.tapped(before);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.closeIfStuck(before), WAIT_MS);
      };
      document.addEventListener('click', this.onTap, true);
    },
    stop() {
      document.removeEventListener('click', this.onTap, true);
      clearTimeout(this.timer);
    },

    /** Goes home when a second tap on the back button still leaves you on the same page. */
    tapped(before) {
      const last = this.last;
      this.last = { href: before, at: Date.now() };
      if (!last || last.href !== before || Date.now() - last.at > AGAIN_MS || AT_HOME.test(location.hash) || !/\/fiori/.test(location.pathname)) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (location.href !== before || [...document.querySelectorAll(ASKING)].some((el) => this.ctx.isVisible(el))) return;
        this.last = null;
        location.hash = HOME;
      }, WAIT_MS);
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
