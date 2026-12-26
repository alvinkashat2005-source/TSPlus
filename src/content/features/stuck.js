/*
 * TSS sometimes opens the wrong screen: the address names a page or an app,
 * but what shows is the "My Home" screen (Pages, Apps, Favorites). A reload
 * fixes it.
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
 * What TS+ does: My Home goes out of sight the moment it shows in place of the
 * page the address names, and if the page does not come by itself the tab
 * reloads. It reloads right away when TSS said it failed to load or close an
 * app, or built the Student Overview or a course page in Schedule of Classes twice
 * (main-world.js): nothing else helps.
 * It used to ask TSS for the page again first; TSS was often still building it,
 * and that crashed it. The usual cause, two quick address changes on the way
 * home, is now prevented (main-world.js, "One way home").
 *
 * An app that is on its way is left alone: its component exists (made since the
 * last address change) or its files are being fetched (main-world.js knows both).
 *
 * To never loop, it reloads at most three times in a row (once a page has stayed up
 * for a few seconds that count starts over) and eight times in ten minutes. After
 * that it only offers a Reload button.
 */
(function () {
  const MY_HOME = '[id$="homeApp-component---myhome"]';
  const TICK_MS = 80;
  const STARTING_MS = 8000; // the tab is starting up: TSS passes through My Home by itself
  const RELOAD_START_MS = 3000;
  const RELOAD_DESK_MS = 1500; // wrong this long, with nothing loading
  const RELOAD_TOUCH_MS = 4000; // phones load an app more slowly
  const FINE_MS = 4000; // right this long: any trouble is over
  const LOADING_DESK_MS = 5000; // an app on its way gets this long before a reload
  const LOADING_TOUCH_MS = 9000;
  const ERROR_BOX = '.sapMDialogError, .sapMMessageDialog';
  const FAILED_RE = /component of the application could not be loaded|failed to load ui5 component/i;
  const CRASHED_RE = /getComponentData|getView\(\)\.getParent\(\)|getOwnerComponent\(\)/; // the Student Overview fell over while opening
  const SURE_MS = 100; // TSS said it failed: only long enough to be on screen
  const BROKEN_MS = 300; // the same for an app it failed to close
  const BROKEN_FRESH_MS = 60 * 1000;
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog, .sapUshellLoadingDialog';
  const KEY = 'tssp-stuck-reloads'; // in a row
  const WINDOW_MS = 2 * 60 * 1000;
  const MAX_RELOADS = 3;
  const ALL_KEY = 'tssp-stuck-all'; // whether or not a page was fine in between
  const ALL_WINDOW_MS = 10 * 60 * 1000;
  const MAX_ALL = 8;
  const COVER = 'tssp-wrongpage'; // hides My Home (page.css)

  /** On screen, whether or not TS+ made it see-through. */
  function placed(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  TSSPlus.register({
    name: 'stuck',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.since = 0;
      this.timer = setInterval(() => this.check(), TICK_MS);
    },
    stop() {
      clearInterval(this.timer);
      document.documentElement.classList.remove(COVER);
      this.close && this.close();
    },

    /** The page the address names when My Home shows in its place, or ''. */
    wrongPage() {
      const home = document.querySelector(MY_HOME);
      if (!home || !placed(home)) return '';
      const hash = location.hash;
      if (/^#Launchpad-openFLPPage\b/.test(hash)) return /[?&]pageId=/.test(hash) ? 'Launchpad-openFLPPage' : '';
      const app = /^#([A-Za-z][\w]*-[A-Za-z][\w]*)/.exec(hash);
      if (!app || /^Shell-home$/i.test(app[1])) return ''; // My Home itself
      if (this.broken()) return app[1]; // the app on the page is the one TSS could not close
      // An app that is there but hidden is an old copy TSS kept (it did not open it again).
      return [...document.querySelectorAll(`[id^="application-${app[1]}"]`)].some((el) => this.ctx.isVisible(el)) ? '' : app[1];
    },

    /** Something on screen says TSS is still loading. */
    busy() {
      return [...document.querySelectorAll(BUSY)].some((el) => this.ctx.isVisible(el) && !el.closest(MY_HOME));
    },

    /** TSS's launchpad failed to close an app a moment ago (main-world.js notes it): it will not recover by itself. */
    broken() {
      const at = Number(document.documentElement.getAttribute('data-tssp-flp-broken') || 0);
      return Boolean(at) && Date.now() - at < BROKEN_FRESH_MS;
    },

    /**
     * TSS made an app a second time over what was left of it (main-world.js notes which): the Student
     * Overview's cards stay empty, or a course in Schedule of Classes stays on its loading bars.
     */
    crashed() {
      const [at, app] = (document.documentElement.getAttribute('data-tssp-app-crashed') || '').split(' ');
      return Boolean(app) && Date.now() - Number(at) < BROKEN_FRESH_MS && location.hash.startsWith(`#${app}`);
    },

    /** TSS's own error box: "App could not be opened because the SAP UI5 component of the application could not be loaded." */
    failedApp() {
      return [...document.querySelectorAll(ERROR_BOX)].some((box) => {
        const said = box.textContent || '';
        return (FAILED_RE.test(said) || (CRASHED_RE.test(said) && this.wrongPage())) && this.ctx.isVisible(box);
      });
    },

    /** TSS is opening the app in the address right now (main-world.js answers at once). */
    loading() {
      document.dispatchEvent(new CustomEvent('tssplus:app-loading'));
      return document.documentElement.hasAttribute('data-tssp-app-loading');
    },

    recent(key, ms) {
      try {
        const list = JSON.parse(sessionStorage.getItem(key) || '[]');
        return list.filter((t) => Date.now() - t < ms);
      } catch (_) {
        return [];
      }
    },

    check() {
      if (document.hidden || this.done) return;
      const now = Date.now();
      const failed = this.failedApp() || this.crashed();
      const page = failed ? 'error' : this.wrongPage();
      document.documentElement.classList.toggle(COVER, Boolean(page) && !failed && navigator.onLine);
      if (!page || page !== this.page) {
        if (!page && this.page !== '') this.fineSince = now;
        this.page = page;
        this.since = now;
        if (!page) {
          if (this.fineSince && now - this.fineSince > FINE_MS && [...document.querySelectorAll('[id^="application-"]')].some((el) => this.ctx.isVisible(el))) {
            this.fineSince = 0;
            sessionStorage.removeItem(KEY);
          }
          return;
        }
      }
      if (failed || this.broken()) {
        if (now - this.since >= (failed ? SURE_MS : BROKEN_MS)) this.reload();
        return;
      }
      if (this.busy()) {
        this.since = now;
        return;
      }
      const waited = now - this.since;
      if (this.loading() && waited < (this.ctx.isTouch() ? LOADING_TOUCH_MS : LOADING_DESK_MS)) return;
      if (waited >= (this.ctx.isTouch() ? RELOAD_TOUCH_MS : performance.now() < STARTING_MS ? RELOAD_START_MS : RELOAD_DESK_MS)) this.reload();
    },

    reload() {
      // A class is being enrolled in, out of sight on this page (pass.js): not before TSS has answered.
      if (document.querySelector('iframe[name^="tssp-pass-run:"]')) return;
      if (!navigator.onLine) return; // that would trade the page for the browser's "no internet" one: once you are back online
      this.done = true;
      const recent = this.recent(KEY, WINDOW_MS);
      const all = this.recent(ALL_KEY, ALL_WINDOW_MS);
      let counted = false;
      if (recent.length < MAX_RELOADS && all.length < MAX_ALL) {
        try {
          sessionStorage.setItem(KEY, JSON.stringify([...recent, Date.now()]));
          sessionStorage.setItem(ALL_KEY, JSON.stringify([...all, Date.now()]));
          counted = true;
        } catch (_) {
          counted = false; // cannot count reloads here, so do not reload by ourselves
        }
      }
      if (counted) {
        location.reload();
        return;
      }
      document.documentElement.classList.remove(COVER);
      this.close = this.ctx.toast('TSS opened the wrong page. Reloading usually fixes it.', {
        timeout: 0, id: 'stuck', actions: [{ label: 'Reload', primary: true, run: () => location.reload() }]
      });
    }
  });
})();
