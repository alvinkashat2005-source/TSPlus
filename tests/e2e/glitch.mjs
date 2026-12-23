// TSS opening the wrong page, or failing to open one, and its back button.
// Usage: node tests/e2e/glitch.mjs
import { launch, check, done } from './common.mjs';

const { ctx, sw } = await launch();

// Wrong-page glitch: the address names the Student page, but TSS shows My Home. TS+ reloads by itself, at most three times in a row.
{
  const gp = await ctx.newPage();
  await gp.goto('https://tss.ucsd.edu/fiori#Launchpad-openFLPPage?pageId=YUCSD_P_STU&spaceId=YUCSD_SP_STUDENT');
  await gp.waitForFunction(() => document.getElementById('tssplus-root'));
  const glitch = () => gp.evaluate(() => {
    window.__notReloaded = true;
    const d = document.createElement('div');
    d.id = '__renderer0---homeApp-component---myhome';
    d.textContent = 'Pages Apps Favorites';
    d.style.height = '300px';
    document.body.prepend(d);
  });
  await glitch();
  await gp.waitForFunction(() => !window.__notReloaded, null, { timeout: 8000 }).catch(() => {});
  check('wrong-page glitch: TS+ reloads by itself', await gp.evaluate(() => !window.__notReloaded && JSON.parse(sessionStorage.getItem('tssp-stuck-reloads') || '[]').length === 1));
  await gp.waitForFunction(() => document.getElementById('tssplus-root'));
  await gp.evaluate(() => sessionStorage.setItem('tssp-stuck-reloads', JSON.stringify([Date.now(), Date.now(), Date.now()])));
  await glitch();
  await gp.waitForTimeout(4000);
  const guard = await gp.evaluate(() => ({ stayed: !!window.__notReloaded, toast: document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id=stuck]')?.textContent || '' }));
  check('wrong-page glitch: never loops, offers Reload after three', guard.stayed && /Reload/.test(guard.toast), JSON.stringify(guard));
  await gp.evaluate(() => { document.getElementById('__renderer0---homeApp-component---myhome').remove(); window.__notReloaded = true; location.hash = '#Shell-home'; });
  await gp.evaluate(() => {
    const d = document.createElement('div');
    d.id = '__renderer0---homeApp-component---myhome';
    d.style.height = '300px';
    document.body.prepend(d);
    sessionStorage.removeItem('tssp-stuck-reloads');
  });
  await gp.waitForTimeout(3500);
  check('wrong-page glitch: My Home opened on purpose is left alone', await gp.evaluate(() => !!window.__notReloaded));
  await gp.close();
}

// TSS's error box when an app fails to load: TS+ reloads, as for the wrong page.
{
  const ep = await ctx.newPage();
  await ep.goto('https://tss.ucsd.edu/fiori#YStudent-Overview?sap-app-origin-hint=');
  await ep.waitForFunction(() => document.getElementById('tssplus-root'));
  await ep.evaluate(() => {
    window.__notReloaded = true;
    sessionStorage.removeItem('tssp-stuck-reloads');
    document.body.insertAdjacentHTML('beforeend', '<div class="sapMDialog sapMDialogError sapMMessageDialog" role="alertdialog" style="position:fixed;top:100px;left:10px;width:300px;height:150px">' +
      '<span class="sapMText">App could not be opened because the SAP UI5 component of the application could not be loaded.</span>' +
      '<div class="sapMFT">Failed to load UI5 component for navigation intent "#YStudent-Overview"</div></div>');
  });
  await ep.waitForFunction(() => !window.__notReloaded, null, { timeout: 6000 }).catch(() => {});
  check('"App could not be opened" error: TS+ reloads by itself', await ep.evaluate(() => !window.__notReloaded && JSON.parse(sessionStorage.getItem('tssp-stuck-reloads') || '[]').length === 1));
  await ep.close();
}

// A list of courses (number, name, ">" arrow) under a title is not an app list: no icon grid for it.
{
  const cp = await ctx.newPage();
  await cp.goto('https://tss.ucsd.edu/fiori#ZUSModule-display&/MyModules');
  await cp.waitForFunction(() => document.getElementById('tssplus-root'));
  await cp.evaluate(() => {
    const row = (n, t) => `<li class="sapMLIB sapMLIBTypeNavigation sapMObjLItem" role="listitem"><div class="sapMLIBContent"><span class="sapMObjectNumberText">${n}</span><span class="sapMText sapMObjLTitle">${t}</span></div><span class="sapUiIcon sapMLIBType sapMLIBImgNav" role="img"></span></li>`;
    const arrowRow = (t) => `<li class="sapMLIB sapMLIBTypeNavigation" role="listitem"><div class="sapMLIBContent"><span class="sapMText">${t}</span></div><span class="sapUiIcon sapMLIBType sapMLIBImgNav" role="img"></span></li>`;
    document.body.insertAdjacentHTML('beforeend', '<div id="mods">' +
      `<div><h2 class="sapMTitle">Modules (3)</h2><ul class="sapMListUl" id="modlist">${row(4, 'Example Course One')}${row(4, 'Example Course Two')}${row(2, 'Example Course Three')}</ul></div>` +
      `<div><h2 class="sapMTitle">Links</h2><ul class="sapMListUl" id="arrowlist">${arrowRow('First link')}${arrowRow('Second link')}${arrowRow('Third link')}</ul></div></div>`);
  });
  await cp.waitForTimeout(900);
  check('My Courses: a list of courses is not turned into an icon grid', await cp.evaluate(() => !document.querySelector('#modlist[data-tssp-grid], #arrowlist[data-tssp-grid], #mods [data-tssp-tile-extra]')));
  await cp.close();
}

// The same glitch with an app in the address: #YStudent-Overview, but My Home shows and no app loaded.
{
  const showHome = (p, extra) => p.evaluate((extra) => {
    window.__notReloaded = true;
    sessionStorage.removeItem('tssp-stuck-reloads');
    const d = document.createElement('div');
    d.id = '__renderer0---homeApp-component---myhome';
    d.textContent = 'Pages Apps Favorites';
    d.style.height = '300px';
    document.body.prepend(d);
    if (extra) document.body.insertAdjacentHTML('beforeend', extra);
  }, extra);
  const gp = await ctx.newPage();
  await gp.goto('https://tss.ucsd.edu/fiori#YStudent-Overview?sap-app-origin-hint=');
  await gp.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(gp);
  await gp.waitForFunction(() => !window.__notReloaded, null, { timeout: 10000 }).catch(() => {});
  check('wrong-page glitch: also fixed when the address names an app (Student Overview)', await gp.evaluate(() => !window.__notReloaded && JSON.parse(sessionStorage.getItem('tssp-stuck-reloads') || '[]').length === 1));
  await gp.close();

  // The Student Overview built twice over itself (UI5's log says so): empty cards, no My Home. Reload, soon.
  const twice = await ctx.newPage();
  await twice.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await twice.waitForFunction(() => document.getElementById('tssplus-root'));
  await twice.evaluate(() => {
    window.__notReloaded = true;
    sessionStorage.removeItem('tssp-stuck-reloads');
    document.documentElement.setAttribute('data-tssp-app-crashed', `${Date.now()} YStudent-Overview`);
  });
  await twice.waitForFunction(() => !window.__notReloaded, null, { timeout: 3000 }).catch(() => {});
  check('a home page that TSS built twice is reloaded', await twice.evaluate(() => !window.__notReloaded));
  // The same for a course page in Schedule of Classes, but only while that is the page in front.
  await twice.waitForFunction(() => document.getElementById('tssplus-root'));
  await twice.evaluate(() => {
    window.__notReloaded = true;
    sessionStorage.removeItem('tssp-stuck-reloads');
    document.documentElement.setAttribute('data-tssp-app-crashed', `${Date.now()} YSchedule-view`);
  });
  await twice.waitForTimeout(1000);
  check('a course page TSS could not make does not reload the home page', await twice.evaluate(() => !!window.__notReloaded));
  await twice.evaluate(() => { location.hash = '#YSchedule-view?sap-app-origin-hint=&/COURSE'; });
  await twice.waitForFunction(() => !window.__notReloaded, null, { timeout: 3000 }).catch(() => {});
  check('...but does reload Schedule of Classes', await twice.evaluate(() => !window.__notReloaded));
  await twice.close();

  const slow = await ctx.newPage();
  await slow.goto('https://tss.ucsd.edu/fiori#YSchedule-view');
  await slow.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(slow, '<div id="application-YSchedule-view" style="height:10px"></div>');
  await slow.waitForTimeout(6500);
  check('wrong-page glitch: an app still loading under My Home is left alone', await slow.evaluate(() => !!window.__notReloaded));
  await slow.close();

  // An app TSS is still building, before it is on screen: asking for it again would crash it (seen on a phone).
  const build = (p, id) => p.evaluate((id) => {
    window.sap = window.sap || {};
    sap.ui = sap.ui || {};
    const was = sap.ui.require;
    const app = { bIsDestroyed: false };
    sap.ui.require = function (name) {
      if (name === 'sap/ui/core/Component') return { registry: { get: (x) => (x === id ? app : undefined) } };
      return typeof was === 'function' ? was.apply(this, arguments) : undefined;
    };
  }, id);
  const making = await ctx.newPage();
  await making.goto('https://tss.ucsd.edu/fiori#YStudent-myHolds');
  await making.waitForFunction(() => document.getElementById('tssplus-root') && performance.now() > 8200);
  await making.evaluate(() => { window.__visits = []; location.hash = '#YStudent-Overview?sap-app-origin-hint='; });
  await making.waitForTimeout(150);
  await build(making, 'application-YStudent-Overview-component');
  await making.evaluate(() => addEventListener('hashchange', () => window.__visits.push(location.hash)));
  await showHome(making);
  await making.waitForTimeout(3500);
  const made = await making.evaluate(() => ({ stayed: !!window.__notReloaded, visits: window.__visits, covered: document.documentElement.classList.contains('tssp-wrongpage') }));
  check('wrong-page glitch: an app TSS is still building is not asked for again', made.stayed && made.visits.length === 0 && made.covered, JSON.stringify(made));
  // Should it crash all the same, TS+ reloads instead of leaving the error box up.
  await making.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="sapMDialog sapMMessageDialog sapMMessageBoxInfo" role="alertdialog" style="position:fixed;top:100px;left:10px;width:300px;height:150px">can\'t access property "getComponentData", this.getView().getParent() is undefined</div>'));
  await making.waitForFunction(() => !window.__notReloaded, null, { timeout: 4000 }).catch(() => {});
  check('wrong-page glitch: a home page that crashed while opening is reloaded', await making.evaluate(() => !window.__notReloaded));
  await making.close();

  // The same component from before the address change is an old copy: TS+ asks again as usual.
  const kept = await ctx.newPage();
  await kept.goto('https://tss.ucsd.edu/fiori#YSchedule-view');
  await kept.waitForFunction(() => document.getElementById('tssplus-root') && performance.now() > 8200);
  await build(kept, 'application-YSchedule-view-component');
  await kept.evaluate(() => { location.hash = '#YSchedule-view?x=1'; });
  await kept.waitForTimeout(150);
  await kept.evaluate(() => { window.__visits = []; addEventListener('hashchange', () => window.__visits.push(location.hash)); });
  await showHome(kept);
  await kept.waitForTimeout(2600);
  check('wrong-page glitch: an app from before the address change does not count as on its way', await kept.evaluate(() => !window.__notReloaded));
  await kept.close();

  // TSS failed to close the Student Overview: its old copy stays on the page, hidden, and My Home shows.
  const stale = await ctx.newPage();
  await stale.goto('https://tss.ucsd.edu/fiori#YStudent-Overview?sap-app-origin-hint=');
  await stale.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(stale, '<div id="application-YStudent-Overview-component" style="display:none;height:300px">old copy</div>');
  await stale.waitForFunction(() => !window.__notReloaded, null, { timeout: 10000 }).catch(() => {});
  check('wrong-page glitch: an old hidden copy of the app does not count as loading', await stale.evaluate(() => !window.__notReloaded));
  await stale.close();

  // "exception when trying to close sapui5 application": no waiting for a loading app.
  const broken = await ctx.newPage();
  await broken.goto('https://tss.ucsd.edu/fiori#YStudent-Overview?sap-app-origin-hint=');
  await broken.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(broken, '<div id="application-YStudent-Overview-component" style="height:10px"></div>');
  const brokenAt = Date.now();
  await broken.evaluate(() => document.documentElement.setAttribute('data-tssp-flp-broken', String(Date.now())));
  await broken.waitForFunction(() => !window.__notReloaded, null, { timeout: 6000 }).catch(() => {});
  const brokenMs = Date.now() - brokenAt;
  check('wrong-page glitch: after TSS fails to close an app, TS+ reloads within a second', await broken.evaluate(() => !window.__notReloaded) && brokenMs < 1500, String(brokenMs));
  await broken.close();

  // The front door: for someone whose home is the Student Overview, SAP's own start page is skipped.
  const door = await ctx.newPage();
  await door.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await door.waitForFunction(() => document.getElementById('tssplus-root'));
  await door.goto('about:blank');
  await door.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await door.waitForFunction(() => document.getElementById('tssplus-root'));
  check('home: a visit to SAP\'s start page opens the Student Overview directly', (await door.evaluate(() => location.hash)) === '#YStudent-Overview');
  await door.evaluate(() => { location.hash = '#YStudent-myHolds'; });
  await door.waitForTimeout(100);
  await door.evaluate(() => { location.hash = '#Shell-home'; });
  await door.waitForTimeout(100);
  check('home: ...and so does going there from another page', (await door.evaluate(() => location.hash)) === '#YStudent-Overview');
  await door.evaluate(() => localStorage.removeItem('tssp-home'));
  await door.close();

  const home = await ctx.newPage();
  await home.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await home.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(home);
  await home.waitForTimeout(6500);
  check('wrong-page glitch: My Home at its own address is left alone, for anyone else', await home.evaluate(() => !!window.__notReloaded));
  await home.close();
}

