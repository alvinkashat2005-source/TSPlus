// Enrollment window reminders: what the notification says, also when it comes late.
// Run after `npm run build`: node tests/e2e/reminders.mjs
import { launch, check, done } from './common.mjs';

const { ctx, sw, setSettings } = await launch({ timezoneId: 'America/New_York' });
// Notes what is asked of the browser's notifications, and passes it on.
await sw.evaluate(() => {
  self.notes = [];
  const real = chrome.notifications.create.bind(chrome.notifications);
  chrome.notifications.create = (id, options) => { self.notes.push({ id, ...options }); return real(id, options); };
});
const minutes = (n) => new Date(Date.now() + n * 60000).toISOString();
const notes = async (want, ms = 6000) => {
  for (let i = 0; i < ms / 200 && (await sw.evaluate(() => self.notes.length)) < want; i++) await new Promise((r) => { setTimeout(r, 200); });
  return sw.evaluate(() => self.notes.splice(0));
};

// The alarm a minute before is six seconds away; the one 15 minutes before is past, so it is not set.
await setSettings({ reminders: [{ id: 'soon', label: 'First pass', at: new Date(Date.now() + 66000).toISOString() }] });
let got = await notes(1, 12000);
check('a minute before: "First pass opens in 1 minute", staying on screen', got.length === 1 && got[0].title === 'First pass opens in 1 minute' && got[0].requireInteraction === true, JSON.stringify(got));

// The computer slept through both alarms: they go off together once it wakes.
await setSettings({ reminders: [{ id: 'late', label: 'Second pass', at: minutes(-120) }, { id: 'near', label: '', at: minutes(9) }] });
await new Promise((r) => { setTimeout(r, 500); });
await sw.evaluate(() => { for (const lead of [15, 1]) chrome.alarms.create(`rem|late|${lead}`, { when: Date.now() + 300 }); });
got = await notes(2);
check('after the window opened: it says so, not "opens in 15 minutes"', got.length >= 1 && got.every((n) => /^Second pass is open$/.test(n.title) && /It opened /.test(n.message)), JSON.stringify(got));
const shown = await sw.evaluate(async () => Object.keys(await new Promise((r) => { chrome.notifications.getAll(r); })).filter((k) => k.includes('late')));
check('...once, not twice', shown.length === 1, JSON.stringify(shown));
await sw.evaluate(() => chrome.alarms.create('rem|near|15', { when: Date.now() + 200 }));
got = await notes(1);
check('late, but before it opens: the minutes that are left', got.length === 1 && got[0].title === 'Enrollment window opens in 9 minutes', JSON.stringify(got));

// TSS gives pass times in Pacific time; the box in the settings takes the computer's own.
const hint = async (context, id) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/src/popup/options.html`);
  await page.waitForSelector('#reminder-group .hint');
  return page.locator('#reminder-group .hint').textContent();
};
const away = await hint(ctx, new URL(sw.url()).host);
check('in another time zone, the settings say the times in TSS are Pacific', /Pacific time/.test(away), away);
// The browser has just started and TS+ is still reading the settings, slowly, when you add a window: its alarms stay.
const alarms = await sw.evaluate(async (at) => {
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  await chrome.storage.sync.set({ settings: { reminders: [] } });
  await wait(300);
  const real = chrome.storage.sync.get.bind(chrome.storage.sync);
  chrome.storage.sync.get = async (...a) => { const got = await real(...a); await wait(600); return got; };
  const start = syncAll();
  await wait(100);
  chrome.storage.sync.get = real;
  await chrome.storage.sync.set({ settings: { reminders: [{ id: 'new', label: 'Second pass', at }] } });
  await start;
  await wait(500);
  return (await chrome.alarms.getAll()).map((a) => a.name).filter((n) => n.startsWith('rem|')).sort();
}, minutes(600));
check('a window added while TS+ is still starting up keeps its alarms', alarms.join() === 'rem|new|1,rem|new|15', alarms.join());
const home = await launch({ timezoneId: 'America/Los_Angeles' });
const there = await hint(home.ctx, new URL(home.sw.url()).host);
check('...and nothing about it in California', !/Pacific/.test(there), there);
await home.ctx.close();
await ctx.close();
done();
