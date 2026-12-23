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

  // Errors on the page, kept for collect mode's snapshots (debug only; they stay in this tab).
  const pageErrors = [];
  const note = (kind, msg, where) => {
    if (pageErrors.length >= 60) return;
    pageErrors.push({ at: Date.now(), kind, msg: String(msg || '').slice(0, 400), where: String(where || '').slice(0, 900) });
  };
  window.addEventListener('error', (e) => {
    if (e.target && e.target !== window && !e.message) {
      note('failed to load', e.target.tagName, e.target.src || e.target.href);
    } else {
      note('script error', e.message, `${e.filename || ''}:${e.lineno || ''}:${e.colno || ''}\n${(e.error && e.error.stack) || ''}`);
    }
  }, true);
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    note('unhandled rejection', (r && r.message) || r, r && r.stack);
  });

  /** TSS's own log (UI5): errors, plus warnings that say something failed. */
  function ui5Log() {
    try {
      const Log = sap.ui.require && sap.ui.require('sap/base/Log');
      if (!Log || !Log.getLogEntries) return [];
      return Log.getLogEntries()
        .filter((l) => l.level <= 1 || (l.level === 2 && /fail|error|exception|abort|timeout|cannot|could not|not found|invalid/i.test(`${l.message} ${l.details}`)))
        .slice(-80)
        .map((l) => ({ at: l.timestamp, kind: l.level <= 1 ? 'UI5 error' : 'UI5 warning', msg: String(l.message || '').slice(0, 400),
          where: `${l.component || ''} ${String(l.details || '').slice(0, 600)}`.trim() }));
    } catch (_) {
      return [];
    }
  }

  // Requests TSS made that came back with an error status (when the browser reports statuses).
  function failedRequests() {
    try {
      return performance.getEntriesByType('resource')
        .filter((r) => r.responseStatus >= 400)
        .slice(-40)
        .map((r) => ({ at: Math.round(performance.timeOrigin + r.startTime), kind: `HTTP ${r.responseStatus}`, msg: r.name.slice(0, 400), where: r.initiatorType }));
    } catch (_) {
      return [];
    }
  }

  // Address changes and taps on TSS's back button, for collect mode (to see why "back" did nothing).
  const nav = [];
  const noteNav = (kind, msg) => {
    nav.push({ at: Date.now(), kind, msg: String(msg || '').slice(0, 300), where: '' });
    if (nav.length > 40) nav.shift();
  };
  window.addEventListener('hashchange', (e) => noteNav('address changed', `${new URL(e.oldURL).hash.slice(0, 140)}  ->  ${new URL(e.newURL).hash.slice(0, 140)}`));

  /*
   * One way home. TSS's logo and back button go to #Shell-home, SAP's own start
   * page, and TSS then sends you on to the Student Overview. The launchpad often
   * trips over the two quick changes, most of all from the Student Overview itself:
   * it builds the app again before the old one is gone ("adding element with
   * duplicate id"), and My Home or half a page is left on screen (seen in collected
   * pages, computer and phone). So for someone whose home is the Student Overview,
   * #Shell-home becomes the Student Overview before TSS sees it, and going home
   * from home does nothing. This listener is added before any of TSS's.
   */
  const STUDENT = 'YStudent-Overview';
  const HOME_KEY = 'tssp-home';
  const appOf = (hash) => (/^#?([A-Za-z]\w*-[A-Za-z]\w*)/.exec(String(hash || '')) || [])[1] || '';
  const isShellHome = (hash) => /^#?Shell-home(?![\w-])/.test(String(hash || ''));
  const isStudentHome = (hash) => appOf(hash) === STUDENT && !/&\//.test(String(hash || ''));
  const inLaunchpad = window === window.top && /^\/fiori/.test(location.pathname);
  let homeKnown = false;
  try {
    homeKnown = inLaunchpad && localStorage.getItem(HOME_KEY) === STUDENT;
  } catch (_) {
    /* no storage: learned again each time */
  }
  const learnHome = () => {
    if (homeKnown || !inLaunchpad || !isStudentHome(location.hash)) return;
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
  learnHome();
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
  document.addEventListener('click', (e) => {
    const back = e.target && e.target.closest && e.target.closest('#backBtn, .sapUshellShellHeadItm[id*="back" i], .sapMNavBack, .sapMBarChild.sapMBtnBack');
    if (back) noteNav('back button tapped', `${back.id || back.className} on ${location.hash.slice(0, 140)}`);
  }, true);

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
    if (appOf(new URL(e.oldURL).hash) !== SCHEDULE || appOf(location.hash) === SCHEDULE) return;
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
    XMLHttpRequest.prototype.open = function (method, url) {
      if (/\/ui5_ui5\/(sap|ited)\//.test(String(url || ''))) files.add(this);
      else files.delete(this);
      return openFile.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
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
   * What TSS told you and what it sent, for collect mode (debug only; it stays
   * in this tab): toasts and dialogs as they appear (a toast is gone in about
   * three seconds, often before a view is saved), and the server's replies to
   * requests that change something (enroll, drop, save), with any messages
   * the server attached. Plain reads are left out.
   */
  const said = [];
  const noteSaid = (kind, msg, where) => {
    said.push({ at: Date.now(), kind, msg: String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 500), where: String(where || '').slice(0, 900) });
    if (said.length > 60) said.shift();
  };
  const textOf = (el) => String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  try {
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1 || typeof n.className !== 'string') continue;
          if (/\bsapMMessageToast\b/.test(n.className)) noteSaid('toast', textOf(n));
          else if (/\bsapM(Dialog|MessageBox)\b/.test(n.className) || /dialog/.test(n.getAttribute('role') || '')) {
            setTimeout(() => { if (n.isConnected) noteSaid('dialog', textOf(n) || '(empty)'); }, 400); // UI5 fills it after adding it
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  } catch (_) {
    /* no observer, no log */
  }

  // The server's own messages in a reply: sap-message headers (also inside $batch parts) and error texts.
  function serverMessages(xhr, text) {
    const out = [];
    const add = (s) => { s = String(s || '').trim(); if (s && !out.includes(s) && out.length < 8) out.push(s.slice(0, 300)); };
    const fromHeader = (h) => {
      try {
        const m = JSON.parse(h);
        add(`${m.severity || ''} ${m.message || ''}`);
        for (const d of m.details || []) add(`${d.severity || ''} ${d.message || ''}`);
      } catch (_) { add(h); }
    };
    try { const h = xhr.getResponseHeader('sap-message'); if (h) fromHeader(h); } catch (_) { /* not readable */ }
    if (text) {
      for (const m of text.matchAll(/^sap-message:\s*(.+)$/gim)) fromHeader(m[1]);
      for (const m of text.matchAll(/"message"\s*:\s*(?:\{[^{}]*?"value"\s*:\s*)?"((?:[^"\\]|\\.){1,300})"/g)) add(m[1].replace(/\\(.)/g, '$1'));
      for (const m of text.matchAll(/<message[^>]*>([^<]{1,300})<\/message>/g)) add(m[1]);
    }
    return out;
  }
  try {
    const XHR = XMLHttpRequest.prototype;
    const open = XHR.open;
    const send = XHR.send;
    XHR.open = function (method, url) {
      this.__tssp = { method: String(method || 'GET').toUpperCase(), url: String(url || '') };
      return open.apply(this, arguments);
    };
    XHR.send = function (body) {
      const info = this.__tssp;
      // Left out: HEAD (security token checks) and the launchpad's own bookkeeping.
      if (info && info.method !== 'HEAD' && /\/sap\/(opu|bc)\//.test(info.url) && !/\/UI2\/INTEROP\/|ysd_fiori_utils/i.test(info.url)) {
        const parts = typeof body === 'string' ? [...body.matchAll(/^(POST|PUT|PATCH|MERGE|DELETE) (\S+)/gm)].map((m) => `${m[1]} ${m[2].split('?')[0]}`) : [];
        const changes = info.method !== 'GET' && (!/\$batch/.test(info.url) || parts.length);
        this.addEventListener('loadend', () => {
          let text = '';
          try { if (!this.responseType || this.responseType === 'text') text = String(this.responseText || '').slice(0, 200000); } catch (_) { /* binary */ }
          if (!changes && this.status < 400 && !text.includes('sap-message')) text = ''; // a plain read: only its header is checked
          const msgs = serverMessages(this, text);
          if (!changes && this.status < 400 && !msgs.length) return;
          const statuses = [...text.matchAll(/^HTTP\/1\.1 (\d{3}[^\r\n]*)/gm)].map((m) => m[1].trim());
          const where = [
            parts.length ? `sent: ${parts.slice(0, 6).join(', ')}` : '',
            statuses.length ? `answers: ${statuses.slice(0, 8).join(', ')}` : '',
            ...msgs.map((m) => `says: ${m}`)
          ].filter(Boolean).join('\n');
          noteSaid(`request ${this.status || 'failed'}`, `${info.method} ${info.url.split('?')[0].replace(/^https?:\/\/[^/]+/, '').slice(0, 200)}`, where);
        });
      }
      return send.apply(this, arguments);
    };
  } catch (_) {
    /* leave requests alone */
  }

  // TSS's current message list (the messages button in its apps), read when a view is saved.
  function messageList() {
    try {
      const Messaging = sap.ui.require && sap.ui.require('sap/ui/core/Messaging');
      const data = Messaging && Messaging.getMessageModel && Messaging.getMessageModel().getData();
      return (data || []).slice(-20).map((m) => `${m.type || ''} ${m.message || ''}${m.description ? ` (${String(m.description).slice(0, 200)})` : ''}`.trim().slice(0, 400));
    } catch (_) {
      return [];
    }
  }

  document.addEventListener('tssplus:read-errors', () => {
    const errors = [...pageErrors, ...(ui5Ready() ? ui5Log() : []), ...failedRequests()].sort((a, b) => a.at - b.at);
    const messages = ui5Ready() ? messageList() : [];
    document.dispatchEvent(new CustomEvent('tssplus:errors', { detail: JSON.stringify({ errors, nav, said, messages }) }));
  });

  /*
   * Schedule of Classes' "Go To Enrollment" opens the enrollment page in a new
   * tab. For a moment after a plain click on it, that one page opens in this
   * tab instead, so TSS's back button leads back to the class. Holding Ctrl,
   * Command or Shift, or the middle button, still gives a new tab.
   */
  const SAME_TAB_MS = 8000;
  let sameTabUntil = 0;
  document.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest && e.target.closest('.socRegisterBtn');
    if (btn) sameTabUntil = e.ctrlKey || e.metaKey || e.shiftKey || e.button ? 0 : Date.now() + SAME_TAB_MS;
  }, true);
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

  // TS+'s back-button fix (features/back.js) closes a tab TSS opened by itself.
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
