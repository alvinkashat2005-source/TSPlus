// TS+ inside SAP's real launchpad (the developer sandbox on ui5.sap.com, the version TSS runs),
// with two made-up apps. Needs the internet, so it is not part of run.mjs.
// Usage: node tests/e2e/launchpad.mjs [screenshotDir]
import path from 'node:path';
import { launch, check, done, shots } from './common.mjs';

const UI5 = 'https://ui5.sap.com/1.120.30';
const app = (name, title) => ({ additionalInformation: `SAPUI5.Component=mock.${name}`, applicationType: 'URL', url: `https://tss.ucsd.edu/mock/${name}`, title });
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script>window['sap-ushell-config'] = { defaultRenderer: 'fiori2', renderers: { fiori2: { componentData: { config: { rootIntent: 'Shell-home', enableSearch: false, enableRecentActivity: true } } } },
  services: { // a student who picked UCSD Evening Horizon in TSS
    Container: { adapter: { config: { bootTheme: { theme: 'custom_evening', root: 'https://tss.ucsd.edu/themes' },
      ranges: { theme: { custom_horizon: { themeRoot: 'https://tss.ucsd.edu/themes' }, custom_evening: { themeRoot: 'https://tss.ucsd.edu/themes' } } } } } },
    UserInfo: { adapter: { config: { themes: [{ id: 'custom_evening', name: 'UCSD Evening Horizon' }, { id: 'custom_horizon', name: 'UCSD Morning Horizon' }] } } } },
  applications: ${JSON.stringify({ 'YStudent-Overview': app('over', 'Student Overview'), 'YStudent-myHolds': app('holds', 'My Holds'), 'YSchedule-view': app('soc', 'Schedule of Classes'), 'ZTimetable-display': app('time', 'My Timetable'), 'ZUSModule-display': app('enroll', 'My Courses') })} };</script>
