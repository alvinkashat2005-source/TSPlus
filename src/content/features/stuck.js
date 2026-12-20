/*
 * TSS sometimes opens the wrong screen: the address is a launchpad page
 * (#Launchpad-openFLPPage?pageId=...), but what shows is the "My Home" screen
 * (Pages, Apps, Favorites) with no tab selected. A reload fixes it, so TS+
 * reloads by itself once the wrong screen has stayed up for a moment.
 *
 * Seen in a collected snapshot of the real page (home, phone): the My Home
 * view is #__renderer0---homeApp-component---myhome while the address names
 * pageId=YUCSD_P_STU.
 *
 * To never loop, it reloads at most twice in two minutes; after that it only
 * offers a Reload button.
 */
(function () {
  const MY_HOME = '[id$="homeApp-component---myhome"]';
  const SETTLE_MS = 2500; // the wrong screen must stay this long (TSS passes through it while loading)
  const KEY = 'tssp-stuck-reloads';
  const WINDOW_MS = 2 * 60 * 1000;
  const MAX_RELOADS = 2;

  TSSPlus.register({
    name: 'stuck',
    setting: 'fixStuckPages',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.since = 0;
      this.timer = setInterval(() => this.check(), 500);
    },
    stop() {
      clearInterval(this.timer);
      this.close && this.close();
    },

    /** The address names a page, but TSS is showing My Home instead. */
    wrongScreen() {
      const hash = location.hash;
      if (!/^#Launchpad-openFLPPage\b/.test(hash) || !/[?&]pageId=/.test(hash)) return false;
      const home = document.querySelector(MY_HOME);
      return Boolean(home && this.ctx.isVisible(home));
    },

    recent() {
      try {
        const list = JSON.parse(sessionStorage.getItem(KEY) || '[]');
        return list.filter((t) => Date.now() - t < WINDOW_MS);
      } catch (_) {
        return [];
      }
    },

    check() {
      if (document.hidden || this.done) return;
      if (!this.wrongScreen()) {
        this.since = 0;
        return;
      }
      if (!this.since) this.since = Date.now();
      if (Date.now() - this.since < SETTLE_MS) return;
      this.done = true;
      const recent = this.recent();
      let counted = false;
      if (recent.length < MAX_RELOADS) {
        try {
          sessionStorage.setItem(KEY, JSON.stringify([...recent, Date.now()]));
          counted = true;
        } catch (_) {
          counted = false; // cannot count reloads here, so do not reload by ourselves
        }
      }
      if (!counted) {
        this.close = this.ctx.toast('TSS opened the wrong page. Reloading usually fixes it.', {
          timeout: 0, id: 'stuck', actions: [{ label: 'Reload', primary: true, run: () => location.reload() }]
        });
        return;
      }
      this.ctx.toast('TSS opened the wrong page. Reloading to fix it.', { id: 'stuck', timeout: 3000 });
      setTimeout(() => location.reload(), 700);
    }
  });
})();
