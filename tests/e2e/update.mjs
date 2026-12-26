// Updating TS+ in place: an older version with what it saved is replaced by this one, as the browser does.
// Run after `npm run build`: node tests/e2e/update.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, quicker, extPath, check, done } from './common.mjs';

const dir = quicker('src/shared/settings.js', {}); // a copy, posing as an older version
const file = path.join(dir, 'manifest.json');
const now = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'));
fs.writeFileSync(file, JSON.stringify({ ...now, version: '0.19.7' }));

const { ctx, sw } = await launch({ ext: dir });
await sw.evaluate(async () => {
  // As 0.19.7 left it: switches that are gone, an old theme, hidden cards, the button's place, collected pages.
  await chrome.storage.sync.set({ settings: { theme: 'invert', textScale: 112, density: 'cozy', planner: false, rmp: false, mainCampusMode: false,
    reminders: [{ id: 'abc12345', label: 'First pass', at: '2099-11-10T21:50:00.000Z' }], quarterStart: '2027-01-04', quarterEnd: '2027-03-12' } });
  await chrome.storage.local.set({ hiddenItems: ['x'], launcherPos: { x: 1, y: 2 }, collect: { on: true, entries: [{ id: 'v1' }] }, 'collect:v1': 'page text', 'collect-shot:v1': 'data:image/jpeg;base64,AA==',
    planner: { v: 3, courses: [], syncs: {} }, passClasses: [{ key: 'k', hash: 'h', code: 'ABC-125', state: 'enrolled' }], brandLogo: 'https://tss.ucsd.edu/logo.svg' });
});
fs.writeFileSync(file, JSON.stringify(now));
const id = new URL(sw.url()).host;
// Chromium only keeps an unpacked extension through a reload in developer mode, as on chrome://extensions.
const ext = await ctx.newPage();
await ext.goto('chrome://extensions/');
await ext.evaluate(async (i) => {
  await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
  await chrome.developerPrivate.reload(i, { failQuietly: false });
}, id);
// Asked from TS+'s own settings page, which has the same access as its background worker.
const fresh = await ctx.newPage();
let version = '';
for (let i = 0; i < 40 && version !== now.version; i++) {
  await fresh.waitForTimeout(250);
  version = await fresh.goto(`chrome-extension://${id}/src/popup/options.html`).then(() => fresh.evaluate(() => chrome.runtime.getManifest().version)).catch(() => '');
}
check('the new version takes over', version === now.version, version);
if (version === now.version) {
  await fresh.waitForTimeout(1200);
  const local = await fresh.evaluate(() => chrome.storage.local.get(null));
  check('pages, text and pictures saved by "Collect pages" are deleted', !Object.keys(local).some((k) => /collect|hiddenItems|launcherPos/.test(k)), Object.keys(local).join());
  check('...and nothing else', local.planner.v === 3 && local.passClasses[0].code === 'ABC-125' && local.brandLogo === 'https://tss.ucsd.edu/logo.svg', JSON.stringify(local));
  const alarms = await fresh.evaluate(async () => (await chrome.alarms.getAll()).map((a) => a.name).sort());
  check('reminders are set again', alarms.join() === 'rem|abc12345|1,rem|abc12345|15', alarms.join());
  check('no access to other sites, and none to ask for', JSON.stringify(await fresh.evaluate(() => chrome.permissions.getAll().then((p) => p.origins.sort()))) === '["https://sis.ucsd.edu/*","https://tss.ucsd.edu/*","https://www.ratemyprofessors.com/*"]' &&
    !(await fresh.evaluate(() => chrome.runtime.getManifest().optional_host_permissions)));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await page.waitForFunction(() => document.getElementById('tssplus-root'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(800);
  const seen = await page.evaluate(() => ({ theme: window.__theme, root: Boolean(document.getElementById('tssplus-root')) }));
  check('TS+ starts with the settings kept: the old dark mode is the dark theme now', seen.root && seen.theme === 'sap_horizon_dark' && !errors.length, JSON.stringify([seen, errors]));
  const s = await fresh.evaluate(() => TSSPlusSettings.load());
  check('what was chosen stays, switches that are gone are ignored', s.textScale === 112 && s.mainCampusMode === false && s.reminders.length === 1 && s.quarterStart === '2027-01-04' && !('planner' in s) && !('density' in s), JSON.stringify(s));
}
await ctx.close();

// Tabs that stay open while TS+ is updated. Chrome cuts the copy in them off from what TS+ saved: it goes on
// with what it knows, says to reload, claims nothing it cannot save, and fills Chrome's list of errors with nothing.
{
  const w = await launch({});
  const mockPass = fs.readFileSync(path.join(extPath, 'tests/e2e/mock-pass.html'), 'utf8');
  await w.ctx.route('https://tss.ucsd.edu/passtest**', (r) => r.fulfill({ contentType: 'text/html', body: mockPass }));
  const pkg = (n) => `#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/${n}/00000000/0/0/2026/3/?`;
  const key = '/Detail/EventPackage/SM/225/00000000/0/0/2026/3';
  await w.sw.evaluate((k) => chrome.storage.local.set({ passClasses: [{ key: k, hash: `ZUSModule-display?TileType=MYMOD&${k}/?`, code: 'ABC-225', title: 'E', grading: 'Letter Grade', term: '2026/2027 winter' }] }), key);
  const plus = new URL(w.sw.url()).host;
  const tabs = await Promise.all(['passtest#Shell-home', 'pages#YStudent-myAcademicHistory', 'shell#YStudent-Overview', 'fiori#Shell-home', 'pages#ZTimetable-display'].map(async (u) => {
    const p = await w.ctx.newPage();
    await p.goto(`https://tss.ucsd.edu/${u}`);
    return p;
  }));
  await tabs[0].waitForTimeout(1500);
  const list = await w.ctx.newPage();
  await list.goto('chrome://extensions/');
  await list.evaluate(async (i) => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    await chrome.developerPrivate.updateExtensionConfiguration({ extensionId: i, errorCollection: true });
    await chrome.developerPrivate.reload(i, { failQuietly: false });
  }, plus);
  await list.waitForTimeout(1000);
  const go = async (p, hash, ms) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(ms); };
  const [first, ...rest] = tabs;
  await first.bringToFront();
  await go(first, pkg(160), 1300);
  await first.locator('.tssp-pass-savebtn').click({ timeout: 3000 }).catch(() => {});
  await first.waitForTimeout(600);
  check('a tab open during an update: "Add to pass" does not say it was added', (await first.locator('.tssp-pass-savebtn').count()) === 1 && (await first.locator('.tssp-pass-saved').count()) === 0);
  await go(first, '#YStudent-apptTimes', 800);
  await go(first, '#Shell-home', 1200);
  await first.locator('.tssp-pass-go').first().click({ timeout: 2000 }).catch(() => {});
  await first.waitForTimeout(400);
  const enroll = await first.locator('.tssp-pass-row').first().textContent().catch(() => '');
  check('...Enroll presses nothing and says why', /TS\+ was updated\. Nothing was pressed\./.test(enroll) && !(await first.locator('iframe.tssp-pass-frame').count()), enroll);
  check('...and it says to reload', /TS\+ was updated\. Reload this page/.test((await first.locator('.toast').allTextContents()).join()));
  await Promise.all(rest.map(async (p) => { for (const h of ['#ZTimetable-display', '#YSchedule-view', '#YStudent-Overview']) await go(p, h, 900); }));
  await list.bringToFront();
  const errors = await list.evaluate(async (i) => (await chrome.developerPrivate.getExtensionInfo(i)).runtimeErrors.map((e) => `${e.message} ${(e.stackTrace || []).slice(0, 2).map((x) => x.functionName).join(' < ')}`), plus);
  check('...with nothing in Chrome\'s list of errors', errors.length === 0, `${errors.length} ${errors.slice(0, 3).join(' | ')}`);
  await w.ctx.close();
}
done();
