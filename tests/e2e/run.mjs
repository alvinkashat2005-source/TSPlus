// Loads the unpacked extension in Chromium and drives it against a mock TSS page.
// Usage: node tests/e2e/run.mjs [screenshotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const extPath = path.resolve(here, '../..');
const mock = fs.readFileSync(path.join(here, 'mock-tss.html'), 'utf8');
const mockPages = fs.readFileSync(path.join(here, 'mock-pages.html'), 'utf8');
const mockShell = fs.readFileSync(path.join(here, 'mock-shell.html'), 'utf8');
const serve = (route) => {
  const url = route.request().url();
  if (url.includes('/sap/opu/')) { // a made-up enroll reply, for collect mode's request log
    const body = '--b\r\nContent-Type: application/http\r\n\r\nHTTP/1.1 201 Created\r\nsap-message: {"severity":"success","message":"Enrolled in ABC 125","details":[]}\r\n\r\n{}\r\n--b--';
    return route.fulfill({ status: 200, contentType: 'multipart/mixed; boundary=b', body });
  }
  return route.fulfill({ status: 200, contentType: 'text/html', body: url.includes('/pages') ? mockPages : url.includes('/shell') ? mockShell : mock });
};
const shots = process.argv[2];
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-'));

const ctx = await chromium.launchPersistentContext(userDir, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`]
});
await ctx.route('https://tss.ucsd.edu/**', serve);
// RateMyProfessors is always on: a stand-in that knows nobody answers, so tests never reach the real site.
const noRatings = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { newSearch: { teachers: { edges: [] } } } }) });
await ctx.route('https://www.ratemyprofessors.com/**', noRatings);

let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};

let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
check('service worker loaded', !!sw);

// Use a fixed daytime clock so the maintenance banner does not interfere (noon PT).
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); if (!/test failure from the page/.test(e.message)) failures++; }); // the collect test throws one on purpose
page.on('console', (m) => { if (/TS\+/.test(m.text())) console.log('console', m.type(), m.text()); });
await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
await page.waitForFunction(() => document.getElementById('tssplus-root'));

const setSettings = (patch) => sw.evaluate(async (p) => {
  const cur = (await chrome.storage.sync.get('settings')).settings || {};
  await chrome.storage.sync.set({ settings: Object.assign(cur, p) });
}, patch);
const openTool = async (label) => {
  await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').click());
  await page.evaluate((l) => [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('.launcher-menu button')].find((b) => b.textContent.includes(l)).click(), label);
};
const shadowClick = (text) => page.evaluate((t) => {
  const b = [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('button')].find((x) => x.textContent.includes(t));
  b.click();
}, text);
// The class planner lives in My Timetable, in its own shadow root on the page.
const plan = (js) => page.evaluate(new Function(`const s = document.getElementById('tssp-planner')?.shadowRoot; ${js}`));
const shadowCount = (sel) => page.evaluate((s) => document.getElementById('tssplus-root').shadowRoot.querySelectorAll(s).length, sel);

check('launcher button rendered', (await shadowCount('.launcher')) === 1);
check('triton colors class on <html>', await page.evaluate(() => document.documentElement.classList.contains('tssp-triton')));
check('focus ring class on <html>', await page.evaluate(() => document.documentElement.classList.contains('tssp-focus')));
await page.locator('.sapMGT').first().focus();
await page.keyboard.press('Shift+Tab');
await page.keyboard.press('Tab');
check('computer: keyboard focus gets the gold ring', (await page.evaluate(() => getComputedStyle(document.activeElement).outlineColor)) === 'rgb(255, 205, 0)', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 80)));

// Smart course search
await page.fill('#sf', 'cse 12');
await page.press('#sf', 'Enter');
check('course code normalized', (await page.inputValue('#sf')) === 'CSE-012', await page.inputValue('#sf'));
await page.fill('#sf', 'linear algebra');
await page.press('#sf', 'Enter');
check('plain text search left alone', (await page.inputValue('#sf')) === 'linear algebra');

// Command palette
await page.click('body');
await page.keyboard.press('Control+k');
check('palette opens with Ctrl+K', (await shadowCount('.pal')) === 1);
await page.keyboard.type('appoint');
const firstItem = await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.pal li.sel')?.textContent);
check('palette finds page tile', /My Appointment Times/.test(firstItem || ''), firstItem);
await page.keyboard.press('Enter');
check('palette clicks the tile', (await page.evaluate(() => window.__clicked)) === 'appt');
check('palette closed after run', (await shadowCount('.pal')) === 0);

// Home page tidy-up on a computer (give TS+ a moment to finish its early passes)
await page.waitForFunction(() => window.__ovpReady && document.querySelector('#card01[data-tssp-section]') && document.getElementById('wc-des').getAttribute('data-tssp-hide') === 'campus', null, { timeout: 12000 }).catch(() => {});
const shown = (sel) => page.evaluate((x) => { const e = document.querySelector(x); return !!e && getComputedStyle(e).display !== 'none'; }, sel);
check('home cards found by their real title class', (await page.evaluate(() => document.getElementById('card01').getAttribute('data-tssp-section'))) === 'TSS Apps - Main Campus');
check('card title is the header, not "No classes"', (await page.evaluate(() => document.getElementById('card12').getAttribute('data-tssp-section'))) === 'Upcoming Classes');
await page.waitForFunction(() => document.querySelector('#card01 [data-tssp-copy][data-tssp-tile]'), null, { timeout: 5000 }).catch(() => {});
const desk = await page.evaluate(() => {
  const box = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  const by = (spot) => { const e = document.querySelector(`[data-tssp-spot="${spot}"]`); return e && { id: e.id, ...box(e) }; };
  const panel = document.querySelector('.sapUshellEasyScanLayoutInner');
  const card = document.querySelector('[data-tssp-spot="apps"] .sapOvpBaseCard');
  const grid = document.querySelector('#card01 [data-tssp-grid]');
  return { panel: { ...box(panel), radius: getComputedStyle(panel).borderRadius }, me: by('me'), apps: by('apps'), courses: by('courses'), classes: by('classes'),
    cardShadow: getComputedStyle(card).boxShadow, cardBg: getComputedStyle(card).backgroundColor, cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0,
    copies: [...document.querySelectorAll('#card01 [data-tssp-copy]')].map((e) => e.getAttribute('data-tssp-copy')), vh: innerHeight };
});
check('computer: the cards are one panel (calendar beside the apps, no boxes inside)', !!desk.apps && !!desk.classes && desk.classes.l >= desk.apps.r - 1 && Math.abs(desk.classes.t - desk.apps.t) < 2 &&
  desk.classes.r <= desk.panel.r && desk.panel.radius === '16px' && desk.cardShadow === 'none' && desk.cardBg === 'rgba(0, 0, 0, 0)' && (!desk.me || desk.me.b <= desk.apps.t + 1) && (!desk.courses || desk.courses.t >= desk.apps.b - 1), JSON.stringify(desk));
check('computer: the apps are a grid of icons, with the useful More Links among them', desk.cols >= 4 && desk.copies.length > 0, JSON.stringify(desk));
check('computer: the home page fits the window without scrolling', desk.panel.b <= desk.vh, JSON.stringify(desk));
check('computer: main campus mode hides Alumni and Extended Studies', !(await shown('#card02')) && !(await shown('#card00')));
if (shots) await page.screenshot({ path: path.join(shots, 'desktop-home.png') });
check('computer: the panel is in the middle of the page', Math.abs((desk.panel.l + desk.panel.r) / 2 - 640) <= 8, JSON.stringify(desk.panel));
// While it loads, TSS blanks or renames card titles and leaves "No data" rows behind: the layout holds.
await page.evaluate(() => {
  document.querySelector('#card05 .sapOvpCardTitle').textContent = 'View All Courses (Click here)';
  document.querySelector('#card05').removeAttribute('data-tssp-spot');
  document.querySelector('#card12 .sapOvpCardTitle').textContent = '';
  const ul = document.querySelector('#card01 [data-tssp-grid]');
  const li = document.createElement('li');
  li.className = 'sapMLIB sapMListNoData';
  li.textContent = 'No data';
  ul.append(li);
  for (const el of [ul, ...ul.querySelectorAll('*')]) for (const a of [...el.attributes]) if (/^data-tssp-(grid|tile|flat)/.test(a.name)) el.removeAttribute(a.name);
});
await page.waitForFunction(() => document.querySelector('#card01 [data-tssp-grid]') && document.querySelector('#card05[data-tssp-spot="courses"]'), null, { timeout: 5000 }).catch(() => {});
await page.waitForTimeout(300);
const held = await page.evaluate(() => ({ grid: getComputedStyle(document.querySelector('#card01 li[data-tssp-tile]')?.parentElement || document.body).display,
  courses: document.getElementById('card05').getAttribute('data-tssp-spot'), title: document.querySelector('#card05 .sapOvpCardTitle').textContent, classes: document.getElementById('card12').getAttribute('data-tssp-spot'),
  noData: getComputedStyle(document.querySelector('#card01 .sapMListNoData')).display, btn: !!document.querySelector('#card12 .tssp-plan-btn') }));
check('computer: the home page keeps its shape while TSS redraws cards', JSON.stringify(held) === JSON.stringify({ grid: 'grid', courses: 'courses', title: 'Enrolled Courses', classes: 'classes', noData: 'none', btn: true }), JSON.stringify(held));
// The day's classes go by start time
await page.evaluate(() => {
  const box = document.createElement('div');
  box.className = 'columns';
  box.id = 'day-list';
  box.innerHTML = '<ul class="sapMListUl">' + ['20:00 - 21:50 (01:50hr)', '09:00 - 09:50 (00:50hr)', '19:00 - 19:50 (00:50hr)'].map((t) => `<li class="sapMLIB sapMNLI"><div class="sapMNLITitleText">${t}</div></li>`).join('') + '</ul>';
  document.querySelector('#card12 .sapOvpBaseCard').append(box);
});
await page.waitForTimeout(900);
const day = await page.evaluate(() => { const out = [...document.querySelectorAll('#day-list li')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.textContent.split(' - ')[0]); document.getElementById('day-list').remove(); return out; });
check('home: the classes of the day go by start time', JSON.stringify(day) === JSON.stringify(['9:00 AM', '7:00 PM', '8:00 PM']), JSON.stringify(day));
await page.evaluate(() => {
  document.querySelector('#card12 .sapOvpCardTitle').textContent = 'Upcoming Classes';
  document.querySelector('#card01 .sapMListNoData').remove();
});
check('main campus mode hides a web component card (title in shadow DOM)', !(await shown('#wc-des')), await page.evaluate(() => { const e = document.getElementById('wc-des'); return `hide=${e.getAttribute('data-tssp-hide')} section=${e.getAttribute('data-tssp-section')}`; }));
check('empty widget illustration removed', !(await shown('#upcoming-empty svg')) && (await page.evaluate(() => document.getElementById('upcoming-empty').textContent.includes('No classes'))));
await setSettings({ mainCampusMode: false });
await page.waitForTimeout(400);
check('turning main campus mode off brings the web component card back', await shown('#wc-des'));
await setSettings({ mainCampusMode: true });
await page.waitForTimeout(400);

// Enrolled Courses: the title opens My Courses, a course opens that course (TSS's own rows do nothing)
const clickHash = async (sel) => {
  await page.locator(sel).first().click();
  const out = await page.evaluate(() => ({ hash: location.hash, want: JSON.parse(sessionStorage.getItem('tssp-open-course') || 'null') }));
  await page.evaluate(() => { sessionStorage.removeItem('tssp-open-course'); location.hash = '#Shell-home'; });
  await page.waitForTimeout(200);
  return out;
};
await page.evaluate(() => {
  const li = document.querySelector('#card05 .sapMObjLItem');
  window.__liWas = li.innerHTML;
  li.innerHTML = '<div class="sapMObjLTitle">Example Studies</div><div class="sapMObjectAttributeDiv"><span class="sapMText">ABC-125</span></div><div class="sapMObjectAttributeDiv"><span class="sapMText">2026/2027 Winter Quarter</span></div>';
});
const toList = await clickHash('#card05 .sapOvpCardTitle');
const toCourse = await clickHash('#card05 .sapMObjLItem');
check('home: "Enrolled Courses" opens My Courses', /^#ZUSModule-display/.test(toList.hash) && toList.want === null, JSON.stringify(toList));
check('home: a course under it opens that course', /^#ZUSModule-display/.test(toCourse.hash) && toCourse.want && toCourse.want.code === 'ABC 125' && toCourse.want.q === '2027-1', JSON.stringify(toCourse));
await page.evaluate(() => { document.querySelector('#card05 .sapMObjLItem').innerHTML = window.__liWas; });

// Holding and dragging an icon. A copy of how TSS's drag code listens (sap.ovp UIActions): press on a card, then any move drags it until it sees a release.
await page.evaluate(() => {
  const root = document.querySelector('.sapUshellEasyScanLayout');
  const st = (window.__drag = { el: null, dragged: 0, ends: 0 });
  root.addEventListener('mousedown', (e) => { st.el = e.target.closest('.easyScanLayoutItemWrapper'); });
  root.addEventListener('mousemove', () => { if (st.el) st.dragged++; }, true);
  root.addEventListener('mouseup', () => { st.el = null; st.ends++; });
});
const icon = await page.locator('#card01 [data-tssp-tile]').first().boundingBox();
await page.mouse.move(icon.x + 40, icon.y + 30);
await page.mouse.down();
await page.mouse.move(icon.x + 120, icon.y + 60, { steps: 6 });
await page.mouse.move(icon.x + 120, 20, { steps: 6 }); // off the cards
await page.mouse.up();
await page.mouse.move(icon.x + 60, icon.y + 40, { steps: 6 });
const dragged = await page.evaluate(() => ({ ...window.__drag, el: !!window.__drag.el }));
check('home: holding and dragging an icon moves nothing, wherever you let go', dragged.dragged === 0 && !dragged.el && dragged.ends >= 1, JSON.stringify(dragged));

// The bar with your name: opened, it is one line with the photo, email and address.
await page.evaluate(() => document.querySelector('.tssp-me').click());
await page.waitForTimeout(200);
const meOpen = await page.evaluate(() => { const c = document.querySelector('[data-tssp-spot="me"]').getBoundingClientRect(); return { h: Math.round(c.height), state: document.querySelector('[data-tssp-me]').getAttribute('data-tssp-me') }; });
check('computer: the opened name bar stays small', meOpen.state === 'open' && meOpen.h < 190, JSON.stringify(meOpen));
if (shots) await page.screenshot({ path: path.join(shots, 'desktop-me.png') });
await page.evaluate(() => document.querySelector('.tssp-me').click());

// Focus rings are for the keyboard, not for focus TSS moves by script
const ring = () => page.evaluate(() => { const e = document.createElement('button'); document.body.append(e); e.focus({ focusVisible: true }); const o = getComputedStyle(e).outlineColor + getComputedStyle(e).outlineWidth; e.remove(); return o; });
await page.mouse.click(5, 300);
const ringMouse = await ring();
await page.keyboard.press('Tab');
const ringKeys = await ring();
check('focus rings show for the keyboard only', ringMouse !== 'rgb(255, 205, 0)3px' && ringKeys === 'rgb(255, 205, 0)3px', `${ringMouse} / ${ringKeys}`);
await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); }); // Tab may have scrolled the page

// Hide things on this page
await page.evaluate(() => { window.__clicked = undefined; });
await openTool('Hide things on this page');
const tile = await page.locator('.sapMGT').first().boundingBox();
await page.mouse.click(tile.x + 20, tile.y + 20);
const pickMsg = await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.pick-msg').textContent);
check('picker selects the tile by its title', /Hide "My Appointment Times"/.test(pickMsg), pickMsg);
check('picker swallows the tap (tile not opened)', (await page.evaluate(() => window.__clicked)) === undefined);
await shadowClick('Hide');
await page.waitForTimeout(300);
check('tile hidden', await page.evaluate(() => getComputedStyle(document.querySelector('.sapMGT')).display === 'none'));
await shadowClick('Done');
await page.reload();
await page.waitForFunction(() => document.getElementById('tssplus-root'));
await page.waitForTimeout(800);
check('tile stays hidden after reload', await page.evaluate(() => getComputedStyle(document.querySelector('.sapMGT')).display === 'none'));
await openTool('Hidden items (1)');
await page.waitForTimeout(300);
await shadowClick('Show again');
await page.waitForTimeout(300);
check('tile restored', await page.evaluate(() => getComputedStyle(document.querySelector('.sapMGT')).display !== 'none'));
await page.keyboard.press('Escape');

// Layout snapshot
await openTool('Report a layout problem');
await page.waitForTimeout(200);
const snapDl = page.waitForEvent('download');
await shadowClick('Download file');
const snap = fs.readFileSync(await (await snapDl).path(), 'utf8');
check('snapshot lists UI5 classes', snap.includes('div.sapMGT'));
check('snapshot keeps interface labels', snap.includes('"Enrolled Modules"') && snap.includes('"Grade"'));
check('snapshot masks grades and names', !snap.includes('"B+"') && snap.includes('"X+"') && !snap.includes('Intro to Programming'));
check('snapshot looks inside web components', snap.includes('#shadow-root') && snap.includes('title-text="Campus Links"') && snap.includes('li.ui5-li-root'));
check('snapshot masks personal details shown in titles and labels', !/Jordan|Quill|01\/02\/2003|1234/.test(snap) && snap.includes('"Date of Birth: 00/00/0000"'));
check('snapshot keeps card titles and link names', snap.includes('"TSS Apps - Main Campus"') && snap.includes('"Schedule of Classes"'));
check('snapshot says what the planner reads from the timetable, field names only', /UI5 calendar entries \(10\)/.test(snap) && /fields: title, text, type; data: Room\n/.test(snap) &&
  /planner understood 3 courses, using 2027-01-11 to 2027-01-15\n/.test(snap) && !/CENTR|Basic Data|"Room":/.test(snap.slice(0, snap.indexOf('body.'))), snap.slice(snap.indexOf('UI5 calendar'), snap.indexOf('UI5 calendar') + 300));
check('snapshot records positioning and heights set by script', /easyScanLayoutItemWrapper[^\n]*fixed-h/.test(snap) && /pos=(absolute|fixed)/.test(snap), (/[^\n]*easyScanLayoutItemWrapper[^\n]*/.exec(snap) || [''])[0].trim());
if (shots) fs.writeFileSync(path.join(shots, 'snapshot.txt'), snap);
await page.keyboard.press('Escape');

// Collect mode: snapshot every page visited, share them as one file
const collected = () => sw.evaluate(async () => (await chrome.storage.local.get('collect')).collect || { entries: [] });
const waitCollected = async (n, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await collected()).entries.length >= n) return true;
    await page.waitForTimeout(400);
  }
  return false;
};
const pillText = () => page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.collect-pill')?.textContent || '');
await openTool('Collect pages');
await page.waitForTimeout(200);
await shadowClick('Start collecting');
check('collect mode saves the page once it settles', await waitCollected(1));
await page.evaluate(() => { location.hash = '#YSchedule-view'; });
check('collect mode saves the next page too', await waitCollected(2));
let col = await collected();
check('each page is saved under its own name', new Set(col.entries.map((e) => e.route)).size === 2, JSON.stringify(col.entries.map((e) => e.route)));
check('collect pill shows the count', /Collecting · 2 saved|Saved/.test(await pillText()), await pillText());
await page.reload();
await page.waitForFunction(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.collect-pill'), null, { timeout: 8000 }).catch(() => {});
check('collect mode stays on after a reload', (await pillText()).length > 0);
await page.waitForTimeout(3500);
check('a reload of the same page updates it instead of adding a copy', (await collected()).entries.length === 2, String((await collected()).entries.length));
await openTool('Collect mode (2 saved)');
await page.waitForTimeout(200);
check('without the screenshot permission, collect mode offers "Allow screenshots"', await page.evaluate(() => [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('button')].some((b) => b.textContent === 'Allow screenshots')));
check('and saves text only', (await collected()).entries.every((e) => !e.shot));
await shadowClick('Save this view now');
check('"Save this view now" adds a view', await waitCollected(3, 5000));
// The class planner is part of My Timetable, so it is saved with that page.
await page.evaluate(() => { location.hash = '#ZTimetable-display'; });
check('collect mode saves My Timetable, class planner included', await waitCollected(4, 12000));
// Some pages (the enrollment page) keep TSS's loading dots up for good: saved anyway after a few seconds.
await page.evaluate(() => {
  location.hash = '#ZUSModule-display&/Detail/EventPackage/SM/1';
  setTimeout(() => { throw new Error('test failure from the page'); }); // an error the snapshot should name
  const x = new XMLHttpRequest(); // a change sent to the server, and its answer
  x.open('POST', '/sap/opu/odata4/sap/zenroll/srvd/v0001/$batch?sap-client=100');
  x.send('--b\r\nContent-Type: application/http\r\n\r\nPOST Packages(\'1\')/Enroll HTTP/1.1\r\n\r\n{}\r\n--b--');
  const t = document.createElement('div'); // a toast that is gone well before the view is saved
  t.className = 'sapMMessageToast';
  t.textContent = 'Your changes were saved';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 300);
  document.body.insertAdjacentHTML('beforeend', '<div id="stuck-dots" class="sapMBusyIndicator" style="width:40px;height:16px"></div>');
});
check('collect mode saves a page whose loading dots never go away', await waitCollected(5, 15000));
await page.evaluate(() => document.getElementById('stuck-dots').remove());
await page.evaluate(() => { location.hash = '#YSchedule-view'; });
await page.waitForTimeout(300);
await openTool('Collect mode');
await page.waitForTimeout(200);
await shadowClick('Finish and share');
await page.waitForTimeout(500);
const colDl = page.waitForEvent('download');
await shadowClick('Download file');
const all = fs.readFileSync(await (await colDl).path(), 'utf8');
check('combined file lists every view', /Views: 5 from 4 pages/.test(all) && (all.match(/^===== View \d of 5:/gm) || []).length === 5, all.slice(0, 400));
check('the saved My Timetable view has the planner\'s contents and state', /Class planner on this page, showing: planner/.test(all) && /Planner settings: plannerSync=true/.test(all) && /#tssp-planner[^\n]*\n\s*#shadow-root[\s\S]*Add a course/.test(all), all.slice(all.indexOf('Class planner on this page'), all.indexOf('Class planner on this page') + 400));
check('saved views list the page\'s errors and the changed settings', /Errors on this page \(\d+\), oldest first:/.test(all) && /\n  [\d:]+ script error: [^\n]*test failure from the page/.test(all) && /Settings changed from the defaults: /.test(all), (all.match(/.*test failure from the page.*/) || ['no error line'])[0]);
check('saved views keep a toast that was gone before the save, and what was sent and answered', /What TSS showed and sent in this tab \(\d+, oldest first\):/.test(all) && /[\d:]+ toast: Your changes were saved/.test(all) && /request 200: POST \/sap\/opu\/odata4\/sap\/zenroll\/srvd\/v0001\/\$batch\n\s+sent: POST Packages\('1'\)\/Enroll\n\s+answers: 201 Created\n\s+says: success Enrolled in ABC 125/.test(all), (all.match(/What TSS showed[\s\S]{0,500}/) || ['none'])[0]);
check('saved views list address changes in the tab', /Navigation in this tab \(\d+, latest last\):\n  [\d:]+ address changed: #[^\n]*->/.test(all), (all.match(/Navigation in this tab[^\n]*\n[^\n]*/) || ['none'])[0]);
check('combined file names the pages', all.includes('tss.ucsd.edu/fiori#YSchedule-view') && all.includes('tss.ucsd.edu/fiori#Shell-home'));
check('combined file keeps the real page text', all.includes('(real page text)') && all.includes('"TSS Apps - Main Campus"') && !/Xxx/.test(all), all.match(/.*TSS Apps.*/)?.[0]);
check('finishing turns collect mode off', !(await collected()).on && (await pillText()) === '');
await shadowClick('Clear saved pages');
await page.waitForTimeout(300);
const leftover = await sw.evaluate(async () => Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith('collect:')).length);
check('clearing removes every saved page', (await collected()).entries.length === 0 && leftover === 0, String(leftover));
await page.keyboard.press('Escape');
await page.evaluate(() => { location.hash = '#Shell-home'; });
await page.waitForTimeout(300);

// Other TSS pages on a computer
{
  const dp = await ctx.newPage();
  await dp.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
  await dp.waitForFunction(() => document.documentElement.classList.contains('tssp-tables'));
  await dp.waitForTimeout(500);
  // On computers TSS gives each term its own table, with Units and no Attempted, Earned or Acad. Level.
  await dp.evaluate(() => {
    const cell = (t) => `<td class="sapMListTblCell"><span class="sapMText">${t}</span></td>`;
    const heads = ['Course', 'Course Title', 'Units', 'Grading Option', 'Grade', 'Grade Points'];
    const term = (name, rows) => `<li class="sapMLIB sapFGLI"><div class="sapMTitle"><span>${name}</span></div><table class="sapMListTbl"><thead><tr class="sapMListTblHeader">${
      heads.map((x) => `<th class="sapMListTblHeaderCell" role="columnheader">${x}</th>`).join('')}<th class="sapMListTblDummyCell"></th></tr></thead><tbody>${
      rows.map((r) => `<tr class="sapMListTblRow">${r.map(cell).join('')}<td class="sapMListTblDummyCell"></td></tr>`).join('')}</tbody></table></li>`;
    window.__ahOld = [...document.querySelectorAll('table.sapMListTbl')].find((t) => /Grade/.test(t.tHead.textContent) && /Course/.test(t.tHead.textContent));
    const ul = document.createElement('ul');
    ul.id = 'ah-terms';
    ul.innerHTML = term('2026/2027 Winter Quarter', [['ABC-101', 'Now', '4.00', 'Letter Grade', '', '']]) +
      term('2026/2027 Fall Quarter', [['ABC-125', 'Examples', '4.00', 'Letter Grade', 'A', '16.0000'], ['XYZ-010', 'Basics', '4.00', 'Letter Grade', 'B', '12.0000']]) +
      term('2025/2026 Summer Session 2', [['XYZ-006R', 'Pass', '4.00', 'CNV - Pass/No Pass', 'P', '']]);
    window.__ahOld.before(ul);
    window.__ahOld.remove();
  });
  await dp.waitForFunction(() => /3\.500/.test(document.querySelector('.tssp-ah-big')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const byTerm = await dp.evaluate(() => ({ gpa: document.querySelector('.tssp-ah-big')?.textContent, sub: document.querySelector('.tssp-ah-sub')?.textContent,
    terms: [...document.querySelectorAll('.tssp-ah-term')].map((t) => t.innerText.replace(/\s+/g, ' ')), dummy: Math.round(document.querySelector('.sapMListTblDummyCell').getBoundingClientRect().width) }));
  check('computer: the GPA is read from a table per term', byTerm.gpa === '3.500' && /12 units passed · 8 GPA units/.test(byTerm.sub) &&
    JSON.stringify(byTerm.terms) === JSON.stringify(['Winter Quarter 2027 1 course in progress', 'Fall Quarter 2026 8 units · GPA 3.500', 'Summer Session 2 2026 4 units · P/NP only']), JSON.stringify(byTerm));
  await dp.evaluate(() => { document.getElementById('ah-terms').replaceWith(window.__ahOld); });

  // TSS leaves a quarter out of "By Quarter" that its own course table has: TS+ counts it all the same.
  const partial = (hasTable) => (async () => {
    const q = await ctx.newPage();
    await q.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
    await q.waitForFunction(() => document.getElementById('tssplus-root'));
    await q.evaluate((hasTable) => {
      const cell = (t) => `<td class="sapMListTblCell"><span class="sapMText">${t}</span></td>`;
      const table = (heads, rows) => `<table class="sapMListTbl"><thead><tr class="sapMListTblHeader">${heads.map((x) => `<th class="sapMListTblHeaderCell" role="columnheader">${x}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr class="sapMListTblRow">${r.map(cell).join('')}</tr>`).join('')}</tbody></table>`;
      const term = (name, rows) => `<li class="sapMLIB sapFGLI"><div class="sapMTitle"><span>${name}</span></div>${table(['Course', 'Course Title', 'Units', 'Grading Option', 'Grade', 'Grade Points'], rows)}</li>`;
      const heads = ['Course', 'Course Title', 'Grade', 'Year', 'Session', 'Acad. Level', 'Attempted', 'Earned', 'Grade Points'];
      const all = [['ABC-101', 'Now', '', '2026/2027', 'Winter Quarter', 'Upper Division', '4.00', '0.00', ''], ['ABC-125', 'Examples', 'A', '2026/2027', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '16.0000'],
        ['XYZ-104', 'Left out', 'A-', '2025/2026', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '14.8000'], ['XYZ-118', 'Left out too', 'A', '2025/2026', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '16.0000'], ['XYZ-010', 'Basics', 'B', '2024/2025', 'Fall Quarter', 'Lower Division', '4.00', '4.00', '12.0000']];
      const old = [...document.querySelectorAll('table.sapMListTbl')].find((t) => /Grade/.test(t.tHead.textContent) && /Course/.test(t.tHead.textContent));
      const box = document.createElement('div');
      box.id = 'ah-views';
      const quarters = '<ul>' + term('2026/2027 Winter Quarter', [['ABC-101', 'Now', '4.00', 'Letter Grade', '', '']]) + term('2026/2027 Fall Quarter', [['ABC-125', 'Examples', '4.00', 'Letter Grade', 'A', '16.0000']]) + term('2024/2025 Fall Quarter', [['XYZ-010', 'Basics', '4.00', 'Letter Grade', 'B', '12.0000']]) + '</ul>';
      window.__views = [];
      const show = (name) => {
        box.innerHTML = `<ul class="sapMSegB" id="seg">${['By Quarter', 'By Course'].map((x) => `<li class="sapMSegBBtn${x === name ? ' sapMSegBBtnSel' : ''}">${x}</li>`).join('')}</ul>` + (name === 'By Quarter' ? quarters : table(heads, all));
        window.__view = name;
      };
      show('By Quarter');
      old.replaceWith(box);
      const txt = (t) => ({ getText: () => t });
      const list = {
        isA: (t) => t === 'sap.m.Table', getColumns: () => heads.map((x) => ({ getHeader: () => txt(x) })), getItems: () => all.map((r) => ({ getCells: () => r.map(txt) }))
      };
      const items = ['By Quarter', 'By Course'].map((x) => ({ getId: () => x, getText: () => x, oButton: { firePress: () => { window.__views.push(x); show(x); } } }));
      const seg = { isA: (t) => t === 'sap.m.SegmentedButton', getItems: () => items, getSelectedItem: () => window.__view, getDomRef: () => document.getElementById('seg') };
      const Element = { registry: { filter: (f) => [...(hasTable ? [list] : []), seg].filter(f) } };
      window.sap = { ui: { getCore: () => ({ isInitialized: () => true, byId: () => null }), require: (n) => (n === 'sap/ui/core/Element' ? Element : undefined) } };
    }, hasTable);
    await q.waitForFunction(() => /3\.675/.test(document.querySelector('.tssp-ah-big')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
    await q.waitForTimeout(700);
    const got = await q.evaluate(() => ({ gpa: document.querySelector('.tssp-ah-big')?.textContent, sub: document.querySelector('.tssp-ah-sub')?.textContent, left: document.querySelector('.tssp-ah-left')?.textContent || '',
      terms: document.querySelectorAll('.tssp-ah-term').length, views: window.__views, view: window.__view, unsure: !!document.querySelector('.tssp-ah-unsure'), boxes: document.querySelectorAll('[data-tssp-ah=terms]').length }));
    await q.close();
    return got;
  })();
  const [quiet, looked] = [await partial(true), await partial(false)];
  const whole = (g) => g.gpa === '3.675' && /^16 units passed · 16 GPA units/.test(g.sub) && g.terms === 4 && /^XYZ-104 A-, XYZ-118 A\. TSS leaves this quarter out/.test(g.left) && !g.unsure && g.boxes === 1 && g.view === 'By Quarter';
  check('computer: a quarter TSS leaves out of By Quarter still counts, and is named', whole(quiet) && quiet.views.length === 0, JSON.stringify(quiet));
  check('computer: without that table at hand, TS+ looks under By Course once and switches back', whole(looked) && looked.views.join() === 'By Course,By Quarter', JSON.stringify(looked));
  // A course page on a computer: sections in table columns, the facts as titled boxes, and labels in a form.
  await dp.evaluate(() => {
    const block = document.querySelector('.socPkgBlock');
    const t = document.createElement('div');
    t.id = 'soc-wide';
    const row = (sec, who) => `<tr class="sapMListTblRow"><td class="sapMListTblCell"><span class="sapMText">${sec}</span></td><td class="sapMListTblCell"><span class="sapMText">Tu, Th 11:00 am - 12:20 pm In Person @ Center Hall Room 119 Final Examination 03/18/2027 11:30 am - 02:29 pm In Person @ Center Hall Room 119</span></td><td class="sapMListTblCell"><a class="sapMLnk">${who}</a></td><td class="sapMListTblCell"><span class="sapMText">UC San Diego</span></td><td class="sapMListTblCell"><span class="sapMText">Scheduled</span></td></tr>`;
    t.innerHTML = '<div class="sapMListTblCnt socEventTable"><table class="sapMListTbl"><thead><tr>' + ['Section', 'Event Schedule', 'Instructor', 'Location', 'Event Status'].map((x) => `<th class="sapMListTblHeaderCell">${x}</th>`).join('') + '</tr></thead><tbody>' + row('001-000', 'Riley Stone') + '</tbody></table></div>';
    block.append(t);
    const f = document.createElement('div');
    f.id = 'form-wide';
    f.className = 'sapUiForm';
    f.innerHTML = '<div class="sapUiRespGridBreak"><span class="sapMLabel">Instructor:</span></div><div><a class="sapMLnk">Riley Stone</a></div><p id="tags">&lt;strong&gt;Upload it below.&lt;/strong&gt;</p><p id="mods">Modules (7)</p>';
    document.body.append(f);
  });
  await dp.waitForFunction(() => document.querySelector('#soc-wide .tssp-soc-sched') && document.querySelector('#form-wide .tssp-rmp'), null, { timeout: 5000 }).catch(() => {});
  const soc = await dp.evaluate(() => {
    const vis = [...document.querySelectorAll('#soc-wide th')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent);
    const btn = document.querySelector('.socRegisterBtn');
    return { vis, meets: document.querySelectorAll('#soc-wide .tssp-soc-meet').length, chip: !!document.querySelector('#form-wide .tssp-rmp'), tags: document.getElementById('tags').textContent, mods: document.getElementById('mods').textContent, btn: btn ? Math.round(btn.getBoundingClientRect().width) : 0 };
  });
  check('computer: a course page has one line per meeting and no filler columns', JSON.stringify(soc.vis) === JSON.stringify(['Section', 'Event Schedule', 'Instructor']) && soc.meets === 2, JSON.stringify(soc));
  check('computer: "Go To Enrollment" stays a normal button', soc.btn > 0 && soc.btn < 300, JSON.stringify(soc));
  const beside = await dp.evaluate(() => { const c = document.querySelector('#form-wide .tssp-rmp').getBoundingClientRect(); return c.width > 0; });
  check('the rating chip shows', beside);
  check('instructor in a form gets a rating, and tags shown as text are cleaned up', soc.chip && soc.tags === 'Upload it below.' && soc.mods === 'Courses (7)', JSON.stringify(soc));
  // An instructor picked in a box (the TEA request): the rating follows the box, not hidden text beside it, and changes with it.
  await dp.evaluate(() => {
    const f = document.createElement('div');
    f.id = 'form-pick';
    f.className = 'sapUiForm';
    f.innerHTML = '<div class="sapUiFormResGridCont"><div class="sapUiRespGridBreak"><span class="sapMLabel">Instructor:</span></div><div id="pick-cell"><div class="sapMFlexBox"><div class="sapMInputBase"><input class="sapMInputBaseInner" id="pick" value="Riley Stone"><span class="sapUiPseudoInvisibleText">1 suggestion</span></div></div></div></div>';
    document.body.append(f);
  });
  await dp.waitForFunction(() => document.querySelector('#pick-cell > .tssp-rmp'), null, { timeout: 5000 }).catch(() => {});
  const picked = () => dp.evaluate(() => ({ q: [...document.querySelectorAll('#form-pick .tssp-rmp')].map((c) => c.getAttribute('data-q')), beside: (() => { const c = document.querySelector('#pick-cell > .tssp-rmp'); const i = document.getElementById('pick').getBoundingClientRect(); return !!c && c.getBoundingClientRect().left >= i.right - 1 && Math.abs(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2 - i.top - i.height / 2) < 8; })() }));
  const pick1 = await picked();
  await dp.fill('#pick', 'Jordan Quill');
  await dp.evaluate(() => document.getElementById('pick').blur());
  await dp.waitForTimeout(900);
  const pick2 = await picked();
  check('an instructor picked in a form gets the right rating, beside the box', JSON.stringify(pick1.q) === '["riley stone"]' && pick1.beside && JSON.stringify(pick2.q) === '["jordan quill"]', JSON.stringify([pick1, pick2]));
  await dp.evaluate(() => { document.getElementById('form-pick').remove(); });
  await dp.evaluate(() => { document.getElementById('soc-wide').remove(); document.getElementById('form-wide').remove(); });
  // "Go To Enrollment" opens in this tab; with Ctrl or Command held it still gets its own.
  await dp.evaluate(() => {
    const b = document.getElementById('soc-enroll');
    b.onclick = () => setTimeout(() => { window.__opened = Boolean(window.open('https://tss.ucsd.edu/pages#ZUSModule-display?TileType=MYMOD&/Detail/x', '_blank', 'noopener,noreferrer')); }, 300);
  });
  const tabs = ctx.pages().length;
  await dp.locator('#soc-enroll').click();
  await dp.waitForTimeout(700);
  const here = await dp.evaluate(() => ({ hash: location.hash, opened: window.__opened }));
  check('"Go To Enrollment" opens in the same tab', /^#ZUSModule-display/.test(here.hash) && here.opened && ctx.pages().length === tabs, JSON.stringify([here, ctx.pages().length - tabs]));
  await dp.evaluate(() => { location.hash = '#YSchedule-view'; });
  const popup2 = ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await dp.locator('#soc-enroll').click({ modifiers: ['Control'] });
  const own = await popup2;
  check('"Go To Enrollment" with Ctrl held still opens a new tab', !!own && (await dp.evaluate(() => location.hash)) === '#YSchedule-view');
  if (own) await own.close();
  // My Courses: current courses first, completed ones after, and the course picked on the home page opens.
  await dp.evaluate(() => {
    const li = (code, term, status) => `<li class="sapMLIB sapMObjLItem" id="mc-${code}" onclick="window.__course = '${code}'"><span class="sapMObjLTitle">${code}</span><div class="sapMObjectAttributeDiv">${code} (P-001-001)</div><div class="sapMObjectAttributeDiv">${term}</div><span class="sapMObjStatusText">${status}</span></li>`;
    sessionStorage.setItem('tssp-open-course', JSON.stringify({ code: 'XYZ 10', q: '2027-1', at: Date.now() }));
    const ul = document.createElement('ul');
    ul.id = '__xmlview2--mymodList-listUl';
    ul.innerHTML = li('ABC-125', 'Fall Quarter 2026/2027', 'Completed with Success') + li('ABC-101', 'Spring Quarter 2026/2027', 'Enrolled') + li('XYZ-005', 'Spring Quarter 2025/2026', 'Completed with Success') + li('XYZ-010', 'Winter Quarter 2026/2027', 'Enrolled');
    document.body.append(ul);
    location.hash = '#ZUSModule-display?TileType=MYMOD&/MyModules';
  });
  await dp.waitForFunction(() => window.__course && document.querySelector('[data-tssp-sorted]'), null, { timeout: 5000 }).catch(() => {});
  const mc = await dp.evaluate(() => ({ order: [...document.querySelectorAll('[data-tssp-sorted] > li')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((x) => x.id.slice(3)), heading: document.querySelector('[data-tssp-done]')?.id, opened: window.__course, left: sessionStorage.getItem('tssp-open-course') }));
  check('My Courses: completed courses are at the bottom, newest first', JSON.stringify(mc.order) === JSON.stringify(['XYZ-010', 'ABC-101', 'ABC-125', 'XYZ-005']) && mc.heading === 'mc-ABC-125', JSON.stringify(mc));
  check('My Courses opens the course picked on the home page', mc.opened === 'XYZ-010' && mc.left === null, JSON.stringify(mc));
  await dp.evaluate(() => { document.getElementById('__xmlview2--mymodList-listUl').remove(); location.hash = '#YStudent-myAcademicHistory'; });
  // The phone fixes that also help on a computer: filters in one row, details under a row on one line, a smaller photo.
  const readDesk = () => dp.evaluate(() => {
    const shown = (e) => e.getClientRects().length > 0;
    const items = [...document.querySelectorAll('#soc-layout > .sapUiAFLayoutItem:not(.sapUiAFLayoutSpacer)')].filter(shown);
    const mid = (e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; };
    const btn = document.querySelector('.tssp-filter-toggle');
    return { shown: items.map((e) => e.dataset.filter), tops: new Set(items.map((e) => Math.round(e.getBoundingClientRect().top))).size, btn: btn && btn.textContent,
      btnW: btn ? Math.round(btn.getBoundingClientRect().width) : 0, go: btn ? Math.abs(mid(btn) - mid(document.getElementById('soc-go'))) : 99, goLeft: document.getElementById('soc-go').getBoundingClientRect().left > items[items.length - 1].getBoundingClientRect().right - 1,
      pop: Math.round(document.querySelector('.sapMListTblSubRow').getBoundingClientRect().height), photo: Math.round(document.getElementById('ah-photo').getBoundingClientRect().width) };
  });
  const d = await readDesk();
  check('computer: the filters you need are in one row with Go and "More filters"', JSON.stringify(d.shown) === JSON.stringify(['search', 'Academic Year', 'Term', 'Instructor']) && d.tops === 1 && d.btn === 'More filters (10)' && d.btnW < 200 && d.go < 20 && d.goLeft, JSON.stringify(d));
  check('computer: details under a row share a line, and the header photo is smaller', d.pop < 90 && d.photo === 104, JSON.stringify(d));
  await dp.locator('.tssp-filter-toggle').click();
  await dp.waitForTimeout(300);
  const dOpen = await readDesk();
  check('computer: "More filters" shows them all', dOpen.shown.length === 14 && dOpen.btn === 'Fewer filters', JSON.stringify(dOpen));
  await dp.reload();
  await dp.waitForFunction(() => document.querySelector('.tssp-filter-toggle'), null, { timeout: 5000 }).catch(() => {});
  check('computer: filters you left open stay open', (await readDesk()).shown.length === 14, JSON.stringify(await readDesk()));
  await dp.locator('.tssp-filter-toggle').click();
  // SAP's shorthand in plain words
  await dp.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'words';
    box.innerHTML = ['4 CRH', '1 CRH', 'CRH', 'CNV - Letter Grade', 'Validity: 03/15/2024 - 12/31/9999', '12/31/9999'].map((t) => `<p>${t}</p>`).join('') + '<div id="customer.my.holds::YUCSD_C_MYHOLDSList--t"><p>No items available.</p></div>';
    document.body.append(box);
  });
  await dp.waitForFunction(() => /units/.test(document.getElementById('words').textContent), null, { timeout: 4000 }).catch(() => {});
  const words = await dp.evaluate(() => [...document.querySelectorAll('#words p')].map((x) => x.textContent));
  check('SAP shorthand is put in plain words', JSON.stringify(words) === JSON.stringify(['4 units', '1 unit', 'units', 'Letter Grade', 'Validity: 03/15/2024 - no end date', 'No end date', 'You have no holds.']), JSON.stringify(words));
  await dp.close();
}

// Launcher: drag to the left edge, tuck while scrolling
const lb = await page.evaluate(() => { const r = document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await page.mouse.move(lb.x, lb.y);
await page.mouse.down();
await page.mouse.move(lb.x - 400, lb.y - 200, { steps: 8 });
await page.mouse.move(60, lb.y - 200, { steps: 4 });
await page.mouse.up();
await page.waitForTimeout(300);
const afterDrag = await page.evaluate(() => { const s = document.getElementById('tssplus-root').shadowRoot; return { left: s.querySelector('.launcher').getBoundingClientRect().left, menu: !!s.querySelector('.launcher-menu') }; });
check('launcher dragged to the left edge', afterDrag.left < 30, String(afterDrag.left));
check('dragging does not open the menu', !afterDrag.menu);
check('launcher position remembered', (await sw.evaluate(() => chrome.storage.local.get('launcherPos'))).launcherPos?.side === 'left');
await page.evaluate(() => { document.body.style.paddingBottom = '2000px'; });
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60); }
await page.waitForTimeout(200);
check('launcher tucks away while scrolling down', await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').classList.contains('tucked')));
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(60); }
await page.waitForTimeout(200);
check('launcher returns on scroll up', !(await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').classList.contains('tucked'))));
await page.evaluate(() => { document.body.style.paddingBottom = ''; window.scrollTo(0, 0); });
// The real home page scrolls an inner panel, not the page itself.
const sc = await page.locator('#ovp-scroll').boundingBox();
await page.mouse.move(sc.x + 300, sc.y + 200);
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60); }
await page.waitForTimeout(200);
check('launcher tucks when an inner panel scrolls (like the real home page)', await page.evaluate(() => document.getElementById('ovp-scroll').scrollTop > 0 && document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').classList.contains('tucked')));
await page.evaluate(() => { document.getElementById('ovp-scroll').scrollTop = 0; });
await page.waitForTimeout(200);

// Planner: data saved by an older TS+ (mixed quarters, a final taken for a class) is started over on the next reading.
await sw.evaluate(() => chrome.storage.local.set({ planner: { courses: [{ id: 'old1', color: '#00629b', hidden: false, code: 'OLD 1', title: '',
  meetings: [{ type: 'LE', days: ['F'], start: 480, end: 659, location: '', seen: '2027-01-08' }], source: 'tss', seen: '2027-01-08' }],
synced: { first: '2026-09-24', last: '2027-01-08', at: 1 } } }));
await page.evaluate(() => document.body.append(document.createElement('i')));
await page.waitForTimeout(2000);
const migrated = await sw.evaluate(async () => (await chrome.storage.local.get('planner')).planner);
check('planner starts over from data an older TS+ saved', migrated.v === 3 && !migrated.courses.some((c) => c.code === 'OLD 1') && migrated.syncs['2027-1'].first === '2027-01-11' && migrated.courses.every((c) => c.q === '2027-1'), JSON.stringify({ v: migrated.v, codes: migrated.courses.map((c) => c.code), syncs: migrated.syncs }));

// Class planner: a button in the home page's Upcoming Classes card, between the title and the count.
await page.waitForTimeout(1200);
const homeBtn = await page.evaluate(() => {
  const head = document.querySelector('#card12 .ovpHeaderContainer');
  const kids = head ? [...head.children].map((k) => k.classList.contains('tssp-plan-btn') ? 'button' : k.textContent.trim()) : [];
  return { kids, panels: document.getElementById('tssplus-root').shadowRoot.querySelectorAll('.panel').length };
});
check('home: "Class planner" sits between Upcoming Classes and the count', JSON.stringify(homeBtn.kids) === JSON.stringify(['Upcoming Classes', 'button', '0 classes']), JSON.stringify(homeBtn));
await page.evaluate(() => document.querySelector('.tssp-plan-btn').click());
await page.waitForFunction(() => document.getElementById('tssp-planner')?.shadowRoot.querySelectorAll('.course').length === 3, null, { timeout: 5000 }).catch(() => {});
const planned = await plan(`return {
  hash: location.hash, panels: document.getElementById('tssplus-root').shadowRoot.querySelectorAll('.panel').length,
  above: document.getElementById('tssp-planner').nextElementSibling === document.getElementById('timetable'),
  tssHidden: getComputedStyle(document.getElementById('timetable')).display === 'none',
  tabs: [...s.querySelectorAll('.seg button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')),
  note: s.querySelector('.sync-note')?.textContent || '', courses: [...s.querySelectorAll('.course')].map((c) => c.textContent), scan: [...s.querySelectorAll('button')].some((b) => /scan/i.test(b.textContent)) }`);
check('the button opens My Timetable showing the class planner, not a panel', planned.hash === '#ZTimetable-display' && planned.panels === 0 && planned.above && planned.tssHidden && JSON.stringify(planned.tabs) === '["Class planner*","Timetable"]', JSON.stringify(planned));
check('planner filled itself in from My Timetable, with no scan button', planned.courses.length === 3 && !planned.scan && /From your timetable, Jan 11 to Jan 15/.test(planned.note), JSON.stringify(planned));
const cols = await plan(`const b = (q) => s.querySelector(q).getBoundingClientRect(); return { cal: b('.plan-cal').right, course: b('.course').left, top: Math.abs(b('.plan-cal').top - s.querySelector('.plan').getBoundingClientRect().top) }`);
check('computer: the planner has the week on the left and the courses beside it', cols.course > cols.cal && cols.top < 2, JSON.stringify(cols));
check('planner left out the final exam', !planned.courses.some((c) => /8:00a/.test(c)), JSON.stringify(planned.courses));
check('planner names the course it has no times for, from My Courses', /No times yet for CAT 124 \(Winter Quarter 2027\)/.test(planned.note), planned.note);
check('planner titles and rooms come through', planned.courses.some((c) => /COGS 108 · Data Science in Practice/.test(c) && /CSB 001/.test(c)) && planned.courses.some((c) => /MATH 20C · Calculus III/.test(c) && /PCYNH 106/.test(c)), JSON.stringify(planned.courses));
check('planner draws calendar blocks', (await plan(`return s.querySelectorAll('.blk').length`)) === 3 + 1 + 3 + 2, String(await plan(`return s.querySelectorAll('.blk').length`)));
check('planner flags CSE 12 / MATH 20C conflict', (await plan(`return s.querySelectorAll('.blk.conflict').length`)) === 6);
if (shots) await page.locator('#tssp-planner').screenshot({ path: path.join(shots, 'planner.png') });

// .ics export needs quarter dates
await setSettings({ quarterStart: '2027-01-04', quarterEnd: '2027-03-12' });
await page.waitForTimeout(300);
const dl = page.waitForEvent('download');
await plan(`[...s.querySelectorAll('button')].find((b) => b.textContent.includes('Export .ics')).click()`);
const file = await dl;
const ics = fs.readFileSync(await file.path(), 'utf8');
check('ics export has 4 weekly events', (ics.match(/BEGIN:VEVENT/g) || []).length === 4);

// The quarter menu: each quarter has its own classes, and courses you add go to the one showing.
const pickQuarter = (q) => plan(`const m = s.querySelector('.plan-q select'); m.value = '${q}'; m.dispatchEvent(new Event('change')); return { now: m.isConnected ? m.value : s.querySelector('.plan-q select').value, courses: [...s.querySelectorAll('.course .code')].map((c) => c.textContent), names: [...s.querySelectorAll('.plan-q option')].map((o) => o.textContent) }`);
const spring = await pickQuarter('2027-2');
check('planner: another quarter starts empty', spring.now === '2027-2' && spring.courses.length === 0 && spring.names.includes('Winter 2027') && spring.names.includes('Spring 2027'), JSON.stringify(spring));
await plan(`[...s.querySelectorAll('button')].find((b) => b.textContent === '+ Add a course').click()`);
await plan(`const [code] = s.querySelectorAll('.section.card input'); code.value = 'ABC 125'; [...s.querySelectorAll('button')].find((b) => b.textContent === 'Add to planner').click()`);
await page.waitForTimeout(400);
const winterAgain = await pickQuarter('2027-1');
const springAgain = await pickQuarter('2027-2');
const savedPlan = await sw.evaluate(async () => (await chrome.storage.local.get('planner')).planner.courses.map((c) => `${c.q} ${c.code}`));
check('planner: a course you add stays in its quarter', winterAgain.courses.length === 3 && JSON.stringify(springAgain.courses) === '["ABC 125"]' && savedPlan.includes('2027-2 ABC 125') && savedPlan.length === 4, JSON.stringify([winterAgain.courses, springAgain.courses, savedPlan]));
await pickQuarter('2027-1');

// "Timetable" brings back TSS's own calendar, and the choice is remembered.
// The home page's Enrolled Courses card says CAT 124 was swapped for another course: the planner follows it.
await page.evaluate(() => {
  const row = (t, c) => `<li class="sapMLIB sapMObjLItem"><span class="sapMObjLTitle">${t}</span><span class="sapMObjectNumberText">4.00</span><div class="sapMObjectAttributeDiv">${c}</div><div class="sapMObjectAttributeDiv">2026/2027 Winter Quarter</div></li>`;
  document.body.insertAdjacentHTML('beforeend', `<div class="sapOvpBaseCard" id="swap-card"><div class="ovpHeaderContainer"><span class="sapOvpCardTitle">Enrolled Courses</span><span>4 Of 4</span></div><ul>${row('Basic Data Structures', 'CSE-012')}${row('Data Science in Practice', 'COGS-108')}${row('Calculus III', 'MATH-020C')}${row('Example Studies', 'ABC-125')}</ul></div>`);
});
await page.waitForTimeout(1800);
const swapped = await sw.evaluate(async () => { const d = (await chrome.storage.local.get('planner')).planner; return { list: d.enrolled.list.filter((e) => /winter/i.test(e.term) && /enrol/i.test(e.status)).map((e) => e.code).sort(), courses: d.courses.filter((c) => c.q === '2027-1').length }; });
check('planner: a course you swapped is replaced once the home page shows the new one', swapped.list.includes('ABC 125') && !swapped.list.includes('CAT 124') && swapped.courses === 3, JSON.stringify(swapped));
await page.evaluate(() => document.getElementById('swap-card').remove());

await plan(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Timetable').click()`);
await page.waitForTimeout(300);
const tt = await plan(`return { tssShown: getComputedStyle(document.getElementById('timetable')).display !== 'none', courses: s.querySelectorAll('.course').length }`);
check('"Timetable" shows TSS\'s calendar and puts the planner away', tt.tssShown && tt.courses === 0, JSON.stringify(tt));
check('the choice is remembered', (await sw.evaluate(async () => (await chrome.storage.local.get('plannerTab')).plannerTab)) === 'timetable');
await plan(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Class planner').click()`);
await page.waitForTimeout(200);

// Real TSS keeps the calendar in a screen-tall box with its own scroll bar, inside the scrolling page.
// The planner goes in front of that box, so the page has one scroll and does not jump back up.
const nested = await page.evaluate(async () => {
  const tt = document.getElementById('timetable');
  const mark = document.createComment('timetable');
  tt.before(mark);
  const art = document.createElement('article');
  art.className = 'sapFDynamicPage';
  art.innerHTML = '<div class="sapFDynamicPageContentWrapper" style="height:400px;overflow:auto"><div class="sapFDynamicPageContent"><div id="dsc" style="height:380px;overflow:auto"><div class="dsc-main"></div></div></div></div>';
  mark.before(art);
  art.querySelector('.dsc-main').append(tt);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(900);
  const host = document.getElementById('tssp-planner');
  const scroller = art.firstElementChild;
  const out = {
    inPage: host.parentElement === scroller.firstElementChild && host.nextElementSibling?.id === 'dsc',
    boxHidden: getComputedStyle(document.getElementById('dsc')).display === 'none',
    calendarShown: getComputedStyle(tt).display !== 'none',
    scrolls: scroller.scrollHeight > scroller.clientHeight + 200
  };
  scroller.scrollTop = 250;
  tt.append(document.createElement('i')); // UI5 touching the page sets TS+ looking again
  await wait(1600);
  out.stayed = scroller.scrollTop;
  mark.replaceWith(tt);
  art.remove();
  tt.querySelector('i').remove();
  await wait(900);
  out.back = document.getElementById('tssp-planner')?.nextElementSibling === tt && getComputedStyle(tt).display === 'none';
  return out;
});
check('planner sits in the page itself, in front of TSS\'s scrolling calendar box', nested.inPage && nested.boxHidden && nested.calendarShown && nested.scrolls, JSON.stringify(nested));
check('scrolling down the planner stays put when TSS changes the page', nested.stayed === 250, JSON.stringify(nested));
check('planner follows the calendar when TSS moves it', nested.back, JSON.stringify(nested));

await page.evaluate(() => { location.hash = '#Shell-home'; });
await page.waitForTimeout(400);
check('leaving My Timetable takes the planner out and gives TSS its calendar back', await page.evaluate(() => !document.getElementById('tssp-planner') && getComputedStyle(document.getElementById('timetable')).display !== 'none'));
await setSettings({ planner: false });
await page.waitForTimeout(400);
check('turning the planner off removes its button', await page.evaluate(() => !document.querySelector('.tssp-plan-btn')));
await setSettings({ planner: true });
await page.waitForTimeout(400);

// Theme via UI5
// High contrast: what TS+ draws goes black and white with it, and the old filter-based mode becomes plain dark.
{
  const look = () => page.evaluate(() => { const h = document.documentElement; const v = (n) => getComputedStyle(h).getPropertyValue(n).trim(); return { cls: ['tssp-dark', 'tssp-contrast', 'tssp-invert'].filter((c) => h.classList.contains(c)).join(), text: v('--tssp-text'), line: v('--tssp-line'), card: v('--tssp-card'), filter: getComputedStyle(h).filter, ui: document.getElementById('tssplus-root').className }; });
  await setSettings({ theme: 'sap_horizon_hcb' });
  await page.waitForTimeout(400);
  const hcb = await look();
  await setSettings({ theme: 'sap_horizon_hcw' });
  await page.waitForTimeout(400);
  const hcw = await look();
  await setSettings({ theme: 'invert' });
  await page.waitForTimeout(400);
  const old = await look();
  check('high contrast (dark) is white on black', hcb.cls === 'tssp-dark,tssp-contrast' && hcb.text === '#ffffff' && hcb.line === '#ffffff' && hcb.card === '#000000', JSON.stringify(hcb));
  check('high contrast (light) is black on white', hcw.cls === 'tssp-contrast' && hcw.text === '#000000' && hcw.line === '#000000' && hcw.card === '#ffffff', JSON.stringify(hcw));
  check('the old "fallback" dark mode turns into the real one', old.cls === 'tssp-dark' && old.filter === 'none', JSON.stringify(old));
}
await setSettings({ theme: 'sap_horizon_dark' });
await page.waitForTimeout(400);
check('dark theme applied through UI5', (await page.evaluate(() => window.__theme)) === 'sap_horizon_dark');
await page.waitForTimeout(400);
check('dark theme keeps the UC San Diego logo', (await page.evaluate(() => document.getElementById('shell-header-icon').src)) === 'https://tss.ucsd.edu/ucsd-logo.png', await page.evaluate(() => document.getElementById('shell-header-icon').src));
check('compact density applied', await page.evaluate(() => document.body.classList.contains('sapUiSizeCompact') && !document.body.classList.contains('sapUiSizeCozy')));

// Enroll wording
const para = await page.evaluate(() => document.querySelector('p').textContent);
check('booking wording replaced', para.includes('Enroll in Courses') && para.includes('Enrollment window') && para.includes('Facebook') && para.includes('cannot enroll'), para);
check('books that are books keep their name', para.includes('The Book of Nature, Comic Books'), para);

// Loading watchdog
await setSettings({ watchdogSeconds: 10 });
await page.evaluate(() => { document.getElementById('busy-slot').innerHTML = '<div class="sapUiLocalBusyIndicator"></div>'; });
await page.waitForFunction(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id=watchdog]'), null, { timeout: 16000 }).catch(() => {});
check('watchdog offers reload', (await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id=watchdog]')?.textContent || '')).includes('Reload'));

// Session recovery: remember the deep page, then expire.
await page.evaluate(() => { location.hash = '#YSchedule-view'; });
await page.waitForTimeout(400);
await page.evaluate(() => {
  const d = document.createElement('div');
  d.className = 'sapMDialog';
  d.textContent = 'Your session has expired. Please log on again.';
  document.body.append(d);
});
await page.waitForTimeout(600);
check('session expiry detected', (await shadowCount('.toast[data-id=session]')) === 1);
const last = await sw.evaluate(() => chrome.storage.local.get('lastLocation'));
check('last page remembered', /YSchedule-view/.test(last.lastLocation?.href || ''), last.lastLocation?.href);

if (shots) {
  await setSettings({ theme: 'default' });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('sched');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(shots, 'palette.png') });
}

