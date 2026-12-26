// While collecting is on: saves each TSS page once it has loaded and stopped changing, in one of two ways:
//   'pages'   the real page (freeze.js), for which TS+ has to be off: it changes the page
//   'record'  an outline, beside the recording of what you do (recorder.js)
// A pill shows it is on; tapping it saves the view as it is, stops, or gives the file. It only looks: it presses nothing.
(function () {
  const S = globalThis.TSSCollected;
  const { h } = S;
  const BUSY = '.sapUiLocalBusyIndicator, .sapMBusyDialog, .sapMBusyIndicator, .sapUshellLoadingDialog, .sapUiBLy.sapUiBLyBusy';
  const QUIET_MS = 2000; // still this long before it is saved
  const BUSY_MAX_MS = 6000; // some pages keep a loading indicator up for good
  const MIN_GAP_MS = 10000; // one automatic save of a page this often
  const AUTO_OFF_MS = 3 * 3600e3; // never left on by accident
  // The pages worth having, for the list in the menu.
  const WANTED = [['Home', /#YStudent-Overview/], ['Schedule of Classes, after a search', /#YSchedule-view&\/$|#YSchedule-view$/], ['A course there', /CON_MODULE\(/], ['Its enrollment page', /EventPackage/], ['My Courses', /MyModules/], ['My Timetable', /ZTimetable/],
    ['My Academic History', /myAcademicHistory/], ['My Holds', /myHolds/], ['My Appointment Times', /apptTimes/], ['TEA requests', /YTEA/]];
  const css = `
    .pill.rec { top: auto; bottom: 14px; left: 12px; transform: none; padding: 5px 11px; font-size: 12px; opacity: .85; }
    .pill.warn { background: #8a1f11; }
    .list { margin: 0 0 10px; padding: 0; list-style: none; font-size: 13px; columns: 2; } .list .no { color: #5a6478; }
    * { box-sizing: border-box; }
    .pill, .menu { position: fixed; left: 50%; transform: translateX(-50%); pointer-events: auto; font: 14px/1.45 system-ui, sans-serif; }
    .pill { top: 60px; padding: 7px 14px; border-radius: 999px; border: 1px solid #ffcd00; background: #182b49; color: #fff; cursor: pointer; white-space: nowrap; max-width: 90vw; overflow: hidden; text-overflow: ellipsis; }
    .menu { top: 104px; width: min(380px, 94vw); padding: 14px; border-radius: 12px; background: #fff; color: #1d2433; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
    .menu p { margin: 0 0 8px; } .row { display: flex; flex-wrap: wrap; gap: 8px; }
    button { font: inherit; } .menu button { padding: 9px 12px; border: 1px solid #c3cad6; border-radius: 8px; background: #fff; color: inherit; cursor: pointer; }
    .menu button.main { background: #182b49; border-color: #182b49; color: #fff; } .quiet { color: #5a6478; font-size: 13px; }`;

  let st = S.EMPTY;
  let host = null;
  let pill = null;
  let menu = null;
  let note = '';
  let noteTimer = 0;
  let shots = 'unsupported';
  let shotError = '';
  let changed = Date.now();
  let dirty = true;
  let busySince = 0;
  let saving = false;
  const savedAt = {};
  const visible = (el) => { const r = el.getBoundingClientRect(); const c = getComputedStyle(el); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && Number(c.opacity) > 0.05; };
  const touch = () => { changed = Date.now(); dirty = true; };
  /** The panel TS+ has open over the page, if any: a view of its own. */
  const tsPanel = () => document.getElementById('tssplus-root')?.shadowRoot?.querySelector('.panel') || null;
  const tsOn = () => Boolean(document.getElementById('tssplus-root')) || /\btssp-/.test(document.documentElement.className);
  const recording = () => st.mode === 'record';
  /** Real pages are only worth having as TSS made them. */
  const inTheWay = () => !recording() && tsOn();
  const route = () => globalThis.TSSSnapshot.routeKey(location.href) + (tsPanel() ? ` [TS+ ${tsPanel().getAttribute('data-panel')}]` : '');

  function draw() {
    if (!document.body) return;
    if (!host) {
      host = h('div', { id: 'tsscol-root', style: 'position:fixed;inset:0 auto auto 0;width:0;height:0;z-index:2147483001' });
      host.attachShadow({ mode: 'open' }).append(h('style', {}, css));
      document.body.append(host);
    }
    if (st.on && !pill) host.shadowRoot.append(pill = h('button', { class: 'pill', onclick: () => (menu ? close() : open()) }));
    if (!st.on && pill) { pill.remove(); pill = null; }
    if (!pill) return;
    const warn = inTheWay();
    const label = warn ? 'Turn TS+ off, then reload this page' : (!recording() && note) || (st.full ? 'Collector is full: tap to share'
      : recording() ? `\u25cf Recording \u00b7 ${st.pics.length} pictures` : `Saving real pages \u00b7 ${st.entries.length} saved`);
    if (pill.textContent !== label) pill.textContent = label;
    pill.className = `pill${recording() ? ' rec' : ''}${warn ? ' warn' : ''}`;
  }
  function flash(text) {
    note = text;
    draw();
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { note = ''; draw(); }, 1600);
  }
  function close() {
    if (menu) menu.remove();
    menu = null;
  }
  async function open() {
    await askShots();
    close();
    menu = h('div', { class: 'menu', role: 'dialog', 'aria-label': 'TSS Collector' },
      h('p', {}, inTheWay() ? 'TS+ is on, and it changes the page. Turn it off in your browser\'s extensions, then reload this page.'
        : recording() ? 'Use TSS as you normally would. What you type is not written down, but pictures can show it.' : 'Open each page once. It is saved when it has loaded. Do not press Enroll, Drop or Save.'),
      recording() ? null : h('ul', { class: 'list' }, WANTED.map(([what, re]) => { const have = st.entries.some((e) => e.real && re.test(e.route)); return h('li', { class: have ? '' : 'no' }, `${have ? '\u2713' : '\u25cb'} ${what}`); })),
      h('div', { class: 'row' },
        h('button', { onclick: () => { close(); setTimeout(() => save(true), 250); } }, 'Save this view now'),
        h('button', { class: 'main', onclick: async () => { await globalThis.TSSRecorder.stop(); await S.change({ on: false }); S.offer(menu).then(() => menu && menu.append(h('button', { onclick: close }, 'Close'))); } }, 'Finish and get the file'),
        h('button', { onclick: () => { close(); S.change({ on: false }); } }, 'Stop'),
        h('button', { onclick: close }, 'Close')),
      shots === 'needs-permission' ? h('p', { class: 'quiet', style: 'margin-top:10px' }, 'Pictures are off. ', h('button', { onclick: () => { close(); chrome.runtime.sendMessage({ type: 'open-page' }); } }, 'Allow pictures'))
        : h('p', { class: 'quiet', style: 'margin-top:10px' }, shots === 'on' ? `Pictures are on.${shotError ? ` The last one failed: ${shotError}` : ''}` : 'This browser cannot take pictures; text is saved.'));
    host.shadowRoot.append(menu);
  }

  async function askShots() {
    shots = await chrome.runtime.sendMessage({ type: 'status' }).catch(() => 'unsupported') || 'unsupported';
  }

  /** The screen, without the collector on it, shrunk to what is needed to read it. */
  async function picture() {
    const frame = () => new Promise((r) => { requestAnimationFrame(() => r()); });
    host.style.visibility = 'hidden';
    let got;
    try {
      await frame();
      await frame();
      got = await chrome.runtime.sendMessage({ type: 'capture' });
    } finally {
      host.style.visibility = '';
    }
    shotError = got && got.data ? '' : (got && got.error) || 'no picture';
    if (shotError) return null;
    const img = new Image();
    img.src = got.data;
    await img.decode();
    // Firefox for Android includes the strip behind its toolbar; keep only the page.
    const srcH = Math.min(img.naturalHeight, Math.round(img.naturalWidth * innerHeight / innerWidth));
    const scale = Math.min(1, (innerWidth > 640 ? 1280 : 540) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(srcH * scale);
    c.getContext('2d').drawImage(img, 0, 0, img.naturalWidth, srcH, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/jpeg', 0.6), w: c.width, h: c.height };
  }

  const pack = (text) => chrome.runtime.sendMessage({ type: 'pack', text });
  /** The page itself, its data for TS+ and the files it needs, packed. */
  async function realPage() {
    const { html, data } = globalThis.TSSFreeze.take();
    const files = await globalThis.TSSFreeze.files(new Set(Object.keys(st.files)));
    for (const f of files) f.pack = await pack(f.text);
    return { html: await pack(html), data: await pack(JSON.stringify(data)), files: files.filter((f) => f.pack).map(({ url, type, pack: p }) => ({ url, type, pack: p })) };
  }

  async function save(own) {
    if (saving || inTheWay()) return;
    saving = true;
    dirty = false;
    const at = route();
    savedAt[at] = Date.now();
    try {
      const text = globalThis.TSSSnapshot.build(tsPanel());
      const shot = shots === 'on' && !recording() ? /* a recording has its own */ await picture().catch((e) => { shotError = String(e && e.message); return null; }) : null;
      const real = recording() ? {} : await realPage();
      const done = await S.add({ route: at, title: document.title.trim(), text, shot, own, ...real });
      if (done === 'saved' || done === 'updated') flash(`${done === 'saved' ? 'Saved' : 'Updated'}: ${document.title.trim() || at.replace(/^.*#/, '#')}`);
    } catch (e) {
      console.warn('[TSS Collector] could not save this page', e);
      flash('Could not save this page');
    } finally {
      saving = false;
    }
  }

  function tick() {
    if (!st.on || saving || document.hidden || !document.body || menu) return;
    if (inTheWay()) return void draw();
    if (Date.now() - st.startedAt > AUTO_OFF_MS) return void S.change({ on: false });
    if (!dirty || Date.now() - changed < QUIET_MS) return;
    if ([...document.querySelectorAll(BUSY)].some(visible)) {
      busySince = busySince || Date.now();
      if (Date.now() - busySince < BUSY_MAX_MS) return;
    } else busySince = 0;
    if (Date.now() - (savedAt[route()] || 0) >= MIN_GAP_MS) save(false);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[S.KEY]) return;
    const was = st.on && st.mode;
    st = { ...S.EMPTY, ...changes[S.KEY].newValue };
    follow();
    if (st.on && was !== st.mode) {
      for (const k of Object.keys(savedAt)) delete savedAt[k]; // this page counts too
      touch();
    }
    draw();
  });
  new MutationObserver((list) => { if (list.some((m) => m.target !== host)) touch(); }).observe(document, { childList: true, subtree: true, characterData: true });
  addEventListener('hashchange', touch);
  document.addEventListener('visibilitychange', () => !document.hidden && askShots());
  document.addEventListener('DOMContentLoaded', draw);
  askShots();
  setInterval(tick, 1000);
  const follow = () => (st.on && recording() ? globalThis.TSSRecorder.start() : globalThis.TSSRecorder.stop());
  S.state().then((s) => { st = s; follow(); draw(); });
})();