// A TSS page that swallows the back button: the second tap goes home, one tap does not.
{
  const st = await ctx.newPage();
  await st.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await st.evaluate(() => { location.hash = '#YTEA-studentView?requestId=x&/'; });
  await st.waitForFunction(() => document.getElementById('tssplus-root'));
  await st.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<a id="backBtn" role="button" style="display:block;width:44px;height:44px">&lt;</a>'));
  await st.waitForTimeout(300);
  await st.click('#backBtn');
  await st.waitForTimeout(900);
  const once = await st.evaluate(() => location.hash);
  await st.click('#backBtn');
  await st.waitForTimeout(900);
  const twice = await st.evaluate(() => location.hash);
  check('a back button that does nothing: the second tap goes home', once.startsWith('#YTEA') && twice === '#YStudent-Overview', JSON.stringify([once, twice]));
  await st.close();
}

// "Go To Enrollment" opens a new tab; TSS's back button there has nowhere to go, so TS+ closes the tab.
{
  const addBack = (p) => p.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<a id="backBtn" class="sapUshellShellHeadItm" role="button" style="display:block;width:44px;height:44px">&lt;</a>'));
  const soc = await ctx.newPage();
  await soc.goto('https://tss.ucsd.edu/fiori#YSchedule-view');
  await soc.waitForFunction(() => document.getElementById('tssplus-root'));
  const [enrollTab] = await Promise.all([
    soc.waitForEvent('popup'),
    soc.evaluate(() => window.open('https://tss.ucsd.edu/fiori#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/1', '_blank'))
  ]);
  await enrollTab.waitForFunction(() => document.getElementById('tssplus-root'));
  await addBack(enrollTab);
  const closed = enrollTab.waitForEvent('close', { timeout: 4000 }).then(() => true).catch(() => false);
  await enrollTab.click('#backBtn');
  check('back button in a tab TSS opened, with nowhere to go: TS+ closes the tab', await closed);
  check('and the tab it came from stays as it was', !soc.isClosed() && (await soc.evaluate(() => location.hash)) === '#YSchedule-view');

  // A tab where back works, or one you opened yourself, is left alone.
  const own = await ctx.newPage();
  await own.goto('https://tss.ucsd.edu/fiori#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/1');
  await own.waitForFunction(() => document.getElementById('tssplus-root'));
  await addBack(own);
  await own.click('#backBtn');
  await own.waitForTimeout(1200);
  check('a tab you opened yourself is never closed by the back button', !own.isClosed());
  await own.close();
  const [withHistory] = await Promise.all([
    soc.waitForEvent('popup'),
    soc.evaluate(() => window.open('https://tss.ucsd.edu/fiori#YSchedule-view', '_blank'))
  ]);
  await withHistory.waitForFunction(() => document.getElementById('tssplus-root'));
  await withHistory.evaluate(() => { location.hash = '#ZUSModule-display?TileType=MYMOD&/Detail/EventPackage/SM/1'; });
  await addBack(withHistory);
  await withHistory.click('#backBtn');
  await withHistory.waitForTimeout(1200);
  check('a tab with somewhere to go back to is left to TSS', !withHistory.isClosed());
  await withHistory.close();
  await soc.close();
}


await ctx.close();
done();
