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
    ctx.onReady(() => this.apply(ctx.settings));
    // UI5 re-renders containers with sapUiSizeCozy, so keep compact mode applied.
    ctx.onMutations(() => this.ctx.settings.compact && this.applyCompact(true));
  },
  update(settings) {
    this.apply(settings);
  },
  resolveTheme(theme) {
    if (theme === 'auto') return this.media.matches ? 'sap_horizon_dark' : 'sap_horizon';
    return theme;
  },
  apply(s) {
    const html = document.documentElement;
    const theme = this.resolveTheme(s.theme);
    html.classList.toggle('tssp-focus', !!s.focusRings);
    html.classList.toggle('tssp-triton', !!s.tritonColors);
    html.classList.toggle('tssp-invert', theme === 'invert');
    html.classList.toggle('tssp-dark', theme === 'invert' || /dark|hcb/.test(theme));
    html.classList.toggle('tssp-scaled', Number(s.textScale) !== 100);
    html.style.setProperty('--tssp-scale', String(Number(s.textScale) || 100));
    this.applyCompact(!!s.compact);
    // Hand the UI5 theme to the page's own world.
    const ui5Theme = theme === 'invert' ? 'default' : theme;
    document.dispatchEvent(new CustomEvent('tssplus:theme', { detail: ui5Theme }));
  },
  applyCompact(on) {
    const body = document.body;
    if (!body) return;
    if (on) {
      body.classList.add('sapUiSizeCompact');
      body.classList.remove('sapUiSizeCozy');
      document.querySelectorAll('.sapUiSizeCozy').forEach((el) => {
        el.classList.remove('sapUiSizeCozy');
        el.classList.add('sapUiSizeCompact');
        el.dataset.tsspWasCozy = '1';
      });
    } else if (body.classList.contains('sapUiSizeCompact') && this.compactApplied) {
      body.classList.remove('sapUiSizeCompact');
      body.classList.add('sapUiSizeCozy');
      document.querySelectorAll('[data-tssp-was-cozy]').forEach((el) => {
        el.classList.add('sapUiSizeCozy');
        el.classList.remove('sapUiSizeCompact');
        delete el.dataset.tsspWasCozy;
      });
    }
    this.compactApplied = on;
  },
  stop() {}
});