// Wrong-page glitch: the address names the Student page, but TSS shows My Home. TS+ reloads by itself, at most twice.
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
  await gp.evaluate(() => sessionStorage.setItem('tssp-stuck-reloads', JSON.stringify([Date.now(), Date.now()])));
  await glitch();
  await gp.waitForTimeout(4000);
  const guard = await gp.evaluate(() => ({ stayed: !!window.__notReloaded, toast: document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id=stuck]')?.textContent || '' }));
  check('wrong-page glitch: never loops, offers Reload after two', guard.stayed && /Reload/.test(guard.toast), JSON.stringify(guard));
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

  // Usually TSS only needs to be asked again: the right page opens in place, with no reload and My Home out of sight meanwhile.
  const again = await ctx.newPage();
  await again.goto('https://tss.ucsd.edu/fiori#ZUSModule-display?TileType=MYMOD&/MyModules');
  await again.waitForFunction(() => document.getElementById('tssplus-root') && performance.now() > 8200); // past the tab's start, when TS+ gives TSS longer
  await again.evaluate(() => {
    window.__from = performance.now();
    window.__visits = [];
    addEventListener('hashchange', () => {
      window.__visits.push(location.hash);
      window.__seen = getComputedStyle(document.getElementById('__renderer0---homeApp-component---myhome')).opacity;
      window.__took = performance.now() - window.__from;
      document.getElementById('__renderer0---homeApp-component---myhome').style.display = 'none';
      document.body.insertAdjacentHTML('beforeend', '<div id="application-ZUSModule-display" style="height:50px">My Courses</div>');
    });
  });
  const steps = await again.evaluate(() => history.length);
  await showHome(again);
  await again.waitForTimeout(2500);
  const fixed = await again.evaluate(() => ({ stayed: !!window.__notReloaded, visits: window.__visits, seen: window.__seen, took: Math.round(window.__took), covered: document.documentElement.classList.contains('tssp-wrongpage'), steps: history.length }));
  check('wrong-page glitch: the right page opens in place, almost at once', fixed.stayed && JSON.stringify(fixed.visits) === JSON.stringify(['#ZUSModule-display?TileType=MYMOD&sap-app-origin-hint=&/MyModules']) && fixed.seen === '0' && fixed.took < 1200 && !fixed.covered && fixed.steps === steps, JSON.stringify(fixed));
  await again.close();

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
  await making.goto('https://tss.ucsd.edu/fiori#Shell-home');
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
  await kept.goto('https://tss.ucsd.edu/fiori#YStudent-Overview');
  await kept.waitForFunction(() => document.getElementById('tssplus-root') && performance.now() > 8200);
  await build(kept, 'application-YStudent-Overview-component');
  await kept.evaluate(() => { location.hash = '#YStudent-Overview?x=1'; });
  await kept.waitForTimeout(150);
  await kept.evaluate(() => { window.__visits = []; addEventListener('hashchange', () => window.__visits.push(location.hash)); });
  await showHome(kept);
  await kept.waitForTimeout(1500);
  check('wrong-page glitch: an app from before the address change does not count as on its way', await kept.evaluate(() => window.__visits.length > 0 || !window.__notReloaded));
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

  const home = await ctx.newPage();
  await home.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await home.waitForFunction(() => document.getElementById('tssplus-root'));
  await showHome(home);
  await home.waitForTimeout(6500);
  check('wrong-page glitch: My Home at its own address is left alone', await home.evaluate(() => !!window.__notReloaded));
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

// Popup renders
const extId = sw.url().split('/')[2];
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
check('popup renders settings', (await popup.locator('.opt').count()) > 10);
{
  const op = await ctx.newPage();
  const errs = [];
  op.on('pageerror', (e) => errs.push(e.message));
  await op.goto(popup.url().replace('popup.html', 'options.html'));
  await op.waitForTimeout(500);
  const o = { opts: await op.locator('.opt').count(), ratings: await op.locator('#ratings').isVisible(), errs };
  check('settings page renders, with nothing to allow for ratings', o.opts > 10 && !o.ratings && !errs.length, JSON.stringify(o));
  await op.close();
}
await popup.fill('#rem-label', 'First pass');
await popup.fill('#rem-at', '2030-01-10T09:00');
await popup.click('#add-reminder button');
await popup.waitForTimeout(500);
const alarms = await sw.evaluate(() => chrome.alarms.getAll());
check('reminder schedules 2 alarms', alarms.filter((a) => a.name.startsWith('rem|')).length === 2, String(alarms.length));
if (shots) {
  await popup.setViewportSize({ width: 380, height: 760 });
  await popup.screenshot({ path: path.join(shots, 'popup.png'), fullPage: true });
}

// Small phone layout fixes, on pieces shaped like the real pages.
{
  const pc = await ctx.newPage();
  await pc.setViewportSize({ width: 384, height: 719 });
  await pc.goto('https://tss.ucsd.edu/fiori#YStudent-myAcademicHistory');
  await pc.waitForFunction(() => document.documentElement.classList.contains('tssp-phonefit'));
  await pc.evaluate(() => {
    const cell = (l, v) => `<div class="sapMListTblSubCntRow"><div class="sapMListTblSubCntHdr"><span class="sapMText">${l}</span></div><div class="sapMListTblSubCntVal"><span class="sapMText">${v}</span></div></div>`;
    document.body.insertAdjacentHTML('afterbegin', `<div id="fixes" style="width:352px">
      <style>.sapMListTblSubCntRow { overflow: hidden }</style>
      <div class="sapMListTblSubCnt">${cell('Instructor', 'Riley Stone</span><button class="tssp-rmp" id="chip"><span>4.4</span></button><span>')}</div>
      <div class="sapMListTblSubCnt" id="pop">${cell('Time', '12:00 PM - 12:50 PM')}${cell('Days', 'TuTh')}${cell('Building', 'Example Hall')}${cell('Room', '')}</div>
      <div class="sapOvpBaseCard"><div class="ovpHeaderContainer" style="display:flex;width:358px"><div class="sapMFlexItem"><span class="sapMText sapOvpCardTitle" id="blank" style="margin:16px;display:inline-block"></span></div><div class="sapMFlexItem" id="count">0 classes</div></div><div class="sapUiCal"></div></div>
      <div class="sapUiMdcFilterBarBase"><div class="sapUiAFLayout"><div class="sapUiAFLayoutItem"><div class="sapUiVlt"><div class="sapUiVltCell" id="nolabel"><label>\u00a0:</label></div><div class="sapUiVltCell"><input type="search"></div></div></div></div></div>
      <div class="sapUxAPObjectPageNavigation"><div class="sapMSlt sapMSltFocused" id="menu" style="box-shadow:inset 0 0 0 2px blue">Enrollments</div></div></div>`);
  });
  await pc.waitForTimeout(1200);
  const got = await pc.evaluate(() => {
    const b = (e) => e.getBoundingClientRect();
    const rows = [...document.querySelectorAll('#pop > *')];
    const btn = document.querySelector('#fixes .tssp-plan-btn');
    return {
      time: Math.round(b(rows[0].querySelector('.sapMListTblSubCntVal')).height), sameLine: Math.abs(b(rows[0]).top - b(rows[1]).top) < 2, empty: getComputedStyle(rows[3]).display,
      title: getComputedStyle(document.getElementById('blank'), '::before').content, count: getComputedStyle(document.getElementById('count')).display, fits: !!btn && b(btn).right <= b(btn.parentElement).right && b(btn).left > b(document.getElementById('blank')).right,
      nolabel: getComputedStyle(document.getElementById('nolabel')).display, menu: getComputedStyle(document.getElementById('menu')).boxShadow
    };
  });
  const cut = await pc.evaluate(() => {
    const c = document.getElementById('chip').getBoundingClientRect();
    for (let e = document.getElementById('chip').parentElement; e && e.id !== 'fixes'; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (getComputedStyle(e).overflowY !== 'visible' && (r.top > c.top || r.bottom < c.bottom)) return e.className;
    }
    return '';
  });
  check('ratings: the chip is not cut off by the row it sits in', cut === '', cut);
  check('phone: a time range stays on one line, and an empty detail is left out', got.time < 26 && got.sameLine && got.empty === 'none', JSON.stringify(got));
  check('phone: Upcoming Classes keeps its title, with room for the planner button', /Upcoming Classes/.test(got.title) && got.count === 'none' && got.fits, JSON.stringify(got));
  check('phone: no empty line over the search box, no box around the section menu', got.nolabel === 'none' && got.menu === 'none', JSON.stringify(got));
  await pc.close();
}

await ctx.close();

// Phone emulation: touchscreen and a 412px-wide screen (the size of a typical Android phone).
{
  const phoneDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-phone-'));
  const phone = await chromium.launchPersistentContext(phoneDir, {
    channel: 'chromium',
    headless: true,
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`, '--touch-events=enabled']
  });
  await phone.route('https://tss.ucsd.edu/**', serve);
  await phone.route('https://www.ratemyprofessors.com/**', noRatings);
  const p = await phone.newPage();
  // Chromium on Linux reports a fine pointer even with touch on, so force the coarse-pointer media query.
  const cdp = await phone.newCDPSession(p);
  await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await p.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await p.waitForFunction(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.launcher'));
  const sh = (js) => p.evaluate(new Function(`const s = document.getElementById('tssplus-root').shadowRoot; ${js}`));
  check('phone: touchscreen detected', await p.evaluate(() => matchMedia('(pointer: coarse)').matches));
  check('phone: launcher is a comfortable tap target (>= 44px)', (await sh(`return s.querySelector('.launcher').getBoundingClientRect().width`)) >= 44);
  await sh(`s.querySelector('.launcher').click()`);
  check('phone: no keyboard shortcut shown in menu', !(await sh(`return s.querySelector('.launcher-menu').textContent`)).includes('Ctrl'));
  await sh(`[...s.querySelectorAll('.launcher-menu button')].find((b) => b.textContent.includes('Class planner')).click()`);
  const pl = (js) => p.evaluate(new Function(`const s = document.getElementById('tssp-planner')?.shadowRoot; ${js}`));
  await p.waitForFunction(() => document.getElementById('tssp-planner')?.shadowRoot.querySelectorAll('.course').length === 3, null, { timeout: 5000 }).catch(() => {});
  check('phone: planner fills in by itself (also when opened before it read the timetable)', (await pl(`return s ? s.querySelectorAll('.course').length : -1`)) === 3);
  check('phone: planner shows a day picker', (await pl(`return s.querySelectorAll('.day-picker button').length`)) === 5);
  const day = await pl(`
    const on = () => s.querySelector('.day-picker button.on');
    const first = { on: on().textContent, blocks: s.querySelectorAll('.blk').length };
    const free = [...s.querySelectorAll('.day-picker button')].find((b) => /free/.test(b.textContent));
    if (free) free.click();
    const out = { first, free: free ? { grid: !!s.querySelector('.cal'), says: s.querySelector('.plan-cal .empty')?.textContent || '' } : null, top: Math.round(document.getElementById('tssp-planner').getBoundingClientRect().top - document.getElementById('tssp-planner').parentElement.getBoundingClientRect().top) };
    [...s.querySelectorAll('.day-picker button')].find((b) => b.textContent.startsWith('Mon')).click();
    return { ...out, from: s.querySelector('.cal-times span')?.textContent };`);
  check('phone: planner opens on a day with classes, and a free day is not an empty grid', day.first.blocks > 0 && (!day.free || (!day.free.grid && /^No classes on/.test(day.free.says))), JSON.stringify(day));
  check('phone: planner tabs and buttons are at least 40px tall', (await pl(`return Math.min(...[...s.querySelectorAll('.seg button, .inpage-body .btn:not(.small)')].map((b) => b.getBoundingClientRect().height))`)) >= 40);
  if (shots) await p.screenshot({ path: path.join(shots, 'phone-planner.png') });

  // Timetable tab on a phone: a list of days in place of TSS's 7-column grid.
  await pl(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Timetable').click()`);
  await p.waitForTimeout(400);
  const ttList = await pl(`return { nav: !!s.querySelector('.tt-nav'), gridHidden: getComputedStyle(document.getElementById('timetable')).display === 'none', label: s.querySelector('.tt-range small')?.textContent }`);
  check('phone: Timetable shows a week list in place of TSS\'s grid', ttList.nav && ttList.gridHidden && ttList.label === 'This week', JSON.stringify(ttList));
  // The made-up classes are in the week of Mon Jan 11 2027: walk there with the arrows.
  const mondayNow = new Date(); mondayNow.setHours(12, 0, 0, 0); mondayNow.setDate(mondayNow.getDate() - ((mondayNow.getDay() + 6) % 7));
  const steps = Math.round((new Date(2027, 0, 11, 12) - mondayNow) / (7 * 864e5));
  if (steps > 0) {
    check('phone: an empty week offers the next week with classes', /Next classes: week of Jan 11/.test(await pl(`return s.querySelector('.tt-empty')?.textContent || ''`)));
  }
  for (let i = 0; i < Math.abs(steps); i++) await pl(`s.querySelector('[aria-label="${steps > 0 ? 'Next' : 'Previous'} week"]').click()`);
  await p.waitForTimeout(200);
  const week = await pl(`return { range: s.querySelector('.tt-range').firstChild.textContent, days: [...s.querySelectorAll('.tt-day')].map((d) => d.querySelector('.tt-day-head').firstChild.textContent + ': ' + [...d.querySelectorAll('.tt-item')].map((i) => i.querySelector('.tt-time').firstChild.textContent + ' ' + i.querySelector('.tt-what b').textContent + (i.classList.contains('final') ? ' final' : '')).join(', ')) }`);
  check('phone: the week list shows each day with its classes, in time order', week.range === 'Jan 11 to 17' && week.days[0] === 'Mon, Jan 11: 10:00a CSE 12, 10:00a MATH 20C' && week.days[1] === 'Tue, Jan 12: 2:00p COGS 108, 5:00p CSE 12', JSON.stringify(week));
  check('phone: the final shows as a final, and an empty Sunday is left out', week.days.includes('Sat, Jan 16: 8:00a CSE 12 final') && week.days.length === 6, JSON.stringify(week.days));
  await pl(`[...s.querySelectorAll('.tt-switch .btn')].find((b) => b.textContent === "Show TSS's grid").click()`);
  await p.waitForTimeout(400);
  const ttGrid = await pl(`return { shown: getComputedStyle(document.getElementById('timetable')).display !== 'none', list: !!s.querySelector('.tt-nav'), back: s.querySelector('.tt-switch .btn')?.textContent }`);
  check('phone: "Show TSS\'s grid" brings TSS\'s calendar back, with a way to the list', ttGrid.shown && !ttGrid.list && ttGrid.back === "Show as a list", JSON.stringify(ttGrid));
  await pl(`s.querySelector('.tt-switch .btn').click()`);
  await p.waitForTimeout(300);
  check('phone: "Show as a list" goes back to the list', await pl(`return !!s.querySelector('.tt-nav') && getComputedStyle(document.getElementById('timetable')).display === 'none'`));
  if (shots) await p.screenshot({ path: path.join(shots, 'phone-timetable.png') });
  await pl(`[...s.querySelectorAll('.seg button')].find((b) => b.textContent === 'Class planner').click()`);
  await p.waitForTimeout(200);
  await p.evaluate(() => { location.hash = '#Shell-home'; });
  await p.waitForTimeout(300);
  // The real home page on a phone: script-placed cards, as in the snapshot.
  await p.waitForFunction(() => window.__ovpReady && document.documentElement.classList.contains('tssp-ovpflow') && document.querySelector('#card01 [data-tssp-grid]'), null, { timeout: 12000 }).catch(() => {});
  const home = await p.evaluate(() => {
    const vis = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
    const order = ['card08', 'card01', 'card05', 'card12']; // the profile bar goes first; More Links joined TSS Apps
    const rects = order.map((id) => document.getElementById(id).getBoundingClientRect());
    const gaps = rects.slice(1).map((r, i) => Math.round(r.top - rects[i].bottom));
    return { alumni: vis('card00'), des: vis('card02'), gaps, ordered: gaps.every((g) => g >= -1), maxGap: Math.max(...gaps) };
  });
  check('phone: main campus mode hides the UCSD Alumni card', !home.alumni);
  check('phone: main campus mode hides the Extended Studies card', !home.des);
  check('phone: cards keep their on-screen order with no overlaps', home.ordered, JSON.stringify(home.gaps));
  check('phone: hidden cards leave no holes', home.maxGap < 30, JSON.stringify(home.gaps));
  // More Links joins TSS Apps, without Canvas, Class Planner and voter registration.
  const merged = await p.evaluate(() => ({
    linksHidden: getComputedStyle(document.getElementById('card03')).display === 'none',
    apps: [...document.querySelectorAll('#card01 ul li')].map((li) => li.textContent.trim())
  }));
  check('phone: More Links is gone and its kept links are in TSS Apps', merged.linksHidden && JSON.stringify(merged.apps.slice(8)) ===
    JSON.stringify(['Degree Audit', 'Financial Aid', 'Order Transcripts', 'Triton Cash Account', 'TritonPay', 'Virtual Advising Center']), JSON.stringify(merged));
  await p.evaluate(() => { window.__row = undefined; document.querySelector('#card01 [data-tssp-copy="TritonPay"]').scrollIntoView({ block: 'center' }); });
  await p.locator('#card01 [data-tssp-copy="TritonPay"]').tap();
  await p.waitForTimeout(200);
  check('phone: a moved link opens what TSS\'s own link opens', (await p.evaluate(() => window.__row)) === 'TritonPay', String(await p.evaluate(() => window.__row)));
  // TSS settles a tile's picture after drawing it: first a sharper "@2" file that may not exist, then the plain one.
  const pic = (wait) => p.evaluate(async (wait) => {
    const orig = [...document.querySelectorAll('#card03 li')].find((li) => li.textContent.trim() === 'Financial Aid').querySelector('img');
    if (wait === 'sharp') orig.setAttribute('src', 'https://tss.ucsd.edu/pics/aid@2.png');
    if (wait === 'plain') orig.setAttribute('src', 'https://tss.ucsd.edu/pics/aid.png');
    document.getElementById('card01').append(document.createComment('TSS redraws')); // UI5 touching the page
    await new Promise((r) => setTimeout(r, 1500));
    return document.querySelector('#card01 [data-tssp-copy="Financial Aid"] img').getAttribute('src');
  }, wait);
  const picSharp = await pic('sharp');
  const picPlain = await pic('plain');
  check('phone: a moved link\'s picture follows TSS\'s, and falls back when the sharper file is missing', picSharp === 'https://tss.ucsd.edu/pics/aid.png' && picPlain === 'https://tss.ucsd.edu/pics/aid.png', JSON.stringify({ picSharp, picPlain }));
  // Seen on the real site: TSS redraws More Links (fresh rows, without TS+'s tile marks) and the copies made
  // from those rows were plain list rows in the grid (icon cut off, arrow showing, no name).
  const redrawn = await p.evaluate(async () => {
    document.querySelectorAll('[data-tssp-copy]').forEach((el) => el.remove());
    const ul = document.querySelector('#card03 ul');
    ul.replaceWith(ul.cloneNode(true));
    for (const el of document.querySelectorAll('#card03 *')) {
      for (const a of [...el.attributes]) if (/^data-tssp-(tile|flat|grid)/.test(a.name)) el.removeAttribute(a.name);
    }
    await new Promise((r) => setTimeout(r, 1500));
    const copies = [...document.querySelectorAll('#card01 [data-tssp-copy]')];
    return {
      copies: copies.length,
      tiles: copies.filter((c) => c.hasAttribute('data-tssp-tile')).length,
      named: copies.filter((c) => { const t = c.querySelector('[data-tssp-tile-text]'); return t && t.getBoundingClientRect().width > 20; }).length,
      arrows: copies.filter((c) => [...c.querySelectorAll('.sapMLIBImgNav')].some((a) => getComputedStyle(a).display !== 'none')).length
    };
  });
  check('phone: moved links stay grid tiles when TSS redraws More Links first', redrawn.copies === 6 && redrawn.tiles === 6 && redrawn.named === 6 && redrawn.arrows === 0, JSON.stringify(redrawn));
  // The enrollment page (an ObjectPage, shaped like a collected snapshot): a big "Enroll / Save" in TSS's
  // fixed 40px bottom strip, fields in two columns, tap-to-pick boxes, and the endless loading section put away.
  await p.evaluate(() => {
    window.__enrolled = 0;
    window.__picked = [];
    const field = (label, value, edit) => '<div class="sapMVBox sapMFlexBox sapUiSmallMargin" style="margin:16px">' +
      '<div class="sapMFlexItem"><label class="sapMLabel">' + label + '</label></div>' +
      '<div class="sapMFlexItem"><div class="sapMHBox sapMFlexBox" style="display:flex"><div class="sapMObjStatus"><span class="sapMObjStatusText">' + value + '</span></div>' +
      (edit ? '<button class="sapMBtnBase sapMBtn customEditBtn' + (edit === 'off' ? ' sapMBtnDisabled' : '') + '" id="edit-' + label.split(' ')[0] + '" onclick="window.__picked.push(\'' + label + '\')"><span class="sapMBtnInner">v</span></button>' : '') +
      '</div></div></div>';
    document.body.insertAdjacentHTML('beforeend', '<div class="sapUxAPObjectPageLayout" id="enroll-page" style="position:fixed;inset:0;z-index:5;overflow:auto;background:#1d232a;color:#f5f6f7">' +
      '<header class="sapUxAPObjectPageHeaderDetails"><span class="sapMLabel">sticky</span><span class="sapMText">ABC-125</span></header>' +
      '<div class="sapUxAPObjectPageHeaderContent"><span class="sapUxAPObjectPageHeaderContentImageContainer" id="enroll-avatar" style="display:block;width:80px;height:80px"></span>' +
      '<h2>Introduction to Example Studies</h2><div class="sapMFlexBox sapMFlexBoxWrapWrap" id="enroll-fields" style="display:flex;flex-wrap:wrap">' +
      field('Course', 'ABC-125') + field('Credits', '4 CRH', 'off') + field('Viewing', 'Main Campus All Courses (UN)', 'on') +
      field('Grading Option', 'Select', 'on') + field('Academic Year &amp; Session', '2026/2027 - Winter Quarter') +
      field('Event Package Name', 'ABC-125 (P-001-001)') + field('Open Seats', '58') + '</div></div>' +
      '<section class="sapUxAPObjectPageSection sapUiLocalBusy" id="enroll-loadingSection" style="display:block;height:120px"><div class="sapUxAPBlockContainer"><div class="sapMVBox"></div></div>' +
      '<div class="sapMBusyIndicator">...</div><div style="display:none">Show More</div></section>' +
      '<div class="sapUiFormResGridCont">' +
      '<div class="sapUiRespGridBreak" id="pair-room-l"><span class="sapMLabel"><bdi>Location / Room</bdi></span></div><div id="pair-room-v"><span class="sapMText">Center Hall Room 119</span></div>' +
      '<div class="sapUiRespGridBreak" id="pair-mod-l"><span class="sapMLabel"><bdi>Modality</bdi></span></div><div id="pair-mod-v"><span class="sapMText" id="pair-mod-t"></span></div></div>' +
      '<section class="sapUxAPObjectPageFooter sapMFooter-CTX" id="enroll-foot" style="position:fixed;left:8px;right:8px;bottom:8px;height:40px;overflow:hidden">' +
      '<div class="sapMTB sapMOTB sapUxAPObjectPageFloatingFooter" style="display:flex;height:40px;align-items:center">' +
      '<button class="sapMBtnBase sapMBtn" id="enroll-btn" onclick="window.__enrolled++"><span class="sapMBtnInner sapMBtnEmphasized"><span class="sapMBtnContent"><bdi>Enroll / Save</bdi></span></span></button>' +
      '<button class="sapMBtnBase sapMBtn" id="star-btn"><span class="sapMBtnInner">*</span></button></div></section></div>');
  });
  await p.waitForTimeout(900);
  const en = await p.evaluate(() => {
    const box = (id) => document.getElementById(id).getBoundingClientRect();
    const b = box('enroll-btn');
    const foot = box('enroll-foot');
    const l = document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').getBoundingClientRect();
    const f = (name) => document.querySelector(`[data-tssp-field="${name}"]`)?.getBoundingClientRect();
    const course = f('Course'), credits = f('Credits'), grading = f('Grading Option');
    return {
      w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth, uncut: b.bottom <= foot.bottom + 0.5 && b.top >= foot.top - 0.5,
      star: getComputedStyle(document.getElementById('star-btn')).display !== 'none', clear: l.bottom <= foot.top,
      twoCols: !!course && !!credits && Math.abs(course.top - credits.top) < 2 && credits.left > course.right,
      gradingWide: !!grading && grading.width > innerWidth * 0.7,
      avatar: getComputedStyle(document.getElementById('enroll-avatar')).display,
      picks: [...document.querySelectorAll('[data-tssp-pick]')].map((r) => r.closest('[data-tssp-field]').getAttribute('data-tssp-field')).sort()
    };
  });
  check('phone: "Enroll / Save" is a big full-width button, star kept', en.w > en.vw * 0.6 && en.h >= 44 && en.star, JSON.stringify(en));
  check('phone: TSS\'s 40px bottom strip grows so the Enroll button is not cut off', en.uncut, JSON.stringify(en));
  check('phone: the TS+ circle stays clear of the Enroll bar', en.clear, JSON.stringify(en));
  check('phone: enrollment fields in two columns, what you can change on its own row, no big icon',
    en.twoCols && en.gradingWide && en.avatar === 'none' && en.picks.join() === 'Grading Option,Viewing', JSON.stringify(en));
  const shown = (id) => p.evaluate((id) => getComputedStyle(document.getElementById(id)).display !== 'none', id);
  check('phone: class details with nothing in them are left out, filled ones stay',
    !(await shown('pair-mod-l')) && !(await shown('pair-mod-v')) && (await shown('pair-room-l')) && (await shown('pair-room-v')));
  await p.evaluate(() => { document.getElementById('pair-mod-t').textContent = 'In Person'; });
  await p.waitForTimeout(700);
  check('phone: an empty detail comes back when TSS fills it', (await shown('pair-mod-l')) && (await shown('pair-mod-v')));
  await p.locator('[data-tssp-field="Grading Option"] [data-tssp-pick]').tap({ position: { x: 30, y: 20 } });
  await p.locator('#edit-Viewing').tap();
  check('phone: tapping a field box presses TSS\'s own button, and the arrow still works', (await p.evaluate(() => window.__picked.join())) === 'Grading Option,Viewing', await p.evaluate(() => window.__picked.join()));
  await p.locator('#enroll-btn').tap();
  check('phone: the big Enroll button is still TSS\'s own button', (await p.evaluate(() => window.__enrolled)) === 1);
  await p.waitForTimeout(4600);
  check('phone: TSS\'s empty loading section is put away after a few seconds', await p.evaluate(() => getComputedStyle(document.getElementById('enroll-loadingSection')).display === 'none'));
  await p.evaluate(() => document.querySelector('#enroll-loadingSection .sapMVBox').append('Prerequisites'));
  await p.waitForTimeout(1300);
  check('phone: the loading section comes back when TSS fills it', await p.evaluate(() => getComputedStyle(document.getElementById('enroll-loadingSection')).display !== 'none'));
  await p.evaluate(() => document.getElementById('enroll-page').remove());

  // My Courses: a list title beside a search box gets its own line instead of "Modul...".
  await p.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div class="sapMList" id="mods" style="position:fixed;left:0;right:0;top:0;z-index:5;background:#fff">' +
    '<div class="sapMIBar sapMTB sapMListHdr sapMListHdrTBar" style="display:flex;align-items:center;height:44px;padding:0 16px">' +
    '<h1 class="sapMTitle sapMTitleNoWrap sapMTitleMaxWidth sapMTBShrinkItem" id="mods-title" style="flex:0 1 auto;max-width:100%;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis"><span>Modules (7)</span></h1>' +
    '<div class="sapMTBSpacer" style="flex:1"></div><div class="sapMSF sapMTBShrinkItem" id="mods-search" style="width:268px;flex:0 1 auto"><form><input style="width:100%"></form></div>' +
    '<button class="sapMBtn" style="width:32px">F</button></div></div>'));
  await p.waitForTimeout(100);
  const mods = await p.evaluate(() => {
    const t = document.getElementById('mods-title');
    const sf = document.getElementById('mods-search').getBoundingClientRect();
    return { cut: t.scrollWidth > t.clientWidth + 1, titleBottom: Math.round(t.getBoundingClientRect().bottom), searchTop: Math.round(sf.top), searchW: Math.round(sf.width) };
  });
  check('phone: a list title beside a search box is not cut off, the search box goes below', !mods.cut && mods.searchTop >= mods.titleBottom && mods.searchW > 200, JSON.stringify(mods));
  await p.evaluate(() => document.getElementById('mods').remove());

  // The profile card is a slim bar with name and TSN; tapping it shows the photo, email and address.
  const me = () => p.evaluate(() => {
    const card = document.getElementById('card08');
    const bar = card.querySelector('.tssp-me');
    const shown = (id) => { const el = document.getElementById(id); return !!el && el.getClientRects().length > 0; };
    return { bar: bar && bar.textContent, expanded: bar && bar.getAttribute('aria-expanded'), h: Math.round(card.getBoundingClientRect().height),
      mail: shown('me-mail'), addr: shown('me-addr'), dupName: shown('me-name') };
  });
  const closed = await me();
  check('phone: the profile is a slim bar with name and TSN', closed.bar === 'Jordan QuillTSN A12345678' && closed.h < 90 && !closed.mail && !closed.addr, JSON.stringify(closed));
  if (shots) await p.screenshot({ path: path.join(shots, 'phone-profile-closed.png') });
  await p.locator('#card08 .tssp-me').tap();
  await p.waitForTimeout(200);
  const opened = await me();
  check('phone: tapping the bar shows the rest of the card, without the name twice', opened.mail && opened.addr && !opened.dupName && opened.expanded === 'true', JSON.stringify(opened));
  if (shots) await p.screenshot({ path: path.join(shots, 'phone-profile-open.png') });
  await p.locator('#card08 .tssp-me').tap();
  await p.waitForTimeout(200);
  check('phone: tapping again folds it back', !(await me()).mail);
  const setPhone = (patch) => phone.serviceWorkers()[0].evaluate(async (pt) => {
    const cur = (await chrome.storage.sync.get('settings')).settings || {};
    await chrome.storage.sync.set({ settings: Object.assign(cur, pt) });
  }, patch);
  await setPhone({ compactProfile: false });
  await p.waitForTimeout(500);
  const plain = await me();
  check('phone: turning the profile bar off brings back TSS\'s card', !plain.bar && plain.mail && plain.dupName, JSON.stringify(plain));
  await setPhone({ compactProfile: true });
  await p.waitForTimeout(500);
  const grid = await p.evaluate(() => {
    const ul = document.querySelector('#card01 ul');
    const tiles = [...ul.querySelectorAll('[data-tssp-tile]')];
    return {
      display: getComputedStyle(ul).display,
      tiles: tiles.length,
      arrowsHidden: [...ul.querySelectorAll('.sapMLIBImgNav')].every((a) => getComputedStyle(a).display === 'none'),
      perRow: new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().top))).size,
      card: Math.round(document.getElementById('card01').getBoundingClientRect().height)
    };
  });
  check('phone: link list becomes an icon grid', grid.display === 'grid' && grid.tiles === 8 + 6, JSON.stringify(grid));
  check('phone: grid arrows hidden', grid.arrowsHidden);
  check('phone: 14 links (8 + 6 from More Links) fit in 4 rows', grid.perRow === 4, String(grid.perRow));
  check('phone: the card fits the grid, still shorter than the 8-link list was (about 700px)', grid.card < 520, String(grid.card));
  check('phone: "No classes" picture removed, text kept', await p.evaluate(() => getComputedStyle(document.querySelector('#upcoming-empty svg')).display === 'none' && getComputedStyle(document.getElementById('upcoming-empty')).display !== 'none'));
  await p.evaluate(() => { window.__row = undefined; });
  await p.locator('#card01 [data-tssp-tile]').first().tap();
  check('phone: tapping a grid icon still opens it', (await p.evaluate(() => window.__row)) === 'Schedule of Classes');
  if (shots) {
    await p.evaluate(() => { document.getElementById('ovp-scroll').scrollTop = 0; });
    await p.screenshot({ path: path.join(shots, 'phone-home.png') });
  }

  // Turning "One app grid" off brings More Links back (the hide tool below uses that card).
  await setPhone({ mergeLinks: false });
  await p.waitForTimeout(500);
  check('phone: turning "One app grid" off brings More Links back', await p.evaluate(() => getComputedStyle(document.getElementById('card03')).display !== 'none' && !document.querySelector('[data-tssp-copy]')));
  // Hide tool with real touch taps on a home page card.
  await sh(`s.querySelector('.launcher').click()`);
  await sh(`[...s.querySelectorAll('.launcher-menu button')].find((b) => b.textContent.includes('Hide things')).click()`);
  await p.waitForTimeout(200);
  await p.evaluate(() => { window.__row = undefined; document.querySelector('#card03 li[data-row="Canvas"]').scrollIntoView({ block: 'center' }); });
  await p.waitForTimeout(200);
  await p.locator('#card03 li[data-row="Canvas"]').tap();
  await p.waitForTimeout(200);
  const tapMsg = await sh(`return s.querySelector('.pick-msg').textContent`);
  check('phone: tapping a link selects that link', tapMsg === 'Hide "Canvas"?', tapMsg);
  check('phone: the tap does not open the link', (await p.evaluate(() => window.__row)) === undefined);
  await sh(`[...s.querySelectorAll('.pick-sheet button')].find((b) => b.textContent === 'Select bigger area').click()`);
  await p.waitForTimeout(100);
  const bigger = await sh(`return s.querySelector('.pick-msg').textContent`);
  check('phone: one "Select bigger area" reaches the whole card', bigger === 'Hide "More Links - Main Campus"?', bigger);
  await sh(`[...s.querySelectorAll('.pick-sheet button')].find((b) => b.textContent === 'Hide').click()`);
  await p.waitForTimeout(300);
  const afterHide = await p.evaluate(() => {
    const a = document.getElementById('card01').getBoundingClientRect();
    const b = document.getElementById('card05').getBoundingClientRect();
    return { hidden: getComputedStyle(document.getElementById('card03')).display === 'none', gap: Math.round(b.top - a.bottom) };
  });
  check('phone: card hidden without leaving a hole', afterHide.hidden && afterHide.gap < 30, JSON.stringify(afterHide));
  // Web component rows can be picked too.
  await p.evaluate(() => document.querySelector('#wc-links ui5-li').scrollIntoView({ block: 'center' }));
  await p.waitForTimeout(200);
  await p.locator('#wc-links ui5-li').first().tap();
  await p.waitForTimeout(200);
  check('phone: tapping a web component row selects it', (await sh(`return s.querySelector('.pick-msg').textContent`)) === 'Hide "Canvas"?');
  await sh(`[...s.querySelectorAll('.pick-sheet button')].find((b) => b.textContent === 'Done').click()`);
  await p.reload();
  await p.waitForFunction(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.launcher'));
  await p.waitForTimeout(1500);
  check('phone: card stays hidden after reload', await p.evaluate(() => getComputedStyle(document.getElementById('card03')).display === 'none'));
  // Other TSS pages, shaped like the real ones (see mock-pages.html)
  const pg = await phone.newPage();
  await pg.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
  await pg.waitForFunction(() => document.querySelector('.tssp-filter-toggle'), null, { timeout: 8000 }).catch(() => {});
  await pg.waitForTimeout(300);
  const t = await pg.evaluate(() => {
    // One course has a long Note detail; the others have the usual six.
    const sub = [...document.querySelectorAll('#ah-body > .sapMListTblSubRow')];
    const noted = sub.find((r) => r.textContent.includes('writing requirement'));
    const plain = sub.find((r) => r !== noted);
    const first = noted.querySelectorAll('.sapMListTblSubCntRow');
    const tops = new Set([...plain.querySelectorAll('.sapMListTblSubCntRow')].map((r) => Math.round(r.getBoundingClientRect().top)));
    return {
      pop: Math.round(plain.getBoundingClientRect().height),
      lines: tops.size,
      wide: Math.round(first[first.length - 1].getBoundingClientRect().width),
      narrow: Math.round(first[0].getBoundingClientRect().width),
      table: Math.round(document.getElementById('ah-table').getBoundingClientRect().height)
    };
  });
  check('phone: table details sit 3 to a line (6 details in 2 lines)', t.lines === 2, JSON.stringify(t));
  check('phone: each course takes far less room (details were about 280px)', t.pop < 100, JSON.stringify(t));
  check('phone: a long detail gets a whole line', t.wide > t.narrow * 2, JSON.stringify(t));
  check('phone: header photo shrinks to 64px', (await pg.evaluate(() => Math.round(document.getElementById('ah-photo').getBoundingClientRect().width))) === 64);
  const f = await pg.evaluate(() => ({
    shown: [...document.querySelectorAll('#soc-layout > .sapUiAFLayoutItem[data-filter]')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.dataset.filter),
    btn: document.querySelector('.tssp-filter-toggle')?.textContent,
    header: Math.round(document.getElementById('soc-header').getBoundingClientRect().height)
  }));
  check('phone: filters keep search, required and filled-in ones', JSON.stringify(f.shown) === JSON.stringify(['search', 'Academic Year', 'Term', 'Instructor']), JSON.stringify(f));
  check('phone: the rest fold behind "More filters"', f.btn === 'More filters (10)' && f.header < 360, JSON.stringify(f));
  const goRow = await pg.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const fields = [...document.querySelectorAll('#soc-layout > .sapUiAFLayoutItem[data-filter]')].filter((x) => getComputedStyle(x).display !== 'none');
    const go = box(document.getElementById('soc-go'));
    const toggle = box(document.querySelector('.tssp-filter-toggle'));
    return { goTop: Math.round(go.top), fieldsBottom: Math.round(Math.max(...fields.map((x) => box(x).bottom))), goBottom: Math.round(go.bottom), toggleTop: Math.round(toggle.top), right: Math.round(innerWidth - go.right) };
  });
  check('phone: with filters folded, Go and Adapt Filters sit on their own row, not over a field', goRow.goTop >= goRow.fieldsBottom && goRow.goBottom <= goRow.toggleTop + 1, JSON.stringify(goRow));
  await pg.locator('.tssp-filter-toggle').tap();
  await pg.waitForTimeout(200);
  const f2 = await pg.evaluate(() => ({
    shown: [...document.querySelectorAll('#soc-layout > .sapUiAFLayoutItem[data-filter]')].filter((x) => getComputedStyle(x).display !== 'none').length,
    btn: document.querySelector('.tssp-filter-toggle')?.textContent
  }));
  check('phone: "More filters" shows them all again', f2.shown === 14 && f2.btn === 'Fewer filters', JSON.stringify(f2));
  // Typing into a folded filter keeps it out after folding again.
  await pg.locator('#soc-layout [data-filter="Building"] input').fill('CENTR');
  await pg.locator('.tssp-filter-toggle').tap();
  await pg.waitForTimeout(300);
  const f3 = await pg.evaluate(() => [...document.querySelectorAll('#soc-layout > .sapUiAFLayoutItem[data-filter]')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.dataset.filter));
  check('phone: a filter you filled in stays out after "Fewer filters"', f3.includes('Building') && f3.length === 5, JSON.stringify(f3));
  const cal = await pg.evaluate(() => ({ cal: Math.round(document.getElementById('tt-cal').getBoundingClientRect().width), vw: document.documentElement.clientWidth }));
  check('phone: timetable uses the full screen width', cal.cal === cal.vw, JSON.stringify(cal));
  // Academic History: GPA, term summaries and the transcript PDF, in TSS's own page
  const ah = await pg.evaluate(() => {
    const box = document.querySelector('[data-tssp-ah=terms]');
    return {
      gpa: box && box.querySelector('.tssp-ah-big').textContent,
      sub: box && box.querySelector('.tssp-ah-sub').textContent,
      terms: box ? [...box.querySelectorAll('.tssp-ah-term')].map((t) => t.textContent) : [],
      noteHidden: getComputedStyle(document.getElementById('ah-term-note')).display === 'none',
      cumHidden: getComputedStyle(document.getElementById('ah-cum-note')).display === 'none',
      total: document.querySelector('[data-tssp-ah=cumulative] .tssp-ah-total')?.textContent,
      upper: document.querySelector('[data-tssp-ah=cumulative] > .tssp-ah-sub')?.textContent,
      fits: box ? box.getBoundingClientRect().right <= innerWidth : false
    };
  });
  const ahRows = () => pg.evaluate(() => [...document.querySelectorAll('#ah-body > tr.sapMListTblRow')].map((r) => r.querySelector('td').textContent));
  const sortedRows = await ahRows();
  const popinsKept = await pg.evaluate(() => [...document.querySelectorAll('#ah-body > tr.sapMListTblRow')].every((r) => r.nextElementSibling && r.nextElementSibling.classList.contains('sapMListTblSubRow') &&
    r.nextElementSibling.textContent.includes(r.querySelector('td').textContent === 'POLI-100B' ? 'writing requirement' : 'Session')));
  check('phone: courses are listed newest term first, each with its own details', sortedRows.join() === 'CSE-100,POLI-100B,CSE-008B,MATH-020B,PHYS-002A,CAT-001,CSE-008A,MATH-020A' && popinsKept, JSON.stringify([sortedRows, popinsKept]));
  check('phone: Academic History shows the GPA where TSS says "future release"', ah.gpa === '3.667' && ah.noteHidden && /28 units passed · 24 GPA units/.test(ah.sub) && ah.fits, JSON.stringify(ah));
  check('phone: one line per term, newest first, in-progress courses noted', ah.terms.length === 3 && /^Fall Quarter 2025\s*4 units · GPA 4\.000 · 1 in progress/.test(ah.terms[0]) && /^Winter Quarter 2025\s*12 units · GPA 3\.567/.test(ah.terms[1]) && /^Fall Quarter 2024\s*12 units · GPA 3\.650/.test(ah.terms[2]), JSON.stringify(ah.terms));
  check('phone: Cumulative Summary gets the Letter, P/NP and total table', ah.cumHidden && /Total\s*28\.00\s*28\.00\s*24\.00/.test(ah.total.replace(/(\d)(?=\d+\.\d\d)/g, '$1 ')) || /Total28\.0028\.0024\.00/.test(ah.total), JSON.stringify([ah.total, ah.upper]));
  check('phone: upper division units passed', /4\.00$/.test(ah.upper), ah.upper);
  const deg = await pg.evaluate(() => ['ah-deg-note1', 'ah-deg-note2'].map((id) => getComputedStyle(document.getElementById(id)).display !== 'none'));
  check('phone: a note TSS shows twice in a row shows once', deg.join() === 'true,false', JSON.stringify(deg));
  await pg.locator('.tssp-ah-whatif summary').tap();
  await pg.locator('.tssp-ah-whatif button', { hasText: 'Add a course' }).tap();
  await pg.waitForTimeout(400);
  check('phone: what-if grades give a projected GPA', (await pg.locator('.tssp-ah-result').textContent()) === 'GPA with these: 3.714', await pg.locator('.tssp-ah-result').textContent());
  await pg.locator('[data-tssp-ah=cumulative] .tssp-ah-whatif select').nth(1).selectOption('B');
  await pg.waitForTimeout(400);
  check('phone: changing a what-if grade updates it', (await pg.locator('.tssp-ah-result').textContent()) === 'GPA with these: 3.571', await pg.locator('.tssp-ah-result').textContent());
  if (shots) await pg.locator('[data-tssp-ah=terms]').screenshot({ path: path.join(shots, 'phone-history.png') });
  if (shots) await pg.locator('[data-tssp-ah=cumulative]').screenshot({ path: path.join(shots, 'phone-cumulative.png') });
  const pdfDl = pg.waitForEvent('download');
  await pg.locator('[data-tssp-ah=terms] .tssp-ah-btn').tap();
  const pdfFile = await (await pdfDl).path();
  const pdfBytes = fs.readFileSync(pdfFile);
  check('phone: "Transcript PDF" saves a PDF', pdfBytes.slice(0, 5).toString() === '%PDF-', pdfBytes.slice(0, 8).toString());
  let pdfText = '';
  try { pdfText = execFileSync('pdftotext', ['-layout', pdfFile, '-']).toString(); } catch (e) { pdfText = 'pdftotext failed: ' + e.message; }
  check('phone: the transcript has the student, terms, courses and totals', ['Academic History', 'Not an Official Transcript', 'Student: Jordan Quill', 'TSN: A12345678', 'College: Sixth College',
    'Term: Fall Qtr 2024', 'Term: Winter Qtr 2025', 'Intro to Programming', 'Culture, Art, and Technology 1', '3.667', 'Advanced Placement Credit', 'UC ENTRY LEVEL WRITING SATISFIED']
    .every((t) => pdfText.includes(t)), pdfText.slice(0, 600));
  const termAt = (t) => pdfText.indexOf('Term: ' + t);
  const pdfRow = (code) => pdfText.search(new RegExp('^\\s*' + code.replace(/-0*/, '\\s+'), 'm'));
  check('phone: the transcript lists the newest term first, courses by subject inside a term',
    termAt('Fall Qtr 2025') > 0 && termAt('Fall Qtr 2025') < termAt('Winter Qtr 2025') && termAt('Winter Qtr 2025') < termAt('Fall Qtr 2024') &&
    pdfRow('CAT-001') > 0 && pdfRow('CAT-001') < pdfRow('CSE-008A') && pdfRow('CSE-008A') < pdfRow('MATH-020A'),
    JSON.stringify([termAt('Fall Qtr 2025'), termAt('Winter Qtr 2025'), termAt('Fall Qtr 2024'), pdfRow('CAT-001'), pdfRow('CSE-008A'), pdfRow('MATH-020A')]));
  if (shots) fs.copyFileSync(pdfFile, path.join(shots, 'transcript.pdf'));
  if (shots) await pg.screenshot({ path: path.join(shots, 'phone-pages.png'), fullPage: true });
  // Schedule of Classes, tidied
  await pg.waitForTimeout(400);
  const soc = await pg.evaluate(() => {
    const vis = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0;
    const titleRow = document.querySelector('#soc-list-body .sapMListTblSubCnt');
    const enroll = document.getElementById('soc-enroll');
    const sched = document.querySelector('#soc-events-body .tssp-soc-sched');
    const rows = [...document.querySelectorAll('#soc-events-body .sapMListTblSubCntRow')];
    const row = (h, i = 0) => rows.filter((r) => r.textContent.startsWith(h))[i];
    return {
      titleLabel: vis(titleRow.querySelector('.sapMListTblSubCntHdr')), titleAlign: getComputedStyle(titleRow.querySelector('.sapMListTblSubCntVal')).textAlign,
      seg: vis(document.getElementById('soc-seg')), gear: vis(document.getElementById('soc-gear')),
      cards: vis(document.getElementById('soc-cards')), facts: document.querySelector('.tssp-soc-facts')?.textContent,
      bar: vis(document.getElementById('soc-sec-bar')), pkgId: vis(document.getElementById('soc-pkg-id')), seatsOld: vis(document.getElementById('soc-seats')),
      seats: document.querySelector('.tssp-soc-seats')?.textContent, enrollW: Math.round(enroll.getBoundingClientRect().width), enrollH: Math.round(enroll.querySelector('.sapMBtnInner').getBoundingClientRect().height),
      pkgW: Math.round(document.getElementById('soc-pkg').getBoundingClientRect().width),
      lines: sched ? [...sched.children].map((d) => d.innerText.replace(/\s+/g, ' ')) : [],
      rawSched: vis(row('Event Schedule').querySelector('.sapMListTblSubCntVal > .sapMText')),
      loc: vis(row('Location')), status: vis(row('Event Status')), cancelled: vis(row('Event Status', 1)) && row('Event Status', 1).getAttribute('data-tssp-soc'),
      sectionIds: [...document.querySelectorAll('.socSectionId')].some(vis)
    };
  });
  check('phone: course list shows the title under the code, no "Title" label', !soc.titleLabel && soc.titleAlign === 'left' && !soc.seg && soc.gear, JSON.stringify(soc));
  check('phone: course facts on one line instead of three scrolling cards', !soc.cards && soc.facts === 'Upper Division · 4 units', JSON.stringify(soc));
  check('phone: section search and count hidden with one section', !soc.bar, JSON.stringify(soc));
  check('phone: seats on one line, internal IDs hidden', !soc.pkgId && !soc.seatsOld && !soc.sectionIds && soc.seats === '25 of 196 seats open · 0 waitlisted', JSON.stringify(soc));
  check('phone: "Go To Enrollment" is a big full-width button', soc.enrollH >= 44 && soc.enrollW >= soc.pkgW - 40, JSON.stringify(soc));
  check('phone: meeting times one line each, final included', soc.lines.join('|') === 'Tu Th 8:00–9:20 AM Center Hall Room 119|Final Thu, Mar 18 8:00–10:59 AM Center Hall Room 119' && !soc.rawSched, JSON.stringify(soc.lines));
  check('phone: "UC San Diego" location and "Scheduled" hidden, "Cancelled" stands out', !soc.loc && !soc.status && soc.cancelled === 'alert', JSON.stringify(soc));
  await pg.locator('#soc-enroll').tap();
  check('phone: the enrollment button still works', await pg.evaluate(() => window.__enroll === true));
  // RateMyProfessors: on without asking.
  const chip = await pg.evaluate(() => {
    const c = document.querySelector('#soc-prof + .tssp-rmp');
    return { text: c && c.textContent, state: c && c.getAttribute('data-state'), staff: !!document.querySelector('#soc-events-body .sapMListTblSubCntVal .sapMText + .tssp-rmp') };
  });
  check('phone: instructor gets a ratings chip (none for "Staff")', chip.state === 'none' && /No ratings/.test(chip.text) && !chip.staff, JSON.stringify(chip));
  const chipFit = await pg.evaluate(() => {
    const c = document.querySelector('#soc-prof + .tssp-rmp');
    const row = c.closest('.sapMListTblSubCntRow').getBoundingClientRect();
    const name = document.getElementById('soc-prof');
    const box = c.getBoundingClientRect();
    return { chipRight: Math.round(box.right), rowRight: Math.round(row.right), rowW: Math.round(row.width), nameCut: name.scrollWidth > name.clientWidth + 1, sameLine: Math.abs(box.top + box.height / 2 - (name.getBoundingClientRect().top + name.getBoundingClientRect().height / 2)) < 8 };
  });
  check('phone: the instructor and the chip get a whole row, nothing cut off', chipFit.chipRight <= chipFit.rowRight && chipFit.rowW > 250 && !chipFit.nameCut && chipFit.sameLine, JSON.stringify(chipFit));
  await pg.locator('#soc-prof + .tssp-rmp').tap();
  await pg.waitForTimeout(300);
  const rmpPanel = await pg.evaluate(() => ({ panel: document.getElementById('tssplus-root').shadowRoot.querySelector('.panel')?.textContent || '', rowTap: window.__rowTap || 0 }));
  check('phone: tapping it opens the ratings panel, without tapping the TSS row', /No ratings found for/.test(rmpPanel.panel) && rmpPanel.rowTap === 0, JSON.stringify(rmpPanel));
  await pg.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.panel-scrim').click());
  if (shots) await pg.locator('#soc-pkg').screenshot({ path: path.join(shots, 'phone-soc-section.png') });
  if (shots) await pg.locator('#soc-list').screenshot({ path: path.join(shots, 'phone-soc-list.png') });

  // Each fix has its own switch.
  await phone.serviceWorkers()[0].evaluate(async () => {
    const cur = (await chrome.storage.sync.get('settings')).settings || {};
    await chrome.storage.sync.set({ settings: Object.assign(cur, { compactTables: false, compactFilters: false, gpa: false, tidyClasses: false }) });
  });
  await pg.waitForTimeout(500);
  const off = await pg.evaluate(() => ({ pop: Math.round([...document.querySelectorAll('#ah-body > .sapMListTblSubRow')].find((r) => !r.textContent.includes('writing requirement')).getBoundingClientRect().height), btn: !!document.querySelector('.tssp-filter-toggle'), hidden: document.querySelectorAll('[data-tssp-hide="filters"]').length }));
  check('phone: turning the settings off restores TSS\'s layout', off.pop > 200 && !off.btn && off.hidden === 0, JSON.stringify(off));
  const socOff = await pg.evaluate(() => ({ cards: getComputedStyle(document.getElementById('soc-cards')).display !== 'none', added: document.querySelectorAll('[data-tssp-soc-add]').length,
    raw: getComputedStyle(document.querySelector('#soc-events-body .sapMListTblSubCntVal > .sapMText')).display !== 'none' }));
  check('phone: turning off the Schedule of Classes tidy-up and ratings puts TSS back', socOff.cards && socOff.raw && socOff.added === 0, JSON.stringify(socOff));
  const tssRows = await ahRows();
  check('phone: turning Academic History off puts the courses back in TSS\'s order', tssRows.join() === 'CSE-008A,POLI-100B,MATH-020B,CAT-001,CSE-100,PHYS-002A,MATH-020A,CSE-008B' &&
    !(await pg.locator('[data-tssp-ah]').count()), JSON.stringify(tssRows));
  await pg.close();

  // The launchpad frame, shaped like the real one (see mock-shell.html)
  const sp = await phone.newPage();
  await sp.goto('https://tss.ucsd.edu/shell#YStudent-Overview');
  await sp.waitForFunction(() => document.documentElement.classList.contains('tssp-ovpflow') && document.documentElement.classList.contains('tssp-autohead'), null, { timeout: 8000 }).catch(() => {});
  await sp.waitForTimeout(500);
  const hd = await sp.evaluate(() => ({
    back: getComputedStyle(document.querySelector('#backBtn .sapUshellShellHeadItmCntnt'), '::before').color,
    more: getComputedStyle(document.querySelector('#endItemsOverflowBtn .sapUshellShellHeadItmCntnt'), '::before').color,
    menu: getComputedStyle(document.querySelector('.sapUshellAppTitleMenuIcon'), '::before').color,
    avatar: getComputedStyle(document.querySelector('.sapFAvatarInitialsHolder')).color,
    gap: Math.round(document.querySelector('#card0 .sapOvpBaseCard').getBoundingClientRect().top - document.getElementById('ovp-scroll').getBoundingClientRect().top)
  }));
  const white = 'rgb(255, 255, 255)';
  check('phone: back, menu and "more" buttons show white on the navy bar', hd.back === white && hd.more === white && hd.menu === white, JSON.stringify(hd));
  check('phone: the avatar keeps its own colors', hd.avatar === 'rgb(0, 87, 210)', hd.avatar);
  await sp.evaluate(() => { document.getElementById('tssplus-root').style.visibility = 'hidden'; }); // the maintenance banner can cover the bar
  await sp.locator('#backBtn').hover();
  await sp.evaluate(() => document.getElementById('title-focus').focus());
  const hv = await sp.evaluate(() => ({ icon: getComputedStyle(document.querySelector('#backBtn .sapUshellShellHeadItmCntnt')).backgroundColor,
    ring: getComputedStyle(document.getElementById('title-focus')).outlineColor }));
  check('phone: a tapped (hovered) header button does not turn into a white square', hv.icon === 'rgba(0, 0, 0, 0)', JSON.stringify(hv));
  check('phone: no gold focus ring on TSS\'s invisible title focus spot', hv.ring !== 'rgb(255, 205, 0)', JSON.stringify(hv));
  await sp.evaluate(() => { document.getElementById('tssplus-root').style.visibility = ''; });
  check('phone: no empty band above the first home card (was 36px)', hd.gap === 8, JSON.stringify(hd));
  const head = () => sp.evaluate(() => ({
    bottom: Math.round(document.getElementById('header-shellArea').getBoundingClientRect().bottom),
    page: Math.round(document.getElementById('ovp-scroll').getBoundingClientRect().height),
    vh: innerHeight
  }));
  const scrollTo = async (y) => { await sp.evaluate((v) => { document.getElementById('ovp-scroll').scrollTop = v; }, y); await sp.waitForTimeout(120); };
  const h0 = await head();
  for (const y of [40, 120, 200, 300]) await scrollTo(y);
  await sp.waitForTimeout(500);
  const h1 = await head();
  check('phone: the top bar slides away while scrolling down', h1.bottom <= 0 && h1.page === h1.vh, JSON.stringify({ h0, h1 }));
  for (const y of [280, 250, 220]) await scrollTo(y);
  await sp.waitForTimeout(500);
  const h2 = await head();
  check('phone: scrolling up brings it back', h2.bottom === h0.bottom && h2.page === h0.page, JSON.stringify({ h0, h2 }));
  for (const y of [300, 400, 500, 600]) await scrollTo(y);
  await sp.waitForTimeout(500);
  await sp.evaluate(() => { location.hash = '#YStudent-myHolds'; });
  await sp.waitForTimeout(500);
  check('phone: opening another page brings the top bar back', (await head()).bottom === h0.bottom);
  // Upcoming Classes card: 12-hour times and the calendar
  await sp.evaluate(() => { location.hash = '#YStudent-Overview'; document.getElementById('ovp-scroll').scrollTop = 0; });
  await sp.waitForTimeout(400);
  const tm = await sp.evaluate(() => ({ t1: document.getElementById('time1').textContent, t2: document.getElementById('time2').textContent,
    d2: document.getElementById('dur2').textContent, input: document.getElementById('time-input').value, score: document.getElementById('score').textContent }));
  check('phone: class times show in 12-hour time', tm.t1 === '11:00 AM - 12:20 PM (1h 20m)' && tm.t2 === '7:00 PM - 7:50 PM' && tm.d2 === '(50m)', JSON.stringify(tm));
  check('phone: form fields and lone numbers are left alone', tm.input === '08:00 - 09:00' && tm.score === '10:30', JSON.stringify(tm));
  await sp.evaluate(() => { document.getElementById('time1').textContent = '14:00 - 15:00 (01:00hr)'; });
  await sp.waitForTimeout(500);
  check('phone: a time TSS redraws is converted again', (await sp.evaluate(() => document.getElementById('time1').textContent)) === '2:00 PM - 3:00 PM (1h)');
  const cl = await sp.evaluate(() => {
    const card = document.querySelector('#cardcal .sapOvpBaseCard').getBoundingClientRect();
    const cal = document.getElementById('cal').getBoundingClientRect();
    const day = document.getElementById('cal-d7');
    const wk = document.querySelector('#cal .sapUiCalItemWeekEnd');
    const dot = document.querySelector('#cal-d7 .sapUiCalSpecialDate').getBoundingClientRect();
    const rowTops = new Set([...document.querySelectorAll('#cal [role=row]:nth-child(2) .sapUiCalItem')].map((d) => Math.round(d.getBoundingClientRect().top)));
    const legendTops = new Set([...document.querySelectorAll('#legend .sapUiUnifiedLegendItem')].map((d) => Math.round(d.getBoundingClientRect().top)));
    return { card: Math.round(card.width), cal: Math.round(cal.width), weekend: getComputedStyle(wk).backgroundColor, dotW: Math.round(dot.width), dotH: Math.round(dot.height),
      sel: getComputedStyle(document.querySelector('#cal-d5 .sapUiCalItemText')).backgroundColor, rows: rowTops.size, legendLines: legendTops.size, day: Math.round(day.getBoundingClientRect().width) };
  });
  check('phone: the calendar fills its card', cl.cal >= cl.card - 40 && cl.rows === 1, JSON.stringify(cl));
  check('phone: class days are dots, weekends have no grey box', cl.dotW === 6 && cl.dotH === 6 && cl.weekend === 'rgba(0, 0, 0, 0)', JSON.stringify(cl));
  check('phone: the selected day is a navy circle and the legend is compact', cl.sel === 'rgb(24, 43, 73)' && cl.legendLines <= 2, JSON.stringify(cl));
  if (shots) await sp.locator('#cardcal').screenshot({ path: path.join(shots, 'phone-calendar.png') });
  await phone.serviceWorkers()[0].evaluate(async () => {
    const cur = (await chrome.storage.sync.get('settings')).settings || {};
    await chrome.storage.sync.set({ settings: Object.assign(cur, { clock12: false, cleanCalendar: false }) });
  });
  await sp.waitForTimeout(500);
  const offc = await sp.evaluate(() => ({ t: document.getElementById('time1').textContent, cal: Math.round(document.getElementById('cal').getBoundingClientRect().width) }));
  check('phone: turning them off brings back TSS\'s times and calendar', offc.t === '14:00 - 15:00 (01:00hr)' && offc.cal === 272, JSON.stringify(offc));
  if (shots) await sp.screenshot({ path: path.join(shots, 'phone-shell.png') });
  await sp.close();

  check('phone: the home "Class planner" button is a comfortable tap target', (await p.evaluate(() => document.querySelector('.tssp-plan-btn')?.getBoundingClientRect().height || 0)) >= 40);
  await phone.close();
}

