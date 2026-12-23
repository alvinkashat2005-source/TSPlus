/*
 * Session helpers:
 *  - keep-alive: quietly touches TSS every few minutes so it does not time out
 *  - recovery: when a "session expired" dialog appears, offers a one-click
 *    sign-in that brings you back to the page you were on
 */
(function () {
  const LAST_KEY = 'lastLocation';
  const RESUME_KEY = 'resumeAfterLogin';
  const EXPIRED_RE = /session (has )?(expired|timed out|timeout)|timed? ?out due to inactivity|session timeout|log ?on again|sign in again|log in again|re-?authenticate/i;
  const EDITING_RE = /editing session/i; // SAP's note about an edit that was open too long; you are still signed in
  const HOME_HASHES = new Set(['', '#', '#Shell-home', '#Shell-home?']);
  const TITLE_MS = 2500; // TSS changes the page's title this long after its address, at most

  function isHome() {
    return location.hostname === 'sis.ucsd.edu' || HOME_HASHES.has(location.hash);
  }

  /** Any home page: SAP's start page or the Student Overview. */
  function atHome() {
    return isHome() || /^#YStudent-Overview(?![\w-])/.test(location.hash);
  }

  function pageTitle() {
    const t = document.querySelector('.sapUshellAppTitle, .sapUshellHeadTitle, .sapFShellBarTitle, .sapMTitle');
    return (t && t.textContent.trim()) || document.title || 'your last page';
  }

  TSSPlus.register({
    name: 'keep-alive',
    setting: 'keepAlive',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      this.schedule();
    },
    schedule() {
      clearInterval(this.timer);
      this.timer = setInterval(() => this.ping(), 8 * 60 * 1000);
    },
    async ping() {
      if (location.hostname !== 'tss.ucsd.edu') return;
      // The Fiori launchpad also runs a client-side idle timer; a mousemove resets it.
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      try {
        const res = await fetch(location.origin + location.pathname, { credentials: 'include', cache: 'no-store' });
        const landedElsewhere = res.redirected && new URL(res.url).hostname !== location.hostname;
        if (landedElsewhere || res.status === 401) TSSPlus.ctx.features.session?.expired();
      } catch (_) {
        /* offline or nightly maintenance; try again next time */
      }
    },
    stop() {
      clearInterval(this.timer);
    }
  });

  TSSPlus.register({
    name: 'session',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.session = this;
      this.onHash = () => {
        const before = pageTitle();
        this.remember(''); // the address at once, in case the session ends right here
        clearTimeout(this.titleTimer);
        this.titleTimer = setTimeout(() => pageTitle() !== before && this.remember(), TITLE_MS);
      };
      window.addEventListener('hashchange', this.onHash);
      ctx.onReady(() => {
        setTimeout(() => this.remember(), 1500);
        this.offerResume();
      });
      this.unsub = ctx.onMutations(() => this.scanForExpiry());
    },
    remember(title = pageTitle()) {
      if (location.hostname !== 'tss.ucsd.edu' || atHome()) return;
      this.ctx.store.set(LAST_KEY, { href: location.href, title, at: Date.now() });
    },
    scanForExpiry() {
      if (this.warned) return;
      for (const d of document.querySelectorAll('.sapMDialog, [role=alertdialog], [role=dialog], .sapUshellSessionTimeout')) {
        if (d.closest('#tssplus-root')) continue;
        const said = d.textContent || '';
        if (EXPIRED_RE.test(said) && !EDITING_RE.test(said)) {
          this.expired();
          return;
        }
      }
    },
    expired() {
      if (this.warned) return;
      this.warned = true;
      this.ctx.toast('Your TSS session expired.', {
        timeout: 0,
        id: 'session',
        actions: [{
          label: 'Sign back in',
          primary: true,
          run: async () => {
            await this.ctx.store.set(RESUME_KEY, atHome() ? 0 : Date.now()); // signed out on the home page: that is where to be
            location.href = 'https://sis.ucsd.edu/';
          }
        }]
      });
    },
    async offerResume() {
      // main-world.js turns the front door (#Shell-home) into the Student Overview, and leaves a mark.
      if (!(isHome() || document.documentElement.hasAttribute('data-tssp-arrived')) || location.hostname !== 'tss.ucsd.edu') return;
      const last = await this.ctx.store.get(LAST_KEY, null);
      const resumeAt = await this.ctx.store.get(RESUME_KEY, 0);
      if (!last) return;
      const fresh = Date.now() - last.at < 30 * 60 * 1000;
      const afterTimeout = Date.now() - resumeAt < 15 * 60 * 1000;
      if (!fresh && !afterTimeout) return;
      if (afterTimeout) {
        // They asked to come back here, so go straight there.
        await this.ctx.store.set(RESUME_KEY, 0);
        location.href = last.href;
        return;
      }
      this.ctx.toast(`Pick up where you left off${last.title ? `: ${last.title}` : ''}`, {
        timeout: 9000,
        id: 'resume',
        actions: [{ label: 'Go back', primary: true, run: () => { location.href = last.href; } }]
      });
    },
    stop() {
      window.removeEventListener('hashchange', this.onHash);
      clearTimeout(this.titleTimer);
      this.unsub && this.unsub();
    }
  });
})();
