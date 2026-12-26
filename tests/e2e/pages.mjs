// Other TSS pages on a computer, and TS+'s own settings page.
// Usage: node tests/e2e/pages.mjs [screenshotDir]
import fs from 'node:fs';
import path from 'node:path';
import { launch, check, done, shots } from './common.mjs';

const { ctx, sw } = await launch();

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
  check('computer: the GPA is read from a table per term', byTerm.gpa === '3.500' && /^56\.5 units passed · 8 GPA units$/.test(byTerm.sub) &&
    JSON.stringify(byTerm.terms) === JSON.stringify(['Winter Quarter 2027 1 course in progress', 'Fall Quarter 2026 8 units · GPA 3.500', 'Summer Session 2 2026 4 units · P/NP only']), JSON.stringify(byTerm));
  await dp.evaluate(() => { document.getElementById('ah-terms').replaceWith(window.__ahOld); });

  // TSS leaves a quarter out of "By Quarter" that its own course table has: TS+ counts it all the same.
  const partial = (hasTable, twice = false) => (async () => {
    const q = await ctx.newPage();
    await q.goto('https://tss.ucsd.edu/pages#YStudent-myAcademicHistory');
    await q.waitForFunction(() => document.getElementById('tssplus-root'));
    await q.evaluate(([hasTable, twice]) => {
      const cell = (t) => `<td class="sapMListTblCell"><span class="sapMText">${t}</span></td>`;
      const table = (heads, rows) => `<table class="sapMListTbl"><thead><tr class="sapMListTblHeader">${heads.map((x) => `<th class="sapMListTblHeaderCell" role="columnheader">${x}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr class="sapMListTblRow">${r.map(cell).join('')}</tr>`).join('')}</tbody></table>`;
      const term = (name, rows) => `<li class="sapMLIB sapFGLI"><div class="sapMTitle"><span>${name}</span></div>${table(['Course', 'Course Title', 'Units', 'Grading Option', 'Grade', 'Grade Points'], rows)}</li>`;
      const heads = ['Course', 'Course Title', 'Grade', 'Year', 'Session', 'Acad. Level', 'Attempted', 'Earned', 'Grade Points'];
      const all = [['ABC-101', 'Now', '', '2026/2027', 'Winter Quarter', 'Upper Division', '4.00', '0.00', ''], ['ABC-125', 'Examples', 'A', '2026/2027', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '16.0000'],
        ['XYZ-104', 'Left out', 'A-', '2025/2026', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '14.8000'], ['XYZ-118', 'Left out too', 'A', '2025/2026', 'Fall Quarter', 'Upper Division', '4.00', '4.00', '16.0000'], ['XYZ-010', 'Basics', 'B', '2024/2025', 'Fall Quarter', 'Lower Division', '4.00', '4.00', '12.0000']];
      // Two independent studies in one quarter, under one code.
      const studies = twice ? [['A', '4.00', '16.0000'], ['C', '2.00', '4.0000']] : [];
      all.push(...studies.map(([g, u, pts]) => ['ABC-199', 'Study', g, '2026/2027', 'Fall Quarter', 'Upper Division', u, u, pts]));
      const old = [...document.querySelectorAll('table.sapMListTbl')].find((t) => /Grade/.test(t.tHead.textContent) && /Course/.test(t.tHead.textContent));
      const box = document.createElement('div');
      box.id = 'ah-views';
      const quarters = '<ul>' + term('2026/2027 Winter Quarter', [['ABC-101', 'Now', '4.00', 'Letter Grade', '', '']]) + term('2026/2027 Fall Quarter', [['ABC-125', 'Examples', '4.00', 'Letter Grade', 'A', '16.0000'], ...studies.map(([g, u, pts]) => ['ABC-199', 'Study', u, 'Letter Grade', g, pts])]) + term('2024/2025 Fall Quarter', [['XYZ-010', 'Basics', '4.00', 'Letter Grade', 'B', '12.0000']]) + '</ul>';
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
    }, [hasTable, twice]);
    await q.waitForFunction((gpa) => document.querySelector('.tssp-ah-big')?.textContent === gpa, twice ? '3.581' : '3.675', { timeout: 8000 }).catch(() => {});
    await q.waitForTimeout(700);
    const got = await q.evaluate(() => ({ gpa: document.querySelector('.tssp-ah-big')?.textContent, sub: document.querySelector('.tssp-ah-sub')?.textContent, left: document.querySelector('.tssp-ah-left')?.textContent || '',
      terms: document.querySelectorAll('.tssp-ah-term').length, views: window.__views, view: window.__view, unsure: !!document.querySelector('.tssp-ah-unsure'), boxes: document.querySelectorAll('[data-tssp-ah=terms]').length }));
    await q.close();
    return got;
  })();
  const [quiet, looked, studies] = await Promise.all([partial(true), partial(false), partial(true, true)]);
  const whole = (g) => g.gpa === '3.675' && /^60\.5 units passed · 16 GPA units$/.test(g.sub) && g.terms === 4 && /^XYZ-104 A-, XYZ-118 A\. TSS leaves this quarter out/.test(g.left) && !g.unsure && g.boxes === 1 && g.view === 'By Quarter';
  check('computer: a quarter TSS leaves out of By Quarter still counts, and is named', whole(quiet) && quiet.views.length === 0, JSON.stringify(quiet));
  check('computer: without that table at hand, TS+ looks under By Course once and switches back', whole(looked) && looked.views.join() === 'By Course,By Quarter', JSON.stringify(looked));
  check('computer: a course taken twice in one quarter counts both times, each with its own grade', studies.gpa === '3.581' && /^66\.5 units passed · 22 GPA units$/.test(studies.sub), JSON.stringify(studies));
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
  // SAP draws its filter bar several times in a row while the page opens, each time without the button and TS+'s marks.
  const redrawn = await dp.evaluate(async () => {
    const layout = document.getElementById('soc-layout');
    const items = () => [...layout.children].filter((e) => e.classList.contains('sapUiAFLayoutItem') && !e.classList.contains('sapUiAFLayoutSpacer') && e.getClientRects().length).length;
    const before = items();
    const seen = [];
    for (let i = 0; i < 6; i++) {
      document.querySelector('.tssp-filter-toggle')?.remove();
      layout.removeAttribute('data-tssp-folded');
      for (const e of layout.querySelectorAll('[data-tssp-hide]')) { for (const a of ['data-tssp-hide', 'data-tssp-prev-display']) e.removeAttribute(a); e.style.removeProperty('display'); }
      await new Promise((z) => { requestAnimationFrame(z); }); // what the browser is about to show
      seen.push(`${items()}${document.querySelector('.tssp-filter-toggle') ? '+button' : ''}`);
      await new Promise((z) => { setTimeout(z, 25); });
    }
    return { before, seen };
  });
  check('computer: the filter bar drawn again by SAP never shows all its filters, or no button', redrawn.seen.every((x) => x === `${redrawn.before}+button`), JSON.stringify(redrawn));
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

