/*
 * Floating TS+ button with a small menu of tools.
 * Drag it to either edge; it remembers where you left it. While you scroll
 * down it tucks itself into the edge so it does not cover the page.
 */
(function () {
  const POS_KEY = 'launcherPos';
  const MARGIN = 12;

  TSSPlus.register({
    name: 'launcher',
    setting: 'launcher',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.pos = { side: 'right', y: 0.86 };
      ctx.store.get(POS_KEY, null).then((p) => {
        if (p) this.pos = p;
        ctx.onReady(() => this.mount());
      });
    },

    size() {
      return this.btn ? this.btn.offsetWidth || 48 : 48;
    },

    place() {
      if (!this.btn) return;
      const size = this.size();
      const x = this.pos.side === 'left' ? MARGIN : innerWidth - size - MARGIN;
      // Stay above TSS's bottom bar where TS+ made the Enroll button big, so the button is never covered.
      const bar = document.querySelector('[data-tssp-enroll-bar]');
      const barTop = bar && bar.getClientRects().length ? bar.getBoundingClientRect().top : innerHeight;
      const floor = Math.min(innerHeight, barTop) - size - MARGIN;
      const y = Math.min(floor, Math.max(MARGIN, this.pos.y * innerHeight));
      Object.assign(this.btn.style, { left: `${x}px`, top: `${y}px` });
      this.btn.classList.toggle('left', this.pos.side === 'left');
    },

    mount() {
      if (!this.running || this.btn) return; // turned off before storage answered
      const { h } = this.ctx;
      const root = this.ctx.ui();
      this.btn = h('button', { class: 'launcher', title: 'TS+ tools (drag to move)', 'aria-haspopup': 'menu' }, 'TS+');
      root.append(this.btn);
      this.place();

      // Tap opens the menu; dragging moves the button.
      let start = null;
      let dragging = false;
      this.btn.addEventListener('pointerdown', (e) => {
        start = { x: e.clientX, y: e.clientY, left: this.btn.offsetLeft, top: this.btn.offsetTop };
        dragging = false;
        this.btn.setPointerCapture(e.pointerId);
      });
      this.btn.addEventListener('pointermove', (e) => {
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!dragging && Math.hypot(dx, dy) < 8) return;
        if (!dragging) {
          dragging = true;
          this.closeMenu();
          this.btn.classList.add('dragging');
        }
        this.btn.style.left = `${start.left + dx}px`;
        this.btn.style.top = `${start.top + dy}px`;
      });
      const end = (e) => {
        if (!start) return;
        if (dragging) {
          this.pos = {
            side: e.clientX < innerWidth / 2 ? 'left' : 'right',
            y: Math.min(0.95, Math.max(0.02, this.btn.offsetTop / innerHeight))
          };
          this.btn.classList.remove('dragging');
          this.place();
          this.ctx.store.set(POS_KEY, this.pos);
        } else if (e.type === 'pointerup') {
          this.toggleMenu();
        }
        start = null;
      };
      this.btn.addEventListener('pointerup', end);
      this.btn.addEventListener('pointercancel', end);
      // Keyboard (Enter / Space) produces a click with no pointer events.
      this.btn.addEventListener('click', (e) => {
        if (e.detail === 0) this.toggleMenu();
      });

      this.onResize = () => this.place();
      window.addEventListener('resize', this.onResize);
      this.unsubPage = this.ctx.onMutations(() => !this.btn.classList.contains('dragging') && this.place());

      // Tuck away while scrolling down, come back on scroll up or after a pause.
      const lastTop = new WeakMap();
      if (document.scrollingElement) lastTop.set(document.scrollingElement, document.scrollingElement.scrollTop);
      let idle = null;
      this.onScroll = (e) => {
        const t = e.target === document ? document.scrollingElement : e.target;
        if (!(t instanceof Element) || t.closest?.('#tssplus-root')) return;
        const prev = lastTop.get(t) ?? t.scrollTop;
        lastTop.set(t, t.scrollTop);
        const delta = t.scrollTop - prev;
        if (delta > 6 && !this.menu) this.btn.classList.add('tucked');
        else if (delta < -6) this.btn.classList.remove('tucked');
        clearTimeout(idle);
        idle = setTimeout(() => this.btn && this.btn.classList.remove('tucked'), 1800);
      };
      window.addEventListener('scroll', this.onScroll, { capture: true, passive: true });

      this.onDoc = (e) => {
        if (this.menu && !e.composedPath().includes(this.menu) && !e.composedPath().includes(this.btn)) this.closeMenu();
      };
      document.addEventListener('pointerdown', this.onDoc, true);
    },

    items() {
      const f = this.ctx.features;
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      const hidden = f.declutter ? f.declutter.count() : 0;
      return [
        f.palette && { label: '🔎  Search everything', key: this.ctx.isTouch() ? null : mac ? '⌘K' : 'Ctrl+K', run: () => f.palette.open() },
        f.planner && { label: '🗓️  Class planner', run: () => f.planner.open() },
        f.history && f.history.available && { label: '🎓  Transcript PDF', run: () => f.history.downloadPdf() },
        f.declutter && { label: '🧹  Hide things on this page', run: () => f.declutter.startPicking() },
        f.declutter && hidden && { label: `👁️  Hidden items (${hidden})`, run: () => f.declutter.openHiddenList() },
        f.snapshot && { label: '🩺  Report a layout problem', run: () => f.snapshot.save() },
        f.collect && { label: f.collect.state.on ? `📚  Collect mode (${f.collect.count} saved)` : '📚  Collect pages', run: () => f.collect.open() },
        { label: '⚙️  Settings', run: () => chrome.runtime.sendMessage({ type: 'openOptions' }) }
      ].filter(Boolean);
    },

    toggleMenu() {
      if (this.menu) return this.closeMenu();
      const { h } = this.ctx;
      this.btn.classList.remove('tucked');
      this.menu = h('div', { class: 'launcher-menu', role: 'menu' },
        this.items().map((it) => h('button', { role: 'menuitem', onclick: () => { this.closeMenu(); it.run(); } },
          h('span', {}, it.label), it.key ? h('kbd', {}, it.key) : null)));
      this.ctx.ui().append(this.menu);
      // Open toward the middle of the screen from wherever the button sits.
      const r = this.btn.getBoundingClientRect();
      const m = this.menu.style;
      if (this.pos.side === 'left') m.left = `${MARGIN}px`;
      else m.right = `${MARGIN}px`;
      if (r.top > innerHeight / 2) m.bottom = `${innerHeight - r.top + 8}px`;
      else m.top = `${r.bottom + 8}px`;
      this.menu.querySelector('button')?.focus();
    },

    closeMenu() {
      this.menu && this.menu.remove();
      this.menu = null;
    },

    stop() {
      this.closeMenu();
      this.btn && this.btn.remove();
      this.btn = null;
      window.removeEventListener('resize', this.onResize);
      this.unsubPage && this.unsubPage();
      window.removeEventListener('scroll', this.onScroll, { capture: true });
      document.removeEventListener('pointerdown', this.onDoc, true);
    }
  });
})();
