/*
 * "Hide things on this page": tap any TSS card, link, banner, toolbar or
 * floating element to hide it for good. TS+ remembers it by its title and
 * CSS classes (or tag name, for web components), so it stays hidden after
 * reloads. Hidden items can be restored from the TS+ menu.
 *
 * Works through UI5 Web Components' shadow roots, and on touchscreens:
 * selection happens on pointerup, because cancelling touch events (to keep
 * TSS from reacting) also cancels the click that would follow.
 */
(function () {
  const KEY = 'hiddenItems';
  const REASON = 'user';
  // Containers that make sense to hide as a unit.
  const CANDIDATES = [
    '.sapFCard', '.sapMPanel', '.sapUshellSection', '.sapUshellTile', '.sapMGT', '.sapFGridContainerItemWrapper',
    '.sapUxAPObjectPageSection', '.sapUxAPObjectPageSubSection', '.sapMMessageStrip', '.sapMObjectHeader', '.sapMIBar',
    '.sapMBar', '.sapMList', '.sapMListTbl', '.sapMFlexBox', '.sapUiVlt', '.sapMVBox', '.sapMHBox', '.sapMDialog',
    '.sapMPopover', 'section', 'header', 'footer', 'aside', 'nav', '[role=region]', '[role=group]', '[role=toolbar]',
    '[role=dialog]', '[role=complementary]', '[role=banner]', '[role=contentinfo]',
    // Cards on the TSS home page (a SAP Fiori Overview Page).
    '.easyScanLayoutItemWrapper',
    // Single links and list rows, so one unwanted link can go without its whole section.
    '.sapMLIB', '[role=listitem]', 'li'
  ].join(', ');
  const ITEM_SEL = '.sapMLIB, [role=listitem], li, .sapMGT, [role=link], a, button, ui5-li, ui5-li-custom, ui5-li-standard, ui5-link, ui5-button';
  const TITLE_SEL = '.sapOvpCardTitle, .sapMTitle, .sapFCardTitle, .sapFCardHeaderText, .sapMPanelHdr, .sapUshellTileBaseTitle, .sapMGTHdrTxt, ' +
    '.sapUxAPObjectPageSectionTitle, .sapUshellSectionTitle, .sapMMsgStripMessage, [role=heading], h1, h2, h3, h4, h5, h6, ui5-title';
  const TITLE_ATTRS = ['title-text', 'header-text', 'heading-text', 'heading', 'text'];
  // UI5 adds these while you interact; they must not be part of the remembered identity.
  const VOLATILE = /^(sapMFocus|sapMLIBFocus|sapUiFocus|sapMPressed|sapMBtnActive|sapMActive|sapUiAffordance|sapMHover|sapUiLocalBusy|tssp-)/;

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const isCustom = (el) => el.tagName.includes('-');

  function attrTitle(el) {
    for (const a of TITLE_ATTRS) {
      const v = clean(el.getAttribute(a));
      if (v) return v;
    }
    return '';
  }

  function firstText(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/[A-Za-z0-9]/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const n = walker.nextNode();
    return n ? clean(n.data) : '';
  }

  function labelOf(el) {
    const aria = clean(el.getAttribute('aria-label'));
    if (aria.length > 1) return aria;
    const own = attrTitle(el);
    if (own) return own;
    // A web component card names itself through its header's title-text.
    const header = el.querySelector('[title-text], [header-text], [heading-text]');
    if (header) return attrTitle(header);
    const t = el.matches(TITLE_SEL) ? el : el.querySelector(TITLE_SEL);
    if (t) return clean(t.textContent);
    // List rows and links are named by their first real text ("Schedule of Classes"),
    // which skips arrow glyphs and counters that come after it.
    return el.matches(ITEM_SEL) ? firstText(el) : '';
  }

  function classesOf(el) {
    return [...el.classList].filter((c) => !VOLATILE.test(c) && !/\d{3,}/.test(c)).sort();
  }

  /** A CSS selector for "elements like this one", or null if there is nothing stable to go on. */
  function signature(el) {
    const classes = classesOf(el);
    if (!classes.length && !isCustom(el)) return null;
    return el.tagName.toLowerCase() + classes.map((c) => '.' + CSS.escape(c)).join('');
  }

  TSSPlus.register({
    name: 'declutter',
    setting: 'declutter',
    start(ctx) {
      this.ctx = ctx;
      this.items = [];
      if (ctx.isTop) ctx.features.declutter = this;
      ctx.store.get(KEY, []).then((items) => {
        this.items = items;
        ctx.onReady(() => this.apply());
      });
      this.unsub = ctx.onMutations(() => this.apply());
      this.onStorage = (changes, area) => {
        if (area === 'local' && changes[KEY]) {
          this.items = changes[KEY].newValue || [];
          this.apply(true);
        }
      };
      chrome.storage.onChanged.addListener(this.onStorage);
    },
    stop() {
      this.unsub && this.unsub();
      chrome.storage.onChanged.removeListener(this.onStorage);
      this.stopPicking && this.stopPicking();
      this.ctx.unhideAll(REASON);
      delete this.ctx.features.declutter;
    },

    isCandidate(el) {
      if (!el || el === document.body || el === document.documentElement || el.id === 'tssplus-root') return false;
      if (!signature(el)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 16) return false;
      // Inside a home page card, offer single rows and the whole card, not the
      // layout boxes in between (or the card's title bar on its own).
      if (!el.matches('.easyScanLayoutItemWrapper') && el.closest('.easyScanLayoutItemWrapper')) {
        if (el.querySelector('.ovpHeaderContainer') || el.matches('.ovpHeaderContainer *')) return false;
        if (!el.matches('.sapMLIB, li, [role=listitem]')) return false;
      }
      if (el.matches(CANDIDATES) || isCustom(el)) return true;
      const pos = getComputedStyle(el).position;
      return pos === 'fixed' || pos === 'sticky'; // floating bars and buttons
    },

    nextCandidate(from) {
      // Treat a web component as one piece: start from its host, not its private insides.
      let start = from;
      while (start && start.getRootNode() instanceof ShadowRoot) start = start.getRootNode().host;
      for (let el = start; el; el = this.ctx.composedParent(el)) if (this.isCandidate(el)) return el;
      return null;
    },

    matchesOf(item) {
      let els;
      try {
        els = this.ctx.deepQueryAll(document, item.sig);
      } catch (_) {
        return [];
      }
      return els.filter((el) => labelOf(el) === item.label);
    },

    apply(reset) {
      if (reset) this.ctx.unhideAll(REASON);
      for (const item of this.items) for (const el of this.matchesOf(item)) this.ctx.hideEl(el, REASON);
    },

    count() {
      return this.items.length;
    },

    async hide(el) {
      const item = { id: this.ctx.uid(), label: labelOf(el), sig: signature(el), at: Date.now() };
      this.items = [...this.items.filter((x) => !(x.sig === item.sig && x.label === item.label)), item];
      await this.ctx.store.set(KEY, this.items);
      this.apply();
    },

    // ---------- Pick mode ----------

    startPicking() {
      if (this.stopPicking) return;
      const { h } = this.ctx;
      const root = this.ctx.ui();
      let current = null;
      const box = h('div', { class: 'pick-box' });
      const msg = h('div', { class: 'pick-msg' }, 'Tap anything on the page you want to hide.');
      const biggerBtn = h('button', { class: 'btn', disabled: true, onclick: () => select(this.nextCandidate(current && this.ctx.composedParent(current))) }, 'Select bigger area');
      const hideBtn = h('button', {
        class: 'btn primary',
        disabled: true,
        onclick: async () => {
          const el = current;
          select(null);
          await this.hide(el);
          msg.textContent = 'Hidden. Tap something else, or Done.';
        }
      }, 'Hide');
      const sheet = h('div', { class: 'pick-sheet', role: 'dialog', 'aria-label': 'Hide things on this page' },
        msg,
        h('div', { class: 'row' }, biggerBtn, hideBtn, h('span', { style: { flex: 1 } }), h('button', { class: 'btn', onclick: () => this.stopPicking() }, 'Done')));
      root.append(box, sheet);

      const draw = () => {
        if (!current || !current.isConnected) {
          box.style.display = 'none';
          return;
        }
        const r = current.getBoundingClientRect();
        Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      };
      const select = (el) => {
        current = el;
        hideBtn.disabled = !el;
        biggerBtn.disabled = !el || !this.nextCandidate(this.ctx.composedParent(el));
        if (el) {
          const label = labelOf(el);
          const similar = this.matchesOf({ sig: signature(el), label }).length;
          msg.textContent = `${label ? `Hide "${label}"` : 'Hide this'}${similar > 1 ? ` (and ${similar - 1} like it)` : ''}?`;
        } else {
          msg.textContent = 'Tap anything on the page you want to hide.';
        }
        draw();
      };

      const ours = (e) => e.composedPath().includes(root.host);
      // Keep TSS from reacting while picking. Touch events are only stopped,
      // not cancelled, so the page can still be scrolled to find things.
      const stop = (e) => {
        if (ours(e)) return;
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      const cancel = (e) => {
        if (ours(e)) return;
        stop(e);
        e.preventDefault();
      };
      const onUp = (e) => {
        if (ours(e) || e.button > 0) return;
        cancel(e);
        const target = e.composedPath()[0];
        const el = target instanceof Element ? target : target.parentElement;
        if (el) select(this.nextCandidate(el));
      };
      const stopOnly = ['pointerdown', 'touchstart', 'touchmove', 'touchend', 'mousedown', 'mouseup'];
      stopOnly.forEach((t) => window.addEventListener(t, stop, { capture: true, passive: true }));
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('click', cancel, true);
      window.addEventListener('scroll', draw, true);
      window.addEventListener('resize', draw);
      document.documentElement.classList.add('tssp-picking');

      this.stopPicking = () => {
        stopOnly.forEach((t) => window.removeEventListener(t, stop, { capture: true }));
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('click', cancel, true);
        window.removeEventListener('scroll', draw, true);
        window.removeEventListener('resize', draw);
        document.documentElement.classList.remove('tssp-picking');
        box.remove();
        sheet.remove();
        this.stopPicking = null;
      };
    },

    // ---------- Restore list ----------

    openHiddenList() {
      this.ctx.openPanel({
        id: 'hidden',
        title: 'Hidden items',
        width: 480,
        render: (body, panel) => {
          const { h } = this.ctx;
          const restore = async (keep) => {
            this.items = keep;
            await this.ctx.store.set(KEY, keep);
            this.apply(true);
            panel.rerender();
          };
          body.append(...[
            this.items.length
              ? h('div', { class: 'course-list' }, this.items.map((it) => h('div', { class: 'course' },
                h('div', { class: 'grow' }, h('div', { class: 'code' }, it.label || 'Untitled element'), h('div', { class: 'muted' }, it.sig)),
                h('button', { class: 'btn small', onclick: () => restore(this.items.filter((x) => x.id !== it.id)) }, 'Show again'))))
              : h('div', { class: 'empty' }, 'Nothing is hidden. Use "Hide things on this page" from the TS+ menu.'),
            this.items.length ? h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn', onclick: () => restore([]) }, 'Show everything again')) : null
          ].filter(Boolean));
        }
      });
    }
  });

  globalThis.TSSPlusDeclutter = { labelOf, signature };
})();
