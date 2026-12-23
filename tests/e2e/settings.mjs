// The settings under strain: changes in quick succession, many reminders, the browser's limits
// for chrome.storage.sync (8 KB for one item, 120 writes a minute).
// Run after `npm run build`: node tests/e2e/settings.mjs
import { launch, check, done } from './common.mjs';

const { ctx, sw } = await launch();
const id = new URL(sw.url()).host;
const stored = () => sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings || {});
const page = await ctx.newPage();
let loud = 0;
page.on('pageerror', (e) => { if (!loud++) console.log(`  (error in the page: ${e.message})`); });
const open = async () => {
  await page.goto(`chrome-extension://${id}/src/popup/options.html`);
  await page.waitForSelector('#choices .switch');
};
const problem = () => page.evaluate(() => { const p = document.querySelector('.set [role="alert"]'); return p && !p.hidden ? p.textContent : ''; });
const add = (list) => page.evaluate((all) => {
  for (const [label, at] of all) {
    document.getElementById('rem-label').value = label;
    document.getElementById('rem-at').value = at;
    document.getElementById('add-reminder').requestSubmit();
  }
}, list);

await open();
await page.evaluate(() => { for (const box of [...document.querySelectorAll('#choices .switch input')]) box.click(); });
await page.waitForTimeout(700);
let s = await stored();
check('four switches flicked at once are all saved', [s.mainCampusMode, s.passEnroll, s.keepAlive, s.bookingReminders].every((v) => v === false), JSON.stringify(s));
check('...and shown that way', await page.evaluate(() => [...document.querySelectorAll('#choices .switch input')].every((b) => !b.checked)));
await page.evaluate(() => { for (const box of [...document.querySelectorAll('#choices .switch input')]) box.click(); });
await page.waitForTimeout(700);

await add([['First pass', '2099-11-10T13:50'], ['Second pass', '2099-11-17T13:50'], ['Third pass', '2099-11-24T13:50']]);
await page.waitForTimeout(700);
s = await stored();
check('three reminders added at once are all saved', (s.reminders || []).map((r) => r.label).sort().join() === 'First pass,Second pass,Third pass', JSON.stringify(s.reminders));

// Up to the 8 KB limit, then past it.
const many = Array.from({ length: 160 }, (_, i) => [`Window number ${i}`, '2099-12-01T08:00']);
await add(many);
await page.waitForTimeout(1500);
const full = await stored();
const shown = await page.evaluate(() => document.querySelectorAll('#reminders li').length);
check('more reminders than the browser can keep: it says so', /could not save|too many/i.test(await problem()), await problem());
check('...and shows only what is saved', shown === (full.reminders || []).length && shown >= 3, `shown ${shown}, saved ${(full.reminders || []).length}`);
await page.evaluate(() => document.querySelector('#reminders li button').click());
await page.waitForTimeout(500);
check('...removing one still works, and the message goes', ((await stored()).reminders || []).length === shown - 1 && !(await problem()), `${((await stored()).reminders || []).length} ${await problem()}`);

// In TSS's Settings nothing is saved until TSS's Save; what the browser refuses is told to header.js, which shows it.
const draft = await page.evaluate(async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const ui = await TSSPlusSettingsUI.mount(host, { canNotify: true, draft: true });
  const before = JSON.stringify(await TSSPlusSettings.load());
  const add = () => { host.querySelector('#rem-label').value = 'x'.repeat(60); host.querySelector('#rem-at').value = '2099-12-01T08:00'; host.querySelector('#add-reminder').requestSubmit(); };
  for (let i = 0; i < 120; i++) add();
  const untouched = JSON.stringify(await TSSPlusSettings.load()) === before;
  const why = await ui.commit();
  add();
  const fine = await ui.commit();
  const kept = (await TSSPlusSettings.load()).reminders.length;
  ui.stop();
  host.remove();
  return { untouched, why, fine, more: kept - JSON.parse(before).reminders.length };
});
check('in TSS\'s Settings: nothing is saved before Save, and a refused Save says why', draft.untouched && /too many enrollment windows/.test(draft.why), JSON.stringify(draft));
check('...after which a smaller change saves', draft.fine === '' && draft.more === 1, JSON.stringify(draft));

// More changes than the browser saves in a minute.
await sw.evaluate(() => chrome.storage.sync.remove('settings'));
await open();
const last = await page.evaluate(async () => {
  let v = '';
  for (let i = 0; i < 260; i++) {
    const theme = document.querySelector('#choices select');
    v = theme.options[i % 6].value;
    theme.value = v;
    theme.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 12));
  }
  return v;
});
await page.waitForTimeout(1500);
const shownTheme = await page.evaluate(() => document.querySelector('#choices select').value);
const kept = (await stored()).theme;
check('260 theme changes in a few seconds: the last one is saved, or it says it is not', kept === last || Boolean(await problem()), `wanted ${last}, saved ${kept}, shown ${shownTheme}, message "${await problem()}"`);
check('...and what is shown is what is saved', shownTheme === kept, `shown ${shownTheme}, saved ${kept}`);
check('no error was left unhandled', loud === 0, String(loud));

await ctx.close();
done();
