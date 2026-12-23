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
  applications: ${JSON.stringify({ 'YStudent-Overview': app('over', 'Student Overview'), 'YStudent-myHolds': app('holds', 'My Holds'), 'YSchedule-view': app('soc', 'Schedule of Classes') })} };</script>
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

async function run(kind) {
  const phone = kind === 'phone';
  const { ctx, sw } = await launch(phone ? { viewport: { width: 384, height: 719 }, hasTouch: true, args: ['--touch-events=enabled'],
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36' } : {});
  await ctx.route('https://tss.ucsd.edu/**', (r) => {
    const url = r.request().url();
    if (/mock\/over\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: component('over', 'THE HOME PAGE') });
    if (/mock\/holds\/.*Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: component('holds', 'THE HOLDS PAGE') });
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

await Promise.all([run('computer'), run('phone')]);
done();
