/*
 * Collect mode: while it is on, TS+ saves a masked snapshot (see snapshot.js)
 * of every TSS page you open, then shares them all as one file. This makes
 * going through the whole site from a phone a single share instead of one
 * per page.
 *
 * - A page is saved once it has finished loading and stopped changing.
 * - A page can keep a few different states (empty, with search results,
 *   with a dialog open); see planCapture in shared/parse.js.
 * - Everything stays in this browser until you share it. A pill at the top
 *   of the page shows that collect mode is on, and it turns itself off after
 *   a few hours so it is never left running by accident.
 */
(function () {
  const KEY = 'collect';
  const TEXT_PREFIX = 'collect:';
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyDialog, .sapMBusyIndicator, .sapUshellLoadingDialog, .sapUiBusy, .sapUiBLy.sapUiBLyBusy';
  const QUIET_MS = 2000; // the page must be still this long before it is saved
  const MIN_GAP_MS = 10000; // at most one automatic save per page this often
  const MAX_BYTES = 7.5e6; // stays well inside the browser's storage allowance
  const AUTO_OFF_MS = 3 * 60 * 60 * 1000;
  const EMPTY = { on: false, startedAt: 0, entries: [] };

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
      this.onHash = () => this.touch();
      window.addEventListener('hashchange', this.onHash);
      this.onStorage = (changes, area) => {
        if (area === 'local' && changes[KEY]) {
          this.state = changes[KEY].newValue || EMPTY;
          this.sync();
        }
      };
      chrome.storage.onChanged.addListener(this.onStorage);
      ctx.store.get(KEY, EMPTY).then((st) => {
        this.state = st;
        this.sync();
      });
      this.timer = setInterval(() => this.tick(), 1000);
    },
    stop() {
      this.unsub && this.unsub();
      clearInterval(this.timer);
      window.removeEventListener('hashchange', this.onHash);
      chrome.storage.onChanged.removeListener(this.onStorage);
      this.ctx.ui().querySelector('.collect-pill')?.remove();
      delete this.ctx.features.collect;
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
        this.ctx.toast(`Collect mode turned itself off after 3 hours. ${this.count} views are saved; open it from the TS+ menu to share them.`, { timeout: 0 });
        return;
      }
      this.renderPill();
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
      if (!this.dirty || Date.now() - this.lastChange < QUIET_MS || this.isBusy()) return;
      const route = P().routeKey(location.href);
      if (Date.now() - (this.lastAt[route] || 0) < MIN_GAP_MS) return;
      this.capture(route);
    },

    /** Saves the current view. `manual` keeps it as its own entry instead of updating a similar one. */
    async capture(route = P().routeKey(location.href), manual = false) {
      this.capturing = true;
      this.dirty = false;
      this.lastAt[route] = Date.now();
      try {
        const text = snap().build(this.ctx);
        const lines = text.split('\n').length;
        const title = (/^Title: (.*)$/m.exec(text) || [])[1] || '';
        // Re-read in case another tab saved something meanwhile.
        const st = await this.ctx.store.get(KEY, EMPTY);
        if (!st.on) return false;
        const entries = st.entries || [];
        const plan = manual ? (entries.length >= 60 ? { action: 'full' } : { action: 'add' }) : P().planCapture(entries, route, lines);
        const replaced = plan.action === 'replace' ? entries.find((e) => e.id === plan.id) : null;
        const total = entries.reduce((n, e) => n + (e.bytes || 0), 0) - (replaced ? replaced.bytes : 0);
        if (plan.action === 'full' || total + text.length > MAX_BYTES) {
          if (!st.full) {
            await this.save({ ...st, full: true });
            this.ctx.toast('Collect mode is full. Share what you have, then clear it to keep going.', {
              timeout: 0, actions: [{ label: 'Share now', primary: true, run: () => this.finish() }]
            });
          }
          return false;
        }
        const id = replaced ? replaced.id : this.ctx.uid();
        const entry = { id, route, title, lines, bytes: text.length, time: Date.now() };
        const next = replaced ? entries.map((e) => (e.id === id ? entry : e)) : [...entries, entry];
        await chrome.storage.local.set({ [TEXT_PREFIX + id]: text });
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
      await chrome.storage.local.remove((st.entries || []).map((e) => TEXT_PREFIX + e.id));
      await this.save({ ...st, entries: [], full: false });
    },

    /** All saved views as one text file, oldest first. */
    async combined() {
      const st = await this.ctx.store.get(KEY, EMPTY);
      const entries = [...(st.entries || [])].sort((a, b) => a.time - b.time);
      const texts = await chrome.storage.local.get(entries.map((e) => TEXT_PREFIX + e.id));
      const pages = new Set(entries.map((e) => e.route)).size;
      const when = (t) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      const out = [
        'TS+ collected page snapshots (text masked except interface labels)',
        `TS+ ${chrome.runtime.getManifest().version}`,
        `Views: ${entries.length} from ${pages} pages` + (entries.length ? `, saved ${when(entries[0].time)} to ${when(entries[entries.length - 1].time)}` : ''),
        'Index:',
        ...entries.map((e, i) => `  ${i + 1}. ${e.route}${e.title ? `  "${e.title}"` : ''}  ${e.lines} lines`),
        ''
      ];
      entries.forEach((e, i) => {
        out.push(`===== View ${i + 1} of ${entries.length}: ${e.route} =====`, texts[TEXT_PREFIX + e.id] || '(missing)', '');
      });
      return { text: out.join('\n'), count: entries.length, pages };
    },

    async finish() {
      await this.end();
      const { text, count, pages } = await this.combined();
      const { h } = this.ctx;
      this.ctx.features.snapshot.offer({
        title: 'Share collected pages',
        name: `tssplus-collected-${snap().stamp()}.txt`,
        text,
        intro: `${count} ${count === 1 ? 'view' : 'views'} from ${pages} ${pages === 1 ? 'page' : 'pages'}, in one file. Like a single snapshot, text is blanked out except short labels ` +
          'like section titles and buttons, so names, ID numbers, grades and form values are not included.',
        extra: h('div', { class: 'row section' },
          h('button', { class: 'btn', onclick: async (e) => { await this.clear(); e.target.textContent = 'Cleared'; e.target.disabled = true; } }, 'Clear saved pages'))
      });
    },

    open() {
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
              : 'Collect mode saves a masked snapshot of every TSS page you open, so you can share the whole site at once instead of one page at a time. ' +
                'Names, ID numbers, grades and form values are blanked out, and nothing leaves your phone until you share it.'),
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
