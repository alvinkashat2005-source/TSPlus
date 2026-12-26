// Schedule of Classes with SAP's real list page (Fiori elements, from ui5.sap.com, the version TSS runs), made-up courses
// and a made-up server. Needs the internet, so it is not part of run.mjs.
// Usage: node tests/e2e/schedule.mjs [screenshotDir]
import path from 'node:path';
import { launch, check, done, shots } from './common.mjs';

const UI5 = 'https://ui5.sap.com/1.120.46';
const DATA = '/sap/opu/odata4/mock/';
const ID = 'customer.schedule.soc.yucsdsoc';
const BAR = `${ID}::YUCSD_CON_MODULEList--fe::FilterBar::YUCSD_CON_MODULE`;

const manifest = {
  'sap.app': { id: ID, type: 'application', title: 'Schedule of Classes', applicationVersion: { version: '1.0.0' },
    dataSources: { main: { uri: DATA, type: 'OData', settings: { odataVersion: '4.0' } } } },
  'sap.ui5': { dependencies: { minUI5Version: '1.120.0', libs: { 'sap.m': {}, 'sap.ui.core': {}, 'sap.fe.templates': {} } },
    models: { '': { dataSource: 'main', preload: true, settings: { synchronizationMode: 'None', operationMode: 'Server', autoExpandSelect: true, earlyRequests: true } } },
    routing: { routes: [{ pattern: ':?query:', name: 'YUCSD_CON_MODULEList', target: 'YUCSD_CON_MODULEList' }],
      targets: { YUCSD_CON_MODULEList: { type: 'Component', id: 'YUCSD_CON_MODULEList', name: 'sap.fe.templates.ListReport', options: { settings: { contextPath: '/YUCSD_CON_MODULE', variantManagement: 'None', initialLoad: 'Disabled' } } } } } }
};
const prop = (name, type = 'Edm.String') => `<Property Name="${name}" Type="${type}" Nullable="false"/>`;
const text = (target, to, more = '') => `<Annotations Target="mock.${target}"><Annotation Term="Common.Label" String="${more || to}"/><Annotation Term="Common.Text" Path="${to}"><Annotation Term="UI.TextArrangement" EnumMember="UI.TextArrangementType/TextOnly"/></Annotation>`;
const list = (from, set, key, name) => `<Annotation Term="Common.ValueListWithFixedValues" Bool="true"/><Annotation Term="Common.ValueList"><Record Type="Common.ValueListType"><PropertyValue Property="CollectionPath" String="${set}"/><PropertyValue Property="Parameters"><Collection>
  <Record Type="Common.ValueListParameterInOut"><PropertyValue Property="LocalDataProperty" PropertyPath="${from}"/><PropertyValue Property="ValueListProperty" String="${key}"/></Record>
  <Record Type="Common.ValueListParameterDisplayOnly"><PropertyValue Property="ValueListProperty" String="${name}"/></Record></Collection></PropertyValue></Record></Annotation>`;
