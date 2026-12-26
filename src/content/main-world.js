/*
 * Runs in the page's own JavaScript world (not the extension's isolated one)
 * so it can talk to SAP UI5. It only answers TS+ events: the theme, the logo,
 * and, when asked, the entries of TSS calendars (My Timetable) for the weekly
 * planner. It can also press one of TSS's own buttons when TS+ asks (the
 * enrollment page's tap-to-pick boxes) or close a tab TSS opened (the back
 * button fix), and it fixes a Firefox-only crash in
 * TSS's enrollment page (time zone names, below). Nothing is sent anywhere; the answers
 * stay in this tab.
 */
(function () {
  /*
   * Firefox fix for TSS's own code. The enrollment page (My Courses) formats
   * dates with the time zone "PST". Chrome accepts old abbreviations like that
   * (it reads "PST" as Los Angeles time); Firefox follows the standard and
   * throws "invalid time zone: PST", which stops the page halfway: the grading
   * options never load, the loading dots never stop, and you cannot enroll.
   * Here those abbreviations get the zone Chrome gives them, and only when
   * Firefox would otherwise throw, so nothing that works today changes.
   */
  const LEGACY_ZONES = {
    ACT: 'Australia/Darwin', AET: 'Australia/Sydney', AGT: 'America/Argentina/Buenos_Aires', ART: 'Africa/Cairo',
    AST: 'America/Anchorage', BET: 'America/Sao_Paulo', BST: 'Asia/Dhaka', CAT: 'Africa/Maputo', CNT: 'America/St_Johns',
    CST: 'America/Chicago', CTT: 'Asia/Shanghai', EAT: 'Africa/Nairobi', ECT: 'Europe/Paris', IET: 'America/Indiana/Indianapolis',
    IST: 'Asia/Kolkata', JST: 'Asia/Tokyo', MIT: 'Pacific/Apia', NET: 'Asia/Yerevan', NST: 'Pacific/Auckland',
    PLT: 'Asia/Karachi', PNT: 'America/Phoenix', PRT: 'America/Puerto_Rico', PST: 'America/Los_Angeles',
    SST: 'Pacific/Guadalcanal', VST: 'Asia/Ho_Chi_Minh'
  };
  /** The options with the zone Chrome would use, or null when there is nothing to fix. */
  function fixZone(options) {
    if (!options || typeof options !== 'object') return null;
    let tz;
    try {
      tz = options.timeZone;
    } catch (_) {
      return null;
    }
    const zone = typeof tz === 'string' && LEGACY_ZONES[tz.toUpperCase()];
    return zone ? Object.assign({}, options, { timeZone: zone }) : null;
  }
  /** Runs fn(locales, options); if Firefox rejects a legacy zone name, runs it again with the real zone. */
  function withZoneFix(fn, args) {
    try {
      return fn(args);
    } catch (e) {
      const fixed = e instanceof RangeError && fixZone(args[1]);
      if (!fixed) throw e;
      const again = Array.prototype.slice.call(args);
      again[1] = fixed;
      return fn(again);
    }
  }
  try {
    const DTF = Intl.DateTimeFormat;
    Intl.DateTimeFormat = new Proxy(DTF, {
      construct: (target, args, newTarget) => withZoneFix((a) => Reflect.construct(target, a, newTarget), args),
      apply: (target, self, args) => withZoneFix((a) => Reflect.apply(target, self, a), args)
    });
    for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      const orig = Date.prototype[name];
      Object.defineProperty(Date.prototype, name, {
        configurable: true, writable: true,
        value: { [name](...args) { return withZoneFix((a) => orig.apply(this, a), args); } }[name]
      });
    }
  } catch (_) {
    /* leave the browser's own versions */
  }

  /*
   * One way home. TSS's logo and back button go to #Shell-home, SAP's own start
   * page, and TSS then sends you on to the Student Overview. The launchpad often
   * trips over the two quick changes, most of all from the Student Overview itself:
   * it builds the app again before the old one is gone ("adding element with
   * duplicate id"), and My Home or half a page is left on screen (seen on computers
   * and phones). So for someone whose home is the Student Overview,
   * #Shell-home becomes the Student Overview before TSS sees it, and going home
   * from home does nothing. This listener is added before any of TSS's.
   */
  const STUDENT = 'YStudent-Overview';
  const HOME_KEY = 'tssp-home';
  const appOf = (hash) => (/^#?([A-Za-z]\w*-[A-Za-z]\w*)/.exec(String(hash || '')) || [])[1] || '';
  const isShellHome = (hash) => /^#?Shell-home(?![\w-])/.test(String(hash || ''));
  const isStudentHome = (hash) => appOf(hash) === STUDENT && !/&\//.test(String(hash || ''));
  const inLaunchpad = window === window.top && /^\/fiori/.test(location.pathname);
  const off = () => document.documentElement.hasAttribute('data-tssp-off'); // you have not agreed to TS+ yet (core.js)
  let homeKnown = false;
  try {
    homeKnown = inLaunchpad && localStorage.getItem(HOME_KEY) === STUDENT;
  } catch (_) {
    /* no storage: learned again each time */
  }
  const learnHome = () => {
    if (homeKnown || off() || !inLaunchpad || !isStudentHome(location.hash)) return;
    homeKnown = true;
    try {
      localStorage.setItem(HOME_KEY, STUDENT);
    } catch (_) {
      /* this page only, then */
    }
  };
  /** The home page is up and in one piece, so going there again has nothing to do. */
  const homeIsFine = () => {
    const wrong = document.querySelector('[id$="homeApp-component---myhome"]');
    return !(wrong && wrong.getClientRects().length) && !(document.documentElement.getAttribute('data-tssp-app-crashed') || '').endsWith(STUDENT);
  };
  if (homeKnown && (isShellHome(location.hash) || /^#?$/.test(location.hash))) {
    document.documentElement.setAttribute('data-tssp-arrived', ''); // session.js: this visit began at the front door
    history.replaceState(history.state, '', `#${STUDENT}`);
  }
  document.addEventListener('tssplus:on', learnHome);
  window.addEventListener('hashchange', (e) => {
    learnHome();
    if (!homeKnown) return;
    const from = new URL(e.oldURL).hash;
    const to = location.hash;
    if (!isShellHome(to) && !isStudentHome(to)) return;
    if (isStudentHome(from) && from !== to) {
      history.replaceState(history.state, '', from); // TSS sees no change
      if (!homeIsFine()) document.documentElement.setAttribute('data-tssp-app-crashed', `${Date.now()} ${STUDENT}`); // stuck.js reloads, a few times at most
    } else if (isShellHome(to)) {
      history.replaceState(history.state, '', `#${STUDENT}`);
    }
  });
  document.addEventListener('click', (e) => {
    const logo = e.target && e.target.closest && e.target.closest('#shell-header-logo');
    if (!logo || !homeKnown || !isStudentHome(location.hash) || !homeIsFine() || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  /*
   * TS+'s hidden pages (pass.js) must not be felt in the page you are on. TSS moves the keyboard to a
   * page or dialog it opens, which took it from what you were typing: nothing in there takes it. And they
   * share the tab's history: an address TSS sets there must not become a step you go Back through.
   */
  if (window !== window.top && /^tssp-pass-/.test(window.name)) {
    for (const type of [HTMLElement, SVGElement]) type.prototype.focus = function () {};
    window.focus = () => {};
    let tries = 0;
    const wait = setInterval(() => {
      if (++tries > 600) return clearInterval(wait);
      if (!window.hasher || typeof hasher.replaceHash !== 'function') return;
      clearInterval(wait);
      hasher.setHash = function (...path) { return hasher.replaceHash.apply(this, path); };
    }, 100);
  }

  // The launchpad's own code changes the address through this library, and acts before the address does.
  let hasherTries = 0;
  const hasherWait = inLaunchpad && setInterval(() => {
    const hasher = window.hasher;
    if (++hasherTries > 600) return clearInterval(hasherWait); // two minutes
    if (!hasher || typeof hasher.setHash !== 'function') return;
    clearInterval(hasherWait);
    for (const name of ['setHash', 'replaceHash']) {
      const real = hasher[name];
      if (typeof real !== 'function') continue;
      hasher[name] = function (path, ...rest) {
        if (homeKnown && !rest.length && (isShellHome(path) || isStudentHome(path))) {
          if (isStudentHome(hasher.getHash()) && homeIsFine()) return undefined;
          if (isShellHome(path)) return real.call(this, STUDENT);
        }
        return real.call(this, path, ...rest);
      };
    }
  }, 200);

  /*
   * TSS's launchpad can fail to close an app ("exception when trying to close
   * sapui5 application ... This error must be fixed in order for FLP to operate
   * properly"). After that it shows the My Home screen in place of the app the
   * address names. The time goes on <html> so TS+'s stuck-page fix can reload.
   * The Student Overview built a second time over its old self leaves cards
   * empty, with My Home nowhere in sight, and a course in Schedule of Classes stays
   * on its loading bars: those are noted separately, with the app.
   */
  const SCHEDULE = 'YSchedule-view';
  const SCHEDULE_IDS = 'customer.schedule.soc.'; // what the ids in Schedule of Classes begin with
  const CRASHED_RE = /adding element with duplicate id '(application-YStudent-Overview-component---card|customer\.schedule\.soc\.)/i;
  const FLP_BROKEN_RE = /exception when trying to close sapui5 application/i;
  let logTries = 0;
  const logWait = setInterval(() => {
    if (++logTries > 240) return clearInterval(logWait); // two minutes
    try {
      const Log = sap.ui.require && sap.ui.require('sap/base/Log');
      if (!Log || !Log.addLogListener) return;
      clearInterval(logWait);
      Log.addLogListener({
        onLogEntry(entry) {
          if (entry && FLP_BROKEN_RE.test(String(entry.message || ''))) {
            document.documentElement.setAttribute('data-tssp-flp-broken', String(Date.now()));
          }
          const crashed = entry && CRASHED_RE.exec(String(entry.message || ''));
          if (crashed) document.documentElement.setAttribute('data-tssp-app-crashed', `${Date.now()} ${crashed[1].startsWith(SCHEDULE_IDS) ? SCHEDULE : STUDENT}`);
        }
      });
    } catch (_) {
      /* UI5 not there yet */
    }
  }, 500);

  /*
   * TSS can show a course in Schedule of Classes only once per page load. Its course page
   * has a list item with an id of its own that UI5 never destroys (UI5's log: "The framework
   * won't destroy the template. This could cause errors (e.g. duplicate IDs)"), so after the
   * app was left and opened again, the page cannot be made: "adding element with duplicate id
   * '...socEventKeyText'", and its grey loading bars stay. That happens without TS+ too, but
   * "Go To Enrollment" in this tab (below) leaves the app all the time. So whatever is left
   * of the app once TSS has closed it is destroyed as well.
   */
  window.addEventListener('hashchange', (e) => {
    if (off() || appOf(new URL(e.oldURL).hash) !== SCHEDULE || appOf(location.hash) === SCHEDULE) return;
    try {
      const Component = sap.ui.require('sap/ui/core/Component');
      const Element = sap.ui.require('sap/ui/core/Element');
      const app = Component.registry.get(`application-${SCHEDULE}-component`);
      const its = Element.registry.filter((el, id) => id.startsWith(SCHEDULE_IDS));
      let tries = 0;
      const closed = setInterval(() => {
        if (++tries > 600) clearInterval(closed); // a minute, and TSS still keeps the app
        if (app && !app.bIsDestroyed) return;
        clearInterval(closed);
        for (const el of its) if (!el.bIsDestroyed) el.destroy();
      }, 100);
    } catch (_) {
      /* UI5 is not what we expect: stuck.js reloads if the page cannot be made */
    }
  });

  /*
   * Fills in Academic Year and Term in Schedule of Classes (schedule.js). detail: { year: "2026/2027", session: "Winter" }.
   * The values go in with the call SAP has for apps to do this (ListReport ExtensionAPI, setFilterValues), and come from
   * the lists TSS offers in the two boxes. Nothing is searched. Once each time the page opens, and only while both are empty.
   *
   * TSS looks up its own quarter as the page opens and puts it in the filter bar's stored conditions, where the boxes do not
   * show it: they stay blank until you search. (Recorded on the real site: whenever that came before TSS's lists, as on the
   * first visit after TSS starts, TS+ took the boxes for filled and left them blank.) So what counts is what the boxes hold,
   * and it is done once both agree.
   *
   * A step can also fail or never answer, and SAP does such changes one after another, so one that hangs holds up the rest.
   * So every step has a time limit, the boxes themselves are the second way in, and it is tried again. What happened is on
   * <html data-tssp-term> for the collector.
   */
  const TERM_BAR = /^customer\.schedule\.soc\..*--fe::FilterBar::YUCSD_CON_MODULE$/;
  const TERM_FIELDS = ['AcademicYear', 'AcademicPeriod'];
  const TERM_KEYS = { Winter: '3' }; // TSS's own numbers, from its addresses; the others are not known yet
  const RESTORE_MS = 2000; // coming back to a search: TSS has this long to put its filters back
  const STEP_MS = 2000;
  const TRY_AGAIN_MS = [300, 700, 1500, 3000, 5000];
  const WATCH_MS = 1500; // once filled in, the boxes are watched this long, in case TSS clears them
  const later = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const within = (ms, what) => Promise.race([what, later(ms).then(() => { throw new Error('no answer'); })]);
  const termBars = new WeakSet(); // done with: filled, or yours
  let termVisit = 0;
  let cameBack = /sap-iapp-state=/.test(location.hash);
  window.addEventListener('hashchange', (e) => {
    const to = new URL(e.newURL).hash;
    if (appOf(new URL(e.oldURL).hash) !== SCHEDULE && appOf(to) === SCHEDULE) cameBack = /sap-iapp-state=/.test(to);
  });

  /** The keys TSS has for a year and a quarter: { y, term }, '' for one it does not offer. */
  async function termKeys(bar, { year, session }) {
    const meta = bar.getModel().getMetaModel();
    /** The key of the one value TSS offers in a box whose text fits. */
    const keyOf = async (name, fits) => {
      const info = Object.values(await meta.requestValueListInfo(`/YUCSD_CON_MODULE/${name}`, true))[0];
      const { ValueListProperty: prop } = info.Parameters.find((p) => p.LocalDataProperty && p.LocalDataProperty.$PropertyPath === name);
      const rows = (await info.$model.bindList(`/${info.CollectionPath}`).requestContexts(0, 200)).map((r) => r.getObject());
      if (!rows.length) throw new Error('no values yet');
      const keys = new Set(rows.filter((r) => Object.values(r).some((v) => typeof v === 'string' && fits(v.trim()))).map((r) => r[prop]));
      return keys.size === 1 ? [...keys][0] : '';
    };
    const [y, term] = await Promise.all([
      keyOf('AcademicYear', (v) => v.replace(/\s/g, '') === year || v === year.slice(0, 4)),
      keyOf('AcademicPeriod', (v) => new RegExp(`^${session}( quarter)?$`, 'i').test(v))
    ]);
    return { y, term };
  }

  document.addEventListener('tssplus:fill-term', async (e) => {
    const visit = ++termVisit;
    const began = performance.now();
    const trail = [];
    const note = (what) => {
      trail.push(`${Math.round(performance.now() - began)} ${what}`);
      document.documentElement.setAttribute('data-tssp-term', trail.join('; ').slice(-900));
    };
    const Element = () => sap.ui.require('sap/ui/core/Element');
    const findBar = () => Object.values(Element().registry.filter((el, id) => TERM_BAR.test(id)))[0];
    let bar = null;
    let filled = false;
    let values = null; // { AcademicYear: "2026", AcademicPeriod: "3" }, once known
    const field = (n) => Element().registry.get(`${bar.getId()}::FilterField::${n}`);
    const keyIn = (conditions) => (conditions || []).map((c) => c.values[0]).join();
    const stored = (n) => keyIn(bar.getConditions()[n]); // what TSS searches with
    const inBox = (n) => keyIn(field(n) && field(n).getConditions());
    const right = (n) => stored(n) === values[n] && inBox(n) === values[n];
    const both = () => TERM_FIELDS.every(right);
    const shown = (n) => document.getElementById(`${bar.getId()}::FilterField::${n}-inner-inner`)?.value || '';
    const mayStill = () => visit === termVisit && appOf(location.hash) === SCHEDULE && !bar.bIsDestroyed && !termBars.has(bar);
    // You are in one of the two boxes: from then on they are yours.
    const yours = (ev) => {
      if (!bar || !ev.target.closest || !ev.target.closest('[id*="FilterField::Academic"]')) return;
      if (!termBars.has(bar)) note('yours');
      termBars.add(bar);
    };
    window.addEventListener('pointerdown', yours, true);
    window.addEventListener('keydown', yours, true);

    /** One try; true when there is nothing more to do. `patient`: a list that failed may do better next time. */
    const fill = async (want, patient) => {
      bar = findBar();
      if (!bar) return note('no filter bar');
      if (!mayStill()) return true;
      await within(STEP_MS, bar.initialized()).catch((err) => note(`not ready: ${err.message}`));
      if (!mayStill()) return true;
      // Once TS+ has filled them, their text says nothing: it can stay in the box when TSS has taken the value away.
      const taken = () => !filled && TERM_FIELDS.some((n) => inBox(n) || shown(n));
      if (taken()) { note('already there'); return true; }
      let keys;
      let known = true;
      try {
        keys = await within(STEP_MS, termKeys(bar, want));
        note(`lists: ${keys.y || '-'} ${keys.term || '-'}`);
        if (!keys.y || !keys.term) return true; // not offered
      } catch (err) {
        note(`lists: ${err.message}`);
        if (patient && err.message !== 'no answer') return false;
        known = false;
        keys = { y: want.year.slice(0, 4), term: TERM_KEYS[want.session] };
        if (!keys.term) return false;
      }
      if (!mayStill() || taken()) return true;
      filled = true;
      if (TERM_FIELDS.some(stored)) note(`kept by TSS: ${TERM_FIELDS.map(stored).join(' ')}`);
      values = { AcademicYear: keys.y, AcademicPeriod: keys.term };
      if (known) try {
        let view = bar;
        while (view && !view.getController) view = view.getParent();
        const api = view.getController().getExtensionAPI();
        for (const n of TERM_FIELDS) if (!right(n)) await within(STEP_MS, api.setFilterValues(n, 'EQ', values[n]));
        note(`set: ${both()}`);
      } catch (err) {
        note(`set: ${err.message}`);
      }
      if (!mayStill()) return true;
      if (!both()) {
        // As if picked in the box itself, with its words, so TSS is not asked for them.
        const words = { AcademicYear: want.year, AcademicPeriod: `${want.session} Quarter` };
        for (const n of TERM_FIELDS) if (!right(n)) field(n).setConditions([{ operator: 'EQ', values: [values[n], words[n]], isEmpty: null, validated: 'Validated' }]);
        await later(100);
        note(`boxes: ${both()}`);
      }
      for (const until = Date.now() + WATCH_MS; Date.now() < until;) {
        await later(150);
        if (!mayStill()) return true;
        if (!both()) return note(`changed: ${TERM_FIELDS.map((n) => `${stored(n)}/${inBox(n)}`).join(' ')}`);
      }
      note('done');
      return true;
    };
    try {
      const want = JSON.parse(e.detail);
      if (cameBack) await later(RESTORE_MS);
      for (const [i, wait] of [...TRY_AGAIN_MS, 0].entries()) {
        if (visit !== termVisit) return;
        if (await fill(want, i < 3).catch((err) => note(`error: ${err.message}`))) break;
        await later(wait);
      }
      if (bar && visit === termVisit) termBars.add(bar);
    } catch (_) {
      /* not the page we know: the boxes stay as TSS made them */
    } finally {
      window.removeEventListener('pointerdown', yours, true);
      window.removeEventListener('keydown', yours, true);
    }
  });

  /*
   * Is TSS opening the app in the address right now? For the wrong-page fix
   * (stuck.js), which must not ask again for an app that is on its way. Yes when
   * the app's component was made since the last address change (one from before
   * may be an old copy TSS kept), or when app files asked for since are still coming.
   */
  const olderApps = new WeakSet();
  let appFiles = 0; // app files on their way, asked for since the last address change
  let visit = 0;
  const addressedApp = () => {
    try {
      const m = /^#([A-Za-z]\w*-[A-Za-z]\w*)/.exec(location.hash);
      const Component = m && sap.ui.require && sap.ui.require('sap/ui/core/Component');
      const app = Component && Component.registry && Component.registry.get(`application-${m[1]}-component`);
      return app && !app.bIsDestroyed ? app : null;
    } catch (_) {
      return null; // UI5 not there yet
    }
  };
  window.addEventListener('hashchange', () => {
    visit++;
    appFiles = 0;
    const app = addressedApp();
    if (app) olderApps.add(app);
  });
  document.addEventListener('tssplus:app-loading', () => {
    const app = addressedApp();
    document.documentElement.toggleAttribute('data-tssp-app-loading', Boolean(app && !olderApps.has(app)) || appFiles > 0);
  });
  try {
    const sendFile = XMLHttpRequest.prototype.send;
    const openFile = XMLHttpRequest.prototype.open;
    const files = new WeakSet();
    const events = new WeakSet(); // the home page's calendar asks for its days: calendar.js shows the ones it remembers meanwhile
    XMLHttpRequest.prototype.open = function (method, url) {
      if (/\/ui5_ui5\/(sap|ited)\//.test(String(url || ''))) files.add(this);
      else files.delete(this);
      if (/\/EVENT_TIMETABLE_SRV\/EventListSet/.test(String(url || ''))) events.add(this);
      else events.delete(this);
      return openFile.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      if (events.has(this)) {
        const say = (state) => {
          document.documentElement.setAttribute('data-tssp-events', state);
          document.dispatchEvent(new CustomEvent('tssplus:events'));
        };
        say('loading');
        this.addEventListener('loadend', () => say(this.status >= 200 && this.status < 300 ? 'here' : 'failed'), { once: true });
      }
      if (files.has(this)) {
        const mine = visit;
        appFiles++;
        this.addEventListener('loadend', () => { if (mine === visit) appFiles--; }, { once: true });
      }
      return sendFile.apply(this, arguments);
    };
  } catch (_) {
    /* leave requests alone */
  }

  /*
   * Schedule of Classes' "Go To Enrollment" opens the enrollment page in a new
   * tab. For a moment after a plain click on it, that one page opens in this
   * tab instead, so TSS's back button leads back to the class. Holding Ctrl,
   * Command or Shift, or the middle button, still gives a new tab.
   */
  const SAME_TAB_MS = 8000;
  let sameTabUntil = 0;
  // A tap presses TSS's button before its "click" comes, so the finger going up counts too.
  for (const press of ['pointerup', 'click']) {
    document.addEventListener(press, (e) => {
      const btn = e.target && e.target.closest && e.target.closest('.socRegisterBtn');
      if (btn && !off()) sameTabUntil = e.ctrlKey || e.metaKey || e.shiftKey || e.button ? 0 : Date.now() + SAME_TAB_MS;
    }, true);
  }
  /** Goes to a TSS enrollment page in this tab; false when it is not one, or no click on the button led to it. */
  function openHere(url) {
    if (Date.now() > sameTabUntil) return false;
    try {
      const to = new URL(String(url), location.href);
      if (to.origin !== location.origin || !/^#ZUSModule-/.test(to.hash)) return false;
      sameTabUntil = 0;
      if (to.pathname === location.pathname && to.search === location.search) location.hash = to.hash;
      else location.assign(to.href);
      return true;
    } catch (_) {
      return false;
    }
  }
  try {
    const openWindow = window.open;
    window.open = function (url) {
      if (url && openHere(url)) return window; // TSS takes "no window" for a blocked pop-up
      return openWindow.apply(this, arguments);
    };
    const clickLink = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.target && this.target !== '_self' && this.href && openHere(this.href)) return undefined;
      return clickLink.apply(this, arguments);
    };
  } catch (_) {
    /* the page opens in a new tab, as TSS does it */
  }

  let originalTheme = null;
  let wanted = null;
  let waitTimer = null;

  /** A UI5 control by id, or null. */
  function byId(id) {
    const Element = sap.ui.require && sap.ui.require('sap/ui/core/Element');
    return (Element && Element.getElementById ? Element.getElementById(id) : null) || sap.ui.getCore().byId(id) || null;
  }

  function ui5Ready() {
    return window.sap && sap.ui && typeof sap.ui.getCore === 'function' && sap.ui.getCore().isInitialized?.() !== false;
  }

  function currentTheme() {
    try {
      const Theming = sap.ui.require && sap.ui.require('sap/ui/core/Theming');
      if (Theming && Theming.getTheme) return Theming.getTheme();
      return sap.ui.getCore().getConfiguration().getTheme();
    } catch (_) {
      return null;
    }
  }

  function setTheme(theme) {
    const Theming = sap.ui.require && sap.ui.require('sap/ui/core/Theming');
    if (Theming && Theming.setTheme) Theming.setTheme(theme);
    else sap.ui.getCore().applyTheme(theme);
  }

  /** Tells TS+ which logo TSS's own theme uses, before a SAP theme replaces it. */
  function shareLogo() {
    try {
      const img = document.getElementById('shell-header-icon');
      let url = img && img.getAttribute('src');
      if (!url) {
        const Parameters = sap.ui.require && sap.ui.require('sap/ui/core/theming/Parameters');
        const value = Parameters && Parameters.get({ name: 'sapUiGlobalLogo' });
        const m = /url\(\s*['"]?([^'")]+)/.exec(typeof value === 'string' ? value : '');
        url = m && m[1];
      }
      if (url) document.dispatchEvent(new CustomEvent('tssplus:brand-logo', { detail: new URL(url, location.href).href }));
    } catch (_) {
      // Not available on this page; TS+ falls back to the logo it saw last time.
    }
  }

  function apply() {
    if (!wanted) return;
    if (!ui5Ready()) {
      // UI5 loads after us; check again shortly (gives up after about a minute).
      if (!waitTimer) {
        let tries = 0;
        waitTimer = setInterval(() => {
          if (ui5Ready() || ++tries > 200) {
            clearInterval(waitTimer);
            waitTimer = null;
            if (ui5Ready()) apply();
          }
        }, 300);
      }
      return;
    }
    if (originalTheme === null) {
      originalTheme = currentTheme();
      shareLogo();
    }
    if (wanted === 'default' && originalTheme !== MORNING) {
      morning();
      return;
    }
    const target = wanted === 'default' ? originalTheme : wanted;
    if (target && target !== currentTheme()) {
      try {
        setTheme(target);
      } catch (e) {
        console.warn('[TS+] could not change theme', e);
      }
    }
  }

  /*
   * TSS's look is always UCSD Morning Horizon; TS+'s Theme setting is the one way
   * to change it. TSS offers a second theme (Evening Horizon) in its Settings >
   * Appearance, a page TS+ takes away below. For someone who had picked it, Morning
   * Horizon is put on through the launchpad's own user object, which knows where
   * UCSD's themes are kept. Only what is shown changes, not the choice TSS has
   * saved. A launchpad that has no Morning Horizon keeps its own theme.
   */
  const MORNING = 'custom_horizon';
  let morningThere = null; // a promise: does this launchpad have it?
  function hasMorning() {
    if (!morningThere) {
      morningThere = Promise.resolve(sap.ushell.Container.getServiceAsync('UserInfo'))
        .then((info) => new Promise((resolve) => {
          info.getThemeList().done((e) => resolve((e.options || []).some((o) => o.id === MORNING))).fail(() => resolve(false));
        }));
      morningThere.catch(() => { morningThere = null; });
    }
    return morningThere;
  }
  let morningTries = 0;
  async function morning() {
    let there = null;
    try {
      there = await hasMorning();
    } catch (_) {
      there = null; // the launchpad is not up yet
    }
    if (wanted !== 'default') return;
    if (there === null) {
      if (++morningTries < 60) setTimeout(apply, 500);
      return;
    }
    const target = there ? MORNING : originalTheme;
    if (!target || target === currentTheme()) return;
    try {
      if (there) sap.ushell.Container.getUser().applyTheme(MORNING);
      else setTheme(target);
    } catch (e) {
      console.warn('[TS+] could not change theme', e);
    }
  }

  // Takes "Appearance" out of TSS's Settings, whenever the launchpad lists it.
  let looksTries = 0;
  const looksWait = window === window.top && setInterval(() => {
    if (++looksTries > 480) return clearInterval(looksWait); // four minutes
    try {
      const Config = sap.ui.require('sap/ushell/Config');
      if (!Config || !sap.ushell.Container) return;
      clearInterval(looksWait);
      Config.on('/core/userPreferences/entries').do((entries) => {
        const looks = (entries || []).find((e) => e.id === 'themes' && e.visible !== false);
        if (!looks) return;
        looks.visible = false;
        Config.emit('/core/userPreferences/entries', entries);
      });
    } catch (_) {
      /* the launchpad is not up yet */
    }
  }, 250);

  /** Every UI5 calendar entry on the page (sap.ui.unified.CalendarAppointment), as plain values. */
  function calendarEntries() {
    if (!ui5Ready()) return null;
    let registry = null;
    try {
      registry = (sap.ui.require && sap.ui.require('sap/ui/core/ElementRegistry')) ||
        (sap.ui.require && sap.ui.require('sap/ui/core/Element') || {}).registry ||
        (sap.ui.core && sap.ui.core.Element && sap.ui.core.Element.registry) || null;
    } catch (_) {
      registry = null;
    }
    if (!registry || typeof registry.filter !== 'function') return null;
    const call = (o, fn) => {
      try {
        return typeof o[fn] === 'function' ? o[fn]() : undefined;
      } catch (_) {
        return undefined;
      }
    };
    const out = [];
    for (const a of registry.filter((el) => el && typeof el.isA === 'function' && el.isA('sap.ui.unified.CalendarAppointment'))) {
      const start = call(a, 'getStartDate');
      const end = call(a, 'getEndDate');
      if (!start || !end) continue;
      // The plain fields of the record behind the entry (course, room, type...), when it has one.
      const data = {};
      const bc = call(a, 'getBindingContext');
      const obj = bc && call(bc, 'getObject');
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj).slice(0, 60)) {
          if (k.startsWith('__')) continue;
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') data[k] = typeof v === 'string' ? v.slice(0, 200) : v;
        }
      }
      out.push({
        start: +start, end: +end,
        title: String(call(a, 'getTitle') || ''), text: String(call(a, 'getText') || ''),
        description: String(call(a, 'getDescription') || ''), type: String(call(a, 'getType') || ''),
        tooltip: String(call(a, 'getTooltip_AsString') || ''), key: String(call(a, 'getKey') || ''),
        data
      });
      if (out.length >= 1500) break; // a whole school year of classes
    }
    return out;
  }

  // Answered synchronously, as a JSON string (Firefox keeps page objects away from add-ons).
  document.addEventListener('tssplus:read-classes', () => {
    let entries = null;
    try {
      entries = calendarEntries();
    } catch (_) {
      entries = null;
    }
    document.dispatchEvent(new CustomEvent('tssplus:classes', { detail: JSON.stringify(entries) }));
  });

  /*
   * Academic History's tables of courses, shown or not (history.js). On
   * computers TSS's "By Quarter" list can leave a whole quarter out while its
   * "By Course" table has it. Only what the tables say is read: column titles and cells.
   */
  function controlText(c, depth) {
    if (!c || depth > 4) return '';
    for (const get of ['getText', 'getTitle', 'getNumber']) {
      const v = typeof c[get] === 'function' ? c[get]() : '';
      if (typeof v === 'string' && v.trim()) return v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    const kids = typeof c.getItems === 'function' ? c.getItems() : typeof c.getContent === 'function' ? c.getContent() : [];
    return (Array.isArray(kids) ? kids : []).map((k) => controlText(k, depth + 1)).filter(Boolean).join(' ');
  }
  function controls(type) {
    const Element = sap.ui.require && sap.ui.require('sap/ui/core/Element');
    return Element && Element.registry ? Element.registry.filter((c) => c.isA(type)) : [];
  }
  document.addEventListener('tssplus:read-courses', () => {
    let tables = [];
    try {
      if (ui5Ready()) {
        tables = controls('sap.m.Table').map((t) => ({ heads: t.getColumns().map((c) => controlText(c.getHeader(), 0).replace(/:$/, '')), t }))
          .filter(({ heads }) => ['course', 'grade', 'year', 'session'].every((x) => heads.some((k) => k.toLowerCase().replace(/^academic /, '') === x)))
          .map(({ heads, t }) => ({ heads, rows: t.getItems().filter((i) => typeof i.getCells === 'function').map((i) => i.getCells().map((c) => controlText(c, 0))) }));
      }
    } catch (_) {
      tables = [];
    }
    document.dispatchEvent(new CustomEvent('tssplus:courses', { detail: JSON.stringify(tables) }));
  });
  // Switches Academic History between "By Quarter" and "By Course" as a click would. detail: the button's text.
  document.addEventListener('tssplus:history-view', (e) => {
    try {
      const want = String(e.detail || '');
      if (!/^By (Quarter|Course)$/.test(want) || !ui5Ready()) return;
      for (const seg of controls('sap.m.SegmentedButton')) {
        const items = seg.getItems();
        const item = items.find((i) => i.getText() === want);
        if (!item || items.length !== 2 || !items.every((i) => /^By (Quarter|Course)$/.test(i.getText())) || !seg.getDomRef()) continue;
        if (seg.getSelectedItem() !== item.getId() && item.oButton) item.oButton.firePress();
      }
    } catch (_) {
      /* the page stays as it is */
    }
  });

  // Presses one of TSS's own buttons by id, as a tap would (enrollment page field boxes).
  // On touch phones UI5 ignores clicks sent from script, so this goes through UI5 itself.
  document.addEventListener('tssplus:press', (e) => {
    try {
      const id = String(e.detail || '');
      if (!id || !ui5Ready()) return;
      const ctl = byId(id);
      if (ctl && ctl.isA && ctl.isA('sap.m.ListItemBase')) {
        // A row of a list (courses.js): the row's own press, and its list's.
        ctl.firePress();
        if (typeof ctl.informList === 'function') ctl.informList('Press', ctl);
        const row = ctl.getDomRef && ctl.getDomRef();
        if (row) row.dispatchEvent(new Event('tssplus-pressed'));
        return;
      }
      if (!ctl || !ctl.isA || !ctl.isA('sap.m.Button')) return;
      if (ctl.getEnabled && !ctl.getEnabled()) return;
      if (ctl.getVisible && !ctl.getVisible()) return;
      ctl.firePress();
      const dom = ctl.getDomRef && ctl.getDomRef();
      if (dom) dom.dispatchEvent(new Event('tssplus-pressed')); // tells TS+ it went through
    } catch (_) {
      /* not a UI5 button: nothing to do */
    }
  });

  /*
   * Picks an item in a TSS list the way a tap does (pass.js: TSS's "Select
   * Grading Option" dialog). detail: JSON { list, item }, both control ids (an
   * item's id is its <li>'s). UI5 then tells TSS through the list's
   * selectionChange event, as for a tap.
   */
  document.addEventListener('tssplus:select-item', (e) => {
    try {
      const { list, item } = JSON.parse(String(e.detail || '{}'));
      if (!list || !item || !ui5Ready()) return;
      const ctl = byId(list);
      const it = byId(item);
      if (!ctl || !it || !ctl.isA || !ctl.isA('sap.m.ListBase')) return;
      ctl.setSelectedItem(it, true, true);
      const dom = it.getDomRef && it.getDomRef();
      if (dom) dom.dispatchEvent(new Event('tssplus-selected')); // tells TS+ it went through
    } catch (_) {
      /* not a UI5 list: nothing to do */
    }
  });

  /*
   * What some TSS buttons are (pass.js: the star on the enrollment page, TSS's
   * wishlist). detail: JSON array of button ids; answers tssplus:buttons with
   * JSON { id: { icon, tooltip, toggle, pressed, type } }. The icon is all a
   * page shows of an icon-only button; the star's is "favorite" or "unfavorite".
   */
  document.addEventListener('tssplus:read-buttons', (e) => {
    const out = {};
    try {
      const ids = JSON.parse(String(e.detail || '[]'));
      if (ui5Ready()) {
        for (const id of ids) {
          const c = byId(id);
          if (!c || !c.isA || !c.isA('sap.m.Button')) continue;
          const tip = c.getTooltip ? c.getTooltip() : '';
          out[id] = {
            icon: c.getIcon ? String(c.getIcon() || '') : '',
            tooltip: typeof tip === 'string' ? tip : tip && tip.getText ? String(tip.getText()) : '',
            toggle: c.isA('sap.m.ToggleButton'),
            pressed: c.getPressed ? Boolean(c.getPressed()) : false,
            type: c.getType ? String(c.getType()) : ''
          };
        }
      }
    } catch (_) {
      /* answer with what there is */
    }
    document.dispatchEvent(new CustomEvent('tssplus:buttons', { detail: JSON.stringify(out) }));
  });

  /*
   * One TSS tab at a time (core.js, oneTab), with the browser's own locks. tssplus:lock asks for
   * one (detail: JSON { id, name, ms }; ms: how long to wait, 0 for as long as it takes);
   * tssplus:locked says whether it came (JSON { id, got }); tssplus:unlock (detail: id) ends it.
   */
  const held = new Map();
  document.addEventListener('tssplus:lock', (e) => {
    if (!navigator.locks || typeof AbortSignal.timeout !== 'function') return; // core.js goes on without
    const { id, name, ms } = JSON.parse(String(e.detail || '{}'));
    e.preventDefault();
    const tell = (got) => document.dispatchEvent(new CustomEvent('tssplus:locked', { detail: JSON.stringify({ id, got }) }));
    navigator.locks.request(name, ms ? { signal: AbortSignal.timeout(ms) } : {}, () => new Promise((free) => {
      held.set(id, free);
      tell(true);
    })).catch(() => tell(false));
  });
  document.addEventListener('tssplus:unlock', (e) => {
    const free = held.get(String(e.detail));
    held.delete(String(e.detail));
    if (free) free();
  });

  /*
   * A "TS+" page in TSS's own Settings, through SAP's way for add-ons to have one
   * (addUserPreferencesEntry). It holds an empty box that header.js fills; TSS's
   * Save and Cancel buttons are passed on.
   */
  const tell = (name) => document.dispatchEvent(new CustomEvent(name));
  const SETTINGS_TITLE = 'TS+';
  let settingsAdded = false;
  let settingsTries = 0;
  const settingsWait = window === window.top && setInterval(() => {
    if (++settingsTries > 480) return clearInterval(settingsWait); // four minutes
    try {
      const renderer = sap.ushell.Container.getRenderer('fiori2');
      if (!renderer || typeof renderer.addUserPreferencesEntry !== 'function') return;
      renderer.addUserPreferencesEntry({
        title: SETTINGS_TITLE,
        icon: 'sap-icon://customize',
        value: () => Promise.resolve('Theme, enrollment, reminders'),
        content: () => new Promise((resolve) => {
          sap.ui.require(['sap/ui/core/HTML'], (HTML) => resolve(new HTML({
            content: '<div id="tssp-settings-host"></div>',
            preferDOM: true,
            afterRendering: () => tell('tssplus:settings-shown')
          })));
        }),
        onSave: () => {
          tell('tssplus:settings-save');
          return Promise.resolve();
        },
        onCancel: () => tell('tssplus:settings-cancel')
      });
      settingsAdded = true;
      clearInterval(settingsWait);
    } catch (_) {
      /* the launchpad is not up yet */
    }
  }, 500);
  // Opens TSS's Settings at the TS+ page (from TS+'s search).
  document.addEventListener('tssplus:open-settings', () => {
    try {
      const EventHub = settingsAdded && sap.ui.require('sap/ushell/EventHub');
      if (!EventHub) return;
      document.documentElement.setAttribute('data-tssp-settings', 'opening'); // header.js: no need for its own
      EventHub.emit('openUserSettings', Date.now());
      let tries = 0;
      const pick = setInterval(() => {
        const list = byId('settingsView--userSettingEntryList');
        const item = list && list.getDomRef() && list.getItems().find((i) => i.getTitle && i.getTitle() === SETTINGS_TITLE);
        if (!item && ++tries < 40) return;
        clearInterval(pick);
        document.documentElement.removeAttribute('data-tssp-settings');
        if (!item) return;
        list.setSelectedItem(item);
        list.fireItemPress({ listItem: item, srcControl: item });
      }, 100);
    } catch (_) {
      document.documentElement.removeAttribute('data-tssp-settings');
    }
  });

  // TS+'s back-button fix (features/back.js) closes a tab TSS opened by itself.
  document.addEventListener('tssplus:close-tab', () => {
    try {
      window.close();
    } catch (_) {
      /* the browser keeps it open; TS+ explains instead */
    }
  });

  document.addEventListener('tssplus:theme', (e) => {
    wanted = String(e.detail || 'default');
    apply();
  });
})();
