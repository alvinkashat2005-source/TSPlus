/*
 * TSS sometimes spins forever (students report endless "loading courses").
 * If a busy indicator stays up too long, offer a reload instead of waiting.
 */
TSSPlus.register({
  name: 'watchdog',
  setting: 'loadingWatchdog',
  topOnly: true,
  SELECTOR: '.sapUiLocalBusyIndicator, .sapMBusyDialog, .sapMBusyIndicator, .sapUshellLoadingDialog, .sapUiBusy, .sapUiBLy.sapUiBLyBusy',
  start(ctx) {
    this.ctx = ctx;
    this.busySince = 0;
    this.limit = 0;
    this.timer = setInterval(() => this.check(), 1000);
  },
  isBusy() {
    for (const doc of this.ctx.allDocuments()) {
      for (const el of doc.querySelectorAll(this.SELECTOR)) {
        if (this.ctx.isVisible(el)) return true;
      }
    }
    return false;
  },
  check() {
    if (document.hidden) return;
    if (!this.isBusy()) {
      this.busySince = 0;
      this.limit = 0;
      this.close && this.close();
      this.close = null;
      return;
    }
    const now = Date.now();
    if (!this.busySince) {
      this.busySince = now;
      this.limit = (Number(this.ctx.settings.watchdogSeconds) || 25) * 1000;
    }
    if (!this.close && now - this.busySince >= this.limit) {
      const secs = Math.round((now - this.busySince) / 1000);
      this.close = this.ctx.toast(`TSS has been loading for ${secs} seconds. It may be stuck.`, {
        timeout: 0,
        id: 'watchdog',
        actions: [
          { label: 'Reload page', primary: true, run: () => location.reload() },
          {
            label: 'Keep waiting',
            run: () => {
              this.limit *= 2;
              this.close = null;
            }
          }
        ]
      });
    }
  },
  stop() {
    clearInterval(this.timer);
    this.close && this.close();
  }
});
