/*
 * Theme, density, text size and focus rings.
 * Real themes go through UI5's own theming engine (see main-world.js), so
 * dark and high contrast modes look native instead of being a CSS filter.
 */
TSSPlus.register({
  name: 'theme',
  start(ctx) {
    this.ctx = ctx;
    this.media = matchMedia('(prefers-color-scheme: dark)');
    this.onMedia = () => this.apply(ctx.settings);
    this.media.addEventListener('change', this.onMedia);
    this.apply(ctx.settings);
    this.watchKeys();
    ctx.onReady(() => this.apply(ctx.settings));
    // Compact density is TS+'s standard. UI5 re-renders containers with sapUiSizeCozy, so keep it applied.
    ctx.onMutations(() => {
      this.applyCompact();
      this.keepLogo();
    });
    // SAP's themes swap the UC San Diego logo for SAP's own. Remember the
    // logo from TSS's normal theme and put it back while dark mode is on.
    if (ctx.isTop) {
      ctx.store.get('brandLogo', '').then((url) => {
        this.brandLogo = url;
        this.keepLogo();
      });
      this.onBrand = (e) => this.rememberLogo(String(e.detail || ''));
      document.addEventListener('tssplus:brand-logo', this.onBrand);
      ctx.features.logo = () => this.keepLogo(); // header.js sees the bar drawn again first
    }
  },
  rememberLogo(url) {
    if (!/^https:\/\//.test(url) || url === this.brandLogo) return;
    this.brandLogo = url;
    this.ctx.store.set('brandLogo', url);
  },
  keepLogo() {
    const img = document.getElementById('shell-header-icon');
    if (!img || !this.ctx.isTop) return;
    // Any SAP theme picked in TS+ (dark, light, high contrast) loses the UCSD logo.
    const sapTheme = this.resolved && this.resolved !== 'default';
    if (!sapTheme) {
      if (img.src) this.rememberLogo(img.src);
    } else if (this.brandLogo && img.src !== this.brandLogo) {
      img.src = this.brandLogo;
    }
  },
  /** Remembers whether the keyboard is in use, so focus rings show for it and not when TSS moves focus by script. */
  watchKeys() {
    const html = document.documentElement;
    this.onKey = (e) => {
      if (/^(Tab|Arrow|Home$|End$|Page|F6$)/.test(e.key)) html.classList.add('tssp-keys');
    };
    this.onPress = () => html.classList.remove('tssp-keys');
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('pointerdown', this.onPress, true);
  },
  update(settings) {
    this.apply(settings);
  },
  resolveTheme(theme) {
    if (theme === 'auto') return this.media.matches ? 'sap_horizon_dark' : 'default';
    return theme;
  },
  apply(s) {
    const html = document.documentElement;
    const theme = this.resolveTheme(s.theme);
    this.resolved = theme;
    html.classList.add('tssp-focus');
    html.classList.add('tssp-triton');
    html.classList.toggle('tssp-saptheme', theme !== 'default'); // one of SAP's themes in place of TSS's own
    html.classList.toggle('tssp-dark', /dark|hcb/.test(theme));
    html.classList.toggle('tssp-contrast', /_hc[bw]$/.test(theme));
    html.classList.toggle('tssp-scaled', Number(s.textScale) !== 100);
    html.style.setProperty('--tssp-scale', String(Number(s.textScale) || 100));
    this.applyCompact();
    // Hand the UI5 theme to the page's own world.
    document.dispatchEvent(new CustomEvent('tssplus:theme', { detail: theme }));
    this.keepLogo();
  },
  applyCompact() {
    if (!document.body) return;
    document.body.classList.add('sapUiSizeCompact');
    document.querySelectorAll('.sapUiSizeCozy').forEach((el) => el.classList.replace('sapUiSizeCozy', 'sapUiSizeCompact'));
  },
  stop() {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('pointerdown', this.onPress, true);
    document.documentElement.classList.remove('tssp-keys');
  }
});
