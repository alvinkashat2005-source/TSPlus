/*
 * Collect mode: while it is on, TS+ saves a snapshot with the real page text (see snapshot.js)
 * of every TSS page you open, then shares them all as one file. This makes
 * going through the whole site from a phone a single share instead of one
 * per page.
 *
 * - A page is saved once it has finished loading and stopped changing.
 * - A page can keep a few different states (empty, with search results,
 *   with a dialog open); see planCapture in shared/parse.js.
 * - With screenshots allowed (options page, #screenshots), each view also
 *   keeps a picture of the visible screen, shrunk to shotWidth(). TS+'s own
 *   buttons are hidden for the moment the picture is taken.
 * - TS+'s own panels (ratings details and so on) are saved too: while
 *   one is open its contents go into the view, it stays in the picture, and
 *   its header gets a camera button to save it on demand.
 * - Everything stays in this browser until you share it. A pill at the top
 *   of the page shows that collect mode is on, and it turns itself off after
 *   a few hours so it is never left running by accident.
 */
(function () {
  const KEY = 'collect';
  const TEXT_PREFIX = 'collect:';
  const SHOT_PREFIX = 'collect-shot:';
  // px; enough to read the text: about 60 KB each on a phone, 150 KB on a computer
  const shotWidth = () => (innerWidth > 640 ? 1280 : 540);
  const SHOT_QUALITY = 0.6;
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyDialog, .sapMBusyIndicator, .sapUshellLoadingDialog, .sapUiBusy, .sapUiBLy.sapUiBLyBusy';
  const QUIET_MS = 2000; // the page must be still this long before it is saved
  const BUSY_MAX_MS = 6000; // a page still showing a loading indicator after this long is saved anyway
  const MIN_GAP_MS = 10000; // at most one automatic save per page this often
  const MAX_BYTES = 9e6; // text and pictures; Chrome allows extensions 10 MB
  const AUTO_OFF_MS = 3 * 60 * 60 * 1000;
  const EMPTY = { on: false, startedAt: 0, entries: [] };
  const NOT_SAVED = new Set(['collect', 'snapshot']); // collect mode's own panels

  const P = () => globalThis.TSSPlusParse;
  const snap = () => globalThis.TSSPlusSnapshot;

  TSSPlus.register({
    name: 'collect',
    topOnly: true,
    start(ctx) {
      this.ctx = ctx;
      ctx.features.collect = this;
      this.state = EMPTY;
      this.lastChange = Date.now();
      this.dirty = true;
      this.lastAt = {};
      this.unsub = ctx.onMutations(() => this.touch());
      this.unsubPanel = ctx.onPanel((event, panel) => {
        if (NOT_SAVED.has(panel.id)) return;
        this.touch();
        if (event === 'open') this.decorate();
      });
      this.onHash = () => this.touch();
      window.addEventListener('hashchange', this.onHash);
      this.onStorage = (changes, area) => {
        if (area === 'local' && changes[KEY]) {
          const was = this.state.on;
          this.state = changes[KEY].newValue || EMPTY;
          if (this.state.on && !was) { // turned on in TS+'s settings: this page counts too
            this.lastAt = {};
            this.touch();
          }
          this.sync();
        }
      };
      chrome.storage.onChanged.addListener(this.onStorage);
      ctx.store.get(KEY, EMPTY).then((st) => {
        this.state = st;
        this.sync();
      });
      this.timer = setInterval(() => this.tick(), 1000);
      // Screenshots may have been allowed in another tab meanwhile.
      this.onVisible = () => !document.hidden && this.checkShots();
      document.addEventListener('visibilitychange', this.onVisible);
      this.checkShots();
    },
    stop() {
      this.unsub && this.unsub();
      this.unsubPanel && this.unsubPanel();
      clearInterval(this.timer);
      window.removeEventListener('hashchange', this.onHash);
      document.removeEventListener('visibilitychange', this.onVisible);
      chrome.storage.onChanged.removeListener(this.onStorage);
      this.ctx.ui().querySelector('.collect-pill')?.remove();
      delete this.ctx.features.collect;
    },

    /** 'on', 'needs-permission' or 'unsupported' (asked of the background page). */
    async checkShots() {
      try {
        this.shots = (await chrome.runtime.sendMessage({ type: 'shotStatus' })) || 'unsupported';
        this.shotsWhy = '';
      } catch (e) {
        this.shots = 'unsupported';
        this.shotsWhy = String((e && e.message) || e);
      }
      return this.shots;
    },

    /** The open TS+ panel that a saved view should include, or null. */
    subject() {
      const panel = this.ctx.currentPanel();
      return panel && !NOT_SAVED.has(panel.id) ? panel : null;
    },

    /** Route of the current view; a TS+ panel on top makes it a view of its own. */
    route() {
      const panel = this.subject();
      return P().routeKey(location.href) + (panel ? ` [TS+ ${panel.id}]` : '');
    },

    /** While collecting, the open TS+ panel gets a camera button that saves it. */
    decorate() {
      const panel = this.subject();
      const old = panel && panel.head.querySelector('.collect-save');
      if (!panel || Boolean(old) === Boolean(this.state.on)) return;
      if (old) return old.remove();
      const { h } = this.ctx;
      const btn = h('button', {
        class: 'icon-btn collect-save',
        title: 'Save this view (collect mode)',
        'aria-label': 'Save this view for collect mode',
        onclick: async () => {
          btn.disabled = true;
          const ok = await this.capture(this.route(), true);
          btn.disabled = false;
          this.ctx.toast(ok ? `Saved: ${panel.title}` : 'Could not save this view.', { id: 'collect-save', timeout: 2500 });
        }
      }, '📷');
      panel.head.insertBefore(btn, panel.head.lastElementChild);
    },

    /**
     * A picture of the visible screen without TS+'s own buttons, or null.
     * An open TS+ panel stays in the picture; only the buttons and pill go.
     */
    async screenshot() {
      const host = document.getElementById('tssplus-root');
      const keepPanel = Boolean(this.subject());
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      const hide = keepPanel ? this.ctx.h('style', {}, '.collect-pill, .collect-save, .toasts { visibility: hidden !important; }') : null;
      let res;
      try {
        if (hide) this.ctx.ui().append(hide);
        else if (host) host.style.setProperty('visibility', 'hidden', 'important');
        await frame();
        await frame();
        res = await chrome.runtime.sendMessage({ type: 'capture' });
      } catch (e) {
        res = { error: String(e) };
      } finally {
        if (hide) hide.remove();
        else if (host) host.style.removeProperty('visibility');
      }
      if (!res || !res.data) {
        this.shotError = (res && res.error) || 'no picture';
        if (/permission|<all_urls>|activeTab/i.test(this.shotError)) this.shots = 'needs-permission';
        return null;
      }
      this.shotError = '';
      const img = new Image();
      img.src = res.data;
      await img.decode();
      // Firefox for Android includes the strip behind its toolbar; keep only the page.
      const srcH = Math.min(img.naturalHeight, Math.round(img.naturalWidth * innerHeight / innerWidth));
      const scale = Math.min(1, shotWidth() / img.naturalWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(srcH * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, img.naturalWidth, srcH, 0, 0, canvas.width, canvas.height);
      return { data: canvas.toDataURL('image/jpeg', SHOT_QUALITY), w: canvas.width, h: canvas.height };
    },

    touch() {
      this.lastChange = Date.now();
      this.dirty = true;
    },

    get count() {
      return (this.state.entries || []).length;
    },

    async save(st) {
      this.state = st;
      await this.ctx.store.set(KEY, st);
      this.sync();
    },

    sync() {
      if (this.state.on && Date.now() - (this.state.startedAt || 0) > AUTO_OFF_MS) {
        this.save({ ...this.state, on: false });
        this.ctx.toast(`Collect mode turned itself off after 3 hours. ${this.count} views are saved; turn it on again in TS+'s settings to share them.`, { timeout: 0 });
        return;
      }
      this.renderPill();
      this.decorate();
    },

    renderPill() {
      const root = this.ctx.ui();
      let pill = root.querySelector('.collect-pill');
      if (!this.state.on) {
        pill && pill.remove();
        return;
      }
      if (!pill) {
        const { h } = this.ctx;
        pill = h('button', { class: 'collect-pill', 'aria-live': 'polite', onclick: () => this.open() },
          h('span', { class: 'dot', 'aria-hidden': 'true' }), h('span', { class: 'collect-text' }));
        root.append(pill);
      }
      if (!pill.classList.contains('flash')) pill.querySelector('.collect-text').textContent = `Collecting · ${this.count} saved`;
      this.placePill();
    },

    /** Sits just below TS+'s maintenance banner when that is showing. */
    placePill() {
      const root = this.ctx.ui();
      const pill = root.querySelector('.collect-pill');
      if (!pill) return;
      const banner = root.querySelector('.banner');
      const top = banner ? Math.round(banner.getBoundingClientRect().bottom + 8) : 60;
      if (pill.style.top !== top + 'px') pill.style.top = top + 'px';
    },

    flash(message) {
      const pill = this.ctx.ui().querySelector('.collect-pill');
      if (!pill) return;
      pill.classList.add('flash');
      pill.querySelector('.collect-text').textContent = message;
      clearTimeout(this.flashTimer);
      this.flashTimer = setTimeout(() => {
        pill.classList.remove('flash');
        this.renderPill();
      }, 1600);
    },

    isBusy() {
      for (const doc of this.ctx.allDocuments()) {
        for (const el of doc.querySelectorAll(BUSY)) if (this.ctx.isVisible(el)) return true;
      }
      return false;
    },

    tick() {
      if (this.state.on) this.placePill();
      if (!this.state.on || this.capturing || document.hidden || !document.body) return;
      if (location.hostname !== 'tss.ucsd.edu') return; // not the sign-in pages
      if (!this.dirty || Date.now() - this.lastChange < QUIET_MS) return;
      // Wait for TSS to finish loading, but not forever: some pages keep a loading indicator up for good.
      if (this.isBusy()) {
        if (!this.busySince) this.busySince = Date.now();
        if (Date.now() - this.busySince < BUSY_MAX_MS) return;
      } else {
        this.busySince = 0;
      }
      const route = this.route();
      if (Date.now() - (this.lastAt[route] || 0) < MIN_GAP_MS) return;
      this.capture(route);
    },

    /** Saves the current view. `manual` keeps it as its own entry instead of updating a similar one. */
    async capture(route = this.route(), manual = false) {
      this.capturing = true;
      this.dirty = false;
      this.lastAt[route] = Date.now();
      try {
        const text = snap().build(this.ctx, { raw: true });
        const lines = text.split('\n').length;
        const shot = this.shots === 'on' ? await this.screenshot().catch(() => null) : null;
        const size = text.length + (shot ? shot.data.length : 0);
        const panel = this.subject();
        const title = panel ? `TS+ ${panel.title}` : (/^Title: (.*)$/m.exec(text) || [])[1] || '';
        // Re-read in case another tab saved something meanwhile.
        const st = await this.ctx.store.get(KEY, EMPTY);
        if (!st.on) return false;
        const entries = st.entries || [];
        const plan = manual ? (entries.length >= 60 ? { action: 'full' } : { action: 'add' }) : P().planCapture(entries, route, lines);
        const replaced = plan.action === 'replace' ? entries.find((e) => e.id === plan.id) : null;
        const total = entries.reduce((n, e) => n + (e.bytes || 0), 0) - (replaced ? replaced.bytes : 0);
        if (plan.action === 'full' || total + size > MAX_BYTES) {
          if (!st.full) {
            await this.save({ ...st, full: true });
            this.ctx.toast('Collect mode is full. Share what you have, then clear it to keep going.', {
              timeout: 0, actions: [{ label: 'Share now', primary: true, run: () => this.finish() }]
            });
          }
          return false;
        }
        const id = replaced ? replaced.id : this.ctx.uid();
        const entry = { id, route, title, lines, bytes: size, time: Date.now(), shot: shot ? { w: shot.w, h: shot.h } : null };
        const next = replaced ? entries.map((e) => (e.id === id ? entry : e)) : [...entries, entry];
        await chrome.storage.local.set({ [TEXT_PREFIX + id]: text, ...(shot ? { [SHOT_PREFIX + id]: shot.data } : {}) });
        if (!shot && replaced && replaced.shot) await chrome.storage.local.remove(SHOT_PREFIX + id);
        await this.save({ ...st, entries: next });
        const name = title || route.replace(/^.*#/, '#');
        this.flash(replaced ? `Updated: ${name}` : `Saved: ${name}`);
        return true;
      } catch (e) {
        console.warn('[TS+] collect mode could not save this page', e);
        return false;
      } finally {
        this.capturing = false;
      }
    },

    async begin() {
      const st = await this.ctx.store.get(KEY, EMPTY);
      await this.save({ ...st, on: true, startedAt: Date.now(), full: false });
      this.lastAt = {};
      this.touch();
      this.ctx.toast('Collect mode is on. Open every TSS page you want improved, including tabs, search results and pop-ups. TS+ saves each one when it finishes loading.', { timeout: 9000 });
    },

    async end() {
      const st = await this.ctx.store.get(KEY, EMPTY);
      await this.save({ ...st, on: false });
    },

    async clear() {
      const st = await this.ctx.store.get(KEY, EMPTY);
      await chrome.storage.local.remove((st.entries || []).flatMap((e) => [TEXT_PREFIX + e.id, SHOT_PREFIX + e.id]));
      await this.save({ ...st, entries: [], full: false });
    },

    /** All saved views as one text file, oldest first. */
    async combined() {
      const st = await this.ctx.store.get(KEY, EMPTY);
      const entries = [...(st.entries || [])].sort((a, b) => a.time - b.time);
      const texts = await chrome.storage.local.get(entries.flatMap((e) => [TEXT_PREFIX + e.id, SHOT_PREFIX + e.id]));
      const shots = entries.filter((e) => texts[SHOT_PREFIX + e.id]).length;
      const pages = new Set(entries.map((e) => e.route)).size;
      const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      const out = [
        'TS+ collected page snapshots (real page text)',
        `TS+ ${chrome.runtime.getManifest().version}`,
        `Views: ${entries.length} from ${pages} pages` + (entries.length ? `, saved ${when(entries[0].time)} to ${when(entries[entries.length - 1].time)}` : ''),
        `Screenshots: ${shots} (at the end of the file, as JPEG data URLs)`,
        'Index:',
        ...entries.map((e, i) => `  ${i + 1}. ${e.route}${e.title ? `  "${e.title}"` : ''}  ${e.lines} lines`),
        ''
      ];
      entries.forEach((e, i) => {
        out.push(`===== View ${i + 1} of ${entries.length}: ${e.route} =====`, texts[TEXT_PREFIX + e.id] || '(missing)', '');
      });
      entries.forEach((e, i) => {
        const data = texts[SHOT_PREFIX + e.id];
        if (data) out.push(`===== Screenshot of view ${i + 1}: ${e.route} (${e.shot ? `${e.shot.w}x${e.shot.h}` : 'JPEG'}) =====`, data, '');
      });
      return { text: out.join('\n'), count: entries.length, pages, shots };
    },

    async finish() {
      await this.end();
      const { text, count, pages, shots } = await this.combined();
      const { h } = this.ctx;
      this.ctx.features.snapshot.offer({
        title: 'Share collected pages',
        name: `tssplus-collected-${snap().stamp()}.txt`,
        text,
        intro: `${count} ${count === 1 ? 'view' : 'views'} from ${pages} ${pages === 1 ? 'page' : 'pages'}` +
          (shots ? `, with ${shots} ${shots === 1 ? 'screenshot' : 'screenshots'}` : '') + ', in one file. ' +
          'It includes the text on those pages, so only share it with someone you trust.',
        extra: h('div', { class: 'row section' },
          h('button', { class: 'btn', onclick: async (e) => { await this.clear(); e.target.textContent = 'Cleared'; e.target.disabled = true; } }, 'Clear saved pages'))
      });
    },

    async open() {
      await this.checkShots();
      const { h } = this.ctx;
      this.ctx.openPanel({
        id: 'collect',
        title: 'Collect pages',
        width: 480,
        render: (body, panel) => {
          const on = this.state.on;
          const entries = [...(this.state.entries || [])].sort((a, b) => a.time - b.time);
          const routes = new Map();
          for (const e of entries) routes.set(e.route, (routes.get(e.route) || []).concat(e));
          const close = () => panel.close();
          const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
          body.append(...[
            h('p', {}, on
              ? 'Collect mode is on. Keep opening TSS pages: TS+ saves each one once it finishes loading. Open tabs, search results and pop-ups too, since each state can be saved.'
              : 'Collect mode saves a snapshot, including the page text, of every TSS page you open, so you can share the whole site at once instead of one page at a time. ' +
                'The file includes what the pages show (names, grades and so on), so only share it with someone you trust. Nothing leaves your phone until you share it.'),
            h('div', { class: 'row section' },
              on ? h('button', { class: 'btn primary', onclick: () => { close(); this.finish(); } }, `Finish and share (${entries.length})`)
                : h('button', { class: 'btn primary', onclick: () => { close(); this.begin(); } }, entries.length ? 'Keep collecting' : 'Start collecting'),
              on ? h('button', {
                class: 'btn',
                onclick: async () => {
                  close();
                  await new Promise((r) => setTimeout(r, 250));
                  if (!(await this.capture(undefined, true))) this.ctx.toast('Could not save this view.');
                }
              }, 'Save this view now') : null,
              !on && entries.length ? h('button', { class: 'btn', onclick: () => { close(); this.finish(); } }, `Share saved (${entries.length})`) : null,
              on ? h('button', { class: 'btn', onclick: () => { close(); this.end(); } }, 'Pause') : null,
              entries.length ? h('button', { class: 'btn', onclick: async () => { await this.clear(); close(); this.ctx.toast('Saved pages cleared.'); } }, 'Clear all') : null),
            h('div', { class: 'section shots-row' },
              this.shots === 'on'
                ? h('span', { class: 'muted' }, this.shotError ? `Screenshots: on, but the last one failed (${this.shotError}).` : 'Screenshots: on. Each saved view includes a picture of the screen.')
                : this.shots === 'needs-permission'
                  ? h('div', {},
                    h('div', { class: 'muted' }, 'Screenshots: off. Allowing them saves a picture of the screen with each view.'),
                    h('button', { class: 'btn', onclick: () => { close(); chrome.runtime.sendMessage({ type: 'openScreenshots' }); } }, 'Allow screenshots'))
                  : h('span', { class: 'muted' }, `Screenshots are not available in this browser${this.shotsWhy ? ` (${this.shotsWhy})` : ''}. Text is still saved.`)),
            entries.length
              ? h('div', { class: 'section' },
                h('div', { class: 'muted' }, `${plural(entries.length, 'view')} from ${plural(routes.size, 'page')}`),
                h('ul', { class: 'collect-list' }, [...routes.entries()].map(([route, list]) =>
                  h('li', {}, h('span', {}, list[list.length - 1].title || route.replace(/^.*#/, '#')),
                    h('span', { class: 'muted' }, list.length > 1 ? ` ${list.length} views` : '')))))
              : null].filter(Boolean));
        }
      });
    }
  });
})();
