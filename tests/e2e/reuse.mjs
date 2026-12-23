// UI5 fills the rows it has with other data instead of making new ones: what TS+ tidied for one class must
// not stay for the next. Run after `npm run build`: node tests/e2e/reuse.mjs
import { launch, check, done } from './common.mjs';

async function look(kind, options) {
  const { ctx } = await launch(options);
  const page = await ctx.newPage();
  await page.goto('https://tss.ucsd.edu/pages#YSchedule-view');
  await page.waitForFunction(() => document.querySelector('.tssp-soc-sched') && document.querySelector('.tssp-soc-facts'), null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
  // Row by row: what a person sees of each fact.
  const seen = () => page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0;
    const row = (h, i = 0) => [...document.querySelectorAll('#soc-events-body .sapMListTblSubCntRow')].filter((r) => r.textContent.startsWith(h))[i];
    return { schedule: row('Event Schedule').innerText.replace(/\s+/g, ' '), status: vis(row('Event Status')) && row('Event Status').innerText.replace(/\s+/g, ' '), alert: row('Event Status').getAttribute('data-tssp-soc'),
      place: vis(row('Location')) && row('Location').innerText.replace(/\s+/g, ' '), seats: document.querySelector('.tssp-soc-seats')?.textContent || '', facts: document.querySelector('.tssp-soc-facts')?.textContent || '' };
  });
  const a = await seen();
  check(`${kind}: a class as TS+ tidies it`, /8:00.9:20 AM/.test(a.schedule) && !a.status && !a.place && /seats open/.test(a.seats) && /units/.test(a.facts), JSON.stringify(a));
  // The same rows, now with another class: no times yet, cancelled, somewhere else, no seat numbers, no facts.
  await page.evaluate(() => {
    // TSS's own text in the value, not what TS+ put beside it.
    const val = (h) => {
      const cell = [...document.querySelectorAll('#soc-events-body .sapMListTblSubCntRow')].find((r) => r.textContent.startsWith(h)).querySelector('.sapMListTblSubCntVal');
      return cell.querySelector('.sapMText:not([data-tssp-soc-add] *), .sapMObjStatusText') || cell;
    };
    window.before = ['Event Schedule', 'Event Status', 'Location'].map((h) => [val(h), val(h).textContent]);
    val('Event Schedule').textContent = 'To be announced';
    val('Event Status').textContent = 'Cancelled';
    val('Location').textContent = 'Remote';
    for (const t of document.querySelectorAll('.socPkgSeatsInline .sapMObjStatusText')) { window.before.push([t, t.textContent]); t.textContent = 'See department'; }
    for (const t of document.querySelectorAll('#soc-cards .sapMText')) { window.before.push([t, t.textContent]); t.textContent = ''; }
  });
  await page.waitForTimeout(800);
  const b = await seen();
  check(`${kind}: another class in the same rows: its own meeting text, not the last class's times`, /To be announced/.test(b.schedule) && !/8:00/.test(b.schedule), b.schedule);
  check(`${kind}: ...its "Cancelled" and its place are shown`, /Cancelled/.test(b.status) && b.alert === 'alert' && /Remote/.test(b.place), JSON.stringify(b));
  check(`${kind}: ...and the last class's seats and facts are gone`, !b.seats && !b.facts, JSON.stringify(b));
  await page.evaluate(() => { for (const [el, t] of window.before) el.textContent = t; });
  await page.waitForTimeout(800);
  const c = await seen();
  check(`${kind}: ...and back to the first class, it is tidied again`, JSON.stringify(c) === JSON.stringify(a), JSON.stringify(c));
  await ctx.close();
}
await look('phone', { viewport: { width: 390, height: 844 }, hasTouch: true });
done();
