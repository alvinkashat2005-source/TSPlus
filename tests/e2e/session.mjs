// Coming back to TSS, and TS+'s own hidden pages staying out of everything else.
// Run after `npm run build`: node tests/e2e/session.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, quicker, here, check, done } from './common.mjs';

const { ctx, sw } = await launch();
const local = (key) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
const toasts = (p) => p.evaluate(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.toasts')?.textContent || '');

const shared = [
  async () => {
    // The page's title arrives a moment after its address, as in TSS.
    const page = await ctx.newPage();
    await page.goto('https://tss.ucsd.edu/shell#YSchedule-view');
    await page.waitForFunction(() => document.getElementById('tssplus-root'));
    const visit = async (hash, title) => {
      await page.evaluate(([h, t]) => { location.hash = h; setTimeout(() => { document.querySelector('#shellAppTitle, .sapUshellAppTitle').textContent = t; document.title = t; }, 500); }, [hash, title]);
      await page.waitForTimeout(3200);
    };
    await visit('#YSchedule-view?a=1', 'Schedule of Classes');
    await visit('#YStudent-myHolds', 'My Holds');
    const last = await local('lastLocation');
    check('the last page is remembered with its own title', /#YStudent-myHolds$/.test(last.href) && last.title === 'My Holds', JSON.stringify(last));
    await page.evaluate(() => { location.hash = '#YTEA-studentView'; });
    await page.waitForTimeout(250);
    check('...and never with the title of the page before', (await local('lastLocation')).title !== 'My Holds', JSON.stringify(await local('lastLocation')));
    check('...and its address at once, should the session end right there', /#YTEA-studentView$/.test((await local('lastLocation')).href), JSON.stringify(await local('lastLocation')));
    await page.close();
  },
  async () => {
    const page = await ctx.newPage();
    const dialog = (text) => page.evaluate((t) => {
      const d = document.createElement('div');
      d.className = 'sapMDialog';
      d.textContent = t;
      document.body.append(d);
    }, text);
    // SAP's message for an edit that was open too long. You are still signed in.
    await page.goto('https://tss.ucsd.edu/fiori#YStudent-myPersonalDetails');
    await page.waitForFunction(() => document.getElementById('tssplus-root'));
    await dialog('Session Expired Your editing session has expired. Any unsaved changes have been lost. Choose OK to go back to the previous page. OK');
    await page.waitForTimeout(700);
    check('an edit that timed out is not a sign-out', !/session expired/i.test(await toasts(page)), await toasts(page));
    // Signed out on a page: signing in again leads back to it. On the home page: to the home page.
    await ctx.route('https://sis.ucsd.edu/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Sign in</h1>' }));
    const signBackIn = async (from) => {
      await page.goto('about:blank');
      await page.goto(`https://tss.ucsd.edu/fiori${from}`);
      await page.waitForFunction(() => document.getElementById('tssplus-root'));
      await page.waitForTimeout(2000);
      await sw.evaluate(async () => { const { lastLocation: l } = await chrome.storage.local.get('lastLocation'); if (/myHolds/.test(l.href)) await chrome.storage.local.set({ lastLocation: { ...l, at: Date.now() - 3 * 864e5 } }); });
      await dialog('Your session expired due to inactivity. Reload the page to continue working.');
      await page.waitForFunction(() => /Sign back in/.test(document.getElementById('tssplus-root').shadowRoot.textContent), null, { timeout: 4000 }).catch(() => {});
      await page.evaluate(() => [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('.toast button')].find((b) => b.textContent === 'Sign back in').click());
      await page.waitForURL('https://sis.ucsd.edu/**', { timeout: 5000 });
      await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
      await page.waitForTimeout(1500);
      return page.evaluate(() => location.hash);
    };
    await sw.evaluate(() => chrome.storage.local.set({ lastLocation: { href: 'https://tss.ucsd.edu/fiori#YStudent-myHolds', title: 'My Holds', at: 1 } }));
    const home = await signBackIn('#Shell-home');
    check('"Sign back in" on the home page leads to the home page, not to a page from days ago', !/myHolds/.test(home), home);
    const back = await signBackIn('#YTEA-studentView');
    check('"Sign back in" on another page leads back to that page', back === '#YTEA-studentView', back);
    await page.close();
  }
];
const slowRun = (async () => {
    // A slow enrollment in TS+'s hidden page: the home page itself is not loading.
    const slow = quicker('src/content/features/watchdog.js', {});
    const file = path.join(slow, 'src/content/features/watchdog.js');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('this.limit = 25 * 1000;', 'this.limit = 1500;'));
    const { ctx: c2, sw: sw2 } = await launch({ ext: slow });
    const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
    await c2.route('https://tss.ucsd.edu/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: mock }));
    await sw2.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }],
      passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'Example', grading: 'Letter Grade', term: '2026/2027 winter' }] }));
    const page = await c2.newPage();
    await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
    await page.evaluate(() => localStorage.setItem('mockSay', JSON.stringify({ 125: { loadMs: 4500, answerMs: 5000 } })));
    await page.waitForSelector('.tssp-pass-go', { timeout: 8000 });
    await page.locator('.tssp-pass-go').click();
    await page.waitForTimeout(4000);
    check('a slow enrollment out of sight does not say "TSS may be stuck"', !/may be stuck/.test(await toasts(page)), await toasts(page));
    await page.waitForFunction(() => document.querySelector('.tssp-pass-row').getAttribute('data-state') === 'pressed', null, { timeout: 9000 }).catch(() => {});
    await page.keyboard.press('Control+k');
    await page.keyboard.type('enroll / save');
    await page.waitForTimeout(400);
    const found = await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.textContent.match(/Enroll \/ Save/g) || []);
    check('...and its buttons are not in TS+\'s search', found.length === 0, JSON.stringify(found));
    await c2.close();
})();
// "Keep me signed in" asks TSS for its page every few minutes (here every half second), and stops when it is off.
const keepRun = (async () => {
  const often = quicker('src/content/features/session.js', {});
  const file = path.join(often, 'src/content/features/session.js');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('8 * 60 * 1000', '500'));
  const { ctx: c3, setSettings } = await launch({ ext: often });
  const page = await c3.newPage();
  await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await page.waitForFunction(() => document.getElementById('tssplus-root'));
  let asked = 0;
  page.on('request', (r) => { if (r.resourceType() === 'fetch' && r.url() === 'https://tss.ucsd.edu/fiori') asked++; });
  const count = async (ms) => { asked = 0; await page.waitForTimeout(ms); return asked; };
  const on = await count(2200);
  await setSettings({ keepAlive: false });
  await page.waitForTimeout(700);
  const off = await count(1800);
  await setSettings({ keepAlive: true });
  await page.waitForTimeout(700);
  const again = await count(1800);
  check('"Keep me signed in" works while it is on, stops when off, and starts again', on >= 2 && off === 0 && again >= 2, JSON.stringify([on, off, again]));
  await c3.close();
})();
for (const part of shared) await part();
await slowRun;
await keepRun;
await ctx.close();
done();
