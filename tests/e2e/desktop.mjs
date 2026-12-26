// TS+ on a computer: the home page, search, the planner, themes and reminders.
// Usage: node tests/e2e/desktop.mjs [screenshotDir]
import fs from 'node:fs';
import path from 'node:path';
import { launch, check, fail, done, shots } from './common.mjs';

const { ctx, sw, setSettings } = await launch();

// Use a fixed daytime clock so the maintenance banner does not interfere (noon PT).
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror', e.message); fail(); });
page.on('console', (m) => { if (/TS\+/.test(m.text())) console.log('console', m.type(), m.text()); });
await page.goto('https://tss.ucsd.edu/fiori#Shell-home');
await page.waitForFunction(() => document.getElementById('tssplus-root'));

// TS+'s tools open from its palette (Ctrl+K): type the name, press Enter.
const openTool = async (label) => {
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(150);
  await page.keyboard.type(label);
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
};
const shadowClick = (text) => page.evaluate((t) => {
  const b = [...document.getElementById('tssplus-root').shadowRoot.querySelectorAll('button')].find((x) => x.textContent.includes(t));
  b.click();
}, text);
// The class planner lives in My Timetable, in its own shadow root on the page.
const plan = (js) => page.evaluate(new Function(`const s = document.getElementById('tssp-planner')?.shadowRoot; ${js}`));
const shadowCount = (sel) => page.evaluate((s) => document.getElementById('tssplus-root').shadowRoot.querySelectorAll(s).length, sel);

check('no floating TS+ button on the page', (await shadowCount('.launcher')) === 0 && (await shadowCount('button')) === 0);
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
check('palette finds a TSS page by part of its name', /My Appointment Times/.test(firstItem || ''), firstItem);
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
check('palette goes to that page', (await page.evaluate(() => location.hash)) === '#YStudent-apptTimes');
await page.evaluate(() => { location.hash = '#Shell-home'; });
await page.waitForTimeout(400);
await page.keyboard.press('Control+k');
await page.keyboard.type('academic h');
await page.keyboard.press('Enter');
check('palette clicks what is on the page too', (await page.evaluate(() => window.__clicked)) === 'history');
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
await page.locator('#card01 [data-tssp-tile]').first().scrollIntoViewIfNeeded(); // the clicks above can leave the page scrolled down
const icon = await page.locator('#card01 [data-tssp-tile]').first().boundingBox();
await page.mouse.move(icon.x + 40, icon.y + 30);
await page.mouse.down();
await page.mouse.move(icon.x + 120, icon.y + 60, { steps: 6 });
await page.mouse.move(icon.x + 120, 20, { steps: 6 }); // off the cards
await page.mouse.up();
await page.mouse.move(icon.x + 60, icon.y + 40, { steps: 6 });
const dragged = await page.evaluate(() => ({ ...window.__drag, el: !!window.__drag.el }));
check('home: holding and dragging an icon moves nothing, wherever you let go', dragged.dragged === 0 && !dragged.el && dragged.ends >= 1, JSON.stringify(dragged));
// The calendar draws its days again while it loads: the day you pressed is gone when you let go, off the cards.
const calSpot = await page.evaluate(() => {
  Object.assign(window.__drag, { el: null, dragged: 0, ends: 0 });
  const cal = document.querySelector('.sapUiCal');
  window.__calWas = cal.innerHTML;
  cal.innerHTML = '<div class="sapUiCalItem" style="width:60px;height:60px">14</div>';
  cal.scrollIntoView({ block: 'center' });
  const r = cal.firstChild.getBoundingClientRect();
  return { x: r.left + 20, y: r.top + 20 };
});
await page.mouse.move(calSpot.x, calSpot.y);
await page.mouse.down();
await page.evaluate(() => { const cal = document.querySelector('.sapUiCal'); cal.innerHTML = cal.innerHTML.replace('14', '15'); });
await page.mouse.move(calSpot.x + 30, calSpot.y + 30, { steps: 4 });
await page.mouse.move(calSpot.x, 12, { steps: 4 });
await page.mouse.up();
await page.mouse.move(calSpot.x + 20, calSpot.y + 40, { steps: 6 });
const calDrag = await page.evaluate(() => { document.querySelector('.sapUiCal').innerHTML = window.__calWas; return { ...window.__drag, el: !!window.__drag.el }; });
check('home: nor does dragging the calendar while it is still loading', calDrag.dragged === 0 && !calDrag.el && calDrag.ends >= 1, JSON.stringify(calDrag));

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

// The same report on My Timetable: what the planner works from, in counts only, and its own outline, masked.
await page.evaluate(() => { location.hash = '#ZTimetable-display'; });
await page.waitForFunction(() => /Courses \(3\)/.test(document.getElementById('tssp-planner')?.shadowRoot?.textContent || ''), null, { timeout: 10000 }).catch(() => {}); // it reads the timetable a moment after the page settles
await openTool('Report a layout problem');
await page.waitForTimeout(200);
const planDl = page.waitForEvent('download');
await shadowClick('Download file');
const planSnap = fs.readFileSync(await (await planDl).path(), 'utf8');
check('a report on My Timetable has the planner and its state, masked', /Class planner on this page, showing: planner/.test(planSnap) && /Planner state: dates=/.test(planSnap) &&
  /Courses: 3 \(3 from TSS, 0 typed, 0 hidden\)/.test(planSnap) && /#tssp-planner[^\n]*\n\s*#shadow-root/.test(planSnap) && !/CENTR|Basic Data|CSE/.test(planSnap), planSnap.slice(planSnap.indexOf('Class planner on this page'), planSnap.indexOf('Class planner on this page') + 400));
await page.keyboard.press('Escape');
await page.evaluate(() => { location.hash = '#YSchedule-view'; });
await page.waitForTimeout(300);
await page.reload();
await page.waitForFunction(() => document.getElementById('tssplus-root'));
await page.evaluate(() => { location.hash = '#Shell-home'; });
await page.waitForTimeout(300);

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
// Switches older versions had are gone: one saved as off no longer turns anything off.
await setSettings({ planner: false, gpa: false, tritonColors: false, clock12: false, appGrid: false, launcher: true });
await page.waitForTimeout(500);
check('a switch from an older TS+ saved as off is ignored', await page.evaluate(() => !!document.querySelector('.tssp-plan-btn') && ['tssp-triton', 'tssp-appgrid'].every((c) => document.documentElement.classList.contains(c)) && !document.getElementById('tssplus-root').shadowRoot.querySelector('.launcher')));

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
await page.evaluate(() => { document.getElementById('busy-slot').innerHTML = '<div class="sapUiLocalBusyIndicator"></div>'; });
await page.waitForFunction(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.toast[data-id=watchdog]'), null, { timeout: 32000 }).catch(() => {});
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

await ctx.close();
done();