const metadata = `<?xml version="1.0" encoding="utf-8"?><edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
<edmx:Reference Uri="https://ui5.sap.com/v/Common.xml"><edmx:Include Namespace="com.sap.vocabularies.Common.v1" Alias="Common"/></edmx:Reference>
<edmx:Reference Uri="https://ui5.sap.com/v/UI.xml"><edmx:Include Namespace="com.sap.vocabularies.UI.v1" Alias="UI"/></edmx:Reference>
<edmx:Reference Uri="https://ui5.sap.com/v/Capabilities.xml"><edmx:Include Namespace="Org.OData.Capabilities.V1" Alias="Capabilities"/></edmx:Reference>
<edmx:DataServices><Schema Namespace="mock" xmlns="http://docs.oasis-open.org/odata/ns/edm">
<EntityType Name="Course"><Key><PropertyRef Name="AcademicYear"/><PropertyRef Name="AcademicPeriod"/><PropertyRef Name="ModuleID"/></Key>${['AcademicYear', 'AcademicPeriod', 'ModuleID', 'YearText', 'PeriodText', 'CourseTitle'].map((n) => prop(n)).join('')}</EntityType>
<EntityType Name="Year"><Key><PropertyRef Name="Peryr"/></Key>${prop('Peryr')}${prop('Peryt')}</EntityType>
<EntityType Name="Period"><Key><PropertyRef Name="Perid"/></Key>${prop('Perid')}${prop('Perit')}</EntityType>
<EntityContainer Name="Container"><EntitySet Name="YUCSD_CON_MODULE" EntityType="mock.Course"/><EntitySet Name="YEARS" EntityType="mock.Year"/><EntitySet Name="PERIODS" EntityType="mock.Period"/></EntityContainer>
${text('Course/AcademicYear', 'YearText', 'Academic Year')}${list('AcademicYear', 'YEARS', 'Peryr', 'Peryt')}</Annotations>
${text('Course/AcademicPeriod', 'PeriodText', 'Term')}${list('AcademicPeriod', 'PERIODS', 'Perid', 'Perit')}</Annotations>
${text('Year/Peryr', 'Peryt')}</Annotations>${text('Period/Perid', 'Perit')}</Annotations>
<Annotations Target="mock.Container/YUCSD_CON_MODULE"><Annotation Term="Capabilities.FilterRestrictions"><Record><PropertyValue Property="RequiredProperties"><Collection><PropertyPath>AcademicYear</PropertyPath><PropertyPath>AcademicPeriod</PropertyPath></Collection></PropertyValue>
<PropertyValue Property="FilterExpressionRestrictions"><Collection>${['AcademicYear', 'AcademicPeriod'].map((n) => `<Record><PropertyValue Property="Property" PropertyPath="${n}"/><PropertyValue Property="AllowedExpressions" String="SingleValue"/></Record>`).join('')}</Collection></PropertyValue></Record></Annotation></Annotations>
<Annotations Target="mock.Course"><Annotation Term="UI.SelectionFields"><Collection><PropertyPath>AcademicYear</PropertyPath><PropertyPath>AcademicPeriod</PropertyPath></Collection></Annotation>
<Annotation Term="UI.LineItem"><Collection><Record Type="UI.DataField"><PropertyValue Property="Value" Path="CourseTitle"/></Record></Collection></Annotation></Annotations>
</Schema></edmx:DataServices></edmx:Edmx>`;
const YEARS = [['2025', '2025/2026'], ['2026', '2026/2027'], ['2027', '2027/2028']].map(([Peryr, Peryt]) => ({ Peryr, Peryt }));
const PERIODS = [['2', 'Fall Quarter'], ['3', 'Winter Quarter'], ['4', 'Spring Quarter'], ['7', 'Winter Intersession']].map(([Perid, Perit]) => ({ Perid, Perit }));
const app = (name, title) => ({ additionalInformation: `SAPUI5.Component=${name}`, applicationType: 'URL', url: `https://tss.ucsd.edu/mock/${name}`, title });
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script>window['sap-ushell-config'] = { defaultRenderer: 'fiori2', renderers: { fiori2: { componentData: { config: { rootIntent: 'Shell-home', enableSearch: false } } } },
  applications: ${JSON.stringify({ 'YSchedule-view': app(ID, 'Schedule of Classes'), 'YStudent-myHolds': app('mock.holds', 'My Holds') })} };</script>
