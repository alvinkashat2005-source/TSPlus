/*
 * TSS sometimes opens the wrong screen: the address names a page or an app,
 * but what shows is the "My Home" screen (Pages, Apps, Favorites). A reload
 * fixes it, so TS+ reloads by itself once the wrong screen has stayed up for a moment.
 *
 * Seen in collected snapshots of the real page (home, phone): the My Home
 * view is #__renderer0---homeApp-component---myhome while the address names
 * a launchpad page (#Launchpad-openFLPPage?pageId=YUCSD_P_STU) or the
 * Student Overview app (#YStudent-Overview?sap-app-origin-hint=), and no app is loaded.
 * TSS can also fail to load an app outright and say so in an error box ("Failed to
 * load UI5 component for navigation intent #YStudent-Overview"); a reload fixes that too.
 * And its launchpad can fail to close an app ("exception when trying to close sapui5
 * application with id 'application-YStudent-Overview'"); the old app stays on the page,
 * hidden, and My Home shows. So an app only counts as loading when it is on screen.
 *
 * To never loop, it reloads at most twice in two minutes; after that it only
 * offers a Reload button.
 */
(function () {
  const MY_HOME = '[id$="homeApp-component---myhome"]';
  const SETTLE_MS = 2500; // the wrong screen must stay this long (TSS passes through it while loading)
  const APP_SETTLE_MS = 5000; // an app can take a while to load on a phone, with My Home still up
  const APP_SETTLE_DESK_MS = 3000; // computers are quicker
  const ERROR_BOX = '.sapMDialogError, .sapMMessageDialog';
  const FAILED_RE = /component of the application could not be loaded|failed to load ui5 component/i;
  const FAILED_SETTLE_MS = 200;
  const BROKEN_SETTLE_MS = 1000; // My Home up after TSS's launchpad failed to close an app
  const BROKEN_FRESH_MS = 60 * 1000;
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog, .sapUshellLoadingDialog';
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
      this.timer = setInterval(() => this.check(), 100); // often enough for the 0.2 s wait on the error box
    },
    stop() {
      clearInterval(this.timer);
      this.close && this.close();
    },

    /**
     * How long the screen has to stay up to count as wrong, or 0 when it is fine:
     * TSS shows My Home while the address names a launchpad page or an app.
     */
    wrongScreen() {
      if (this.failedApp()) return FAILED_SETTLE_MS;
      const home = document.querySelector(MY_HOME);
      if (!home || !this.ctx.isVisible(home)) return 0;
      const hash = location.hash;
      if (/^#Launchpad-openFLPPage\b/.test(hash)) return /[?&]pageId=/.test(hash) ? SETTLE_MS : 0;
      const app = /^#([A-Za-z][\w]*-[A-Za-z][\w]*)/.exec(hash);
      if (!app || /^Shell-home$/i.test(app[1])) return 0; // My Home itself
      // TSS's launchpad failed to close an app (main-world.js notes it): it will not
      // recover by itself, so do not wait for a loading app.
      const broken = Number(document.documentElement.getAttribute('data-tssp-flp-broken') || 0);
      if (broken && Date.now() - broken < BROKEN_FRESH_MS) return BROKEN_SETTLE_MS;
      // Still loading: the app is on screen, or something on screen says it is busy.
      // An app that is there but hidden is an old copy TSS kept (it did not open it again).
      const shown = [...document.querySelectorAll(`[id^="application-${app[1]}"]`)].some((el) => this.ctx.isVisible(el));
      if (shown) return 0;
      if ([...document.querySelectorAll(BUSY)].some((el) => this.ctx.isVisible(el) && !el.closest(MY_HOME))) return 0;
      return this.ctx.isTouch() ? APP_SETTLE_MS : APP_SETTLE_DESK_MS;
    },

    /** TSS's own error box: "App could not be opened because the SAP UI5 component of the application could not be loaded." */
    failedApp() {
      return [...document.querySelectorAll(ERROR_BOX)].some((box) => this.ctx.isVisible(box) && FAILED_RE.test(box.textContent || ''));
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
      const settle = this.wrongScreen();
      const where = settle ? location.hash : '';
      if (!settle || where !== this.where) {
        this.since = 0;
        this.where = where;
        if (!settle) return;
      }
      if (!this.since) this.since = Date.now();
      if (Date.now() - this.since < settle) return;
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
