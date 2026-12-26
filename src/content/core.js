/*
 * Core runtime for TS+ content features: settings, a feature registry and a
 * small UI kit (panels, toasts) that renders inside a shadow root so TSS's
 * SAP UI5 styles and ours never collide.
 */
(function () {
  if (globalThis.TSSPlus) return; // injected twice (e.g. extension reload)

  const isTop = window === window.top;
  const features = [];
  let settings = TSSPlusSettings.merge({});

  // ---------- DOM helpers ----------

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function onReady(fn) {
    if (document.body) fn();
    else document.addEventListener('DOMContentLoaded', fn, { once: true });
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  }

  /** The document plus any same-origin iframes inside it, but not TS+'s own hidden pages (pass.js). */
  function allDocuments(root = document) {
    const docs = [root];
    for (const f of root.querySelectorAll('iframe:not(.tssp-pass-frame)')) {
      try {
        if (f.contentDocument && f.contentDocument.body) docs.push(...allDocuments(f.contentDocument));
      } catch (_) {
        /* cross origin */
      }
    }
    return docs;
  }

  // ---------- Web components ----------
  // Parts of TSS may be built from UI5 Web Components (<ui5-card>, <ui5-li>...),
  // which keep their insides in shadow roots that querySelector and page CSS
  // cannot reach. These helpers look through open shadow roots.

  /** Parent element, stepping out of a shadow root to its host. */
  function composedParent(el) {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode && el.getRootNode();
    return root && root.host ? root.host : null;
  }

  /** Every open shadow root under `root`, nested ones included. */
  function shadowRoots(root) {
    const out = [];
    const visit = (r) => {
      for (const el of r.querySelectorAll('*')) {
        if (el.shadowRoot) {
          out.push(el.shadowRoot);
          visit(el.shadowRoot);
        }
      }
    };
    visit(root);
    return out;
  }

  /** querySelectorAll that also searches inside open shadow roots. */
  function deepQueryAll(root, selector) {
    const out = [...root.querySelectorAll(selector)];
    for (const sr of shadowRoots(root)) out.push(...sr.querySelectorAll(selector));
    return out;
  }

  /**
   * Hides an element even inside a shadow root (where TS+'s page CSS cannot
   * reach) with an inline style, remembering any inline display it had.
   * `reason` lets different features hide and restore independently.
   */
  function hideEl(el, reason) {
    if (el.getAttribute('data-tssp-hide') === reason && el.style.display === 'none') return;
    if (!el.hasAttribute('data-tssp-hide')) el.setAttribute('data-tssp-prev-display', el.style.getPropertyValue('display'));
    el.setAttribute('data-tssp-hide', reason);
    el.style.setProperty('display', 'none', 'important');
  }

  function unhideEl(el) {
    const prev = el.getAttribute('data-tssp-prev-display');
    el.style.removeProperty('display');
    if (prev) el.style.setProperty('display', prev);
    el.removeAttribute('data-tssp-hide');
    el.removeAttribute('data-tssp-prev-display');
  }

  /** Shows everything one feature hid. */
  function unhideAll(reason, root = document) {
    for (const el of deepQueryAll(root, `[data-tssp-hide="${reason}"]`)) unhideEl(el);
  }

  /*
   * What TS+ marks TSS's elements with. When UI5 draws an element again it takes away every attribute and
   * inline style it did not set itself, often with no other change to the page: what TS+ hid is back,
   * and what it laid out is not. So a mark that goes missing counts as a change too.
   */
  const MARKS = ['hide', 'soc', 'wide', 'span', 'none', 'nolabel', 'fit', 'drop', 'folded', 'field', 'fields', 'pick', 'enroll', 'enroll-bar', 'enroll-foot',
    'enroll-page', 'grid', 'tile', 'tile-icon', 'tile-text', 'tile-extra', 'flat', 'me', 'spot', 'sorted', 'twice', 'day', 'at', 'title', 'dup'].map((m) => `data-tssp-${m}`);

  /**
   * One MutationObserver for everything that watches the page. The first change after a quiet moment is
   * answered at once, before the browser shows it, so what TSS builds is never seen untouched; while the
   * page keeps changing, four times a second. A mark that went missing does not wait for that.
   */
  const EVERY_MS = 250;
  const mutationSubscribers = new Set();
  let mutationTimer = null;
  let observer = null;
  let ranAt = 0;
  let putBackAt = 0;
  function runSubscribers() {
    clearTimeout(mutationTimer);
    mutationTimer = null;
    ranAt = performance.now();
    for (const sub of mutationSubscribers) {
      try {
        sub();
      } catch (e) {
        console.warn('[TS+]', e);
      }
    }
  }
  function onMutations(fn) {
    mutationSubscribers.add(fn);
    if (!observer) {
      observer = new MutationObserver((records) => {
        const gone = records.some((r) => r.type === 'attributes' && r.oldValue !== null && !r.target.hasAttribute(r.attributeName));
        if (!gone && records.every((r) => r.type === 'attributes')) return; // TS+'s own marks going on
        const now = performance.now();
        const wait = EVERY_MS - (now - ranAt);
        const putBack = gone && now - putBackAt > EVERY_MS;
        if (putBack) putBackAt = now;
        if (wait <= 0 || putBack) runSubscribers();
        else if (!mutationTimer) mutationTimer = setTimeout(runSubscribers, wait);
      });
      onReady(() => observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true, attributeFilter: MARKS }));
    }
    return () => mutationSubscribers.delete(fn);
  }

  function download(filename, text, type = 'text/plain') {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  // ---------- Local data (planner, GPA, last page) ----------

  const TURN_MS = 3000;
  /*
   * In Chrome the copy of TS+ in an open tab is cut off from what TS+ saved once TS+ is updated
   * (watchUpdates below says so). From then on it goes by what it read last, and saves nothing.
   */
  const lastRead = new Map();
  /** What `run` gives, or undefined when this copy is cut off. */
  async function reach(run) {
    if (cutOff()) return undefined;
    try {
      return await run();
    } catch (e) {
      if (cutOff() || /context invalidated/i.test(String(e && e.message))) return undefined; // cut off on the way
      throw e;
    }
  }
  const store = {
    async get(key, fallback) {
      const data = await reach(() => chrome.storage.local.get(key));
      if (data) lastRead.set(key, data[key]);
      const value = lastRead.get(key);
      return value === undefined ? fallback : value;
    },
    /** True once it is saved. */
    async set(key, value) {
      return (await reach(() => chrome.storage.local.set({ [key]: value }).then(() => true))) === true;
    },
    /**
     * Changes a value with fn(what is stored now), one change at a time in all open TSS
     * tabs, so none undoes another. Nothing is written when fn returns undefined.
     * A phone can put another tab to sleep in the middle of its turn, so this waits only so long for it.
     * Gives the new value, or undefined when nothing was saved.
     */
    change(key, fallback, fn) {
      const run = async () => {
        if (cutOff()) return undefined;
        const next = fn(await store.get(key, fallback));
        return next !== undefined && await store.set(key, next) ? next : undefined;
      };
      return oneTab(`tssp-${key}`, run, { ms: TURN_MS, run });
    }
  };

  /**
   * Runs fn while no other TSS tab runs one of this name, until fn's promise settles; gives
   * what it gives. The browser's own lock does it, held by main-world.js: Firefox does not let
   * an extension's side hold one. It lets go by itself when a tab closes. With `tooLong`
   * ({ ms, run }): run() is called instead of fn when the wait takes longer than ms.
   */
  async function oneTab(name, fn, tooLong) {
    const id = uid();
    let on = null;
    const answer = new Promise((resolve) => {
      on = (e) => {
        const a = JSON.parse(String(e.detail || '{}'));
        if (a.id === id) resolve(a.got);
      };
    });
    document.addEventListener('tssplus:locked', on);
    // Not prevented: nobody there to hold it, so it runs without.
    const alone = document.dispatchEvent(new CustomEvent('tssplus:lock', { cancelable: true, detail: JSON.stringify({ id, name, ms: tooLong ? tooLong.ms : 0 }) }));
    const got = alone || await answer;
    document.removeEventListener('tssplus:locked', on);
    if (!got && tooLong) return tooLong.run();
    try {
      return await fn();
    } finally {
      document.dispatchEvent(new CustomEvent('tssplus:unlock', { detail: id }));
    }
  }

  // ---------- Shadow UI root ----------

  let shadow = null;
  function ui() {
    if (shadow) return shadow;
    // The mark tells UI5 that this is part of its open dialog: otherwise it pulls the keyboard back into the dialog, and what you type here goes there.
    const host = h('div', { id: 'tssplus-root', 'data-sap-ui-integration-popup-content': '' });
    // Keep the host out of layout and above UI5 popups (z-index ~ 100+).
    host.style.cssText = 'position: fixed; inset: 0 auto auto 0; width: 0; height: 0; z-index: 2147483000;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.append(h('style', {}, globalThis.TSSPlusStyles || ''));
    shadow.append(h('div', { class: 'toasts' }));
    (document.body || document.documentElement).append(host);
    return shadow;
  }

  function isDark() {
    return settings.theme === 'sap_horizon_dark' || settings.theme === 'sap_horizon_hcb' ||
      (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function isContrast() {
    return /_hc[bw]$/.test(settings.theme);
  }
  function applyThemeClass() {
    if (!shadow) return;
    shadow.host.classList.toggle('dark', isDark());
    shadow.host.classList.toggle('contrast', isContrast());
  }

  /**
   * Shows a toast. actions: [{ label, primary?, run() }]. Returns a close function.
   * Toasts in iframes are forwarded to the top frame when possible.
   */
  function toast(message, { actions = [], timeout = 6000, id } = {}) {
    const root = ui();
    applyThemeClass();
    const box = root.querySelector('.toasts');
    if (id) box.querySelector(`[data-id="${id}"]`)?.remove();
    const close = () => el.remove();
    const el = h('div', { class: 'toast', role: 'status', 'data-id': id },
      h('div', { class: 'toast-msg' }, message),
      actions.length ? h('div', { class: 'toast-actions' }, actions.map((a) =>
        h('button', { class: a.primary ? 'btn primary' : 'btn', onclick: () => { close(); a.run && a.run(); } }, a.label))) : null,
      h('button', { class: 'toast-x', 'aria-label': 'Dismiss', onclick: close }, '×'));
    box.append(el);
    if (timeout) setTimeout(close, timeout);
    return close;
  }

  /*
   * The browser can update TS+ while a TSS tab is open. In Chrome the copy already in the tab goes on, cut off
   * from what TS+ saves: a class you add to your pass is not kept and Enroll cannot finish. So it says so, once.
   */
  const CUT_OFF_MS = 3000;
  const cutOff = () => !(globalThis.chrome && chrome.runtime && chrome.runtime.id);
  function watchUpdates() {
    const timer = setInterval(() => {
      if (!cutOff()) return;
      clearInterval(timer);
      toast('TS+ was updated. Reload this page to keep using it.', { id: 'updated', timeout: 0, actions: [{ label: 'Reload', primary: true, run: () => location.reload() }] });
    }, CUT_OFF_MS);
  }

  let openPanelState = null;
  /** The open panel ({ id, title, el, head, body }), or null. */
  function currentPanel() {
    return openPanelState && openPanelState.body.isConnected ? openPanelState : null;
  }
  /**
   * Opens a side drawer. render(body, panel) fills it; panel.rerender() redraws.
   * Only one panel is open at a time.
   */
  function openPanel({ id, title, render, width = 560, onClose }) {
    const root = ui();
    applyThemeClass();
    if (openPanelState) {
      const same = openPanelState.id === id;
      openPanelState.close();
      if (same) return null; // toggle
    }
    const body = h('div', { class: 'panel-body' });
    const panel = {
      id,
      title,
      body,
      close() {
        wrap.remove();
        onClose && onClose();
        document.removeEventListener('keydown', onKey, true);
        if (openPanelState === panel) openPanelState = null;
      },
      rerender() {
        const scroll = body.scrollTop;
        body.replaceChildren();
        render(body, panel);
        body.scrollTop = scroll;
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !root.querySelector('.pal-wrap')) { // the search over it closes first
        e.stopPropagation();
        panel.close();
      }
    };
    panel.head = h('header', { class: 'panel-head' },
      h('span', { class: 'logo' }, 'TS+'),
      h('h2', {}, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => panel.close() }, '×'));
    panel.el = h('aside', { class: 'panel', role: 'dialog', 'aria-label': title, 'data-panel': id, style: { width: `min(${width}px, 96vw)` } },
      panel.head, body);
    const wrap = h('div', { class: 'panel-wrap' },
      h('div', { class: 'panel-scrim', onclick: () => panel.close() }),
      panel.el);
    root.append(wrap);
    document.addEventListener('keydown', onKey, true);
    openPanelState = panel;
    render(body, panel);
    return panel;
  }

  // ---------- Feature registry ----------

  /**
   * register({ name, setting?, topOnly?, start(ctx), stop?(), update?(settings, prev) })
   * A feature with `setting` only runs while that boolean setting is on.
   */
  function register(feature) {
    features.push(feature);
  }

  function shouldRun(f) {
    if (f.topOnly && !isTop) return false;
    return f.setting ? Boolean(settings[f.setting]) : true;
  }

  function startFeature(f) {
    if (f.running) return;
    try {
      f.start && f.start(ctx);
      f.running = true;
    } catch (e) {
      console.warn(`[TS+] ${f.name} failed to start`, e);
    }
  }

  function stopFeature(f) {
    if (!f.running) return;
    try {
      f.stop && f.stop();
    } catch (e) {
      console.warn(`[TS+] ${f.name} failed to stop`, e);
    }
    f.running = false;
  }

  async function loadSettings() {
    try {
      settings = await TSSPlusSettings.load();
    } catch (e) {
      console.warn('[TS+] using default settings', e);
    }
  }

  async function boot() {
    const html = document.documentElement;
    const [, agreed] = await Promise.all([loadSettings(), TSSPlusSettings.agreed()]);
    if (!agreed) {
      html.setAttribute('data-tssp-off', ''); // for page.css and main-world.js, which are there from the start
      await TSSPlusSettings.whenAgreed();
      html.removeAttribute('data-tssp-off');
      await loadSettings();
    }
    document.dispatchEvent(new CustomEvent('tssplus:on'));
    for (const f of features) if (shouldRun(f)) startFeature(f);
    if (isTop) watchUpdates();
    TSSPlusSettings.onChange((next, prev) => {
      settings = next;
      applyThemeClass();
      for (const f of features) {
        const run = shouldRun(f);
        if (run && !f.running) startFeature(f);
        else if (!run && f.running) stopFeature(f);
        else if (run && f.update) f.update(next, prev);
      }
    });
  }

  const ctx = {
    get settings() {
      return settings;
    },
    isTop,
    /** Phone-sized viewport. */
    isNarrow: () => window.innerWidth < 640,
    /** Touchscreen without a mouse (phones, tablets). */
    isTouch: () => matchMedia('(pointer: coarse)').matches,
    h,
    onReady,
    isVisible,
    allDocuments,
    composedParent,
    shadowRoots,
    deepQueryAll,
    hideEl,
    unhideEl,
    unhideAll,
    onMutations,
    download,
    uid,
    store,
    oneTab,
    cutOff,
    ui,
    toast,
    openPanel,
    currentPanel,
    isDark,
    isContrast,
    saveSettings: (patch) => TSSPlusSettings.save(patch),
    parse: globalThis.TSSPlusParse,
    features: {} // features publish entry points here, e.g. ctx.features.planner.open()
  };

  globalThis.TSSPlus = { register, boot, ctx };
})();
