/*
 * "Hide things on this page": tap any TSS card, banner, toolbar or floating
 * element to hide it for good. TS+ remembers it by its title and CSS
 * classes, so it stays hidden after reloads. Hidden items can be restored
 * from the TS+ menu.
 */
(function () {
  const KEY = 'hiddenItems';
  // Containers that make sense to hide as a unit.
  const CANDIDATES = [
    '.sapFCard', '.sapMPanel', '.sapUshellSection', '.sapUshellTile', '.sapMGT', '.sapFGridContainerItemWrapper',
    '.sapUxAPObjectPageSection', '.sapUxAPObjectPageSubSection', '.sapMMessageStrip', '.sapMObjectHeader', '.sapMIBar',
    '.sapMBar', '.sapMList', '.sapMListTbl', '.sapMFlexBox', '.sapUiVlt', '.sapMVBox', '.sapMHBox', '.sapMDialog',
    '.sapMPopover', 'section', 'header', 'footer', 'aside', 'nav', '[role=region]', '[role=group]', '[role=toolbar]',
    '[role=dialog]', '[role=complementary]', '[role=banner]', '[role=contentinfo]',
    // Single links and list rows, so one unwanted link can go without its whole section.
    '.sapMLIB', '[role=listitem]', 'li'
  ].join(', ');
  const ITEM_SEL = '.sapMLIB, [role=listitem], li, .sapMGT, [role=link], a, button';
  const TITLE_SEL = '.sapMTitle, .sapFCardTitle, .sapFCardHeaderText, .sapMPanelHdr, .sapUshellTileBaseTitle, .sapMGTHdrTxt, ' +
    '.sapUxAPObjectPageSectionTitle, .sapUshellSectionTitle, .sapMMsgStripMessage, [role=heading], h1, h2, h3, h4, h5, h6';
  // UI5 adds these while you interact; they must not be part of the remembered identity.
  const VOLATILE = /^(sapMFocus|sapMLIBFocus|sapUiFocus|sapMPressed|sapMBtnActive|sapMActive|sapUiAffordance|sapMHover|sapUiLocalBusy|tssp-)/;

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 80);

  function labelOf(el) {
    const aria = clean(el.getAttribute('aria-label'));
    if (aria.length > 1) return aria;
    const t = el.matches(TITLE_SEL) ? el : el.querySelector(TITLE_SEL);
    if (t) return clean(t.textContent);
    // List rows and links are named by their first real text ("Schedule of Classes"),
    // which skips arrow glyphs and counters that come after it.
    if (!el.matches(ITEM_SEL)) return '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (/[A-Za-z0-9]/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    });
    const n = walker.nextNode();
    return n ? clean(n.data) : '';
  }

  function classesOf(el) {
    return [...el.classList].filter((c) => !VOLATILE.test(c) && !/\d{3,}/.test(c)).sort();
  }

  /** A CSS selector for "elements like this one", or null if there is nothing stable to go on. */
  function signature(el) {
    const classes = classesOf(el);
    if (!classes.length) return null;
    return el.tagName.toLowerCase() + classes.map((c) => '.' + CSS.escape(c)).join('');
  }

  function isCandidate(el) {
    if (!el || el === document.body || el === document.documentElement || el.id === 'tssplus-root') return false;
    if (!signature(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 16) return false;
    if (el.matches(CANDIDATES)) return true;
    const pos = getComputedStyle(el).position;
    return pos === 'fixed' || pos === 'sticky'; // floating bars and buttons
  }

  function nextCandidate(from) {
    for (let el = from; el; el = el.parentElement) if (isCandidate(el)) return el;
    return null;
  }

  function matchesOf(item, doc = document) {
    let els;
    try {
      els = doc.querySelectorAll(item.sig);
    } catch (_) {
      return [];
    }
    return [...els].filter((el) => labelOf(el) === item.label);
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
      document.querySelectorAll('[data-tssp-hidden]').forEach((el) => el.removeAttribute('data-tssp-hidden'));
      delete this.ctx.features.declutter;
    },

    apply(reset) {
      if (reset) document.querySelectorAll('[data-tssp-hidden]').forEach((el) => el.removeAttribute('data-tssp-hidden'));
      for (const item of this.items) for (const el of matchesOf(item)) el.setAttribute('data-tssp-hidden', '');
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
      const biggerBtn = h('button', { class: 'btn', disabled: true, onclick: () => select(nextCandidate(current && current.parentElement)) }, 'Select bigger area');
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
        biggerBtn.disabled = !el || !nextCandidate(el.parentElement);
        if (el) {
          const label = labelOf(el);
          const similar = matchesOf({ sig: signature(el), label }).length;
          msg.textContent = `${label ? `Hide "${label}"` : 'Hide this'}${similar > 1 ? ` (and ${similar - 1} like it)` : ''}?`;
        } else {
          msg.textContent = 'Tap anything on the page you want to hide.';
        }
        draw();
      };

      const ours = (e) => e.composedPath().includes(root.host);
      const swallow = (e) => {
        if (ours(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      const onClick = (e) => {
        if (ours(e)) return;
        swallow(e);
        const target = e.composedPath()[0];
        select(nextCandidate(target instanceof Element ? target : target.parentElement));
      };
      const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'];
      types.forEach((t) => window.addEventListener(t, swallow, { capture: true, passive: false }));
      window.addEventListener('click', onClick, true);
      window.addEventListener('scroll', draw, true);
      window.addEventListener('resize', draw);
      document.documentElement.classList.add('tssp-picking');

      this.stopPicking = () => {
        types.forEach((t) => window.removeEventListener(t, swallow, { capture: true }));
        window.removeEventListener('click', onClick, true);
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
})();
