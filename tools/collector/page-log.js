// Runs in TSS's own page: notes errors, failed requests, address changes, toasts, dialogs and what TSS answered to
// changes (enroll, drop, save), for the snapshots. Everything stays in this tab. Pages inside this one (TS+ enrolls in a
// hidden one) write into the same log, marked "(hidden page)".
(function () {
  const inside = window !== window.top;
  let log = null;
  try {
    log = inside ? window.top.__tssCollector : { errors: [], nav: [], said: [], net: [] };
  } catch (_) {
    log = null; // another site's page
  }
  if (!log) return;
  if (!inside) Object.defineProperty(window, '__tssCollector', { value: log });
  const where_ = inside ? ' (hidden page)' : '';
  const note = (kind, msg, where) => {
    if (log.errors.length >= 60) return;
    log.errors.push({ at: Date.now(), kind: kind + where_, msg: String(msg || '').slice(0, 400), where: String(where || '').slice(0, 900) });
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

  const noteNav = (kind, msg) => {
    log.nav.push({ at: Date.now(), kind: kind + where_, msg: String(msg || '').slice(0, 300), where: '' });
    if (log.nav.length > 40) log.nav.shift();
  };
  window.addEventListener('hashchange', (e) => noteNav('address changed', `${new URL(e.oldURL).hash.slice(0, 140)}  ->  ${new URL(e.newURL).hash.slice(0, 140)}`));
  document.addEventListener('click', (e) => {
    const back = e.target && e.target.closest && e.target.closest('#backBtn, .sapMNavBack');
    if (back) noteNav('back button tapped', `${back.id || back.className} on ${location.hash.slice(0, 140)}`);
  }, true);
  const noteSaid = (kind, msg, where) => {
    log.said.push({ at: Date.now(), kind: kind + where_, msg: String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 500), where: String(where || '').slice(0, 900) });
    if (log.said.length > 60) log.said.shift();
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
  /** Every request, how long it took and what came back, for "Record what I do". Addresses only, without what was asked. */
  function noteRequest(method, url, ended) {
    const at = Date.now();
    const path = String(url || '').split('?')[0].replace(/^https?:\/\/tss\.ucsd\.edu/, '').slice(0, 160);
    ended((status) => {
      log.net.push({ at, kind: `request${where_}`, msg: `${method} ${path} -> ${status || 'failed'} in ${Date.now() - at} ms`, where: '' });
      if (log.net.length > 400) log.net.shift();
    });
  }
  try {
    const realFetch = window.fetch;
    window.fetch = function (what, how) {
      const answer = realFetch.apply(this, arguments);
      noteRequest(String((how && how.method) || (what && what.method) || 'GET').toUpperCase(), (what && what.url) || what, (done) => answer.then((r) => done(r.status), () => done(0)));
      return answer;
    };
  } catch (_) {
    /* leave requests alone */
  }
  try {
    const XHR = XMLHttpRequest.prototype;
    const open = XHR.open;
    const send = XHR.send;
    XHR.open = function (method, url) {
      this.__tsscol = { method: String(method || 'GET').toUpperCase(), url: String(url || '') };
      return open.apply(this, arguments);
    };
    XHR.send = function (body) {
      const info = this.__tsscol;
      if (info) noteRequest(info.method, info.url, (done) => this.addEventListener('loadend', () => done(this.status)));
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

  if (inside) return;
  const ready = () => window.sap && sap.ui && typeof sap.ui.require === 'function';
  document.addEventListener('tsscol:read', () => {
    const errors = [...log.errors, ...(ready() ? ui5Log() : []), ...failedRequests()].sort((a, b) => a.at - b.at);
    document.dispatchEvent(new CustomEvent('tsscol:log', { detail: JSON.stringify({ errors, nav: log.nav, said: log.said, net: log.net, messages: ready() ? messageList() : [] }) }));
  });

  /*
   * What TS+ asks UI5 for on a page (main-world.js), in the same shapes, so a saved page can answer it later:
   * the calendar's entries, what the buttons are, and tables with columns.
   */
  function forTsPlus() {
    const Element = sap.ui.require('sap/ui/core/Element');
    const all = Element && Element.registry ? Element.registry.filter(() => true) : [];
    const isA = (c, type) => { try { return c.isA(type); } catch (_) { return false; } };
    const call = (o, fn) => { try { return typeof o[fn] === 'function' ? o[fn]() : undefined; } catch (_) { return undefined; } };
    const words = (c, depth) => {
      if (!c || depth > 4) return '';
      for (const get of ['getText', 'getTitle', 'getNumber']) {
        const v = call(c, get);
        if (typeof v === 'string' && v.trim()) return v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      }
      const kids = call(c, 'getItems') || call(c, 'getContent') || [];
      return (Array.isArray(kids) ? kids : []).map((k) => words(k, depth + 1)).filter(Boolean).join(' ');
    };
    const entries = all.filter((c) => isA(c, 'sap.ui.unified.CalendarAppointment') && call(c, 'getStartDate') && call(c, 'getEndDate')).slice(0, 1500).map((a) => {
      const data = {};
      const bound = call(a, 'getBindingContext');
      for (const [k, v] of Object.entries((bound && call(bound, 'getObject')) || {}).slice(0, 60)) if (!k.startsWith('__') && /^(string|number|boolean)$/.test(typeof v)) data[k] = typeof v === 'string' ? v.slice(0, 200) : v;
      return { start: +a.getStartDate(), end: +a.getEndDate(), title: String(call(a, 'getTitle') || ''), text: String(call(a, 'getText') || ''), description: String(call(a, 'getDescription') || ''),
        type: String(call(a, 'getType') || ''), tooltip: String(call(a, 'getTooltip_AsString') || ''), key: String(call(a, 'getKey') || ''), data };
    });
    const buttons = {};
    for (const b of all.filter((c) => isA(c, 'sap.m.Button') && call(c, 'getDomRef')).slice(0, 1500)) {
      buttons[b.getId()] = { icon: String(call(b, 'getIcon') || ''), tooltip: String(call(b, 'getTooltip_AsString') || ''), toggle: isA(b, 'sap.m.ToggleButton'), pressed: Boolean(call(b, 'getPressed')), type: String(call(b, 'getType') || '') };
    }
    const tables = all.filter((c) => isA(c, 'sap.m.Table')).slice(0, 60).map((t) => ({ heads: (call(t, 'getColumns') || []).map((c) => words(call(c, 'getHeader'), 0).replace(/:$/, '')),
      rows: (call(t, 'getItems') || []).filter((i) => typeof i.getCells === 'function').slice(0, 400).map((i) => i.getCells().map((c) => words(c, 0))) }));
    return { entries, buttons, tables, version: String(sap.ui.version || '') };
  }
  document.addEventListener('tsscol:ui5', () => {
    let got = null;
    try { got = ready() ? forTsPlus() : null; } catch (_) { got = null; }
    document.dispatchEvent(new CustomEvent('tsscol:ui5-data', { detail: JSON.stringify(got) }));
  });
})();