// Collect mode screenshots, with the optional all-sites permission already granted
{
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-ext-'));
  for (const f of ['icons', 'src']) fs.cpSync(path.join(extPath, f), path.join(copy, f), { recursive: true });
  const man = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'));
  man.host_permissions.push('<all_urls>');
  fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(man));
  const sc = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-')), {
    channel: 'chromium', headless: true, viewport: { width: 412, height: 860 },
    args: [`--disable-extensions-except=${copy}`, `--load-extension=${copy}`]
  });
  await sc.route('https://tss.ucsd.edu/**', serve);
  await sc.route('https://www.ratemyprofessors.com/**', noRatings);
  let ssw = sc.serviceWorkers()[0] || await sc.waitForEvent('serviceworker');
  const pg = await sc.newPage();
  await pg.goto('https://tss.ucsd.edu/shell#YStudent-Overview');
  await pg.waitForFunction(() => document.getElementById('tssplus-root')?.shadowRoot.querySelector('.launcher'));
  await pg.waitForTimeout(500);
  const root = (js) => pg.evaluate(new Function(`const s = document.getElementById('tssplus-root').shadowRoot; ${js}`));
  await root(`s.querySelector('.launcher').click()`);
  await root(`[...s.querySelectorAll('.launcher-menu button')].find((b) => b.textContent.includes('Collect')).click()`);
  await pg.waitForTimeout(300);
  check('screenshots: the panel says they are on', /Screenshots: on/.test(await root(`return s.querySelector('.shots-row').textContent`)));
  await root(`[...s.querySelectorAll('button')].find((b) => b.textContent === 'Start collecting').click()`);
  let entry = null;
  for (let i = 0; i < 40 && !entry; i++) {
    await pg.waitForTimeout(300);
    entry = await ssw.evaluate(async () => ((await chrome.storage.local.get('collect')).collect || { entries: [] }).entries[0] || null);
  }
  check('screenshots: a saved view has a picture the shape of the page', !!(entry && entry.shot && entry.shot.w > 0 && entry.shot.w <= 540 && Math.abs(entry.shot.h / entry.shot.w - 860 / 412) < 0.02), JSON.stringify(entry && entry.shot));
  const data = entry && await ssw.evaluate(async (id) => (await chrome.storage.local.get('collect-shot:' + id))['collect-shot:' + id], entry.id);
  check('screenshots: stored as a small JPEG', /^data:image\/jpeg;base64,/.test(data || '') && data.length < 200000, String(data && data.length));
  // The picture is of the page, without TS+'s own buttons (the launcher is navy and gold).
  if (data) {
    const img = await pg.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(i, 0, 0);
      const launcher = document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher').getBoundingClientRect();
      const k = i.naturalWidth / innerWidth;
      const [r, gg, b] = g.getImageData(Math.round((launcher.left + launcher.width / 2) * k), Math.round((launcher.top + launcher.height / 2) * k), 1, 1).data;
      return { w: i.naturalWidth, h: i.naturalHeight, r, g: gg, b };
    }, data);
    check('screenshots: TS+ buttons are hidden in the picture', !(img.r < 60 && img.g < 70 && img.b > 50 && img.b < 110), JSON.stringify(img));
    if (shots) fs.writeFileSync(path.join(shots, 'collect-shot.jpg'), Buffer.from(data.split(',')[1], 'base64'));
  }
  await root(`s.querySelector('.launcher').click()`);
  await root(`[...s.querySelectorAll('.launcher-menu button')].find((b) => b.textContent.includes('Collect')).click()`);
  await pg.waitForTimeout(300);
  await root(`[...s.querySelectorAll('button')].find((b) => b.textContent.startsWith('Finish and share')).click()`);
  await pg.waitForTimeout(600);
  const dl = pg.waitForEvent('download');
  await root(`[...s.querySelectorAll('button')].find((b) => b.textContent === 'Download file').click()`);
  const file = fs.readFileSync(await (await dl).path(), 'utf8');
  check('screenshots: the shared file includes them', /Screenshots: 1 /.test(file) && /===== Screenshot of view 1: [^\n]+\ndata:image\/jpeg;base64,/.test(file), file.slice(0, 300));

  // RateMyProfessors with the site allowed (this copy has access to all sites). A stand-in answers.
  const rmpCalls = [];
  await sc.route('https://www.ratemyprofessors.com/graphql', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    rmpCalls.push(body.variables);
    const teacher = { id: 'VGVhY2hlci0x', legacyId: 1, firstName: 'Riley', lastName: 'Stone', department: 'Political Science', avgRating: 4.4, avgDifficulty: 2.6, numRatings: 12, wouldTakeAgainPercent: 83.3 };
    const other = { ...teacher, id: 'VGVhY2hlci0y', firstName: 'Rowan', avgRating: 1.5, numRatings: 90 };
    const data = body.variables.id
      ? { node: { ...teacher, teacherRatingTags: [{ tagName: 'Clear grading', tagCount: 5 }], ratings: { edges: [{ node: { comment: 'Clear lectures and fair exams.', class: 'POLI123X', date: '2026-06-01 00:00:00 +0000 UTC', helpfulRating: 5, difficultyRating: 3, grade: 'A', wouldTakeAgain: 1 } }] } } }
      : { newSearch: { teachers: { edges: [{ node: other }, { node: teacher }] } } };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
  });
  const pp = await sc.newPage();
  await pp.goto('https://tss.ucsd.edu/pages#YSchedule-view');
  await pp.waitForFunction(() => /^★4\.4$/.test(document.querySelector('#soc-prof + .tssp-rmp')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  const rated = await pp.evaluate(() => { const c = document.querySelector('#soc-prof + .tssp-rmp'); return { text: c && c.textContent, state: c && c.getAttribute('data-state') }; });
  check('ratings: the chip shows the matching teacher\'s rating, colored', rated.text === '★4.4' && rated.state === 'good', JSON.stringify([rated, rmpCalls]));
  check('ratings: only the instructor name was sent, for UC San Diego', rmpCalls.length >= 1 && rmpCalls[0].q && rmpCalls[0].q.text === 'riley stone' && rmpCalls[0].q.schoolID === 'U2Nob29sLTEwNzk=', JSON.stringify(rmpCalls));
  await pp.locator('#soc-prof + .tssp-rmp').click();
  await pp.waitForFunction(() => /Clear lectures/.test(document.getElementById('tssplus-root').shadowRoot.querySelector('.panel')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  const rp = await pp.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.panel')?.textContent || '');
  check('ratings: tapping it shows rating, difficulty, would-take-again and reviews inside TSS', /4\.4/.test(rp) && /2\.6/.test(rp) && /83%/.test(rp) && /Clear grading/.test(rp) && /Clear lectures and fair exams/.test(rp), rp.slice(0, 300));
  if (shots) await pp.screenshot({ path: path.join(shots, 'rmp-panel.png') });
  const before = rmpCalls.length;
  await pp.reload();
  await pp.waitForFunction(() => /4\.4/.test(document.querySelector('#soc-prof + .tssp-rmp')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  check('ratings: a name is looked up once, then remembered', rmpCalls.length === before, JSON.stringify(rmpCalls.length - before));

  // On a computer the picture stays wide enough to read.
  const wide = await sc.newPage();
  await ssw.evaluate(async () => {
    const { collect } = await chrome.storage.local.get('collect');
    await chrome.storage.local.set({ collect: { ...collect, on: true, startedAt: Date.now() } });
  });
  await wide.setViewportSize({ width: 1440, height: 900 });
  await wide.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
  let big = null;
  for (let i = 0; i < 60 && !big; i++) {
    await wide.waitForTimeout(300);
    big = await ssw.evaluate(async () => (((await chrome.storage.local.get('collect')).collect || { entries: [] }).entries.find((e) => e.shot && e.shot.w > e.shot.h) || {}).shot || null);
  }
  check('screenshots: on a computer they are 1280px wide', !!big && big.w === 1280 && Math.abs(big.h - 800) < 3, JSON.stringify(big));
  await sc.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
