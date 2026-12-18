/* Floating TS+ button with a small menu of tools. */
TSSPlus.register({
  name: 'launcher',
  setting: 'launcher',
  topOnly: true,
  start(ctx) {
    this.ctx = ctx;
    ctx.onReady(() => this.mount());
  },
  mount() {
    const { h } = this.ctx;
    const root = this.ctx.ui();
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    this.btn = h('button', { class: 'launcher', title: 'TS+ tools', 'aria-haspopup': 'menu', onclick: () => this.toggleMenu() }, 'TS+');
    root.append(this.btn);
    this.items = () => {
      const f = this.ctx.features;
      return [
        f.palette && { label: '🔎  Search everything', key: this.ctx.isTouch() ? null : mac ? '⌘K' : 'Ctrl+K', run: () => f.palette.open() },
        f.planner && { label: '🗓️  Weekly planner', run: () => f.planner.open() },
        f.gpa && { label: '🧮  GPA calculator', run: () => f.gpa.open() },
        { label: '⚙️  Settings', run: () => chrome.runtime.sendMessage({ type: 'openOptions' }) }
      ].filter(Boolean);
    };
    this.onDoc = (e) => {
      if (this.menu && !e.composedPath().includes(this.menu) && !e.composedPath().includes(this.btn)) this.closeMenu();
    };
    document.addEventListener('pointerdown', this.onDoc, true);
  },
  toggleMenu() {
    if (this.menu) return this.closeMenu();
    const { h } = this.ctx;
    this.menu = h('div', { class: 'launcher-menu', role: 'menu' },
      this.items().map((it) => h('button', { role: 'menuitem', onclick: () => { this.closeMenu(); it.run(); } },
        h('span', {}, it.label), it.key ? h('kbd', {}, it.key) : null)));
    this.ctx.ui().append(this.menu);
    this.menu.querySelector('button')?.focus();
  },
  closeMenu() {
    this.menu && this.menu.remove();
    this.menu = null;
  },
  stop() {
    this.closeMenu();
    this.btn && this.btn.remove();
    document.removeEventListener('pointerdown', this.onDoc, true);
  }
});
