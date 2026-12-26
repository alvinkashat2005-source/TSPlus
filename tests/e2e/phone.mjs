// TS+ on a phone.
// Usage: node tests/e2e/phone.mjs [screenshotDir]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { launch, check, fail, done, shots } from './common.mjs';

// Phone emulation: touchscreen and a 412px-wide screen (the size of a typical Android phone).
{
  const { ctx: phone } = await launch({ viewport: { width: 412, height: 915 }, hasTouch: true, args: ['--touch-events=enabled'] });
  const p = await phone.newPage();
  // Chromium on Linux reports a fine pointer even with touch on, so force the coarse-pointer media query.
  const cdp = await phone.newCDPSession(p);
  await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await p.goto('https://tss.ucsd.edu/fiori#Shell-home');
  await p.waitForSelector('.tssp-plan-btn');
  check('phone: touchscreen detected', await p.evaluate(() => matchMedia('(pointer: coarse)').matches));
  await p.locator('.tssp-plan-btn').tap();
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
    const now = () => document.querySelector('#card01 [data-tssp-copy="Financial Aid"] img').getAttribute('src');
    for (let i = 0; i < 65 && now() !== 'https://tss.ucsd.edu/pics/aid.png'; i++) await new Promise((r) => setTimeout(r, 100)); // a busy machine takes its time to say a file is missing
    return now();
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
    const f = (name) => document.querySelector(`[data-tssp-field="${name}"]`)?.getBoundingClientRect();
    const course = f('Course'), credits = f('Credits'), grading = f('Grading Option');
    return {
      w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth, uncut: b.bottom <= foot.bottom + 0.5 && b.top >= foot.top - 0.5,
      star: getComputedStyle(document.getElementById('star-btn')).display !== 'none',
      twoCols: !!course && !!credits && Math.abs(course.top - credits.top) < 2 && credits.left > course.right,
      gradingWide: !!grading && grading.width > innerWidth * 0.7,
      avatar: getComputedStyle(document.getElementById('enroll-avatar')).display,
      picks: [...document.querySelectorAll('[data-tssp-pick]')].map((r) => r.closest('[data-tssp-field]').getAttribute('data-tssp-field')).sort()
    };
  });
  check('phone: "Enroll / Save" is a big full-width button, star kept', en.w > en.vw * 0.6 && en.h >= 44 && en.star, JSON.stringify(en));
  check('phone: TSS\'s 40px bottom strip grows so the Enroll button is not cut off', en.uncut, JSON.stringify(en));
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
  check('phone: Academic History shows the GPA where TSS says "future release"', ah.gpa === '3.666' && ah.noteHidden && /^72\.5 units passed · 24 GPA units$/.test(ah.sub) && ah.fits, JSON.stringify(ah));
  check('phone: one line per term, newest first, in-progress courses noted', ah.terms.length === 3 && /^Fall Quarter 2025\s*4 units · GPA 4\.000 · 1 in progress/.test(ah.terms[0]) && /^Winter Quarter 2025\s*12 units · GPA 3\.566/.test(ah.terms[1]) && /^Fall Quarter 2024\s*12 units · GPA 3\.650/.test(ah.terms[2]), JSON.stringify(ah.terms));
  check('phone: Cumulative Summary gets the Letter, P/NP and total table', ah.cumHidden && /^Total28\.0072\.5024\.00/.test(ah.total), JSON.stringify([ah.total, ah.upper]));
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
    'Term: Fall Qtr 2024', 'Term: Winter Qtr 2025', 'Intro to Programming', 'Culture, Art, and Technology 1', '3.666', 'Advanced Placement Credit', 'UC ENTRY LEVEL WRITING SATISFIED']
    .every((t) => pdfText.includes(t)), pdfText.slice(0, 600));
  const termAt = (t) => pdfText.indexOf('Term: ' + t);
  const pdfRow = (code) => pdfText.search(new RegExp('^\\s*' + code.replace(/-0*/, '\\s+'), 'm'));
  check('phone: the transcript lists the newest term first, courses by subject inside a term',
    termAt('Fall Qtr 2025') > 0 && termAt('Fall Qtr 2025') < termAt('Winter Qtr 2025') && termAt('Winter Qtr 2025') < termAt('Fall Qtr 2024') &&
    pdfRow('CAT-001') > 0 && pdfRow('CAT-001') < pdfRow('CSE-008A') && pdfRow('CSE-008A') < pdfRow('MATH-020A'),
    JSON.stringify([termAt('Fall Qtr 2025'), termAt('Winter Qtr 2025'), termAt('Fall Qtr 2024'), pdfRow('CAT-001'), pdfRow('CSE-008A'), pdfRow('MATH-020A')]));
  // A class taken again after a D or F: TS+ counts both grades, UCSD only the newer one, and the page says so.
  const again = await pg.evaluate(async () => {
    const wait = () => new Promise((r) => { setTimeout(r, 900); });
    const rows = [...document.querySelectorAll('tr.sapMListTblRow[data-tssp-ah-idx]')];
    const cells = (r) => [...r.querySelectorAll(':scope > td.sapMListTblCell')];
    const [newest, oldest] = [rows[0], rows[rows.length - 1]];
    const code = cells(newest)[0].textContent.trim();
    const before = oldest.innerHTML;
    const early = Boolean(document.querySelector('.tssp-ah-repeat'));
    cells(oldest)[0].textContent = code;
    cells(oldest)[2].textContent = 'F';
    await wait();
    const says = document.querySelector('.tssp-ah-repeat')?.textContent || '';
    oldest.innerHTML = before;
    await wait();
    return { early, code, says, after: Boolean(document.querySelector('.tssp-ah-repeat')) };
  });
  check('phone: a class repeated after an F: a note that the official GPA may be higher, and only then', !again.early && again.says.includes(`You took ${again.code} again`) && /official GPA may be higher/.test(again.says) && !again.after, JSON.stringify(again));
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
  // UI5 presses its buttons when the finger goes up, before the "click": the enrollment page still opens in this tab.
  const soFar = phone.pages().length;
  await pg.evaluate(() => {
    const b = document.getElementById('soc-enroll');
    window.__order = [];
    b.addEventListener('click', () => window.__order.push('click'));
    b.addEventListener('touchend', () => { window.__order.push('press'); window.__was = location.hash; window.open(`${location.pathname}#ZUSModule-display?TileType=MYMOD&/Detail/x`, '_blank'); window.__went = location.hash; location.hash = window.__was; }, { once: true });
  });
  await pg.locator('#soc-enroll').tap();
  await pg.waitForTimeout(600);
  const tapped = await pg.evaluate(() => [window.__order.join(), window.__went]);
  check('phone: a tap on "Go To Enrollment" opens it in the same tab', tapped[0] === 'press,click' && /^#ZUSModule-display/.test(tapped[1]) && phone.pages().length === soFar, JSON.stringify([tapped, phone.pages().length - soFar]));
  // Academic History, External Work in detail (shaped like SAP's controls: fixed 4rem columns): all of it on the screen.
  const ext = await pg.evaluate(async () => {
    const text = (t, w = '') => `<div class="sapMFlexItem"><span class="sapMText" style="display:inline-block;${w}">${t}</span></div>`;
    const list = (c, t, g) => `<div class="sapMFlexItem"><div class="sapMList"><ul style="margin:0;padding:0;list-style:none"><li><div class="sapMFlexBox sapMHBox" style="display:flex;justify-content:space-between"><div class="sapMFlexBox sapMVBox sapMFlexItem" style="min-width:66px">${text(c)}${text(t)}</div>${text(g, 'width:4rem;margin-left:8px')}</div></li></ul></div></div>`;
    const label = (t, w = '') => `<div class="sapMFlexItem"><span class="sapMLabel" style="display:inline-block;${w}">${t}</span></div>`;
    const pair = (t) => `<div class="sapMFlexBox sapMHBox sapMFlexItem" style="display:flex">${label(t)}${label('Grade', 'width:4rem;margin-left:8px')}</div>`;
    const d = document.createElement('div');
    d.id = 'x--myAcHist--ext';
    d.style.cssText = 'width:304px;font:14px Arial';
    d.innerHTML = `<div class="sapMPanelContent" style="padding:0 16px;overflow:hidden"><div class="sapMFlexBox sapMHBox" style="display:flex;margin:0 16px">${label('Group', 'width:4rem')}${pair('External')}<div class="sapMFlexBox sapMHBox sapMFlexItem"></div>${pair('Internal')}</div>
      <div class="sapMFlexBox sapMVBox"><div class="sapMFlexItem"><div class="sapMPanel"><div class="sapMPanelContent" style="padding:0 16px;overflow:hidden"><div class="sapMFlexBox sapMHBox" style="display:flex">${text('1', 'width:4rem')}${list('ABCD130', 'Example Studies', 'A')}<div class="sapMFlexItem"><span class="sapUiIcon" style="display:inline-block;width:14px;margin:0 16px"></span></div>${list('ABCD 125', 'Example Government', 'P')}</div></div></div></div></div></div>`;
    document.body.append(d);
    await new Promise((r) => { setTimeout(r, 100); });
    const right = d.getBoundingClientRect().right;
    const words = [...d.querySelectorAll('.sapMText, .sapMLabel')].filter((e) => e.textContent);
    const left = (t) => Math.round(words.find((e) => e.textContent === t).getBoundingClientRect().left);
    const out = { cut: words.filter((e) => e.getBoundingClientRect().right > right).map((e) => e.textContent), heads: [left('External') - left('ABCD130'), left('Internal') - left('ABCD 125')] };
    d.remove();
    return out;
  });
  check('phone: External Work in detail fits, both sides under their headings', !ext.cut.length && ext.heads.every((x) => Math.abs(x) < 2), JSON.stringify(ext));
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
  const menu = await sp.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'headEndItemsOverflow';
    d.innerHTML = '<ul id="headEndItemsOverflowList"><li id="__item0-headEndItemsOverflowList-0-sf">Search</li><li id="__item0-headEndItemsOverflowList-1-NotificationsCountButton">Notifications</li></ul>';
    document.body.append(d);
    const seen = [...d.querySelectorAll('li')].filter((li) => li.offsetHeight).map((li) => li.textContent);
    d.remove();
    return seen;
  });
  check('phone: the "..." menu has no second search', menu.join() === 'Notifications', menu.join());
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
  await sp.evaluate(() => window.dispatchEvent(new Event('touchstart'))); // a finger: until then the home page keeps to the top while it opens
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
  if (shots) await sp.screenshot({ path: path.join(shots, 'phone-shell.png') });
  await sp.close();

  check('phone: the home "Class planner" button is a comfortable tap target', (await p.evaluate(() => document.querySelector('.tssp-plan-btn')?.getBoundingClientRect().height || 0)) >= 40);
  await phone.close();
}

done();
