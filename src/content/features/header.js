/*
 * TSS's top bar.
 *
 *  - Search: TSS's magnifier searches SAP objects, nothing a student needs. TS+'s
 *    own search (palette.js, also Ctrl+K) takes its place, on phones too, where
 *    TSS keeps its search inside the "..." menu.
 *  - The page title is a button that opens a menu with "Home" and "All My Apps",
 *    both of which the home page already does better. On the home page it goes
 *    away; elsewhere it stays as plain text, since some pages do not name
 *    themselves (My Academic History). On phones it was only an arrow.
 *  - The bar comes in pieces after a page loads: first the logo and your
 *    initials, then the back button and the bell, pushing the rest aside. Their
 *    places are kept from the start, with the same icons.
 *  - The profile menu keeps Settings and Sign Out.
 *  - TSS's Settings has a "TS+" page (main-world.js adds it, this fills it).
 *
 * Structure from collected snapshots and SAP's source (sap.ushell 1.120): a#sf in
 * #shell-header-hdr-end, #shellAppTitle, and the popover
 * #sapUshellUserActionsMenuPopover, a list with one row per action, whose ids end
 * in the action's (userSettingsBtn, logoutBtn). UI5 redraws the bar as it likes;
 * what TS+ added is put back before the browser paints.
 */
(function () {
  const HOST = 'tssp-settings-host';
  const WAIT_MS = 8000; // how long the bar's missing buttons are expected
  const HOME = /^#?$|^#(Shell-home|YStudent-Overview|Launchpad-openFLPPage)(?![\w-])/;
  /** The magnifier, drawn to match TSS's icons. */
  function magnifier() {
    const node = (tag, attrs, ...kids) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.append(...kids);
      return el;
    };
    return node('svg', { viewBox: '0 0 20 20', width: 18, height: 18, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'aria-hidden': 'true' },
      node('circle', { cx: 8.7, cy: 8.7, r: 5.2 }), node('path', { d: 'M12.7 12.7 17 17' }));
  }

  TSSPlus.register({
    name: 'header',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.settings = this;
      this.run = () => this.apply();
      this.onRoute = () => {
        this.expect();
        this.apply();
      };
      window.addEventListener('hashchange', this.onRoute);
      document.documentElement.classList.add('tssp-search');
      this.expect();
      // The bar itself: seen the moment TSS adds it, then followed closely.
      this.arrival = new MutationObserver(() => this.watch() && this.apply());
      this.arrival.observe(document, { childList: true, subtree: true });
      this.unsub = ctx.onMutations(() => {
        this.watch();
        this.apply();
        this.fillSettings();
      });
      this.onShown = () => this.fillSettings();
      // TSS says "Your changes have been saved." either way, so TS+ has to say when its own were not.
      this.onSave = () => this.page && this.page.commit().then((why) => why && ctx.toast(why, { id: 'settings', timeout: 0 }));
      this.onCancel = () => this.page && this.page.revert();
      document.addEventListener('tssplus:settings-shown', this.onShown);
      document.addEventListener('tssplus:settings-save', this.onSave);
      document.addEventListener('tssplus:settings-cancel', this.onCancel);
      this.watch();
      this.apply();
    },
    stop() {
      this.unsub && this.unsub();
      this.arrival.disconnect();
      clearTimeout(this.expectTimer);
      window.removeEventListener('hashchange', this.onRoute);
      document.removeEventListener('tssplus:settings-shown', this.onShown);
      document.removeEventListener('tssplus:settings-save', this.onSave);
      document.removeEventListener('tssplus:settings-cancel', this.onCancel);
      this.bar && this.bar.observer.disconnect();
      document.documentElement.classList.remove('tssp-search', 'tssp-athome', 'tssp-headwait');
      document.querySelectorAll('#tssp-search').forEach((el) => el.remove());
      delete this.ctx.features.settings;
    },

    /** For a while after a page opens, the back button and the bell are on their way: page.css keeps their places. */
    expect() {
      document.documentElement.classList.add('tssp-headwait');
      clearTimeout(this.expectTimer);
      this.expectTimer = setTimeout(() => document.documentElement.classList.remove('tssp-headwait'), WAIT_MS);
    },

    /** Follows the bar closely, as it is redrawn as a whole. True when it is a new one. */
    watch() {
      const el = document.getElementById('shell-header');
      if (this.bar && this.bar.el === el) return false;
      this.bar && this.bar.observer.disconnect();
      this.bar = null;
      if (!el) return false;
      const observer = new MutationObserver(this.run);
      observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] }); // src: the logo, which SAP's themes swap
      this.bar = { el, observer };
      this.expect(); // on a slow connection the bar itself can take longer than WAIT_MS
      return true;
    },

    apply() {
      const html = document.documentElement;
      html.classList.toggle('tssp-athome', HOME.test(location.hash));
      this.searchButton();
      this.ctx.features.logo && this.ctx.features.logo();
      const title = document.getElementById('shellAppTitle-button');
      if (title && title.getAttribute('tabindex') !== '-1') title.setAttribute('tabindex', '-1'); // no longer a button
    },

    searchButton() {
      const end = document.getElementById('shell-header-hdr-end');
      const palette = this.ctx.features.palette;
      let btn = document.getElementById('tssp-search');
      if (end && palette && !btn) {
        const mac = /Mac|iPhone|iPad/.test(navigator.platform);
        btn = this.ctx.h('button', {
          type: 'button', id: 'tssp-search', 'aria-label': 'Search TSS',
          title: this.ctx.isTouch() ? 'Search TSS' : `Search TSS (${mac ? '⌘K' : 'Ctrl+K'})`,
          onclick: (e) => {
            e.stopPropagation();
            this.ctx.features.palette.open();
          }
        }, magnifier());
        end.before(btn);
      }
    },

    /** Fills the TS+ page in TSS's Settings. Its own shadow root keeps TSS's styles out. */
    async fillSettings() {
      const host = document.getElementById(HOST);
      if (!host) return;
      const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
      host.classList.toggle('dark', this.ctx.isDark());
      host.classList.toggle('contrast', this.ctx.isContrast());
      if (root.childNodes.length) return;
      const box = this.ctx.h('div', {});
      root.append(this.ctx.h('style', {}, `${globalThis.TSSPlusStyles || ''}\n:host { display: block; padding: 8px 18px 24px; background: transparent; }`), box);
      box.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation()); // typing here is not TSS's shortcut
      this.page && this.page.stop();
      this.page = await globalThis.TSSPlusSettingsUI.mount(box, { canNotify: await this.canNotify(), draft: true });
    },

    async canNotify() {
      if (this.ctx.cutOff()) return false;
      return chrome.runtime.sendMessage({ type: 'canNotify' }).then(Boolean, () => false);
    },

    /** TSS's Settings at the TS+ page; over the page as it is, where TSS has no Settings to open. */
    open() {
      document.dispatchEvent(new CustomEvent('tssplus:open-settings'));
      if (!document.documentElement.hasAttribute('data-tssp-settings')) this.openHere();
    },

    async openHere() {
      const canNotify = await this.canNotify();
      let stop = null;
      let closed = false;
      this.ctx.openPanel({
        id: 'settings',
        title: 'Settings',
        width: 440,
        onClose: () => {
          closed = true;
          stop && stop();
        },
        render: (body) => {
          body.classList.add('panel-flush');
          // Typing here is not a shortcut for the page behind.
          body.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());
          globalThis.TSSPlusSettingsUI.mount(body, { canNotify }).then((page) => {
            stop = page.stop;
            if (closed) stop();
          });
        }
      });
    }
  });
})();