<script src="${UI5}/test-resources/sap/ushell/bootstrap/sandbox.js"></script>
<script id="sap-ui-bootstrap" src="${UI5}/resources/sap-ui-core.js" data-sap-ui-theme="sap_horizon" data-sap-ui-libs="sap.m,sap.ushell,sap.f,sap.fe.templates" data-sap-ui-async="true" data-sap-ui-compatVersion="edge"></script>
<script>const t = setInterval(() => {
  if (!(window.sap && sap.ui && sap.ui.getCore && sap.ushell && sap.ushell.Container && sap.ui.getCore().isInitialized && sap.ui.getCore().isInitialized())) return;
  clearInterval(t);
  sap.ushell.Container.createRenderer(null, true).then((r) => r.placeAt('content'));
}, 100);</script></head><body class="sapUiBody" id="content"></body></html>`;

// The quarter comes from pass times here, so the tests are the same on any day; the dates are in tests/parse.test.js.
const LATER = 4070908800000;
const pass = (term, opens = 1) => [{ term, name: 'First Pass', opens, closes: LATER }];

/** `broken`: the lists of years and terms fail for this long at first; `silent`: they never answer; `slow`: they take this long. */
async function world({ broken = 0, silent = false, slow = 0, passes = pass('2026/2027 winter'), years = YEARS, options = {} } = {}) {
  const { ctx, sw } = await launch({ timezoneId: 'America/Los_Angeles', ...options });
  await sw.evaluate((p) => chrome.storage.local.set({ passTimes: p, passTimesAt: { at: Date.now(), ok: true } }), passes);
  const searches = [];
  let firstAsked = 0;
  const answer = (url) => {
    const u = decodeURIComponent(url);
    const rows = /YEARS/.test(u) ? years : /PERIODS/.test(u) ? PERIODS : null;
    if (rows) {
      // One by its key ("Perid eq '3'"), or what someone typed in the box.
      const key = /\w+ eq '(\w+)'/.exec(u);
      const typed = (/'([^']*)'/.exec(u) || /\$search="?([^"&]+)/.exec(u) || ['', ''])[1].toLowerCase();
      const value = rows.filter((r) => (key ? Object.values(r)[0] === key[1] : Object.values(r).some((v) => v.toLowerCase().includes(typed))));
      return { '@odata.context': '$metadata', '@odata.count': value.length, value };
    }
    if (/YUCSD_CON_MODULE/.test(u)) searches.push(u);
    return { '@odata.context': '$metadata', '@odata.count': 1, value: [{ AcademicYear: '2026', AcademicPeriod: '3', ModuleID: '1', YearText: '2026/2027', PeriodText: 'Winter Quarter', CourseTitle: 'Example Studies' }] };
  };
  await ctx.route('https://tss.ucsd.edu/**', async (r) => {
    const url = r.request().url();
    if (url.includes(DATA)) {
      if (slow && /YEARS|PERIODS/.test(`${url} ${r.request().postData() || ''}`)) await new Promise((z) => { setTimeout(z, slow); });
      const headers = { 'OData-Version': '4.0' };
      if (silent && /YEARS|PERIODS/.test(`${url} ${r.request().postData() || ''}`)) return undefined;
      if (broken && /YEARS|PERIODS/.test(`${url} ${r.request().postData() || ''}`)) {
        firstAsked = firstAsked || Date.now();
        if (Date.now() - firstAsked < broken) return r.fulfill({ status: 503, headers, contentType: 'application/json', body: '{"error":{"code":"503","message":"Not yet"}}' });
      }
      if (/\$metadata/.test(url)) return r.fulfill({ headers, contentType: 'application/xml', body: metadata });
      if (/\$batch/.test(url)) {
        const parts = [...(r.request().postData() || '').matchAll(/^GET (\S+) HTTP/gm)].map((m) => `--b\r\nContent-Type: application/http\r\nContent-Transfer-Encoding: binary\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\nOData-Version: 4.0\r\n\r\n${JSON.stringify(answer(m[1]))}\r\n`);
        return r.fulfill({ headers, contentType: 'multipart/mixed; boundary=b', body: `${parts.join('')}--b--\r\n` });
      }
      return r.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(answer(url)) });
    }
    if (url.includes(`${ID}/manifest.json`)) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(manifest) });
    if (url.includes(`${ID}/Component.js`)) return r.fulfill({ contentType: 'text/javascript', body: `sap.ui.define(['sap/fe/core/AppComponent'], (A) => A.extend('${ID}.Component', { metadata: { manifest: 'json' } }))` });
    if (/mock\.holds\/Component\.js/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: `sap.ui.define(['sap/ui/core/UIComponent', 'sap/m/Page'], (U, P) => U.extend('mock.holds.Component', { metadata: { interfaces: ['sap.ui.core.IAsyncContentCreation'] }, createContent() { return new P(this.createId('page'), { title: 'My Holds' }); } }))` });
    return /\/mock\/|\/themes\//.test(url) ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ contentType: 'text/html', body: html });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DEBUG) p.on('console', (m) => /error|warn/.test(m.type()) && console.log('   ', m.text().slice(0, 300)));
  const box = (n) => p.locator(`[id="${BAR}::FilterField::${n}-inner-inner"]`);
  return {
    ctx, sw, p, searches, errors, box,
    async open(hash = '#YSchedule-view') {
      if (p.url() === 'about:blank') await p.goto(`https://tss.ucsd.edu/fiori${hash}`);
      else await p.evaluate((h) => { location.hash = h; }, hash);
      await box('AcademicPeriod').waitFor({ timeout: 45000 });
    },
    async filled(ms = 6000) {
      await p.waitForFunction((b) => ['AcademicYear', 'AcademicPeriod'].every((n) => document.getElementById(`${b}::FilterField::${n}-inner-inner`)?.value), BAR, { timeout: ms }).catch(() => {});
      return this.values();
    },
    /** SAP saves the filters in the address a moment after they change, and then puts the keyboard back in its first box: what is typed before that ends up there. */
    async settled() {
      let was = '';
      for (let i = 0, same = 0; i < 40 && same < 5; i++) {
        const now = await p.evaluate(() => location.hash);
        same = now === was && /sap-iapp-state=/.test(now) ? same + 1 : 0;
        was = now;
        await p.waitForTimeout(300);
      }
    },
    async values() { return `${await box('AcademicYear').inputValue()} | ${await box('AcademicPeriod').inputValue()}`; },
    conditions: () => p.evaluate((b) => { const c = sap.ui.require('sap/ui/core/Element').registry.get(b).getConditions(); return ['AcademicYear', 'AcademicPeriod'].map((n) => (c[n] || []).map((x) => x.values[0]).join()).join(); }, BAR)
  };
}

