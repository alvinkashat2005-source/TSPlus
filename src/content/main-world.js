/*
 * Runs in the page's own JavaScript world (not the extension's isolated one)
 * so it can talk to SAP UI5. It only listens for TS+ events; it never reads
 * or sends page data anywhere.
 */
(function () {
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

  document.addEventListener('tssplus:theme', (e) => {
    wanted = String(e.detail || 'default');
    apply();
  });
})();
