// The page that asks before TS+ starts (src/popup/welcome.html): off until you agree, on at once when you do.
// Run after `npm run build`: node tests/e2e/welcome.mjs [screenshotDir]
import fs from 'node:fs';
import path from 'node:path';
import { launch, quicker, extPath, shots, check, done } from './common.mjs';

const { ctx, sw } = await launch({ fresh: true });
const id = new URL(sw.url()).host;
const welcomeAt = `chrome-extension://${id}/src/popup/welcome.html`;
const asks = () => ctx.pages().filter((p) => p.url() === welcomeAt);
for (let i = 0; i < 40 && !asks().length; i++) await new Promise((r) => { setTimeout(r, 100); });
await new Promise((r) => { setTimeout(r, 600); });
check('the page opens once, by itself, when TS+ is installed', asks().length === 1, String(asks().length));
const welcome = asks()[0];
await welcome.waitForSelector('#yes');
const text = await welcome.evaluate(() => document.getElementById('ask').innerText);
check('it says what TS+ reads, keeps and sends, before the button', /student number/.test(text) && /grades/.test(text) && /never receives/.test(text) && /RateMyProfessors/.test(text) && /stays off until you agree/.test(text));
check('...with a link to the privacy policy', await welcome.evaluate(() => [...document.querySelectorAll('a')].some((a) => /\/PRIVACY\.md$/.test(a.href))));
check('the toolbar button says OFF', await sw.evaluate(() => chrome.action.getBadgeText({})) === 'OFF');
if (shots) for (const [name, width, height] of [['computer', 1280, 860], ['phone', 390, 844]]) {
  await welcome.setViewportSize({ width, height });
  await welcome.screenshot({ path: path.join(shots, `welcome-${name}.png`), fullPage: true });
}

// Off: TSS is as it was, and nothing is read, kept or sent.
let asked = 0;
await ctx.unroute('https://www.ratemyprofessors.com/**');
await ctx.route('https://www.ratemyprofessors.com/**', (r) => { asked++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"newSearch":{"teachers":{"edges":[]}}}}' }); });
const tss = await ctx.newPage();
const errors = [];
tss.on('pageerror', (e) => errors.push(e.message));
const marks = () => tss.evaluate(() => ({ root: Boolean(document.getElementById('tssplus-root')), classes: [...document.documentElement.classList].filter((c) => c.startsWith('tssp')), its: [...document.body.querySelectorAll('*')].filter((e) => /tssp/i.test(`${e.id} ${e.getAttribute('class')}`)).length, off: document.documentElement.hasAttribute('data-tssp-off'), home: localStorage.getItem('tssp-home'), title: (() => { const t = document.createElement('div'); t.id = 'shellAppTitle'; document.body.append(t); const v = getComputedStyle(t).pointerEvents; t.remove(); return v; })() }));
await tss.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
await tss.waitForTimeout(2500);
const before = await marks();
check('until then TSS is left alone', before.off && !before.root && !before.classes.length && !before.its && before.home === null && before.title === 'auto', JSON.stringify(before));
const pages = await ctx.newPage();
await pages.goto('https://tss.ucsd.edu/pages#YSchedule-view');
await pages.waitForTimeout(2000);
await pages.keyboard.press('Control+k');
await pages.waitForTimeout(400);
check('...no shortcuts, and no instructor is looked up', !(await pages.evaluate(() => Boolean(document.getElementById('tssplus-root')))) && asked === 0, String(asked));
await sw.evaluate(() => chrome.storage.sync.set({ settings: { reminders: [{ id: 'abc12345', label: 'First pass', at: '2099-11-10T21:50:00.000Z' }] } }));
await tss.waitForTimeout(500);
check('...no reminders are set, and nothing is saved', (await sw.evaluate(() => chrome.alarms.getAll())).length === 0 && Object.keys(await sw.evaluate(() => chrome.storage.local.get(null))).length === 0, JSON.stringify(await sw.evaluate(() => chrome.storage.local.get(null))));

