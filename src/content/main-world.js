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
  window.addEventListener('hashchange', (e) => noteNav('address changed', `${new URL(e.oldURL).hash.slice(0, 140)}  ->  ${location.hash.slice(0, 140)}`));
  document.addEventListener('click', (e) => {
    const back = e.target && e.target.closest && e.target.closest('#backBtn, .sapUshellShellHeadItm[id*="back" i], .sapMNavBack, .sapMBarChild.sapMBtnBack');
    if (back) noteNav('back button tapped', `${back.id || back.className} on ${location.hash.slice(0, 140)}`);
  }, true);

  /*
   * TSS's launchpad can fail to close an app ("exception when trying to close
   * sapui5 application ... This error must be fixed in order for FLP to operate
   * properly"). After that it shows the My Home screen in place of the app the
   * address names. The time goes on <html> so TS+'s stuck-page fix can reload.
   */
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
        }
      });
    } catch (_) {
      /* UI5 not there yet */
    }
  }, 500);

  document.addEventListener('tssplus:read-errors', () => {
    const errors = [...pageErrors, ...(ui5Ready() ? ui5Log() : []), ...failedRequests()].sort((a, b) => a.at - b.at);
    document.dispatchEvent(new CustomEvent('tssplus:errors', { detail: JSON.stringify({ errors, nav }) }));
  });

  let originalTheme = null;
  let wanted = null;
  let waitTimer = null;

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
    const target = wanted === 'default' ? originalTheme : wanted;
    if (target && target !== currentTheme()) {
      try {
        setTheme(target);
      } catch (e) {
        console.warn('[TS+] could not change theme', e);
      }
    }
  }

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

  // Presses one of TSS's own buttons by id, as a tap would (enrollment page field boxes).
  // On touch phones UI5 ignores clicks sent from script, so this goes through UI5 itself.
  document.addEventListener('tssplus:press', (e) => {
    try {
      const id = String(e.detail || '');
      if (!id || !ui5Ready()) return;
      const Element = sap.ui.require && sap.ui.require('sap/ui/core/Element');
      const ctl = (Element && Element.getElementById ? Element.getElementById(id) : null) || sap.ui.getCore().byId(id);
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