// Popup renders
const extId = sw.url().split('/')[2];
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${extId}/src/popup/popup.html`);
const labels = () => popup.locator('#choices .opt .txt').evaluateAll((els) => els.map((e) => e.firstChild.textContent));
check('popup has the six settings', JSON.stringify(await labels()) === JSON.stringify(['Theme', 'Text size', 'Main campus mode', 'Enroll from the home page', 'Keep me signed in', 'Enrollment window reminders']), JSON.stringify(await labels()));
{
  const op = await ctx.newPage();
  const errs = [];
  op.on('pageerror', (e) => errs.push(e.message));
  await op.goto(popup.url().replace('popup.html', 'options.html'));
  await op.waitForTimeout(500);
  const o = { opts: await op.locator('.opt').count(), ratings: await op.locator('#ratings').isVisible(), errs };
  check('settings page renders, with nothing to allow for ratings', o.opts === 6 && !o.ratings && !errs.length, JSON.stringify(o));
  await op.close();
}
await popup.fill('#rem-label', 'First pass');
await popup.fill('#rem-at', '2030-01-10T09:00');
await popup.click('#add-reminder button');
await popup.waitForTimeout(500);
const alarms = await sw.evaluate(() => chrome.alarms.getAll());
check('reminder schedules 2 alarms', alarms.filter((a) => a.name.startsWith('rem|')).length === 2, String(alarms.length));
await popup.locator('.opt', { hasText: 'Text size' }).locator('select').selectOption('112');
await popup.locator('.opt', { hasText: 'Enrollment window reminders' }).locator('.switch').click();
await popup.waitForTimeout(500);
const kept = await sw.evaluate(async () => ({ s: (await chrome.storage.sync.get('settings')).settings, alarms: (await chrome.alarms.getAll()).filter((a) => a.name.startsWith('rem|')).length }));
check('a change saves only the settings there are', kept.s.textScale === 112 && Object.keys(kept.s).sort().join() === 'bookingReminders,keepAlive,mainCampusMode,passEnroll,quarterEnd,quarterStart,reminders,textScale,theme', JSON.stringify(kept.s));
check('reminders off: no notifications, and their list is put away', kept.alarms === 0 && kept.s.reminders.length === 1 && !(await popup.locator('#reminder-group').isVisible()), JSON.stringify(kept));
await popup.locator('.opt', { hasText: 'Enrollment window reminders' }).locator('.switch').click();
await popup.locator('.opt', { hasText: 'Text size' }).locator('select').selectOption('100');
await popup.waitForTimeout(500);
check('and back on, they are set again', (await sw.evaluate(async () => (await chrome.alarms.getAll()).filter((a) => a.name.startsWith('rem|')).length)) === 2);
if (shots) {
  await popup.setViewportSize({ width: 380, height: 760 });
  await popup.screenshot({ path: path.join(shots, 'popup.png'), fullPage: true });
}

// TSS's top bar: TS+'s search in place of TSS's, the title button gone, and TS+ Settings in the profile menu.
{
  const hp = await ctx.newPage();
  await hp.goto('https://tss.ucsd.edu/shell#YStudent-Overview');
  await hp.waitForFunction(() => document.getElementById('tssplus-root'));
  await hp.evaluate(() => {
    document.getElementById('shell-header-hdr-end').insertAdjacentHTML('afterbegin', '<a id="sf" class="sapUshellShellHeadItm" role="button">TSS search</a>');
    const t = document.querySelector('#shellAppTitle > div');
    t.id = 'shellAppTitle-button';
    t.tabIndex = 0;
    t.onclick = () => { window.__titleMenu = true; };
    t.insertAdjacentHTML('afterbegin', '<span class="sapUshellAppTitleText">Some Page</span>');
  });
  await hp.waitForTimeout(500);
  const shownNow = (sel) => hp.evaluate((s) => !!document.querySelector(s)?.getClientRects().length, sel);
  const home = { sf: await shownNow('#sf'), ours: await shownNow('#tssp-search'), title: await shownNow('#shellAppTitle') };
  check('top bar: TS+ search in place of TSS\'s, and no title button on the home page', !home.sf && home.ours && !home.title, JSON.stringify(home));
  // UI5 redraws the bar.
  await hp.evaluate(() => { document.getElementById('tssp-search').remove(); });
  await hp.waitForTimeout(100);
  check('top bar: the search button comes back when TSS redraws the bar', await shownNow('#tssp-search') && !(await shownNow('#sf')));
  await hp.evaluate(() => { location.hash = '#YStudent-myAcademicHistory'; });
  await hp.waitForTimeout(400);
  const box = await hp.locator('#shellAppTitle-button').boundingBox();
  await hp.mouse.click(box.x + 10, box.y + 10);
  const other = await hp.evaluate(() => ({ menu: !!window.__titleMenu, text: document.querySelector('.sapUshellAppTitleText').getClientRects().length > 0, arrow: document.querySelector('.sapUshellAppTitleMenuIcon').getClientRects().length, tab: document.getElementById('shellAppTitle-button').tabIndex }));
  check('top bar: on other pages the title is plain text', !other.menu && other.text && !other.arrow && other.tab === -1, JSON.stringify(other));
  // The bar's missing buttons have their places kept for a while after a page opens.
  const kept = await hp.evaluate(() => {
    const logo = () => Math.round(document.getElementById('shell-header-logo').getBoundingClientRect().left);
    const back = document.getElementById('backBtn');
    const was = logo();
    const next = back.nextSibling;
    back.remove();
    const without = logo();
    next.before(back);
    return { was, without, waiting: document.documentElement.classList.contains('tssp-headwait') };
  });
  check('top bar: the logo stays put while the back button is on its way', kept.waiting && Math.abs(kept.was - kept.without) <= 12, JSON.stringify(kept));
  await hp.click('#tssp-search');
  await hp.keyboard.type('holds');
  await hp.waitForTimeout(150);
  await hp.keyboard.press('Enter');
  await hp.waitForTimeout(300);
  check('top bar: search goes to a TSS page from anywhere', (await hp.evaluate(() => location.hash)) === '#YStudent-myHolds');
  // The profile menu, as SAP builds it (sap.ushell UserActionsMenu).
  const menu = await hp.evaluate(() => {
    const li = (k, t) => `<li id="__list9-0-${k}" class="sapMLIB">${t}</li>`;
    document.body.insertAdjacentHTML('beforeend', `<div id="sapUshellUserActionsMenuPopover"><ul class="sapMListUl">${li('openCatalogBtn', 'App Finder')}${li('userSettingsBtn', 'Settings')}${li('aboutBtn', 'About')}${li('logoutBtn', 'Sign Out')}</ul></div>`);
    return [...document.querySelectorAll('#sapUshellUserActionsMenuPopover li')].filter((l) => l.getClientRects().length).map((l) => l.textContent);
  });
  check('profile menu: only Settings and Sign Out', JSON.stringify(menu) === '["Settings","Sign Out"]', JSON.stringify(menu));
  // TS+'s page in TSS's Settings (launchpad.mjs has the real dialog): nothing is saved until Save.
  await hp.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<div id="tssp-settings-host"></div>'); });
  await hp.waitForFunction(() => document.getElementById('tssp-settings-host').shadowRoot?.querySelector('#choices .opt'), null, { timeout: 4000 }).catch(() => {});
  const page = (js) => hp.evaluate(new Function(`const s = document.getElementById('tssp-settings-host').shadowRoot; ${js}`));
  const size = (v) => page(`const m = s.querySelector('select[aria-label="Text size"]'); m.value = '${v}'; m.dispatchEvent(new Event('change')); return s.querySelectorAll('#choices .opt').length`);
  const scale = () => hp.evaluate(() => document.documentElement.style.getPropertyValue('--tssp-scale'));
  const say = async (name) => { await hp.evaluate((n) => document.dispatchEvent(new CustomEvent(n)), name); await hp.waitForTimeout(400); };
  const count = await size('125');
  await hp.waitForTimeout(300);
  const before = await scale();
  await say('tssplus:settings-cancel');
  const cancelled = await page(`return s.querySelector('select[aria-label="Text size"]').value`);
  await say('tssplus:settings-save');
  const nothing = await scale();
  await size('125');
  await say('tssplus:settings-save');
  check('settings in TSS: Cancel drops a change, Save keeps it', count === 6 && before === '100' && cancelled === '100' && nothing === '100' && (await scale()) === '125', JSON.stringify([count, before, cancelled, nothing, await scale()]));
  await size('100');
  await say('tssplus:settings-save');
  await hp.close();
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
      <div class="sapMListTblSubCnt">${cell('Instructor', 'Riley Stone</span><button class="tssp-rmp" id="chip" data-q="riley stone"><span>4.4</span></button><span>')}</div>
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
done();
