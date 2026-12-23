/*
 * The TS+ settings themselves, drawn the same way in the browser's TS+ popup,
 * the full settings page and TSS (Settings > TS+).
 */
(function (root) {
  const S = root.TSSPlusSettings;

  // Everything else in TS+ is always on.
  const ITEMS = [
    { key: 'theme', label: 'Theme', options: [
      ['default', 'Morning Horizon (UCSD)'], ['auto', 'Match my system'], ['sap_horizon', 'Light (SAP)'],
      ['sap_horizon_dark', 'Dark'], ['sap_horizon_hcb', 'High contrast (dark)'], ['sap_horizon_hcw', 'High contrast (light)']
    ] },
    { key: 'textScale', label: 'Text size', options: [[90, '90%'], [100, '100%'], [112, '112%'], [125, '125%'], [140, '140%']] },
    { key: 'mainCampusMode', label: 'Main campus mode', help: 'Hides the Extended Studies (DES) and UCSD Alumni cards. Turn off if you take DES courses.' },
    { key: 'passEnroll', label: 'Enroll from the home page', help: 'Star classes on their enrollment page. When your pass opens, the home page lists them, each with an Enroll button that presses TSS\'s own Enroll / Save for you.' },
    { key: 'keepAlive', label: 'Keep me signed in', help: 'Keeps TSS from signing you out for being idle while it is open.' },
    { key: 'bookingReminders', label: 'Enrollment window reminders', help: 'A notification 15 minutes and 1 minute before each window you add below.', notify: true }
  ];

  const css = `
.set h2 { font-size: 11px; text-transform: uppercase; letter-spacing: .07em; color: var(--fg-2); margin: 6px 0 8px; }
.set .group { padding: 10px 14px 4px; border-bottom: 1px solid var(--line); }
.set .group:last-of-type { border-bottom: 0; }
.set .opt { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0; }
.set .opt .txt { flex: 1; }
.set .opt .txt small { display: block; color: var(--fg-2); font-size: 11.5px; }
.set .hint { color: var(--fg-2); font-size: 11.5px; margin: 0 0 8px; }
.set .next { margin: 10px 14px 0; padding: 10px 12px; border-radius: 10px; background: var(--bg-2); border-left: 4px solid var(--gold); }
.set .next b { font-size: 15px; }
.set select, .set input[type=text], .set input[type=datetime-local] {
  font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 7px; padding: 4px 6px;
}
.set .switch { position: relative; width: 36px; height: 20px; flex: none; }
.set .switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.set .switch span { position: absolute; inset: 0; background: #c3cad6; border-radius: 999px; transition: .15s; cursor: pointer; }
.set .switch span::before { content: ""; position: absolute; width: 16px; height: 16px; left: 2px; top: 2px; background: #fff; border-radius: 50%; transition: .15s; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
.set .switch input:checked + span { background: var(--blue); }
.set .switch input:checked + span::before { transform: translateX(16px); }
.set .switch input:focus-visible + span { outline: 2px solid var(--gold); outline-offset: 2px; }
.set .reminders { list-style: none; padding: 0; margin: 0 0 8px; }
.set .reminders li { display: flex; align-items: center; gap: 8px; padding: 6px 8px; background: var(--bg-2); border-radius: 8px; margin-bottom: 6px; }
.set .reminders li .grow { flex: 1; }
.set .reminders li small { color: var(--fg-2); display: block; }
.set .reminders button, .set .add-row button { font: inherit; border: 1px solid var(--line); background: var(--bg); color: inherit; border-radius: 7px; padding: 4px 10px; cursor: pointer; }
.set .add-row { display: flex; gap: 6px; padding-bottom: 10px; }
.set .add-row input[type=text] { flex: 1; min-width: 0; }
.set .add-row button { background: var(--blue); color: #fff; border-color: var(--blue); }
.set [hidden] { display: none !important; }
@media (max-width: 520px) {
  .set .opt { padding: 9px 0; }
  .set .switch { width: 44px; height: 26px; }
  .set .switch span::before { width: 22px; height: 22px; }
  .set .switch input:checked + span::before { transform: translateX(18px); }
  .set select, .set input[type=text], .set input[type=datetime-local] { padding: 8px; font-size: 16px; }
  .set .add-row { flex-wrap: wrap; }
  .set .add-row input[type=text] { flex: 1 0 100%; }
  .set .add-row input[type=datetime-local] { flex: 1; min-width: 0; }
}`;

  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && typeof v !== 'string') e[k] = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids.filter((k) => k != null));
    return e;
  }

  const fmtWhen = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function fmtLeft(ms) {
    const m = Math.round(ms / 60000);
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m % 60} min`;
  }

  const toggle = (attrs) => el('label', { class: 'switch' }, el('input', { type: 'checkbox', ...attrs }), el('span'));
  const option = (label, help, control) => el('div', { class: 'opt' }, el('div', { class: 'txt' }, label, help ? el('small', {}, help) : null), control);

  /**
   * Fills `host` with the settings. canNotify: the browser has notifications
   * (Firefox for Android does not). draft: nothing is saved until commit(), for
   * TSS's Settings with its own Save and Cancel. Returns { stop, commit, revert }.
   */
  async function mount(host, { canNotify, draft = false }) {
    let changes = {}; // not saved yet
    let collectOn = null;
    let settings = await S.load();
    host.classList.add('set');

    const next = el('section', { class: 'next', id: 'next-window' });
    const choices = el('section', { class: 'group', id: 'choices' });
    const list = el('ul', { class: 'reminders', id: 'reminders' });
    const label = el('input', { type: 'text', id: 'rem-label', placeholder: 'First pass', 'aria-label': 'Label' });
    const at = el('input', { type: 'datetime-local', id: 'rem-at', required: true, 'aria-label': 'Date and time' });
    const windows = el('section', { class: 'group', id: 'reminder-group' },
      el('h2', {}, 'Your enrollment windows'),
      el('p', { class: 'hint' }, 'Find your times under "My Appointment Times" in TSS.'),
      list,
      el('form', { class: 'add-row', id: 'add-reminder', onsubmit: (e) => {
        e.preventDefault();
        if (!at.value) return;
        save({ reminders: [...(settings.reminders || []), { id: Math.random().toString(36).slice(2, 10), label: label.value.trim(), at: new Date(at.value).toISOString() }] });
        e.target.reset();
      } }, label, at, el('button', { type: 'submit' }, 'Add')));

    async function save(patch) {
      if (draft) {
        Object.assign(changes, patch);
        settings = { ...settings, ...patch };
      } else {
        settings = await S.save(patch);
      }
      draw();
    }

    function draw() {
      const reminders = canNotify && settings.bookingReminders;
      choices.replaceChildren(...ITEMS.filter((it) => !it.notify || canNotify).map((it) => option(it.label, it.help, it.options
        ? el('select', { 'aria-label': it.label, onchange: (e) => save({ [it.key]: isNaN(e.target.value) ? e.target.value : Number(e.target.value) }) },
          ...it.options.map(([v, l]) => el('option', { value: String(v), selected: String(settings[it.key]) === String(v) }, l)))
        : toggle({ checked: !!settings[it.key], 'aria-label': it.label, onchange: (e) => save({ [it.key]: e.target.checked }) }))));

      const sorted = [...(settings.reminders || [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      list.replaceChildren(...sorted.map((r) => el('li', {},
        el('div', { class: 'grow' }, r.label || 'Enrollment window', el('small', {}, fmtWhen(r.at), Date.parse(r.at) < Date.now() ? ' (past)' : '')),
        el('button', { type: 'button', 'aria-label': 'Remove', onclick: () => save({ reminders: settings.reminders.filter((x) => x.id !== r.id) }) }, '×'))));
      windows.hidden = !reminders;
      const soon = sorted.find((r) => Date.parse(r.at) > Date.now());
      next.hidden = !reminders || !soon;
      if (soon) next.replaceChildren(el('div', {}, 'Next: ', el('b', {}, soon.label || 'Enrollment window'), ` in ${fmtLeft(Date.parse(soon.at) - Date.now())}`), el('small', {}, fmtWhen(soon.at)));
    }

    // Collect mode, for testing (removed before 1.0). TSS pages follow the saved state: a pill
    // appears at the top of the page, and tapping it saves, shares or stops.
    const readCollect = async () => (await chrome.storage.local.get('collect')).collect || { entries: [] };
    const collect = el('input', { type: 'checkbox', id: 'collect', 'aria-label': 'Collect pages', onchange: () => {
      if (draft) collectOn = collect.checked;
      else setCollect(collect.checked);
    } });
    const setCollect = async (on) => {
      await chrome.storage.local.set({ collect: { entries: [], ...(await readCollect()), on, ...(on ? { startedAt: Date.now(), full: false } : {}) } });
    };
    const collectHelp = el('small', { id: 'collect-help' });
    const testing = el('section', { class: 'group', id: 'testing' }, el('h2', {}, 'Testing'),
      el('div', { class: 'opt' }, el('div', { class: 'txt' }, 'Collect pages', collectHelp), el('label', { class: 'switch' }, collect, el('span'))));
    async function drawCollect() {
      const st = await readCollect();
      const n = (st.entries || []).length;
      collect.checked = Boolean(st.on);
      collectHelp.textContent = st.on
        ? `On, ${n} saved. In TSS, tap the "Collecting" pill at the top to share or stop.`
        : `Saves the TSS pages you open, to report a problem.${n ? ` ${n} still saved: turn it on to share them.` : ''}`;
    }

    const onStorage = (what, area) => {
      if (area === 'local' && what.collect && collectOn === null) drawCollect();
      // Changed somewhere else (another tab, the popup).
      if (area === 'sync' && what[S.STORAGE_KEY]) {
        const now = S.merge(what[S.STORAGE_KEY].newValue);
        if (JSON.stringify({ ...now, ...changes }) === JSON.stringify(settings)) return;
        settings = { ...now, ...changes };
        draw();
      }
    };
    chrome.storage.onChanged.addListener(onStorage);
    draw();
    await drawCollect();
    host.replaceChildren(el('style', {}, css), next, choices, windows, testing);
    return {
      stop: () => chrome.storage.onChanged.removeListener(onStorage),
      async commit() {
        const [patch, on] = [changes, collectOn];
        changes = {};
        collectOn = null;
        if (Object.keys(patch).length) settings = await S.save(patch);
        if (on !== null) await setCollect(on);
      },
      async revert() {
        changes = {};
        collectOn = null;
        settings = await S.load();
        draw();
        await drawCollect();
      }
    };
  }

  root.TSSPlusSettingsUI = { mount };
})(typeof globalThis !== 'undefined' ? globalThis : self);
