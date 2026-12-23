// RateMyProfessors ratings next to instructors. A stand-in answers for the real site.
// Usage: node tests/e2e/ratings.mjs [screenshotDir]
import path from 'node:path';
import { launch, check, done, shots } from './common.mjs';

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
  const before = rmpCalls.length;
  await pp.reload();
  await pp.waitForFunction(() => /4\.4/.test(document.querySelector('#soc-prof + .tssp-rmp')?.textContent || ''), null, { timeout: 8000 }).catch(() => {});
  check('ratings: a name is looked up once, then remembered', rmpCalls.length === before, JSON.stringify(rmpCalls.length - before));
  await sc.close();
}

done();