<script src="${UI5}/test-resources/sap/ushell/bootstrap/sandbox.js"></script>
<script id="sap-ui-bootstrap" src="${UI5}/resources/sap-ui-core.js" data-sap-ui-theme="custom_evening" data-sap-ui-theme-roots='{"custom_evening":"https://tss.ucsd.edu/themes/UI5/"}' data-sap-ui-libs="sap.m,sap.ushell,sap.f" data-sap-ui-async="true" data-sap-ui-compatVersion="edge"></script>
<script>const t = setInterval(() => {
  if (!(window.sap && sap.ui && sap.ui.getCore && sap.ushell && sap.ushell.Container && sap.ui.getCore().isInitialized && sap.ui.getCore().isInitialized())) return;
  clearInterval(t);
  sap.ushell.Container.createRenderer(null, true).then((r) => r.placeAt('content'));
}, 100);</script></head><body class="sapUiBody" id="content"></body></html>`;
const component = (name, text) => `sap.ui.define(['sap/ui/core/UIComponent', 'sap/m/Page', 'sap/m/Text'], (U, P, T) => U.extend('mock.${name}.Component', {
  metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() { return new P(this.createId('page'), { title: '${text}', content: [new T({ text: '${text}' })] }); } }))`;

// Schedule of Classes: the app is up at once and makes its course page a moment later, behind loading bars. That page has
// a list inside a list, whose inner item has an id of its own. UI5 never destroys that item (its log says so: "The
// framework won't destroy the template ... duplicate IDs"), so once the app has been left, the page cannot be made
// again: "adding element with duplicate id", and the loading bars stay.
const schedule = `sap.ui.define(['sap/ui/core/UIComponent', 'sap/ui/core/mvc/XMLView', 'sap/ui/model/json/JSONModel', 'sap/m/Page', 'sap/m/Text'], (U, V, M, P, T) => U.extend('mock.soc.Component', {
  metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() {
    const page = new P(this.createId('page'), { title: 'Schedule of Classes', content: [new T({ text: 'LOADING BARS' })] });
    setTimeout(() => V.create({ id: 'customer.schedule.soc.yucsdsoc::YUCSD_CON_MODULEObjectPage', definition: \`<mvc:View xmlns:mvc="sap.ui.core.mvc" xmlns="sap.m">
      <VBox items="{/sections}"><VBox><Text text="{name}"/><HBox id="socEventKeyBox" items="{events}"><Text id="socEventKeyText" text="{text}"/></HBox></VBox></VBox></mvc:View>\` }).then((view) => {
      view.setModel(new M({ sections: [{ name: 'ABC-125 A00', events: [{ text: 'LECTURE TIMES' }] }, { name: 'ABC-125 B00', events: [{ text: 'OTHER TIMES' }] }] }));
      if (page.bIsDestroyed) return view.destroy();
      page.removeAllContent();
      page.addContent(view);
    }, () => {}), 300);
    return page;
  } }))`;

// My Timetable as TSS builds it: SAP's calendar in a page whose content fills the window ("fit content", a box pinned over all of it).
const timetable = `sap.ui.define(['sap/ui/core/UIComponent', 'sap/f/DynamicPage', 'sap/ui/layout/DynamicSideContent', 'sap/m/VBox', 'sap/m/SinglePlanningCalendar', 'sap/m/SinglePlanningCalendarWeekView', 'sap/ui/unified/CalendarAppointment'], (U, D, S, B, C, W, A) => U.extend('mock.time.Component', {
  metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() {
    const at = (day, h, m) => new Date(2027, 0, day, h, m);
    const meet = (day, h) => new A({ title: 'ABC-125-LE (001-000)', type: 'Type01', startDate: at(day, h, 0), endDate: at(day, h, 50) });
    const calendar = new C({ startDate: new Date(2027, 0, 11), stickyMode: 'NavBarAndColHeaders', views: [new W({ key: 'week', title: 'Week' })], appointments: [meet(11, 9), meet(13, 9), meet(15, 9), meet(18, 9), meet(20, 9), meet(22, 9)] });
    return new D(this.createId('page'), { fitContent: true, showFooter: false, content: new S({ mainContent: [new B({ items: [calendar] })] }) });
  } }))`;

// A class's enrollment page, from SAP's own controls and shaped like the real one: header fields, "Select Grading Option"
// behind an arrow, Enroll / Save and the star in the footer. TSS refuses to enroll until an option is picked. Class 130 is full.
// What was pressed, enrolled in and starred is kept in localStorage, so the hidden page and this one see the same.
const enrollPage = `sap.ui.define(['sap/ui/core/UIComponent', 'sap/uxap/ObjectPageLayout', 'sap/uxap/ObjectPageHeader', 'sap/uxap/ObjectPageSection', 'sap/uxap/ObjectPageSubSection', 'sap/m/Page', 'sap/m/HBox', 'sap/m/VBox', 'sap/m/Label', 'sap/m/ObjectStatus', 'sap/m/Button',
  'sap/m/OverflowToolbar', 'sap/m/ToolbarSpacer', 'sap/m/Dialog', 'sap/m/List', 'sap/m/StandardListItem', 'sap/m/Text', 'sap/m/MessageBox', 'sap/m/MessageToast'], (U, Layout, Header, Section, Sub, Page, HBox, VBox, Label, Status, Button, Bar, Spacer, Dialog, List, Item, Text, Box, Toast) => {
  const read = (k) => JSON.parse(localStorage.getItem(k) || '[]');
  const keep = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  return U.extend('mock.enroll.Component', { metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() {
    const holder = new Page(this.createId('holder'), { showHeader: false, enableScrolling: false });
    let shown = 0;
    const draw = () => {
      const n = Number((/EventPackage\\/SM\\/(\\d+)/.exec(location.hash) || [])[1] || 0);
      if (!n || n === shown || holder.bIsDestroyed) return;
      shown = n;
      holder.destroyContent();
      setTimeout(() => build(n), 700); // TSS fetches the class first
    };
    const build = (n) => {
      let picked = '';
      const field = (name, text, extra) => new VBox({ items: [new Label({ text: name }), new HBox({ items: [new Status({ text }), ...(extra ? [extra] : [])] })] }).addStyleClass('sapUiSmallMargin');
      const grading = field('Grading Option', 'Letter Grade', new Button({ icon: 'sap-icon://arrow-down', type: 'Transparent', press: () => {
        const list = new List('gradingScaleSelectList', { mode: 'SingleSelectLeft', noDataText: 'No data', selectionChange: (e) => { picked = e.getParameter('listItem').getTitle(); grading.getItems()[1].getItems()[0].setText(picked); } });
        const d = new Dialog({ title: 'Select Grading Option', content: [list], endButton: new Button({ text: 'Close', press: () => d.close() }), afterClose: () => d.destroy() });
        d.open();
        setTimeout(() => ['Letter Grade', 'Pass/No Pass'].forEach((t) => list.addItem(new Item({ title: t }))), 400);
      } }));
      const fields = new HBox({ wrap: 'Wrap', items: [...(n === 131 && !read('enrolled').includes(n) ? [field('Status', 'Waitlist Active')] : [field('Open Seats', '12')]), field('Course', 'ABC-' + n), field('Credits', '4 units'), grading, field('Academic Year & Session', '2026/2027 - Winter Quarter')] });
      const enrolled = () => { fields.addItem(field('Status', 'Enrolled')); enroll.setEnabled(false); };
      const enroll = new Button({ text: 'Enroll / Save', type: 'Emphasized', press: () => {
        keep('pressed', [...read('pressed'), n]);
        if (!picked) return Box.error('You must select a valid grading option before enrolling in this course.');
        const busy = new Dialog({ showHeader: false, content: [new Text({ text: 'Processing your request. Please do not refresh or navigate away.' })], afterClose: () => busy.destroy() });
        busy.open();
        setTimeout(() => {
          busy.close();
          if (n === 130) return Box.error('Class is full.');
          if (n === 131) setTimeout(() => Box.warning('You are enrolled on the waitlist.'), 400);
          keep('enrolled', [...read('enrolled'), n]);
          keep('gradedAs', picked);
          Toast.show('Your booking was successful.');
          enrolled();
          hasher.setHash(location.hash.replace(/^#|[?]+$/g, '') + '??sap-iapp-state=MOCK'); // as SAP's own router does
        }, 1200);
      } });
      const star = new Button({ icon: read('stars').includes(n) ? 'sap-icon://favorite' : 'sap-icon://unfavorite', press: () => setTimeout(() => {
        keep('stars', read('stars').includes(n) ? read('stars').filter((x) => x !== n) : [...read('stars'), n]);
        star.setIcon(read('stars').includes(n) ? 'sap-icon://favorite' : 'sap-icon://unfavorite');
      }, 300) });
      holder.addContent(new Layout({ showTitleInHeaderContent: true, showFooter: true, headerTitle: new Header({ objectTitle: 'Example Studies ' + n }), headerContent: [fields],
        sections: [new Section({ title: 'Classes', subSections: [new Sub({ blocks: [new Text({ text: 'ABC-' + n + '-Lecture' })] })] })], footer: new Bar({ content: [new Spacer(), enroll, star] }) }));
      if (read('enrolled').includes(n)) enrolled();
    };
    addEventListener('hashchange', draw);
    draw();
    return holder;
  } });
})`;

const PHONE = { viewport: { width: 384, height: 719 }, hasTouch: true, args: ['--touch-events=enabled'],
  userAgent: 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' };

/** Star a class on its page, then Enroll from the home page: the hidden page is the whole launchpad with SAP's controls. */
async function enrolling(kind) {
  const { ctx, sw } = await launch(kind === 'phone' ? PHONE : {});
  await ctx.route('https://tss.ucsd.edu/**', (r) => {
    const url = r.request().url();
    if (/mock\/enroll\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: enrollPage });
    if (/mock\/over\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: `sap.ui.define(['sap/ui/core/UIComponent', 'sap/m/Page', 'sap/ui/core/HTML'], (U, P, H) => U.extend('mock.over.Component', {
      metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() { return new P(this.createId('page'), { showHeader: false, content: [new H({ content: '<div class="sapUshellEasyScanLayout"><div class="sapUshellEasyScanLayoutInner">THE HOME PAGE</div></div>' })] }); } }))` });
    return /\/mock\/|\/themes\//.test(url) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'text/html', body: html });
  });
  await sw.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }] }));
  const p = await ctx.newPage();
  const pkg = (n) => `#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3/?`;
  const tap = (loc) => (kind === 'phone' ? loc.tap() : loc.click());
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get('passClasses')).passClasses || []);
  await p.goto(`https://tss.ucsd.edu/fiori${pkg(125)}`);
  await p.waitForFunction(() => /Add to pass/.test(document.querySelector('.tssp-pass-save')?.textContent || ''), null, { timeout: 45000 }).catch(() => {});
  const hint = await p.locator('.tssp-pass-save').textContent({ timeout: 2000 }).catch(() => '');
  check(`${kind}, real controls: the enrollment page has "Add to pass"`, /^Add to pass/.test(hint), hint);
  const star = p.locator('.sapUxAPObjectPageFooter button:not(.sapMTBHiddenElement):has(.sapUiIcon)');
  const asks = [];
  for (const n of [125, 130, 131]) {
    await p.evaluate((h) => { location.hash = h; }, pkg(n));
    await p.waitForFunction((x) => [...document.querySelectorAll('.sapMObjStatusText')].some((e) => e.textContent === `ABC-${x}`), n, { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(600);
    await tap(star);
    const yes = p.locator('.toast[data-id="pass-ask"] .btn', { hasText: 'Add to pass' });
    await yes.waitFor({ timeout: 6000 }).catch(() => {});
    asks.push(`${(await yes.count()) ? 'asked' : 'silent'} ${(await saved()).length}`);
    await tap(yes).catch(() => {});
    await p.waitForFunction(() => /Added to pass/.test(document.querySelector('.tssp-pass-save')?.textContent || ''), null, { timeout: 6000 }).catch(() => {});
  }
  let list = await saved(); // the page shows a class first, and stores it a moment later
  for (let i = 0; i < 20 && list.length < 3; i++) { await p.waitForTimeout(100); list = await saved(); }
  check(`${kind}, real controls: TSS's star asks about your pass, and saves nothing until you say so`, asks.join() === 'asked 0,asked 1,asked 2', asks.join());
  check(`${kind}, real controls: saying yes for each class saves it`, list.map((c) => c.code).sort().join() === 'ABC-125,ABC-130,ABC-131' && list.every((c) => c.grading === 'Letter Grade' && c.term === '2026/2027 winter'), JSON.stringify(list));
  await p.evaluate(() => { location.hash = '#YStudent-Overview'; });
  await p.waitForSelector('.tssp-pass-row', { timeout: 15000 }).catch(() => {});
  const row = (code) => p.locator('.tssp-pass-row', { hasText: code });
  const outcome = async (code) => {
    await tap(row(code).locator('.tssp-pass-go'));
    await p.waitForFunction((c) => { const el = [...document.querySelectorAll('.tssp-pass-row')].find((x) => x.textContent.includes(c)); return el && !/^(ready|queued|loading|grading|pressed)$/.test(el.dataset.state); }, code, { timeout: 60000 }).catch(() => {});
    return { state: await row(code).getAttribute('data-state'), text: await row(code).textContent() };
  };
  // Out of sight means out of the way: the keyboard stays where you type, and Back does not need an extra press.
  await p.evaluate(() => { const i = document.createElement('input'); i.id = 'mine'; i.style.cssText = 'position:fixed;bottom:0;left:0;z-index:9999'; document.body.append(i); window.steps = history.length; });
  let typing = true;
  let typed = 0;
  const typist = (async () => {
    await p.waitForSelector('iframe.tssp-pass-frame', { state: 'attached' });
    await p.evaluate(() => document.getElementById('mine').focus());
    while (typing) { await p.keyboard.type('x'); typed++; await p.waitForTimeout(80); }
  })().catch(() => {});
  const good = await outcome('ABC-125');
  typing = false;
  await typist;
  const own = await p.evaluate(() => [document.getElementById('mine').value.length, history.length - window.steps]);
  check(`${kind}: enrolling out of sight takes no key you type and adds no step to Back`, typed > 10 && own[0] === typed && own[1] === 0, `${typed} typed, ${own.join(' arrived, ')} steps`);
  check(`${kind}, real controls: Enroll on the home page picks the grading option, presses once and gives TSS's answer`, good.state === 'enrolled' && /Your (booking|enrollment) was successful\./.test(good.text) &&
    (await p.evaluate(() => localStorage.pressed)) === '[125]' && (await p.evaluate(() => JSON.parse(localStorage.gradedAs))) === 'Letter Grade' && (await p.evaluate(() => location.hash)) === '#YStudent-Overview', JSON.stringify([good, await p.evaluate(() => localStorage.pressed)]));
  if (shots) await p.screenshot({ path: path.join(shots, `launchpad-enrolled-${kind}.png`) });
  const full = await outcome('ABC-130');
  check(`${kind}, real controls: a full class is not enrolled, with TSS's words`, full.state === 'fail' && /Class is full\./.test(full.text) && !(await saved()).find((c) => c.code === 'ABC-130').state, JSON.stringify(full));
  const join = await row('ABC-131').locator('.tssp-pass-go').textContent();
  check(`${kind}, real controls: a full class says "Join waitlist" before you tap`, join === 'Join waitlist', join);
  const wait = await outcome('ABC-131');
  check(`${kind}, real controls: a full class with a waitlist says "Waitlisted", though SAP's box is a warning`, wait.state === 'waitlisted' && /You are enrolled on the waitlist\./.test(wait.text) && (await saved()).find((c) => c.code === 'ABC-131').state === 'waitlisted', JSON.stringify(wait));
  await ctx.close();
}

async function run(kind) {
  const phone = kind === 'phone';
  const { ctx, sw } = await launch(phone ? PHONE : {});
  await ctx.route('https://tss.ucsd.edu/**', (r) => {
    const url = r.request().url();
    if (/mock\/over\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: component('over', 'THE HOME PAGE') });
    if (/mock\/holds\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: component('holds', 'THE HOLDS PAGE') });
    if (/mock\/time\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: timetable });
    if (/mock\/soc\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: schedule });
    // UCSD's two themes, played by SAP's light and dark ones.
    const theme = /\/themes\/UI5\/(.+\/themes\/)custom_(horizon|evening)\/(.*)$/.exec(url);
    if (theme) {
      return r.fetch({ url: `${UI5}/resources/${theme[1]}${theme[2] === 'evening' ? 'sap_horizon_dark' : 'sap_horizon'}/${theme[3]}` })
        .then((response) => r.fulfill({ response }), () => r.fulfill({ status: 404, body: '' }));
    }
    return /\/mock\//.test(url) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'text/html', body: html });
  });
  const p = await ctx.newPage();
  const tap = (sel) => (phone ? p.locator(sel).tap() : p.locator(sel).click());
  await p.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await p.waitForSelector('#shell-header-logo', { timeout: 30000 });
  const logoAt = () => p.evaluate(() => Math.round(document.getElementById('shell-header-logo').getBoundingClientRect().left));
  const first = await logoAt();
  await p.waitForSelector('#backBtn', { timeout: 30000 });
  await p.waitForSelector('text=THE HOME PAGE >> visible=true', { timeout: 30000 });
  await p.waitForTimeout(1200);
  check(`${kind}: the logo does not move when the back button arrives`, first === await logoAt(), `${first} ${await logoAt()}`);

  const look = () => p.evaluate(() => ({ theme: sap.ui.require('sap/ui/core/Theming').getTheme(), page: getComputedStyle(document.querySelector('.sapMPageHeader .sapMIBar, .sapMPageHeader.sapMIBar')).backgroundColor, user: sap.ushell.Container.getUser().getTheme() }));
  await p.waitForFunction(() => sap.ui.require('sap/ui/core/Theming')?.getTheme() === 'custom_horizon', null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(800);
  const morning = await look();
  check(`${kind}: Morning Horizon, though Evening Horizon was picked in TSS`, morning.theme === 'custom_horizon' && morning.page === 'rgb(255, 255, 255)', JSON.stringify(morning));

  await p.evaluate(() => {
    window.moves = [];
    addEventListener('hashchange', () => window.moves.push(location.hash));
  });
  const state = () => p.evaluate(() => {
    const app = sap.ui.require('sap/ui/core/Component').registry.get('application-YStudent-Overview-component');
    const out = { hash: location.hash, moves: window.moves.splice(0), same: app === window.app, home: /THE HOME PAGE/.test(document.body.innerText) };
    window.app = app;
    return out;
  });
  await state();
  const stays = [];
  await tap('#shell-header-logo'); await p.waitForTimeout(500); stays.push(await state());
  await p.evaluate(() => { location.hash = '#Shell-home'; }); await p.waitForTimeout(700); stays.push(await state());
  await p.evaluate(() => hasher.setHash('Shell-home')); await p.waitForTimeout(700); stays.push(await state());
  check(`${kind}: going home from the home page does nothing`, stays.every((s) => s.same && s.home && s.hash === '#YStudent-Overview'), JSON.stringify(stays));
  const ways = {
    logo: () => tap('#shell-header-logo'),
    'back button': () => tap('#backBtn'),
    launchpad: () => p.evaluate(() => sap.ushell.Container.getServiceAsync('Navigation').then((n) => n.navigate({ target: { shellHash: '#Shell-home' } })))
  };
  for (const [name, go] of Object.entries(ways)) {
    await p.evaluate(() => { location.hash = '#YStudent-myHolds'; });
    await p.waitForSelector('text=THE HOLDS PAGE >> visible=true');
    await p.waitForTimeout(400);
    await state();
    await go();
    await p.waitForTimeout(1300);
    const s = await state();
    check(`${kind}: home by the ${name} is one move, straight there`, s.home && JSON.stringify(s.moves) === '["#YStudent-Overview"]', JSON.stringify(s));
  }
  // Schedule of Classes again and again, as with "Go To Enrollment" and back.
  await p.evaluate(() => { window.sameLoad = true; });
  const visits = [];
  for (const wait of [1500, 1500, 150, 1500]) {
    await p.evaluate(() => { location.hash = '#YSchedule-view'; });
    await p.waitForSelector('text=LECTURE TIMES >> visible=true', { timeout: 6000 }).catch(() => {});
    visits.push(await p.evaluate(() => /LECTURE TIMES/.test(document.body.innerText) && window.sameLoad === true));
    await p.evaluate(() => { location.hash = '#YStudent-myHolds'; });
    await p.waitForTimeout(wait);
  }
  check(`${kind}: Schedule of Classes shows a course on every visit, not just the first`, visits.every(Boolean), JSON.stringify(visits));
  const kept = await p.evaluate(() => sap.ui.require('sap/ui/core/Element').registry.filter((e, id) => id.startsWith('customer.schedule.soc.')).length);
  check(`${kind}: ...and leaves nothing behind`, kept === 0, String(kept));
  // Something of it left behind all the same: TSS cannot make the page, and one reload brings it.
  await p.evaluate(() => {
    new (sap.ui.require('sap/m/Text'))('customer.schedule.soc.yucsdsoc::YUCSD_CON_MODULEObjectPage--socEventKeyText');
    location.hash = '#YSchedule-view';
  });
  await p.waitForFunction(() => !window.sameLoad && /LECTURE TIMES/.test(document.body?.innerText || ''), null, { timeout: 25000 }).catch(() => {});
  check(`${kind}: a course page TSS could not make comes back with one reload`, await p.evaluate(() => /LECTURE TIMES/.test(document.body.innerText) && !window.sameLoad &&
    JSON.parse(sessionStorage.getItem('tssp-stuck-reloads') || '[]').length <= 1));
  await p.evaluate(() => { sessionStorage.removeItem('tssp-stuck-reloads'); location.hash = '#YStudent-Overview'; });
  await p.waitForSelector('text=THE HOME PAGE >> visible=true', { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(800);
  check(`${kind}: no other reload was needed`, (await p.evaluate(() => sessionStorage.getItem('tssp-stuck-reloads'))) === null);

  // My Timetable: TS+'s "Class planner | Timetable" switch stays above TSS's calendar, and works both ways.
  await p.evaluate(() => { location.hash = '#ZTimetable-display'; });
  await p.waitForFunction(() => /Add a course/.test(document.getElementById('tssp-planner')?.shadowRoot?.textContent || ''), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1000);
  const plannerButton = (label) => p.evaluate((t) => [...document.getElementById('tssp-planner').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === t)?.click(), label);
  await plannerButton('Timetable');
  if (phone) await plannerButton('Show TSS\'s grid'); // phones get TS+'s week as a list first
  await p.waitForFunction(() => document.querySelector('.sapMSinglePC')?.getClientRects().length, null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(700);
  const tabs = () => p.evaluate(() => {
    const root = document.getElementById('tssp-planner')?.shadowRoot;
    const box = (el) => { const r = el && el.getBoundingClientRect(); return r && r.height ? { top: Math.round(r.top), bottom: Math.round(r.bottom), x: r.left + r.width / 2, y: r.top + r.height * 0.75 } : null; };
    const btn = root && [...root.querySelectorAll('.seg button')].find((b) => b.textContent === 'Class planner');
    const at = box(btn);
    const over = at && document.elementFromPoint(at.x, at.y);
    return { tab: at, over: over ? over.id || String(over.className).slice(0, 60) : '', calendar: box(document.querySelector('.sapMSinglePC')), days: box(document.querySelector('.sapMSinglePCGrid')), shown: root?.querySelector('.seg button.on')?.textContent, planner: Boolean(root?.querySelector('.plan')), window: innerHeight };
  });
  const grid = await tabs();
  if (shots) await p.screenshot({ path: path.join(shots, `launchpad-timetable-${kind}.png`) });
  check(`${kind}: on My Timetable, TSS's calendar is below TS+'s switch, not over it`, grid.shown === 'Timetable' && grid.over === 'tssp-planner' && grid.calendar && grid.calendar.top >= grid.tab.bottom, JSON.stringify(grid));
  const end = await p.evaluate(async () => {
    const cal = document.querySelector('.sapMSinglePC');
    const boxes = [];
    for (let el = cal.parentElement; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) boxes.push(el);
    for (const el of boxes) el.scrollTop = el.scrollHeight;
    await new Promise((r) => { setTimeout(r, 300); });
    const bottom = Math.round(cal.getBoundingClientRect().bottom);
    for (const el of boxes) el.scrollTop = 0;
    return { bottom, window: innerHeight, scrollers: boxes.map((el) => `${String(el.className).split(' ')[0]} ${el.clientHeight}/${el.scrollHeight}`) };
  });
  check(`${kind}: ...and it scrolls to its last hour`, end.bottom <= end.window + 1, JSON.stringify(end));
  if (grid.tab) await (phone ? p.touchscreen.tap(grid.tab.x, grid.tab.y) : p.mouse.click(grid.tab.x, grid.tab.y));
  await p.waitForTimeout(700);
  const planned = await tabs();
  check(`${kind}: ...and pressing "Class planner" goes back to the planner`, planned.shown === 'Class planner' && planned.planner && !planned.calendar, JSON.stringify(planned));
  await p.evaluate(() => { location.hash = '#YStudent-Overview'; });
  await p.waitForSelector('text=THE HOME PAGE >> visible=true', { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(500);

  await tap('#userActionsMenuHeaderButton');
  await p.waitForSelector('#sapUshellUserActionsMenuPopover li[id$="-userSettingsBtn"]');
  await p.waitForTimeout(600);
  const menu = await p.evaluate(() => [...document.querySelectorAll('#sapUshellUserActionsMenuPopover li')].filter((l) => l.getClientRects().length).map((l) => l.innerText.trim()));
  check(`${kind}: the profile menu has Settings and Sign Out`, JSON.stringify(menu) === '["Settings","Sign Out"]', JSON.stringify(menu));
  await tap('#sapUshellUserActionsMenuPopover li[id$="-userSettingsBtn"]');
  const entry = p.locator('#settingsView--userSettingsDialog li', { hasText: 'TS+' });
  await entry.waitFor({ timeout: 15000 });
  await p.waitForTimeout(800);
  const entries = await p.evaluate(() => [...document.querySelectorAll('#settingsView--userSettingsDialog li')].map((l) => l.innerText.split('\n')[0].trim()));
  check(`${kind}: TSS's Settings has no Appearance page`, !entries.includes('Appearance') && entries.includes('User Account') && entries.includes('TS+'), JSON.stringify(entries));
  await (phone ? entry.tap() : entry.click());
  await p.waitForFunction(() => document.getElementById('tssp-settings-host')?.shadowRoot?.querySelector('#choices .opt'), null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
  const inside = (js) => p.evaluate(new Function(`const s = document.getElementById('tssp-settings-host').shadowRoot; ${js}`));
  check(`${kind}: TSS's Settings has a TS+ page with the six settings`, (await inside(`return s.querySelectorAll('#choices .opt').length`)) === 6);
  if (shots) await p.screenshot({ path: path.join(shots, `launchpad-settings-${kind}.png`) });
  const size = (v) => inside(`const m = s.querySelector('select[aria-label="Text size"]'); m.value = '${v}'; m.dispatchEvent(new Event('change'));`);
  const saved = () => sw.evaluate(async () => ((await chrome.storage.sync.get('settings')).settings || {}).textScale || 100);
  await size(125);
  await p.waitForTimeout(300);
  await tap('#settingsView--userSettingCancelButton');
  await p.waitForTimeout(700);
  check(`${kind}: Cancel leaves the settings as they were`, (await saved()) === 100 && (await inside(`return s.querySelector('select[aria-label="Text size"]').value`)) === '100');
  await tap('#tssp-search');
  await p.keyboard.type('ts+ set');
  await p.waitForTimeout(200);
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.getElementById('tssp-settings-host')?.getClientRects().length, null, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(500);
  await size(112);
  await tap('#settingsView--userSettingSaveButton');
  await p.waitForTimeout(900);
  check(`${kind}: TS+ search opens that page, and Save saves`, (await saved()) === 112);
  // TS+'s Theme changes the look, and back.
  const theme = async (v) => {
    await sw.evaluate(async (t) => { const s = (await chrome.storage.sync.get('settings')).settings || {}; await chrome.storage.sync.set({ settings: { ...s, theme: t } }); }, v);
    await p.waitForTimeout(1500);
    return look();
  };
  const [dark, back] = [await theme('sap_horizon_dark'), await theme('default')];
  check(`${kind}: TS+'s Theme goes dark and back to Morning Horizon`, dark.theme === 'sap_horizon_dark' && dark.page !== morning.page && back.theme === 'custom_horizon' && back.page === morning.page, JSON.stringify([dark, back]));
  await ctx.close();
}

/** TS+'s search and marks against SAP's own dialog and drawing. */
async function clashes() {
  const { ctx } = await launch({});
  await ctx.route('https://tss.ucsd.edu/**', (r) => {
    const url = r.request().url();
    if (/mock\/over\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: component('over', 'THE HOME PAGE') });
    return /\/mock\/|\/themes\//.test(url) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'text/html', body: html });
  });
  const p = await ctx.newPage();
  await p.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await p.waitForSelector('text=THE HOME PAGE >> visible=true', { timeout: 40000 });
  await p.evaluate(() => new Promise((ok) => {
    sap.ui.require(['sap/m/Dialog', 'sap/m/Input'], (D, I) => { window.dlg = new D({ title: 'TSS asks', content: [new I('inDlg')] }); dlg.attachAfterOpen(() => ok()); dlg.open(); });
  }));
  await p.keyboard.press('Control+k');
  await p.waitForTimeout(300);
  await p.keyboard.type('holds', { delay: 30 });
  const typed = await p.evaluate(() => [document.getElementById('tssplus-root').shadowRoot.querySelector('.pal input')?.value, document.getElementById('inDlg-inner').value]);
  check('over a TSS dialog, what you type in TS+\'s search goes there, not into the dialog', typed.join() === 'holds,', typed.join());
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  const after = await p.evaluate(() => [Boolean(document.getElementById('tssplus-root').shadowRoot.querySelector('.pal')), dlg.isOpen(), document.activeElement.id]);
  check('...Esc closes the search, not the dialog, and you are back in its box', after.join() === 'false,true,inDlg-inner', after.join());
  await p.evaluate(() => dlg.close());
  // A long detail under a table row, which TS+ gives a line of its own, drawn again by UI5.
  const kept = await p.evaluate(() => new Promise((ok) => {
    sap.ui.require(['sap/m/Table', 'sap/m/Column', 'sap/m/ColumnListItem', 'sap/m/Text'], async (T, C, I, X) => {
      const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
      const d = document.createElement('div');
      document.body.append(d);
      const t = new T({ columns: [new C({ header: new X({ text: 'Course' }) }), new C({ header: new X({ text: 'Room' }), demandPopin: true, minScreenWidth: '9000px' })],
        items: [new I({ cells: [new X({ text: 'ABC-125' }), new X({ text: 'Example Hall, a long name for a room' })] })] });
      t.placeAt(d);
      await wait(900);
      const row = () => d.querySelector('.sapMListTblSubCntRow');
      const el = row();
      const before = el.hasAttribute('data-tssp-wide');
      const gone = new Promise((r) => { new MutationObserver((l) => l.some((m) => m.oldValue !== null && m.target === el) && r('taken')).observe(el, { attributes: true, attributeFilter: ['data-tssp-wide'], attributeOldValue: true }); });
      t.invalidate();
      const taken = await Promise.race([gone, wait(1500)]);
      await wait(100);
      ok([before, taken, el === row(), row().hasAttribute('data-tssp-wide')].join());
    });
  }));
  check('what TS+ laid out stays that way when SAP draws it again and takes the mark off', kept === 'true,taken,true,true', kept);
  await ctx.close();
}

const only = process.argv.slice(2).find((a) => a === 'enroll' || a === 'rest'); // one half, while working on it
await Promise.all([...(only === 'rest' ? [] : [enrolling('computer'), enrolling('phone'), clashes()]), ...(only === 'enroll' ? [] : [run('computer'), run('phone')])]);
done();