// The toolbar popup has no settings yet, only the way to the page.
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${id}/src/popup/popup.html`);
await popup.waitForSelector('#off:not([hidden])');
check('the popup says that TS+ is off, without settings', await popup.evaluate(() => document.getElementById('settings').childNodes.length === 0 && !document.getElementById('settings').shadowRoot));
if (shots) {
  await popup.setViewportSize({ width: 380, height: 260 });
  await popup.screenshot({ path: path.join(shots, 'welcome-popup.png') });
}
const [second] = await Promise.all([ctx.waitForEvent('page'), popup.click('#welcome')]);
await second.waitForSelector('#no');
await second.waitForSelector('#ask:not([hidden])');
await Promise.all([second.waitForEvent('close'), second.click('#no').catch(() => {})]);
check('"Not now" closes the page and leaves TS+ off', (await marks()).off);

// On: the tabs that are open start without a reload.
await tss.evaluate(() => { window.__same = true; });
await welcome.click('#yes');
await welcome.waitForSelector('#on:not([hidden])');
await tss.waitForFunction(() => document.documentElement.classList.contains('tssp-athome'), null, { timeout: 8000 }).catch(() => {});
await tss.waitForTimeout(1200);
const after = await marks();
check('agreeing turns TS+ on in the tabs that are open, without a reload', !after.off && after.classes.length > 3 && after.home === 'YStudent-Overview' && after.title === 'none' && await tss.evaluate(() => window.__same), JSON.stringify(after));
for (let i = 0; i < 40 && !asked; i++) await pages.waitForTimeout(100);
check('...and only now are instructors looked up', asked > 0, String(asked));
check('the page says so', /TS\+ is on/.test(await welcome.evaluate(() => document.body.innerText)) && !(await welcome.isVisible('#ask')));
check('the button no longer says OFF, and reminders are set', await sw.evaluate(() => chrome.action.getBadgeText({})) === '' && (await sw.evaluate(() => chrome.alarms.getAll())).length === 2);
await popup.waitForFunction(() => document.getElementById('settings').shadowRoot || document.getElementById('settings').childNodes.length);
check('the popup shows the settings', !(await popup.isVisible('#off')));
if (shots) await welcome.screenshot({ path: path.join(shots, 'welcome-on.png') });
await tss.reload();
await tss.waitForTimeout(1500);
check('it is remembered', !(await marks()).off && (await marks()).root === after.root && !errors.length, errors.join());
await ctx.close();

// From a version that did not ask yet: everything saved stays, TS+ asks once and then goes on.
{
  const dir = quicker('src/shared/settings.js', {});
  const file = path.join(dir, 'manifest.json');
  const now = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...now, version: '0.22.17' }));
  const w = await launch({ ext: dir, fresh: true });
  await w.sw.evaluate(() => chrome.storage.local.set({ planner: { v: 3, courses: [], syncs: {} }, passClasses: [{ key: 'k', hash: 'h', code: 'ABC-125' }] }));
  const its = new URL(w.sw.url()).host;
  await new Promise((r) => { setTimeout(r, 800); });
  for (const p of w.ctx.pages()) if (/welcome/.test(p.url())) await p.close();
  fs.writeFileSync(file, JSON.stringify(now));
  const ext = await w.ctx.newPage();
  await ext.goto('chrome://extensions/');
  await ext.evaluate(async (i) => {
    await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });
    await chrome.developerPrivate.reload(i, { failQuietly: false });
  }, its);
  let page = null;
  for (let i = 0; i < 60 && !page; i++) {
    await ext.waitForTimeout(150);
    page = w.ctx.pages().find((p) => /welcome\.html/.test(p.url()));
  }
  check('an update from a version that did not ask opens the page too', Boolean(page));
  if (page) {
    await page.click('#yes');
    await page.waitForSelector('#on:not([hidden])');
    const kept = await page.evaluate(() => chrome.storage.local.get(null));
    check('...and what was saved is still there', kept.planner.v === 3 && kept.passClasses[0].code === 'ABC-125' && Boolean(kept.agreed), JSON.stringify(kept));
  }
  await w.ctx.close();
}
done();
