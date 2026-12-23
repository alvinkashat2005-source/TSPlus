// The class planner's own data: courses typed in, kept across tabs and readings of the timetable.
// Run after `npm run build`: node tests/e2e/planner.mjs
import fs from 'node:fs';
import { launch, check, done } from './common.mjs';

const { ctx, sw } = await launch();
const saved = () => sw.evaluate(async () => (await chrome.storage.local.get('planner')).planner);
const open = async () => {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => check('no error on the page', false, e.message));
  await p.goto('https://tss.ucsd.edu/fiori#ZTimetable-display');
  await p.waitForFunction(() => /Add a course/.test(document.getElementById('tssp-planner')?.shadowRoot?.textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await p.waitForTimeout(1500); // the first reading of the timetable
  return p;
};
const inside = (p, js, arg) => p.evaluate(new Function('arg', `const s = document.getElementById('tssp-planner').shadowRoot; const btn = (t) => [...s.querySelectorAll('button')].find((b) => b.textContent.trim() === t); ${js}`), arg);
const add = async (p, code, times) => {
  await inside(p, `btn('+ Add a course').click()`);
  await inside(p, `const f = s.querySelectorAll('input[type=text]'); f[0].value = arg[0]; f[3].value = arg[1]; btn('Add to planner').click()`, [code, times]);
  await p.waitForTimeout(400);
};
const codes = (d) => d.courses.map((c) => c.code).sort().join();

const a = await open();
const quarter = await inside(a, `return s.querySelector('select').value`);
const b = await open();
const before = codes(await saved());
await add(a, 'XYZ 101', 'LE MWF 6:00p-6:50p');
await add(b, 'XYZ 202', 'LE TuTh 6:00p-6:50p');
check('a course typed in on each of two tabs: both are kept', codes(await saved()) === [...before.split(','), 'XYZ 101', 'XYZ 202'].sort().join(), codes(await saved()));
await a.waitForTimeout(500);
check('...and both tabs show both', (await inside(a, `return /XYZ 101/.test(s.textContent) && /XYZ 202/.test(s.textContent)`)) && (await inside(b, `return /XYZ 101/.test(s.textContent) && /XYZ 202/.test(s.textContent)`)));
await inside(a, `const row = [...s.querySelectorAll('.course')].find((r) => /XYZ 101/.test(r.textContent)); [...row.querySelectorAll('button')].find((x) => x.textContent === 'Remove').click()`);
await a.waitForTimeout(400);
await b.evaluate(() => document.body.append(document.createElement('i'))); // TSS draws something: the timetable is read again
await b.waitForTimeout(1500);
check('a course removed in one tab stays removed', !/XYZ 101/.test(codes(await saved())) && /XYZ 202/.test(codes(await saved())), codes(await saved()));

// The calendar file, from the planner itself.
await inside(a, `const [first, last] = s.querySelectorAll('input[type=date]'); first.value = '2027-01-04'; first.dispatchEvent(new Event('change')); last.value = '2027-03-12'; last.dispatchEvent(new Event('change'));`);
await a.waitForTimeout(300);
const dl = a.waitForEvent('download');
await inside(a, `[...s.querySelectorAll('button')].find((x) => /Export/.test(x.textContent)).click()`);
const file = await dl;
const ics = fs.readFileSync(await file.path(), 'utf8');
const events = ics.split('BEGIN:VEVENT').slice(1);
check('the calendar file has every class shown, each repeating until the last day', file.suggestedFilename() === 'ucsd-schedule.ics' && events.length >= 2 && events.every((e) => /RRULE:FREQ=WEEKLY;BYDAY=[A-Z,]+;UNTIL=20270313T075959Z\r\n/.test(e)) && /SUMMARY:XYZ 202 LE/.test(ics), `${quarter} ${events.length}`);
await ctx.close();
done();
