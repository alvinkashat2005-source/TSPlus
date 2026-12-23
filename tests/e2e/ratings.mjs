// RateMyProfessors ratings next to instructors. A stand-in answers for the real site.
// Usage: node tests/e2e/ratings.mjs [screenshotDir]
import path from 'node:path';
import { launch, quicker, check, done, shots } from './common.mjs';

{
  const { ctx: sc } = await launch({ viewport: { width: 412, height: 860 } });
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
  // UI5 puts another class's instructor in the same link: the last one's rating must not stay beside the name.
  await pp.evaluate(() => { document.getElementById('tssplus-root').shadowRoot.querySelector('.panel-scrim')?.click(); window.prof = document.getElementById('soc-prof').textContent; document.getElementById('soc-prof').textContent = 'Morgan Vale'; });
  await pp.waitForTimeout(1200);
  const chips = () => pp.evaluate(() => { const out = []; for (let n = document.getElementById('soc-prof').nextElementSibling; n && n.classList.contains('tssp-rmp'); n = n.nextElementSibling) out.push(`${n.dataset.q}:${n.dataset.state}`); return out; });
  const other = await chips();
  check('ratings: another instructor in the same place gets their own chip only', other.length === 1 && other[0].startsWith('morgan vale'), JSON.stringify(other));
  await pp.evaluate(() => { document.getElementById('soc-prof').textContent = window.prof; });
  await pp.waitForTimeout(800);
  const before = rmpCalls.length;
  await pp.reload();
  await pp.waitForFunction(() => /4\.4/.test(document.querySelector('#soc-prof + .tssp-rmp')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  check('ratings: a name is looked up once, then remembered', rmpCalls.length === before, JSON.stringify(rmpCalls.length - before));
  await sc.close();
}

// RateMyProfessors slow or down: one request that never ends must not hold up the others.
{
  const { ctx: sc } = await launch({ ext: quicker('src/background.js', { RMP_WAIT_MS: 1500 }) });
  let mode = 'hang';
  const teacher = { id: 'x', legacyId: 1, firstName: 'Riley', lastName: 'Stone', department: 'Political Science', avgRating: 4.4, avgDifficulty: 2.6, numRatings: 12, wouldTakeAgainPercent: 83.3 };
  await sc.route('https://www.ratemyprofessors.com/graphql', (route) => {
    if (mode === 'hang') return undefined; // no answer, ever
    if (mode === 'down') return route.fulfill({ status: 503, body: 'down' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { newSearch: { teachers: { edges: [{ node: teacher }] } } } }) });
  });
  const page = await sc.newPage();
  const state = (p) => p.evaluate(() => document.querySelector('#soc-prof + .tssp-rmp')?.getAttribute('data-state'));
  const until = (p, want) => p.waitForFunction((w) => document.querySelector('#soc-prof + .tssp-rmp')?.getAttribute('data-state') === w, want, { timeout: 6000 }).catch(() => {});
  await page.goto('https://tss.ucsd.edu/pages#YSchedule-view');
  await until(page, 'error');
  check('ratings: a request that never ends is given up', (await state(page)) === 'error', await state(page));
  mode = 'down';
  const other = await sc.newPage();
  await other.goto('https://tss.ucsd.edu/pages#YSchedule-view');
  await until(other, 'error');
  check('ratings: ...and does not hold up another tab', (await state(other)) === 'error', await state(other));
  mode = 'up';
  await page.bringToFront();
  await page.locator('#soc-prof + .tssp-rmp').click();
  await until(page, 'good');
  const panel = await page.evaluate(() => document.getElementById('tssplus-root').shadowRoot.querySelector('.panel')?.textContent || '');
  check('ratings: tapping a "?" tries again', (await state(page)) === 'good' && /4\.4/.test(panel), `${await state(page)} ${panel.slice(0, 80)}`);
  await sc.close();
}

done();
