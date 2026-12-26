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

  // From a recording of the real site: what TSS shows on the way home, step by step.
  async goingHome() {
    const { ctx, setSettings } = await launch({});
    await setSettings({ theme: 'sap_horizon_dark' });
    const p = await open(ctx, 'fiori#YStudent-Overview', 'tssp-ovpflow');
    await p.waitForSelector('[data-tssp-copy]');
    const build = (how) => p.evaluate(async (opts) => {
      const wait = (ms) => new Promise((z) => { setTimeout(z, ms); });
      const layout = document.querySelector('.sapUshellEasyScanLayout');
      const scroller = document.querySelector('.sapFDynamicPageContentWrapper');
      const whole = window.whole || (window.whole = layout.cloneNode(true));
      const place = layout.parentElement;
      layout.remove();
      location.hash = '#YStudent-myHolds';
      await wait(300);
      location.hash = '#YStudent-Overview';
      await wait(60);
      // Bare cards: other titles, "No data", and no classes yet.
      const raw = whole.cloneNode(true);
      raw.querySelectorAll('[class*=tssp-], [data-tssp-copy]').forEach((e) => e.remove());
      for (const e of raw.querySelectorAll('*')) { for (const a of [...e.attributes]) if (/^data-tssp/.test(a.name)) e.removeAttribute(a.name); e.style.removeProperty('display'); e.style.removeProperty('order'); }
      const apps = [...raw.querySelectorAll('.easyScanLayoutItemWrapper')].find((c) => /TSS Apps/.test(c.querySelector('.sapOvpCardTitle')?.textContent || ''));
      const full = apps.cloneNode(true);
      apps.querySelector('.sapOvpCardTitle').textContent = 'Academic Links';
      apps.querySelectorAll('li').forEach((l) => l.remove());
      raw.querySelectorAll('.sapMObjLItem').forEach((l) => l.remove());
      const courses = document.createElement('div');
      courses.className = 'easyScanLayoutItemWrapper';
      courses.id = 'building-courses';
      courses.innerHTML = '<div class="sapOvpBaseCard"><div class="sapOvpCardContentContainer"><figure id="x--idBookModuleView">No modules booked</figure></div></div>';
      raw.querySelector('.sapUshellEasyScanLayoutInner').append(courses);
      document.getElementById('more-room')?.remove();
      const room = document.createElement('div'); // more than fits, so there is something to scroll
      room.id = 'more-room';
      room.style.height = '900px';
      place.append(raw, room);
      const seen = () => new Promise((z) => { requestAnimationFrame(() => requestAnimationFrame(() => z(Number(getComputedStyle(raw).opacity)))); });
      const out = { bare: await seen() };
      scroller.scrollTop = 200; // TSS moves the keyboard to your picture
      await wait(80);
      out.scrolled = scroller.scrollTop;
      if (opts.never) { await wait(2300); out.after = await seen(); return out; }
      // Its pictures: TSS asks for each under a name that does not exist first ("...@2.png"), then for the real one.
      const good = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>');
      const imgs = [...full.querySelectorAll('img')];
      imgs.forEach((i) => { i.src = 'https://tss.ucsd.edu/none@2.png'; });
      apps.replaceWith(full);
      await wait(350);
      out.broken = imgs.length ? await seen() : 'no pictures';
      if (!opts.lost) imgs.forEach((i) => { i.src = good; });
      await wait(400); // it fades in
      out.pictures = await seen();
      await wait(900);
      out.built = await seen();
      out.noClasses = getComputedStyle(courses.querySelector('.sapOvpCardContentContainer')).visibility;
      window.dispatchEvent(new Event('wheel'));
      scroller.scrollTop = 40;
      await wait(80);
      out.yours = scroller.scrollTop;
      await wait(2700);
      out.stillNone = getComputedStyle(courses.querySelector('.sapOvpCardContentContainer')).visibility;
      return out;
    }, how);
    const r = await build({});
    check('going home: the bare lists TSS starts with are not shown, the finished page is', r.bare === 0 && r.built === 1, JSON.stringify(r));
    check('...it stays at the top when TSS moves the keyboard down the page, until you scroll', r.scrolled === 0 && r.yours === 40, JSON.stringify(r));
    check('..."No modules booked" waits until TSS had time to look, and shows if it is true', r.noClasses === 'hidden' && r.stillNone === 'visible', JSON.stringify(r));
    check('...nor broken pictures while TSS looks for its icons', r.broken === 0 && r.pictures === 1, JSON.stringify(r));
    const lost = await build({ lost: true });
    check('...and pictures that never come do not hold the page back', lost.broken === 0 && lost.built === 1, JSON.stringify(lost));
    const never = await build({ never: true });
    check('...and a home page that never finishes is shown all the same', never.bare === 0 && never.after === 1, JSON.stringify(never));
    await ctx.close();

    // The logo, which SAP's themes swap when TSS draws the bar again.
    const s = await launch({});
    await s.setSettings({ theme: 'sap_horizon_dark' });
    await s.sw.evaluate(() => chrome.storage.local.set({ brandLogo: 'https://tss.ucsd.edu/ucsd-logo.png' }));
    const q = await open(s.ctx, 'shell#YStudent-myHolds');
    const src = await q.evaluate(async () => {
      const img = document.getElementById('shell-header-icon');
      img.src = 'https://tss.ucsd.edu/sap-logo.png';
      await Promise.resolve();
      await new Promise((z) => { requestAnimationFrame(z); });
      return img.src;
    });
    check('SAP\'s logo is replaced by UCSD\'s before it is seen', /ucsd-logo/.test(src), src);
    await s.ctx.close();
  },

  // From a recording of the real site: the calendar's days take TSS's server five or six seconds, on every visit.
  async calendarDays() {
    const { ctx, sw } = await launch({});
    let answer = null;
    await ctx.route('**/EVENT_TIMETABLE_SRV/EventListSet**', (r) => { answer = (status) => r.fulfill({ status, contentType: 'application/json', body: '{}' }); });
    /** Opens the home page as it is before TSS has the days; `marks` are drawn when it answers. */
    const visit = async (marks, status = 200) => {
      const p = await open(ctx, 'shell#YStudent-Overview', 'tssp-cal');
      const look = () => p.evaluate(() => ({
        dots: [...document.querySelectorAll('.tssp-dot')].map((d) => `${d.parentElement.dataset.sapDay.slice(6)}:${getComputedStyle(d).backgroundColor}`).join(' '),
        real: document.querySelectorAll('#cardcal .sapUiCalSpecialDate').length, says: getComputedStyle(document.querySelector('#says .sapMTitle'), '::before').content, none: document.querySelector('#says span').getClientRects().length > 0,
        more: [...document.querySelectorAll('#says .sapMText, #says .sapMListNoData')].filter((e) => e.getClientRects().length).length }));
      await p.evaluate(() => {
        document.querySelectorAll('#cardcal .sapUiCalSpecialDate').forEach((d) => d.remove());
        for (const c of document.querySelectorAll('#cardcal .sapUiCalItem:not(.sapUiCalItemOtherMonth)')) c.setAttribute('data-sap-day', `202612${c.id.slice(5).padStart(2, '0')}`);
        const f = document.createElement('figure');
        f.id = 'says';
        f.className = 'sapMIllustratedMessage';
        f.innerHTML = '<div class="sapMTitle"><span>No\u00a0classes</span></div><span class="sapMText sapMIllustratedMessageDescription">Would you like to add one now?</span><li class="sapMLIB sapMListNoData">No classes available today</li>'; // the last two on phones
        document.querySelector('#cardcal .sapOvpBaseCard').append(f);
        const x = new XMLHttpRequest();
        x.open('GET', '/sap/opu/odata/ited/EVENT_TIMETABLE_SRV/EventListSet?x=1');
        x.onload = () => window.draw && window.draw();
        x.send();
      });
      await p.waitForTimeout(500);
      const before = await look();
      await p.evaluate((days) => {
        window.draw = () => days.forEach((d) => { const m = document.createElement('div'); m.className = 'sapUiCalSpecialDate'; m.style.backgroundColor = 'rgb(213, 130, 21)'; document.getElementById(`cal-d${d}`).prepend(m); });
      }, status === 200 ? marks : []);
      await answer(status);
      await p.waitForTimeout(1500);
      const after = await look();
      await p.close();
      return { before, after };
    };
    const first = await visit([1, 3, 10]);
    check('calendar, first visit ever: it says it is loading, not "No classes"', /Loading/.test(first.before.says) && !first.before.none && !first.before.more && !first.before.dots && first.after.real === 3 && first.after.none && first.after.more >= 1, JSON.stringify(first));
    const c = 'rgb(213, 130, 21)';
    const second = await visit([1, 10]);
    check('...next time the dots are there at once, and TSS\'s own take over', second.before.dots === `01:${c} 03:${c} 10:${c}` && !second.after.dots && second.after.real === 2, JSON.stringify(second));
    const third = await visit([], 500);
    check('...a class dropped since is gone the time after', third.before.dots === `01:${c} 10:${c}`, JSON.stringify(third));
    const kept = await sw.evaluate(async () => Object.keys((await chrome.storage.local.get('calendarDots')).calendarDots['202612']).length);
    check('...and when TSS\'s server fails, nothing is claimed and what is remembered stays', kept === 2 && !third.after.dots && third.after.none, `${kept} ${JSON.stringify(third.after)}`);
    await ctx.close();
  },

  // A class starred while TSS was still filling its page: "Select" is not its grading option.
  async starredEarly() {
    const { ctx, sw } = await launch({});
    const mock = fs.readFileSync(path.join(here, 'mock-pass.html'), 'utf8');
    await ctx.route('https://tss.ucsd.edu/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: mock }));
    const key = '/Detail/EventPackage/SM/125/0/2026/3';
    const item = { key, hash: `ZUSModule-display?TileType=MYMOD&${key}/?`, code: 'ABC-125', title: 'Example', term: '2026/2027 winter' };
    const fill = (grading) => sw.evaluate((c) => chrome.storage.local.set({ passTimesAt: { at: Date.now(), ok: true }, passTimes: [{ term: '2026/2027 winter', name: 'Second Pass', opens: 1, closes: 4070908799000 }], passClasses: [c] }), { ...item, grading });
    await fill('Select');
    const p = await open(ctx, `fiori#${item.hash}`);
    await p.waitForTimeout(1500);
    const saved = await sw.evaluate(async () => (await chrome.storage.local.get('passClasses')).passClasses[0].grading);
    check('a class starred before its page was filled in gets its grading option on the next visit', saved === 'Letter Grade', saved);
    await fill('Select');
    await p.goto('about:blank');
    await p.goto('https://tss.ucsd.edu/fiori#Shell-home');
    await p.waitForSelector('.tssp-pass-go');
    const row = await p.locator('.tssp-pass-row').innerText();
    await p.locator('.tssp-pass-go').click();
    await p.waitForFunction(() => !/^(ready|queued|loading|grading|pressed)$/.test(document.querySelector('.tssp-pass-row').dataset.state), null, { timeout: 25000 }).catch(() => {});
    const state = await p.evaluate(() => document.querySelector('.tssp-pass-row').dataset.state);
    check('...and without one, Enroll takes the one its page shows', !/Select/.test(row) && state === 'enrolled', `${row.replace(/\n/g, ' ')} -> ${state}`);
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