const groups = {
  async opening() {
    const w = await world();
    await w.open();
    const v = await w.filled();
    check('Schedule of Classes opens with the year and quarter filled in', v === '2026/2027 | Winter Quarter', v);
    check('...the values TSS searches with, not just words in the boxes', (await w.conditions()) === '2026,3', await w.conditions());
    await w.p.waitForTimeout(800);
    check('...and nothing is searched until you do', w.searches.length === 0, w.searches.join());
    if (shots) await w.p.screenshot({ path: path.join(shots, 'schedule.png') });
    await w.p.locator(`[id="${BAR}-btnSearch"]`).click();
    await w.p.waitForFunction(() => /Example Studies/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    check('...then "Go" searches in that quarter', w.searches.some((s) => /AcademicYear eq '2026' and AcademicPeriod eq '3'/.test(s)), w.searches.join());

    // Yours stays yours.
    await w.settled();
    await w.box('AcademicPeriod').fill('Fall Quarter');
    await w.box('AcademicPeriod').press('Tab');
    await w.p.waitForTimeout(1500);
    check('a quarter you pick stays', (await w.values()) === '2026/2027 | Fall Quarter' && (await w.conditions()) === '2026,2', `${await w.values()} ${await w.conditions()}`);
    for (const n of ['AcademicYear', 'AcademicPeriod']) { await w.box(n).fill(''); await w.box(n).press('Tab'); }
    await w.p.waitForTimeout(1500);
    check('boxes you empty stay empty', (await w.conditions()) === ',', `${await w.values()} ${await w.conditions()}`);

    await w.p.evaluate(() => { location.hash = '#YStudent-myHolds'; });
    await w.box('AcademicYear').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
    await w.p.waitForTimeout(1000);
    await w.open('#YSchedule-view');
    const again = await w.filled();
    check('the next time you open it, they are filled in again', again === '2026/2027 | Winter Quarter', again);
    check('no errors on the page', w.errors.length === 0, w.errors.join().slice(0, 300));
    await w.ctx.close();
  },
  async comingBack() {
    const w = await world();
    await w.open();
    await w.filled();
    await w.settled();
    await w.box('AcademicPeriod').fill('Fall Quarter');
    await w.box('AcademicPeriod').press('Tab');
    await w.p.locator(`[id="${BAR}-btnSearch"]`).click();
    await w.p.waitForFunction(() => /sap-iapp-state=/.test(location.hash), null, { timeout: 10000 }).catch(() => {});
    await w.p.waitForTimeout(1500);
    const at = await w.p.evaluate(() => location.hash);
    const mine = await w.conditions();
    await w.p.evaluate(() => { location.hash = '#YStudent-myHolds'; });
    await w.box('AcademicYear').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
    await w.p.waitForTimeout(1000);
    await w.p.goBack();
    await w.box('AcademicPeriod').waitFor({ timeout: 45000 });
    await w.p.waitForTimeout(4500);
    check('going back to a search you made keeps your quarter', mine === '2026,2' && /sap-iapp-state=/.test(at) && (await w.conditions()) === mine, `${at} ${mine} -> ${await w.values()} ${await w.conditions()}`);
    await w.ctx.close();
  },
  async slowStart() {
    // From a recording on a phone: the first time the page opened, both boxes stayed empty.
    const w = await world({ broken: 900 });
    await w.open();
    const v = await w.filled(9000);
    check('when TSS cannot say its terms yet, they are filled in as soon as it can', v === '2026/2027 | Winter Quarter' && (await w.conditions()) === '2026,3', `${v} ${await w.conditions()}`);
    await w.ctx.close();
    const x = await world();
    await x.p.addInitScript((b) => { // TSS clears the boxes once, right after they are filled
      const t = setInterval(() => {
        const bar = window.sap && sap.ui.require && sap.ui.require('sap/ui/core/Element') && sap.ui.require('sap/ui/core/Element').registry.get(b);
        if (!bar || ['AcademicYear', 'AcademicPeriod'].some((n) => !(bar.getConditions()[n] || []).length)) return;
        clearInterval(t);
        window.cleared = true;
        const api = (() => { let v = bar; while (!v.getController) v = v.getParent(); return v.getController().getExtensionAPI(); })();
        api.setFilterValues('AcademicYear', 'EQ', []);
        api.setFilterValues('AcademicPeriod', 'EQ', []);
      }, 5);
    }, BAR);
    await x.open();
    await x.p.waitForFunction(() => window.cleared, null, { timeout: 15000 }).catch(() => {});
    await x.p.waitForTimeout(3000);
    check('...and again when TSS clears them while it opens', (await x.p.evaluate(() => window.cleared)) === true && (await x.conditions()) === '2026,3', await x.conditions());
    await x.ctx.close();
  },
  // Any one step that never answers must not keep the boxes empty.
  async stuck() {
    const goes = async (w, name) => {
      const v = await w.filled(12000);
      const c = await w.conditions();
      await w.settled();
      await w.p.locator(`[id="${BAR}-btnSearch"]`).click();
      await w.p.waitForFunction(() => /Example Studies/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
      check(name, v === '2026/2027 | Winter Quarter' && c === '2026,3' && w.searches.some((s) => /AcademicYear eq '2026' and AcademicPeriod eq '3'/.test(s)), `${v} ${c} ${await w.p.evaluate(() => document.documentElement.getAttribute('data-tssp-term'))}`);
    };
    const patch = (code) => async (w) => { await w.p.addInitScript(code); return w; };
    await Promise.all([
      world({ silent: true }).then(async (w) => { await w.open(); await goes(w, 'TSS never answers which terms it has: filled in all the same, and "Go" searches with them'); await w.ctx.close(); }),
      world().then(patch(() => {
        const t = setInterval(() => {
          const X = window.sap && sap.ui.require && sap.ui.require('sap/fe/templates/ListReport/ExtensionAPI');
          if (!X) return;
          clearInterval(t);
          X.prototype.setFilterValues = () => new Promise(() => {});
        }, 1);
      })).then(async (w) => { await w.open(); await goes(w, 'SAP\'s call for it never answers: the same'); await w.ctx.close(); })
    ]);
  },
  async updated() {
    // TS+ is updated while a TSS tab is open. Chrome cuts the copy in that tab off from what TS+ saved.
    const w = await world({ passes: pass('2026/2027 spring') });
    await w.p.goto('https://tss.ucsd.edu/fiori#YStudent-myHolds');
    await w.p.waitForFunction(() => /My Holds/.test(document.body.innerText), null, { timeout: 45000 });
    await w.p.waitForTimeout(800);
    const ext = await w.ctx.newPage();
    await ext.goto('chrome://extensions/');
    await ext.evaluate(async (id) => {
      await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
      await chrome.developerPrivate.reload(id, { failQuietly: false });
    }, new URL(w.sw.url()).host);
    await w.p.bringToFront();
    await w.p.waitForTimeout(1500);
    await w.open();
    const v = await w.filled(8000);
    check('a tab left open while TS+ was updated: still filled in, with your pass\'s quarter', v === '2026/2027 | Spring Quarter', v);
    await w.p.reload();
    await w.box('AcademicPeriod').waitFor({ timeout: 45000 });
    const again = await w.filled(9000);
    check('...and after reloading it', again === '2026/2027 | Spring Quarter', again);
    await w.ctx.close();
  },
  // From a recording of the real site: TSS looks up its own quarter while the page opens and stores it in the filter bar,
  // where the boxes do not show it. They stayed blank on the first visit, when that came before TSS's lists.
  async tssStoresItsOwn() {
    const tss = (year, term, after) => (w) => w.p.addInitScript(([b, y, t, ms]) => {
      const look = setInterval(() => {
        const bar = window.sap && sap.ui.require && sap.ui.require('sap/ui/core/Element') && sap.ui.require('sap/ui/core/Element').registry.get(b);
        if (!bar) return;
        clearInterval(look);
        const is = (v) => [{ operator: 'EQ', values: [v], isEmpty: null, validated: 'Validated' }];
        bar.initialized().then(() => setTimeout(() => { bar.setFilterConditions({ ...bar.getFilterConditions(), AcademicYear: is(y), AcademicPeriod: is(t) }); window.tssStored = true; }, ms));
      }, 1);
    }, [BAR, year, term, after]).then(() => w);
    const goes = (name) => async (w) => {
      await w.open();
      await w.filled(9000);
      await w.p.waitForFunction(() => window.tssStored, null, { timeout: 9000 }).catch(() => {});
      await w.p.waitForTimeout(2500);
      const [v, c] = [await w.values(), await w.conditions()];
      await w.p.locator(`[id="${BAR}-btnSearch"]`).click();
      await w.p.waitForFunction(() => /Example Studies/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
      check(name, v === '2026/2027 | Winter Quarter' && c === '2026,3' && w.searches.length > 0 && w.searches.every((s) => /AcademicYear eq '2026' and AcademicPeriod eq '3'/.test(s)), `${v} ${c} ${w.searches.length} ${await w.p.evaluate(() => document.documentElement.getAttribute('data-tssp-term'))}`);
      await w.ctx.close();
    };
    await Promise.all([
      world({ slow: 500 }).then(tss('2026', '3', 0)).then(goes('TSS stores its quarter before the lists are there: the boxes show it')),
      world({ slow: 500 }).then(tss('2025', '2', 0)).then(goes('...another quarter than yours: yours is shown and searched')),
      world().then(tss('2025', '2', 900)).then(goes('...and when TSS stores it after yours is filled in'))
    ]);
  },
  async passes() {
    const w = await world({ passes: pass('2026/2027 spring', LATER - 1000), options: { viewport: { width: 412, height: 780 }, hasTouch: true, args: ['--touch-events=enabled'] } });
    await w.open();
    const v = await w.filled();
    check('phone: with your next pass known, it is that pass\'s quarter', v === '2026/2027 | Spring Quarter', v);
    if (shots) await w.p.screenshot({ path: path.join(shots, 'schedule-phone.png') });
    await w.ctx.close();
  },
  async notOffered() {
    const w = await world({ years: YEARS.slice(0, 2), passes: pass('2027/2028 fall') });
    await w.open();
    await w.p.waitForTimeout(3000);
    check('a year TSS does not offer yet: both boxes are left alone', (await w.conditions()) === ',', `${await w.values()} ${await w.conditions()}`);
    await w.ctx.close();
  }
};
await Promise.all(Object.values(groups).map((g) => g().catch((e) => check(`${g.name} ran`, false, String(e).slice(0, 400)))));
done();
