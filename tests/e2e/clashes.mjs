// TS+ and TSS getting in each other's way, and TS+'s own parts (0.22.4), after clicks in an unlucky order.
// What needs SAP's real controls is in launchpad.mjs. Usage: node tests/e2e/clashes.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launch, check, done, here } from './common.mjs';

const root = (p, sel) => p.evaluate((s) => document.getElementById('tssplus-root')?.shadowRoot.querySelector(s)?.textContent || '', sel);
const open = async (ctx, url, ready = 'tssp-tables') => {
  const p = await ctx.newPage();
  await p.goto(`https://tss.ucsd.edu/${url}`);
  await p.waitForFunction((c) => document.documentElement.classList.contains(c), ready);
  await p.waitForTimeout(500);
  return p;
};

const cases = {
  async search() {
    const { ctx } = await launch({});
    const p = await open(ctx, 'fiori#YStudent-Overview');
    await p.keyboard.press('Control+k');
    await p.keyboard.type('cse 12');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(200);
    const own = await p.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.pal input')?.value);
    check('a course code typed in TS+\'s own search is left alone', own === 'cse 12' && !/Searching/.test(await root(p, '.toasts')), own);
    await p.keyboard.press('Escape');
    await p.evaluate(() => {
      const bar = document.createElement('div');
      bar.innerHTML = '<input id="mine">' + ['Enroll / Save', 'Drop', 'Submit', 'Enrollment Help'].map((t) => `<button class="sapMBtn" style="width:160px;height:30px" onclick="window.pressed='${t}'"><span class="sapMBtnContent">${t}</span></button>`).join('');
      document.body.prepend(bar);
    });
    await p.focus('#mine');
    const found = {};
    for (const words of ['enroll / save', 'drop', 'submit', 'enrollment help']) {
      await p.keyboard.press('Control+k');
      await p.keyboard.type(words);
      found[words] = await p.evaluate((w) => [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('.pal li')].some((l) => l.textContent.toLowerCase().includes(w)), words);
      await p.keyboard.press('Escape');
    }
    check('buttons that enroll, drop or submit are never search results; others still are', JSON.stringify(Object.values(found)) === '[false,false,false,true]', JSON.stringify(found));
    await p.keyboard.type('x');
    check('closing the search puts you back in the box you were typing in', (await p.inputValue('#mine')) === 'x');
    await ctx.close();
  },

  async enrollmentPage() {
    const { ctx } = await launch({});
    const p = await open(ctx, 'fiori#ZUSModule-display&/Detail/EventPackage/SM/1/0/2026/3');
    await p.evaluate(() => {
      const f = (l, v, b) => `<div class="sapMFlexBox sapMVBox sapMFlexItem"><div class="sapMFlexItem"><span class="sapMLabel">${l}</span></div><div class="sapMFlexBox sapMHBox sapMFlexItem"><span class="sapMObjStatus"><span class="sapMObjStatusText">${v}</span></span>${b ? '<button class="sapMBtn" onclick="window.opened++">v</button>' : ''}</div></div>`;
      const d = document.createElement('div');
      d.className = 'sapUxAPObjectPageLayout';
      d.innerHTML = `<div class="sapUxAPObjectPageHeaderContent"><div class="sapMFlexBox">${f('Course', 'ABC-125')}${f('Credits', '4')}${f('Grading Option', 'Letter Grade', 1)}</div></div><div class="sapUxAPObjectPageFooter"><div class="sapMTB"><button class="sapMBtn"><span class="sapMBtnContent">Enroll / Save</span></button></div></div>`;
      document.body.prepend(d);
    });
    await p.waitForSelector('[data-tssp-pick]');
    const redrawn = await p.evaluate(async () => { // UI5 keeps the element and takes away what it did not put there; nothing else on the page changes
      const row = document.querySelector('[data-tssp-pick]');
      row.removeAttribute('data-tssp-pick');
      await new Promise((r) => { requestAnimationFrame(r); });
      return row.hasAttribute('data-tssp-pick');
    });
    check('a mark SAP takes away is back before the next picture on screen', redrawn);
    const times = await p.evaluate(() => { window.opened = 0; document.querySelector('[data-tssp-pick] .sapMObjStatusText').click(); return window.opened; });
    check('...and a tap on Grading Option still opens it once, not twice', times === 1, String(times));
    await ctx.close();
  },

  async leftEarly() {
    const { ctx } = await launch({});
    const p = await open(ctx, 'pages#YStudent-myHolds');
    const visit = (leave) => p.evaluate(async (away) => {
      const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
      document.getElementById('x-mymodList-ul')?.remove();
      window.went = 'none';
      sessionStorage.setItem('tssp-open-course', JSON.stringify({ code: 'ABC 101', q: '2027-1', at: Date.now() })); // a course clicked on the home page
      location.hash = '#ZUSModule-display?TileType=MYMOD&/MyModules';
      await wait(300);
      if (away) {
        location.hash = '#YStudent-myHolds';
        await wait(300);
        location.hash = '#ZUSModule-display?TileType=MYMOD&/MyModules';
      }
      const ul = document.createElement('ul');
      ul.id = 'x-mymodList-ul';
      ul.innerHTML = ['ABC-101', 'ABC-102'].map((c) => `<li class="sapMLIB sapMObjLItem" onclick="window.went='${c}'"><div class="sapMObjectAttributeDiv">${c} (P-001-001)</div><div class="sapMObjectAttributeDiv">Winter Quarter 2026/2027</div><span class="sapMObjStatusText">Enrolled</span></li>`).join('');
      document.body.prepend(ul);
      await wait(900);
      return window.went;
    }, leave);
    const got = [await visit(false), await visit(true)];
    check('a course clicked on the home page opens, but not on a later visit after you left', got.join() === 'ABC-101,none', got.join());
    await ctx.close();
  },

  async reloadWhileEnrolling() {
    const { ctx, sw } = await launch({});
    const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
    await ctx.route('https://tss.ucsd.edu/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: mock }));
    await sw.evaluate(() => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }],
      passClasses: [{ key: '/Detail/EventPackage/SM/125/0/2026/3', hash: 'ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/125/0/2026/3/?', code: 'ABC-125', title: 'Example', grading: 'Letter Grade', term: '2026/2027 winter' }] }));
    const p = await open(ctx, 'fiori#Shell-home');
    await p.locator('.tssp-pass-go').click();
    await p.waitForFunction(() => document.querySelector('.tssp-pass-row').dataset.state === 'pressed', null, { timeout: 20000 });
    await p.evaluate(() => {
      window.sameLoad = true;
      const d = document.createElement('div');
      d.className = 'sapMDialogError';
      d.style.cssText = 'position:fixed;top:0;width:200px;height:60px';
      d.textContent = 'Failed to load UI5 component for navigation intent';
      document.body.append(d);
    });
    await p.waitForFunction(() => window.sameLoad && document.querySelector('.tssp-pass-row')?.dataset.state === 'enrolled', null, { timeout: 20000 }).catch(() => {});
    const stayed = await p.evaluate(() => window.sameLoad === true && document.querySelector('.tssp-pass-row')?.dataset.state);
    check('TS+ does not reload a broken page while it is enrolling you there', stayed === 'enrolled', String(stayed));
    await p.waitForFunction(() => !window.sameLoad, null, { timeout: 8000 }).catch(() => {});
    check('...and does right after', (await p.evaluate(() => window.sameLoad)) !== true);
    await ctx.close();
  },

  async homeTiles() {
    const { ctx } = await launch({ viewport: { width: 412, height: 915 }, hasTouch: true });
    const p = await open(ctx, 'fiori#YStudent-Overview', 'tssp-ovpflow');
    await p.waitForSelector('[data-tssp-copy]');
    const r = await p.evaluate(async () => {
      const wait = (ms) => new Promise((z) => { setTimeout(z, ms); });
      const names = () => [...document.querySelectorAll('[data-tssp-copy]')].map((e) => e.getAttribute('data-tssp-copy')).join();
      const before = names();
      const icon = document.querySelector('li:not([data-tssp-copy]) [data-tssp-tile-icon]');
      icon.removeAttribute('data-tssp-tile-icon'); // UI5 draws a tile's picture again
      await wait(400);
      document.querySelector('[data-tssp-copy]').remove();
      await wait(600);
      return { icon: icon.hasAttribute('data-tssp-tile-icon'), same: names() === before };
    });
    check('home page: a tile keeps its look when SAP draws its picture again', r.icon, JSON.stringify(r));
    check('home page: tiles from More Links stay in the same order', r.same, JSON.stringify(r));
    await ctx.close();
  }
};
await Promise.all(Object.entries(cases).map(([name, run]) => run().catch((e) => check(`${name} ran`, false, e.message.slice(0, 300)))));
done();
