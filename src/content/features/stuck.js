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
 * What TS+ does, quickest first:
 *  1. My Home goes out of sight the moment it shows in place of the page the
 *     address names, so the wrong page does not flash up.
 *  2. A moment later TS+ asks TSS to open that page again, in place: it changes
 *     nothing but an empty parameter TSS itself adds and drops
 *     (sap-app-origin-hint=), which TSS's launchpad takes as a new visit. TSS
 *     mixes up two quick address changes (#Shell-home, then the page) and shows
 *     the first; this repeats the second. No reload, so it is nearly instant.
 *  3. If My Home is still there after that, it reloads. It reloads right away
 *     when TSS said it failed to load or close an app: nothing else helps then.
 *
 * An app that is on its way is left alone: its component exists (made since the
 * last address change) or its files are being fetched (main-world.js knows both).
 * Asking again then tears down the app TSS is building, and it crashes: seen on a
 * phone, going back to the Student Overview, as an error box over an empty page
 * (can't access property "getComponentData", this.getView().getParent() is undefined).
 *
 * To never loop, it reloads at most twice in two minutes; after that it only
 * offers a Reload button.
 */
(function () {
  const MY_HOME = '[id$="homeApp-component---myhome"]';
  const TICK_MS = 80;
  const NUDGE_MS = 300; // My Home up this long in place of the page: ask TSS for the page again
  const NUDGE_START_MS = 1500; // the same while the tab is still starting up, when TSS passes through My Home by itself
  const STARTING_MS = 8000;
  const NUDGE_AGAIN_MS = 10 * 1000; // asked this recently: do not ask again, reload
  const RELOAD_DESK_MS = 1500; // still wrong this long after asking
  const RELOAD_TOUCH_MS = 3000; // phones load an app more slowly
  const LOADING_DESK_MS = 5000; // an app on its way gets this long before a reload
  const LOADING_TOUCH_MS = 9000;
  const ERROR_BOX = '.sapMDialogError, .sapMMessageDialog';
  const FAILED_RE = /component of the application could not be loaded|failed to load ui5 component/i;
  const CRASHED_RE = /getComponentData|getView\(\)\.getParent\(\)|getOwnerComponent\(\)/; // the Student Overview fell over while opening
  const SURE_MS = 100; // TSS said it failed: only long enough to be on screen
  const BROKEN_MS = 300; // the same for an app it failed to close
  const BROKEN_FRESH_MS = 60 * 1000;
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyIndicator, .sapMBusyDialog, .sapUshellLoadingDialog';
  const KEY = 'tssp-stuck-reloads';
  const WINDOW_MS = 2 * 60 * 1000;
  const MAX_RELOADS = 2;
  const COVER = 'tssp-wrongpage'; // hides My Home (page.css)
  const HINT = 'sap-app-origin-hint=';

  /** On screen, whether or not TS+ made it see-through. */
  function placed(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }

  /** The same address with TSS's empty parameter added, or dropped when it is there. */
  function sameAgain(hash) {
    const at = hash.indexOf('&/');
    const intent = at < 0 ? hash : hash.slice(0, at);
    const inner = at < 0 ? '' : hash.slice(at);
    const [name, query] = intent.split(/\?(.*)/s);
    const parts = (query || '').split('&').filter(Boolean);
    const next = parts.includes(HINT) ? parts.filter((p) => p !== HINT) : [...parts, HINT];
    return name + (next.length ? `?${next.join('&')}` : '') + inner;
  }

  TSSPlus.register({
    name: 'stuck',
    setting: 'fixStuckPages',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.since = 0;
      this.nudgedAt = 0;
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
      const now = Date.now();
      const failed = this.failedApp();
      const page = failed ? 'error' : this.wrongPage();
      document.documentElement.classList.toggle(COVER, Boolean(page) && !failed);
      if (!page || page !== this.page) {
        this.page = page;
        this.since = now;
        if (!page) return;
      }
      if (failed || this.broken()) {
        if (now - this.since >= (failed ? SURE_MS : BROKEN_MS)) this.reload();
        return;
      }
      if (this.busy()) {
        this.since = now;
        return;
      }
      if (now - this.since < (this.ctx.isTouch() ? LOADING_TOUCH_MS : LOADING_DESK_MS)) {
        if (this.loading()) return;
      } else if (this.loading()) {
        return this.reload(); // never opened: asking again would only crash it
      }
      const asked = now - this.nudgedAt < NUDGE_AGAIN_MS;
      if (!asked) {
        if (now - this.since < (performance.now() < STARTING_MS ? NUDGE_START_MS : NUDGE_MS)) return;
        this.nudgedAt = now;
        this.since = now;
        location.replace(sameAgain(location.hash)); // a new visit for TSS, and nothing more in the tab's history
        return;
      }
      if (now - this.since >= (this.ctx.isTouch() ? RELOAD_TOUCH_MS : RELOAD_DESK_MS)) this.reload();
    },

    reload() {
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
