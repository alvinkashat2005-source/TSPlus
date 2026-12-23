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
 *  - The profile menu gets "TS+ Settings" under TSS's own Settings.
 *
 * Structure from collected snapshots and SAP's source (sap.ushell 1.120): a#sf in
 * #shell-header-hdr-end, #shellAppTitle, and the popover
 * #sapUshellUserActionsMenuPopover, a list with one row per action, whose ids end
 * in the action's (userSettingsBtn, logoutBtn). UI5 redraws both the bar and the
 * menu; what TS+ added is put back before the browser paints.
 */
(function () {
  const MENU = '#sapUshellUserActionsMenuPopover';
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
      this.onRoute = this.run;
      window.addEventListener('hashchange', this.onRoute);
      this.unsub = ctx.onMutations(() => {
        this.watch();
        this.apply();
      });
      ctx.onReady(() => {
        this.watch();
        this.apply();
      });
    },
    stop() {
      this.unsub && this.unsub();
      window.removeEventListener('hashchange', this.onRoute);
      for (const o of [this.bar, this.menu]) o && o.observer.disconnect();
      document.documentElement.classList.remove('tssp-search', 'tssp-athome');
      document.querySelectorAll('#tssp-search, #tssp-settings-item').forEach((el) => el.remove());
      delete this.ctx.features.settings;
    },

    /** Follows the bar and the profile menu closely: they are redrawn as a whole. */
    watch() {
      const follow = (was, el, run) => {
        if (was && was.el === el) return was;
        was && was.observer.disconnect();
        if (!el) return null;
        const observer = new MutationObserver(run);
        observer.observe(el, { childList: true, subtree: true });
        return { el, observer };
      };
      this.bar = follow(this.bar, document.getElementById('shell-header'), this.run);
      this.menu = follow(this.menu, document.querySelector(MENU), () => this.settingsRow());
    },

    apply() {
      const html = document.documentElement;
      html.classList.toggle('tssp-athome', HOME.test(location.hash));
      this.searchButton();
      this.settingsRow();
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
      // TSS's own only goes once there is something in its place.
      document.documentElement.classList.toggle('tssp-search', Boolean(btn && btn.isConnected));
    },

    /** "TS+ Settings", a copy of TSS's Settings row, right under it. */
    settingsRow() {
      const pop = document.querySelector(MENU);
      if (!pop || pop.querySelector('#tssp-settings-item')) return;
      const model = pop.querySelector('li[id$="-userSettingsBtn"]') || pop.querySelector('li[id$="-openCatalogBtn"]') || pop.querySelector('li[id$="-logoutBtn"]');
      if (!model) return;
      const row = model.cloneNode(true);
      for (const el of [row, ...row.querySelectorAll('*')]) {
        for (const a of [...el.attributes]) if (/^(id|title|data-|aria-(labelledby|describedby|posinset|setsize|selected))/.test(a.name) && a.name !== 'data-sap-ui-icon-content') el.removeAttribute(a.name);
      }
      row.id = 'tssp-settings-item';
      row.classList.remove('sapMLIBSelected', 'sapMLIBFocused', 'sapMLIBActive');
      row.setAttribute('tabindex', '0');
      row.setAttribute('aria-label', 'TS+ Settings');
      const icon = row.querySelector('.sapUiIcon');
      if (icon) {
        const mark = this.ctx.h('span', { class: 'tssp-settings-mark', 'aria-hidden': 'true' }, 'TS+');
        // As wide as the icons above and below it, so the names line up.
        const cs = getComputedStyle(model.querySelector('.sapUiIcon'));
        Object.assign(mark.style, { width: cs.width, marginInlineStart: cs.marginInlineStart, marginInlineEnd: cs.marginInlineEnd });
        icon.replaceWith(mark);
      }
      const label = row.querySelector('.sapMSLITitleOnly, .sapMSLITitle, .sapMSLITitleDiv') || row.querySelector('.sapMLIBContent') || row;
      label.textContent = 'TS+ Settings';
      const open = (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.dispatchEvent(new CustomEvent('tssplus:close-profile-menu'));
        this.open();
      };
      // UI5's list would take these for a press on a row it does not know.
      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend']) row.addEventListener(type, (e) => e.stopPropagation());
      row.addEventListener('click', open);
      row.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && open(e));
      if (/userSettingsBtn$/.test(model.id)) model.after(row);
      else model.before(row);
    },

    /** The settings, over the page. */
    async open() {
      const canNotify = await chrome.runtime.sendMessage({ type: 'canNotify' }).catch(() => false);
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
          globalThis.TSSPlusSettingsUI.mount(body, { canNotify: Boolean(canNotify) }).then((s) => {
            stop = s;
            if (closed) s();
          });
        }
      });
    }
  });
})();
