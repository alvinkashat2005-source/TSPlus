/* Warns before and during TSS's nightly downtime (11 p.m. to 7 a.m. Pacific). */
TSSPlus.register({
  name: 'maintenance',
  topOnly: true,
  start(ctx) {
    this.ctx = ctx;
    this.dismissed = sessionStorage.getItem('tssp-maint-dismissed');
    this.tick = () => this.render();
    ctx.onReady(this.tick);
    this.timer = setInterval(this.tick, 30 * 1000);
  },
  render() {
    const { h, parse } = this.ctx;
    const m = parse.maintenanceState(new Date());
    const root = this.ctx.ui();
    root.querySelector('.banner')?.remove();
    if (m.state === 'up' && this.dismissed) { // over: the next night says so again
      this.dismissed = null;
      sessionStorage.removeItem('tssp-maint-dismissed');
    }
    if (m.state === 'up' || this.dismissed === m.state) return;
    const hrs = Math.floor(m.minutesLeft / 60);
    const mins = m.minutesLeft % 60;
    const left = hrs ? `${hrs}h ${mins}m` : `${mins} min`;
    const text = m.state === 'down'
      ? `TSS nightly maintenance (11 p.m. to 7 a.m. PT). Pages may fail to load or save for about ${left}.`
      : `Heads up: TSS goes down for nightly maintenance in ${left}. Save your work.`;
    root.append(h('div', { class: `banner ${m.state}`, role: 'status' },
      h('span', {}, m.state === 'down' ? '🌙' : '⏳'),
      h('span', {}, text),
      h('button', {
        'aria-label': 'Dismiss',
        onclick: () => {
          this.dismissed = m.state;
          sessionStorage.setItem('tssp-maint-dismissed', m.state);
          this.render();
        }
      }, '×')));
  },
  stop() {
    clearInterval(this.timer);
    this.ctx.ui().querySelector('.banner')?.remove();
  }
});
