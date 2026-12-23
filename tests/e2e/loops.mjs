// TS+ reloads the tab when TSS opened the wrong or a broken page. It must never keep doing so
// (src/content/features/stuck.js, src/content/main-world.js). Run after `npm run build`:
// node tests/e2e/loops.mjs
import { launch, quicker, check, done } from './common.mjs';

/** Opens the home page, runs `each` in the page on every load, and counts the loads over `ms`. */
async function loads({ ext, each, ms, hash = '#YStudent-Overview' }) {
  const { ctx } = await launch({ ext });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('tssp-home', 'YStudent-Overview'); // TS+ has learned where home is
    sessionStorage.setItem('loads', String(Number(sessionStorage.getItem('loads') || 0) + 1));
  });
  await page.addInitScript(each);
  await page.goto(`https://tss.ucsd.edu/fiori${hash}`);
  await page.waitForTimeout(ms);
  const count = await page.evaluate(() => Number(sessionStorage.getItem('loads')));
  const offer = await page.evaluate(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.toasts')?.textContent || '');
  await ctx.close();
  return { count, offer };
}

await Promise.all([
  // TSS shows My Home in place of the Student Overview and sends the address back to its own start page.
  loads({ ms: 14000, each: () => {
    addEventListener('load', () => {
      const home = document.createElement('div');
      home.id = '__renderer0---homeApp-component---myhome';
      home.style.cssText = 'position:fixed;inset:60px 0 0;background:#fff';
      home.textContent = 'My Home';
      document.body.append(home);
      setTimeout(() => { location.hash = '#Shell-home'; }, 400);
    });
  } }).then((r) => {
    check('TSS going back to My Home on every load does not reload the tab over and over', r.count <= 4, JSON.stringify(r));
    check('...after three reloads TS+ offers a button instead', /Reload/.test(r.offer), JSON.stringify(r));
  }),
  // A page that is fine for a while and then breaks, every time.
  loads({ ext: quicker('src/content/features/stuck.js', { FINE_MS: 300 }), ms: 22000, each: () => {
    addEventListener('load', () => {
      const app = document.createElement('div');
      app.id = 'application-YStudent-Overview-component';
      app.style.cssText = 'position:fixed;top:60px;left:0;width:300px;height:300px';
      document.body.append(app);
      setTimeout(() => document.documentElement.setAttribute('data-tssp-app-crashed', `${Date.now()} YStudent-Overview`), 900);
    });
  } }).then((r) => {
    check('a page that breaks again a while after each reload is not reloaded forever', r.count <= 9, JSON.stringify(r));
    check('...in the end TS+ offers a button instead', /Reload/.test(r.offer), JSON.stringify(r));
  })
]);
done();
