// Collect mode's screenshots and RateMyProfessors ratings, on a copy of TS+ allowed on every site.
// Usage: node tests/e2e/ratings.mjs [screenshotDir]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launch, check, done, shots, extPath } from './common.mjs';

// Collect mode screenshots, with the optional all-sites permission already granted
{
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'tssp-ext-'));
  for (const f of ['icons', 'src']) fs.cpSync(path.join(extPath, f), path.join(copy, f), { recursive: true });
  const man = JSON.parse(fs.readFileSync(path.join(extPath, 'manifest.json'), 'utf8'));
  man.host_permissions.push('<all_urls>');
  fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(man));
  const { ctx: sc, sw: ssw } = await launch({ ext: copy, viewport: { width: 412, height: 860 } });
  const pg = await sc.newPage();
  await pg.goto('https://tss.ucsd.edu/shell#YStudent-Overview');
  await pg.waitForFunction(() => document.getElementById('tssplus-root'));
  await pg.waitForTimeout(500);
  const root = (js) => pg.evaluate(new Function(`const s = document.getElementById('tssplus-root').shadowRoot; ${js}`));
  await pg.keyboard.press('Control+k');
  await pg.keyboard.type('Collect pages');
  await pg.waitForTimeout(150);
  await pg.keyboard.press('Enter');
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
  // The picture is of the page, without TS+'s own pill (navy and gold).
  if (data) {
    const img = await pg.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(i, 0, 0);
      const pill = document.getElementById('tssplus-root').shadowRoot.querySelector('.collect-pill').getBoundingClientRect();
      const k = i.naturalWidth / innerWidth;
      const [r, gg, b] = g.getImageData(Math.round((pill.left + 6) * k), Math.round((pill.top + pill.height / 2) * k), 1, 1).data;
      return { w: i.naturalWidth, h: i.naturalHeight, r, g: gg, b };
    }, data);
    check('screenshots: TS+ buttons are hidden in the picture', !(img.r < 60 && img.g < 70 && img.b > 50 && img.b < 110), JSON.stringify(img));
    if (shots) fs.writeFileSync(path.join(shots, 'collect-shot.jpg'), Buffer.from(data.split(',')[1], 'base64'));
  }
  await root(`s.querySelector('.collect-pill').click()`);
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

done();
